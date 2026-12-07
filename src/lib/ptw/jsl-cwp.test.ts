// Unit tests for the JSL Common Work Permit helpers. Node's built-in runner via tsx:
//   npm run test:unit
// paperStage must agree with the server's jsl_cwp.paper_stage (which decides):
// the cases below are the backend's tests/test_ptw_jsl_cwp.py::test_paper_stage.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CLOSURE_ITEMS_FALLBACK, applicableBlocks, closureMissing, gasApplies, hoursBetween, issuesBySection, num, paperStage,
  plantTimeText, sameSerial, toLocalInput,
} from "./jsl-cwp";

const sig = (...keys: string[]) => Object.fromEntries(keys.map((k) => [k, { signed: true }]));

test("paperStage mirrors the server mapping", () => {
  // A paper permit is run on paper: Active (issued on paper) until the closure is fully signed.
  const cases: [string[], string][] = [
    [[], "ACTIVE"],
    [["receiver"], "ACTIVE"],
    [["receiver", "issuer"], "ACTIVE"],
    [["receiver", "issuer", "areaIncharge"], "ACTIVE"],
    [["receiver", "issuer", "areaIncharge", "closureReceiver"], "ACTIVE"],
    [["receiver", "issuer", "areaIncharge", "closureReceiver", "closureIssuer"], "ACTIVE"],
    [["receiver", "issuer", "areaIncharge", "closureReceiver", "closureIssuer", "closureAreaIncharge"], "CLOSED"],
    [["closureReceiver", "closureIssuer", "closureAreaIncharge"], "CLOSED"],
    [["areaIncharge"], "ACTIVE"],
  ];
  for (const [keys, want] of cases) assert.equal(paperStage(sig(...keys)), want, keys.join(","));
  assert.equal(paperStage({ closureReceiver: { signed: true }, closureIssuer: { signed: false }, closureAreaIncharge: { signed: true } }), "ACTIVE");
});

const def = {
  workTypes: [
    { code: "HOT_WORK", label: "Hot Work", block: "B", permitType: "HOT_WORK", hazard: "HOT_WORK" },
    { code: "WORK_AT_HEIGHT", label: "Work at Height", block: "C", permitType: "WORK_AT_HEIGHT", hazard: "WORK_AT_HEIGHT" },
    { code: "EXCAVATION", label: "Excavation", block: "D", permitType: "EXCAVATION", hazard: "EXCAVATION" },
    { code: "OTHER", label: "Other", block: null, permitType: "GENERAL_COLD", hazard: "GENERAL" },
  ],
  blocks: ["A", "B", "C", "D"].map((code) => ({ code, title: code, workTypes: [], items: [] })),
  gasTestRequired: ["HOT_WORK", "CONFINED_SPACE"],
  gasTestPrompted: ["EXCAVATION"],
};

test("applicableBlocks: A always, then each ticked type's block in paper order", () => {
  assert.deepEqual(applicableBlocks(def, []), ["A"]);
  assert.deepEqual(applicableBlocks(def, ["WORK_AT_HEIGHT", "HOT_WORK"]), ["A", "B", "C"]);
  assert.deepEqual(applicableBlocks(def, ["OTHER"]), ["A"]);
});

test("gasApplies", () => {
  assert.equal(gasApplies(def, ["HOT_WORK"]), "required");
  assert.equal(gasApplies(def, ["EXCAVATION"]), "prompted");
  assert.equal(gasApplies(def, ["WORK_AT_HEIGHT"]), null);
});

test("hoursBetween and toLocalInput", () => {
  assert.equal(hoursBetween("2026-12-03T09:00", "2026-12-03T17:00"), 8);
  assert.equal(hoursBetween("", "2026-12-03T17:00"), null);
  assert.equal(hoursBetween("x", "y"), null);
  assert.equal(toLocalInput(new Date(Date.UTC(2026, 11, 3, 3, 35))), "2026-12-03T09:05"); // plant clock (IST)
  assert.equal(toLocalInput(new Date(Date.UTC(2026, 11, 3, 19, 0))), "2026-12-04T00:30"); // next day in IST
});

test("num reads typed readings", () => {
  assert.equal(num("20.9"), 20.9);
  assert.equal(num("20.9 %"), 20.9);
  assert.equal(num("5ppm"), 5);
  assert.equal(num(""), null);
  assert.equal(num("abc"), null);
});

test("issuesBySection groups in order", () => {
  const g = issuesBySection([
    { section: "loto", message: "a", severity: "error" },
    { section: "gasTest", message: "b", severity: "error" },
    { section: "loto", message: "c", severity: "warning" },
  ]);
  assert.deepEqual(Object.keys(g), ["loto", "gasTest"]);
  assert.equal(g.loto.length, 2);
});

test("plantTimeText: a zone-less time is plant time, an instant is shown on the plant clock", () => {
  assert.equal(plantTimeText("2026-12-06T04:14"), plantTimeText("2026-12-05T22:44:00Z"));
  assert.equal(plantTimeText("2026-12-06T04:14:00"), plantTimeText("2026-12-05T22:44:00+00:00"));
  assert.match(plantTimeText("2026-12-06T04:14"), /06 Dec 2026, 0?4:14\s?am/i);
  assert.equal(plantTimeText(null), "—");
  assert.equal(plantTimeText("not a date"), "not a date");
});

// closureMissing mirrors jsl_cwp.paper_closure_check on the server
// (tests/test_ptw_jsl_cwp.py::test_paper_closure_check_needs_every_signature_and_tick).
const ALL_SIGS = sig("receiver", "issuer", "areaIncharge", "closureReceiver", "closureIssuer", "closureAreaIncharge");
const allDone = () => Object.fromEntries(CLOSURE_ITEMS_FALLBACK.map((c) => [c.code, "DONE" as const]));

test("closureMissing: a fully signed and ticked paper closes", () => {
  assert.deepEqual(closureMissing(ALL_SIGS, allDone(), CLOSURE_ITEMS_FALLBACK, true), []);
});

test("closureMissing: every missing signature and tick is named", () => {
  const { closureIssuer: _drop, ...sigs } = ALL_SIGS;
  const ticks = { ...allDone(), HOUSEKEEPING: null };
  assert.deepEqual(closureMissing(sigs, ticks, CLOSURE_ITEMS_FALLBACK, false), [
    "Closure: Permit Issuer signature", "Housekeeping done not ticked",
  ]);
});

test("closureMissing: NA only where the paper allows it, LOTO not when there are isolations", () => {
  const na = { ...allDone(), GUARDS_REINSTATED: "NA" as const, LOTO_REMOVED: "NA" as const };
  assert.deepEqual(closureMissing(ALL_SIGS, na, CLOSURE_ITEMS_FALLBACK, false), []);
  assert.deepEqual(closureMissing(ALL_SIGS, na, CLOSURE_ITEMS_FALLBACK, true),
    ["LOTO removed / re-energised by authorised person (cannot be NA when the permit has isolations)"]);
  assert.deepEqual(closureMissing(ALL_SIGS, { ...allDone(), HOUSEKEEPING: "NA" }, CLOSURE_ITEMS_FALLBACK, false),
    ["Housekeeping done (cannot be NA)"]);
});

test("sameSerial ignores case, outer spaces and leading zeros, like the server", () => {
  assert.ok(sameSerial("0458", "458"));
  assert.ok(sameSerial(" 0458 ", "0458"));
  assert.ok(sameSerial("a12", "A12"));
  assert.ok(!sameSerial("0459", "0458"));
  assert.ok(!sameSerial("", "0458"));
  assert.ok(!sameSerial(null, null));
});
