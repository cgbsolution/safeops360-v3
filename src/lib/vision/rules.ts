// Rule catalogue helpers for the Rule Bindings screen. Pure.
//
// The server computes `available` / `unavailableReason` from the gateway's
// installed model classes (§5 `GET /rules/catalogue?gatewayId=`). When the
// server sends them they win; `ruleAvailability` only fills in when a field is
// missing, using the same rule: a rule is available only if every class it
// needs is provided by some installed model. PPE rules with no PPE model are
// UNAVAILABLE — shown disabled with the reason, never faked (brief §3.1).

import type { InstalledModel, RuleDef, RuleBinding, Zone, ZoneType, AutoPromoteState, Maturity } from "./types";

export interface Availability {
  available: boolean;
  reason: string | null;
  missingClasses: string[];
}

/** Every class the gateway's installed models can emit (lower-cased). */
export function installedClasses(models: InstalledModel[] | null | undefined): Set<string> {
  const out = new Set<string>();
  for (const m of models ?? []) for (const c of m?.classes ?? []) if (c) out.add(String(c).toLowerCase());
  return out;
}

const NO_MODEL_CLASSES = new Set(["PATROL_VLM", "NVR_NATIVE_EVENT"]);

export function ruleAvailability(
  rule: Pick<RuleDef, "code" | "requiredModelClasses" | "scope" | "available" | "unavailableReason" | "missingClasses">,
  models: InstalledModel[] | null | undefined,
  opts: { gatewaySelected?: boolean } = {}
): Availability {
  if (typeof rule.available === "boolean") {
    return {
      available: rule.available,
      reason: rule.available ? null : rule.unavailableReason || "The required detection model is not installed on this gateway.",
      missingClasses: rule.missingClasses ?? [],
    };
  }
  const required = (rule.requiredModelClasses ?? []).map((c) => String(c).toLowerCase());
  if (required.length === 0 || NO_MODEL_CLASSES.has(rule.code)) return { available: true, reason: null, missingClasses: [] };
  if (opts.gatewaySelected === false) {
    return { available: false, reason: "Select a gateway to check which detection models are installed.", missingClasses: required };
  }
  const have = installedClasses(models);
  const missing = required.filter((c) => !have.has(c));
  if (missing.length === 0) return { available: true, reason: null, missingClasses: [] };
  const ppe = missing.some((c) => ["no_helmet", "helmet", "no_vest", "vest", "harness", "phone", "fire", "smoke"].includes(c));
  return {
    available: false,
    reason:
      (ppe ? "No PPE / hazard detection model is installed on this gateway" : "The required detection model is not installed on this gateway") +
      ` (missing: ${missing.join(", ")}). The rule cannot fire until a model that detects ${missing.length === 1 ? "this class" : "these classes"} is installed.`,
    missingClasses: missing,
  };
}

/** Zones a rule can bind to on this camera (zone-scoped rules need a matching zone type). */
export function bindableZones(rule: Pick<RuleDef, "scope" | "zoneTypes">, zones: Zone[]): Zone[] {
  const active = zones.filter((z) => z.active !== false);
  if (!rule.zoneTypes || rule.zoneTypes.length === 0) return rule.scope === "ZONE" ? active : [];
  const allowed = new Set<ZoneType>(rule.zoneTypes);
  return active.filter((z) => allowed.has(z.zoneType));
}

/** Can this rule be bound camera-wide (no zone)? Zone-scoped rules cannot. */
export function allowsCameraWide(rule: Pick<RuleDef, "scope">): boolean {
  return rule.scope === "CAMERA";
}

/** Patrol findings come from the Virtual Safety Walk, not from a binding. */
export function isBindable(rule: Pick<RuleDef, "scope">): boolean {
  return rule.scope !== "SERVER";
}

/**
 * Why the "Enable" button is disabled for this rule on this camera, or null
 * when it can be enabled. Order = what the configurer should fix first.
 */
export function enableBlocker(
  rule: RuleDef,
  zones: Zone[],
  availability: Availability,
  opts: { canConfigure: boolean; equipmentCount?: number }
): string | null {
  if (!opts.canConfigure) return "You need VISION.CONFIGURE to change rule bindings.";
  if (!isBindable(rule)) return "Configured through the Virtual Safety Walk, not per camera.";
  if (!availability.available) return availability.reason;
  if (rule.scope === "ZONE" && bindableZones(rule, zones).length === 0) {
    const types = rule.zoneTypes.map(zoneTypeLabel).join(" / ");
    return `Draw a ${types || "zone"} zone on this camera first.`;
  }
  if (rule.code === "GUARD_ZONE_ENTRY_NO_LOTO" && (opts.equipmentCount ?? 1) === 0) {
    return "Requires Equipment + LOTO data at this plant: no equipment is registered.";
  }
  return null;
}

