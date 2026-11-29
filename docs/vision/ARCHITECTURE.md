# SafeOps Vision — Architecture and contract

This is the build contract: every component (Edge Agent, backend, frontend) is built against it, and anything not written here follows the house conventions found in Phase 0 (`PHASE0_DIAGNOSTIC.md`). Judgment calls and their reasons are in `VISION_DECISIONS.md`.

Repos: **BE** = `safeops_360_bakend/` (FastAPI + SQLAlchemy async), **FE** = `safeops_360/` (Next.js; Prisma used for DDL scripts and a few direct reads), **EDGE** = `safeops_360_bakend/edge-agent/` (separate Python package, excluded from the web-app deploy).

---

## 1. What it does

A camera is one more observer feeding the system of record. Every camera finding ends as either an ordinary `Observation` (with evidence attached and `sourceChannel = 'CCTV_AI'`) or a rejected candidate with a recorded reason.

```
IP cameras / NVR ──RTSP──▶ EDGE AGENT (on site)
                            sample → detect (ONNX) → track → zones/rules → episode
                            face blur (always, before disk/uplink) → keyframe/clip/thumb
                            SQLite store-and-forward; outbound HTTPS only; device token
                                   │
                                   ▼
BE /api/vision/edge/*  ── VisionDetectionEvent (idempotent) ── VisionEvidence (blur-checked)
                                   │  hooks.on_events_ingested (same transaction)
                                   ▼
aggregator: open candidate per (camera, zone, rule) within the merge window → VisionCandidate
   ├─ context.py   PTW / LOTO / HIRA snapshot → severity changes, flags, system suppression
   ├─ templates.py deterministic draft observation (always)
   ├─ escalation   PERSON_DOWN / SMOKE_FIRE / HIGH proximity → Notification + Alert, ack window
   └─ enrichment   optional, per plant, never when air-gapped; 30 s timeout → template fallback
                                   │
            Review Queue (human: accept / edit / reject / merge)  or  auto-promote (gated)
                                   │
              routers/observations.create_observation(...)  ← the EXISTING create path
                                   │
    Observation (CCTV_AI) → workflow, numbering, SLA, CAPA (manual raise-capa), audit
                                   │
   Signal Engine (XVIS-001…006) · Daily Brief (Alert feed) · Scorecard (2 columns) · Analytics (FlowSpec "vision")
```

**Tier A** (edge detector + tracker + rules + context) is deterministic and air-gap safe; it is the product. **Tier B** (enrichment) is an optional, per-plant layer that is off by default and is never constructed when the deployment is air-gapped (`settings.is_airgapped()`).

---

## 2. Conventions (from Phase 0, binding)

| Topic | Rule |
|---|---|
| Tenant | No tenant entity. Every table has `tenantId TEXT DEFAULT 'default'`; operational rows also carry `plantId`. "Tenant settings" = `VisionSettings` (one row) + `VisionPlantSettings` (per plant). |
| Module on/off | Vision is **off for a plant** unless `VisionPlantSettings.enabled = true`. Routers are mounted ungated (the licence predates `VISION`; same as LOTO/alerts); `VISION` is registered in `licensing/registry.py` for future licences. |
| Names | Tables PascalCase, columns camelCase. Statuses are TEXT + CHECK. |
| Permissions | `MODULE.ACTION`, two segments (§6). |
| Schema source | Hand DDL `FE prisma/apply-vision-ddl.ts` is the schema of record; `BE app/models/vision.py` maps it. DDL runs **before** the backend deploys. |
| Storage | `BE app/services/storage.py` only (Supabase bucket). Paths: `evidence/vision/{plantId}/{cameraId}/{yyyy}/{mm}/{evidenceId}-{kind}.{ext}`. Signed download URLs ≤ 300 s. |
| Jobs | The in-house scheduler (`BE services/scheduler.py`, interval-only, sequential). No new queue. |
| Notifications | In-app `Notification` + `Alert` (+ email via `create_notification(send_mail=True)` when SMTP is configured). Never `services/ptw_ops/notify.py`. Recipients are **never** resolved across plants. |
| Audit | `services/audit_log.record_event(...)` for config publish, binding changes, auto-promote state changes, privacy settings, reviews. `VisionReview` and `VisionClipAccessLog` are also DB-append-only. |
| UI | shadcn components in `src/components/ui`, the portal light theme only; no model name / tokens / cost / latency on any screen (log them server-side). |
| Tests | Offline unit tests (no DB) over pure functions, house style (`tests/test_ims.py`); live checks are scripts (`scripts/vision_*.py`, `prisma/verify-vision.ts`). |

---

## 3. Data model

Authoritative: `FE prisma/apply-vision-ddl.ts` and `BE app/models/vision.py` (same names). Summary:

