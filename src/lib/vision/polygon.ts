// Zone polygon geometry for the Zone Editor. Pure functions, no DOM.
//
// Mirrors the server's validation (§5 `POST /zones`): ≥3 points, every
// coordinate in [0, 1] (normalised image space), closed, not
// self-intersecting, and area > 0.0005. The server re-validates; this exists
// so the editor can say what is wrong before the save button is pressed.
//
// "Closed" means a ring: the polygon is stored WITHOUT the first point
// repeated at the end (see the edge config payload in §4). A trailing
// duplicate of the first point is dropped by `normalisePolygon`.

import type { Pt, XY, ZoneType } from "./types";

export const MIN_POLYGON_AREA = 0.0005;
export const MIN_POINTS = 3;
const EPS = 1e-12;

export type PolygonIssueCode = "too_few_points" | "out_of_bounds" | "duplicate_points" | "self_intersecting" | "too_small";

export interface PolygonIssue {
  code: PolygonIssueCode;
  message: string;
}

export interface PolygonCheck {
  ok: boolean;
  issues: PolygonIssue[];
  area: number;
}

const samePt = (a: Pt, b: Pt) => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;

/** Drop a trailing copy of the first point (an explicitly closed ring). */
export function normalisePolygon(points: Pt[]): Pt[] {
  if (points.length >= 2 && samePt(points[0], points[points.length - 1])) return points.slice(0, -1);
  return points.slice();
}

/** Shoelace area, always ≥ 0. */
export function polygonArea(points: Pt[]): number {
  const p = normalisePolygon(points);
  if (p.length < 3) return 0;
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, y1] = p[i];
    const [x2, y2] = p[(i + 1) % p.length];
    s += x1 * y2 - x2 * y1;
  }
  return Math.abs(s) / 2;
}

function orient(a: Pt, b: Pt, c: Pt): number {
  const v = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  return Math.abs(v) < EPS ? 0 : v > 0 ? 1 : -1;
}

function onSegment(a: Pt, b: Pt, p: Pt): boolean {
  return (
    Math.min(a[0], b[0]) - EPS <= p[0] &&
    p[0] <= Math.max(a[0], b[0]) + EPS &&
    Math.min(a[1], b[1]) - EPS <= p[1] &&
    p[1] <= Math.max(a[1], b[1]) + EPS
  );
}

/** True when segments ab and cd share any point (proper crossing, touching or collinear overlap). */
export function segmentsIntersect(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSegment(a, b, c)) return true;
  if (o2 === 0 && onSegment(a, b, d)) return true;
  if (o3 === 0 && onSegment(c, d, a)) return true;
  if (o4 === 0 && onSegment(c, d, b)) return true;
  return false;
}

/**
 * True when any two edges of the ring meet anywhere other than the shared
 * vertex of adjacent edges. Adjacent edges that fold back over each other
 * (collinear overlap) also count as self-intersecting.
 */
export function isSelfIntersecting(points: Pt[]): boolean {
  const p = normalisePolygon(points);
  const n = p.length;
  if (n < 4) {
    // A triangle cannot cross itself; it can only be degenerate (area check).
    return false;
  }
  for (let i = 0; i < n; i++) {
    const a = p[i];
    const b = p[(i + 1) % n];
    for (let j = i + 1; j < n; j++) {
      const c = p[j];
      const d = p[(j + 1) % n];
      const adjacent = j === i + 1 || (i === 0 && j === n - 1);
      if (adjacent) {
        // Shared endpoint is fine; folding back along the same line is not.
        const shared = j === i + 1 ? b : a;
        const otherA = j === i + 1 ? a : b;
        const otherB = j === i + 1 ? d : c;
        if (orient(otherA, shared, otherB) === 0) {
          const dot = (otherA[0] - shared[0]) * (otherB[0] - shared[0]) + (otherA[1] - shared[1]) * (otherB[1] - shared[1]);
          if (dot > 0) return true;
        }
        continue;
      }
      if (segmentsIntersect(a, b, c, d)) return true;
    }
  }
  return false;
}

export function validatePolygon(points: Pt[]): PolygonCheck {
  const p = normalisePolygon(points);
  const issues: PolygonIssue[] = [];
  if (p.length < MIN_POINTS) {
    issues.push({ code: "too_few_points", message: `A zone needs at least ${MIN_POINTS} points (it has ${p.length}).` });
  }
  if (p.some(([x, y]) => !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1)) {
    issues.push({ code: "out_of_bounds", message: "Every point must lie inside the camera image." });
  }
  for (let i = 0; i < p.length; i++) {
    if (p.length > 1 && samePt(p[i], p[(i + 1) % p.length])) {
      issues.push({ code: "duplicate_points", message: "Two consecutive points are on top of each other. Delete one." });
      break;
    }
  }
  if (p.length >= MIN_POINTS && isSelfIntersecting(p)) {
    issues.push({ code: "self_intersecting", message: "The outline crosses itself. Move a point so the edges don't cross." });
  }
  const area = polygonArea(p);
  if (p.length >= MIN_POINTS && area <= MIN_POLYGON_AREA) {
    issues.push({
      code: "too_small",
      message: `The zone is too small to detect in (${(area * 100).toFixed(3)}% of the image; minimum ${(MIN_POLYGON_AREA * 100).toFixed(2)}%).`,
    });
  }
  return { ok: issues.length === 0, issues, area };
}

