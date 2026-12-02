import { test } from "node:test";
import assert from "node:assert/strict";
import {
  blurRect,
  candidateMoments,
  clipTime,
  decodeYunet,
  fitWithin,
  nms,
  pixelGrid,
  sharpness,
  tileOrigins,
  tileStarts,
  type Box,
} from "./video-blur";

test("tiles cover the frame with overlap and end flush with the edge", () => {
  assert.deepEqual(tileStarts(640), [0]);
  assert.deepEqual(tileStarts(1280), [0, 512, 640]);
  assert.deepEqual(tileStarts(1920), [0, 512, 1024, 1280]);
  assert.deepEqual(tileStarts(720), [0, 80]);
  assert.equal(tileOrigins(1280, 720).length, 6);
  assert.deepEqual(tileOrigins(640, 360), []);
  for (const n of [700, 1000, 1500, 1919]) {
    const s = tileStarts(n);
    assert.equal(s[s.length - 1] + 640, n);
    for (let i = 1; i < s.length; i++) assert.ok(s[i - 1] + 640 - s[i] >= 128, `overlap at ${n}`);
  }
});

test("frames are worked on at most 1920 px on the long edge", () => {
  assert.deepEqual(fitWithin(3840, 2160), { w: 1920, h: 1080, scale: 0.5 });
  assert.deepEqual(fitWithin(1280, 720), { w: 1280, h: 720, scale: 1 });
  assert.equal(fitWithin(1080, 1920).h, 1920);
});

function outputs(hits: { stride: number; idx: number; cls: number; obj: number; bbox: number[] }[]) {
  const out: Record<string, Float32Array> = {};
  for (const s of [8, 16, 32]) {
    const n = (640 / s) ** 2;
    out[`cls_${s}`] = new Float32Array(n);
    out[`obj_${s}`] = new Float32Array(n);
    out[`bbox_${s}`] = new Float32Array(n * 4);
  }
  for (const h of hits) {
    out[`cls_${h.stride}`][h.idx] = h.cls;
    out[`obj_${h.stride}`][h.idx] = h.obj;
    out[`bbox_${h.stride}`].set(h.bbox, h.idx * 4);
  }
  return out;
}

test("YuNet decode follows OpenCV: score = sqrt(cls*obj), centre offsets and log sizes per stride", () => {
  // stride 16 has 40 columns: row 3, column 5 is index 3 * 40 + 5
  const out = outputs([
    { stride: 16, idx: 3 * 40 + 5, cls: 0.81, obj: 1, bbox: [0.5, 0.5, Math.log(2), Math.log(3)] },
    { stride: 8, idx: 10, cls: 0.2, obj: 0.2, bbox: [0, 0, 0, 0] }, // score 0.2: below threshold
  ]);
  const boxes = decodeYunet(out);
  assert.equal(boxes.length, 1);
  const b = boxes[0];
  assert.ok(Math.abs(b.score - 0.9) < 1e-6);
  // cx = (5 + .5) * 16 = 88, cy = (3 + .5) * 16 = 56, w = 32, h = 48
  assert.deepEqual([b.x1, b.y1, b.x2, b.y2].map((v) => Math.round(v * 1000) / 1000), [72, 32, 104, 80]);
  const moved = decodeYunet(out, { scale: 2, ox: 100, oy: 10 })[0];
  assert.deepEqual([moved.x1, moved.y1, moved.x2, moved.y2].map((v) => Math.round(v)), [244, 74, 308, 170]);
});

test("scores are clamped to 0..1 and a missing output fails closed", () => {
  const out = outputs([{ stride: 32, idx: 0, cls: 1.7, obj: -3, bbox: [0, 0, 0, 0] }]);
  assert.equal(decodeYunet(out).length, 0);
  const broken = outputs([]);
  delete (broken as any).obj_32;
  assert.throws(() => decodeYunet(broken), /obj\/bbox_32|missing/);
});

test("NMS keeps the best of overlapping boxes and every separate face", () => {
  const b = (x: number, s: number): Box => ({ x1: x, y1: 0, x2: x + 50, y2: 50, score: s });
  const kept = nms([b(0, 0.7), b(5, 0.9), b(200, 0.6)]);
  assert.deepEqual(kept.map((k) => k.score), [0.9, 0.6]);
});

test("the blurred area is the face plus 30 % each side, clipped to the frame", () => {
  assert.deepEqual(blurRect({ x1: 100, y1: 100, x2: 200, y2: 150, score: 1 }, 1280, 720), { x: 70, y: 85, w: 160, h: 80 });
  assert.deepEqual(blurRect({ x1: -20, y1: 700, x2: 30, y2: 760, score: 1 }, 1280, 720), { x: 0, y: 682, w: 45, h: 38 });
  assert.equal(blurRect({ x1: 1300, y1: 10, x2: 1310, y2: 20, score: 1 }, 1280, 720), null);
  assert.deepEqual(pixelGrid(160, 80), { bw: 8, bh: 8 });
  assert.deepEqual(pixelGrid(6, 3), { bw: 3, bh: 1 });
});

test("candidate moments stay in the middle half of each part of the clip", () => {
  const m = candidateMoments(15, 3, 3);
  assert.equal(m.length, 3);
  assert.deepEqual(m[0], [1.3, 2.5, 3.8]);
  assert.deepEqual(m[2], [11.3, 12.5, 13.8]);
  assert.deepEqual(candidateMoments(20, 4, 1).map((x) => x[0]), [2.5, 7.5, 12.5, 17.5]);
});

test("sharpness: an edge scores higher than a flat image", () => {
  const w = 20;
  const h = 20;
  const flat = new Array(w * h).fill(128);
  const edge = Array.from({ length: w * h }, (_, i) => (i % w < 10 ? 0 : 255));
  assert.equal(sharpness(flat, w, h), 0);
  assert.ok(sharpness(edge, w, h) > 1000);
});

test("clip times read like a player", () => {
  assert.equal(clipTime(4.25), "0:04.3");
  assert.equal(clipTime(75), "1:15.0");
});
