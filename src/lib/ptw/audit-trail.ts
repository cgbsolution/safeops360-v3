// The permit's Audit Trail: what was done to the permit in SafeOps360, by whom and when, one
// row per act (user, 2026-12-15: "system driven: who raised it, who closed it, a direct close
// shows as a direct close, whatever task we perform").
//
// Built from what the system recorded, not by replaying the workflow chain. When a paper permit
// is digitised or closed from the paper, the system fills in every step of the chain at that
// moment, each "done" by the person scanning it with the same comment. Those rows are not acts:
// they are replaced by what that person did (raised the permit from the paper, closed it). The
// signatures on the paper are on the permit form, with the times written on it.

import { formatDateTime, humanize, parseApiDate } from "@/lib/utils";

type When = string | Date;

export type AuditTone = "neutral" | "good" | "bad" | "warn" | "info";
export type AuditIcon =
  | "raise" | "approve" | "reject" | "close" | "cancel" | "suspend" | "resume" | "extend" | "gas" | "expire" | "note";

export type AuditEvent = {
  key: string;
  /** ISO time of the act. */
  at: string;
  title: string;
  /** The workflow step, where the title is not the step's own name. */
  step?: string | null;
  badge?: { text: string; tone: AuditTone } | null;
  /** Who did it; "System" for what the system does on its own. */
  by: string | null;
  detail?: string | null;
  conditions?: string | null;
  readings?: { parameter: string; value: string }[];
  icon: AuditIcon;
};

export type AuditInput = {
  permit: {
    createdAt: When;
    originatorName: string | null;
    workCompletedAt: When | null;
    workCompletedByName: string | null;
    outcome: string | null;
    siteVerifiedAt: When | null;
    siteVerifiedByName: string | null;
    closedAt: When | null;
    closedByName: string | null;
    closingRemark: string | null;
    closureType: string | null;
    cancelledAt: When | null;
    cancelledByName: string | null;
    cancellationReason: string | null;
    expiredAt: When | null;
  };
  /** A permit digitised from paper (JSL Common Work Permit, source PAPER_SCAN). */
  paper: {
    serialNo: string | null;
    digitisedBy: string | null;
    digitisedAt: When | null;
    lateSubmitted: { byName: string; at: string } | null;
    closedFromPaper: { byName: string; at: string; paperSerialNo: string | null } | null;
  } | null;
  workflow: {
    id: string;
    action: string;
    stepName: string;
    stepType: string | null;
    performedAt: When;
    comments: string | null;
    by: string | null;
    fromStatus: string | null;
    toStatus: string | null;
  }[];
  approvals: {
    id: string;
    step: string;
    decision: string;
    comments: string | null;
    conditions: string | null;
    decidedAt: When;
    by: string | null;
  }[];
  suspensions: {
    id: string;
    reason: string;
    reasonDetail: string | null;
    suspendedAt: When;
    resumedAt: When | null;
    resumptionConditions: string | null;
    reFlraRequired: boolean;
    suspendedBy: string | null;
    resumedBy: string | null;
  }[];
  extensions: {
    id: string;
    newValidTo: When;
    reason: string;
    status: string;
    approverComments: string | null;
    requestedAt: When;
    approvedAt: When | null;
    requestedBy: string | null;
    approvedBy: string | null;
  }[];
  gasReadings: {
    id: string;
    recordedAt: When;
    isExceedance: boolean;
    isPreEntry: boolean;
    instrumentSerial: string | null;
    readings: unknown;
    recordedBy: string | null;
  }[];
};

/** Rows the system writes in the same request as digitising or closing a paper permit. */
const PAPER_ACT_WINDOW_MS = 2 * 60_000;
/** An approval is written twice (workflow step + permit approval) in one request. */
const SAME_ACT_MS = 2 * 60_000;

const ACTION_BADGE: Record<string, { text: string; tone: AuditTone }> = {
  APPROVED: { text: "Approved", tone: "good" },
  REJECTED: { text: "Rejected", tone: "bad" },
  EXECUTED: { text: "Done", tone: "good" },
  VERIFIED: { text: "Verified", tone: "good" },
  ESCALATED: { text: "Escalated", tone: "warn" },
  COMMENTED: { text: "Comment", tone: "neutral" },
};

const ms = (w: When) => parseApiDate(w).getTime();
const iso = (w: When) => parseApiDate(w).toISOString();

