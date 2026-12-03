// SafeOps Vision — client types for the app-facing API (/api/vision/*).
//
// Contract: docs/vision/ARCHITECTURE.md §3 (data model + statuses) and §5
// (endpoints). Column names are the DB's camelCase names, which is what the
// backend serialises. Where §5 names an endpoint but not its exact JSON, the
// shape below is the frontend's reading of the contract; every screen renders
// defensively (`?? []`, `?? null`) so a missing optional field degrades to an
// empty state rather than a crash.

// ── vocabularies (TEXT + CHECK in prisma/apply-vision-ddl.ts) ──

export type Severity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export const SEVERITIES: Severity[] = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];

export type CandidateStatus =
  | "PENDING_ENRICHMENT"
  | "PENDING_REVIEW"
  | "ACCEPTED"
  | "AUTO_ACCEPTED"
  | "REJECTED"
  | "MERGED"
  | "EXPIRED";

/** Both pending statuses are reviewable — enrichment never blocks review. */
export const REVIEWABLE_STATUSES: CandidateStatus[] = ["PENDING_ENRICHMENT", "PENDING_REVIEW"];

export type ReviewDecision =
  | "ACCEPT"
  | "ACCEPT_EDITED"
  | "REJECT"
  | "MERGE"
  | "SPOT_CHECK_CONFIRM"
  | "SPOT_CHECK_OVERTURN"
  | "SYSTEM_SUPPRESS"
  | "SYSTEM_EXPIRE";

/** Order matters: keys 1–8 in the review queue pick these, in this order. */
export const REJECT_REASONS = [
  "FALSE_DETECTION",
  "WRONG_CLASS",
  "AUTHORISED_ACTIVITY",
  "OUTSIDE_ZONE",
  "DUPLICATE",
  "POOR_IMAGE",
  "NOT_A_SAFETY_ISSUE",
  "OTHER",
] as const;
export type RejectReason = (typeof REJECT_REASONS)[number];

export type ZoneType =
  | "RESTRICTED"
  | "PPE_REQUIRED"
  | "VEHICLE_LANE"
  | "PEDESTRIAN_LANE"
  | "EXIT_KEEP_CLEAR"
  | "HOT_WORK_AREA"
  | "HEIGHT_WORK_AREA"
  | "MACHINE_GUARD";
export const ZONE_TYPES: ZoneType[] = [
  "RESTRICTED",
  "PPE_REQUIRED",
  "VEHICLE_LANE",
  "PEDESTRIAN_LANE",
  "EXIT_KEEP_CLEAR",
  "HOT_WORK_AREA",
  "HEIGHT_WORK_AREA",
  "MACHINE_GUARD",
];

export type GatewayStatus = "PENDING_ENROLMENT" | "ONLINE" | "DEGRADED" | "OFFLINE" | "REVOKED";
export type CameraStatus = "PENDING" | "ONLINE" | "OFFLINE" | "ERROR" | "DISABLED";
export type AutoPromoteState = "OFF" | "ELIGIBLE" | "ON" | "SUSPENDED";
export type AutoPromoteAction = "ENABLE" | "DISABLE" | "SUSPEND" | "RESUME";
export type Maturity = "PRODUCTION" | "PILOT" | "LIMITED";
export type RuleScope = "ZONE" | "CAMERA" | "SERVER";
export type EvidenceKind = "KEYFRAME" | "KEYFRAME_ANNOTATED" | "CLIP" | "THUMB" | "SNAPSHOT";
export type EnrichmentStatus = "NOT_REQUESTED" | "PENDING" | "DONE" | "FAILED" | "DISABLED";
export type EscalationState = "NONE" | "NOTIFIED" | "ACKNOWLEDGED" | "ESCALATED";
export type CandidateSource = "EDGE_DETECTOR" | "NVR_NATIVE" | "PATROL";
export type ObservationType = "SAFE_ACT" | "UNSAFE_ACT" | "SAFE_CONDITION" | "UNSAFE_CONDITION";

// ── permissions (§6) ──