| Table | Purpose / key columns |
|---|---|
| `VisionSettings` | singleton: enrichment/patrol defaults, retention days (accepted 365 / rejected 30 / raw events 180), clip download, person attribution, dataset export, spot-check %, merge window (600 s), escalation ack (180 s), timezone (Asia/Kolkata), privacy notice text |
| `VisionPlantSettings` | per plant: `enabled` (default false), enrichment/patrol/retention overrides, `serviceUserId` (actor for auto-promoted observations), `escalationRoles[]` |
| `VisionGateway` | plant, name, status (PENDING_ENROLMENT/ONLINE/DEGRADED/OFFLINE/REVOKED), versions, `tokenHash` (SHA-256), `enrolmentCodeHash` + expiry, `rotationRequested`, `installedModels`, `healthJson` |
| `VisionGatewayHeartbeat` | trimmed heartbeat timeline (14 days) |
| `VisionGatewayCommand` | server→edge requests (SNAPSHOT, PATROL_FRAME) delivered on the heartbeat response |
| `VisionCamera` | gateway, **areaId** (FK Area), `streamUriRef` (opaque; a CHECK rejects `scheme://user@…`), sampleFps 1–10, status, snapshot (blurred), `equipmentIds[]`, `calibrationJson`, `nativeEventsJson` |
| `VisionCameraStatusLog` | status changes |
| `VisionCameraCoverage` | online seconds per camera per plant-local day (PPE-compliance denominator) |
| `VisionZone` | camera, zoneType (8 types), `polygon` [[x,y]…] normalised, `subLocation` text (no sub-area table exists), `equipmentId` (required for MACHINE_GUARD) |
| `VisionRuleDef` | 14 seeded rules (code = permanent identity), maturity, scope, zone types, required model classes, defaults, STOP mapping, `autoPromoteEligible`, `escalate` |
| `VisionRuleBinding` | camera (+ zone, or camera-wide), rule, thresholds, schedule, severity override, `requiredPpe[]` (PTW wizard codes), params, auto-promote flag/threshold/min reviews/state |
| `VisionConfigVersion` | per gateway: version, payload, hash, diff, publisher |
| `VisionDetectionEvent` | `idempotencyKey` UNIQUE (`gatewayId:cameraId:episodeUuid`), rule, track, episode, times, peak confidence, frames, source, payload, `candidateId` |
| `VisionCandidate` | `number` VC-{yyyy}-{plantCode}-NNNN, camera/area/zone/rule, status, `isOpen`, first/last seen, event count, distinct tracks, severity, `contextJson`, `contextFlags[]`, `suppressedByContext`, enrichment status/json, `draftObservationJson`, `observationId`, merge, primary evidence, spot-check, escalation state |
| `VisionCandidateEvent` | candidate ↔ event (link of record) |
| `VisionEvidence` | KEYFRAME / KEYFRAME_ANNOTATED / CLIP / THUMB / SNAPSHOT; `sha256`, bytes, `blurApplied` **CHECK = true**, `blurModelVersion`, `retentionUntil`, `deletedAt` |
| `VisionReview` | append-only decisions (human and system) |
| `VisionRulePerformance` | daily rollup per camera × rule; rolling-30 precision; auto-promote state |
| `VisionPatrolSchedule` / `VisionPatrolRun` | virtual safety walk |
| `VisionClipAccessLog` | append-only: every signed URL issued (VIEW / DOWNLOAD) |

Added to existing tables: `Observation.sourceChannel` (TEXT; Vision writes `'CCTV_AI'`), `Observation.visionCandidateId`; `ScorecardPeriod.cameraPpeCompliancePct`, `ScorecardPeriod.visionReviewMedianHours` (both nullable — NULL means "cannot be computed").

Candidate statuses: `PENDING_ENRICHMENT → PENDING_REVIEW → ACCEPTED | AUTO_ACCEPTED | REJECTED | MERGED | EXPIRED`. Both pending statuses are reviewable (enrichment never blocks review). A candidate rejected by context has `suppressedByContext = true`, `status = REJECTED`, and a system `VisionReview(decision='SYSTEM_SUPPRESS', rejectReason='AUTHORISED_ACTIVITY')`.

---

## 4. Edge-facing API (device token)

Auth header: `X-Vision-Device-Token: <token>` (header only — never a query parameter). Tokens are `secrets.token_urlsafe(32)` prefixed `vgt_`, stored as SHA-256. Revocation is effective on the next request (every request looks the hash up). The Edge Agent calls the **backend URL directly** (the Next proxy forwards only session tokens). All timestamps ISO-8601 UTC.

