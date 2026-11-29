# SafeOps Vision — rule catalogue

The 14 detection rules SafeOps Vision ships with. The schema of record is the `RULES` array in `prisma/apply-vision-ddl.ts` (seeded into `VisionRuleDef`; the rule `code` is its permanent identity). This document explains what each rule does and why it is classified the way it is. The backend test `tests/test_vision_pipeline_templates.py` checks that this mapping, the DDL and the live STOP taxonomy agree.

Contents:
1. How a rule becomes an observation
2. The catalogue (summary table)
3. Rule by rule
4. Context rules (PTW / LOTO / HIRA)
5. Auto-promotion
6. Deliberately excluded: gloves, goggles, masks
7. Notes and known limits

---

## 1. How a rule becomes an observation

1. **Edge.** The Edge Agent evaluates the rule per person/vehicle track, inside a zone (or camera-wide), on blurred frames. A track that meets the rule for its dwell time, at or above its minimum confidence and frame count, inside its active schedule, opens one *episode*. When the episode closes, the agent posts one event.
2. **Candidate.** The server merges events for the same camera, zone and rule that fall within the merge window (default 600 s, per binding). Different people in the same window stay one candidate with a distinct-track count. The candidate then gets:
   - its PTW / LOTO / HIRA context (§4);
   - a deterministic draft observation;
   - escalation, if the rule escalates.
3. **Review.** A reviewer accepts, edits, rejects or merges the candidate. Auto-promotion (§5) replaces the reviewer only for eligible rules whose measured precision allows it.
4. **Observation.** An accepted candidate becomes an ordinary Safety Observation, created through the existing create path, with `sourceChannel = 'CCTV_AI'`. Its keyframe is attached as INITIAL_PHOTO and its clip as VIDEO.

**Severity of the observation.** This is the severity-matrix suggestion for the STOP pair and the area. When the context raised the candidate above it (for example, hot work with no live permit), the context severity is kept. Its reason is then recorded with override source `VISION_CONTEXT`.

**Named workers.** An Unsafe Act at HIGH or CRITICAL needs a named worker; this is an existing create gate. A camera never identifies anyone, so a reviewer can name workers only when **person attribution** is enabled in the Vision privacy settings. Otherwise the reviewer can record a lower severity with a reason. Auto-promotion never names anyone. A candidate that needs a name therefore always waits for a human.

---

## 2. The catalogue

Column key:
- **Maturity:** PRODUCTION (ready to rely on), PILOT (needs per-site tuning), LIMITED (narrow conditions only).
- **Scope:** ZONE (needs a zone of a listed type), CAMERA (camera-wide), SERVER (no edge detection).
- **Classes:** the model classes the gateway must provide. A rule whose classes are not installed shows as unavailable and never fires.
- **Conf / dwell / cool / frames:** the default minimum confidence, dwell seconds, cooldown seconds and minimum track frames. Each binding can override them.
- **Severity:** the default severity of the candidate before context.
- **Auto:** whether the rule may ever be auto-promoted.
- **Esc:** whether it escalates in real time.