export const ZONE_TYPE_LABEL: Record<ZoneType, string> = {
  RESTRICTED: "Restricted",
  PPE_REQUIRED: "PPE required",
  VEHICLE_LANE: "Vehicle lane",
  PEDESTRIAN_LANE: "Pedestrian lane",
  EXIT_KEEP_CLEAR: "Exit — keep clear",
  HOT_WORK_AREA: "Hot-work area",
  HEIGHT_WORK_AREA: "Work-at-height area",
  MACHINE_GUARD: "Machine guard",
};

export function zoneTypeLabel(t: string | null | undefined): string {
  if (!t) return "—";
  return ZONE_TYPE_LABEL[t as ZoneType] ?? t.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}

/** Stroke / fill colours per zone type (portal palette: rose / amber / emerald / primary / slate). */
export const ZONE_TYPE_TONE: Record<ZoneType, { stroke: string; fill: string }> = {
  RESTRICTED: { stroke: "#e11d48", fill: "rgba(225,29,72,0.18)" },
  PPE_REQUIRED: { stroke: "#d97706", fill: "rgba(217,119,6,0.18)" },
  VEHICLE_LANE: { stroke: "#475569", fill: "rgba(71,85,105,0.18)" },
  PEDESTRIAN_LANE: { stroke: "#059669", fill: "rgba(5,150,105,0.18)" },
  EXIT_KEEP_CLEAR: { stroke: "#059669", fill: "rgba(5,150,105,0.12)" },
  HOT_WORK_AREA: { stroke: "#be123c", fill: "rgba(190,18,60,0.14)" },
  HEIGHT_WORK_AREA: { stroke: "#b45309", fill: "rgba(180,83,9,0.14)" },
  MACHINE_GUARD: { stroke: "#1d4ed8", fill: "rgba(29,78,216,0.16)" },
};

export function zoneTone(t: string | null | undefined) {
  return ZONE_TYPE_TONE[t as ZoneType] ?? { stroke: "#475569", fill: "rgba(71,85,105,0.15)" };
}

export const MATURITY_BADGE: Record<Maturity, { label: string; className: string; hint: string }> = {
  PRODUCTION: { label: "Production", className: "border-emerald-200 bg-emerald-50 text-emerald-800", hint: "Validated for routine use." },
  PILOT: { label: "Pilot", className: "border-amber-200 bg-amber-50 text-amber-800", hint: "Works, but review every finding while precision is established." },
  LIMITED: { label: "Limited", className: "border-slate-200 bg-slate-100 text-slate-700", hint: "Narrow conditions only (camera angle, distance, lighting)." },
};

export const AUTO_PROMOTE_BADGE: Record<AutoPromoteState, { label: string; className: string }> = {
  OFF: { label: "Off", className: "border-slate-200 bg-slate-100 text-slate-700" },
  ELIGIBLE: { label: "Eligible", className: "border-primary-200 bg-primary-50 text-primary-800" },
  ON: { label: "On", className: "border-emerald-200 bg-emerald-50 text-emerald-800" },
  SUSPENDED: { label: "Suspended", className: "border-rose-200 bg-rose-50 text-rose-800" },
};

/** Binding effective value: the override, else the rule default. */
export function effectiveThresholds(rule: RuleDef, b: Partial<RuleBinding> | null | undefined) {
  return {
    minConfidence: b?.minConfidence ?? rule.defaultMinConfidence,
    dwellSec: b?.dwellSec ?? rule.defaultDwellSec,
    cooldownSec: b?.cooldownSec ?? rule.defaultCooldownSec,
    minTrackFrames: b?.minTrackFrames ?? rule.defaultMinTrackFrames,
    severity: b?.severityOverride ?? rule.defaultSeverity,
  };
}

