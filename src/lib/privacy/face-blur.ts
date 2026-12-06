// DPDP: no photo leaves this device until every face in it is blurred.
//
// Every photo the portal stores or shows to the AI — a form attachment, a camera capture, an audit or permit
// photo, a picture given to the Copilot, a scanned permit — goes through protectPhoto first. It finds faces with
// YuNet 2023mar, the same detector and settings as SafeOps Vision's edge gateways and "Analyse a video"
// (lib/vision/video-browser.ts), pixelates and blurs each one, and re-encodes the picture, which also drops the
// camera's EXIF block (GPS, device, owner). Read EXIF from the original first if the form needs it.
//
// Fail closed: if a photo can't be opened or the face model can't run, protectPhoto throws a FaceBlurError and
// the caller must upload nothing. Non-photos (PDF, video, documents) pass through unchanged.
//
// The backend refuses to sign or store an image unless the request carries FACE_BLUR_HEADERS, so a tab still
// running an older build is told to refresh instead of storing an unblurred face.

import { fitWithin } from "@/lib/vision/video-blur";
import { blurFaces } from "@/lib/vision/video-browser";
import { FACE_BLUR_MESSAGES as MSG, JPEG_QUALITY, PHOTO_MAX_EDGE, isPhoto, outputFor } from "./photo-rules";

export { FACE_BLUR_HEADER, FACE_BLUR_HEADERS, isPhoto } from "./photo-rules";

export class FaceBlurError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FaceBlurError";
  }
}

/** Files this module produced: already blurred, passed through untouched. */
const blurred = new WeakSet<Blob>();
/** One blur per picked file, however many places upload it. */
const pending = new WeakMap<Blob, Promise<File>>();
/** The face model runs one photo at a time. */
let queue: Promise<unknown> = Promise.resolve();

function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}

/** The photo with every face blurred, ready to upload (or the file itself if it isn't a photo). Throws FaceBlurError. */
export function protectPhoto(file: File): Promise<File> {
  if (!isPhoto(file) || blurred.has(file)) return Promise.resolve(file);
  let job = pending.get(file);
  if (!job) {
    job = serial(() => blurPhoto(file));
    pending.set(file, job);
    job.catch(() => pending.delete(file)); // a later attempt may retry
  }
  return job;
}

export function protectPhotos(files: File[]): Promise<File[]> {
  return Promise.all(files.map(protectPhoto));
}

type Decoded = { src: CanvasImageSource; w: number; h: number; close: () => void };

async function decode(file: File): Promise<Decoded> {
  if (typeof createImageBitmap === "function") {
    try {
      // Respect EXIF orientation so phone photos aren't sideways.
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
      return { src: bmp, w: bmp.width, h: bmp.height, close: () => bmp.close() };
    } catch {
      /* fall back to <img> (e.g. HEIC in Safari) */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight) throw new Error("empty image");
    return { src: img, w: img.naturalWidth, h: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    throw new FaceBlurError(MSG.cantOpen(file.name));
  }
}

function encode(c: HTMLCanvasElement, type: string): Promise<Blob> {
  return new Promise((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new FaceBlurError(MSG.noCanvas))), type, type === "image/jpeg" ? JPEG_QUALITY : undefined)
  );
}

async function blurPhoto(file: File): Promise<File> {
  const img = await decode(file);
  try {
    const { w, h } = fitWithin(img.w, img.h, PHOTO_MAX_EDGE);
    const out = outputFor(file);
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const x = c.getContext("2d", { willReadFrequently: true });
    if (!x) throw new FaceBlurError(MSG.noCanvas);
    if (out.type === "image/jpeg") {
      x.fillStyle = "#fff"; // transparent areas become white, not black
      x.fillRect(0, 0, w, h);
    }
    x.drawImage(img.src, 0, 0, w, h);
    try {
      await blurFaces(c);
    } catch (e) {
      console.warn("[face-blur] face model failed", e);
      throw new FaceBlurError(MSG.modelFailed(file.name));
    }
    const safe = new File([await encode(c, out.type)], out.name, { type: out.type, lastModified: file.lastModified });
    blurred.add(safe);
    return safe;
  } finally {
    img.close();
  }
}
