// "Analyse a video": the browser parts. Open a local video file, take clear snapshots from it, and blur
// every face in them ON THIS COMPUTER before anything is uploaded (the same promise as an edge gateway).
//
// The face model (YuNet 2023mar, /vendor/yunet) runs in onnxruntime-web, served from /vendor/ort (copied
// from node_modules by scripts/copy-ort.cjs) and loaded outside the bundle. Fail closed: if the model
// cannot load or run, blurFaces throws and the caller sends nothing.

import {
  BLUR_MODEL_VERSION,
  YUNET_INPUT,
  blurRect,
  candidateMoments,
  decodeYunet,
  fitWithin,
  nms,
  pixelGrid,
  sharpness,
  tileOrigins,
  type Box,
} from "./video-blur";

export { BLUR_MODEL_VERSION };

const ORT_URL = "/vendor/ort/ort.wasm.min.mjs";
const MODEL_URL = "/vendor/yunet/face_detection_yunet_2023mar.onnx";

type Ort = any;
let ortSession: Promise<{ ort: Ort; session: any }> | null = null;

function faceModel(): Promise<{ ort: Ort; session: any }> {
  if (!ortSession) {
    ortSession = (async () => {
      const url = ORT_URL;
      const ort: Ort = await import(/* webpackIgnore: true */ url);
      ort.env.wasm.wasmPaths = "/vendor/ort/";
      ort.env.wasm.numThreads = 1; // no cross-origin isolation on this site: single-threaded wasm
      const session = await ort.InferenceSession.create(MODEL_URL, { executionProviders: ["wasm"] });
      return { ort, session };
    })().catch((e) => {
      ortSession = null; // let a later attempt retry
      throw e;
    });
  }
  return ortSession;
}

/** Load the face model ahead of time (and surface a failure before the user picks frames). */
export async function prepareFaceBlur(): Promise<void> {
  await faceModel();
}

function canvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

function ctx2d(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const x = c.getContext("2d", { willReadFrequently: true });
  if (!x) throw new Error("This browser cannot draw images (no 2D canvas).");
  return x;
}

/** One 640×640 YuNet pass over `src` drawn at (dx, dy) with size (dw, dh); black padding elsewhere. */
async function runOnce(src: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, dw: number, dh: number) {
  const { ort, session } = await faceModel();
  const c = canvas(YUNET_INPUT, YUNET_INPUT);
  const x = ctx2d(c);
  x.fillStyle = "#000";
  x.fillRect(0, 0, YUNET_INPUT, YUNET_INPUT);
  x.drawImage(src, sx, sy, sw, sh, 0, 0, dw, dh);
  const rgba = x.getImageData(0, 0, YUNET_INPUT, YUNET_INPUT).data;
  const n = YUNET_INPUT * YUNET_INPUT;
  const input = new Float32Array(3 * n); // NCHW, BGR, 0..255 (cv2.dnn.blobFromImage defaults)
  for (let i = 0; i < n; i++) {
    input[i] = rgba[i * 4 + 2];
    input[n + i] = rgba[i * 4 + 1];
    input[2 * n + i] = rgba[i * 4];
  }
  const res = await session.run({ [session.inputNames[0]]: new ort.Tensor("float32", input, [1, 3, YUNET_INPUT, YUNET_INPUT]) });
  const out: Record<string, ArrayLike<number>> = {};
  for (const k of Object.keys(res)) out[k] = res[k].data as Float32Array;
  return out;
}

/** Faces in a frame (frame pixel coordinates): the whole frame letterboxed, plus overlapping tiles. */
export async function detectFaces(frame: HTMLCanvasElement): Promise<Box[]> {
  const W = frame.width;
  const H = frame.height;
  const k = YUNET_INPUT / Math.max(W, H);
  const found: Box[] = decodeYunet(await runOnce(frame, 0, 0, W, H, Math.round(W * k), Math.round(H * k)), { scale: 1 / k });
  for (const [ox, oy] of tileOrigins(W, H)) {
    const tw = Math.min(YUNET_INPUT, W - ox);
    const th = Math.min(YUNET_INPUT, H - oy);
    found.push(...decodeYunet(await runOnce(frame, ox, oy, tw, th, tw, th), { ox, oy }));
  }
  return nms(found);
}

