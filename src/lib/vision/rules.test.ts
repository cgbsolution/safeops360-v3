// Rule Bindings — unavailable-rule state when a model is missing (brief §11). npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { autoPromoteSummary, bindableZones, enableBlocker, installedClasses, ruleAvailability } from "./rules";
import { heatTone, precisionTone, stripAiMeta, toHeatGrid, fmtTimer } from "./format";
import type { InstalledModel, RuleDef, Zone } from "./types";

const rule = (over: Partial<RuleDef>): RuleDef => ({
  code: "PPE_HELMET_MISSING",
  name: "Helmet missing",
  description: "",
  maturity: "PRODUCTION",
  scope: "ZONE",
  zoneTypes: ["PPE_REQUIRED"],
  requiredModelClasses: ["person", "no_helmet"],
  contextDependencies: [],
  defaultMinConfidence: 0.5,
  defaultDwellSec: 5,
  defaultCooldownSec: 120,
  defaultMinTrackFrames: 5,
  stopObservationType: "UNSAFE_ACT",
  stopCategoryCode: "PPE",
  stopSubCategoryCode: "PPE_NOT_WORN",
  defaultSeverity: "MEDIUM",
  autoPromoteEligible: true,
  escalate: false,
  ...over,
});

const baseModel: InstalledModel[] = [{ modelId: "yolox_s", version: "0.1.1", role: "base", classes: ["person", "vehicle", "object"] }];
const ppeModel: InstalledModel[] = [...baseModel, { modelId: "ppe", role: "ppe", classes: ["helmet", "no_helmet", "vest", "no_vest"] }];
const zone = (over: Partial<Zone>): Zone => ({
  id: "z1",
  cameraId: "c1",
  name: "Bay 4",
  zoneType: "PPE_REQUIRED",
  polygon: [
    [0.1, 0.1],
    [0.9, 0.1],
    [0.5, 0.9],
  ],
  subLocation: null,
  equipmentId: null,
  active: true,
  ...over,
});

test("a PPE rule is unavailable when no PPE model is installed, and names the missing class", () => {
  const a = ruleAvailability(rule({}), baseModel);
  assert.equal(a.available, false);
  assert.deepEqual(a.missingClasses, ["no_helmet"]);
  assert.match(a.reason ?? "", /No PPE/);
  assert.match(a.reason ?? "", /no_helmet/);
});

test("the same rule becomes available once a model provides the classes", () => {
  assert.equal(ruleAvailability(rule({}), ppeModel).available, true);
  assert.equal(installedClasses(ppeModel).has("no_helmet"), true);
});

test("the server's own available/unavailableReason wins over the client computation", () => {
  const a = ruleAvailability(rule({ available: false, unavailableReason: "PPE model not installed" }), ppeModel);
  assert.equal(a.available, false);
  assert.equal(a.reason, "PPE model not installed");
  assert.equal(ruleAvailability(rule({ available: true }), baseModel).available, true);
});

test("no installed models at all → every model-dependent rule unavailable; person rules need 'person'", () => {
  assert.equal(ruleAvailability(rule({ code: "ZONE_INTRUSION", requiredModelClasses: ["person"] }), []).available, false);
  assert.equal(ruleAvailability(rule({ code: "ZONE_INTRUSION", requiredModelClasses: ["person"] }), baseModel).available, true);
  assert.equal(ruleAvailability(rule({ code: "NVR_NATIVE_EVENT", requiredModelClasses: [] }), []).available, true);
});

test("enable is blocked with the unavailable reason; the reason is shown, the rule is not hidden", () => {
  const r = rule({});
  const blocker = enableBlocker(r, [zone({})], ruleAvailability(r, baseModel), { canConfigure: true });
  assert.ok(blocker && /no_helmet/.test(blocker));
  assert.equal(enableBlocker(r, [zone({})], ruleAvailability(r, ppeModel), { canConfigure: true }), null);
});

test("enable is blocked without CONFIGURE, without a matching zone, and for server-scope patrol", () => {
  const r = rule({});
  const ok = ruleAvailability(r, ppeModel);
  assert.match(enableBlocker(r, [zone({})], ok, { canConfigure: false }) ?? "", /CONFIGURE/);
  assert.match(enableBlocker(r, [zone({ zoneType: "RESTRICTED" })], ok, { canConfigure: true }) ?? "", /zone/);
  const patrol = rule({ code: "PATROL_VLM", scope: "SERVER", zoneTypes: [], requiredModelClasses: [] });
  assert.match(enableBlocker(patrol, [], ruleAvailability(patrol, []), { canConfigure: true }) ?? "", /Safety Walk/);
  const guard = rule({ code: "GUARD_ZONE_ENTRY_NO_LOTO", zoneTypes: ["MACHINE_GUARD"], requiredModelClasses: ["person"] });
  assert.match(
    enableBlocker(guard, [zone({ zoneType: "MACHINE_GUARD", equipmentId: "e" })], ruleAvailability(guard, baseModel), { canConfigure: true, equipmentCount: 0 }) ?? "",
    /Equipment \+ LOTO/
  );
});

test("bindable zones filter by the rule's zone types and skip inactive zones", () => {
  const zs = [zone({ id: "a" }), zone({ id: "b", zoneType: "RESTRICTED" }), zone({ id: "c", active: false })];
  assert.deepEqual(
    bindableZones(rule({}), zs).map((z) => z.id),
    ["a"]
  );
});

