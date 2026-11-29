// SafeOps Vision — browser API client. Every call goes through the Next
// catch-all proxy (/api/* → FastAPI with the caller's session token); the
// backend router is app/routers/vision_*.py, contract docs/vision/ARCHITECTURE.md §5.
//
// Errors carry FastAPI's `detail` to the user via errorText(). The server
// enforces every permission independently of what the UI hides.

import { errorText } from "@/lib/client-errors";
import type {
  BindingInput,
  BulkRejectBody,
  CameraDetail,
  CameraInput,
  CandidateDetail,
  CandidateListItem,
  CandidateQuery,
  Capabilities,
  ConfigPreview,
  ConfigPublishResult,
  ConfigVersion,
  CoveragePayload,
  EnrolmentResult,
  EvidenceUrl,
  Gateway,
  GatewayDetail,
  HeatmapPayload,
  Paged,
  PatrolRun,
  PatrolRunDetail,
  PatrolSchedule,
  PerformanceReport,
  PlantSettings,
  ReviewBody,
  RuleBinding,
  RuleDef,
  AutoPromoteAction,
  VisionOverview,
  VisionSettings,
  Zone,
  ZoneInput,
  AccessLogEntry,
  ObservationVision,
  Camera,
  AreaOption,
  StopCategory,
  StopSubCategory,
} from "./types";

export class VisionApiError extends Error {
  constructor(public status: number, message: string, public body?: unknown) {
    super(message);
    this.name = "VisionApiError";
  }
}

type QueryValue = string | number | boolean | null | undefined;

/** `?a=1&b=x` from the defined, non-empty values only ("" means "no filter"). */
export function qs(params: Record<string, QueryValue> = {}): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === null || v === undefined || v === "") continue;
    sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

async function parse<T>(res: Response, fallback: string): Promise<T> {
  const text = await res.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text.replace(/<[^>]*>/g, "").trim().slice(0, 200);
    }
  }
  if (!res.ok) {
    throw new VisionApiError(res.status, errorText(body, `${fallback} (HTTP ${res.status})`), body);
  }
  return body as T;
}