| Code | Name | Maturity | Scope / zone types | Classes | Conf / dwell / cool / frames | STOP (type · category · sub-category) | Severity | Auto | Esc |
|---|---|---|---|---|---|---|---|---|---|
| `PPE_HELMET_MISSING` | Helmet missing | PRODUCTION | ZONE: PPE_REQUIRED, HOT_WORK_AREA, HEIGHT_WORK_AREA | person, no_helmet | 0.5 / 5 / 120 / 5 | UNSAFE_ACT · PPE · PPE_NOT_WORN | MEDIUM | yes | — |
| `PPE_VEST_MISSING` | Hi-vis vest missing | PRODUCTION | ZONE: PPE_REQUIRED, VEHICLE_LANE | person, no_vest | 0.5 / 5 / 120 / 5 | UNSAFE_ACT · PPE · PPE_NOT_WORN | MEDIUM | yes | — |
| `ZONE_INTRUSION` | Restricted zone intrusion | PRODUCTION | ZONE: RESTRICTED | person | 0.5 / 3 / 300 / 3 | UNSAFE_ACT · PROCEDURES · PR_NOT_FOLLOWED | MEDIUM | yes | — |
| `VEHICLE_PERSON_PROXIMITY` | Vehicle–person proximity | PRODUCTION | CAMERA (uses VEHICLE_LANE) | person, vehicle | 0.5 / 0.5 / 60 / 2 | UNSAFE_ACT · POSITIONS_OF_PEOPLE · PP_STRUCK_BY | HIGH | yes* | when HIGH |
| `PEDESTRIAN_OFF_WALKWAY` | Pedestrian off walkway | PILOT | ZONE: PEDESTRIAN_LANE | person | 0.5 / 5 / 300 / 3 | UNSAFE_ACT · POSITIONS_OF_PEOPLE · PP_STRUCK_BY | LOW | no | — |
| `EXIT_BLOCKED` | Emergency exit blocked | PRODUCTION | ZONE: EXIT_KEEP_CLEAR | object | 0.4 / 300 / 1800 / 10 | UNSAFE_CONDITION · HOUSEKEEPING · HK_BLOCKED_EGRESS | HIGH | yes | — |
| `PERSON_DOWN` | Person down | PILOT | CAMERA | person | 0.5 / 10 / 600 / 10 | UNSAFE_ACT · POSITIONS_OF_PEOPLE · PP_FALLING_SAME_LEVEL | HIGH | **never** | always |
| `SMOKE_FIRE` | Smoke / fire (secondary confirmation) | PILOT | CAMERA | smoke, fire | 0.5 / 5 / 600 / 5 | UNSAFE_CONDITION · TOOLS_EQUIPMENT · TE_UNSAFE_CONDITION | HIGH | **never** | always |
| `HOT_WORK_NO_PERMIT` | Hot work without a valid permit | PILOT | ZONE: HOT_WORK_AREA | fire (+ welding_arc, sparks params) | 0.5 / 10 / 900 / 5 | UNSAFE_ACT · PROCEDURES · PR_PERMIT_LOTO_BYPASSED | MEDIUM (context → HIGH) | no | — |
| `WORK_AT_HEIGHT_NO_HARNESS` | Work at height without harness | PILOT | ZONE: HEIGHT_WORK_AREA | person, harness | 0.5 / 10 / 300 / 5 | UNSAFE_ACT · PPE · PPE_NOT_WORN | HIGH | no | — |
| `PHONE_NEAR_MACHINERY` | Phone use near machinery | LIMITED | ZONE: MACHINE_GUARD, VEHICLE_LANE | person, phone | 0.5 / 5 / 300 / 5 | UNSAFE_ACT · PROCEDURES · PR_NOT_FOLLOWED | MEDIUM | no | — |
| `GUARD_ZONE_ENTRY_NO_LOTO` | Guard-zone entry without LOTO | PILOT | ZONE: MACHINE_GUARD (zone needs an equipment link) | person | 0.5 / 3 / 300 / 3 | UNSAFE_ACT · PROCEDURES · PR_PERMIT_LOTO_BYPASSED | MEDIUM (context → HIGH) | no | — |
| `NVR_NATIVE_EVENT` | NVR / camera native analytics event | LIMITED | CAMERA | — (the NVR's own analytics) | 0.0 / 0 / 60 / 1 | set per binding (`paramsJson.stop`), else UNSAFE_ACT · PROCEDURES · PR_NOT_FOLLOWED, flagged "defaulted" | MEDIUM | via binding flag only | — |
| `PATROL_VLM` | Virtual safety walk finding | PILOT | SERVER | — (enrichment model) | — | from the finding, clamped to the taxonomy; fallback UNSAFE_CONDITION · HOUSEKEEPING · HK_CLUTTER_DEBRIS | LOW (or the finding's) | **never** | — |

\* `VEHICLE_PERSON_PROXIMITY` is flagged eligible. Its matrix severity is HIGH, though, so it is an Unsafe Act that needs a named worker (§1). In practice it is never auto-promoted unless the reviewer-recorded severity is lower; see §7.

All STOP pairs exist in the live `ObservationTaxonomy` (40 active rows). No taxonomy rows were added.

---

## 3. Rule by rule

### PPE_HELMET_MISSING / PPE_VEST_MISSING
- **Detection.** A person track inside the zone is classed `no_helmet` / `no_vest` in at least 60 % (`minFrameRatio`) of its frames over the dwell time. "In zone" means the bottom-centre foot point of the box is inside the polygon.
- **STOP.** PPE · PPE_NOT_WORN, an act. The person is not wearing the PPE the zone requires. That is not a condition (PPE not available) and not a reaction (adjusting PPE on seeing an observer).
- **Context.** The binding's `requiredPpe` (PTW wizard codes `helmet`, `high_vis`) is made stricter by the PPE checklist of any live permit in the area. When the permit itself lists the missing PPE, the candidate carries `PERMIT_PPE_REQUIRED`.
- **Requires** a PPE detection model on the gateway. Without one, both rules show as unavailable and never fire; they are not faked.

### ZONE_INTRUSION
- **Detection.** A person's foot point is inside a RESTRICTED zone during its active schedule. `params.targets` can add vehicles.
- **STOP.** PROCEDURES · PR_NOT_FOLLOWED. Entering a restricted area breaks the site's access rule. It is not a "position of people" finding, because the hazard inside the zone varies.
- **Context.** SIMOPS flag (§4).

### VEHICLE_PERSON_PROXIMITY
- **Detection.** Person and vehicle ground points closer than `proximityM` (needs the camera's two-point calibration), or `proximityPx` without one. Also a person in a vehicle lane while a vehicle track moves in it. Below `highBelowM` the event is HIGH.
- **STOP.** POSITIONS_OF_PEOPLE · PP_STRUCK_BY, the line-of-fire exposure the rule measures.
- **Escalation.** Only when the candidate is HIGH.

### PEDESTRIAN_OFF_WALKWAY
- **Detection.** A person outside the marked pedestrian lane in an area configured to require it.
- **STOP.** PP_STRUCK_BY, because the walkway exists to keep pedestrians out of the vehicles' path.
- **Maturity.** PILOT: lane geometry is hard to draw well from oblique cameras.

### EXIT_BLOCKED
- **Detection.** A stationary non-person object (or a vehicle) overlaps the keep-clear zone by more than `overlapPct` for 300 s.
- **STOP.** HOUSEKEEPING · HK_BLOCKED_EGRESS, the one condition rule. It needs no named worker, which is why it auto-promotes cleanly.

### PERSON_DOWN
- **Detection.** A person box turns horizontal (aspect ≥ 1.3) and stays stationary for 10 s.
- **STOP.** POSITIONS_OF_PEOPLE · PP_FALLING_SAME_LEVEL, the closest existing sub-category. Phase 0 (P13) found no exact fit and the brief forbids new taxonomy rows. The `promoteTo` column (OBSERVATION | NEAR_MISS) lets a deployment route it to a Near Miss instead.
- **Handling.** Always escalates; never auto-promoted. The finding is a prompt to check on a person, not a statistic.

### SMOKE_FIRE
- **Detection.** A smoke or fire class persists over the dwell time.
- **STOP.** TOOLS_EQUIPMENT · TE_UNSAFE_CONDITION, the platform's existing hazard fallback.
- **Handling.** Secondary confirmation only. SafeOps Vision supplements, and does not replace, fire detection systems, alarms or the site's emergency response; every escalation message says so. Always escalates; never auto-promoted.

### HOT_WORK_NO_PERMIT
- **Detection.** The edge detects flame, sparks or a welding arc in a HOT_WORK_AREA zone. The server then decides from context (§4):
  - no live hot-work permit → HIGH + `NO_ACTIVE_PERMIT`;
  - live permit with no fire watch → kept, `PERMIT_VALID_FIREWATCH_UNCONFIRMED`;
  - live permit with a fire watch → suppressed as AUTHORISED_ACTIVITY.
- **STOP.** PROCEDURES · PR_PERMIT_LOTO_BYPASSED, because the finding is the missing authorisation, not the hot work itself.

### WORK_AT_HEIGHT_NO_HARNESS
- **Detection.** A person in a HEIGHT_WORK_AREA with no overlapping harness detection over 60 % of the dwell.
- **STOP.** PPE · PPE_NOT_WORN. The alternative, POSITIONS_OF_PEOPLE · PP_FALLING_DIFFERENT_LEVEL, describes the consequence rather than the act.
- **Severity.** Default HIGH; the matrix rates the pair MEDIUM, and the observation takes the matrix value.

### PHONE_NEAR_MACHINERY
- **Detection.** A phone class held by a person inside a MACHINE_GUARD zone or vehicle lane.
- **STOP.** PROCEDURES · PR_NOT_FOLLOWED (the no-phone rule).
- **Maturity.** LIMITED: phones are small at CCTV distance, so use it only with close cameras.

### GUARD_ZONE_ENTRY_NO_LOTO
- **Detection.** A person inside a MACHINE_GUARD zone. The zone must carry `equipmentId` (DB CHECK). The server then checks the equipment's lockouts:
  - an open `LotoExecution` (locks applied / verified / work in progress / locks removed) on a procedure for that equipment → suppressed as AUTHORISED_ACTIVITY;
  - none → HIGH + `NO_ACTIVE_ISOLATION`.
- **STOP.** PROCEDURES · PR_PERMIT_LOTO_BYPASSED.
- **Data dependency.** It needs Equipment and LOTO data, so it cannot work at a plant without them (for example JSL-HSR today).

### NVR_NATIVE_EVENT
- **What it is.** Normalised third-party NVR or camera analytics (ONVIF Profile M/T, Hikvision ISAPI).
- **STOP.** Comes from the binding (`paramsJson.stop: {observationType, categoryCode, subCategoryCode}`). Without one, the draft says the mapping was defaulted so the reviewer confirms it.
- **Auto-promotion.** Only through the explicit binding flag, once per-camera precision is proven.

### PATROL_VLM
- **What it is.** A finding from the scheduled virtual safety walk: housekeeping, spills, unsafe stacking, loose cables, blocked access. The optional enrichment model reads a blurred frame.
- **STOP.** Every coded field is clamped onto the live STOP taxonomy.
- **Handling.** Never auto-promoted. Unavailable when enrichment is off or the deployment is air-gapped.

---

## 4. Context rules (PTW / LOTO / HIRA)

Context is evaluated when a candidate is created, by the pure `services/vision/context.py::evaluate`. It is snapshotted into `contextJson`:

| Term | Definition |
|---|---|
| Live permit at time *t* | `status = ACTIVE` and `validFrom ≤ t < validTo` (validTo read live), same `areaId` |
| Running permit | ISSUED, ACTIVE or SUSPENDED |
| Hot work | `type = HOT_WORK`, `effectiveRiskType = HOT_WORK`, or a HOT_WORK annexure |
| Fire watch assigned | `fireWatchPersonId`, or `PermitControl(controlKey='fire_watch')` |
| Active isolation | `LotoExecution.status` in the open set, on a procedure whose `equipmentId` is the zone's equipment |
| HIRA PPE | `UNSTRUCTURED` (no structured PPE exists); the required set = binding `requiredPpe` ∪ live permits' `ppeChecklist` |
| SIMOPS | a person-in-zone rule (helmet, vest, intrusion, off-walkway, harness, phone, guard entry) with ≥ 2 live permits in the area → `SIMOPS_OVERLAP` |

A suppressed candidate is stored as REJECTED with `suppressedByContext = true` and a system review (`SYSTEM_SUPPRESS`, `AUTHORISED_ACTIVITY`). It stays visible under the "suppressed by context" view.

Context never lowers a severity.

---

## 5. Auto-promotion

**When it can happen.** Only at close-out, and only when all of these hold:
- the rule is eligible;
- the binding is enabled and `autoPromoteEnabled`;
- the binding state is **ON**: rolling-30-day reviewed count ≥ `autoPromoteMinReviews` (default 50) and precision ≥ `autoPromoteThreshold` (default 0.90).

**Precision.** accepted ÷ (accepted + rejected for FALSE_DETECTION, WRONG_CLASS, OUTSIDE_ZONE, POOR_IMAGE, NOT_A_SAFETY_ISSUE or OTHER).
- AUTHORISED_ACTIVITY and DUPLICATE are correct detections and are excluded.
- A spot-check CONFIRM counts as accepted; an OVERTURN counts as rejected.

**Spot checks.** A sample of auto-accepted findings (default 10 %) goes to the spot-check view.

**Suspension.** If spot-check precision over ≥ 10 checks since the last state change falls below threshold − 5 points, the binding is **SUSPENDED** and performance admins at the plant are notified. It stays suspended until an admin RESUMEs it.

**Never eligible:** PERSON_DOWN, SMOKE_FIRE, PATROL_VLM. NVR_NATIVE_EVENT is eligible only through the binding flag.

---

## 6. Deliberately excluded: gloves, goggles, masks

**Not in v1.** At typical CCTV mounting heights and distances (4–8 m, wide angle, 720p–1080p), these items cover a few pixels:
- hands and gloves are routinely occluded by tools and work pieces;
- safety glasses and goggles are barely distinguishable from normal glasses, and face blurring (always applied on site, before any frame leaves the plant) removes the face region where they sit;
- masks and respirators fall in the same blurred region.

A detector would either miss them or produce false findings at a rate that would bury the review queue and teach reviewers to reject by reflex.

**Future rule.** They can be added as LIMITED rules for **close-mounted cameras** that cover a specific workstation (for example a grinding bench at 1–2 m), with a model trained on that view. They would need:
- a blur exception scoped to the eye/mouth region, which is a privacy decision for the client;
- per-camera precision proven through the normal review queue before any auto-promotion.

---

## 7. Notes and known limits

- **Worker gate.** Four rules map to HIGH or CRITICAL Unsafe Acts on the matrix: VEHICLE_PERSON_PROXIMITY, PEDESTRIAN_OFF_WALKWAY, HOT_WORK_NO_PERMIT and GUARD_ZONE_ENTRY_NO_LOTO. An area hazard tier can also lift a PPE finding to HIGH. These candidates are accepted only with named workers (person attribution on) or with a reviewer-recorded lower severity and a reason. They are never auto-promoted.
- **Late events and history.** Permit status and lockout state are read at evaluation time; LOTO has no history table. A store-and-forward event arriving hours late is checked against today's status and the event-time validity window. The snapshot records `evaluatedAt`.
- **JSL-HSR.** The plant has no permits, equipment or LOTO procedures, so PTW/LOTO context is empty there until that data exists.
