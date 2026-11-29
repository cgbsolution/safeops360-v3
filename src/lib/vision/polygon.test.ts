// Zone Editor validation — mirrors the server (§5 POST /zones). npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MIN_POLYGON_AREA,
  footPoint,
  isSelfIntersecting,
  moveVertex,
  normalisePolygon,
  pointInPolygon,
  polygonArea,
  previewBox,
  removeVertex,
  shouldSnapClose,
  validateCalibration,
  validatePolygon,
  validateZoneDraft,
} from "./polygon";
import type { Pt } from "./types";

const square: Pt[] = [
  [0.1, 0.2],
  [0.9, 0.2],
  [0.9, 0.95],
  [0.1, 0.95],
];

test("a valid zone passes and reports its area", () => {
  const r = validatePolygon(square);
  assert.equal(r.ok, true);
  assert.deepEqual(r.issues, []);
  assert.ok(Math.abs(r.area - 0.6) < 1e-9);
});

test("fewer than 3 points is rejected", () => {
  const r = validatePolygon([
    [0.1, 0.1],
    [0.5, 0.5],
  ]);
  assert.equal(r.ok, false);
  assert.ok(r.issues.some((i) => i.code === "too_few_points"));
});

test("points outside [0,1] are rejected", () => {
  const r = validatePolygon([
    [0.1, 0.1],
    [1.2, 0.1],
    [0.5, 0.8],
  ]);
  assert.equal(r.ok, false);
  assert.ok(r.issues.some((i) => i.code === "out_of_bounds"));
  const neg = validatePolygon([
    [-0.01, 0.1],
    [0.6, 0.1],
    [0.5, 0.8],
  ]);
  assert.ok(neg.issues.some((i) => i.code === "out_of_bounds"));
  const nan = validatePolygon([
    [Number.NaN, 0.1],
    [0.6, 0.1],
    [0.5, 0.8],
  ]);
  assert.ok(nan.issues.some((i) => i.code === "out_of_bounds"));
});

test("a bow-tie (self-intersecting) outline is rejected", () => {
  const bowtie: Pt[] = [
    [0.1, 0.1],
    [0.9, 0.9],
    [0.9, 0.1],
    [0.1, 0.9],
  ];
  assert.equal(isSelfIntersecting(bowtie), true);
  const r = validatePolygon(bowtie);
  assert.equal(r.ok, false);
  assert.ok(r.issues.some((i) => i.code === "self_intersecting"));
});

test("a fold-back along one edge counts as self-intersecting", () => {
  const fold: Pt[] = [
    [0.1, 0.1],
    [0.5, 0.1],
    [0.3, 0.1],
    [0.3, 0.6],
  ];
  assert.equal(isSelfIntersecting(fold), true);
});

test("a concave (L-shaped) zone is valid", () => {
  const L: Pt[] = [
    [0.1, 0.1],
    [0.5, 0.1],
    [0.5, 0.4],
    [0.3, 0.4],
    [0.3, 0.8],
    [0.1, 0.8],
  ];
  assert.equal(isSelfIntersecting(L), false);
  assert.equal(validatePolygon(L).ok, true);
});

test("a sliver below the minimum area is rejected; just above it passes", () => {
  const tiny: Pt[] = [
    [0.5, 0.5],
    [0.51, 0.5],
    [0.51, 0.51],
    [0.5, 0.51],
  ];
  assert.ok(polygonArea(tiny) < MIN_POLYGON_AREA);
  assert.ok(validatePolygon(tiny).issues.some((i) => i.code === "too_small"));
  const side = Math.sqrt(MIN_POLYGON_AREA) + 0.001;
  const ok: Pt[] = [
    [0.2, 0.2],
    [0.2 + side, 0.2],
    [0.2 + side, 0.2 + side],
    [0.2, 0.2 + side],
  ];
  assert.equal(validatePolygon(ok).ok, true);
});

test("collinear points have zero area and are rejected", () => {
  const line: Pt[] = [
    [0.1, 0.1],
    [0.5, 0.5],
    [0.9, 0.9],
  ];
  assert.ok(validatePolygon(line).issues.some((i) => i.code === "too_small"));
});