test("never-auto-promoted rules say so", () => {
  assert.match(autoPromoteSummary(rule({ code: "SMOKE_FIRE", autoPromoteEligible: false }), null), /Never auto-promoted/);
  assert.match(
    autoPromoteSummary(rule({}), { autoPromoteEnabled: true, autoPromoteState: "SUSPENDED", autoPromoteThreshold: 0.9, autoPromoteMinReviews: 50 }),
    /Suspended/
  );
});

test("precision colour is neutral when n < 20, whatever the number", () => {
  assert.equal(precisionTone(1, true).bg, "bg-slate-50");
  assert.equal(precisionTone(0.95, false).bg, "bg-emerald-100");
  assert.equal(precisionTone(0.3, false).bg, "bg-rose-100");
  assert.equal(precisionTone(null, false).bg, "bg-slate-50");
});

test("heatmap normaliser accepts cells or rows and never divides by zero", () => {
  const g = toHeatGrid({ shifts: ["A", "B", "C"], cells: [{ shift: "A", hour: 10, count: 4 }, { shift: "C", hour: 23, count: 1 }] });
  assert.equal(g.rows.length, 3);
  assert.equal(g.rows[0].counts[10], 4);
  assert.equal(g.max, 4);
  assert.equal(g.total, 5);
  const r = toHeatGrid({ rows: [{ shift: "A", label: "06–14", counts: [1, 2, 3] }] });
  assert.equal(r.rows[0].label, "06–14");
  assert.equal(r.rows[0].counts.length, 24);
  const empty = toHeatGrid(null);
  assert.equal(empty.max, 0);
  assert.equal(heatTone(0, 0), "bg-slate-50 text-slate-400");
});

test("enrichment output never carries model name, tokens, cost or latency to the screen", () => {
  const raw = {
    model: "m-1",
    usage: { input_tokens: 10 },
    latency_ms: 812,
    costUsd: 0.01,
    findings: [{ title: "Loose cable", tokens: 3, description: "Across the walkway" }],
    summary: "One extra hazard",
  };
  const clean = stripAiMeta(raw) as Record<string, unknown>;
  assert.deepEqual(Object.keys(clean).sort(), ["findings", "summary"]);
  assert.deepEqual(clean.findings, [{ title: "Loose cable", description: "Across the walkway" }]);
});

test("time-to-decision stopwatch", () => {
  assert.equal(fmtTimer(0), "0:00");
  assert.equal(fmtTimer(7_400), "0:07");
  assert.equal(fmtTimer(102_000), "1:42");
  assert.equal(fmtTimer(3_725_000), "1:02:05");
  assert.equal(fmtTimer(null), "0:00");
});

import { validateBindingInput, scheduleSummary } from "./rules";
import { validateCameraInput } from "./camera";

test("binding validation: ranges, schedule windows, auto-promote numbers", () => {
  assert.deepEqual(validateBindingInput({ minConfidence: 0.6, dwellSec: 5, activeScheduleJson: null }), []);
  assert.ok(validateBindingInput({ minConfidence: 1.4 }).some((i) => /confidence/.test(i)));
  assert.ok(validateBindingInput({ activeScheduleJson: { days: [], windows: [{ start: "06:00", end: "22:00" }] } }).some((i) => /day/.test(i)));
  assert.ok(validateBindingInput({ activeScheduleJson: { days: [1], windows: [{ start: "6:00", end: "22:00" }] } }).some((i) => /HH:MM/.test(i)));
  assert.ok(validateBindingInput({ autoPromoteThreshold: 0.3 }).some((i) => /50%/.test(i)));
  assert.equal(scheduleSummary(null), "Always active");
  assert.equal(scheduleSummary({ days: [1, 2, 3, 4, 5, 6, 7], windows: [{ start: "06:00", end: "22:00" }] }), "Every day · 06:00–22:00");
});

test("camera form refuses credentials in the stream reference (the DB CHECK says the same)", () => {
  const ok = { name: "Bay 4", gatewayId: "g", areaId: "a", streamUriRef: "bay4-north", sampleFps: 3 };
  assert.deepEqual(validateCameraInput(ok), []);
  assert.ok(validateCameraInput({ ...ok, streamUriRef: "rtsp://admin:pw@10.0.0.4/stream1" }).some((i) => /credentials/.test(i)));
  assert.ok(validateCameraInput({ ...ok, sampleFps: 12 }).some((i) => /between 1 and 10/.test(i)));
});

import { autoPromoteActions } from "./rules";

test("auto-promote controls follow the state; ineligible rules get none", () => {
  assert.deepEqual(autoPromoteActions({ autoPromoteState: "OFF", autoPromoteEnabled: false }, true), ["ENABLE"]);
  assert.deepEqual(autoPromoteActions({ autoPromoteState: "OFF", autoPromoteEnabled: true }, true), ["DISABLE"]);
  assert.deepEqual(autoPromoteActions({ autoPromoteState: "ELIGIBLE", autoPromoteEnabled: false }, true), ["ENABLE"]);
  assert.deepEqual(autoPromoteActions({ autoPromoteState: "ON", autoPromoteEnabled: true }, true), ["SUSPEND", "DISABLE"]);
  assert.deepEqual(autoPromoteActions({ autoPromoteState: "SUSPENDED", autoPromoteEnabled: true }, true), ["RESUME", "DISABLE"]);
  assert.deepEqual(autoPromoteActions({ autoPromoteState: "ON", autoPromoteEnabled: true }, false), []);
});
