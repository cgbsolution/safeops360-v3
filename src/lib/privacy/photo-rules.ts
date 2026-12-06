// DPDP face blur: the pure rules (no DOM, unit-tested in photo-rules.test.ts).
//
// Which uploads count as photos, what a blurred photo is saved as, and the header that tells the backend the
// blur ran. The backend keeps the same list of image types (app/core/face_blur.py IMAGE_EXTENSIONS) and refuses
// to sign or store an image whose request does not carry FACE_BLUR_HEADER.

import { BLUR_MODEL_VERSION } from "@/lib/vision/video-blur";

export { BLUR_MODEL_VERSION };

/** Long edge of a stored photo. Enough for nameplates and gauges, small enough to upload from a site phone. */
export const PHOTO_MAX_EDGE = 2560;
export const JPEG_QUALITY = 0.9;

export const FACE_BLUR_HEADER = "x-face-blur";
/** Spread into the headers of every request that starts a photo upload or sends a photo to the AI. */
export const FACE_BLUR_HEADERS: Readonly<Record<string, string>> = Object.freeze({ [FACE_BLUR_HEADER]: BLUR_MODEL_VERSION });

const IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "jpe", "jfif", "png", "webp", "gif", "bmp", "heic", "heif", "avif", "tif", "tiff"]);
/** Kept lossless (screenshots, drawings); everything else is saved as JPEG. GIF keeps its first frame. */
const LOSSLESS = new Set(["image/png", "image/gif", "image/bmp", "image/x-ms-bmp"]);

function extension(name: string | undefined): string {
  const base = (name ?? "").split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
}

/** A raster picture that may show a face. SVG is a drawing, not a photo; video is handled elsewhere. */
export function isPhoto(file: { type?: string; name?: string }): boolean {
  const type = (file.type ?? "").toLowerCase().split(";")[0].trim();
  if (type === "image/svg+xml") return false;
  if (type.startsWith("image/")) return true;
  if (type && type !== "application/octet-stream") return false;
  return IMAGE_EXTENSIONS.has(extension(file.name));
}

/** What the blurred copy is saved as: PNG stays PNG, the rest becomes JPEG (which also drops EXIF/GPS). */
export function outputFor(file: { type?: string; name?: string }): { type: "image/png" | "image/jpeg"; name: string } {
  const type = (file.type ?? "").toLowerCase();
  const ext = extension(file.name);
  const png = LOSSLESS.has(type) || (!type && (ext === "png" || ext === "gif" || ext === "bmp"));
  const base = (file.name ?? "").replace(/\.[^./\\]*$/, "").trim() || "photo";
  return png ? { type: "image/png", name: `${base}.png` } : { type: "image/jpeg", name: `${base}.jpg` };
}

export const FACE_BLUR_MESSAGES = {
  cantOpen: (name: string) =>
    `${name || "This photo"} couldn't be opened to blur the faces in it, so it was not uploaded. Save it as a JPG or PNG and try again.`,
  modelFailed: (name: string) =>
    `Faces in ${name || "this photo"} couldn't be blurred (the face check didn't load), so it was not uploaded. Check the connection and try again.`,
  noCanvas: "This browser can't process photos, so nothing was uploaded. Use Chrome, Edge or Safari.",
} as const;