### `POST /api/vision/edge/enrol` (no token; enrolment code)
```json
// request
{ "enrolmentCode": "VEC-7KQ2-9XHM-4TPA", "agentVersion": "1.0.0", "hardware": { "cpu": "…", "gpus": [], "ramGb": 16 } }
// 200
{ "gatewayId": "…", "plantId": "…", "deviceToken": "vgt_…", "tokenPrefix": "vgt_ab12", "heartbeatSec": 60, "configPollSec": 300 }
```
Codes are single-use, expire after 24 h, stored hashed. A used/expired/unknown code → 401 (uniform).

### `POST /api/vision/edge/rotate` → `{ "deviceToken": "vgt_…" }` — issues a new token. The token that authenticated the call stays valid for 10 minutes (`previousTokenHash`), so a gateway whose reply was lost can retry with the token it still holds; revoke and re-enrolment kill both at once. The agent calls it when a heartbeat response says `rotateToken: true`.

### `GET /api/vision/edge/config?have={version}`
`200 {"unchanged": true, "version": N}` when `have` is current; else `200 {"version": N, "publishedAt": "…", "payload": {…}}`. Payload schema:
```json
{
  "schema": 1, "gatewayId": "…", "plantId": "…", "version": 7, "timezone": "Asia/Kolkata",
  "settings": {
    "heartbeatSec": 60, "configPollSec": 300,
    "evidence": { "preSec": 5, "postSec": 5, "maxClipSec": 20, "maxEpisodeSec": 60, "keyframeMaxEdge": 1280 },
    "uplink": { "batchMax": 200, "queueMaxMb": 2048 },
    "privacy": { "faceBlur": true }
  },
  "cameras": [{
    "cameraId": "…", "name": "Bay 4 North", "streamRef": "bay4-north", "sampleFps": 3, "areaId": "…",
    "calibration": { "p1": {"x":0.2,"y":0.8}, "p2": {"x":0.6,"y":0.8}, "distanceM": 5.0 },
    "fullBodyBlur": false,
    "zones": [{ "zoneId": "…", "name": "Bay 4 helmet zone", "zoneType": "PPE_REQUIRED",
                "polygon": [[0.1,0.2],[0.9,0.2],[0.9,0.95],[0.1,0.95]], "fullBodyBlur": false }],
    "rules": [{ "bindingId": "…", "ruleCode": "PPE_HELMET_MISSING", "zoneId": "…" ,
                "minConfidence": 0.5, "dwellSec": 5, "cooldownSec": 120, "minTrackFrames": 5,
                "activeSchedule": { "days": [1,2,3,4,5,6,7], "windows": [{"start":"06:00","end":"22:00"}] },
                "requiredClasses": ["person","no_helmet"], "params": { "minFrameRatio": 0.6 } }],
    "nativeEvents": null
  }]
}
```
`streamRef` is resolved **on the gateway** against its local, encrypted stream table (credentials never reach the server). `activeSchedule: null` = always active. Zones/rules for inactive cameras are omitted. The agent applies a new config atomically and reports `configVersion` on the next heartbeat.

### `POST /api/vision/edge/heartbeat`
```json
// request
{ "agentVersion": "1.0.0", "configVersion": 7, "uptimeSec": 3600, "licenseState": "ACTIVE",
  "queueDepth": { "events": 0, "evidence": 3, "bytes": 1048576 },
  "models": [{ "modelId": "yolox_s", "version": "0.1.1", "sha256": "…", "role": "base", "classes": ["person","vehicle","object"] }],
  "capabilities": { "ppe": false, "face": true },
  "cameras": [{ "cameraId": "…", "online": true, "fps": 2.9, "lastFrameAt": "…", "decodeErrors": 0, "framesProcessed": 10440 }],
  "system": { "cpuPct": 41.0, "ramPct": 52.0, "diskPct": 33.0, "gpus": [{ "name": "…", "utilPct": 30, "memPct": 40 }] } }
// 200
{ "serverTime": "…", "latestConfigVersion": 7, "rotateToken": false,
  "commands": [{ "id": "…", "kind": "SNAPSHOT", "cameraId": "…", "payload": {} }] }
```
Server: updates gateway status (ONLINE; DEGRADED when any camera offline, queue > 1000 events, or licence not ACTIVE), cameras (status/fps/lastFrameAt + status log on change), coverage seconds (`min(sinceLastHeartbeat, 2×heartbeatSec)` per online camera), installed models; marks returned commands DELIVERED. A job marks gateways OFFLINE after 3 missed heartbeats.