export interface ZoneDraftCheck {
  ok: boolean;
  issues: string[];
}

/** The whole zone form: polygon + name + type + the MACHINE_GUARD equipment rule. */
export function validateZoneDraft(d: { name: string; zoneType: ZoneType | "" | null; polygon: Pt[]; equipmentId?: string | null; closed?: boolean }): ZoneDraftCheck {
  const issues: string[] = [];
  if (!d.name || !d.name.trim()) issues.push("Give the zone a name.");
  if (!d.zoneType) issues.push("Choose a zone type.");
  if (d.closed === false) issues.push("Close the outline: click the first point again.");
  const poly = validatePolygon(d.polygon);
  issues.push(...poly.issues.map((i) => i.message));
  if (d.zoneType === "MACHINE_GUARD" && !d.equipmentId) {
    issues.push("A machine-guard zone must be linked to the guarded equipment.");
  }
  return { ok: issues.length === 0, issues };
}

/** Ray-casting point-in-polygon. Points exactly on an edge count as inside. */
export function pointInPolygon(pt: Pt, points: Pt[]): boolean {
  const p = normalisePolygon(points);
  if (p.length < 3) return false;
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    if (orient(a, b, pt) === 0 && onSegment(a, b, pt)) return true;
  }
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i];
    const [xj, yj] = p[j];
    const crosses = yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi;
    if (crosses) inside = !inside;
  }
  return inside;
}

/**
 * The foot point the edge agent tests against zones: the bottom-centre of a
 * person's bounding box. bbox = [x1, y1, x2, y2] normalised.
 */
export function footPoint(bbox: [number, number, number, number]): Pt {
  const [x1, , x2, y2] = bbox;
  return [(x1 + x2) / 2, Math.max(bbox[1], y2)];
}

/** A preview person box whose foot point sits at `foot`, clamped to the image. */
export function previewBox(foot: Pt, w = 0.06, h = 0.22): [number, number, number, number] {
  const x = clamp01(foot[0]);
  const y = clamp01(foot[1]);
  return [clamp01(x - w / 2), clamp01(y - h), clamp01(x + w / 2), y];
}

export function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

/** Distance between two normalised points, measured in pixels of a w×h image. */
export function pixelDistance(a: XY, b: XY, width: number, height: number): number {
  return Math.hypot((a.x - b.x) * width, (a.y - b.y) * height);
}

/** True when a click (in px) lands within `radiusPx` of the first vertex — snap-close. */
export function shouldSnapClose(points: Pt[], click: Pt, width: number, height: number, radiusPx = 12): boolean {
  if (points.length < MIN_POINTS) return false;
  const [x0, y0] = points[0];
  return pixelDistance({ x: x0, y: y0 }, { x: click[0], y: click[1] }, width, height) <= radiusPx;
}

export interface CalibrationCheck {
  ok: boolean;
  issues: string[];
  /** Metres per pixel on the reference line, when computable. */
  metresPerPixel: number | null;
}

/** Two-point distance calibration for proximity rules. */
export function validateCalibration(
  c: { p1: XY | null; p2: XY | null; distanceM: number | null },
  width: number,
  height: number
): CalibrationCheck {
  const issues: string[] = [];
  if (!c.p1 || !c.p2) issues.push("Click two points on the image that are a known distance apart.");
  const d = c.distanceM;
  if (d === null || !Number.isFinite(d) || d <= 0) issues.push("Enter the real distance between the two points, in metres.");
  else if (d > 500) issues.push("The distance looks too large for one camera view (over 500 m).");
  let mpp: number | null = null;
  if (c.p1 && c.p2) {
    const px = pixelDistance(c.p1, c.p2, width, height);
    if (px < 10) issues.push("The two points are too close together to calibrate from.");
    else if (d && d > 0) mpp = d / px;
  }
  return { ok: issues.length === 0, issues, metresPerPixel: mpp };
}

/** Round to 4 dp (≈0.1 px on a 1280-wide frame) so the saved JSON stays small. */
export function roundPt(p: Pt): Pt {
  return [Math.round(clamp01(p[0]) * 10000) / 10000, Math.round(clamp01(p[1]) * 10000) / 10000];
}

/** Polygon → SVG `points` attribute in a 0..1000 viewBox. */
export function svgPoints(points: Pt[], scale = 1000): string {
  return points.map(([x, y]) => `${(x * scale).toFixed(1)},${(y * scale).toFixed(1)}`).join(" ");
}

/** Remove the vertex at `index`. */
export function removeVertex(points: Pt[], index: number): Pt[] {
  return points.filter((_, i) => i !== index);
}

/** Move the vertex at `index` to `to` (clamped into the image). */
export function moveVertex(points: Pt[], index: number, to: Pt): Pt[] {
  return points.map((p, i) => (i === index ? roundPt(to) : p));
}