export const VISION_PERMISSIONS = [
  "VISION.READ",
  "VISION.REVIEW",
  "VISION.CONFIGURE",
  "VISION_GATEWAY.ADMIN",
  "VISION_CLIP.VIEW",
  "VISION_CLIP.DOWNLOAD",
  "VISION_PERFORMANCE.ADMIN",
  "VISION_PRIVACY.ADMIN",
  "VISION_PATROL.MANAGE",
] as const;
export type VisionPermission = (typeof VISION_PERMISSIONS)[number];
/** GET /capabilities?plantId= — UI gating only; the server re-checks every action. */
export type Capabilities = Partial<Record<VisionPermission, boolean>>;

// ── shared ──

export type Paged<T> = { items: T[]; total?: number; nextCursor?: string | null };
export type Pt = [number, number];
export type XY = { x: number; y: number };

// ── overview (GET /overview?plantId=) ──

export type OverviewCount = { key: string; label?: string | null; count: number; href?: string | null };

export interface VisionOverview {
  plantId?: string | null;
  generatedAt?: string;
  gateways?: { total?: number; byStatus?: Partial<Record<GatewayStatus, number>>; href?: string | null };
  cameras?: { online?: number; total?: number; href?: string | null };
  fps?: { achieved?: number | null; target?: number | null; href?: string | null };
  pendingReview?: { total?: number; buckets?: OverviewCount[]; href?: string | null };
  acceptedToday?: { total?: number; byRule?: OverviewCount[]; byArea?: OverviewCount[]; href?: string | null };
  escalations?: { active?: number; items?: EscalationItem[]; href?: string | null };
  autoPromote?: { byState?: Partial<Record<AutoPromoteState, number>>; href?: string | null };
}

export interface EscalationItem {
  candidateId: string;
  number?: string | null;
  ruleCode?: string | null;
  ruleName?: string | null;
  areaName?: string | null;
  cameraName?: string | null;
  severity?: Severity | null;
  escalationState?: EscalationState | null;
  escalationLevel?: number | null;
  notifiedAt?: string | null;
  href?: string | null;
}

// ── settings ──

export interface VisionSettings {
  enrichmentEnabled: boolean;
  patrolEnabled: boolean;
  retentionDaysAccepted: number;
  retentionDaysRejected: number;
  retentionDaysRawEvents: number;
  clipDownloadAllowed: boolean;
  personAttributionEnabled: boolean;
  datasetExportEnabled: boolean;
  spotCheckPct: number;
  mergeWindowSec: number;
  escalationAckSec: number;
  timezone: string;
  privacyNoticeText: string | null;
  updatedAt?: string | null;
  updatedById?: string | null;
  /** Optional: whether the deployment is air-gapped (enrichment can never run). */
  airgapped?: boolean;
}

export interface PlantSettings {
  plantId: string;
  plantName?: string | null;
  plantCode?: string | null;
  enabled: boolean;
  enrichmentEnabled: boolean | null;
  patrolEnabled: boolean | null;
  retentionDaysAccepted: number | null;
  retentionDaysRejected: number | null;
  serviceUserId: string | null;
  serviceUserName?: string | null;
  escalationRoles: string[] | null;
  /** Effective values after defaults + the air-gap switch, when the server sends them. */
  effective?: {
    enabled?: boolean;
    enrichmentEnabled?: boolean;
    patrolEnabled?: boolean;
    airgapped?: boolean;
  } | null;
}

// ── fleet ──

export interface InstalledModel {
  modelId: string;
  version?: string | null;
  sha256?: string | null;
  role?: string | null;
  classes?: string[] | null;
}

export interface GatewaySystem {
  cpuPct?: number | null;
  ramPct?: number | null;
  diskPct?: number | null;
  gpus?: { name?: string; utilPct?: number | null; memPct?: number | null }[] | null;
}

export interface Gateway {
  id: string;
  plantId: string;
  plantName?: string | null;
  name: string;
  status: GatewayStatus;
  agentVersion: string | null;
  configVersionApplied: number | null;
  latestConfigVersion?: number | null;
  lastHeartbeatAt: string | null;
  licenseState: string | null;
  tokenPrefix: string | null;
  rotationRequested: boolean;
  enrolmentExpiresAt: string | null;
  enrolledAt: string | null;
  rotatedAt: string | null;
  revokedAt: string | null;
  createdAt?: string | null;
  cameraCount?: number | null;
  camerasOnline?: number | null;
  hardwareJson?: { cpu?: string; gpus?: unknown[]; ramGb?: number; [k: string]: unknown } | null;
  healthJson?: {
    queueDepth?: { events?: number; evidence?: number; bytes?: number } | null;
    system?: GatewaySystem | null;
    capabilities?: Record<string, boolean> | null;
    uptimeSec?: number | null;
    [k: string]: unknown;
  } | null;
  installedModels?: InstalledModel[] | null;
}