### `POST /api/vision/edge/events`
```json
{ "events": [{
  "idempotencyKey": "gw1:cam1:5f3c…", "cameraId": "cam1", "zoneId": "z1", "ruleCode": "PPE_HELMET_MISSING",
  "trackId": "17", "trackCount": 1, "episodeUuid": "5f3c…",
  "startedAt": "2026-11-30T10:02:00Z", "endedAt": "2026-11-30T10:02:41Z",
  "peakConfidence": 0.86, "framesCount": 120, "source": "EDGE_DETECTOR",
  "payload": { "bbox": [0.41,0.22,0.52,0.71], "classes": {"no_helmet": 0.86}, "frameRatio": 0.74,
               "objectClass": null, "distanceM": null, "nativeEvent": null }
}]}
// 200 — one result per input, in order
{ "results": [{ "idempotencyKey": "gw1:cam1:5f3c…", "status": "accepted", "eventId": "…" }] }
```
`status ∈ accepted | duplicate | rejected` (`reason` on rejected: unknown camera / camera not on this gateway / unknown rule / plant disabled / malformed). The idempotency key must start with `{gatewayId}:{cameraId}:`. Max 500 events per batch. Duplicates are detected by the unique key, so re-posting a batch changes nothing.

### `POST /api/vision/edge/evidence` (multipart)
Fields: `meta` (JSON string) + `file`.
```json
{ "idempotencyKey": "gw1:cam1:5f3c…", "commandId": null, "kind": "KEYFRAME",
  "sha256": "<hex of the file bytes>", "capturedAt": "…", "blurApplied": true,
  "blurModelVersion": "yunet-2023mar", "confidence": 0.86, "width": 1280, "height": 720 }
```
Exactly one of `idempotencyKey` (event evidence) or `commandId` (snapshot / patrol frame). Checks, **in this order, before anything is written**: device token → `blurApplied === true` and non-empty `blurModelVersion` (else **422**, nothing stored) → kind/mime allow-list (KEYFRAME/KEYFRAME_ANNOTATED/THUMB/SNAPSHOT: image/jpeg|png|webp ≤ 3 MB; CLIP: video/mp4 or video/webm ≤ 20 MB) → SHA-256 of the received bytes equals `sha256` (else 422) → event/command belongs to this gateway. Only then `storage.upload_object(...)` and the `VisionEvidence` row. Re-upload of the same (event, kind, sha256) returns the existing id (idempotent). 200 → `{ "evidenceId": "…", "duplicate": false }`.

### `POST /api/vision/edge/commands/{id}/result` → `{ "status": "DONE" | "FAILED", "evidenceId": "…" | null, "error": null }`

### Edge semantics (agreed with the Edge Agent build)

- **Episodes are sent once, at close**, capped at `maxEpisodeSec` (60 s); a long violation is several consecutive episodes (`payload.episodeSeq`, `payload.continuesEpisode`) that the aggregator merges. PERSON_DOWN and SMOKE_FIRE close their first segment the moment it opens, so escalation is not delayed by the dwell of a long episode.
- **Extra keys are allowed and ignored by unknown readers**: events may carry `payload.bindingId`, `episodeSeq`, `continuesEpisode`, `closeReason`, `severityHint` (VEHICLE_PERSON_PROXIMITY: `HIGH` below `params.highBelowM`), `laneConflict`; heartbeats may carry `capabilities.rules` (`{ruleCode: {state: AVAILABLE|UNAVAILABLE, reason}}`), `capabilities.classes`, `capabilities.clipCodec`, a top-level `license` summary and `cameras[].error`. The backend's edge schemas use `extra="ignore"`.
- **Schedules**: `days` are ISO weekdays (1 = Monday … 7 = Sunday) in the plant timezone; a window that crosses midnight (`22:00–06:00`) belongs to the day it starts.
- **Units**: `params.proximityPx` is in native stream pixels; EXIT_BLOCKED `params.overlapPct` is the share of the *zone's* area covered; PEDESTRIAN_OFF_WALKWAY accepts an optional `params.scopePolygon` (the area where walkway use is mandatory).
- **`VisionCamera.nativeEventsJson`** (and the config `nativeEvents`): `{ "kind": "ONVIF" | "HIKVISION_ISAPI", "endpoint": "…", "credentialsRef": "<gateway-side stream table ref>", "channel": 1, "eventTypes": ["…"], "zoneId": null }`. NVR events arrive with `trackId: null`, `peakConfidence: null`, `framesCount: 0`, `source: "NVR_NATIVE"`, the vendor event in `payload.nativeEvent`, and no evidence.
- **Evidence ordering**: the agent uploads evidence only after its event is acknowledged; 404/409 are retried, 422 is dead-lettered (never retried).
- **Clips** are WebM/VP8 (libvpx, BSD) by default; H.264 only via hardware NVENC on the CUDA image. libx264 (GPL) is refused in code and blocked by the image build.
- **Licence on the gateway**: each gateway mounts the site licence file (`EDGE_AGENT_LICENSE_FILE`). MISSING / INVALID behave as EXPIRED_LOCKED: detection continues and events queue locally; PERSON_DOWN, SMOKE_FIRE and heartbeats still go up; commands are answered FAILED.
- **Install** (`dockerCommand` from `POST /gateways`): `docker run --rm -v safeops-edge:/data <image> enrol --api <backend> --code <code>`, then `docker run -d … -v safeops-edge:/data -v <licence>:/data/license/licence.lic:ro <image>`; `edge-agent/docker-compose.edge.yml` is the hardened alternative.