export function buildPermitAuditTrail(input: AuditInput): AuditEvent[] {
  const { permit: p, paper } = input;
  const out: AuditEvent[] = [];

  // ── workflow rows that are not acts ──
  const paperActs = paper
    ? [paper.digitisedAt, paper.lateSubmitted?.at, paper.closedFromPaper?.at].filter((t): t is When => !!t).map(ms)
    : [];
  const workflow = [...input.workflow]
    .sort((a, b) => ms(a.performedAt) - ms(b.performedAt))
    .filter((w) => {
      // Filled in by the system when the paper was digitised or closed: shown as that act.
      if (paper && ["SUBMITTED", "APPROVED", "EXECUTED"].includes(w.action)
          && paperActs.some((t) => Math.abs(ms(w.performedAt) - t) <= PAPER_ACT_WINDOW_MS)) return false;
      // Suspend / resume also write a workflow row; the suspension record shows them.
      if ((w.fromStatus === "ACTIVE" && w.toStatus === "SUSPENDED")
          || (w.fromStatus === "SUSPENDED" && w.toStatus === "ACTIVE")) return false;
      return true;
    });

  // ── approvals: the same act as a workflow row is shown once (its conditions kept) ──
  const twinned = new Set<string>();
  const conditionsFor = new Map<string, string>();
  const approvals = input.approvals.filter((a) => {
    const twin = workflow.find((w) => !twinned.has(w.id) && w.action === a.decision
      && Math.abs(ms(w.performedAt) - ms(a.decidedAt)) <= SAME_ACT_MS && (!a.by || !w.by || a.by === w.by));
    if (twin) {
      twinned.add(twin.id);
      if (a.conditions) conditionsFor.set(twin.id, a.conditions);
      return false;
    }
    // A paper permit's other approvals are the paper's signatures, on the permit form.
    return !paper;
  });

  let raised = false;
  let closedRow = false;
  let cancelledRow = false;
  let expiredRow = false;
  for (const w of workflow) {
    const base = { key: `wf-${w.id}`, at: iso(w.performedAt), by: w.by, detail: w.comments,
                   conditions: conditionsFor.get(w.id) ?? null };
    // The expiry sweep writes its row on the current step, under the permit's initiator.
    if (w.toStatus === "EXPIRED" || /^Permit auto-expired/.test(w.comments ?? "")) {
      expiredRow = true;
      out.push({ ...base, title: "Permit expired", by: "System",
                 detail: w.fromStatus ? `Its validity ended while it was ${humanize(w.fromStatus)}.` : "Its validity ended.",
                 badge: { text: "Expired", tone: "bad" }, icon: "expire" });
    } else if (w.action === "SUBMITTED") {
      out.push({ ...base, title: raised ? "Permit re-submitted" : "Permit raised", icon: "raise" });
      raised = true;
    } else if (w.action === "CANCELLED") {
      cancelledRow = true;
      out.push({ ...base, title: w.stepName === "Cancelled" ? "Permit cancelled" : w.stepName,
                 badge: { text: "Cancelled", tone: "bad" }, icon: "cancel" });
    } else if (w.stepType === "CLOSURE" && w.action === "APPROVED") {
      closedRow = true;
      out.push({ ...base, title: "Permit closed", step: w.stepName, badge: { text: "Closed", tone: "good" }, icon: "close" });
    } else if (w.action === "REASSIGNED") {
      out.push({ ...base, title: "Task reassigned", step: w.stepName, icon: "note" });
    } else {
      out.push({ ...base, title: w.stepName,
                 badge: ACTION_BADGE[w.action] ?? { text: humanize(w.action), tone: "neutral" },
                 icon: w.action === "REJECTED" ? "reject" : w.action === "COMMENTED" ? "note" : "approve" });
    }
  }

  for (const a of approvals) {
    out.push({ key: `ap-${a.id}`, at: iso(a.decidedAt), title: humanize(a.step), by: a.by, detail: a.comments,
               conditions: a.conditions,
               badge: a.decision === "APPROVED" ? ACTION_BADGE.APPROVED : a.decision === "REJECTED" ? ACTION_BADGE.REJECTED
                 : { text: humanize(a.decision), tone: "neutral" },
               icon: a.decision === "REJECTED" ? "reject" : "approve" });
  }

  // ── raised and closed ──
  if (paper) {
    const no = paper.serialNo ? ` no. ${paper.serialNo}` : "";
    const late = paper.lateSubmitted;
    // Digitised and closed in one request: raised first, whatever the milliseconds say.
    const raisedAt = [paper.digitisedAt, late?.at].filter((t): t is When => !!t).sort((a, b) => ms(a) - ms(b))[0];
    if (raisedAt) {
      out.push({ key: "paper-raised", at: iso(raisedAt), title: "Permit raised from paper", by: paper.digitisedBy,
                 detail: late ? `Paper permit${no} digitised from the scanned closed paper.`
                   : `Paper permit${no} digitised from the scanned paper. It is run and closed on paper.`,
                 icon: "raise" });
    }
    if (late) {
      out.push({ key: "paper-direct-close", at: iso(late.at), title: "Closed directly",
                 badge: { text: "Direct close", tone: "good" }, by: late.byName,
                 detail: "The paper was already closed when it was submitted (late submitted), so the permit was "
                   + "recorded straight as closed. It was never open in SafeOps360.",
                 icon: "close" });
    } else if (paper.closedFromPaper) {
      const c = paper.closedFromPaper;
      out.push({ key: "paper-closed", at: iso(c.at), title: "Permit closed from the paper",
                 badge: { text: "Closed", tone: "good" }, by: c.byName,
                 detail: `Closed from the scanned closed paper${c.paperSerialNo ? ` (paper no. ${c.paperSerialNo})` : ""}.`,
                 icon: "close" });
    }
  } else {
    if (!raised) {
      out.push({ key: "raised", at: iso(p.createdAt), title: "Permit raised", by: p.originatorName, icon: "raise" });
    }
    if (p.workCompletedAt) {
      out.push({ key: "work-completed", at: iso(p.workCompletedAt), title: "Work completed", by: p.workCompletedByName,
                 badge: p.outcome ? { text: humanize(p.outcome), tone: p.outcome === "COMPLETED" ? "good" : "warn" } : null,
                 icon: "approve" });
    }
    if (p.siteVerifiedAt) {
      out.push({ key: "site-verified", at: iso(p.siteVerifiedAt), title: "Site verified at hand-back",
                 by: p.siteVerifiedByName, badge: { text: "Verified", tone: "good" }, icon: "approve" });
    }
    if (p.closedAt && !closedRow && !cancelledRow && !p.cancelledAt) {
      const unexecuted = p.closureType === "UNEXECUTED_CLOSURE";
      out.push({ key: "closed", at: iso(p.closedAt), title: unexecuted ? "Withdrawn — not executed" : "Permit closed",
                 by: p.closedByName ?? "System", detail: p.closingRemark,
                 badge: unexecuted ? { text: "Withdrawn", tone: "neutral" } : { text: "Closed", tone: "good" },
                 icon: "close" });
    }
  }
  if (p.cancelledAt && !cancelledRow) {
    out.push({ key: "cancelled", at: iso(p.cancelledAt), title: "Permit cancelled", by: p.cancelledByName,
               detail: p.cancellationReason, badge: { text: "Cancelled", tone: "bad" }, icon: "cancel" });
  }
  if (p.expiredAt && !expiredRow) {
    out.push({ key: "expired", at: iso(p.expiredAt), title: "Permit expired", by: "System",
               detail: "Its validity ended.", badge: { text: "Expired", tone: "bad" }, icon: "expire" });
  }

  // ── what happened while it was open ──
  for (const s of input.suspensions) {
    out.push({ key: `sus-${s.id}`, at: iso(s.suspendedAt), title: "Permit suspended", by: s.suspendedBy,
               badge: { text: humanize(s.reason), tone: "warn" }, detail: s.reasonDetail,
               conditions: s.reFlraRequired ? "A new site safety check is required before it resumes." : null,
               icon: "suspend" });
    if (s.resumedAt) {
      out.push({ key: `res-${s.id}`, at: iso(s.resumedAt), title: "Permit resumed", by: s.resumedBy,
                 conditions: s.resumptionConditions, icon: "resume" });
    }
  }
  for (const e of input.extensions) {
    const decided = (e.status === "APPROVED" || e.status === "REJECTED") && !!e.approvedAt;
    out.push({ key: `ext-${e.id}`, at: iso(e.requestedAt), title: "Extension requested", by: e.requestedBy,
               badge: decided ? null : { text: humanize(e.status), tone: e.status === "PENDING" ? "warn" : "neutral" },
               detail: `New validity to ${formatDateTime(e.newValidTo)}. ${e.reason}`.trim(), icon: "extend" });
    if (decided) {
      out.push({ key: `ext-d-${e.id}`, at: iso(e.approvedAt as When),
                 title: e.status === "APPROVED" ? "Extension approved" : "Extension rejected", by: e.approvedBy,
                 badge: e.status === "APPROVED" ? ACTION_BADGE.APPROVED : ACTION_BADGE.REJECTED,
                 detail: e.approverComments, icon: e.status === "APPROVED" ? "extend" : "reject" });
    }
  }
  // A paper permit's gas readings are copied from the paper (the person scanning did not take
  // them); they are in the permit's gas log.
  if (!paper) {
    for (const g of input.gasReadings) {
      const readings = Array.isArray(g.readings)
        ? (g.readings as any[]).map((r) => ({ parameter: String(r?.parameter ?? ""), value: String(r?.value ?? "") }))
        : [];
      out.push({ key: `gas-${g.id}`, at: iso(g.recordedAt), title: g.isPreEntry ? "Gas test (pre-entry)" : "Gas test",
                 by: g.recordedBy, badge: g.isExceedance ? { text: "Exceedance", tone: "bad" } : null,
                 detail: g.instrumentSerial ? `Instrument ${g.instrumentSerial}` : null, readings, icon: "gas" });
    }
  }

  return out.sort((a, b) => ms(a.at) - ms(b.at));
}

