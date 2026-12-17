// Unit tests for the control-center formatters. Node's built-in runner via tsx:
//   npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  activeRows,
  briefParts,
  complianceBand,
  defaultZone,
  filterQuery,
  fmtAgo,
  fmtDelta,
  fmtDuration,
  fmtPct,
  pctInWindow,
  typeInfo,
  shiftForTime,
  restoreLine,
  sortExceptions,
  groupAreas,
  zoneForArea,
} from "./ops";

test("zero-baseline delta renders an em dash, never −100%", () => {
  assert.equal(fmtDelta(null), "—");
  assert.equal(fmtDelta(undefined), "—");
  assert.equal(fmtDelta(3), "+3");
  assert.equal(fmtDelta(-4), "−4");
  assert.equal(fmtDelta(0), "±0");
});

test("durations", () => {
  assert.equal(fmtDuration(45), "45 m");
  assert.equal(fmtDuration(125), "2h 05m");
  assert.equal(fmtDuration(120), "2h");
  assert.equal(fmtDuration(60 * 50), "2d 2h");
  assert.equal(fmtDuration(null), "");
});

test("relative time", () => {
  const now = new Date("2026-11-23T16:14:00Z");
  assert.equal(fmtAgo(new Date("2026-11-23T16:13:48Z"), now), "12s ago");
  assert.equal(fmtAgo("2026-11-23T16:04:00Z", now), "10 min ago");
});

test("compliance bands and n/a", () => {
  assert.equal(complianceBand(95), "ok");
  assert.equal(complianceBand(80), "warn");
  assert.equal(complianceBand(60), "crit");
  assert.equal(complianceBand(null), "na");
  assert.equal(fmtPct(null), "n/a");
  assert.equal(fmtPct(88.6), "89%");
});

test("restore line", () => {
  assert.equal(restoreLine({ status: "on_track", minutesToRestore: 200 }), "On track");
  assert.equal(restoreLine({ status: "due_soon", minutesToRestore: 35 }), "Due in 35 m");
  assert.equal(restoreLine({ status: "overdue", minutesToRestore: -50 }), "Overdue 50 m");
});

test("brief risk highlighting", () => {
  assert.deepEqual(briefParts("12 active. [[SIMOPS at dock]]. Bottleneck."), [
    { text: "12 active. ", risk: false },
    { text: "SIMOPS at dock", risk: true },
    { text: ". Bottleneck.", risk: false },
  ]);
  assert.deepEqual(briefParts("plain"), [{ text: "plain", risk: false }]);
});

test("exceptions sort critical → low, then by age", () => {
  const out = sortExceptions([
    { id: "a", severity: "low" as const, since: "2026-11-23T10:00:00Z" },
    { id: "b", severity: "critical" as const, since: "2026-11-23T12:00:00Z" },
    { id: "c", severity: "critical" as const, since: "2026-11-23T09:00:00Z" },
    { id: "d", severity: "high" as const, since: null },
  ]);
  assert.deepEqual(out.map((x) => x.id), ["c", "b", "d", "a"]);
});

test("default zone prefers the first impaired zone", () => {
  assert.equal(defaultZone([{ id: "a", impairmentCodes: [] }, { id: "b", impairmentCodes: ["SZ-03"] }]), "b");
  assert.equal(defaultZone([{ id: "a", impairmentCodes: [] }]), "a");
  // many undrawn areas: the quiet ones have no shape; guidance opens on the one with work
  const sq = [{ x: 0, y: 0 }, { x: 9, y: 0 }, { x: 9, y: 9 }, { x: 0, y: 9 }];
  assert.equal(defaultZone([{ id: "q", impairmentCodes: [], polygon: [], permitCount: 0 }, { id: "w", impairmentCodes: [], polygon: sq, permitCount: 1 }]), "w");
  assert.equal(defaultZone([{ id: "q", impairmentCodes: [], polygon: [], permitCount: 0 }]), "q");
  assert.equal(defaultZone([]), null);
});

