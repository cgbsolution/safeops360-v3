# SafeOps Vision — Phase 0 diagnostic

- **Date:** 2026-11-27.
- **Scope:** read-only. No code, schema, config or data was changed. This file is the only output of the phase.
- **Live database:** the one in `safeops_360_bakend/.env`. It is the **production** Supabase, shared by every plant including the JSL Hisar client data; no staging DB exists.
  - Each probe session ran under the two guards from `tests/campaign/hira_calibration/live_db.py`: session `READ ONLY` (checked with `SHOW transaction_read_only`) and a client-side refusal of any statement that is not a read.
  - **81 statements sent, 0 refused.**
- **API host probed:** `https://safeops-api-main.epfassist.com`, with unauthenticated GETs only. **Correction (2026-11-30): this host runs an old build. It is not the current production backend, so nothing it returned is evidence about production.**
  - `/health` returned 200, and its `/openapi.json` lists 999 paths. None of them belong to the modules shipped on 23–24 November (IMS, PHA, PSI, PSSR, CSM, integrations, knowledge bank, PTW kiosk, Snap & Report).
  - This report first said the spec was incomplete, because `GET /api/observations/snap-context` answered 401. That was wrong. The 401 came from the wildcard route `GET /api/observations/{observation_id}`; a made-up id also returns 401. A 401 proves a route exists only when no wildcard route can match the path.
  - The production backend address is the `BACKEND_URL` environment variable of the Vercel project.
- **Paths below** are relative to **BE** = `safeops_360_bakend/app/` and **FE** = `safeops_360/`.

---

## 0. Where the codebase differs from what the brief assumes

Every row needs either a decision or an accepted adjustment before Phase 1. The proposed handling is in **Assumptions** and **Proposed adjustments** at the end.

| # | The brief assumes | What the code and live data show | Evidence |
|---|---|---|---|
| D1 | A **tenant** (`tenant_id`, per-tenant settings and module flags) | **There is no tenant entity.** Each deployment is single-tenant. Newer tables carry `tenantId DEFAULT 'default'`, and `QueryScope` adds `tenantId == 'default'`. The real scoping units are **Plant**, then **Area**. | BE `services/access_scope.py:31,34-88`; FE `prisma/apply-ptw-control-center-ddl.ts:6-9` |
| D2 | A **"Meridian Manufacturing Limited" demo tenant** | It is **plants `NW` and `SW`** (`prisma/seed-all.ts:81`, `seed-demo-state.ts:2`). They share the production DB with JSL-HSR (6,308 real client observations) and 59 other "Meridian" demo plants (Apparel, Retail). A seed "guard by tenant" can only be a **guard by plant code**, and it would write to production. | Live `Plant` (72 rows; 61 match `Meridian`) |
| D3 | **Azure Blob** with a private endpoint, and a storage substitute on-prem | **Supabase Storage only**: one private bucket `incident-attachments`, hard-wired in `storage.py`. There is no storage interface, no local, S3 or Azure backend, no private-endpoint handling and no blob retention or delete job. On-prem storage is not documented anywhere. | BE `services/storage.py:1-166`; `core/config.py:29-31`; `DEPLOY.md` |
| D4 | An existing **deployment-mode / air-gapped flag** that can block outbound AI | **None is effective.** Licence `deploymentMode` (`ON_PREM`\|`CLOUD`, default ON_PREM) is only echoed by `/api/licensing/status`. Outbound AI is on whenever `ANTHROPIC_API_KEY` is set. | BE `licensing/payload.py:64`; `routers/licensing.py:94`; `routers/observation_reporting.py:56-64` |
| D5 | A **source/channel field** on the observation and a **"via X" badge** | **Neither exists for observations.** Provenance is scattered: a description suffix (integration), `CaptureSubmission.convertedEntityId` (capture), and `exifData.source="snap-report"` on the photo (Snap). The only "via X" chips are in CAMS and on the field-report detail ("· via QR"). | BE `models/observation.py:128-226`; FE `src/app/(dashboard)/cams/page.tsx:117`, `src/app/(dashboard)/field-reports/[id]/page.tsx:132` |
| D6 | **"Snap Observation"** returns **one or more** observations | The feature is called **Snap & Report**. It returns **exactly one** draft per photo. Its prompt is reporter-framed ("A worker has taken a photo…") and hardcodes "stainless steel plant in India". It has **no licence gate**, writes **no `AgentInvocation`** and has no redaction step. | BE `services/observation_snap.py:229-362`; `routers/observation_reporting.py:120-221` |
| D7 | **plant → area → sub-area** | **Two levels only: Plant → Area.** `Area` has no parent, level or code. There is no sub-area, zone, bay or unit table; sub-locations are free text (`Permit.specificLocation`, `HiraEntry.subLocation`). Only **1 of 628** areas has an owner, and no code path writes `Area.ownerUserId`. | BE `models/plant.py:34-48`; `routers/plants.py:162`; live `Area` |
| D8 | Equipment can be tied to an area; there is an active-isolation record per equipment | **`Equipment` has no `areaId`** (free-text `location` only). **LOTO has no isolation-per-equipment row.** The active lockout is `LotoExecution` (open statuses), which reaches equipment only through `procedureId → LotoProcedure.equipmentId` (by value, no FK). | BE `models/equipment.py:44-84`; `models/loto.py:81-97,117-192,337-400` |
| D9 | HIRA holds **structured per-area/activity PPE** | **No structured PPE exists anywhere:**<br>• HIRA PPE is free text (`HiraEntryControl.hierarchy='PPE'` + description).<br>• `ZoneGuidance.mandatoryPpe` (free text per area) has **0 rows**.<br>• `PpeRequirementProfile` (has an `area` scope) has **0 rows**; code only queries scope `role`.<br>• On permits, `requiredPpe` is accepted but **dropped**; only the wizard's `ppeChecklist` JSON string survives.<br>• There are **four** unreconciled PPE vocabularies. | §6 |
| D10 | Permission codes such as `VISION.GATEWAY.ADMIN` | **No three-segment code exists (0 of 452).** The convention is `MODULE.ACTION`, with an underscore inside the module for sub-areas: `PTW_KIOSK.MANAGE`, `PTW_IMPAIRMENT.APPROVE`. `Permission` stores `module` and `action` as separate columns. | FE `prisma/schema.prisma:65-74`; live `Permission` |
| D11 | Signal rules named `VISION_PPE_TREND` etc.; evidence "links" | **The codes are `XCORR-NNN`, `XSTAT-NNN` and `XDQ-NNN`, and they are permanent.** Renaming one orphans its signals and overrides. `SignalEvidence` stores module, id and ref but **no link**, and the frontend renders evidence as non-clickable chips. | BE `services/signal_engine/rules/__init__.py:5-14`; FE `src/components/signals/signal-card.tsx:138-158` |
| D12 | A module "contributes a card" to the Daily Brief | **Only the Alert feed is pluggable** (`AlertDraft` → `materialise`). The numbers tiles, field pulse and ageing sections are hard-coded in both the backend and the frontend. | BE `routers/alerts.py:259-522`, `services/alerts/__init__.py:40-148`; FE `src/app/(dashboard)/dashboard/daily/daily-brief.tsx:474-540` |
| D13 | Scorecard indicators that can show "cannot be computed" **per area** | Indicators are **fixed columns on `ScorecardPeriod`, one row per site (plant) per month. There is no area dimension.** Rates and percentages are NULL when not computable; counts are `NOT NULL DEFAULT 0` and can only be marked not computable through the `gaps` JSON. Units are count, pct, rate and score only; there is no duration unit. | BE `services/scorecard/payload.py:39-95`, `models/scorecard.py:73-152` |
| D14 | Module enable/disable "per tenant", off by default | There are two layers. (1) The **signed licence ceiling**: a new `VISION` code is **not in the issued licence**, so it needs a reissue, or the router is mounted ungated as many newer routers are. (2) **`FactoryModuleEntitlement` per plant, which is opt-out**: no row means the module is on. Live, all 1,290 rows are opt-outs for the 43 `MR-*` retail plants; NW, SW and JSL-HSR have none. | BE `licensing/enforcement.py:67-121`, `licensing/factory_entitlements.py:56-71`, `main.py:150-305` |
| D15 | A device-token mechanism for machines | **There are no service accounts and no device tokens.** The closest patterns:<br>• `PtwKioskToken`: SHA-256 hash, plant scope, revoke, `lastSeenAt`. It has 0 rows and **also accepts the token in the query string**.<br>• Supplier/CSM portal tokens: expiry, access log, rate limit.<br>• The integration API key: a plaintext env var, with a `serviceUserId` actor. | BE `routers/ptw_ops.py:151-241`, `services/supplier_portal.py:35-245`, `routers/integrations.py:418-524` |
| D16 | The **licence-enforcement packaging**: container-only, private registry, .pyc/protection, offline licence token | The **offline Ed25519 licence works** (live: `ACTIVE`, validated 2026-11-27 08:56 UTC, no clock tamper). The rest does not exist yet:<br>• **No private container registry** is referenced anywhere.<br>• The image ships **plain `.py`** with no protection step.<br>• CI deploys **code, not a container**, to the Azure Web App `safeops-server`.<br>• Python versions drift: 3.11 (Dockerfile), 3.12 (nixpacks), 3.14 (CI). | BE `licensing/`, `Dockerfile`, `.github/workflows/main_safeops-server.yml` |
| D17 | Real-time notification with acknowledgement, escalation and push | The channels are **in-app `Notification`**, **email (SMTP)** and **SMS through cloud MSG91/Twilio** (one caller only). **There is no push**: `/api/devices/*` is a stub. `Alert` has an ack, but **no reusable "ack, else escalate" pattern** exists. The scheduler is **interval-only and runs jobs sequentially** (60 s loop). | §11, §12 |
| D18 | Context data exists to enrich against | **The client plant has none.** JSL-HSR has **0 permits, 0 equipment and 0 LOTO procedures**. The demo plants do: NW has 170 permits, 10 equipment and 9 LOTO procedures; SW has 155, 10 and 0. **No permit is live right now** in any plant. | Live counts, §4–§5 |