---

## 5. App-facing API (user JWT through the Next proxy, `/api/vision/...`)

Every mutating endpoint: `access.require(db, user.id, PERM, plant_id)` **server-side**; list endpoints: `access.scope(db, user.id, READ).apply(stmt, Model)`. Errors are FastAPI `detail` strings (the FE uses `errorText()`).

| Method & path | Permission | Notes |
|---|---|---|
| `GET /capabilities?plantId=` | auth | `{ "VISION.READ": bool, … }` for UI gating |
| `GET /overview?plantId=` (pipeline router) | READ | tiles: gateways by status, cameras online/total, fps achieved vs target, pending review count + ageing buckets (<1 h, 1–4 h, 4–24 h, >24 h), today's accepted by rule and by area, active escalations, auto-promote states. Each tile carries `href` |
| `GET /settings` · `PATCH /settings` | READ · CONFIGURE (privacy fields: PRIVACY_ADMIN) | privacy fields = retention*, clipDownloadAllowed, personAttributionEnabled, datasetExportEnabled, privacyNoticeText; every change audited |
| `GET /plant-settings` · `PUT /plant-settings/{plantId}` | READ · CONFIGURE | enable a plant, overrides, service user |
| `GET /gateways?plantId=` · `GET /gateways/{id}` | READ | detail includes last 100 heartbeats, versions, installed models, licence state |
| `POST /gateways` `{plantId, name}` | GATEWAY_ADMIN | → `{gateway, enrolmentCode, expiresAt, dockerCommand}` (code shown once) |
| `POST /gateways/{id}/enrolment-code` | GATEWAY_ADMIN | re-issue a code (re-enrolment) |
| `POST /gateways/{id}/revoke` · `POST /gateways/{id}/rotate-token` | GATEWAY_ADMIN | revoke clears tokenHash, status REVOKED; rotate sets `rotationRequested` |
| `GET /cameras?plantId=&areaId=&gatewayId=` · `GET /cameras/{id}` | READ | detail: zones, bindings, status log, recent candidates, snapshot URL (logged VIEW) |
| `POST /cameras` · `PATCH /cameras/{id}` · `DELETE /cameras/{id}` | CONFIGURE | area must belong to the gateway's plant; equipment ids must belong to the plant; delete = `active=false` |
| `POST /cameras/{id}/snapshot-request` | CONFIGURE | → `{commandId}`; the edge returns a blurred SNAPSHOT |
| `GET /cameras/{id}/zones` · `POST /zones` · `PATCH /zones/{id}` · `DELETE /zones/{id}` | READ · CONFIGURE | polygon validation (≥3 points, all in [0,1], closed, non-self-intersecting, area > 0.0005); MACHINE_GUARD needs equipmentId |
| `GET /rules/catalogue?gatewayId=` | READ | rule defs + `available` / `unavailableReason` from the gateway's installed model classes |
| `GET /bindings?cameraId=` · `POST /bindings` · `PATCH /bindings/{id}` · `DELETE /bindings/{id}` | READ · CONFIGURE | zone type must be in the rule's `zoneTypes` (when the rule is zone-scoped); audited |
| `POST /config/preview` `{gatewayId}` · `POST /config/publish` `{gatewayId, confirm:true}` | CONFIGURE | build payload, diff vs latest (`added/removed/changed` per camera/zone/rule), version+1 only when the hash changed; audited |
| `GET /config/versions?gatewayId=` | READ | |
| `GET /candidates?plantId=&areaId=&cameraId=&ruleCode=&status=&severity=&from=&to=&flag=&suppressed=&view=&q=&cursor=&limit=` | READ | `view ∈ my_areas, high, suppressed, spot_check, pending`; default = pending; ordered severity desc, firstSeenAt asc; keyset cursor; `{items, total, nextCursor}` |
| `GET /candidates/{id}` | READ | full: events, evidence (ids only), reviews, context, enrichment, draft, observation link, escalation; `accessLog` only for PRIVACY_ADMIN |
| `POST /candidates/{id}/review` | REVIEW (plant) | `{decision: ACCEPT|ACCEPT_EDITED|REJECT, rejectReason?, note?, edits?{title, description, observationType, categoryCode, subCategoryCode, severity, areaId, severityOverrideReason?}, splitFindings?:[i], timeToDecisionMs?}`; spot-check candidates take `SPOT_CHECK_CONFIRM|SPOT_CHECK_OVERTURN` |
| `POST /candidates/bulk-review` | REVIEW | `{candidateIds[], rejectReason, note?}` — **reject only** |
| `POST /candidates/{id}/merge` `{intoId}` | REVIEW | same camera + rule; events move; source → MERGED |
| `POST /candidates/{id}/escalation/ack` | READ (plant) | acknowledges the real-time escalation |
| `GET /evidence/{id}/url?action=view|download` | CLIP_VIEW (download: CLIP_DOWNLOAD **and** `clipDownloadAllowed`) | `{url, expiresAt}` (≤ 300 s); writes `VisionClipAccessLog`; 410 when `deletedAt` |
| `GET /observations/{observationId}/vision` | OBSERVATION read scope + READ | `{candidate, evidence[], context}` for the observation detail panel |
| `GET /performance?plantId=&cameraId=&ruleCode=&from=&to=` | READ | matrix cells `{cameraId, ruleCode, reviewed, precision, insufficient (n<20), autoPromoteState}`, reject-reason breakdown, daily trend |
| `POST /bindings/{id}/auto-promote` `{action: ENABLE|DISABLE|SUSPEND|RESUME, reason}` | PERFORMANCE_ADMIN | reason required; audited |
| `GET /patrol/schedules` · `POST` · `PATCH /{id}` · `DELETE /{id}` | READ · PATROL_MANAGE | |
| `GET /patrol/runs?cameraId=` · `GET /patrol/runs/{id}` · `POST /patrol/run-now/{cameraId}` | READ · PATROL_MANAGE | 409 with an explanation when enrichment is off for the plant |
| `GET /access-log?evidenceId=&userId=&from=&to=` | PRIVACY_ADMIN | |
| `GET /analytics/heatmap?plantId=&from=&to=` · `GET /analytics/coverage?plantId=&from=&to=` | READ | shift × hour counts; camera coverage hours |
| `GET /dataset/export?plantId=&from=&to=` | PRIVACY_ADMIN + `datasetExportEnabled` | COCO JSON of accepted/rejected keyframes with short-lived URLs (logged) |
| `GET /api/analytics/vision` | READ | the shared Tier-2 FlowSpec (existing flow analytics router) |
| `GET /api/observations?source=CCTV_AI` | existing | new `source` filter |

