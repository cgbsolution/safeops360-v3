// Queue ordering + bulk reject (brief §11 "bulk reject requiring a reason"). npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { BULK_ACTIONS, ageBucket, buildBulkReject, bulkSelectable, mergeTargets, needsSpotCheck, sortQueue } from "./queue";
import { visionApi } from "./api";
import type { CandidateListItem } from "./types";

const c = (over: Partial<CandidateListItem>): CandidateListItem => ({
  id: "x",
  number: "VC-2026-NW-0001",
  plantId: "p",
  cameraId: "cam1",
  areaId: "a1",
  zoneId: null,
  ruleCode: "PPE_HELMET_MISSING",
  status: "PENDING_REVIEW",
  firstSeenAt: "2026-11-30T10:00:00Z",
  lastSeenAt: "2026-11-30T10:05:00Z",
  eventCount: 1,
  distinctTrackCount: 1,
  peakConfidence: 0.8,
  severity: "MEDIUM",
  ...over,
});

test("queue order: severity desc, then oldest first", () => {
  const sorted = sortQueue([
    c({ id: "m-new", severity: "MEDIUM", firstSeenAt: "2026-11-30T10:10:00Z" }),
    c({ id: "h", severity: "HIGH", firstSeenAt: "2026-11-30T11:00:00Z" }),
    c({ id: "m-old", severity: "MEDIUM", firstSeenAt: "2026-11-30T09:00:00Z" }),
    c({ id: "crit", severity: "CRITICAL", firstSeenAt: "2026-11-30T12:00:00Z" }),
    c({ id: "low", severity: "LOW", firstSeenAt: "2026-11-29T09:00:00Z" }),
  ]);
  assert.deepEqual(
    sorted.map((x) => x.id),
    ["crit", "h", "m-old", "m-new", "low"]
  );
});

test("bulk reject requires a reason", () => {
  const r = buildBulkReject(["a", "b"], null);
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /reason is required/i);
  assert.equal(buildBulkReject(["a"], "").ok, false);
  assert.equal(buildBulkReject(["a"], "NOT_A_REASON" as never).ok, false);
});

test("bulk reject requires a selection and dedupes ids", () => {
  assert.equal(buildBulkReject([], "DUPLICATE").ok, false);
  const r = buildBulkReject(["a", "a", "b"], "DUPLICATE");
  assert.equal(r.ok, true);
  if (r.ok) assert.deepEqual(r.body, { candidateIds: ["a", "b"], rejectReason: "DUPLICATE" });
});

test("bulk reject with OTHER needs a note, which is sent trimmed", () => {
  assert.equal(buildBulkReject(["a"], "OTHER", "  ").ok, false);
  const r = buildBulkReject(["a"], "OTHER", "  drill in progress ");
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.body.note, "drill in progress");
});

test("there is no bulk accept: the only bulk action is reject, and the API client has no bulk-accept call", () => {
  assert.deepEqual([...BULK_ACTIONS], ["REJECT"]);
  const keys = Object.keys(visionApi);
  assert.ok(keys.includes("bulkReject"));
  assert.equal(
    keys.some((k) => /bulk/i.test(k) && /accept/i.test(k)),
    false
  );
  // the bulk body has no decision field the server could read as an accept
  const r = buildBulkReject(["a"], "FALSE_DETECTION");
  assert.ok(r.ok && !("decision" in r.body));
});

test("only pending rows are bulk-selectable", () => {
  assert.equal(bulkSelectable(c({ status: "PENDING_REVIEW" })), true);
  assert.equal(bulkSelectable(c({ status: "PENDING_ENRICHMENT" })), true);
  assert.equal(bulkSelectable(c({ status: "ACCEPTED" })), false);
  assert.equal(bulkSelectable(c({ status: "AUTO_ACCEPTED", spotCheck: true })), false);
});

test("spot-check candidates are auto-accepted ones not yet checked", () => {
  assert.equal(needsSpotCheck(c({ status: "AUTO_ACCEPTED", spotCheck: true })), true);
  assert.equal(needsSpotCheck(c({ status: "AUTO_ACCEPTED", spotCheck: true, spotCheckResult: "CONFIRMED" })), false);
  assert.equal(needsSpotCheck(c({ status: "PENDING_REVIEW", spotCheck: true })), false);
});

test("merge targets: same camera + rule, not itself, not rejected", () => {
  const src = c({ id: "s" });
  const pool = [
    src,
    c({ id: "same" }),
    c({ id: "other-rule", ruleCode: "ZONE_INTRUSION" }),
    c({ id: "other-cam", cameraId: "cam2" }),
    c({ id: "rejected", status: "REJECTED" }),
    c({ id: "accepted", status: "ACCEPTED" }),
  ];
  assert.deepEqual(
    mergeTargets(src, pool).map((x) => x.id),
    ["same", "accepted"]
  );
});

test("age buckets match the overview's <1 h / 1–4 h / 4–24 h / >24 h", () => {
  const now = Date.parse("2026-11-30T12:00:00Z");
  assert.equal(ageBucket("2026-11-30T11:30:00Z", now), "lt1h");
  assert.equal(ageBucket("2026-11-30T09:30:00Z", now), "1to4h");
  assert.equal(ageBucket("2026-11-30T01:00:00Z", now), "4to24h");
  assert.equal(ageBucket("2026-11-28T12:00:00Z", now), "gt24h");
});