---

## 1. Observation register

**Model:** `Observation`, BE `models/observation.py:128-226` (SQLAlchemy) / FE `prisma/schema.prisma:514-620` (Prisma).
- The two mirrors differ. Prisma alone has `photoUrl`, `activePermitId` (never written), `isRepeat`, `triggeredCapaId` and others. SQLAlchemy alone has `qualityScore`, `capaId`, `antecedent` and others, added by hand DDL `prisma/apply-deferred-ddl.ts:15-20`.
- Live: **6,747 rows**. Status: CLOSED 5,889 · OPEN 687 · IN_PROGRESS 159 · ASSIGNED 12.

**Enums** (live `pg_enum`):
- `ObservationType`: `SAFE_ACT, UNSAFE_ACT, SAFE_CONDITION, UNSAFE_CONDITION`
- `ObservationStatus`: `OPEN, ASSIGNED, IN_PROGRESS, CLOSED`
- `Severity`: `LOW, MEDIUM, HIGH, CRITICAL`
- Legacy `ObservationCategory` (15 values, still dual-written by create): `PPE, HOUSEKEEPING, WORK_AT_HEIGHT, HOT_WORK, MOBILE_EQUIPMENT, ELECTRICAL, MATERIAL_HANDLING, CONFINED_SPACE, CHEMICAL_HANDLING, EMERGENCY_PREP, OTHERS, REACTIONS_OF_PEOPLE, POSITIONS_OF_PEOPLE, TOOLS_EQUIPMENT, PROCEDURES`

**Lifecycle:** the workflow engine runs module `OBSERVATION`. The create handler initiates it (BE `routers/observations.py:307-327`).
- Seeded steps (FE `prisma/seed-workflows.ts:55-64`): Submitted (MAKER) → Section Head Review (SUPERVISOR, 24 h) → Action Owner Executes (ACTION_OWNER, 168 h) → HSE Officer Verification (SAFETY_OFFICER) → HSE Manager Closure (HSE_MANAGER).
- Python writes only `CLOSED` + `closedAt`, on completion (BE `services/workflow_engine.py:633-640`). `ASSIGNED` and `IN_PROGRESS` come from the legacy TS engine (FE `src/lib/workflow/engine.ts:344-361`).
- The list page shows `WorkflowInstance.currentStepName`, not the status.

**Source / channel:** none (D5). Existing provenance markers:
- integration: description suffix plus an `IntegrationSyncLog` row (BE `services/integrations.py:1041-1050`)
- capture: `CaptureSubmission.convertedEntityType/Id` (13 observations live)
- Snap: `ObservationAttachment.exifData.source="snap-report"`, never read back
- `SeverityOverrideLog.severityOverrideSource` ∈ `OBSERVER_FORM | CAPTURE_CONVERSION | EDIT` (BE `models/observation_severity.py:71-76`)

**DuPont STOP taxonomy:**
- The six category codes are hard-coded in BE `services/observation_taxonomy.py:89-96`: `REACTIONS_OF_PEOPLE` (STOP-1), `POSITIONS_OF_PEOPLE` (STOP-2), `PPE` (STOP-3), `TOOLS_EQUIPMENT` (STOP-4), `PROCEDURES` (STOP-5), `HOUSEKEEPING` (STOP-6).
- Sub-categories live only in table `ObservationTaxonomy`: `categoryCode, categoryLabel, observationType (axis ACT|CONDITION), subCategoryCode, subCategoryLabel, stopReferenceCode, isActive, displayOrder`.
- **Live: 40 active rows.** ACT has 25 (RP 5, PP 8, PPE 3, TE 3, PR 3, HK 3). CONDITION has 15 (PPE 3, TE 4, PR 3, HK 5).
- Integrity: a composite FK from `Observation(categoryCode, subCategoryCode, taxonomyAxis)` plus a CHECK that the axis matches `type` (FE `prisma/apply-observation-taxonomy-ddl.ts:105-128`). Server gate: `validate_selection` (BE `services/observation_taxonomy.py:164-246`).
- Live PPE usage: 32 observations, `PPE_NOT_WORN` 30 and `PPE_NOT_AVAILABLE` 2.
- The full rule → sub-category mapping is in **Assumption A9**. **No sub-category fits** fire/smoke, person down, phone/distraction or restricted-zone entry.

**Evidence / attachments:** `ObservationAttachment` (BE `models/observation.py:282-300`).
- Columns: `observationId, category, fileName, storagePath, fileSize, mimeType, caption, exifData JSON, uploadedById (required User), uploadedAt, deletedAt`.
- Categories: `INITIAL_PHOTO, ACTION_EVIDENCE, VERIFICATION_PHOTO, DOCUMENT` (BE `routers/observations.py:605`). There is no video category.
- Two-phase signed upload: `POST /api/observations/{id}/attachments`, init then PUT then complete (:680-770). It needs `OBSERVATION.UPDATE`.
- Limits: 50 MB; types jpeg/png/webp/heic, **mp4/quicktime**, pdf/docx/xlsx/csv/txt.
- Server-side precedent: capture conversion inserts `ObservationAttachment` rows that point at existing storage objects (BE `routers/capture.py:882-888`).
- Live: 22 attachments (16 INITIAL_PHOTO, 6 ACTION_EVIDENCE), all images.

**Observation → CAPA:** **manual only.** `POST /api/observations/{id}/raise-capa` (BE `routers/observations.py:839-862`) calls `services/capa_spawn.spawn_capa` with:
- source `SAFETY_OBSERVATION` and severity `MODERATE`
- owner = the responsible person or the caller, due in 30 days
- idempotency on `obs.capaId`

No frontend caller was found. Live: **0 observations have `capaId`**, and 2 CAPAs carry source `SAFETY_OBSERVATION`. Nothing raises a CAPA automatically on create or close, so "CAPA hooks fire normally" (brief §5.6) means no CAPA hook fires today.