### Cross-workstream seams (exact names)

| Provided by | Function | Used by |
|---|---|---|
| core `services/vision/evidence.py` | `async def issue_url(db, *, user_id: str, evidence: VisionEvidence, action: str = "VIEW", ip: str \| None = None, user_agent: str \| None = None, expires_in: int = 300) -> tuple[str, datetime]` — signs, writes `VisionClipAccessLog`, raises 410 when deleted | pipeline (dataset export, candidate detail), frontend via `GET /evidence/{id}/url` |
| core `services/vision/evidence.py` | `def storage_path(plant_id, camera_id, evidence_id, kind, ext, at) -> str` | pipeline (seed placeholders) |
| core `services/vision/fleet.py` | `async def mark_offline(db, now) -> int` · `async def expire_commands(db, now) -> int` · `async def enqueue_command(db, *, gateway_id, camera_id, kind, payload, requested_by, patrol_run_id=None, ttl_sec=600) -> VisionGatewayCommand` | pipeline `jobs.py`, `patrol.py` |
| lead `services/vision/hooks.py` | `on_events_ingested` → `aggregator.ingest(db, gateway, events)` · `on_evidence_stored` → `aggregator.attach_evidence(db, evidence)` · `on_command_result` → `patrol.on_frame(db, command, evidence)` | core routers call hooks; pipeline implements the targets |
| lead `services/vision/settings.py` | `for_plant(db, plant_id) -> EffectivePlantSettings`, `load(db)`, `is_airgapped()` | everyone |
| lead `services/vision/access.py` | permission constants, `require`, `allowed`, `scope`, `capabilities` | everyone |

---

## 6. Permissions

