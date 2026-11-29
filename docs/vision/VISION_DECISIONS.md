# SafeOps Vision — Decisions

Every judgment call made while building SafeOps Vision, with the reason. "Phase 0" refers to `PHASE0_DIAGNOSTIC.md`; "A#" and "P#" refer to its assumptions and proposed adjustments.

## Answers from the product owner (2026-11-30)

| # | Question | Answer | What we did |
|---|---|---|---|
| B1 | No staging DB/API: run gates, DDL, demo seed and load tests on production? | Yes | Vision DDL rehearsed in a rolled-back transaction, then applied to prod. The permissions script and the demo seed (NW + SW only) run on prod. All gates are verified against the live DB and API. |
| B2 | `VISION` isn't in the issued licence | Yes | Registered `VISION` in `licensing/registry.py`. The routers are mounted **ungated** (the LOTO/alerts precedent). The real gates are `VisionPlantSettings.enabled` (default OFF), `VISION.*` RBAC and device tokens. The production licence file was not touched. |
| B3 | No PPE model | "Add that" | Built the PPE model slot, a model installer and a fetch script that checks SHA-256. The search for permissively licensed helmet/vest weights is recorded in `MODEL_LICENSES.md`. With no verified model installed, PPE rules report `UNAVAILABLE` and never fire; they are not faked. |
| B4 | Test hardware / footage | Not yet | Synthetic fixture videos (drawn shapes, no people) drive the replay and golden tests. Hardware sizing is a method plus dev-laptop numbers until a gateway box exists. |
| B5 | Where `/edge-agent` lives | Same repo | `safeops_360_bakend/edge-agent/`, a separate package. It is excluded from the Azure web-app artifact (`.github/workflows/main_safeops-server.yml`) and from `.dockerignore`. |
| B6 | Code protection | Protect it | The Edge Agent image compiles every module with Cython and ships only compiled extension modules. The build fails if any `edge_agent/**/*.py` remains. |

## Data model and conventions

- **D-1 House naming over the brief's snake_case.** Tables are `VisionGateway`, not `vision_gateway`: PascalCase tables, camelCase columns and TEXT+CHECK statuses. Non-negotiable 6 says to follow existing conventions, and every newer module does this (PTW Control Center, IMS, LOTO).
- **D-2 No tenant entity, so deployment + plant.** `tenantId DEFAULT 'default'` is on every table (`QueryScope` filters it), with `plantId` on operational rows. "Tenant settings" are `VisionSettings` (one row) plus `VisionPlantSettings` (per plant). (Phase 0 D1, A1)
- **D-3 Off by default, per plant.** `FactoryModuleEntitlement` is opt-out (no row means on), so it cannot express "off by default". A plant runs Vision only when its `VisionPlantSettings.enabled` is true. Ingest from a disabled plant is rejected with reason `plant_disabled`.
- **D-4 The DB enforces the privacy invariants, not only the API.**
  - `VisionEvidence` has `CHECK ("blurApplied" = true)`, so an unblurred artifact cannot be recorded by any code path.
  - `VisionReview` and `VisionClipAccessLog` are append-only by trigger.
  - `VisionCamera.streamUriRef` has a CHECK that rejects `scheme://user@…`, so credentials can never be stored server-side.