**Create path:** `create_observation(payload, user, db)` is a route handler (BE `routers/observations.py:126-366`) but a plain coroutine. Two server paths already await it in-process: capture conversion and inbound integration. It raises `HTTPException` and **does not commit**. Its gates and side effects, in order:
1. `OBSERVATION.CREATE` at the plant.
2. **Description ≥ 50 characters for UNSAFE_*** (BE `services/bbs_quality.py:12,36-44`). The schema minimum is 10.
3. STOP validation, plus the dual-write of the legacy `category`.
4. The target date may not be in the past.
5. Workers involved are required for UNSAFE_ACT at HIGH/CRITICAL.
6. **Severity is re-resolved from `SeverityMatrixRule` and `AreaHazardTier`.** Any difference needs `severityOverrideReason` (≥10 characters).
7. Numbering `SO-{year}-{plantCode}-NNNN`.
8. `SeverityOverrideLog`, then the SLA target date and its history.
9. The deroster.
10. Workflow initiate; the first task goes to a **SUPERVISOR at the plant**, else to the initiator.
11. The triage agent, an `asyncio` task that **calls the LLM when a key is set**.
12. The training-trigger outbox.

Two gaps on this path:
- **Observation is not in the hash-chained audit trail** (BE `main.py:416-452`).
- **There is no system or bot user.** The precedent is the integration path: `IntegrationEndpoint.serviceUserId` (a real User holding `OBSERVATION.CREATE`) plus `set_system_actor("integration:{code}")` (BE `routers/integrations.py:451-503`).

**List:** `GET /api/observations` has only `status_filter` and is capped at 100. The frontend list and detail pages **read Prisma directly** (FE `src/app/(dashboard)/observations/page.tsx:85-104`, `[id]/page.tsx:74-161`), so a badge or filter must be added there, not only in the API.

## 2. Snap & Report (the brief's "Snap Observation")

- **Code:** service BE `services/observation_snap.py`; router BE `routers/observation_reporting.py` (`GET /api/observations/snap-context`, `POST /snap-analyze`, `POST /snap-refine`); orchestrator `_snap_result` (:159-221). FE `src/components/observations/snap-report.tsx`, page `src/app/(field)/capture/snap/page.tsx`.
- **Input** (`SnapIn`, :120-141): `imageB64` (≤5 MB decoded), `mimeType, plantId, areaId, lat, lng, lang, note (≤500)`. Refine adds `instruction, current, history`.
- **Output:** **one** draft.
  - `{ok:false, reason: ai_disabled|bad_image|no_suggestion}`, or
  - `{ok:true, suggestion, analysis, draft, nearest}`.
  - `suggestion` carries type, STOP codes, severity (matrix vs AI with reason), title, description, hazard, consequence and immediate action.
  - `analysis` carries photo findings, fatal potential, corrective actions with control level, responsible function, closure days and questions.
  - All codes are clamped onto the real vocabularies (`clamp_ai_output`, :134-205).
- **Provider:** Anthropic SDK via `services/ai/anthropic_client._get_client()`. Configured default model `anthropic_model` (BE `core/config.py:112`); 20 s timeout, no retries. Image shrink is reused from `capture_providers.py`.
  - It **writes no `AgentInvocation`** and does no redaction; it only logs latency and tokens.
- **Switch:** `ai_enabled()` is on unless env `AI_SNAP_REPORT` is falsy, and only when an API key is set. There is **no licence gate** (the router is absent from `licensing/router_map.py`) and **no per-plant flag**.
- **Server-to-server:** **yes, as pieces with no request or user dependency:**
  - `await analyze_photo(image: bytes, stop_rows, *, lang, note, refine, timeout)` (:311-362)
  - `load_stop_rows(db)`
  - pure `clamp_ai_output`, `compose_description`, `build_analysis`
  - `observation_severity.resolve`

  An image can come from storage with `storage.download_object(path) -> bytes`. Only the router's permission check and a log line touch the user.
- **Fit for Vision:**
  - The single-draft contract and reporter framing don't match CCTV keyframes. "Additional findings" and patrol need a Vision-specific prompt that sits next to `analyze_photo` and reuses its clamping. See adjustment P11.

## 3. Area hierarchy

| Table | Columns that matter | Live |
|---|---|---|
| `Plant` (BE `models/plant.py:18-31`) | `id, code, name, location, state, unitType`. **No tenant column.** | 72 |
| `Area` (BE `models/plant.py:34-48`) | `id, name, plantId, ownerUserId`. Also `geometry JSONB`, `sortOrder` and `layoutId`, which exist **only in hand DDL** (FE `prisma/apply-ptw-control-center-ddl.ts:36-38`) and are read with raw SQL. | 628 across 56/72 plants; owner set on **1**; geometry on **0** |
| `PlantLayout` | plant image plus `widthM/heightM` (the scale used for SIMOPS distances) | 0 |
| `Building` | `factoryProfileId, siteId, buildingName…` Belongs to the Facilities profile, **not** the area hierarchy. | 72 |

Demo plants: NW 22 areas, SW 15 areas. JSL-HSR has 226.

**How other modules reference location:**

| Module | FK to Area | Free text |
|---|---|---|
| Permit | `areaId` (nullable; set on 362/364) | `location` (required), `specificLocation`, GPS |
| HiraStudy / HiraEntry | `areaId` | `scopeType`; `subLocation`, GPS |
| Observation | `areaId` (set on 6,597 / 6,744 at the 2026-11-19 probe) | — |
| CAMS Engagement/Finding | — | `siteId` + `areaOrAssetRef` (treated as an area id by the independence guard) |
| LotoProcedure | `areaId` **by value, no FK** | `area` |
| LotoExecution | — (via procedure) | `siteId` |
| Equipment | **none** | `location` (required) |
| Impairment / PtwException | `areaId` FK | — |

Implications for Vision:
- `vision_camera.area_id` → `Area.id` works.
- **`vision_zone.sub_area_id` has nothing to point at.**
- The camera zone itself is the finest location the platform will have.

## 4. PTW

- **Table:** `Permit` (BE `models/permit.py:187+`). Live: 364 rows (NW 170, SW 155, a few demo plants 2 each, **JSL-HSR 0**).
- **Type enum:** `HOT_WORK, CONFINED_SPACE, WORK_AT_HEIGHT, EXCAVATION, ELECTRICAL_LOTO, LIFTING, GENERAL_COLD`.
  - Live: HOT_WORK 76, GENERAL_COLD 64, CONFINED_SPACE 63, WORK_AT_HEIGHT 57, ELECTRICAL_LOTO 53, EXCAVATION 50, LIFTING 1.
  - Annexures can add hazards (`PermitHazardType`, incl. `HOT_WORK`). **`effectiveRiskType`** is the most stringent type, so a cold permit can carry hot work.
- **Status enum:** `DRAFT, SUBMITTED, ISSUER_APPROVED*, SAFETY_APPROVED*, PLANT_HEAD_APPROVED*, APPROVED, ISSUED, ACTIVE, SUSPENDED, WORK_COMPLETED, HANDBACK_INSPECTION, EXPIRED, CLOSED, REJECTED, CANCELLED` (* = deprecated).
  - Live: CLOSED 311, EXPIRED 49, CANCELLED 3, WORK_COMPLETED 1. **0 permits are live right now.**
- **Lifecycle:** the workflow engine writes SUBMITTED, then ISSUED (auto, after final approval), then ACTIVE on entering the CLOSURE step (stamps `activatedAt`, `executionState=IN_PROGRESS`) (BE `services/workflow_engine.py:569-616`).
  - Gates: `ptw_activation_gate.can_ptw_transition_to_active` (:76) and `ptw_closure_gate` (:47-61, :230).
  - **Work is live** when `status = ACTIVE`; SUSPENDED means paused.
- **The codebase has four definitions of a "live permit":**
  - `ptw_ops/derived.py:27-30`: `is_open` (includes SUBMITTED and EXPIRED); `RUNNING_STATUSES={ISSUED,ACTIVE,SUSPENDED}`
  - SIMOPS: `{APPROVED,ISSUED,ACTIVE,SUSPENDED}`
  - `ptw_cc.LIVE_STATUSES`
  - near-miss/incident `_detect_active_permit`: `{ACTIVE,SUBMITTED}`
