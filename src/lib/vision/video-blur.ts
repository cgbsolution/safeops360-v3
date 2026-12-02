// "Analyse a video": the pure parts. Which moments of the clip to look at, and the face detector's maths.
//
// Faces are found with YuNet 2023mar, the same model and thresholds as the edge gateway
// (edge_agent/privacy.py: score 0.55, NMS 0.3, 30 % margin, pixelate to ~8 blocks). The ONNX file has a
// fixed 640×640 input, so the frame is read twice over: whole (letterboxed into 640) for large faces, and in
// overlapping 640×640 tiles at up to 1920 px for small, distant ones. On the test clips this finds every
// face the gateway's full-frame detector finds. No DOM here: unit-tested in video-blur.test.ts.

export const YUNET_INPUT = 640;
export const FACE_SCORE = 0.55;
export const FACE_NMS = 0.3;
export const FACE_MARGIN = 0.3;
export const MAX_EDGE = 1920;
export const TILE_OVERLAP = 128;
export const BLUR_MODEL_VERSION = "yunet-2023mar";
export const MAX_FRAMES = 5;
export const DEFAULT_FRAMES = 3;
export const MIN_SECONDS = 2;

export type Box = { x1: number; y1: number; x2: number; y2: number; score: number };
export type Rect = { x: number; y: number; w: number; h: number };

/** Start offsets of `size`-long windows covering 0..n with at least `overlap` shared between neighbours. */
export function tileStarts(n: number, size = YUNET_INPUT, overlap = TILE_OVERLAP): number[] {
  if (n <= size) return [0];
  const out: number[] = [];
  for (let s = 0; s + size < n; s += size - overlap) out.push(s);
  out.push(n - size);
  return out;
}

/** Top-left corners of the 640×640 tiles for a w×h frame (none when the frame fits in one tile). */
export function tileOrigins(w: number, h: number): [number, number][] {
  if (Math.max(w, h) <= YUNET_INPUT) return [];
  const out: [number, number][] = [];
  for (const y of tileStarts(h)) for (const x of tileStarts(w)) out.push([x, y]);
  return out;
}

/** Size to work at: the frame scaled so its long edge is at most `maxEdge`. */
export function fitWithin(w: number, h: number, maxEdge = MAX_EDGE): { w: number; h: number; scale: number } {
  const scale = Math.min(1, maxEdge / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)), scale };
}

/** YuNet 2023mar outputs (cls_/obj_/bbox_ at strides 8, 16, 32) → face boxes, mapped back by
 *  `x = ox + x640 * scale` (same for y). Mirrors OpenCV's FaceDetectorYN post-processing. */
export function decodeYunet(
  out: Record<string, ArrayLike<number>>,
  { threshold = FACE_SCORE, scale = 1, ox = 0, oy = 0 }: { threshold?: number; scale?: number; ox?: number; oy?: number } = {}
): Box[] {
  const boxes: Box[] = [];
  for (const stride of [8, 16, 32]) {
    const cls = out[`cls_${stride}`];
    const obj = out[`obj_${stride}`];
    const bb = out[`bbox_${stride}`];
    if (!cls || !obj || !bb) throw new Error(`face model output cls/obj/bbox_${stride} missing`);
    const cols = YUNET_INPUT / stride;
    for (let i = 0; i < cls.length; i++) {
      const c = Math.min(1, Math.max(0, cls[i]));
      const o = Math.min(1, Math.max(0, obj[i]));
      const score = Math.sqrt(c * o);
      if (score < threshold) continue;
      const r = Math.floor(i / cols);
      const col = i % cols;
      const cx = (col + bb[i * 4]) * stride;
      const cy = (r + bb[i * 4 + 1]) * stride;
      const w = Math.exp(bb[i * 4 + 2]) * stride;
      const h = Math.exp(bb[i * 4 + 3]) * stride;
      const x1 = cx - w / 2;
      const y1 = cy - h / 2;
      boxes.push({ x1: ox + x1 * scale, y1: oy + y1 * scale, x2: ox + (x1 + w) * scale, y2: oy + (y1 + h) * scale, score });
    }
  }
  return boxes;
}

export function iou(a: Box, b: Box): number {
  const ix = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1));
  const iy = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
  const inter = ix * iy;
  const union = (a.x2 - a.x1) * (a.y2 - a.y1) + (b.x2 - b.x1) * (b.y2 - b.y1) - inter;
  return union > 0 ? inter / union : 0;
}

/** Greedy non-maximum suppression, highest score first. */
export function nms(boxes: Box[], threshold = FACE_NMS): Box[] {
  const keep: Box[] = [];
  for (const b of [...boxes].sort((p, q) => q.score - p.score)) if (keep.every((k) => iou(b, k) < threshold)) keep.push(b);
  return keep;
}

/** The area to anonymise: the face box grown by `margin` on every side, clipped to the frame. Null when < 2 px. */
export function blurRect(b: Box, w: number, h: number, margin = FACE_MARGIN): Rect | null {
  const dw = (b.x2 - b.x1) * margin;
  const dh = (b.y2 - b.y1) * margin;
  const x1 = Math.max(0, Math.floor(b.x1 - dw));
  const y1 = Math.max(0, Math.floor(b.y1 - dh));
  const x2 = Math.min(w, Math.ceil(b.x2 + dw));
  const y2 = Math.min(h, Math.ceil(b.y2 + dh));
  return x2 - x1 < 2 || y2 - y1 < 2 ? null : { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/** Pixelation grid for a w×h region: at most 8 blocks a side (edge_agent/privacy.py `anonymise`). */
export function pixelGrid(w: number, h: number): { bw: number; bh: number } {
  return { bw: Math.max(1, Math.min(8, Math.floor(w / 2))), bh: Math.max(1, Math.min(8, Math.floor(h / 2))) };
}

/** Where to look for `count` snapshots: the clip is cut into `count` equal parts and only the middle half of
 *  each part is used, so the snapshots are always well apart. Returns `perPart` candidate times per part. */
export function candidateMoments(duration: number, count = DEFAULT_FRAMES, perPart = 3): number[][] {
  const part = duration / count;
  return Array.from({ length: count }, (_, i) => {
    const a = i * part + part / 4;
    const b = (i + 1) * part - part / 4;
    if (perPart <= 1) return [round1((a + b) / 2)];
    return Array.from({ length: perPart }, (_, k) => round1(a + ((b - a) * k) / (perPart - 1)));
  });
}

/** Sharpness of a grey image: variance of the 4-neighbour Laplacian (higher = sharper). */
export function sharpness(gray: ArrayLike<number>, w: number, h: number): number {
  let sum = 0;
  let sq = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v = gray[i - w] + gray[i + w] + gray[i - 1] + gray[i + 1] - 4 * gray[i];
      sum += v;
      sq += v * v;
      n++;
    }
  }
  if (!n) return 0;
  const mean = sum / n;
  return sq / n - mean * mean;
}

/** "0:04.2" style time for the labels. */
export function clipTime(sec: number): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, "0")}`;
}

/** `datetime-local` value (local time, minutes) ↔ ISO. */
export function toLocalInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function round1(x: number): number {
  return Math.round(x * 10) / 10;
}