| Code | Meaning | Default grants (scope) |
|---|---|---|
| `VISION.READ` | see Vision screens/data | SYSTEM_ADMIN, ADMIN, CORPORATE_HSE, HSE_MANAGER (ALL_PLANTS); PLANT_HEAD, PLANT_HSE_HEAD, SAFETY_OFFICER, SUPERVISOR, FACTORY_MANAGER (OWN_PLANT) |
| `VISION.REVIEW` | accept / reject / merge candidates | SYSTEM_ADMIN, CORPORATE_HSE, HSE_MANAGER (ALL_PLANTS); PLANT_HSE_HEAD, SAFETY_OFFICER, SUPERVISOR (OWN_PLANT) |
| `VISION.CONFIGURE` | cameras, zones, bindings, publish, settings | SYSTEM_ADMIN, ADMIN, HSE_MANAGER (ALL_PLANTS); PLANT_HSE_HEAD (OWN_PLANT) |
| `VISION_GATEWAY.ADMIN` | register / revoke / rotate gateways | SYSTEM_ADMIN, ADMIN (ALL_PLANTS) |
| `VISION_CLIP.VIEW` | open keyframes / clips (logged) | as VISION.READ |
| `VISION_CLIP.DOWNLOAD` | download clips (also needs the setting) | SYSTEM_ADMIN, HSE_MANAGER (ALL_PLANTS) |
| `VISION_PERFORMANCE.ADMIN` | auto-promote controls | SYSTEM_ADMIN, CORPORATE_HSE, HSE_MANAGER (ALL_PLANTS) |
| `VISION_PRIVACY.ADMIN` | privacy & retention, access log, dataset export | SYSTEM_ADMIN, ADMIN (ALL_PLANTS) |
| `VISION_PATROL.MANAGE` | patrol schedules / run-now | SYSTEM_ADMIN, HSE_MANAGER (ALL_PLANTS); PLANT_HSE_HEAD (OWN_PLANT) |

Script: `FE prisma/apply-vision-permissions.ts` (house pattern; throws if nobody holds `VISION.REVIEW` or `VISION_PRIVACY.ADMIN`).

---

## 7. Server pipeline behaviour

**Aggregator** (`aggregator.ingest`, inline in the ingest transaction):
- For each accepted event: binding = (camera, zone, rule) else (camera, NULL, rule); merge window = binding.mergeWindowSec ?? settings.mergeWindowSec.
- Find the open candidate for (cameraId, zoneId, ruleCode) with `lastSeenAt ≥ event.startedAt − window`, `SELECT … FOR UPDATE`. Attach (link row, eventCount+1, lastSeenAt = max, track key `trackId` added to `trackKeys`, `distinctTrackCount`, peakConfidence = max). Else create a candidate: number, area = camera.areaId, severity = binding override ?? rule default, `context.build(...)`, `templates.draft(...)`, escalation if the rule escalates.
- Late events (store-and-forward) use event time, not receive time; an event earlier than the candidate's firstSeenAt extends it backwards.
- `close_idle` job (60 s): open candidates with `lastSeenAt < now − window` → `isOpen=false`, `closedAt`; then auto-promote evaluation; then evidence retention dates for terminal ones.

**Context** (`context.build`, pure core over loaded rows):
- Live permit = `status = 'ACTIVE'` and `validFrom ≤ t < validTo` (live `validTo`), same `areaId`; "running" = `ISSUED|ACTIVE|SUSPENDED` (`ptw_ops/derived.py`). Hot work = `type = 'HOT_WORK'` or `effectiveRiskType = 'HOT_WORK'` or a HOT_WORK annexure. Fire watch assigned = `fireWatchPersonId` or `PermitControl(controlKey='fire_watch')`.
- Active isolation = `LotoExecution.status ∈ {locks_applied, verified, work_in_progress, locks_removed}` whose procedure's `equipmentId` = zone.equipmentId.
- HIRA PPE: `hira_ppe = "UNSTRUCTURED"` (no structured PPE exists); required PPE = binding.requiredPpe, made stricter by an active permit's `ppeChecklist` (wizard codes).
- Rules: HOT_WORK_NO_PERMIT — no live hot-work permit → severity HIGH + flag `NO_ACTIVE_PERMIT`; live permit without fire watch → flag `PERMIT_VALID_FIREWATCH_UNCONFIRMED`; live permit + fire watch → system-suppress (`AUTHORISED_ACTIVITY`). GUARD_ZONE_ENTRY_NO_LOTO — active isolation → system-suppress; none → HIGH + `NO_ACTIVE_ISOLATION`. Person-in-zone rules with ≥ 2 live permits in the area → `SIMOPS_OVERLAP`.

**Promotion** (`promotion.accept`): build `ObservationCreate` from the (edited) draft → `create_observation(payload, actor, db)` (the existing handler, in a savepoint) → set `sourceChannel='CCTV_AI'`, `visionCandidateId` → `ObservationAttachment` rows pointing at the Vision storage objects (keyframe → `INITIAL_PHOTO`, clip → `VIDEO`). Actor = the reviewer; for auto-promote = the plant's `serviceUserId` with `set_system_actor('vision:auto-promote')`. Description ≥ 50 chars (BBS gate). Severity = matrix suggestion; a context-raised severity passes `severityOverrideReason`.