- **Validity:** `validFrom/validTo` and `validityHours`.
  - Approved `PermitExtension` rows **overwrite `validTo` in place**, so always read it live.
  - Caps: hot work and confined space 24 h, others 72 h (BE `services/ptw_hazards.py:125-135`).
  - `shiftId` is set on 364/364; it references MasterItem SHIFT A/B/C/G.
- **Location:** `areaId` only, plus free text. `PermitSubjectEquipment` (equipment FK) has 5 rows. `PermitIsolation` tags are free text (3 rows).
- **Crew:** `PermitCrewMember`, with role WORKER/HELPER/SUPERVISOR/CONTRACTOR (8 rows). `ppeValidAtIssuance` is true on 0. `checkedInAt/OutAt` exist only via DDL and are set on 0.
- **Required PPE:**
  - `PermitCreate.requiredPpe` is **accepted and never persisted** (BE `routers/ptw.py:300-355`).
  - What survives is `ppeChecklist` TEXT holding a JSON `{code: bool}` over the wizard codes `helmet, shoes, goggles, gloves, …, harness, lanyard, high_vis, …` (FE `src/lib/ptw/wizard-config.ts:6-33`).
  - Live: 50/364 non-empty.
- **Fire watch:**
  - `fireWatchRequired` is set automatically for HOT_WORK (BE `services/ptw_hazards.py:141-151`). Live: true on 98.
  - `fireWatchPersonId` (User FK) is set on **6**. `standbyPersonId` also exists.
  - The Control Center counts fire watch as satisfied by either `fireWatchPersonId` or a `PermitControl(controlKey='fire_watch')` (BE `services/ptw_ops/loaders.py:195-196`).
  - **There is no fire-watch start/end time.**
- **SIMOPS:** `services/ptw_ops/simops.py` `detect()`:
  - A pair conflicts when it matches a `SimopsRule` (6 rows) and the validity windows overlap, and either `sameArea` with the same `areaId` holds or the zone-centroid distance is within `minDistanceM` (the distance check needs `PlantLayout`, which has 0 rows).
  - Output goes to `PtwException` (51 rows).
  - Two other implementations exist: `ptw_cc.simops_pairs` and `ptw_post_closure` (which writes `Permit.conflictingPermitIds`; 1 row).

## 5. LOTO and equipment coverage

- **Tables:** `LotoProcedure` (14), `LotoIsolationPoint` (39), `LotoExecution` (22), `LotoExecutionParticipant` (36) and others (BE `models/loto.py`).
  - Procedure → equipment is by value (`equipmentId` on 7/14; `areaId` on 11/14).
  - **The execution has no equipment or area column.**
- **Execution status:** `locks_applied, verified, work_in_progress, locks_removed, closed, aborted`.
  - Active = `OPEN_EXECUTION_STATUSES = {locks_applied, verified, work_in_progress, locks_removed}`; released = `{closed, aborted}` (:81-97).
  - Live: locks_applied 10, work_in_progress 2, verified 1, so **13 open**; closed 7, aborted 2.
- **Permit link:** two-way by value, `Permit.lotoExecutionId` (7 rows) and `LotoExecution.ptwId`.
- **Equipment master coverage (re-checked):**
  - **454 rows across 45 of 72 plants.** NW 10 · SW 10 · **JSL-HSR 0**.
  - **0 of 454** link to a department; no area link exists.
  - LOTO procedures: NW 9 · SW 0 · JSL-HSR 0.
  - I could not reproduce the brief's "2 of 28 plants" figure from live data. The figures above are the current ones.

## 6. HIRA — PPE requirements and `requiresPermit`

- **PPE is not structured.**
  - It exists only as `HiraEntryControl` / `HiraEntryRecommendedControl` with `hierarchy='PPE'` and a free-text description, optionally linked to a `HiraControl` library code (e.g. `CTRL_HARNESS`).
  - Nothing references `PpeType` or the PPE masters.
- **`requiresPermit`** is a column on the **library hazard** `HiraHazard`, not on entries (BE `models/hira.py:170-171`). **Live: true on 0 of 167** (gap confirmed); `permitTypes` is populated on 0.
  - On entries: `influencesPtwPermitTypes` is non-empty on 52/384 and `influencesPtwRiskLevel` is true on 34/384.
- **Other PPE stores, all empty or unused:**
  - `ZoneGuidance.mandatoryPpe` text[] per area: 0 rows.
  - `PpeRequirementProfile` (scope area/activity/permit_type…): 0 rows.
  - `PpeType.requiredForAreas`: populated on 0 of 41.
- **Four PPE vocabularies coexist:**
  - MasterItem `PPE_TYPE`: `HARD_HAT, HIGH_VIS_VEST, FALL_HARNESS…`
  - the `PpeType` catalogue: `HELMET-IS3521, VEST-HIVIS, HARNESS-FULLBODY-EN361…`
  - PTW wizard codes: `helmet, high_vis, harness`
  - ZoneGuidance free text
- **Conclusion:** `hira_ppe = UNSTRUCTURED` is the true state for every plant today.

## 7. Equipment ↔ area ↔ camera

- Equipment cannot be tied to an area (no FK). Its `location` is free text on all 454 rows.
- **No camera, CCTV, NVR, RTSP, ONVIF, field-of-view, sensor or device model exists anywhere.** "CCTV" appears only as an incident-evidence source label (BE `models/incident.py:427`).
- `routers/devices.py` is a 48-line stub for mobile push tokens. It persists nothing.

## 8. Signal Engine

- **Rules are code, not data.** `SignalRuleImpl` (BE `services/signal_engine/base.py:92-133`) has:
  - attributes: `code, name, rule_class (CORRELATION|STATISTICAL|DATA_QUALITY), category, default_severity, source_modules, window_days, default_thresholds`
  - methods: pure `evaluate(ctx) → [SignalCandidate]`, `render_narrative`, `render_action`
- **Registry:** `RULES` in `registry.py:21-27`. `sync_rule_catalog()` (`runner.py:76-116`) upserts the `SignalRule` table every run without touching `enabled`.
- **Per-deployment tuning:** `SignalRuleOverride`, via `PATCH /api/signal-rules/{code}/override`.
- **Identity:** `(tenantId, ruleCode, signalKey)`. Re-runs update and count occurrences; signals that stop firing expire; DISMISSED signals never reopen.
- **Evidence:** `SignalEvidence(sourceModule, sourceRecordId, sourceRecordRef, weight, snapshotJson)`. **No link** is stored, and the frontend chips aren't clickable.
- **Adding a source module.** There is no central enum, so the token goes in by hand:
  1. the rule's `source_modules`
  2. **`_MODULE_READ` in BE `routers/signals.py:66-78`**. If the token is missing, **non-admins silently never see the signal.**
  3. optionally the helper maps in `domain.py:33-81`
  4. FE `MODULES` (`src/app/(dashboard)/signals/page.tsx:39-42`)
  5. `signalsModule` in `src/lib/registers.ts`
- **Runs:** nightly job `signal_engine_scan`; last live run 2026-11-26 23:30. Admin on-demand: `POST /api/signal-runs/run?rule=`. The event-triggered `run_for_modules` has **no caller**.
- **Live:** 20 rules, all enabled (`XCORR-001…008, -019, -020`, `XDQ-021…024`, `XSTAT-001…006`); 232 signals; 899 evidence rows. Evidence by module: CAMS_AUDIT 123 … OBSERVATION 52, PTW 50, LOTO 13. There is no VISION or PPE token.
- **No DDL is needed** to add rules.

## 9. Daily Brief and EHS Scorecard

**Daily Brief** (`GET /api/dashboard/daily-brief`, BE `routers/alerts.py:259-522`; FE `src/app/(dashboard)/dashboard/daily/`):
- The pluggable part is the **Alert feed**. Three ways to feed it:
  - an `ImpactRule` on `DomainEvent`
  - a direct `materialise(db, AlertDraft)`
  - a Tier-1 insight rule