test("window position and filter query", () => {
  assert.equal(pctInWindow("2026-11-23T12:00:00Z", "2026-11-23T00:00:00Z", "2026-11-24T00:00:00Z"), 50);
  assert.equal(pctInWindow("2026-11-25T00:00:00Z", "2026-11-23T00:00:00Z", "2026-11-24T00:00:00Z"), 100);
  assert.equal(filterQuery({ plant: "p1", range: "today" }), "?plant=p1");
  assert.equal(filterQuery({ plant: "p1", area: "z", shift: "B", range: "shift" }), "?plant=p1&area=z&shift=B&range=shift");
});

test("activeRows: the timeline keeps active permits only and drops rows left empty", () => {
  const bar = (permitId: string, kind: "active" | "overrun" | "scheduled" | "closed", lane = 0) => ({
    permitId, number: permitId, type: "HOT_WORK", kind, start: "", end: "", validTo: "", holder: null, lane,
  });
  const rows = activeRows([
    { areaId: "a", areaName: "CRD / Office", bars: [bar("00011", "overrun")], hidden: 0, more: [] },
    { areaId: null, areaName: "Unassigned", bars: [bar("00032", "active"), bar("00013", "overrun", 1)], hidden: 2,
      more: [bar("00009", "overrun", 2), bar("00031", "active", 3), bar("c", "closed", 2)] },
    { areaId: "b", areaName: "B", bars: [bar("s", "scheduled")], hidden: 0 },
  ]);
  assert.deepEqual(rows.map((r) => [r.areaName, r.bars.map((b) => b.permitId)]), [["Unassigned", ["00032", "00031"]]]);
});

test("typeInfo never throws on a missing or unknown type (crashed the timeline legend)", () => {
  assert.equal(typeInfo(undefined).color, "#94A3B8");
  assert.equal(typeInfo(null).label, "other");
  assert.equal(typeInfo("NEW_TYPE").label, "new type");
  assert.equal(typeInfo("HOT_WORK").glyph, "H");
});

test("shiftForTime: overlap picks the latest start, gaps return null, night wraps midnight", () => {
  const S = [
    { code: "B", startHour: 14, endHour: 22 },
    { code: "C", startHour: 22, endHour: 6 },
    { code: "G", startHour: 9, endHour: 17 },
  ];
  assert.equal(shiftForTime(10, S)?.code, "G");
  assert.equal(shiftForTime(15.5, S)?.code, "B");
  assert.equal(shiftForTime(23, S)?.code, "C");
  assert.equal(shiftForTime(3, S)?.code, "C");
  assert.equal(shiftForTime(7, S), null);
});

test("formatDateTime reads a zone-less API time as UTC", async () => {
  const { formatDateTime, formatDate } = await import("../utils");
  assert.equal(formatDateTime("2026-12-11T06:30:00"), formatDateTime("2026-12-11T06:30:00Z"));
  assert.match(formatDateTime("2026-12-11T06:30:00.221000"), /12:00/);
  assert.match(formatDateTime(new Date("2026-12-11T06:30:00Z")), /12:00/);
  assert.match(formatDate("2026-12-11T20:00:00"), /12 Dec 2026/);
});

test("groupAreas puts 'Main location / Area' names under their main location", () => {
  const g = groupAreas([{ name: "SMS-2 / Caster" }, { name: "HRM / Steckel Mill" }, { name: "admin / Office" }, { name: "HRM / Finishing" }]);
  assert.deepEqual(g?.map((x) => x.label), ["admin", "HRM", "SMS-2"]);
  assert.deepEqual(g?.[1].items.map((a) => a.name), ["HRM / Steckel Mill", "HRM / Finishing"]);
  // Any area without a main location, or only one main location: a flat list.
  assert.equal(groupAreas([{ name: "HRM / Steckel Mill" }, { name: "Workshop" }]), null);
  assert.equal(groupAreas([{ name: "HRM / A" }, { name: "HRM / B" }]), null);
  assert.equal(groupAreas([]), null);
});

test("zoneForArea selects the area's own tile, else the main location holding it", () => {
  const zones = [{ id: "loc:HRM", areaIds: ["a1", "a2"] }, { id: "loc:none", areaIds: [] }, { id: "z9" }];
  assert.equal(zoneForArea(zones, "a2"), "loc:HRM");
  assert.equal(zoneForArea(zones, "z9"), "z9");
  assert.equal(zoneForArea(zones, "zz"), null);
  assert.equal(zoneForArea(zones, null), null);
});
