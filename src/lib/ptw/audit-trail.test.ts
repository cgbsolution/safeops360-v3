// Unit tests for the permit Audit Trail builder. Node's built-in runner via tsx:
//   npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPermitAuditTrail, type AuditInput } from "./audit-trail";

const permit: AuditInput["permit"] = {
  createdAt: "2026-12-15T07:05:00.000Z", originatorName: "Lalit Nair",
  workCompletedAt: null, workCompletedByName: null, outcome: null,
  siteVerifiedAt: null, siteVerifiedByName: null,
  closedAt: null, closedByName: null, closingRemark: null, closureType: null,
  cancelledAt: null, cancelledByName: null, cancellationReason: null, expiredAt: null,
};
const empty = { workflow: [], approvals: [], suspensions: [], extensions: [], gasReadings: [] };
const wf = (id: string, action: string, stepName: string, at: string, extra: Partial<AuditInput["workflow"][0]> = {}) =>
  ({ id, action, stepName, stepType: null, performedAt: at, comments: null, by: "Lalit Nair",
     fromStatus: null, toStatus: null, ...extra });

const LATE = "Issued, worked and closed on paper; submitted late (after it was closed) and recorded directly as "
  + "closed from the scanned closed paper by Lalit Nair.";

test("a closed paper submitted late: raised from paper, then closed directly; the filled-in chain is not shown", () => {
  const t = "2026-12-15T07:05:10.000Z";
  const events = buildPermitAuditTrail({
    ...empty,
    permit: { ...permit, closedAt: "2026-12-14T11:00:00.000Z", workCompletedAt: "2026-12-14T10:00:00.000Z" },
    paper: { serialNo: "4521", digitisedBy: "Lalit Nair", digitisedAt: "2026-12-15T07:05:10.040Z",
             lateSubmitted: { byName: "Lalit Nair", at: t }, closedFromPaper: null },
    workflow: [
      wf("1", "SUBMITTED", "Raised by Permit Receiver", t, { comments: LATE }),
      wf("2", "APPROVED", "Issuer Approval", t, { comments: LATE }),
      wf("3", "APPROVED", "Area In-charge Approval", t, { comments: LATE }),
      wf("4", "EXECUTED", "Receiver Accepts Permit", t, { comments: LATE }),
      wf("5", "APPROVED", "Area In-charge Closure", t, { comments: LATE, stepType: "CLOSURE" }),
    ],
    // Paper signatures, at the times written on the paper.
    approvals: [
      { id: "a1", step: "ISSUER", decision: "APPROVED", comments: LATE, conditions: null,
        decidedAt: "2026-12-14T03:00:00.000Z", by: "R. Singh" },
      { id: "a2", step: "CLOSURE", decision: "APPROVED", comments: LATE, conditions: null,
        decidedAt: "2026-12-14T11:00:00.000Z", by: "P. Kumar" },
    ],
    gasReadings: [{ id: "g1", recordedAt: "2026-12-14T04:00:00.000Z", isExceedance: false, isPreEntry: true,
                    instrumentSerial: null, readings: [], recordedBy: "Lalit Nair" }],
  });
  assert.deepEqual(events.map((e) => e.title), ["Permit raised from paper", "Closed directly"]);
  assert.equal(events[0].by, "Lalit Nair");
  assert.match(events[0].detail ?? "", /no\. 4521/);
  assert.equal(events[1].badge?.text, "Direct close");
});

test("a paper permit closed later from the paper: raised by one person, closed by another", () => {
  const raisedAt = "2026-12-10T05:00:00.000Z";
  const closedAt = "2026-12-12T09:30:00.000Z";
  const events = buildPermitAuditTrail({
    ...empty, permit,
    paper: { serialNo: "77", digitisedBy: "A. Desk", digitisedAt: raisedAt, lateSubmitted: null,
             closedFromPaper: { byName: "B. Desk", at: closedAt, paperSerialNo: "77" } },
    workflow: [
      wf("1", "SUBMITTED", "Raised by Permit Receiver", "2026-12-10T05:00:01.000Z", { by: "A. Desk" }),
      wf("2", "APPROVED", "Issuer Approval", "2026-12-10T05:00:01.000Z", { by: "A. Desk" }),
      wf("3", "APPROVED", "Area In-charge Closure", "2026-12-12T09:30:00.500Z", { by: "B. Desk", stepType: "CLOSURE" }),
    ],
  });
  assert.deepEqual(events.map((e) => [e.title, e.by]),
    [["Permit raised from paper", "A. Desk"], ["Permit closed from the paper", "B. Desk"]]);
});

