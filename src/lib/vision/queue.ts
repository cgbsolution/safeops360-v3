// Review Queue ordering, saved views and bulk actions. Pure.

import {
  REJECT_REASONS,
  REVIEWABLE_STATUSES,
  type BulkRejectBody,
  type CandidateListItem,
  type CandidateStatus,
  type RejectReason,
  type Severity,
} from "./types";

export const SEVERITY_RANK: Record<Severity, number> = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 };

/** Contract order (§5 GET /candidates): severity desc, then firstSeenAt asc (oldest first). */
export function compareQueue(a: CandidateListItem, b: CandidateListItem): number {
  const s = (SEVERITY_RANK[b.severity] ?? 0) - (SEVERITY_RANK[a.severity] ?? 0);
  if (s !== 0) return s;
  const t = Date.parse(a.firstSeenAt) - Date.parse(b.firstSeenAt);
  if (t !== 0 && !Number.isNaN(t)) return t;
  return (a.number ?? "").localeCompare(b.number ?? "");
}

export function sortQueue<T extends CandidateListItem>(items: T[]): T[] {
  return items.slice().sort(compareQueue);
}

export function isReviewable(c: Pick<CandidateListItem, "status">): boolean {
  return REVIEWABLE_STATUSES.includes(c.status);
}

/** Spot-check candidates were auto-accepted and are sampled for a human check. */
export function needsSpotCheck(c: Pick<CandidateListItem, "status" | "spotCheck" | "spotCheckResult">): boolean {
  return c.status === "AUTO_ACCEPTED" && !!c.spotCheck && !c.spotCheckResult;
}

export function isActionable(c: CandidateListItem): boolean {
  return isReviewable(c) || needsSpotCheck(c);
}

export type SavedViewKey = "pending" | "my_areas" | "high" | "suppressed" | "spot_check";

export const SAVED_VIEWS: { key: SavedViewKey; label: string; hint: string }[] = [
  { key: "pending", label: "All pending", hint: "Every candidate waiting for a decision" },
  { key: "my_areas", label: "My areas", hint: "Areas you own or are assigned to" },
  { key: "high", label: "High severity", hint: "High and critical only" },
  { key: "suppressed", label: "Suppressed by context", hint: "Rejected by the system as authorised activity — for audit" },
  { key: "spot_check", label: "Spot-check", hint: "Auto-promoted findings sampled for a human check" },
];

export function savedViewKey(raw: string | null | undefined): SavedViewKey {
  return (SAVED_VIEWS.find((v) => v.key === raw)?.key ?? "pending") as SavedViewKey;
}

/** Candidates the given one can be merged into: same camera + rule, not itself, not terminal. */
export function mergeTargets(source: CandidateListItem, pool: CandidateListItem[]): CandidateListItem[] {
  return pool.filter(
    (c) =>
      c.id !== source.id &&
      c.cameraId === source.cameraId &&
      c.ruleCode === source.ruleCode &&
      (isReviewable(c) || c.status === "ACCEPTED" || c.status === "AUTO_ACCEPTED")
  );
}

/**
 * Bulk actions offered on selected rows. Reject only — bulk accept is
 * deliberately absent (each accepted finding becomes a record a person vouches for).
 */
export const BULK_ACTIONS = ["REJECT"] as const;
export type BulkAction = (typeof BULK_ACTIONS)[number];

export type BulkRejectResult = { ok: true; body: BulkRejectBody } | { ok: false; error: string };

export function buildBulkReject(ids: string[], reason: RejectReason | "" | null | undefined, note?: string | null): BulkRejectResult {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (unique.length === 0) return { ok: false, error: "Select at least one candidate." };
  if (!reason || !(REJECT_REASONS as readonly string[]).includes(reason)) {
    return { ok: false, error: "A reject reason is required for a bulk reject." };
  }
  const n = (note ?? "").trim();
  if (reason === "OTHER" && !n) return { ok: false, error: "Add a note to explain “Other”." };
  return { ok: true, body: { candidateIds: unique, rejectReason: reason, ...(n ? { note: n } : {}) } };
}

/** Rows that can be bulk-rejected (only pending ones; never spot-checks or finished rows). */
export function bulkSelectable(c: CandidateListItem): boolean {
  return isReviewable(c);
}

export const TERMINAL_STATUSES: CandidateStatus[] = ["ACCEPTED", "AUTO_ACCEPTED", "REJECTED", "MERGED", "EXPIRED"];

/** Age buckets used by the Overview (§5 GET /overview). */
export const AGE_BUCKETS = [
  { key: "lt1h", label: "< 1 h", maxMs: 3_600_000 },
  { key: "1to4h", label: "1–4 h", maxMs: 4 * 3_600_000 },
  { key: "4to24h", label: "4–24 h", maxMs: 24 * 3_600_000 },
  { key: "gt24h", label: "> 24 h", maxMs: Infinity },
] as const;

export function ageBucket(firstSeenAt: string, now: number = Date.now()): (typeof AGE_BUCKETS)[number]["key"] {
  const age = Math.max(0, now - Date.parse(firstSeenAt));
  for (const b of AGE_BUCKETS) if (age < b.maxMs) return b.key;
  return "gt24h";
}