export interface GatewayHeartbeat {
  id: string;
  at: string;
  status: string;
  queueDepth: number | null;
  configVersion: number | null;
  camerasOnline: number | null;
  camerasTotal: number | null;
  systemJson?: GatewaySystem | null;
}

export interface ConfigVersion {
  id: string;
  version: number;
  payloadHash?: string | null;
  publishedAt: string;
  publishedById?: string | null;
  publishedByName?: string | null;
  diffJson?: ConfigDiff | null;
}

export interface GatewayDetail extends Gateway {
  heartbeats?: GatewayHeartbeat[];
  configVersions?: ConfigVersion[];
  cameras?: Camera[];
}

/** POST /gateways and POST /gateways/{id}/enrolment-code. The code is shown ONCE. */
export interface EnrolmentResult {
  gateway?: Gateway;
  enrolmentCode: string;
  expiresAt: string;
  dockerCommand: string;
}

// ── cameras / zones ──

export interface Calibration {
  p1: XY;
  p2: XY;
  distanceM: number;
}

export interface Camera {
  id: string;
  plantId: string;
  gatewayId: string;
  gatewayName?: string | null;
  areaId: string;
  areaName?: string | null;
  name: string;
  vendor: string | null;
  model: string | null;
  streamUriRef: string;
  sampleFps: number;
  status: CameraStatus;
  lastFrameAt: string | null;
  achievedFps: number | null;
  snapshotAt: string | null;
  snapshotWidth: number | null;
  snapshotHeight: number | null;
  fieldOfViewNote: string | null;
  equipmentIds: string[];
  calibrationJson: Calibration | null;
  active: boolean;
  zoneCount?: number | null;
  bindingCount?: number | null;
  pendingCount?: number | null;
}

export interface Zone {
  id: string;
  cameraId: string;
  plantId?: string;
  name: string;
  zoneType: ZoneType;
  polygon: Pt[];
  subLocation: string | null;
  equipmentId: string | null;
  equipmentName?: string | null;
  active: boolean;
}

export interface CameraStatusLogEntry {
  id: string;
  status: string;
  achievedFps: number | null;
  note: string | null;
  at: string;
}

export interface CameraDetail extends Camera {
  zones?: Zone[];
  bindings?: RuleBinding[];
  statusLog?: CameraStatusLogEntry[];
  recentCandidates?: CandidateListItem[];
  /** Signed, short-lived (≤300 s); issuing it writes a VIEW access-log row. */
  snapshotUrl?: string | null;
  snapshotUrlExpiresAt?: string | null;
  equipment?: { id: string; code?: string | null; name: string }[] | null;
}

export interface CameraInput {
  gatewayId: string;
  areaId: string;
  name: string;
  vendor?: string | null;
  model?: string | null;
  streamUriRef: string;
  sampleFps: number;
  fieldOfViewNote?: string | null;
  equipmentIds?: string[];
  calibrationJson?: Calibration | null;
}

export interface ZoneInput {
  cameraId: string;
  name: string;
  zoneType: ZoneType;
  polygon: Pt[];
  subLocation?: string | null;
  equipmentId?: string | null;
}

// ── rules ──

export interface RuleDef {
  code: string;
  name: string;
  description: string;
  maturity: Maturity;
  scope: RuleScope;
  zoneTypes: ZoneType[];
  requiredModelClasses: string[];
  contextDependencies: string[];
  defaultMinConfidence: number;
  defaultDwellSec: number;
  defaultCooldownSec: number;
  defaultMinTrackFrames: number;
  defaultParams?: Record<string, unknown> | null;
  stopObservationType: string | null;
  stopCategoryCode: string | null;
  stopSubCategoryCode: string | null;
  defaultSeverity: Severity;
  autoPromoteEligible: boolean;
  escalate: boolean;
  promoteTo?: "OBSERVATION" | "NEAR_MISS";
  sortOrder?: number;
  /** Computed by the server from the gateway's installed model classes. */
  available?: boolean;
  unavailableReason?: string | null;
  missingClasses?: string[] | null;
}