test("an explicitly closed ring (first point repeated) is normalised, not doubled", () => {
  const closed: Pt[] = [...square, [0.1, 0.2]];
  assert.equal(normalisePolygon(closed).length, 4);
  assert.equal(validatePolygon(closed).ok, true);
});

test("consecutive duplicate points are flagged", () => {
  const dup: Pt[] = [
    [0.1, 0.1],
    [0.1, 0.1],
    [0.6, 0.1],
    [0.5, 0.8],
  ];
  assert.ok(validatePolygon(dup).issues.some((i) => i.code === "duplicate_points"));
});

test("MACHINE_GUARD needs equipment; name and type are required; open outline is reported", () => {
  const base = { name: "Press 3 guard", zoneType: "MACHINE_GUARD" as const, polygon: square };
  assert.equal(validateZoneDraft(base).ok, false);
  assert.ok(validateZoneDraft(base).issues.some((i) => /equipment/i.test(i)));
  assert.equal(validateZoneDraft({ ...base, equipmentId: "eq1" }).ok, true);
  assert.equal(validateZoneDraft({ ...base, zoneType: "RESTRICTED" }).ok, true);
  assert.ok(validateZoneDraft({ ...base, name: "  ", equipmentId: "eq1" }).issues.some((i) => /name/i.test(i)));
  assert.ok(validateZoneDraft({ ...base, zoneType: "", equipmentId: "eq1" }).issues.some((i) => /type/i.test(i)));
  assert.ok(validateZoneDraft({ ...base, equipmentId: "eq1", closed: false }).issues.some((i) => /close/i.test(i)));
});

test("foot point is the bottom-centre of the box, and point-in-polygon uses it", () => {
  assert.deepEqual(footPoint([0.4, 0.2, 0.6, 0.7]), [0.5, 0.7]);
  assert.equal(pointInPolygon([0.5, 0.5], square), true);
  assert.equal(pointInPolygon([0.05, 0.5], square), false);
  assert.equal(pointInPolygon([0.1, 0.5], square), true, "on an edge counts as inside");
  const box = previewBox([0.5, 0.9]);
  assert.deepEqual(footPoint(box), [0.5, 0.9]);
});

test("snap-close only triggers near the first point once there are 3 points", () => {
  const two: Pt[] = [
    [0.1, 0.1],
    [0.5, 0.1],
  ];
  assert.equal(shouldSnapClose(two, [0.1, 0.1], 1000, 500), false);
  const three: Pt[] = [...two, [0.5, 0.5]];
  assert.equal(shouldSnapClose(three, [0.105, 0.1], 1000, 500), true); // 5 px away
  assert.equal(shouldSnapClose(three, [0.2, 0.1], 1000, 500), false); // 100 px away
});

test("vertex move clamps into the image; delete removes one point", () => {
  const moved = moveVertex(square, 1, [1.4, -0.2]);
  assert.deepEqual(moved[1], [1, 0]);
  assert.equal(removeVertex(square, 0).length, 3);
});

test("two-point calibration validates points and distance", () => {
  const ok = validateCalibration({ p1: { x: 0.2, y: 0.8 }, p2: { x: 0.6, y: 0.8 }, distanceM: 5 }, 1280, 720);
  assert.equal(ok.ok, true);
  assert.ok(ok.metresPerPixel && Math.abs(ok.metresPerPixel - 5 / 512) < 1e-9);
  assert.equal(validateCalibration({ p1: null, p2: null, distanceM: 5 }, 1280, 720).ok, false);
  assert.equal(validateCalibration({ p1: { x: 0.2, y: 0.8 }, p2: { x: 0.6, y: 0.8 }, distanceM: 0 }, 1280, 720).ok, false);
  assert.equal(validateCalibration({ p1: { x: 0.2, y: 0.8 }, p2: { x: 0.201, y: 0.8 }, distanceM: 5 }, 1280, 720).ok, false);
});