/** Plain-language auto-promote eligibility line for a binding. */
export function autoPromoteSummary(rule: Pick<RuleDef, "autoPromoteEligible" | "code">, b: Pick<RuleBinding, "autoPromoteEnabled" | "autoPromoteState" | "autoPromoteThreshold" | "autoPromoteMinReviews"> | null): string {
  if (!rule.autoPromoteEligible) {
    return ["PERSON_DOWN", "SMOKE_FIRE", "PATROL_VLM"].includes(rule.code)
      ? "Never auto-promoted: every finding is reviewed by a person."
      : "Not eligible for auto-promotion.";
  }
  if (!b) return "Eligible once enabled and precision is proven.";
  const t = `${Math.round((b.autoPromoteThreshold ?? 0.9) * 100)}% precision over ≥${b.autoPromoteMinReviews ?? 50} reviews`;
  switch (b.autoPromoteState) {
    case "ON":
      return `Auto-promoting (${t}); a spot-check sample still goes to the queue.`;
    case "ELIGIBLE":
      return `Thresholds met (${t}); auto-promote is not switched on.`;
    case "SUSPENDED":
      return "Suspended: spot-check precision fell below the threshold. An admin must resume it.";
    default:
      return b.autoPromoteEnabled ? `Switched on, waiting for ${t}.` : `Off. Needs ${t}.`;
  }
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Binding form validation (thresholds, schedule, auto-promote numbers). Pure. */
export function validateBindingInput(b: {
  minConfidence?: number | null;
  dwellSec?: number | null;
  cooldownSec?: number | null;
  minTrackFrames?: number | null;
  mergeWindowSec?: number | null;
  activeScheduleJson?: { days: number[]; windows: { start: string; end: string }[] } | null;
  autoPromoteThreshold?: number | null;
  autoPromoteMinReviews?: number | null;
}): string[] {
  const issues: string[] = [];
  const num = (v: number | null | undefined) => v !== null && v !== undefined && !Number.isNaN(v);
  if (num(b.minConfidence) && (b.minConfidence! < 0 || b.minConfidence! > 1)) issues.push("Minimum confidence must be between 0 and 1.");
  if (num(b.dwellSec) && b.dwellSec! < 0) issues.push("Dwell time cannot be negative.");
  if (num(b.cooldownSec) && b.cooldownSec! < 0) issues.push("Cooldown cannot be negative.");
  if (num(b.minTrackFrames) && (b.minTrackFrames! < 1 || !Number.isInteger(b.minTrackFrames!))) issues.push("Minimum track frames must be a whole number of at least 1.");
  if (num(b.mergeWindowSec) && (b.mergeWindowSec! < 30 || b.mergeWindowSec! > 86400)) issues.push("Merge window must be between 30 s and 24 h.");
  const s = b.activeScheduleJson;
  if (s) {
    if (!s.days?.length) issues.push("Pick at least one day for the schedule, or make the rule always active.");
    if (s.days?.some((d) => d < 1 || d > 7)) issues.push("Schedule days must be 1 (Mon) to 7 (Sun).");
    if (!s.windows?.length) issues.push("Add at least one time window, or make the rule always active.");
    for (const w of s.windows ?? []) {
      if (!HHMM.test(w.start) || !HHMM.test(w.end)) issues.push(`Time window ${w.start || "?"}–${w.end || "?"} must use HH:MM.`);
      else if (w.start === w.end) issues.push(`Time window ${w.start}–${w.end} is empty.`);
    }
  }
  if (num(b.autoPromoteThreshold) && (b.autoPromoteThreshold! < 0.5 || b.autoPromoteThreshold! > 1)) issues.push("Auto-promote precision threshold must be between 50% and 100%.");
  if (num(b.autoPromoteMinReviews) && b.autoPromoteMinReviews! < 1) issues.push("Auto-promote needs at least 1 review.");
  return issues;
}

export const WEEKDAYS = [
  { n: 1, short: "Mon" },
  { n: 2, short: "Tue" },
  { n: 3, short: "Wed" },
  { n: 4, short: "Thu" },
  { n: 5, short: "Fri" },
  { n: 6, short: "Sat" },
  { n: 7, short: "Sun" },
];

export function scheduleSummary(s: { days: number[]; windows: { start: string; end: string }[] } | null | undefined): string {
  if (!s) return "Always active";
  const days = s.days?.length === 7 ? "Every day" : (s.days ?? []).map((d) => WEEKDAYS.find((w) => w.n === d)?.short ?? d).join(", ");
  const win = (s.windows ?? []).map((w) => `${w.start}–${w.end}`).join(", ");
  return `${days || "No days"}${win ? ` · ${win}` : ""}`;
}

/**
 * Auto-promote controls offered for a binding in its current state
 * (§5 POST /bindings/{id}/auto-promote; every action needs a reason).
 */
export function autoPromoteActions(b: { autoPromoteState: AutoPromoteState; autoPromoteEnabled: boolean }, ruleEligible: boolean): import("./types").AutoPromoteAction[] {
  if (!ruleEligible) return [];
  switch (b.autoPromoteState) {
    case "ON":
      return ["SUSPEND", "DISABLE"];
    case "SUSPENDED":
      return ["RESUME", "DISABLE"];
    case "ELIGIBLE":
      return b.autoPromoteEnabled ? ["DISABLE"] : ["ENABLE"];
    default:
      return b.autoPromoteEnabled ? ["DISABLE"] : ["ENABLE"];
  }
}