export interface ActiveSchedule {
  days: number[]; // 1 = Monday … 7 = Sunday
  windows: { start: string; end: string }[];
}

export interface RuleBinding {
  id: string;
  plantId?: string;
  cameraId: string;
  zoneId: string | null;
  ruleCode: string;
  enabled: boolean;
  minConfidence: number | null;
  dwellSec: number | null;
  cooldownSec: number | null;
  minTrackFrames: number | null;
  mergeWindowSec: number | null;
  activeScheduleJson: ActiveSchedule | null;
  severityOverride: Severity | null;
  requiredPpe: string[] | null;
  paramsJson: Record<string, unknown> | null;
  autoPromoteEnabled: boolean;
  autoPromoteThreshold: number;
  autoPromoteMinReviews: number;
  autoPromoteState: AutoPromoteState;
  autoPromoteStateReason: string | null;
  autoPromoteStateChangedAt: string | null;
  rolling30Precision?: number | null;
  rolling30Reviewed?: number | null;
}

export type BindingInput = Partial<Omit<RuleBinding, "id" | "plantId" | "autoPromoteState" | "autoPromoteStateReason" | "autoPromoteStateChangedAt">> & {
  cameraId: string;
  ruleCode: string;
};

export type DiffEntry = string | { id?: string; name?: string; label?: string; code?: string; fields?: string[] };
export interface DiffBucket {
  added?: DiffEntry[];
  removed?: DiffEntry[];
  changed?: DiffEntry[];
}
export interface ConfigDiff {
  cameras?: DiffBucket;
  zones?: DiffBucket;
  rules?: DiffBucket;
}
export interface ConfigPreview {
  gatewayId?: string;
  /** Latest published version (0/null when nothing has been published yet). */
  version?: number | null;
  nextVersion?: number | null;
  changed?: boolean;
  payloadHash?: string | null;
  diff?: ConfigDiff | null;
}
export interface ConfigPublishResult {
  version?: number;
  publishedAt?: string;
  changed?: boolean;
}

// ── candidates ──

export interface CandidateListItem {
  id: string;
  number: string;
  plantId: string;
  cameraId: string;
  cameraName?: string | null;
  areaId: string;
  areaName?: string | null;
  zoneId: string | null;
  zoneName?: string | null;
  zoneType?: ZoneType | null;
  ruleCode: string;
  ruleName?: string | null;
  source?: CandidateSource;
  status: CandidateStatus;
  isOpen?: boolean;
  firstSeenAt: string;
  lastSeenAt: string;
  eventCount: number;
  distinctTrackCount: number;
  peakConfidence: number | null;
  severity: Severity;
  contextFlags?: string[] | null;
  suppressedByContext?: boolean;
  suppressionReason?: string | null;
  enrichmentStatus?: EnrichmentStatus;
  spotCheck?: boolean;
  spotCheckResult?: "CONFIRMED" | "OVERTURNED" | null;
  escalationState?: EscalationState;
  primaryEvidenceId?: string | null;
  thumbEvidenceId?: string | null;
  draftTitle?: string | null;
  observationId?: string | null;
  observationNumber?: string | null;
  reviewedAt?: string | null;
}

export interface DetectionEvent {
  id: string;
  trackId: string | null;
  trackCount: number;
  episodeUuid?: string;
  zoneId?: string | null;
  startedAt: string;
  endedAt: string | null;
  peakConfidence: number | null;
  framesCount: number | null;
  source?: CandidateSource;
  payload?: Record<string, unknown> | null;
  payloadJson?: Record<string, unknown> | null;
}

export interface EvidenceRef {
  id: string;
  kind: EvidenceKind;
  eventId?: string | null;
  capturedAt?: string | null;
  mimeType?: string | null;
  width?: number | null;
  height?: number | null;
  confidence?: number | null;
  bytes?: number | null;
  deletedAt?: string | null;
  retentionUntil?: string | null;
}

export interface Review {
  id: string;
  decision: ReviewDecision;
  rejectReason: RejectReason | null;
  note: string | null;
  reviewerId: string | null;
  reviewerName?: string | null;
  isSystem: boolean;
  decidedAt: string;
  timeToDecisionMs: number | null;
  observationId?: string | null;
  mergedIntoId?: string | null;
  editedFieldsJson?: Record<string, unknown> | null;
}