- **`AlertDraft` contract:** `severity critical|attention|info, title, body_text, dedupe_key (24 h), site_id, body_params (ranking: seriousPotential, overdueDays, clusterSize, escalated, confidence), impacted[{type,id,ref,label,href}], deep_link, audience_roles, expires_at`.
- **Fixed sections**, which no module can add to without editing both sides: Today's numbers (6 tiles), fieldPulse (capture only), agingWatch (RCA + CAPA), siteComparison.
- Live: `Alert` 5,346 rows, of which **2 are acknowledged**. The ALERTS router is not licence-gated.

**EHS Scorecard** (BE `services/scorecard/`; FE `src/components/scorecard/scorecard-view.tsx`):
- `INDICATORS` is a fixed tuple (`payload.py:39-86`): `key, label, unit count|pct|rate|score, band leading|lagging, goodDirection, numerator, denominator, note`.
- Each indicator is a **column on `ScorecardPeriod`**, one row per site per month; live 1,340 rows, built by the nightly `scorecard_rollup`.
- Adding an indicator takes four changes: DDL, `compute_month()`, an `Indicator` entry, and `_SUMMABLE` for counts.
- **"Cannot be computed"** works like this:
  - rates and percentages are **NULL** (`frequency_rates.pct()` returns None on a 0 denominator)
  - plus `gaps:[{indicator, reason}]`
  - the frontend renders "—" and a `DataQualityFlag` "… cannot be computed"
  - counts cannot be NULL
- Gaps attach inline only when the gap label equals the indicator label, and several existing labels don't match.

## 10. Storage

- **API** (BE `services/storage.py`, synchronous, one bucket):
  - `build_*_storage_path` builders, including the generic `build_evidence_storage_path(entity_type, entity_id, category, file_name)` → `evidence/{type}/{id}/{cat}/…`
  - `create_signed_upload_url`: **no expiry is passed**, so the Supabase default applies. The docstring's "60 s" is not true.
  - `create_signed_download_url(expires_in_sec=300)`
  - `upload_object(path, bytes, content_type)` (server push)
  - `download_object`, `delete_storage_object`
  - **There is no `exists`, list or bucket parameter.**
- **Limits are per router.**
  - The generic `/api/evidence` allows 25 MB and **rejects video**.
  - The observation, incident and PTW routes allow 50 MB including mp4.
  - Capture alone has a resumable chunked upload (2.5 MB chunks buffered in Postgres `bytea`).
- **For signed URLs the backend never sees the bytes.** A "reject unblurred evidence, write nothing" rule therefore needs either a server-side upload, or a metadata check before the URL is issued plus a hash check afterwards.
- **There is no blob deletion or retention job.** Attachment delete is soft, and the blob stays.
- **On-prem:** no adapter and no docs. The only implicit option is pointing `SUPABASE_URL` at a self-hosted Supabase.

## 11. Background jobs

- **Mechanism:** an in-house asyncio supervisor (BE `services/scheduler.py`), not a library.
  - `Job(id, label, interval_seconds, fn)` entries in `JOBS`.
  - **Interval only, no cron.** Wall-clock jobs poll a window.
  - Runs only when `SCHEDULER_ENABLED=true` (it runs in prod).
  - A **60 s loop runs due jobs one at a time**, so a slow job delays every other job.
  - Multi-instance safety: `pg_try_advisory_lock` per job. Skipped runs write no `JobRun`; manual runs bypass the lock.
- **Live:** 38 job ids ran in the last 3 days; `JobRun` has 212,758 rows.
  - 60 s: `alerts_impact_resolver`, `training_engine_resolver`, `integration_sync`
  - 5 min: `ptw_exceptions_evaluate`, `sentinel_scan`
  - 1 day: `signal_engine_scan`, `scorecard_rollup`, and others
- **No task queue.** Async work today uses:
  1. an **outbox table plus a polling job**: `DomainEvent` (5,637 rows) drained every 60 s. It is the only pattern that survives a restart.
  2. `BackgroundTasks` with polling
  3. fire-and-forget `asyncio.create_task`, used for triage
  4. `asyncio.to_thread` for SMTP
  5. Vercel cron calling a Next route that mints a JWT, which works on cloud only
- **Implications for Vision:**
  - The aggregator and the first escalation notification belong **inline in the ingest transaction**.
  - Close-out, escalation re-checks, retention and rollups are scheduler jobs, at about 1–2 minute granularity at best.

## 12. Notifications

- **Channels that exist:**
  - **In-app** `Notification` (7,588 rows; "read" is the only acknowledgement state). The shared helper is `create_notification(..., send_mail=True)` (BE `services/erm_notifications.py:61-97`).
  - **Email** via SMTP (`SMTP_HOST/PORT/USER/PASS`, `EMAIL_FROM`).
  - **SMS** via MSG91 or Twilio (cloud APIs; one caller).
  - **No push**: the devices routes are stubs.
  - A third-party messaging-app channel also exists in the codebase. It is **excluded by non-negotiable 2.** **Caution:** the PTW Control Center helper `services/ptw_ops/notify.py:41-82` sends through that channel automatically, so Vision must not reuse it.
- **Acknowledgement:**
  - `Alert` has `status new|acknowledged|resolved|muted, ackBy/ackAt`, with an audited `POST /api/alerts/{id}/ack`. Criticals can't be muted and reopen when they fire again.
  - `PtwException` also has acknowledgement fields and a `notified[]` log.
- **Escalation:**
  - Ladders are job-based and keyed on business state: impairments every 30 min, widening to the plant head after 2; MOC; ERM; deroster.
  - **None re-notifies on a missed acknowledgement.**
  - The workflow-task sweep (FE `src/lib/workflow/engine.ts:930-1059`) **has no caller**.
- **Recipient resolution:**
  - Per module, in code: by role at the plant, by area owner (1/628 set), or by per-plant config.
  - **`_users_with_role(role, plant)` falls back to every holder in every plant** when the plant has none (BE `services/erm_notifications.py:44-58`). That is wrong for plant-local CCTV alerts.
  - `AlertSubscription` and `NotificationPreference`: 0 rows.

## 13. Machine authentication

| Mechanism | Issue / store | Scope / revoke | Notes |
|---|---|---|---|
| User JWT (baseline) | HS256 `JWT_SECRET`, `sub/iat/exp`, 12 h | the user's full RBAC; no revocation | no `aud`/`iss`/type claim |
| Cron | plaintext `CRON_SECRET` → mints a JWT for `CRON_USER_ID` | — | non-constant-time compare; cloud only |
| Integration API key | env var named by `IntegrationEndpoint` (0 rows live); `hmac.compare_digest` | one endpoint, OBSERVATION only, `serviceUserId`; revoke = change the env var or disable the endpoint | idempotent on `externalId`; callers hit the backend directly |
| **PTW kiosk token** | `token_urlsafe(32)`, **SHA-256 hash**, returned once | one plant, 2 read-only GETs; `revokedAt`, `lastSeenAt` | **also accepted as `?token=`**; no expiry; 0 rows |
| Supplier / CSM portal tokens | hash + 8-char prefix; TTL 30–180 days | one record; reissue revokes | access log, per-process rate limit |
| LOTO QR token | **plaintext**, never rotated | read-only GET | — |

There is **no service-account model, API-key table, per-device credential, mTLS or request signing.** A Vision device token would follow the kiosk pattern (hash, plant scope, revoke, `lastSeenAt`), plus expiry and an access log from the portal pattern, and accept a **header only**. The Next proxy forwards session tokens only, so the Edge Agent must call the backend URL directly.

## 14. Licence enforcement and packaging

- **Licence:** a compact JWS signed with **Ed25519** (`kid vf-2026-06`, the "inaugural dev/POC" key), verified offline by the pure `evaluate_licence` (BE `licensing/validator.py:48-158`).
  - The public key is embedded (`keys.py:20-26`).
  - Clock rollback is defeated by the persisted `lastSeen`. Re-validation runs hourly.
  - Claims: `edition, enabledModules[], limits{maxSites,maxUsers,maxFactories}, licenceType, gracePeriodDays, installationBinding, bindingMode, featureFlags{}, deploymentMode`. There is no plants claim.
- **Degradation ladder:** ACTIVE → EXPIRING_SOON (≤14 d) → GRACE (fully working) → EXPIRED_LOCKED.
  - **Locked = 403 on every gated router. There is no read-only mode.**
  - Many newer routers are mounted **ungated** and keep working after lockout (loto, capture, alerts, signals, scorecard, integrations, …).
  - `assert_within_limit` has no callers.