- **D-5 `VisionCandidateEvent` kept, plus a denormalised `VisionDetectionEvent.candidateId`.** The link table is the brief's many-to-many and the record of truth. The column makes the hot paths (evidence → candidate) a single lookup.
- **D-6 No sub-area table exists (Phase 0 §3).** `vision_zone.sub_area_id` became a free-text `VisionZone.subLocation`. The zone polygon is the finest location the platform has. (P8)
- **D-7 Added tables the brief didn't list:**
  - `VisionPlantSettings` (D-3)
  - `VisionGatewayHeartbeat` (the heartbeat timeline the Gateways screen needs)
  - `VisionGatewayCommand` (the agent has no inbound port, so snapshot and patrol requests ride back on the heartbeat response)
  - `VisionCameraStatusLog` (status history)
  - `VisionCameraCoverage` (online seconds per camera-day, the denominator the Scorecard's PPE indicator needs)

## Security

- **D-8 Device tokens follow the PTW kiosk-token pattern, with the gaps closed.**
  - SHA-256 at rest; plant + gateway scope; revocation checked on every request.
  - **Header only.** The kiosk token also accepts `?token=`, which leaks into logs; Vision tokens never do.
  - Enrolment codes are single-use, hashed, and expire in 24 h. Rotation is requested from the UI and executed by the agent (`POST /edge/rotate`), so the token is never shown to a person.
- **D-9 Edge evidence goes through the API as multipart, not presigned direct upload.** The server must see `blurApplied`, the bytes and their SHA-256 **before** anything is written. With a presigned PUT the bytes would reach storage first. This is what makes the gate "rejected without blur, nothing written" provable. (P4)
- **D-10 An air-gapped switch was added, because the "existing deployment-mode flag" does nothing.** `AIRGAPPED` env or licence `featureFlags.airgapped`. Licence `deploymentMode=ON_PREM` alone doesn't imply it, because some on-prem sites have internet. When it is on, the enrichment client is never constructed. (P12)

## Pipeline

- **D-11 Aggregation is inline in the ingest transaction; closing is a 60 s job.** There is no task queue in the platform, and a first notification "within 10 s" for PERSON_DOWN needs inline work anyway. (A15, A16)
- **D-12 Late events use event time.** Store-and-forward can deliver an hour late; merge windows are computed on `startedAt`, not receive time.
- **D-13 "Live permit" for context = `status = 'ACTIVE'` within `validFrom ≤ t < validTo`, read live.**
  - Phase 0 found four definitions in the codebase; ACTIVE is the only one that means "work is authorised now".
  - Hot work also counts `effectiveRiskType`/annexures, because a cold permit can carry hot work.
  - "Fire watch assigned" matches the PTW Control Center: `fireWatchPersonId` set, or `PermitControl(fire_watch)`. (A11)
- **D-14 "Active isolation" = an open `LotoExecution` reached through its procedure's `equipmentId`.** That is the only path from a lockout to a piece of equipment. (A12)
- **D-15 HIRA PPE = `UNSTRUCTURED` everywhere.** No structured PPE requirement exists live (Phase 0 §6). Required PPE comes from the binding, made stricter by an active permit's `ppeChecklist` wizard codes. (A13, P10)
- **D-16 Precision excludes AUTHORISED_ACTIVITY and DUPLICATE rejections.** Both mean the detector was right. Counting them would punish a camera for a valid permit or a duplicate review.
- **D-17 PERSON_DOWN maps to `POSITIONS_OF_PEOPLE / PP_FALLING_SAME_LEVEL`.** A person found down has fallen, and STOP-2 "Falling — same level" is the honest existing fit, so no category was invented. It is an escalation event first and is never auto-promoted. Raising a Near Miss or Incident is still open to the reviewer through the existing forms. (P13)
- **D-18 SMOKE_FIRE maps to `TOOLS_EQUIPMENT / TE_UNSAFE_CONDITION`.** This is the platform's own `HAZARD_FALLBACK` for conditions. It is labelled "secondary confirmation only" everywhere, and the copy says Vision supplements and does not replace fire detection. (A9, P13)
- **D-19 NVR_NATIVE_EVENT is auto-promote-eligible in the catalogue.** It promotes only through the explicit binding flag *and* proven per-camera precision. That is exactly the general gate, which satisfies the brief's "until precision is proven, then only via the binding flag".
- **D-20 Candidate severity is a queue priority; the observation severity is the matrix.** A promoted observation takes the `SeverityMatrixRule` suggestion. When context raised it (no permit, no isolation), the override reason is passed so the existing create gate records why. (A8)
- **D-21 Auto-promoted observations need an actor.** It is the plant's `VisionPlantSettings.serviceUserId`, following the `IntegrationEndpoint.serviceUserId` precedent, with `set_system_actor('vision:auto-promote')`. Manually accepted observations are created **as the reviewer**, who is the human observer of record (the capture-conversion precedent). (A6)

## Downstream

- **D-22 Signal codes are `XVIS-001…006`, not `VISION_*`.** Codes are the permanent identity of signals and overrides, and the engine's convention is a prefix plus a number. The brief's names are kept as rule names. (P6)
- **D-23 The Daily Brief gets Alert-feed cards, not a tile section.** The tile sections are hard-coded on both sides; the Alert feed is the platform's plug-in point. (P14)
- **D-24 Scorecard:**
  - `cameraPpeCompliancePct` is NULL (rendered "—" with a "cannot be computed" flag) when there are no coverage hours, never 0.
  - A plant that has never run Vision (no camera, not enabled) gets NULL for both indicators but **no** data-completeness gap. A module the site doesn't use is not missing data, and it must not clutter a client's scorecard banner.
  - The re-aggregation inputs are still written (as zeros), so all-sites and quarter views that mix Vision and non-Vision plants derive correctly.
  - The brief's "median time to review" is kept as `visionReviewMedianHours`, with a new `hours` unit on the indicator contract.
  - The Scorecard is per plant per month, so the brief's "cannot be computed for an area" is enforced per **plant**. The per-area view lives in Vision Analytics. (P15)
- **D-25 Escalation recipients never cross plants.** `Area.ownerUserId` (set on only 1/628 areas live), otherwise role holders **at that plant**, otherwise the next role in the chain. The platform helper `_users_with_role` falls back to all plants, which would page another factory's supervisor; Vision does not use that fallback. (A14)

## Edge Agent

- **D-26 Licence verification is vendored.** The agent has no runtime dependency on the backend. It ships a copy of the platform's Ed25519 verifier and public key, pinned by file hash. (P18)
- **D-27 Licence degradation never stops detection.**
  - On EXPIRED_LOCKED the agent keeps detecting and queueing.
  - Escalation-class events (PERSON_DOWN, SMOKE_FIRE) and heartbeats still go up.
  - Everything else waits in the queue until the licence is valid, and health reports the state.
- **D-28 Codecs avoid GPL.** libx264 is GPL, so clips are encoded with OpenH264 (BSD) or hardware encoders, or as WebM VP8/VP9 (libvpx, BSD). The contract accepts `video/mp4` and `video/webm`. (P19)
- **D-29 Episodes are capped at 60 s on the edge and merged on the server.** A 5-minute violation is several consecutive episodes, and the aggregator merges them into one candidate. That keeps evidence clips bounded and makes the gate "a 5-minute single-person helmet violation → exactly one candidate" a server guarantee.

## Integration decisions (build round 1)

- **D-30 The "name the worker" rule is waived for camera findings.**
  - **The conflict:** `create_observation` requires a named worker on a High/Critical UNSAFE_ACT. A camera never identifies anyone (non-negotiables 4 and §9.2), and person attribution is off by default. Left as is, every High/Critical camera act would fail to promote: vehicle–person proximity, hot work without a permit, guard-zone entry without LOTO, and PPE in a high-hazard area.
  - **The fix:** `routers/observations.UNIDENTIFIED_CAMERA_FINDING` is an in-process `ContextVar`, set **only** by `services/vision/promotion._create` around its own call. No HTTP payload can reach it. Ordinary creates still enforce the rule (tested).
  - **What the record says:** the observation description says "Person(s) not identified: camera finding — SafeOps Vision does not identify individuals." A reviewer may still name workers when person attribution is enabled.
- **D-31 The merge window is two-sided.** An event joins an open candidate only if `startedAt ≥ lastSeenAt − window` **and** `endedAt + window ≥ firstSeenAt`. Without the second check, an hour-old store-and-forward event would glue onto a later candidate.
- **D-32 Close-out waits 120 s after the candidate's last update,** as well as the merge window, so a store-and-forward backlog arriving in several batches lands on the right candidate.
- **D-33 Review latency is measured from `createdAt`** (the finding entering the queue), not from `firstSeenAt`. That is the time a reviewer could act on it.
- **D-34 A binding's `severityOverride` sets the queue severity only.** At promotion the severity matrix wins, unless PTW/LOTO context raised the severity (then `VISION_CONTEXT` is the override source). The `SeverityOverrideLog` CHECK was widened to allow that value.
- **D-35 Enrichment `AgentInvocation` rows are owned by the plant's service user.** With no service user configured, the call is logged server-side but no row is written.
- **D-36 Detector model ids are hidden in the UI.** Gateway detail shows detector role, version and classes, not model names, following the house rule against showing AI model names on screens.
- **D-37 The per-plant enable switch lives in Vision Settings** (CONFIGURE). It is the only way to turn Vision on for a plant, so it had to have a screen.

## Out of scope / deferred

- Gloves, goggles and masks: excluded from v1 (too small at CCTV distances); a future rule for close-mounted cameras.
- The training/fine-tuning pipeline (the COCO export is built and opt-in).
- An on-prem storage adapter: Vision uses only `services/storage.py`, so a platform-level adapter drops in later. (P3)
