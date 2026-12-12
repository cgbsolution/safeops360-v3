// SafeOps Vision — labels, colours and formatting. Pure.

import type {
  CameraStatus,
  CandidateContext,
  CandidateStatus,
  EvidenceKind,
  GatewayStatus,
  HeatmapPayload,
  RejectReason,
  ReviewDecision,
  Severity,
} from "./types";
import { parseApiDate, APP_TIME_ZONE } from "@/lib/utils";

export const REJECT_REASON_LABEL: Record<RejectReason, string> = {
  FALSE_DETECTION: "False detection",
  WRONG_CLASS: "Wrong class",
  AUTHORISED_ACTIVITY: "Authorised activity",
  OUTSIDE_ZONE: "Outside the zone",
  DUPLICATE: "Duplicate",
  POOR_IMAGE: "Poor image",
  NOT_A_SAFETY_ISSUE: "Not a safety issue",
  OTHER: "Other (note required)",
};

export const CANDIDATE_STATUS_LABEL: Record<CandidateStatus, string> = {
  PENDING_ENRICHMENT: "Pending review",
  PENDING_REVIEW: "Pending review",
  ACCEPTED: "Accepted",
  AUTO_ACCEPTED: "Auto-accepted",
  REJECTED: "Rejected",
  MERGED: "Merged",
  EXPIRED: "Expired",
};

export const CANDIDATE_STATUS_CLASS: Record<CandidateStatus, string> = {
  PENDING_ENRICHMENT: "border-amber-200 bg-amber-50 text-amber-800",
  PENDING_REVIEW: "border-amber-200 bg-amber-50 text-amber-800",
  ACCEPTED: "border-emerald-200 bg-emerald-50 text-emerald-800",
  AUTO_ACCEPTED: "border-emerald-200 bg-emerald-50 text-emerald-800",
  REJECTED: "border-slate-200 bg-slate-100 text-slate-700",
  MERGED: "border-slate-200 bg-slate-100 text-slate-700",
  EXPIRED: "border-slate-200 bg-slate-100 text-slate-500",
};

export const DECISION_LABEL: Record<ReviewDecision, string> = {
  ACCEPT: "Accepted",
  ACCEPT_EDITED: "Accepted with edits",
  REJECT: "Rejected",
  MERGE: "Merged",
  SPOT_CHECK_CONFIRM: "Spot-check confirmed",
  SPOT_CHECK_OVERTURN: "Spot-check overturned",
  SYSTEM_SUPPRESS: "Suppressed by context",
  SYSTEM_EXPIRE: "Expired",
};

export const GATEWAY_STATUS_CLASS: Record<GatewayStatus, string> = {
  PENDING_ENROLMENT: "border-slate-200 bg-slate-100 text-slate-700",
  ONLINE: "border-emerald-200 bg-emerald-50 text-emerald-800",
  DEGRADED: "border-amber-200 bg-amber-50 text-amber-800",
  OFFLINE: "border-rose-200 bg-rose-50 text-rose-800",
  REVOKED: "border-slate-300 bg-slate-200 text-slate-700",
};

export const CAMERA_STATUS_CLASS: Record<CameraStatus, string> = {
  PENDING: "border-slate-200 bg-slate-100 text-slate-700",
  ONLINE: "border-emerald-200 bg-emerald-50 text-emerald-800",
  OFFLINE: "border-rose-200 bg-rose-50 text-rose-800",
  ERROR: "border-rose-200 bg-rose-50 text-rose-800",
  DISABLED: "border-slate-300 bg-slate-200 text-slate-600",
};

export const SEVERITY_CLASS: Record<Severity, string> = {
  LOW: "border-emerald-200 bg-emerald-50 text-emerald-800",
  MEDIUM: "border-amber-200 bg-amber-50 text-amber-800",
  HIGH: "border-rose-200 bg-rose-50 text-rose-800",
  CRITICAL: "border-rose-300 bg-rose-100 text-rose-900",
};

export const EVIDENCE_KIND_LABEL: Record<EvidenceKind, string> = {
  KEYFRAME: "Keyframe",
  KEYFRAME_ANNOTATED: "Annotated keyframe",
  CLIP: "Clip",
  THUMB: "Thumbnail",
  SNAPSHOT: "Snapshot",
};

export const FLAG_LABEL: Record<string, string> = {
  NO_ACTIVE_PERMIT: "No active permit",
  PERMIT_VALID_FIREWATCH_UNCONFIRMED: "Permit valid — fire watch unconfirmed",
  NO_ACTIVE_ISOLATION: "No active isolation",
  SIMOPS_OVERLAP: "SIMOPS overlap",
  AUTHORISED_ACTIVITY: "Authorised activity",
};

export function label(code: string | null | undefined): string {
  if (!code) return "—";
  return code
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/^\w/, (c) => c.toUpperCase());
}

export function flagLabel(code: string): string {
  return FLAG_LABEL[code] ?? label(code);
}

export function statusLabel(s: string | null | undefined): string {
  return (s && CANDIDATE_STATUS_LABEL[s as CandidateStatus]) || label(s);
}

export function reasonLabel(r: string | null | undefined): string {
  return (r && REJECT_REASON_LABEL[r as RejectReason]) || label(r);
}

const IN = "en-IN";

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = parseApiDate(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(IN, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: APP_TIME_ZONE });
}

export function fmtTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = parseApiDate(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString(IN, { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZone: APP_TIME_ZONE });
}

