// Unit tests for the JSL Common Work Permit helpers. Node's built-in runner via tsx:
//   npm run test:unit
// paperStage must agree with the server's jsl_cwp.paper_stage (which decides):
// the cases below are the backend's tests/test_ptw_jsl_cwp.py::test_paper_stage.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applicableBlocks, gasApplies, hoursBetween, issuesBySection, num, paperStage, plantTimeText, toLocalInput } from "./jsl-cwp";

const sig = (...keys: string[]) => Object.fromEntries(keys.map((k) => [k, { signed: true }]));

test("paperStage mirrors the server mapping", () => {
  const cases: [string[], string][] = [
    [[], "ISSUER"],
    [["receiver"], "ISSUER"],
    [["receiver", "issuer"], "AREA_INCHARGE"],
    [["receiver", "issuer", "areaIncharge"], "ACTIVE"],
    [["receiver", "issuer", "areaIncharge", "closureReceiver"], "WORK_COMPLETED"],
    [["receiver", "issuer", "areaIncharge", "closureReceiver", "closureIssuer"], "HANDBACK"],
    [["receiver", "issuer", "areaIncharge", "closureReceiver", "closureIssuer", "closureAreaIncharge"], "CLOSED"],
    [["receiver", "issuer", "areaIncharge", "closureIssuer"], "ACTIVE"],
    [["areaIncharge"], "ISSUER"],
  ];
  for (const [keys, want] of cases) assert.equal(paperStage(sig(...keys)), want, keys.join(","));
  assert.equal(paperStage({ issuer: { signed: false }, areaIncharge: { signed: true } }), "ISSUER");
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