export interface ContextPermit {
  id: string;
  number?: string | null;
  type?: string | null;
  typeLabel?: string | null;
  status?: string | null;
  validFrom?: string | null;
  validTo?: string | null;
  live?: boolean | null;
  hotWork?: boolean | null;
  fireWatchAssigned?: boolean | null;
  requiredPpe?: string[] | null;
  ppeChecklist?: string[] | null;
}

export interface ContextIsolation {
  id: string;
  number?: string | null;
  status?: string | null;
  procedureId?: string | null;
  procedureName?: string | null;
  equipmentId?: string | null;
  equipmentName?: string | null;
}

/** VisionCandidate.contextJson — the deterministic PTW / LOTO / HIRA snapshot. */
export interface CandidateContext {
  permits?: ContextPermit[] | null;
  isolations?: ContextIsolation[] | null;
  hiraPpe?: string | null;
  hira_ppe?: string | null;
  requiredPpe?: string[] | null;
  zoneGuidance?: string | null;
  flags?: string[] | null;
  reasons?: string[] | null;
  builtAt?: string | null;
  [k: string]: unknown;
}

export interface SecondaryFinding {
  title: string;
  description?: string | null;
  observationType?: ObservationType | null;
  categoryCode?: string | null;
  subCategoryCode?: string | null;
  severity?: Severity | null;
}

/** VisionCandidate.draftObservationJson — always present (deterministic template). */
export interface DraftObservation {
  title: string;
  description: string;
  observationType: ObservationType;
  categoryCode: string | null;
  subCategoryCode: string | null;
  severity: Severity;
  areaId: string | null;
  areaName?: string | null;
  severityOverrideReason?: string | null;
  secondaryFindings?: SecondaryFinding[] | null;
  source?: "TEMPLATE" | "ENRICHMENT" | string | null;
}

export interface AccessLogEntry {
  id: string;
  plantId?: string | null;
  userId: string;
  userName?: string | null;
  evidenceId: string;
  evidenceKind?: EvidenceKind | null;
  candidateId?: string | null;
  candidateNumber?: string | null;
  action: "VIEW" | "DOWNLOAD";
  ip?: string | null;
  userAgent?: string | null;
  at: string;
}

export interface CandidateDetail extends CandidateListItem {
  events?: DetectionEvent[];
  evidence?: EvidenceRef[];
  reviews?: Review[];
  context?: CandidateContext | null;
  contextJson?: CandidateContext | null;
  enrichment?: Record<string, unknown> | null;
  enrichmentJson?: Record<string, unknown> | null;
  draft?: DraftObservation | null;
  draftObservationJson?: DraftObservation | null;
  observation?: { id: string; number?: string | null } | null;
  nearMissId?: string | null;
  splitObservationIds?: string[] | null;
  mergedIntoId?: string | null;
  mergedIntoNumber?: string | null;
  escalation?: {
    state?: EscalationState;
    level?: number | null;
    notifiedAt?: string | null;
    ackAt?: string | null;
    ackByName?: string | null;
  } | null;
  /** Present only for VISION_PRIVACY.ADMIN holders. */
  accessLog?: AccessLogEntry[] | null;
}

export interface ReviewEdits {
  title: string;
  description: string;
  observationType: ObservationType;
  categoryCode: string | null;
  subCategoryCode: string | null;
  severity: Severity;
  areaId: string | null;
  severityOverrideReason?: string | null;
}

export interface ReviewBody {
  decision: "ACCEPT" | "ACCEPT_EDITED" | "REJECT" | "SPOT_CHECK_CONFIRM" | "SPOT_CHECK_OVERTURN";
  rejectReason?: RejectReason;
  note?: string;
  edits?: ReviewEdits;
  splitFindings?: number[];
  timeToDecisionMs?: number;
}

/** POST /candidates/{id}/review — an accept carries the Safety Observation it raised. */
export interface ReviewOutcome {
  candidateId?: string;
  decision?: string;
  status?: string;
  observationId?: string | null;
  observationNumber?: string | null;
  splitObservationIds?: string[];
}

export interface BulkRejectBody {
  candidateIds: string[];
  rejectReason: RejectReason;
  note?: string;
}