/** Low-level call. `path` is relative to /api/vision unless it starts with /api/. */
export async function visionRequest<T>(
  path: string,
  init: { method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE"; body?: unknown; fallback?: string } = {}
): Promise<T> {
  const url = path.startsWith("/api/") ? path : `/api/vision${path.startsWith("/") ? "" : "/"}${path}`;
  const res = await fetch(url, {
    method: init.method ?? "GET",
    cache: "no-store",
    headers: init.body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  return parse<T>(res, init.fallback ?? "Request failed");
}

/** Accepts either a bare array or `{ items: [...] }` — list endpoints differ in the house. */
export function itemsOf<T>(v: T[] | Paged<T> | { items?: T[] } | null | undefined): T[] {
  if (!v) return [];
  if (Array.isArray(v)) return v;
  return Array.isArray(v.items) ? v.items : [];
}

const get = <T>(path: string, fallback: string) => visionRequest<T>(path, { fallback });
const send = <T>(method: "POST" | "PATCH" | "PUT" | "DELETE", path: string, body: unknown, fallback: string) =>
  visionRequest<T>(path, { method, body, fallback });

/**
 * The full app-facing surface. Note what is NOT here: there is no bulk accept.
 * Bulk review is reject-only by contract (§5 `POST /candidates/bulk-review`),
 * so the only bulk call is `bulkReject`.
 */
export const visionApi = {
  capabilities: (plantId: string | null) =>
    get<Capabilities>(`/capabilities${qs({ plantId })}`, "Could not load your Vision permissions"),
  overview: (plantId: string | null) => get<VisionOverview>(`/overview${qs({ plantId })}`, "Could not load the overview"),

  settings: () => get<VisionSettings>("/settings", "Could not load Vision settings"),
  patchSettings: (body: Partial<VisionSettings>) => send<VisionSettings>("PATCH", "/settings", body, "Could not save settings"),
  plantSettings: () =>
    get<PlantSettings[] | Paged<PlantSettings>>("/plant-settings", "Could not load plant settings").then(itemsOf),
  putPlantSettings: (plantId: string, body: Partial<PlantSettings>) =>
    send<PlantSettings>("PUT", `/plant-settings/${encodeURIComponent(plantId)}`, body, "Could not save plant settings"),

  gateways: (plantId: string | null) =>
    get<Gateway[] | Paged<Gateway>>(`/gateways${qs({ plantId })}`, "Could not load gateways").then(itemsOf),
  gateway: (id: string) => get<GatewayDetail>(`/gateways/${encodeURIComponent(id)}`, "Could not load the gateway"),
  registerGateway: (plantId: string, name: string) =>
    send<EnrolmentResult>("POST", "/gateways", { plantId, name }, "Could not register the gateway"),
  reissueEnrolmentCode: (id: string) =>
    send<EnrolmentResult>("POST", `/gateways/${encodeURIComponent(id)}/enrolment-code`, {}, "Could not issue a new enrolment code"),
  revokeGateway: (id: string) => send<Gateway>("POST", `/gateways/${encodeURIComponent(id)}/revoke`, {}, "Could not revoke the gateway"),
  rotateGatewayToken: (id: string) =>
    send<Gateway>("POST", `/gateways/${encodeURIComponent(id)}/rotate-token`, {}, "Could not request a token rotation"),

  cameras: (q: { plantId?: string | null; areaId?: string | null; gatewayId?: string | null }) =>
    get<Camera[] | Paged<Camera>>(`/cameras${qs(q)}`, "Could not load cameras").then(itemsOf),
  camera: (id: string) => get<CameraDetail>(`/cameras/${encodeURIComponent(id)}`, "Could not load the camera"),
  createCamera: (body: CameraInput) => send<Camera>("POST", "/cameras", body, "Could not add the camera"),
  updateCamera: (id: string, body: Partial<CameraInput> & { active?: boolean }) =>
    send<Camera>("PATCH", `/cameras/${encodeURIComponent(id)}`, body, "Could not save the camera"),
  deleteCamera: (id: string) => send<unknown>("DELETE", `/cameras/${encodeURIComponent(id)}`, undefined, "Could not remove the camera"),
  requestSnapshot: (id: string) =>
    send<{ commandId: string }>("POST", `/cameras/${encodeURIComponent(id)}/snapshot-request`, {}, "Could not request a snapshot"),

  zones: (cameraId: string) =>
    get<Zone[] | Paged<Zone>>(`/cameras/${encodeURIComponent(cameraId)}/zones`, "Could not load zones").then(itemsOf),
  createZone: (body: ZoneInput) => send<Zone>("POST", "/zones", body, "Could not save the zone"),
  updateZone: (id: string, body: Partial<ZoneInput>) => send<Zone>("PATCH", `/zones/${encodeURIComponent(id)}`, body, "Could not save the zone"),
  deleteZone: (id: string) => send<unknown>("DELETE", `/zones/${encodeURIComponent(id)}`, undefined, "Could not delete the zone"),

  catalogue: (gatewayId: string | null) =>
    get<RuleDef[] | Paged<RuleDef>>(`/rules/catalogue${qs({ gatewayId })}`, "Could not load the rule catalogue").then(itemsOf),
  bindings: (cameraId: string) =>
    get<RuleBinding[] | Paged<RuleBinding>>(`/bindings${qs({ cameraId })}`, "Could not load rule bindings").then(itemsOf),
  createBinding: (body: BindingInput) => send<RuleBinding>("POST", "/bindings", body, "Could not enable the rule"),
  updateBinding: (id: string, body: Partial<BindingInput>) =>
    send<RuleBinding>("PATCH", `/bindings/${encodeURIComponent(id)}`, body, "Could not save the rule binding"),
  deleteBinding: (id: string) => send<unknown>("DELETE", `/bindings/${encodeURIComponent(id)}`, undefined, "Could not remove the rule binding"),
  autoPromote: (bindingId: string, action: AutoPromoteAction, reason: string) =>
    send<RuleBinding>("POST", `/bindings/${encodeURIComponent(bindingId)}/auto-promote`, { action, reason }, "Could not change auto-promote"),

  previewConfig: (gatewayId: string) => send<ConfigPreview>("POST", "/config/preview", { gatewayId }, "Could not build the config preview"),
  publishConfig: (gatewayId: string) =>
    send<ConfigPublishResult>("POST", "/config/publish", { gatewayId, confirm: true }, "Could not publish the config"),
  configVersions: (gatewayId: string) =>
    get<ConfigVersion[] | Paged<ConfigVersion>>(`/config/versions${qs({ gatewayId })}`, "Could not load config versions").then(itemsOf),

  candidates: (q: CandidateQuery) =>
    get<Paged<CandidateListItem>>(`/candidates${qs(q as Record<string, QueryValue>)}`, "Could not load candidates"),
  candidate: (id: string) => get<CandidateDetail>(`/candidates/${encodeURIComponent(id)}`, "Could not load the candidate"),
  review: (id: string, body: ReviewBody) =>
    send<unknown>("POST", `/candidates/${encodeURIComponent(id)}/review`, body, "Could not record the decision"),
  /** Reject-only. A reason is required; there is deliberately no bulk accept. */
  bulkReject: (body: BulkRejectBody) => send<unknown>("POST", "/candidates/bulk-review", body, "Could not reject the selected candidates"),
  merge: (id: string, intoId: string) =>
    send<unknown>("POST", `/candidates/${encodeURIComponent(id)}/merge`, { intoId }, "Could not merge the candidate"),
  ackEscalation: (id: string) =>
    send<unknown>("POST", `/candidates/${encodeURIComponent(id)}/escalation/ack`, {}, "Could not acknowledge the escalation"),

  /** Signed URL (≤300 s). Issuing it writes a VisionClipAccessLog row. 410 = deleted by retention. */
  evidenceUrl: (id: string, action: "view" | "download" = "view") =>
    get<EvidenceUrl>(`/evidence/${encodeURIComponent(id)}/url${qs({ action })}`, "Could not open the evidence"),
  observationVision: (observationId: string) =>
    get<ObservationVision>(`/observations/${encodeURIComponent(observationId)}/vision`, "Could not load the camera evidence"),

  performance: (q: { plantId?: string | null; cameraId?: string | null; ruleCode?: string | null; from?: string | null; to?: string | null }) =>
    get<PerformanceReport>(`/performance${qs(q)}`, "Could not load rule performance"),

  patrolSchedules: (plantId: string | null) =>
    get<PatrolSchedule[] | Paged<PatrolSchedule>>(`/patrol/schedules${qs({ plantId })}`, "Could not load patrol schedules").then(itemsOf),
  createPatrolSchedule: (body: Partial<PatrolSchedule>) =>
    send<PatrolSchedule>("POST", "/patrol/schedules", body, "Could not save the schedule"),
  updatePatrolSchedule: (id: string, body: Partial<PatrolSchedule>) =>
    send<PatrolSchedule>("PATCH", `/patrol/schedules/${encodeURIComponent(id)}`, body, "Could not save the schedule"),
  deletePatrolSchedule: (id: string) =>
    send<unknown>("DELETE", `/patrol/schedules/${encodeURIComponent(id)}`, undefined, "Could not delete the schedule"),
  patrolRuns: (q: { cameraId?: string | null; plantId?: string | null }) =>
    get<PatrolRun[] | Paged<PatrolRun>>(`/patrol/runs${qs(q)}`, "Could not load patrol runs").then(itemsOf),
  patrolRun: (id: string) => get<PatrolRunDetail>(`/patrol/runs/${encodeURIComponent(id)}`, "Could not load the patrol run"),
  patrolRunNow: (cameraId: string) =>
    send<PatrolRun>("POST", `/patrol/run-now/${encodeURIComponent(cameraId)}`, {}, "Could not start a patrol run"),

  accessLog: (q: { evidenceId?: string | null; userId?: string | null; from?: string | null; to?: string | null }) =>
    get<AccessLogEntry[] | Paged<AccessLogEntry>>(`/access-log${qs(q)}`, "Could not load the access log").then(itemsOf),

  heatmap: (q: { plantId?: string | null; from?: string | null; to?: string | null }) =>
    get<HeatmapPayload>(`/analytics/heatmap${qs(q)}`, "Could not load the heatmap"),
  coverage: (q: { plantId?: string | null; from?: string | null; to?: string | null }) =>
    get<CoveragePayload>(`/analytics/coverage${qs(q)}`, "Could not load camera coverage"),

  // ── existing platform lookups ──
  areas: (plantId: string) =>
    visionRequest<AreaOption[]>(`/api/plants/${encodeURIComponent(plantId)}/areas`, { fallback: "Could not load areas" }).then((a) =>
      Array.isArray(a) ? a : []
    ),
  stopCategories: (axis: "ACT" | "CONDITION") =>
    visionRequest<{ items: StopCategory[] }>(`/api/observation-taxonomy/categories${qs({ type: axis })}`, {
      fallback: "Could not load STOP categories",
    }).then((r) => r?.items ?? []),
  stopSubCategories: (axis: "ACT" | "CONDITION", category: string) =>
    visionRequest<{ items: StopSubCategory[] }>(
      `/api/observation-taxonomy/subcategories${qs({ type: axis, category })}`,
      { fallback: "Could not load STOP sub-categories" }
    ).then((r) => r?.items ?? []),
};

export type VisionApi = typeof visionApi;