- **Packaging:**
  - BE image: `python:3.11-slim`, non-root uid 1001, **plain `.py`** (no compile or obfuscation step), and `licence.lic` is **not** baked in.
  - FE: `deploy/Dockerfile.frontend` (non-root).
  - **No private registry** (no ACR/GHCR/push). CI deploys source to Azure App Service.
- **For the Edge Agent:**
  - Reusing the licence means **copying** `licensing/crypto.py` + `validator.py` + the public key into `/edge-agent`. That conflicts with "no dependency on the backend beyond the API contract" (see P18).
  - "Never stop local detection silently" already matches GRACE. EXPIRED_LOCKED would need an edge-specific rule: detect locally, hold the uplink, report in health.

## 15. Permissions, scope and deploy scripts

- **Naming:** `MODULE.ACTION`, two segments. Live: 452 permissions, 76 module prefixes, 0 with three segments, 52 roles.
- **Tables:**
  - `Permission(code, module, action, description)`
  - `RolePermission(roleId, permissionId, scope, conditions)`: live ALL_PLANTS 1,835 · OWN_PLANT 1,138 · OWN_DEPARTMENT 93 · OWN_RECORDS 141
  - `UserRole(scopeType PLANT|DEPARTMENT, scopeValue, validFrom/To)`
- **Check:** `can(db, user_id, code, ctx)` (BE `services/permissions.py:237-296`). Grants are additive with exact match; there is a 5-min per-process cache. Lists use `QueryScope` (plant set + `tenantId='default'`) or `RecordScope` (adds department/owner). Jobs must declare plants via `system_scope(...)`.
- **Seed pattern:** FE `prisma/apply-<mod>-permissions.ts`.
  - A `PERMISSIONS[]` array of `{code, action, description, grants[{roleCode, scope}]}`, applied by upsert.
  - Missing roles are skipped and reported. The script prints the holder matrix and **throws if nobody holds the critical action**.
  - **It writes immediately; there is no dry-run.** Removed grants are never revoked.
  - `seed-rbac.ts` is destructive; never use it on prod.