test("a permit run in the tool: each act once, approvals merged with their conditions, suspend not doubled", () => {
  const events = buildPermitAuditTrail({
    ...empty,
    permit: { ...permit, workCompletedAt: "2026-12-15T10:00:00.000Z", workCompletedByName: "Ravi", outcome: "COMPLETED",
              siteVerifiedAt: "2026-12-15T10:30:00.000Z", siteVerifiedByName: "Issuer Iyer",
              closedAt: "2026-12-15T11:00:00.000Z", closedByName: "Area Arora" },
    paper: null,
    workflow: [
      wf("1", "SUBMITTED", "Raised by Permit Receiver", "2026-12-15T07:00:00.000Z", { by: "Ravi" }),
      wf("2", "APPROVED", "Issuer Approval", "2026-12-15T07:30:00.000Z", { by: "Issuer Iyer" }),
      wf("3", "ESCALATED", "Receiver Accepts Permit", "2026-12-15T08:00:00.000Z",
         { by: "HSE", fromStatus: "ACTIVE", toStatus: "SUSPENDED" }),
      wf("4", "APPROVED", "Area In-charge Closure", "2026-12-15T11:00:00.000Z", { by: "Area Arora", stepType: "CLOSURE" }),
    ],
    approvals: [
      { id: "a1", step: "ISSUER", decision: "APPROVED", comments: null, conditions: "Fire watch on",
        decidedAt: "2026-12-15T07:30:00.200Z", by: "Issuer Iyer" },
      { id: "a2", step: "CLOSURE", decision: "APPROVED", comments: null, conditions: null,
        decidedAt: "2026-12-15T11:00:00.200Z", by: "Area Arora" },
    ],
    suspensions: [{ id: "s1", reason: "GAS_ALARM", reasonDetail: null, suspendedAt: "2026-12-15T08:00:00.000Z",
                    resumedAt: null, resumptionConditions: null, reFlraRequired: false, suspendedBy: "HSE", resumedBy: null }],
  });
  assert.deepEqual(events.map((e) => e.title), [
    "Permit raised", "Issuer Approval", "Permit suspended", "Work completed", "Site verified at hand-back", "Permit closed",
  ]);
  assert.equal(events[1].conditions, "Fire watch on");
  assert.equal(events[5].step, "Area In-charge Closure");
});

test("cancelled: shown once, from the workflow row when there is one", () => {
  const base = { ...empty, paper: null,
                 permit: { ...permit, cancelledAt: "2026-12-15T09:00:00.000Z", cancelledByName: "HSE",
                           cancellationReason: "Job moved" } };
  const withRow = buildPermitAuditTrail({ ...base, workflow: [
    wf("1", "SUBMITTED", "Raised", "2026-12-15T07:00:00.000Z"),
    wf("2", "CANCELLED", "Cancelled", "2026-12-15T09:00:00.000Z", { by: "HSE", comments: "Job moved" }),
  ] });
  assert.deepEqual(withRow.map((e) => e.title), ["Permit raised", "Permit cancelled"]);
  const noRow = buildPermitAuditTrail(base);
  assert.deepEqual(noRow.map((e) => [e.title, e.by]), [["Permit raised", "Lalit Nair"], ["Permit cancelled", "HSE"]]);
});

test("expired by the system: shown as System, once, not as an escalation by the initiator", () => {
  const events = buildPermitAuditTrail({
    ...empty, paper: null,
    permit: { ...permit, expiredAt: "2026-12-15T09:00:00.000Z" },
    workflow: [
      wf("1", "SUBMITTED", "Raised", "2026-12-15T07:00:00.000Z"),
      wf("2", "ESCALATED", "Area In-charge Closure", "2026-12-15T09:00:00.000Z",
         { comments: "Permit auto-expired (validity window ended). Was: ACTIVE.", fromStatus: "ACTIVE", toStatus: "EXPIRED" }),
    ],
  });
  assert.deepEqual(events.map((e) => [e.title, e.by]), [["Permit raised", "Lalit Nair"], ["Permit expired", "System"]]);
  assert.equal(events[1].detail, "Its validity ended while it was Active.");
});