export interface CandidateQuery {
  plantId?: string | null;
  areaId?: string | null;
  cameraId?: string | null;
  ruleCode?: string | null;
  status?: string | null;
  severity?: string | null;
  from?: string | null;
  to?: string | null;
  flag?: string | null;
  suppressed?: string | null;
  view?: string | null;
  q?: string | null;
  cursor?: string | null;
  limit?: number | null;
}

/** GET /observations/{id}/vision — the observation detail's evidence panel. */
export interface ObservationVision {
  candidate: (CandidateListItem & { draft?: DraftObservation | null }) | null;
  evidence: EvidenceRef[];
  context: CandidateContext | null;
}

export interface EvidenceUrl {
  url: string;
  expiresAt: string;
}

// ── performance ──

export interface PerformanceBindingRef {
  bindingId: string;
  zoneId?: string | null;
  zoneName?: string | null;
  autoPromoteEnabled?: boolean;
  autoPromoteState?: AutoPromoteState;
  autoPromoteThreshold?: number | null;
  autoPromoteMinReviews?: number | null;
}

export interface PerformanceCell {
  cameraId: string;
  cameraName?: string | null;
  ruleCode: string;
  ruleName?: string | null;
  reviewed: number;
  precision: number | null;
  insufficient: boolean;
  autoPromoteState: AutoPromoteState;
  autoPromoteEligible?: boolean;
  bindingId?: string | null;
  bindings?: PerformanceBindingRef[] | null;
}

export interface PerformanceReport {
  cells: PerformanceCell[];
  cameras?: { id: string; name: string }[] | null;
  rules?: { code: string; name: string }[] | null;
  rejectReasons?: { reason: RejectReason | string; count: number }[] | Record<string, number> | null;
  trend?: { day: string; reviewed?: number; accepted?: number; rejected?: number; precision?: number | null }[] | null;
  from?: string | null;
  to?: string | null;
}

// ── patrol ──

export interface PatrolSchedule {
  id: string;
  plantId?: string;
  cameraId: string;
  cameraName?: string | null;
  name: string;
  timesOfDay: string[];
  shiftCodes: string[] | null;
  enabled: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
}

export type PatrolRunStatus = "REQUESTED" | "FRAME_RECEIVED" | "ENRICHING" | "DONE" | "FAILED" | "SKIPPED";

export interface PatrolRun {
  id: string;
  plantId?: string;
  scheduleId: string | null;
  scheduleName?: string | null;
  cameraId: string;
  cameraName?: string | null;
  trigger: "SCHEDULED" | "MANUAL";
  status: PatrolRunStatus;
  frameEvidenceId: string | null;
  findingsCount: number;
  candidateIds: string[];
  error: string | null;
  summary?: string | null;
  /** Set when the frame came from a video uploaded in the portal ("Analyse a video"). */
  videoName?: string | null;
  /** Seconds into that video. */
  videoAt?: number | null;
  requestedAt: string;
  completedAt: string | null;
}

export interface VideoAnalysisResult {
  runs: PatrolRun[];
  framesPerHour: number;
}

export interface PatrolRunDetail extends PatrolRun {
  candidates?: CandidateListItem[];
}

// ── analytics extras ──

export interface HeatmapPayload {
  hours?: number[];
  shifts?: (string | { code: string; label?: string | null })[];
  cells?: { shift: string; hour: number; count: number }[];
  rows?: { shift: string; label?: string | null; counts: number[] }[];
  from?: string | null;
  to?: string | null;
}

export interface CoveragePayload {
  items?: {
    cameraId: string;
    cameraName?: string | null;
    areaName?: string | null;
    hours?: number | null;
    onlineSeconds?: number | null;
    days?: number | null;
  }[];
  totalHours?: number | null;
  from?: string | null;
  to?: string | null;
}

// ── taxonomy (existing /api/observation-taxonomy) ──

export type StopCategory = { categoryCode: string; categoryLabel: string; stopReferenceCode?: string };
export type StopSubCategory = { subCategoryCode: string; subCategoryLabel: string; stopReferenceCode?: string };

export type AreaOption = { id: string; name: string; plantId?: string };
export type EquipmentOption = { id: string; code: string; name: string; plantId: string; location?: string | null };
export type PlantOption = { id: string; name: string; code?: string };