**Escalation**: on candidate creation for `escalate` rules (VEHICLE_PERSON_PROXIMITY only when severity HIGH): `Notification` to level-0 recipients (`Area.ownerUserId`, else holders of `escalationRoles[0]` **at that plant**) + a critical `Alert` (dedupe `vision:esc:{candidateId}`), `escalationState=NOTIFIED`. Job (60 s): unacknowledged after `escalationAckSec` → next level, `ESCALATED`. Ack via the candidate endpoint or the Alert ack.

**Auto-promote state** (per binding, recomputed by the daily rollup and after each review): OFF unless the rule is eligible, the binding flag is on, `rolling30Reviewed ≥ minReviews` and `rolling30Precision ≥ threshold`; then ON (or ELIGIBLE when the flag is off but the thresholds are met). SUSPENDED when spot-check precision (≥ 10 spot checks) `< threshold − 0.05`, with an in-app notification to PERFORMANCE_ADMIN holders; stays SUSPENDED until an admin RESUMEs. Precision = accepted ÷ (accepted + rejected for FALSE_DETECTION, WRONG_CLASS, OUTSIDE_ZONE, POOR_IMAGE, NOT_A_SAFETY_ISSUE, OTHER); AUTHORISED_ACTIVITY and DUPLICATE are correct detections and are excluded; spot-check CONFIRM counts as accepted, OVERTURN as rejected.

**Retention** (daily): `retentionUntil` = final status time + accepted/rejected days; raw events older than `retentionDaysRawEvents` whose candidate is terminal and not promoted are deleted. Hold: evidence of a candidate whose observation has a `capaId` with a non-closed CAPA, or `contributedToIncidentId` with an open incident. Blob deleted via `storage.delete_storage_object`, row kept with `deletedAt`. Run summary (counts, bytes, holds) in the JobRun summary.

**Downstream**: Signal rules `XVIS-001` PPE trend, `XVIS-002` repeat zone, `XVIS-003` permit gap, `XVIS-004` SIMOPS, `XVIS-005` training link, `XVIS-006` camera blind (source token `VISION` → `VISION.READ` in `_MODULE_READ`). Daily Brief: Alert-feed cards (`vision_daily_digest`). Scorecard: `cameraPpeCompliancePct` (NULL + gap "cannot be computed" when coverage hours = 0) and `visionReviewMedianHours`. Analytics: FlowSpec `vision` over `VisionCandidate`.

---

## 8. Scheduler jobs (registered in `services/scheduler.py`)

| Job id | Interval | Work |
|---|---|---|
| `vision_pipeline_tick` | 60 s | close idle candidates, auto-promote on close, enrichment queue (with 30 s timeout), escalation ack windows, gateway OFFLINE marking, command expiry |
| `vision_patrol_tick` | 5 min | due patrol schedules → PATROL_FRAME commands |
| `vision_daily_rollup` | 1 day | performance rollup + auto-promote states, retention, heartbeat trimming |
| `vision_daily_digest` | 15 min (fires once in the 06:00–06:29 plant-local window) | Daily Brief Alert cards |

---

## 9. Ownership (parallel build)

| Area | Files |
|---|---|
| Lead | `models/vision.py`, `services/vision/{__init__,access,settings,hooks}.py`, `FE prisma/apply-vision-ddl.ts`, `main.py` registration, `core/config.py`, `licensing/registry.py`, CI, `package.json`, this file, `VISION_DECISIONS.md`, `VERIFICATION_REPORT.md` |
| Core (BE) | `routers/vision_edge.py`, `routers/vision_admin.py`, `services/vision/{device_auth,config_publish,geometry,evidence,fleet}.py`, `schemas/vision.py`, `FE prisma/apply-vision-permissions.ts`, `FE prisma/verify-vision.ts`, `scripts/vision_fake_gateway.py`, `tests/test_vision_core_*.py` |
| Pipeline (BE) | `routers/vision_review.py`, `services/vision/{aggregator,context,templates,promotion,review,escalation,performance,enrichment,patrol,retention,digest,analytics,dataset,jobs}.py`, `schemas/vision_review.py`, Signal rules `services/signal_engine/rules/vision.py`, scorecard/analytics/observation edits, `scripts/seed_vision_demo.py`, `tests/test_vision_pipeline_*.py`, `docs/vision/RULE_CATALOGUE.md`, `PRIVACY_NOTICE_TEMPLATE.md` |
| Frontend | `src/app/(dashboard)/vision/**`, `src/components/vision/**`, `src/lib/vision/**`, sidebar / registers / observation list+detail / signals / scorecard edits, Prisma mirror of the two Observation columns |
| Edge | `edge-agent/**`, `docs/vision/EDGE_INSTALL_GUIDE.md`, `docs/vision/MODEL_LICENSES.md` |
