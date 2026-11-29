// DDL for SafeOps Vision (docs/vision/ARCHITECTURE.md §3).
//
//   npx tsx prisma/apply-vision-ddl.ts            (npm run db:apply-vision  — alias vision:ddl)
//   npx tsx prisma/apply-vision-ddl.ts --rehearse (runs everything inside one transaction, then ROLLS BACK)
//
// Additive and idempotent — safe to re-run, safe against prod:
//   • 21 new tables, all prefixed "Vision", each carrying tenantId DEFAULT 'default'
//     (the backend's QueryScope filters tenantId unconditionally) and, where the row
//     is operational, plantId.
//   • statuses / kinds are TEXT + CHECK (house style: no new native enums).
//   • privacy invariants enforced by the DATABASE, not only the API:
//       – VisionEvidence: CHECK ("blurApplied" = true) — an unblurred artifact cannot
//         be recorded at all;
//       – VisionClipAccessLog and VisionReview are append-only (trigger rejects
//         UPDATE / DELETE).
//   • nullable columns on two existing tables:
//       – Observation."sourceChannel" (e.g. 'CCTV_AI') + "visionCandidateId";
//       – ScorecardPeriod."cameraPpeCompliancePct" + "visionReviewMedianHours".
//     SQLAlchemy maps them; Prisma mirrors the Observation pair.
//   • the rule catalogue (VisionRuleDef). Code owns rule metadata, so re-running
//     UPDATEs name/description/defaults — but never touches bindings.
//   • the VisionSettings singleton (defaults only; existing row untouched).
//
// Permissions are separate: npx tsx prisma/apply-vision-permissions.ts
// MUST run before the backend that maps these columns is deployed.

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const REHEARSE = process.argv.includes("--rehearse");

const TENANT = `"tenantId" TEXT NOT NULL DEFAULT 'default'`;
const TS = `"createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now()`;
const inList = (xs: string[]) => xs.map((x) => `'${x}'`).join(",");

const SEV = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
const ZONE_TYPES = [
  "RESTRICTED", "PPE_REQUIRED", "VEHICLE_LANE", "PEDESTRIAN_LANE",
  "EXIT_KEEP_CLEAR", "HOT_WORK_AREA", "HEIGHT_WORK_AREA", "MACHINE_GUARD",
];
const CAND = ["PENDING_ENRICHMENT", "PENDING_REVIEW", "ACCEPTED", "AUTO_ACCEPTED", "REJECTED", "MERGED", "EXPIRED"];
const DECISIONS = [
  "ACCEPT", "ACCEPT_EDITED", "REJECT", "MERGE",
  "SPOT_CHECK_CONFIRM", "SPOT_CHECK_OVERTURN", "SYSTEM_SUPPRESS", "SYSTEM_EXPIRE",
];
const REJECT = [
  "FALSE_DETECTION", "WRONG_CLASS", "AUTHORISED_ACTIVITY", "OUTSIDE_ZONE",
  "DUPLICATE", "POOR_IMAGE", "NOT_A_SAFETY_ISSUE", "OTHER",
];
const AP = ["OFF", "ELIGIBLE", "ON", "SUSPENDED"];