/** Irreversible: pixelate to at most 8×8 blocks, then soften (edge_agent/privacy.py `anonymise`). */
function anonymise(x: CanvasRenderingContext2D, r: { x: number; y: number; w: number; h: number }) {
  const { bw, bh } = pixelGrid(r.w, r.h);
  const small = canvas(bw, bh);
  const sx = ctx2d(small);
  sx.imageSmoothingEnabled = true;
  sx.imageSmoothingQuality = "high";
  sx.drawImage(x.canvas, r.x, r.y, r.w, r.h, 0, 0, bw, bh);
  x.save();
  x.imageSmoothingEnabled = true;
  x.drawImage(small, 0, 0, bw, bh, r.x, r.y, r.w, r.h);
  x.restore();
  if ("filter" in x) {
    const tmp = canvas(r.w, r.h);
    const tx = ctx2d(tmp);
    tx.filter = `blur(${Math.max(2, Math.round(Math.min(r.w, r.h) / 6))}px)`;
    tx.drawImage(x.canvas, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
    x.drawImage(tmp, r.x, r.y);
  }
}

/** Blur every face in `frame` in place. Throws if the face model cannot run: then nothing may be sent. */
export async function blurFaces(frame: HTMLCanvasElement): Promise<number> {
  const faces = await detectFaces(frame);
  const x = ctx2d(frame);
  let n = 0;
  for (const f of faces) {
    const r = blurRect(f, frame.width, frame.height);
    if (r) {
      anonymise(x, r);
      n++;
    }
  }
  return n;
}

// ── video ────────────────────────────────────────────────────────────────────

export interface OpenVideo {
  video: HTMLVideoElement;
  url: string;
  duration: number;
  width: number;
  height: number;
}

const CANT_PLAY =
  "This browser can't play this video. Use an MP4 file (most phones can share or export a video as MP4), or try Chrome or Edge.";

export async function openVideo(file: File): Promise<OpenVideo> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;
  try {
    await new Promise<void>((resolve, reject) => {
      const t = window.setTimeout(() => reject(new Error(CANT_PLAY)), 20_000);
      video.onloadeddata = () => {
        window.clearTimeout(t);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(t);
        reject(new Error(CANT_PLAY));
      };
    });
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
  if (!video.videoWidth || !video.videoHeight || !Number.isFinite(video.duration)) {
    URL.revokeObjectURL(url);
    throw new Error(CANT_PLAY);
  }
  return { video, url, duration: video.duration, width: video.videoWidth, height: video.videoHeight };
}

export function closeVideo(v: OpenVideo | null) {
  if (!v) return;
  v.video.removeAttribute("src");
  v.video.load();
  URL.revokeObjectURL(v.url);
}

function seek(video: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const to = window.setTimeout(() => reject(new Error("The video could not be read at " + t.toFixed(1) + " s.")), 15_000);
    video.onseeked = () => {
      window.clearTimeout(to);
      resolve();
    };
    video.currentTime = Math.min(Math.max(0, t), Math.max(0, video.duration - 0.05));
  });
}

/** The frame at `t` seconds, at most 1920 px on the long edge. */
export async function frameAt(v: OpenVideo, t: number): Promise<HTMLCanvasElement> {
  await seek(v.video, t);
  const { w, h } = fitWithin(v.width, v.height);
  const c = canvas(w, h);
  ctx2d(c).drawImage(v.video, 0, 0, w, h);
  return c;
}

function score(c: HTMLCanvasElement): number {
  const { w, h } = fitWithin(c.width, c.height, 320);
  const s = canvas(w, h);
  const x = ctx2d(s);
  x.drawImage(c, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data;
  const g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  return sharpness(g, w, h);
}

/** The sharpest frame from the middle of each of `count` equal parts of the clip. */
export async function pickMoments(v: OpenVideo, count: number, onProgress?: (done: number, total: number) => void) {
  const parts = candidateMoments(v.duration, count, 3);
  const total = parts.flat().length;
  let done = 0;
  const picked: { at: number; frame: HTMLCanvasElement }[] = [];
  for (const times of parts) {
    let best: { at: number; frame: HTMLCanvasElement; s: number } | null = null;
    for (const t of times) {
      const frame = await frameAt(v, t);
      const s = score(frame);
      if (!best || s > best.s) best = { at: t, frame, s };
      onProgress?.(++done, total);
    }
    if (best) picked.push({ at: best.at, frame: best.frame });
  }
  return picked;
}

export function toJpeg(c: HTMLCanvasElement, quality = 0.85): Promise<Blob> {
  return new Promise((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error("The snapshot could not be encoded."))), "image/jpeg", quality)
  );
}