- **DDL pattern:** FE `prisma/apply-<mod>-ddl.ts`.
  - Raw idempotent SQL (`CREATE … IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, partial unique indexes), run statement by statement and not in a transaction, then checked against `information_schema`.
  - **Hand DDL is the schema of record**, SQLAlchemy is the runtime mapping, and Prisma mirrors part of it.
  - It must run **before** the backend deploys.
- **Verify pattern:** FE `prisma/verify-be.ts` etc.: SELECT-only counts, column/index presence, and unheld permissions.
- **npm convention:** `db:apply-<mod>`, `db:apply-<mod>-permissions`, `db:seed-<mod>`, `verify:<mod>`.

## 16. Shared Tier-2 Analytics component and contract

- The **Analytics Screen Contract** exists **in code only**, in FE `src/components/analytics/contract/index.ts`: `InsightRail`, `ContextKPI`, `SegmentBar`, `DataQualityFlag`. **No document exists in `docs/`.**
- **Tier 2** is the register workspace:
  - `RegisterWorkspacePane` + `WorkspaceTabs` (Register / Analytics / Signals)
  - the registry `REGISTERS` in FE `src/lib/registers.ts:40-300`
  - the Analytics tab renders `FlowAnalyticsPage` → `FlowAnalyticsView`
- **Backend:** `GET /api/analytics/{flow}` (BE `routers/flow_analytics.py:229-338`) runs a declarative `FlowSpec` in `services/analytics/specs.py` through the generic `compute_flow`. Permissions come from `_FLOW_PERMISSION`; Tier-1 linkage from `_INSIGHT_MODULE`.
- **Response type:** `FlowAnalytics` (FE `src/lib/flow-analytics.ts:61-167`): summary with nullable deltas, trend, breakdowns, ageing, sla, dataQuality, contributors, insights.
- **Adding Vision:**
  - one `SPECS` entry over `vision_candidate` (date `first_seen_at`, status, open and terminal states)
  - the permission and insight map entries
  - a `REGISTERS` / `FLOW_UI` entry
  - a register page that uses `RegisterWorkspacePane`
- **Limit:** a heatmap (shift × hour) is not one of the contract's visual types, so it would be an `analyticsExtra` pane (precedent: inspections and training).

## 17. Navigation / IA

- **Sidebar:** single file FE `src/components/layout/app-sidebar.tsx`, `SECTIONS` at :133-529.
  - `NavItem = {href, label, icon, showBadge?, permission?, exact?}`.
  - The licence module is derived from the href through FE `src/lib/licensing/route-map.ts:14-49`, so `/vision` needs a `["/vision","VISION"]` entry.
- **Groups, in order:**
  - (unlabelled)
  - **Insight** (Daily Brief, EHS Scorecard, Cross-Module Signals) = Tier 1
  - IMS / MIS
  - **Cross-cutting analysis** = Tier 3
  - **Operational Safety**
  - **Risk Management**
  - Process Safety · Contractor Safety · Knowledge Bank · ERM · BCM · Internal Controls · Vendor Risk · Insurance
  - **Facilities**
  - CAMS · BRSR · AI Assistance · People & Competency · Safety Culture · Assets & Inspection · Business Excellence · Performance · Configuration
- **Tier 2** = the register tabs. Legacy `/x/analytics` URLs redirect to `?tab=analytics` (FE `next.config.js:18-57`).
- **Enforcement:**
  - FE: `LicenceProvider.hasModule()` (per factory via `/api/licensing/modules?plantId=`), `ModuleRouteGuard`, sidebar filter (licence, then permission).
  - BE: `require_module` is attached to the routers in `ROUTER_MODULE`.

## Supporting services also checked

- **PDF:** BE `services/report_pdf.py` (fpdf2, pure Python, works air-gapped), `_Report(FPDF)` with header, footer and watermark. Example caller: `services/scorecard/export_pdf.py:79-128`.
- **Training (for `VISION_TRAINING_LINK`):** not examined in Phase 0. `TrainingAssignment` (40), `HazardToSkillMapping` (36) and `WorkerTrainingFlag` (11) exist. The PPE/area → training join is checked in Phase 5.

---

## Blockers

| # | Blocker | Blocks | What is needed |
|---|---|---|---|
| B1 | **No non-production database or API.** Every "live DB / live API" gate means production, shared with the JSL client data. Phase 1 DDL and permission scripts, the demo seed, the fake-gateway test and the ≥200 events/s load test would all run against production. | Gates 1–6 and §13 | Either a staging DB + backend, or explicit approval for (a) additive Vision DDL and permissions on prod, (b) a demo seed limited to plants NW/SW, (c) when and how to load-test prod |
| B2 | **`VISION` is not in the issued licence.** | Gating the module | Choose: reissue the licence (the signing key is on the dev machine) **or** mount the Vision routers ungated, the house precedent, with the module flag enforced in Vision's own settings |
| B3 | **No PPE detection model** (client-supplied or permissively licensed) exists. Without one, all PPE rules report `UNAVAILABLE` (per the brief). | Phase 2 gate; §13 "staged helmet violation"; demo value of PPE rules | A licensed helmet/vest model or footage + labels, or an agreement that the helmet gate item is tested with the NVR-native adapter or deferred |
| B4 | **No test hardware or footage.** | Phase 2 gate (agent against an RTSP source), `bench` sizing | A GPU or CPU test box (or a dev machine), and permission to make synthetic fixture videos (no internet photos of people) |
| B5 | **Repository layout.** There are two repos (FE with the Prisma DDL scripts and docs; BE Python), and a monorepo-root `/edge-agent` doesn't exist. The backend CI uploads the whole BE repo to App Service, so an `edge-agent/` folder there would ship with it unless it is excluded. | Phase 2 | Choose: `safeops_360_bakend/edge-agent/` (excluded from the web-app deploy) or a new third repo |
| B6 | **No private container registry and no code-protection step** exist ("reuse the platform's" is not possible). | Phase 2 packaging deliverable | A registry choice (e.g. ACR) and a protection decision (plain image, `.pyc`-only, or a compiler) |

Not blockers, but they limit value at the client:
- JSL-HSR has 0 permits, 0 equipment and 0 LOTO procedures. PTW, LOTO and guard-zone context will always be empty there until that data exists.
- Area owners are set on 1/628 areas, so "the area's responsible supervisor" has nobody to resolve to.

## Assumptions I will make unless told otherwise

- **A1. Tenant = the deployment.**
  - All `vision_*` tables carry `tenantId TEXT NOT NULL DEFAULT 'default'` and `plantId`.
  - "Per-tenant settings" becomes one `vision_settings` row, with per-plant overrides where they matter (enable, enrichment, patrol, retention). This follows the `HiraCalibrationConfig` pattern.
  - **Vision is off by default:** off unless a plant is explicitly enabled in `vision_settings`. This is on top of the licence/route gate, because `FactoryModuleEntitlement` is opt-out.
- **A2. Demo tenant = plants `NW` + `SW`.** The seed refuses to run unless every plant it touches has code `NW` or `SW`, and it refuses unless `ALLOW_DEMO_SEED=1` (the PTW Control Center precedent).
- **A3. Air-gapped flag:** a new backend setting `AIRGAPPED` (env, default `false`), overridable by licence `featureFlags.airgapped`.
  - When it is true, the Vision enrichment client is **never constructed**, and enrichment status is `DISABLED`.
  - Licence `deploymentMode=ON_PREM` alone does not mean air-gapped, because some on-prem sites have internet.
- **A4. Storage:** the existing Supabase bucket through `services/storage.py` only, prefix `evidence/vision/...` via `build_evidence_storage_path`.
  - The Edge Agent uploads evidence **through the API as multipart**, so the server checks `blur_applied` and the hash **before** calling `upload_object`. No presigned direct upload, which keeps the "nothing written" gate true.
  - Limits: clip ≤ 20 MB, keyframe ≤ 3 MB.
- **A5. Device auth:** a new `vision_gateway` token on the `PtwKioskToken` pattern:
  - a one-time enrolment code (TTL 24 h) is exchanged for a long-lived token
  - SHA-256 hash at rest, scoped to one plant + one gateway, `revokedAt`/`rotatedAt`/`lastSeenAt`
  - **header only** (`X-Vision-Device-Token`), with Edge-Agent calls going straight to the backend URL
- **A6. Creating observations:**
  - **Manual accept:** `create_observation(payload, reviewer, db)` runs as the accepting reviewer, who becomes observer and workflow initiator. This is the capture-conversion precedent.
  - **Auto-promote:** a per-plant **Vision service user** (the `IntegrationEndpoint.serviceUserId` precedent) holding `OBSERVATION.CREATE`, with `set_system_actor("vision:{gateway}")`.
  - Both run inside a savepoint and commit together with the review row.
- **A7. Source field:** add `Observation.sourceChannel TEXT NULL` + `visionCandidateId TEXT NULL` (hand DDL + SQLAlchemy + Prisma).
  - Vision writes only `CCTV_AI`; other channels are left NULL (no backfill).
  - Badge and filter go into the Prisma-reading list and detail pages, styled like the CAMS "via X" chip, and `GET /api/observations` gains a `source` filter.
- **A8. Draft templates** always produce descriptions ≥ 50 characters.
  - Severity = the matrix value. When context raises it, pass `severityOverrideReason` (the context reason) with a new `severityOverrideSource='VISION_CONTEXT'`.
- **A9. STOP mapping (existing taxonomy only; no new rows):**

  | Rule | Type | Category / sub-category |
  |---|---|---|
  | PPE_HELMET_MISSING, PPE_VEST_MISSING | UNSAFE_ACT | PPE / `PPE_NOT_WORN` |
  | WORK_AT_HEIGHT_NO_HARNESS | UNSAFE_ACT | PPE / `PPE_NOT_WORN` (alt. POSITIONS_OF_PEOPLE / `PP_FALLING_DIFFERENT_LEVEL`) |
  | ZONE_INTRUSION | UNSAFE_ACT | PROCEDURES / `PR_NOT_FOLLOWED` |
  | VEHICLE_PERSON_PROXIMITY | UNSAFE_ACT | POSITIONS_OF_PEOPLE / `PP_STRUCK_BY` |
  | PEDESTRIAN_OFF_WALKWAY | UNSAFE_ACT | POSITIONS_OF_PEOPLE / `PP_STRUCK_BY` |
  | EXIT_BLOCKED | UNSAFE_CONDITION | HOUSEKEEPING / `HK_BLOCKED_EGRESS` |
  | HOT_WORK_NO_PERMIT | UNSAFE_ACT | PROCEDURES / `PR_PERMIT_LOTO_BYPASSED` |
  | GUARD_ZONE_ENTRY_NO_LOTO | UNSAFE_ACT | PROCEDURES / `PR_PERMIT_LOTO_BYPASSED` |
  | PHONE_NEAR_MACHINERY | UNSAFE_ACT | PROCEDURES / `PR_NOT_FOLLOWED` |
  | PERSON_DOWN | — | **no fit**: see P13 |
  | SMOKE_FIRE | UNSAFE_CONDITION | TOOLS_EQUIPMENT / `TE_UNSAFE_CONDITION` (the existing `HAZARD_FALLBACK`); see P13 |
  | NVR_NATIVE_EVENT | per binding | configured per binding |
  | PATROL_VLM | from enrichment | clamped to the taxonomy by the existing `clamp_ai_output` |
- **A10. Evidence on observations:** `ObservationAttachment` rows that point at the Vision storage objects (the capture precedent).
  - Keyframe → `INITIAL_PHOTO`.
  - Clip → a new category `VIDEO` added to the allowed list. Capture's "video stored as INITIAL_PHOTO" is not copied.
- **A11. "Live permit" for context:** "authorised now" = `status='ACTIVE'` and `validFrom ≤ t < validTo`, read live. "Permit exists" = `RUNNING_STATUSES` from `ptw_ops/derived.py`.
  - Match on `areaId` only.
  - Hot-work type = `effectiveRiskType` or annexure, not just `type`.
  - Fire watch "assigned" = `fireWatchPersonId` set **or** `PermitControl(controlKey='fire_watch')`, matching the Control Center.
- **A12. "Active isolation":** a `LotoExecution` with status ∈ `OPEN_EXECUTION_STATUSES` whose procedure's `equipmentId` = the zone's equipment.
- **A13. PPE context:** `hira_ppe=UNSTRUCTURED` everywhere. Required PPE comes from the binding, made stricter by the permit's `ppeChecklist` wizard codes (`helmet`, `high_vis`, `harness`). `ZoneGuidance.mandatoryPpe` is shown as text only.
- **A14. Supervisor routing:**
  - `Area.ownerUserId` if set; else holders of `SUPERVISOR`, then `SAFETY_OFFICER`, **at that plant only**, never the all-plants fallback. Up one level = `HSE_MANAGER`, then `PLANT_HEAD`, at that plant.
  - Channels: in-app `Notification` + `Alert` (critical) + email when SMTP is configured. No SMS, push or messaging apps.
- **A15. Timing:**
  - The first escalation notification is written **inline at ingest**.
  - The acknowledgement uses the existing `Alert` ack.
  - Re-check every 60 s via a scheduler job, so escalation fires 3–4 min after the event, not at exactly 3 min.
- **A16. Aggregator:**
  - Inline in the ingest transaction: `SELECT … FOR UPDATE` on the open candidate per (camera, zone, rule).
  - Close-out is a 60 s job.
  - No new queue.
- **A17. Signal rules** use a new prefix `XVIS-NNN`:

  | Code | Brief's name |
  |---|---|
  | XVIS-001 | PPE_TREND |
  | XVIS-002 | REPEAT_ZONE |
  | XVIS-003 | PERMIT_GAP |
  | XVIS-004 | SIMOPS |
  | XVIS-005 | TRAINING_LINK |
  | XVIS-006 | CAMERA_BLIND |

  - Token `VISION` → `VISION.READ` in `_MODULE_READ`; nightly runs.
- **A18. Daily Brief:** Vision contributes **Alert-feed cards** (`materialise(AlertDraft)` with an overnight summary, escalations and suspensions). It does not add a tile section.
- **A19. Scorecard:** two new nullable columns per site-month:
  - `cameraPpeCompliancePct` (pct; NULL plus a gap when there are no coverage hours)
  - `visionReviewMedianHours` (unit `score`, labelled hours; see P15)
- **A20. Permission names:** `VISION.READ`, `VISION.REVIEW`, `VISION.CONFIGURE`, `VISION_GATEWAY.ADMIN`, `VISION_CLIP.VIEW`, `VISION_CLIP.DOWNLOAD`, `VISION_PERFORMANCE.ADMIN`, `VISION_PRIVACY.ADMIN`, `VISION_PATROL.MANAGE`.
- **A21. npm scripts:** the house names `db:apply-vision`, `db:apply-vision-permissions`, `db:seed-vision-demo`, `verify:vision`, with the brief's `vision:ddl`, `vision:permissions`, `vision:seed-demo` and `vision:verify` added as aliases.
- **A22. UI:** the existing shadcn components and portal light theme only. Enrichment output may appear on Candidate Detail, but **model name, tokens, cost and latency are logged server-side only**. This is the existing house rule for AI features.
- **A23. Components and licences, to confirm and record in `MODEL_LICENSES.md` during Phase 2:**
  - ONNX Runtime (MIT), OpenCV (Apache-2.0), shapely (BSD-3), a ByteTrack-style tracker (MIT), SQLite (public domain)
  - an RT-DETR or YOLOX person/vehicle detector (Apache-2.0 code; the weight licence checked per release)
  - YuNet face detector (licence to be confirmed)
  - **No Ultralytics packages or weights.**

## Proposed adjustments to this spec

- **P1. Tenant wording.**
  - "Per tenant" becomes "per deployment, overridable per plant".
  - §13's "0 rows for any tenant with the module disabled" becomes "0 rows for any **plant** with Vision disabled".
- **P2. Demo seed (§10).** "Demo tenant" = plants NW and SW. Their existing areas (NW 22, SW 15), permits and LOTO procedures are reused for the 2 gateways and 10 cameras; no new plants are created. The seed writes to production only with explicit approval (B1).
- **P3. Storage (§0, §3.1, §9).** Azure Blob, private endpoint and on-prem storage substitution are **not** part of v1: Vision uses `services/storage.py` (Supabase). A storage interface with an on-prem adapter (local disk or S3-compatible) is a **platform** change that every module needs. Treat it as a separate workstream; Vision code will use only `storage.py` so it can drop in.
- **P4. Evidence upload.** Multipart through the API, not a presigned direct PUT (A4). This is what makes "rejected without blur, nothing written" provable.
- **P5. Permission names** follow the two-segment convention (A20).
- **P6. Signal codes** are `XVIS-NNN` (A17). Rule codes are permanent.
- **P7. npm script names** follow the house convention, with aliases (A21).
- **P8. Location model.** Drop `vision_zone.sub_area_id`; there is no sub-area. The zone is the finest location; an optional free-text `subLocation` is kept for the observation description.
- **P9. MACHINE_GUARD / GUARD_ZONE_ENTRY_NO_LOTO.**
  - Equipment can only be validated against the plant (no area FK).
  - The rule **cannot work at JSL-HSR** (0 equipment, 0 LOTO procedures). Mark it "requires Equipment + LOTO data" in the binding UI.
- **P10. HIRA PPE.** Don't build a HIRA-PPE path in v1; it would always read empty (A13). Populating structured PPE per area (`ZoneGuidance`/`PpeRequirementProfile`) is a data and UX decision outside Vision.
- **P11. Snap enrichment.** The existing endpoint returns one draft with reporter framing and a hardcoded plant type. Vision gets its own enrichment function next to `analyze_photo`, reusing its client, clamping and grounding, with:
  - a CCTV prompt that allows multiple findings and has no plant type hardcoded
  - a write to **`AgentInvocation`** for audit
  - a gate on the AI_ASSIST licence module and on A3

  Patrol depends on this.
- **P12. Air-gapped enforcement.** Add the flag (A3); the "existing deployment-mode flag" does nothing today. Recommended separately: apply the same flag to the existing Snap, triage and capture AI paths. They would send images or text out today if a key were set on an air-gapped install. That is outside Vision's scope.
- **P13. PERSON_DOWN and SMOKE_FIRE.** They have no STOP sub-category, and the brief says not to invent one. Proposal: they are **escalation events first**. On acceptance they raise a **Near Miss** draft (or an Incident, at the reviewer's choice) instead of a forced STOP observation. Alternative: approve two new taxonomy rows.
- **P14. Daily Brief.** An Alert-feed card, not a new tile section (A18). Adding a fixed tile means editing the hard-coded payload and page.
- **P15. Scorecard (§5.10, §13).**
  - Indicators are per site per month, so "cannot be computed **for an area**" becomes "for a **plant** with no coverage hours". The per-area view lives in Vision Analytics.
  - "Median time to review" has no duration unit. Either add a `duration` unit to the scorecard contract, or use "% of camera findings reviewed within 4 h" (pct, which fits the contract). The pct version is recommended.
- **P16. Signal evidence links (§13).** Evidence chips are not clickable anywhere on the platform. Verify "evidence resolves to real records" by checking that `sourceRecordId` exists in the DB. Clickable evidence is a separate platform change.
- **P17. Real-time escalation (§5.7, §13).**
  - "Within 10 s" is met only by writing the notification inline at ingest.
  - The acknowledgement-window escalation has about 1 min granularity (A15).
  - Channels are in-app + email only; there is **no push**. On an air-gapped site that means in-app + local SMTP.
  - The UI must not promise a phone alert.
- **P18. Edge Agent licence check.** Allow the Edge Agent to **vendor** the licence verifier: copy `licensing/crypto.py`, `validator.py` and the public key, pinned by hash. Alternatively the agent trusts the licence state the server returns in `/edge/config`, but that fails offline. Vendoring is recommended.
- **P19. Copyleft beyond model weights.**
  - FFmpeg built with **libx264 is GPL**, and GStreamer and LGPL FFmpeg builds are **LGPL**.
  - Proposal: encode clips with **OpenH264** (BSD) or hardware NVENC through an LGPL-only FFmpeg build, dynamically linked. Treat GStreamer as out of v1.
  - Needs a ruling on whether dynamically linked LGPL is acceptable under non-negotiable 5.
- **P20. Performance gate.** "≥200 events/s on the standard Azure SKU" would load the production DB shared with the client. Run it on a non-prod stack, or off-hours with approval and a capped duration.
- **P21. CAPA.** "CAPA hooks fire normally" today means nothing fires automatically; CAPA from an observation is manual (`raise-capa`). Keep it that way (no new CAPA logic, per the brief). Optionally add a "Raise CAPA" action on the accepted observation that calls the existing endpoint.
- **P22. Workflow routing.** An accepted CCTV observation enters the normal 5-step workflow, and its first task goes to a SUPERVISOR at the plant. For auto-promoted observations, the Vision service user is the initiator, so it must never be the only SUPERVISOR at a plant.

## Side findings, not Vision-specific (reported, not changed)

1. **The licence private signing key sits in the backend working folder** (`safeops_360_bakend/.licence_keys/vf-2026-06.private.pem`).
   - It is correctly gitignored and not tracked, so CI deploys never contain it.
   - But **`.dockerignore` does not exclude `.licence_keys/`, `clients/*.lic` or `licence.lic`.** Today's Dockerfile copies only `app/` and `alembic/`, so it is safe. Any build that copies the whole folder (e.g. a nixpacks build from this directory) would ship the private key.
   - Suggest adding those paths to `.dockerignore` and keeping the key off build machines.
2. **The PTW kiosk token is accepted as a `?token=` query parameter** (BE `routers/ptw_ops.py:171,189`), so it can land in proxy and access logs.
3. **No automatic escalation runs for workflow tasks** (the TS sweep has no caller), and `_users_with_role` falls back to every plant.