/** "12s ago", "4 min ago", "3 h ago", "2 d ago". */
export function fmtAgo(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return "never";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "—";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

/** Stopwatch for time-to-decision: "0:07", "1:42", "1:02:05". */
export function fmtTimer(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return "0:00";
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** Span between first and last seen: "41 s", "7 min", "2 h 05 min". */
export function fmtSpan(fromIso: string | null | undefined, toIso: string | null | undefined): string {
  if (!fromIso || !toIso) return "—";
  const ms = Date.parse(toIso) - Date.parse(fromIso);
  if (!Number.isFinite(ms) || ms < 0) return "—";
  const s = Math.round(ms / 1000);
  if (s < 90) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 90) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
}

export function fmtPct(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return `${(v * 100).toFixed(digits)}%`;
}

export function fmtConfidence(v: number | null | undefined): string {
  return fmtPct(v, 0);
}

export function fmtBytes(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

export function fmtHours(h: number | null | undefined): string {
  if (h === null || h === undefined || !Number.isFinite(h)) return "—";
  return h >= 100 ? `${Math.round(h).toLocaleString(IN)} h` : `${h.toFixed(1)} h`;
}

/**
 * Background for a precision cell. Insufficient data (n < 20) is neutral
 * slate whatever the number says — a 100% over 3 reviews is not a signal.
 */
export function precisionTone(p: number | null | undefined, insufficient: boolean): { bg: string; text: string } {
  if (insufficient || p === null || p === undefined || !Number.isFinite(p)) return { bg: "bg-slate-50", text: "text-slate-500" };
  if (p >= 0.9) return { bg: "bg-emerald-100", text: "text-emerald-900" };
  if (p >= 0.8) return { bg: "bg-emerald-50", text: "text-emerald-800" };
  if (p >= 0.65) return { bg: "bg-amber-50", text: "text-amber-800" };
  if (p >= 0.5) return { bg: "bg-amber-100", text: "text-amber-900" };
  return { bg: "bg-rose-100", text: "text-rose-900" };
}

/** Heatmap intensity class for a count relative to the max (5 steps of one hue). */
export function heatTone(count: number, max: number): string {
  if (!count || max <= 0) return "bg-slate-50 text-slate-400";
  const r = count / max;
  if (r > 0.8) return "bg-rose-600 text-white";
  if (r > 0.6) return "bg-rose-400 text-white";
  if (r > 0.4) return "bg-rose-300 text-rose-950";
  if (r > 0.2) return "bg-rose-200 text-rose-900";
  return "bg-rose-100 text-rose-900";
}

export interface HeatGrid {
  rows: { key: string; label: string; counts: number[] }[];
  hours: number[];
  max: number;
  total: number;
}

/** Normalise either `{cells:[{shift,hour,count}]}` or `{rows:[{shift,counts[24]}]}` into a grid. */
export function toHeatGrid(p: HeatmapPayload | null | undefined): HeatGrid {
  const hours = Array.from({ length: 24 }, (_, i) => i);
  const order: string[] = [];
  const labels = new Map<string, string>();
  for (const s of p?.shifts ?? []) {
    const code = typeof s === "string" ? s : s.code;
    if (!code) continue;
    order.push(code);
    labels.set(code, typeof s === "string" ? s : s.label || s.code);
  }
  const byShift = new Map<string, number[]>();
  const ensure = (k: string) => {
    if (!byShift.has(k)) {
      byShift.set(k, new Array(24).fill(0));
      if (!order.includes(k)) order.push(k);
    }
    return byShift.get(k)!;
  };
  for (const r of p?.rows ?? []) {
    const row = ensure(r.shift);
    if (r.label) labels.set(r.shift, r.label);
    (r.counts ?? []).slice(0, 24).forEach((c, i) => (row[i] += Number(c) || 0));
  }
  for (const c of p?.cells ?? []) {
    if (c.hour < 0 || c.hour > 23) continue;
    ensure(String(c.shift))[c.hour] += Number(c.count) || 0;
  }
  for (const k of order) ensure(k);
  const rows = order.map((k) => ({ key: k, label: labels.get(k) ?? k, counts: byShift.get(k)! }));
  let max = 0;
  let total = 0;
  for (const r of rows) for (const c of r.counts) {
    max = Math.max(max, c);
    total += c;
  }
  return { rows, hours, max, total };
}

/** HIRA PPE line for the context panel. No structured HIRA PPE exists (D-15). */
export function hiraPpeNote(ctx: CandidateContext | null | undefined): string {
  const v = (ctx?.hiraPpe ?? ctx?.hira_ppe ?? "UNSTRUCTURED") as string;
  if (!v || v === "UNSTRUCTURED") {
    return "HIRA PPE is unstructured at this site (free text only), so required PPE comes from the rule binding, made stricter by any active permit.";
  }
  return `HIRA PPE: ${v}`;
}

const AI_META = /^(model|model_?id|model_?name|engine|provider|tokens?|input_?tokens|output_?tokens|total_?tokens|usage|cost|cost_?usd|price|latency|latency_?ms|duration_?ms|elapsed(_?ms)?|response_?ms|prompt_?tokens|completion_?tokens|cache_\w+)$/i;

/**
 * Enrichment output may be shown; the model that produced it, its tokens,
 * cost and latency may not (house rule). Recursively drop those keys.
 */
export function stripAiMeta<T>(v: T): T {
  if (Array.isArray(v)) return v.map((x) => stripAiMeta(x)) as unknown as T;
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (AI_META.test(k)) continue;
      out[k] = stripAiMeta(x);
    }
    return out as T;
  }
  return v;
}

/** A shell-safe one-line description of what the docker command does, for the copy hint. */
export const DOCKER_HINT =
  "Run this once on the gateway box. The agent exchanges the code for its own device token; the code then stops working.";

export const SUPPLEMENT_COPY =
  "SafeOps Vision supplements and does not replace fire detection systems, emergency alarms or the site's emergency response. Raise the alarm and follow the site emergency procedure first.";