const STATEMENTS: string[] = [
  // ── settings ──
  `CREATE TABLE IF NOT EXISTS "VisionSettings" (
     "id" TEXT PRIMARY KEY DEFAULT 'default', ${TENANT},
     "enrichmentEnabled" BOOLEAN NOT NULL DEFAULT false,
     "patrolEnabled" BOOLEAN NOT NULL DEFAULT false,
     "retentionDaysAccepted" INTEGER NOT NULL DEFAULT 365 CHECK ("retentionDaysAccepted" BETWEEN 1 AND 3650),
     "retentionDaysRejected" INTEGER NOT NULL DEFAULT 30 CHECK ("retentionDaysRejected" BETWEEN 1 AND 3650),
     "retentionDaysRawEvents" INTEGER NOT NULL DEFAULT 180 CHECK ("retentionDaysRawEvents" BETWEEN 1 AND 3650),
     "clipDownloadAllowed" BOOLEAN NOT NULL DEFAULT false,
     "personAttributionEnabled" BOOLEAN NOT NULL DEFAULT false,
     "datasetExportEnabled" BOOLEAN NOT NULL DEFAULT false,
     "spotCheckPct" INTEGER NOT NULL DEFAULT 10 CHECK ("spotCheckPct" BETWEEN 0 AND 100),
     "mergeWindowSec" INTEGER NOT NULL DEFAULT 600 CHECK ("mergeWindowSec" BETWEEN 30 AND 86400),
     "escalationAckSec" INTEGER NOT NULL DEFAULT 180 CHECK ("escalationAckSec" BETWEEN 30 AND 3600),
     "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
     "privacyNoticeText" TEXT,
     "updatedById" TEXT, ${TS})`,
  `CREATE TABLE IF NOT EXISTS "VisionPlantSettings" (
     "id" TEXT PRIMARY KEY, ${TENANT},
     "plantId" TEXT NOT NULL UNIQUE REFERENCES "Plant"("id") ON DELETE CASCADE,
     "enabled" BOOLEAN NOT NULL DEFAULT false,
     "enrichmentEnabled" BOOLEAN, "patrolEnabled" BOOLEAN,
     "retentionDaysAccepted" INTEGER, "retentionDaysRejected" INTEGER,
     "serviceUserId" TEXT REFERENCES "User"("id") ON DELETE SET NULL,
     "escalationRoles" TEXT[],
     "updatedById" TEXT, ${TS})`,

  // ── fleet ──
  `CREATE TABLE IF NOT EXISTS "VisionGateway" (
     "id" TEXT PRIMARY KEY, ${TENANT},
     "plantId" TEXT NOT NULL REFERENCES "Plant"("id") ON DELETE CASCADE,
     "name" TEXT NOT NULL,
     "status" TEXT NOT NULL DEFAULT 'PENDING_ENROLMENT'
        CHECK ("status" IN ('PENDING_ENROLMENT','ONLINE','DEGRADED','OFFLINE','REVOKED')),
     "agentVersion" TEXT, "configVersionApplied" INTEGER,
     "lastHeartbeatAt" TIMESTAMPTZ, "hardwareJson" JSONB, "healthJson" JSONB, "installedModels" JSONB,
     "licenseState" TEXT,
     "tokenHash" TEXT UNIQUE, "tokenPrefix" TEXT,
     "enrolmentCodeHash" TEXT UNIQUE, "enrolmentExpiresAt" TIMESTAMPTZ,
     "rotationRequested" BOOLEAN NOT NULL DEFAULT false,
     "enrolledAt" TIMESTAMPTZ, "rotatedAt" TIMESTAMPTZ, "revokedAt" TIMESTAMPTZ,
     "createdById" TEXT, ${TS})`,
  `CREATE INDEX IF NOT EXISTS "VisionGateway_plant_idx" ON "VisionGateway" ("plantId")`,
  `CREATE TABLE IF NOT EXISTS "VisionGatewayHeartbeat" (
     "id" TEXT PRIMARY KEY, ${TENANT},
     "gatewayId" TEXT NOT NULL REFERENCES "VisionGateway"("id") ON DELETE CASCADE,
     "at" TIMESTAMPTZ NOT NULL DEFAULT now(),
     "status" TEXT NOT NULL, "queueDepth" INTEGER, "configVersion" INTEGER,
     "camerasOnline" INTEGER, "camerasTotal" INTEGER, "systemJson" JSONB)`,
  `CREATE INDEX IF NOT EXISTS "VisionGatewayHeartbeat_gw_at_idx" ON "VisionGatewayHeartbeat" ("gatewayId", "at" DESC)`,
  `CREATE TABLE IF NOT EXISTS "VisionGatewayCommand" (
     "id" TEXT PRIMARY KEY, ${TENANT},
     "gatewayId" TEXT NOT NULL REFERENCES "VisionGateway"("id") ON DELETE CASCADE,
     "cameraId" TEXT,
     "kind" TEXT NOT NULL CHECK ("kind" IN ('SNAPSHOT','PATROL_FRAME')),
     "status" TEXT NOT NULL DEFAULT 'PENDING' CHECK ("status" IN ('PENDING','DELIVERED','DONE','FAILED','EXPIRED')),
     "payloadJson" JSONB, "resultJson" JSONB, "patrolRunId" TEXT, "requestedById" TEXT,
     "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
     "deliveredAt" TIMESTAMPTZ, "completedAt" TIMESTAMPTZ, "expiresAt" TIMESTAMPTZ)`,
  `CREATE INDEX IF NOT EXISTS "VisionGatewayCommand_pending_idx" ON "VisionGatewayCommand" ("gatewayId", "status")`,
  `CREATE TABLE IF NOT EXISTS "VisionCamera" (
     "id" TEXT PRIMARY KEY, ${TENANT},
     "plantId" TEXT NOT NULL REFERENCES "Plant"("id") ON DELETE CASCADE,
     "gatewayId" TEXT NOT NULL REFERENCES "VisionGateway"("id") ON DELETE CASCADE,
     "areaId" TEXT NOT NULL REFERENCES "Area"("id"),
     "name" TEXT NOT NULL, "vendor" TEXT, "model" TEXT,
     "streamUriRef" TEXT NOT NULL CHECK ("streamUriRef" !~* '^[a-z]+://[^/]*@'),
     "sampleFps" DOUBLE PRECISION NOT NULL DEFAULT 3 CHECK ("sampleFps" BETWEEN 1 AND 10),
     "status" TEXT NOT NULL DEFAULT 'PENDING' CHECK ("status" IN ('PENDING','ONLINE','OFFLINE','ERROR','DISABLED')),
     "lastFrameAt" TIMESTAMPTZ, "achievedFps" DOUBLE PRECISION,
     "snapshotStoragePath" TEXT, "snapshotAt" TIMESTAMPTZ, "snapshotWidth" INTEGER, "snapshotHeight" INTEGER,
     "fieldOfViewNote" TEXT,
     "equipmentIds" TEXT[] NOT NULL DEFAULT '{}',
     "calibrationJson" JSONB, "nativeEventsJson" JSONB,
     "active" BOOLEAN NOT NULL DEFAULT true,
     "createdById" TEXT, ${TS})`,
  `CREATE INDEX IF NOT EXISTS "VisionCamera_plant_area_idx" ON "VisionCamera" ("plantId", "areaId")`,
  `CREATE INDEX IF NOT EXISTS "VisionCamera_gateway_idx" ON "VisionCamera" ("gatewayId")`,
  `CREATE TABLE IF NOT EXISTS "VisionCameraStatusLog" (
     "id" TEXT PRIMARY KEY, ${TENANT},
     "cameraId" TEXT NOT NULL REFERENCES "VisionCamera"("id") ON DELETE CASCADE,
     "status" TEXT NOT NULL, "achievedFps" DOUBLE PRECISION, "note" TEXT,
     "at" TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS "VisionCameraStatusLog_cam_at_idx" ON "VisionCameraStatusLog" ("cameraId", "at" DESC)`,
  `CREATE TABLE IF NOT EXISTS "VisionCameraCoverage" (
     "id" TEXT PRIMARY KEY, ${TENANT},
     "plantId" TEXT NOT NULL, "cameraId" TEXT NOT NULL REFERENCES "VisionCamera"("id") ON DELETE CASCADE,
     "areaId" TEXT NOT NULL, "day" DATE NOT NULL,
     "onlineSeconds" INTEGER NOT NULL DEFAULT 0 CHECK ("onlineSeconds" BETWEEN 0 AND 86400),
     "framesProcessed" BIGINT NOT NULL DEFAULT 0,
     "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
     UNIQUE ("cameraId", "day"))`,
  `CREATE INDEX IF NOT EXISTS "VisionCameraCoverage_plant_day_idx" ON "VisionCameraCoverage" ("plantId", "day")`,
  `CREATE TABLE IF NOT EXISTS "VisionZone" (
     "id" TEXT PRIMARY KEY, ${TENANT},
     "plantId" TEXT NOT NULL,
     "cameraId" TEXT NOT NULL REFERENCES "VisionCamera"("id") ON DELETE CASCADE,
     "name" TEXT NOT NULL,
     "zoneType" TEXT NOT NULL CHECK ("zoneType" IN (${inList(ZONE_TYPES)})),
     "polygon" JSONB NOT NULL CHECK (jsonb_typeof("polygon") = 'array' AND jsonb_array_length("polygon") >= 3),
     "subLocation" TEXT,
     "equipmentId" TEXT REFERENCES "Equipment"("id") ON DELETE SET NULL,
     "active" BOOLEAN NOT NULL DEFAULT true,
     "createdById" TEXT, ${TS},
     CHECK ("zoneType" <> 'MACHINE_GUARD' OR "equipmentId" IS NOT NULL OR "active" = false))`,
  `CREATE INDEX IF NOT EXISTS "VisionZone_camera_idx" ON "VisionZone" ("cameraId")`,

  // ── rules ──
  `CREATE TABLE IF NOT EXISTS "VisionRuleDef" (
     "code" TEXT PRIMARY KEY, ${TENANT},
     "name" TEXT NOT NULL, "description" TEXT NOT NULL,
     "maturity" TEXT NOT NULL CHECK ("maturity" IN ('PRODUCTION','PILOT','LIMITED')),
     "scope" TEXT NOT NULL DEFAULT 'ZONE' CHECK ("scope" IN ('ZONE','CAMERA','SERVER')),
     "zoneTypes" TEXT[] NOT NULL DEFAULT '{}',
     "requiredModelClasses" TEXT[] NOT NULL DEFAULT '{}',
     "contextDependencies" TEXT[] NOT NULL DEFAULT '{}',
     "defaultMinConfidence" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
     "defaultDwellSec" DOUBLE PRECISION NOT NULL DEFAULT 5,
     "defaultCooldownSec" DOUBLE PRECISION NOT NULL DEFAULT 120,
     "defaultMinTrackFrames" INTEGER NOT NULL DEFAULT 3,
     "defaultParams" JSONB,
     "stopObservationType" TEXT CHECK ("stopObservationType" IS NULL OR "stopObservationType" IN ('UNSAFE_ACT','UNSAFE_CONDITION')),
     "stopCategoryCode" TEXT, "stopSubCategoryCode" TEXT,
     "defaultSeverity" TEXT NOT NULL DEFAULT 'MEDIUM' CHECK ("defaultSeverity" IN (${inList(SEV)})),
     "autoPromoteEligible" BOOLEAN NOT NULL DEFAULT false,
     "escalate" BOOLEAN NOT NULL DEFAULT false,
     "promoteTo" TEXT NOT NULL DEFAULT 'OBSERVATION' CHECK ("promoteTo" IN ('OBSERVATION','NEAR_MISS')),
     "sortOrder" INTEGER NOT NULL DEFAULT 0, ${TS})`,
  `CREATE TABLE IF NOT EXISTS "VisionRuleBinding" (
     "id" TEXT PRIMARY KEY, ${TENANT},
     "plantId" TEXT NOT NULL,
     "cameraId" TEXT NOT NULL REFERENCES "VisionCamera"("id") ON DELETE CASCADE,
     "zoneId" TEXT REFERENCES "VisionZone"("id") ON DELETE CASCADE,
     "ruleCode" TEXT NOT NULL REFERENCES "VisionRuleDef"("code"),
     "enabled" BOOLEAN NOT NULL DEFAULT true,
     "minConfidence" DOUBLE PRECISION CHECK ("minConfidence" IS NULL OR "minConfidence" BETWEEN 0 AND 1),
     "dwellSec" DOUBLE PRECISION CHECK ("dwellSec" IS NULL OR "dwellSec" >= 0),
     "cooldownSec" DOUBLE PRECISION CHECK ("cooldownSec" IS NULL OR "cooldownSec" >= 0),
     "minTrackFrames" INTEGER, "mergeWindowSec" INTEGER,
     "activeScheduleJson" JSONB,
     "severityOverride" TEXT CHECK ("severityOverride" IS NULL OR "severityOverride" IN (${inList(SEV)})),
     "requiredPpe" TEXT[], "paramsJson" JSONB,
     "autoPromoteEnabled" BOOLEAN NOT NULL DEFAULT false,
     "autoPromoteThreshold" DOUBLE PRECISION NOT NULL DEFAULT 0.90 CHECK ("autoPromoteThreshold" BETWEEN 0.5 AND 1),
     "autoPromoteMinReviews" INTEGER NOT NULL DEFAULT 50 CHECK ("autoPromoteMinReviews" >= 1),
     "autoPromoteState" TEXT NOT NULL DEFAULT 'OFF' CHECK ("autoPromoteState" IN (${inList(AP)})),
     "autoPromoteStateReason" TEXT, "autoPromoteStateChangedAt" TIMESTAMPTZ,
     "updatedById" TEXT, ${TS})`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "VisionRuleBinding_unique"
     ON "VisionRuleBinding" ("cameraId", COALESCE("zoneId", ''), "ruleCode")`,
  `CREATE TABLE IF NOT EXISTS "VisionConfigVersion" (
     "id" TEXT PRIMARY KEY, ${TENANT},
     "gatewayId" TEXT NOT NULL REFERENCES "VisionGateway"("id") ON DELETE CASCADE,
     "version" INTEGER NOT NULL,
     "payloadJson" JSONB NOT NULL, "payloadHash" TEXT NOT NULL, "diffJson" JSONB,
     "publishedAt" TIMESTAMPTZ NOT NULL DEFAULT now(), "publishedById" TEXT,
     UNIQUE ("gatewayId", "version"))`,

  // ── detections → candidates ──
  `CREATE TABLE IF NOT EXISTS "VisionDetectionEvent" (
     "id" TEXT PRIMARY KEY, ${TENANT},
     "plantId" TEXT NOT NULL,
     "idempotencyKey" TEXT NOT NULL UNIQUE,
     "gatewayId" TEXT NOT NULL REFERENCES "VisionGateway"("id") ON DELETE CASCADE,
     "cameraId" TEXT NOT NULL REFERENCES "VisionCamera"("id") ON DELETE CASCADE,
     "zoneId" TEXT, "ruleCode" TEXT NOT NULL,
     "trackId" TEXT, "trackCount" INTEGER NOT NULL DEFAULT 1,
     "episodeUuid" TEXT NOT NULL,
     "startedAt" TIMESTAMPTZ NOT NULL, "endedAt" TIMESTAMPTZ,
     "peakConfidence" DOUBLE PRECISION, "framesCount" INTEGER,
     "source" TEXT NOT NULL DEFAULT 'EDGE_DETECTOR' CHECK ("source" IN ('EDGE_DETECTOR','NVR_NATIVE','PATROL')),
     "payloadJson" JSONB, "candidateId" TEXT,
     "receivedAt" TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS "VisionDetectionEvent_cam_started_idx" ON "VisionDetectionEvent" ("cameraId", "startedAt")`,
  `CREATE INDEX IF NOT EXISTS "VisionDetectionEvent_candidate_idx" ON "VisionDetectionEvent" ("candidateId")`,
  `CREATE TABLE IF NOT EXISTS "VisionCandidate" (
     "id" TEXT PRIMARY KEY, ${TENANT},
     "plantId" TEXT NOT NULL REFERENCES "Plant"("id") ON DELETE CASCADE,
     "number" TEXT NOT NULL UNIQUE,
     "cameraId" TEXT NOT NULL REFERENCES "VisionCamera"("id") ON DELETE CASCADE,
     "areaId" TEXT NOT NULL, "zoneId" TEXT,
     "ruleCode" TEXT NOT NULL REFERENCES "VisionRuleDef"("code"),
     "source" TEXT NOT NULL DEFAULT 'EDGE_DETECTOR' CHECK ("source" IN ('EDGE_DETECTOR','NVR_NATIVE','PATROL')),
     "status" TEXT NOT NULL DEFAULT 'PENDING_ENRICHMENT' CHECK ("status" IN (${inList(CAND)})),
     "isOpen" BOOLEAN NOT NULL DEFAULT true,
     "firstSeenAt" TIMESTAMPTZ NOT NULL, "lastSeenAt" TIMESTAMPTZ NOT NULL, "closedAt" TIMESTAMPTZ,
     "eventCount" INTEGER NOT NULL DEFAULT 0, "distinctTrackCount" INTEGER NOT NULL DEFAULT 0,
     "trackKeys" TEXT[] NOT NULL DEFAULT '{}',
     "peakConfidence" DOUBLE PRECISION,
     "severity" TEXT NOT NULL DEFAULT 'MEDIUM' CHECK ("severity" IN (${inList(SEV)})),
     "contextJson" JSONB, "contextFlags" TEXT[] NOT NULL DEFAULT '{}',
     "suppressedByContext" BOOLEAN NOT NULL DEFAULT false, "suppressionReason" TEXT,
     "enrichmentStatus" TEXT NOT NULL DEFAULT 'NOT_REQUESTED'
        CHECK ("enrichmentStatus" IN ('NOT_REQUESTED','PENDING','DONE','FAILED','DISABLED')),
     "enrichmentJson" JSONB, "agentInvocationId" TEXT,
     "draftObservationJson" JSONB,
     "observationId" TEXT, "nearMissId" TEXT,
     "splitObservationIds" TEXT[] NOT NULL DEFAULT '{}',
     "mergedIntoId" TEXT, "primaryEvidenceId" TEXT, "patrolRunId" TEXT,
     "spotCheck" BOOLEAN NOT NULL DEFAULT false,
     "spotCheckResult" TEXT CHECK ("spotCheckResult" IS NULL OR "spotCheckResult" IN ('CONFIRMED','OVERTURNED')),
     "escalationState" TEXT NOT NULL DEFAULT 'NONE' CHECK ("escalationState" IN ('NONE','NOTIFIED','ACKNOWLEDGED','ESCALATED')),
     "escalationLevel" INTEGER NOT NULL DEFAULT 0,
     "escalationNotifiedAt" TIMESTAMPTZ, "escalationAckAt" TIMESTAMPTZ, "escalationAckById" TEXT,
     "alertId" TEXT,
     "reviewedAt" TIMESTAMPTZ, "reviewedById" TEXT, ${TS})`,
  // the aggregator's hot lookup: the open candidate for (camera, zone, rule)
  `CREATE INDEX IF NOT EXISTS "VisionCandidate_open_idx"
     ON "VisionCandidate" ("cameraId", COALESCE("zoneId", ''), "ruleCode", "lastSeenAt" DESC) WHERE "isOpen"`,
  // review-queue list: plant + status, newest first (10k p95 target)
  `CREATE INDEX IF NOT EXISTS "VisionCandidate_queue_idx" ON "VisionCandidate" ("plantId", "status", "severity", "firstSeenAt" DESC)`,
  `CREATE INDEX IF NOT EXISTS "VisionCandidate_observation_idx" ON "VisionCandidate" ("observationId")`,
  `CREATE TABLE IF NOT EXISTS "VisionCandidateEvent" (
     "candidateId" TEXT NOT NULL REFERENCES "VisionCandidate"("id") ON DELETE CASCADE,
     "eventId" TEXT NOT NULL REFERENCES "VisionDetectionEvent"("id") ON DELETE CASCADE,
     ${TENANT},
     "attachedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
     PRIMARY KEY ("candidateId", "eventId"))`,
  `CREATE INDEX IF NOT EXISTS "VisionCandidateEvent_event_idx" ON "VisionCandidateEvent" ("eventId")`,
  `CREATE TABLE IF NOT EXISTS "VisionEvidence" (
     "id" TEXT PRIMARY KEY, ${TENANT},
     "plantId" TEXT NOT NULL, "cameraId" TEXT,
     "eventId" TEXT, "candidateId" TEXT, "patrolRunId" TEXT, "commandId" TEXT,
     "kind" TEXT NOT NULL CHECK ("kind" IN ('KEYFRAME','KEYFRAME_ANNOTATED','CLIP','THUMB','SNAPSHOT')),
     "storagePath" TEXT NOT NULL, "mimeType" TEXT NOT NULL,
     "sha256" TEXT NOT NULL CHECK ("sha256" ~ '^[0-9a-f]{64}$'),
     "bytes" INTEGER NOT NULL CHECK ("bytes" > 0),
     "width" INTEGER, "height" INTEGER, "confidence" DOUBLE PRECISION,
     "blurApplied" BOOLEAN NOT NULL CHECK ("blurApplied" = true),
     "blurModelVersion" TEXT NOT NULL CHECK (length("blurModelVersion") > 0),
     "capturedAt" TIMESTAMPTZ NOT NULL,
     "retentionUntil" TIMESTAMPTZ, "deletedAt" TIMESTAMPTZ,
     "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS "VisionEvidence_event_idx" ON "VisionEvidence" ("eventId")`,
  `CREATE INDEX IF NOT EXISTS "VisionEvidence_candidate_idx" ON "VisionEvidence" ("candidateId")`,
  `CREATE INDEX IF NOT EXISTS "VisionEvidence_retention_idx" ON "VisionEvidence" ("retentionUntil") WHERE "deletedAt" IS NULL`,
  `CREATE TABLE IF NOT EXISTS "VisionReview" (
     "id" TEXT PRIMARY KEY, ${TENANT},
     "plantId" TEXT NOT NULL,
     "candidateId" TEXT NOT NULL REFERENCES "VisionCandidate"("id") ON DELETE CASCADE,
     "reviewerId" TEXT, "isSystem" BOOLEAN NOT NULL DEFAULT false,
     "decision" TEXT NOT NULL CHECK ("decision" IN (${inList(DECISIONS)})),
     "rejectReason" TEXT CHECK ("rejectReason" IS NULL OR "rejectReason" IN (${inList(REJECT)})),
     "note" TEXT, "editedFieldsJson" JSONB, "mergedIntoId" TEXT, "observationId" TEXT,
     "timeToDecisionMs" INTEGER,
     "decidedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
     CHECK ("decision" NOT IN ('REJECT') OR "rejectReason" IS NOT NULL),
     CHECK ("rejectReason" IS DISTINCT FROM 'OTHER' OR length(coalesce("note", '')) > 0),
     CHECK ("isSystem" OR "reviewerId" IS NOT NULL))`,
  `CREATE INDEX IF NOT EXISTS "VisionReview_candidate_idx" ON "VisionReview" ("candidateId")`,
  `CREATE TABLE IF NOT EXISTS "VisionRulePerformance" (
     "id" TEXT PRIMARY KEY, ${TENANT},
     "plantId" TEXT NOT NULL, "cameraId" TEXT NOT NULL, "ruleCode" TEXT NOT NULL, "bindingId" TEXT,
     "day" DATE NOT NULL,
     "candidates" INTEGER NOT NULL DEFAULT 0, "reviewed" INTEGER NOT NULL DEFAULT 0,
     "accepted" INTEGER NOT NULL DEFAULT 0, "autoAccepted" INTEGER NOT NULL DEFAULT 0,
     "rejected" INTEGER NOT NULL DEFAULT 0, "rejectedByReason" JSONB,
     "suppressed" INTEGER NOT NULL DEFAULT 0,
     "spotChecked" INTEGER NOT NULL DEFAULT 0, "spotOverturned" INTEGER NOT NULL DEFAULT 0,
     "precision" DOUBLE PRECISION, "medianReviewMs" INTEGER,
     "rolling30Reviewed" INTEGER NOT NULL DEFAULT 0,
     "rolling30Precision" DOUBLE PRECISION, "rolling30SpotPrecision" DOUBLE PRECISION,
     "autoPromoteState" TEXT NOT NULL DEFAULT 'OFF' CHECK ("autoPromoteState" IN (${inList(AP)})),
     "computedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
     UNIQUE ("cameraId", "ruleCode", "day"))`,

  // ── patrol ──
  `CREATE TABLE IF NOT EXISTS "VisionPatrolSchedule" (
     "id" TEXT PRIMARY KEY, ${TENANT},
     "plantId" TEXT NOT NULL,
     "cameraId" TEXT NOT NULL REFERENCES "VisionCamera"("id") ON DELETE CASCADE,
     "name" TEXT NOT NULL,
     "timesOfDay" TEXT[] NOT NULL DEFAULT '{}', "shiftCodes" TEXT[],
     "enabled" BOOLEAN NOT NULL DEFAULT true,
     "lastRunAt" TIMESTAMPTZ, "nextRunAt" TIMESTAMPTZ,
     "createdById" TEXT, ${TS})`,
  `CREATE TABLE IF NOT EXISTS "VisionPatrolRun" (
     "id" TEXT PRIMARY KEY, ${TENANT},
     "plantId" TEXT NOT NULL, "scheduleId" TEXT,
     "cameraId" TEXT NOT NULL REFERENCES "VisionCamera"("id") ON DELETE CASCADE,
     "trigger" TEXT NOT NULL DEFAULT 'SCHEDULED' CHECK ("trigger" IN ('SCHEDULED','MANUAL')),
     "status" TEXT NOT NULL DEFAULT 'REQUESTED'
        CHECK ("status" IN ('REQUESTED','FRAME_RECEIVED','ENRICHING','DONE','FAILED','SKIPPED')),
     "commandId" TEXT, "frameEvidenceId" TEXT, "enrichmentJson" JSONB, "agentInvocationId" TEXT,
     "findingsCount" INTEGER NOT NULL DEFAULT 0, "candidateIds" TEXT[] NOT NULL DEFAULT '{}',
     "error" TEXT, "requestedById" TEXT,
     "requestedAt" TIMESTAMPTZ NOT NULL DEFAULT now(), "completedAt" TIMESTAMPTZ)`,

  // ── privacy ──
  `CREATE TABLE IF NOT EXISTS "VisionClipAccessLog" (
     "id" TEXT PRIMARY KEY, ${TENANT},
     "plantId" TEXT, "userId" TEXT NOT NULL,
     "evidenceId" TEXT NOT NULL REFERENCES "VisionEvidence"("id"),
     "action" TEXT NOT NULL CHECK ("action" IN ('VIEW','DOWNLOAD')),
     "ip" TEXT, "userAgent" TEXT,
     "at" TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS "VisionClipAccessLog_evidence_idx" ON "VisionClipAccessLog" ("evidenceId", "at" DESC)`,

  // append-only guard for the two audit-grade tables
  `CREATE OR REPLACE FUNCTION vision_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
   BEGIN
     RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
   END $$`,
  `DROP TRIGGER IF EXISTS "VisionClipAccessLog_append_only" ON "VisionClipAccessLog"`,
  `CREATE TRIGGER "VisionClipAccessLog_append_only" BEFORE UPDATE OR DELETE ON "VisionClipAccessLog"
     FOR EACH ROW EXECUTE FUNCTION vision_append_only()`,
  `DROP TRIGGER IF EXISTS "VisionReview_append_only" ON "VisionReview"`,
  `CREATE TRIGGER "VisionReview_append_only" BEFORE UPDATE OR DELETE ON "VisionReview"
     FOR EACH ROW EXECUTE FUNCTION vision_append_only()`,

  // ── existing tables: nullable additions ──
  `ALTER TABLE "Observation" ADD COLUMN IF NOT EXISTS "sourceChannel" TEXT`,
  `ALTER TABLE "Observation" ADD COLUMN IF NOT EXISTS "visionCandidateId" TEXT`,
  `CREATE INDEX IF NOT EXISTS "Observation_sourceChannel_idx" ON "Observation" ("sourceChannel") WHERE "sourceChannel" IS NOT NULL`,
  `ALTER TABLE "ScorecardPeriod" ADD COLUMN IF NOT EXISTS "cameraPpeCompliancePct" DOUBLE PRECISION`,
  `ALTER TABLE "ScorecardPeriod" ADD COLUMN IF NOT EXISTS "visionReviewMedianHours" DOUBLE PRECISION`,

  // ── settings singleton ──
  `INSERT INTO "VisionSettings" ("id") VALUES ('default') ON CONFLICT ("id") DO NOTHING`,

  // ── lead additions (round 2) ──
  // Optional full-body blur for sensitive cameras / zones (BRIEF §3.1 privacy). The edge
  // blurs whole person boxes, not just faces, where either flag is set.
  `ALTER TABLE "VisionCamera" ADD COLUMN IF NOT EXISTS "fullBodyBlur" BOOLEAN NOT NULL DEFAULT false`,
  `ALTER TABLE "VisionZone" ADD COLUMN IF NOT EXISTS "fullBodyBlur" BOOLEAN NOT NULL DEFAULT false`,
  // Token rotation overlap: the token that authenticated a rotate stays valid for a
  // short window, so a gateway whose rotate reply was lost is not locked out.
  `ALTER TABLE "VisionGateway" ADD COLUMN IF NOT EXISTS "previousTokenHash" TEXT`,
  `ALTER TABLE "VisionGateway" ADD COLUMN IF NOT EXISTS "previousTokenExpiresAt" TIMESTAMPTZ`,
  `CREATE INDEX IF NOT EXISTS "VisionGateway_previousToken_idx" ON "VisionGateway" ("previousTokenHash")
     WHERE "previousTokenHash" IS NOT NULL`,

  // ── pipeline additions ──
  // SeverityOverrideLog.source gains 'VISION_CONTEXT' (a camera finding whose PTW/LOTO
  // context raised it above the severity-matrix suggestion). The live CHECK
  // ck_SeverityOverrideLog_source (apply-observation-severity-ddl.ts) allows only
  // OBSERVER_FORM | CAPTURE_CONVERSION | EDIT, so a promotion carrying the new source
  // would fail inside create_observation. One DO block = one atomic statement; re-running
  // it is a no-op in effect, and re-running the severity DDL keeps this wider CHECK
  // (its ADD is skipped on duplicate_object).
  `DO $$ BEGIN
     ALTER TABLE "SeverityOverrideLog" DROP CONSTRAINT IF EXISTS "ck_SeverityOverrideLog_source";
     ALTER TABLE "SeverityOverrideLog" ADD CONSTRAINT "ck_SeverityOverrideLog_source"
       CHECK ("source" IN ('OBSERVER_FORM', 'CAPTURE_CONVERSION', 'EDIT', 'VISION_CONTEXT'));
   END $$`,
];

// ── rule catalogue (§6). STOP mapping = docs/vision/RULE_CATALOGUE.md (existing taxonomy only) ──
type Rule = {
  code: string; name: string; description: string; maturity: "PRODUCTION" | "PILOT" | "LIMITED";
  scope: "ZONE" | "CAMERA" | "SERVER"; zoneTypes: string[]; classes: string[]; context: string[];
  conf: number; dwell: number; cooldown: number; frames: number; params: Record<string, unknown> | null;
  obsType: string | null; cat: string | null; sub: string | null; severity: string;
  autoPromote: boolean; escalate: boolean;
};
const RULES: Rule[] = [
  { code: "PPE_HELMET_MISSING", name: "Helmet missing", maturity: "PRODUCTION", scope: "ZONE",
    description: "A person track inside a PPE-required zone is classed no_helmet in at least 60% of its frames over the dwell time.",
    zoneTypes: ["PPE_REQUIRED", "HOT_WORK_AREA", "HEIGHT_WORK_AREA"], classes: ["person", "no_helmet"], context: ["PTW"],
    conf: 0.5, dwell: 5, cooldown: 120, frames: 5, params: { minFrameRatio: 0.6 },
    obsType: "UNSAFE_ACT", cat: "PPE", sub: "PPE_NOT_WORN", severity: "MEDIUM", autoPromote: true, escalate: false },
  { code: "PPE_VEST_MISSING", name: "Hi-vis vest missing", maturity: "PRODUCTION", scope: "ZONE",
    description: "A person track inside a PPE-required zone is classed no_vest in at least 60% of its frames over the dwell time.",
    zoneTypes: ["PPE_REQUIRED", "VEHICLE_LANE"], classes: ["person", "no_vest"], context: ["PTW"],
    conf: 0.5, dwell: 5, cooldown: 120, frames: 5, params: { minFrameRatio: 0.6 },
    obsType: "UNSAFE_ACT", cat: "PPE", sub: "PPE_NOT_WORN", severity: "MEDIUM", autoPromote: true, escalate: false },
  { code: "ZONE_INTRUSION", name: "Restricted zone intrusion", maturity: "PRODUCTION", scope: "ZONE",
    description: "A person (or vehicle, per binding) has its foot point inside a restricted zone during the active schedule.",
    zoneTypes: ["RESTRICTED"], classes: ["person"], context: ["PTW"],
    conf: 0.5, dwell: 3, cooldown: 300, frames: 3, params: { targets: ["person"] },
    obsType: "UNSAFE_ACT", cat: "PROCEDURES", sub: "PR_NOT_FOLLOWED", severity: "MEDIUM", autoPromote: true, escalate: false },
  { code: "VEHICLE_PERSON_PROXIMITY", name: "Vehicle–person proximity", maturity: "PRODUCTION", scope: "CAMERA",
    description: "Person and vehicle ground points closer than the calibrated distance, or a person in a vehicle lane while a vehicle track moves in it. HIGH severity escalates.",
    zoneTypes: ["VEHICLE_LANE"], classes: ["person", "vehicle"], context: [],
    conf: 0.5, dwell: 0.5, cooldown: 60, frames: 2, params: { proximityM: 3.0, proximityPx: 120, highBelowM: 1.5 },
    obsType: "UNSAFE_ACT", cat: "POSITIONS_OF_PEOPLE", sub: "PP_STRUCK_BY", severity: "HIGH", autoPromote: true, escalate: true },
  { code: "PEDESTRIAN_OFF_WALKWAY", name: "Pedestrian off walkway", maturity: "PILOT", scope: "ZONE",
    description: "A person outside the marked pedestrian lane in an area configured to require it.",
    zoneTypes: ["PEDESTRIAN_LANE"], classes: ["person"], context: [],
    conf: 0.5, dwell: 5, cooldown: 300, frames: 3, params: null,
    obsType: "UNSAFE_ACT", cat: "POSITIONS_OF_PEOPLE", sub: "PP_STRUCK_BY", severity: "LOW", autoPromote: false, escalate: false },
  { code: "EXIT_BLOCKED", name: "Emergency exit blocked", maturity: "PRODUCTION", scope: "ZONE",
    description: "A stationary non-person object (or a vehicle) overlaps a keep-clear exit zone by more than the configured share for the dwell time.",
    zoneTypes: ["EXIT_KEEP_CLEAR"], classes: ["object"], context: [],
    conf: 0.4, dwell: 300, cooldown: 1800, frames: 10, params: { overlapPct: 0.2 },
    obsType: "UNSAFE_CONDITION", cat: "HOUSEKEEPING", sub: "HK_BLOCKED_EGRESS", severity: "HIGH", autoPromote: true, escalate: false },
  { code: "PERSON_DOWN", name: "Person down", maturity: "PILOT", scope: "CAMERA",
    description: "A person bounding box turns horizontal and stays stationary for the dwell time. Escalates immediately to people; never auto-promoted.",
    zoneTypes: [], classes: ["person"], context: [],
    conf: 0.5, dwell: 10, cooldown: 600, frames: 10, params: { aspectRatioMin: 1.3 },
    obsType: "UNSAFE_ACT", cat: "POSITIONS_OF_PEOPLE", sub: "PP_FALLING_SAME_LEVEL", severity: "HIGH", autoPromote: false, escalate: true },
  { code: "SMOKE_FIRE", name: "Smoke / fire (secondary confirmation)", maturity: "PILOT", scope: "CAMERA",
    description: "A smoke or fire class persists over the dwell time. Secondary confirmation only — does not replace fire detection or alarms. Escalates immediately; never auto-promoted.",
    zoneTypes: [], classes: ["smoke", "fire"], context: [],
    conf: 0.5, dwell: 5, cooldown: 600, frames: 5, params: { classes: ["smoke", "fire"] },
    obsType: "UNSAFE_CONDITION", cat: "TOOLS_EQUIPMENT", sub: "TE_UNSAFE_CONDITION", severity: "HIGH", autoPromote: false, escalate: true },
  { code: "HOT_WORK_NO_PERMIT", name: "Hot work without a valid permit", maturity: "PILOT", scope: "ZONE",
    description: "Flame / sparks / welding arc in a hot-work area (edge); the server raises severity when no valid hot-work permit covers the area and time.",
    zoneTypes: ["HOT_WORK_AREA"], classes: ["fire"], context: ["PTW"],
    conf: 0.5, dwell: 10, cooldown: 900, frames: 5, params: { classes: ["fire", "welding_arc", "sparks"] },
    obsType: "UNSAFE_ACT", cat: "PROCEDURES", sub: "PR_PERMIT_LOTO_BYPASSED", severity: "MEDIUM", autoPromote: false, escalate: false },
  { code: "WORK_AT_HEIGHT_NO_HARNESS", name: "Work at height without harness", maturity: "PILOT", scope: "ZONE",
    description: "A person in a work-at-height area with no overlapping harness detection over the dwell time.",
    zoneTypes: ["HEIGHT_WORK_AREA"], classes: ["person", "harness"], context: ["PTW"],
    conf: 0.5, dwell: 10, cooldown: 300, frames: 5, params: { minFrameRatio: 0.6 },
    obsType: "UNSAFE_ACT", cat: "PPE", sub: "PPE_NOT_WORN", severity: "HIGH", autoPromote: false, escalate: false },
  { code: "PHONE_NEAR_MACHINERY", name: "Phone use near machinery", maturity: "LIMITED", scope: "ZONE",
    description: "A phone class held by a person inside a machine-guard zone or vehicle lane.",
    zoneTypes: ["MACHINE_GUARD", "VEHICLE_LANE"], classes: ["person", "phone"], context: [],
    conf: 0.5, dwell: 5, cooldown: 300, frames: 5, params: null,
    obsType: "UNSAFE_ACT", cat: "PROCEDURES", sub: "PR_NOT_FOLLOWED", severity: "MEDIUM", autoPromote: false, escalate: false },
  { code: "GUARD_ZONE_ENTRY_NO_LOTO", name: "Guard-zone entry without LOTO", maturity: "PILOT", scope: "ZONE",
    description: "A person inside a machine-guard zone (edge); the server sets HIGH when the linked equipment has no active isolation, and suppresses when it does.",
    zoneTypes: ["MACHINE_GUARD"], classes: ["person"], context: ["LOTO", "EQUIPMENT"],
    conf: 0.5, dwell: 3, cooldown: 300, frames: 3, params: null,
    obsType: "UNSAFE_ACT", cat: "PROCEDURES", sub: "PR_PERMIT_LOTO_BYPASSED", severity: "MEDIUM", autoPromote: false, escalate: false },
  { code: "NVR_NATIVE_EVENT", name: "NVR / camera native analytics event", maturity: "LIMITED", scope: "CAMERA",
    description: "A normalised third-party NVR or camera analytics event (ONVIF Profile M/T, Hikvision ISAPI). STOP mapping is set per binding. Auto-promotion only through the explicit binding flag once per-camera precision is proven.",
    zoneTypes: [], classes: [], context: [],
    conf: 0.0, dwell: 0, cooldown: 60, frames: 1, params: null,
    obsType: null, cat: null, sub: null, severity: "MEDIUM", autoPromote: true, escalate: false },
  { code: "PATROL_VLM", name: "Virtual safety walk finding", maturity: "PILOT", scope: "SERVER",
    description: "A finding from the scheduled virtual safety walk (enrichment on a blurred frame): housekeeping, spills, unsafe stacking, loose cables, blocked access. Never auto-promoted.",
    zoneTypes: [], classes: [], context: [],
    conf: 0.0, dwell: 0, cooldown: 0, frames: 1, params: null,
    obsType: null, cat: null, sub: null, severity: "LOW", autoPromote: false, escalate: false },
];

async function seedRules(tx: any) {
  let n = 0;
  for (const [i, r] of RULES.entries()) {
    n += await tx.$executeRaw`
      INSERT INTO "VisionRuleDef" ("code","name","description","maturity","scope","zoneTypes","requiredModelClasses",
        "contextDependencies","defaultMinConfidence","defaultDwellSec","defaultCooldownSec","defaultMinTrackFrames",
        "defaultParams","stopObservationType","stopCategoryCode","stopSubCategoryCode","defaultSeverity",
        "autoPromoteEligible","escalate","sortOrder")
      VALUES (${r.code}, ${r.name}, ${r.description}, ${r.maturity}, ${r.scope}, ${r.zoneTypes}, ${r.classes},
        ${r.context}, ${r.conf}, ${r.dwell}, ${r.cooldown}, ${r.frames},
        ${r.params === null ? null : JSON.stringify(r.params)}::jsonb, ${r.obsType}, ${r.cat}, ${r.sub}, ${r.severity},
        ${r.autoPromote}, ${r.escalate}, ${i * 10})
      ON CONFLICT ("code") DO UPDATE SET
        "name"=EXCLUDED."name", "description"=EXCLUDED."description", "maturity"=EXCLUDED."maturity",
        "scope"=EXCLUDED."scope", "zoneTypes"=EXCLUDED."zoneTypes", "requiredModelClasses"=EXCLUDED."requiredModelClasses",
        "contextDependencies"=EXCLUDED."contextDependencies", "defaultMinConfidence"=EXCLUDED."defaultMinConfidence",
        "defaultDwellSec"=EXCLUDED."defaultDwellSec", "defaultCooldownSec"=EXCLUDED."defaultCooldownSec",
        "defaultMinTrackFrames"=EXCLUDED."defaultMinTrackFrames", "defaultParams"=EXCLUDED."defaultParams",
        "stopObservationType"=EXCLUDED."stopObservationType", "stopCategoryCode"=EXCLUDED."stopCategoryCode",
        "stopSubCategoryCode"=EXCLUDED."stopSubCategoryCode", "defaultSeverity"=EXCLUDED."defaultSeverity",
        "autoPromoteEligible"=EXCLUDED."autoPromoteEligible", "escalate"=EXCLUDED."escalate",
        "sortOrder"=EXCLUDED."sortOrder", "updatedAt"=now()`;
  }
  return n;
}

const EXPECTED_TABLES = [
  "VisionSettings", "VisionPlantSettings", "VisionGateway", "VisionGatewayHeartbeat", "VisionGatewayCommand",
  "VisionCamera", "VisionCameraStatusLog", "VisionCameraCoverage", "VisionZone", "VisionRuleDef",
  "VisionRuleBinding", "VisionConfigVersion", "VisionDetectionEvent", "VisionCandidate", "VisionCandidateEvent",
  "VisionEvidence", "VisionReview", "VisionRulePerformance", "VisionPatrolSchedule", "VisionPatrolRun",
  "VisionClipAccessLog",
];
const EXPECTED_COLUMNS: [string, string][] = [
  ["Observation", "sourceChannel"], ["Observation", "visionCandidateId"],
  ["ScorecardPeriod", "cameraPpeCompliancePct"], ["ScorecardPeriod", "visionReviewMedianHours"],
];

async function apply(tx: any) {
  for (const sql of STATEMENTS) {
    const head = sql.replace(/\s+/g, " ").slice(0, 96);
    try {
      await tx.$executeRawUnsafe(sql);
      console.log(`  ✓ ${head}`);
    } catch (e: any) {
      console.error(`  ✗ ${head}\n    ${e?.message ?? e}`);
      throw e;
    }
  }
  const rules = await seedRules(tx);
  console.log(`\n  ✓ rule catalogue upserted: ${rules} row(s)`);

  const tables = await tx.$queryRawUnsafe(
    `SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name = ANY($1::text[])`,
    EXPECTED_TABLES,
  ) as { table_name: string }[];
  const have = new Set(tables.map((t) => t.table_name));
  const missing = EXPECTED_TABLES.filter((t) => !have.has(t));
  for (const [t, c] of EXPECTED_COLUMNS) {
    const r = await tx.$queryRawUnsafe(
      `SELECT 1 FROM information_schema.columns WHERE table_name=$1 AND column_name=$2`, t, c,
    ) as unknown[];
    if (r.length === 0) missing.push(`${t}.${c}`);
  }
  if (missing.length) throw new Error(`missing after DDL: ${missing.join(", ")}`);
  const [{ n }] = await tx.$queryRawUnsafe(`SELECT count(*)::int AS n FROM "VisionRuleDef"`) as { n: number }[];
  console.log(`  ✓ ${EXPECTED_TABLES.length} tables + ${EXPECTED_COLUMNS.length} columns present; VisionRuleDef rows: ${n}`);
}

class Rehearsal extends Error {}

async function main() {
  console.log(`→ SafeOps Vision DDL${REHEARSE ? " (REHEARSAL — will roll back)" : ""}\n`);
  if (REHEARSE) {
    try {
      await prisma.$transaction(async (tx) => {
        await apply(tx);
        throw new Rehearsal("rollback");
      }, { timeout: 120_000, maxWait: 20_000 });
    } catch (e) {
      if (!(e instanceof Rehearsal)) throw e;
      console.log("\n✅ Rehearsal succeeded — every statement ran; transaction rolled back, nothing persisted.");
      return;
    }
  }
  await apply(prisma);
  console.log("\n✅ SafeOps Vision DDL applied.");
}

main()
  .catch((e) => {
    console.error("❌ DDL failed:", e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
