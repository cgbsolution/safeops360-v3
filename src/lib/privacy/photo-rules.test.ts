import { test } from "node:test";
import assert from "node:assert/strict";
import { BLUR_MODEL_VERSION, FACE_BLUR_HEADER, FACE_BLUR_HEADERS, isPhoto, outputFor } from "./photo-rules";

test("photos are recognised by type, or by extension when the browser gives no type", () => {
  for (const f of [
    { type: "image/jpeg", name: "a.jpg" },
    { type: "image/png", name: "screenshot" },
    { type: "image/heic", name: "IMG_0001.HEIC" },
    { type: "image/webp" },
    { type: "", name: "photo.JPG" },
    { type: "application/octet-stream", name: "scan.tiff" },
    { name: "camera.jfif" },
  ]) assert.equal(isPhoto(f), true, JSON.stringify(f));
});

test("documents, videos and drawings are not photos", () => {
  for (const f of [
    { type: "application/pdf", name: "permit.pdf" },
    { type: "video/mp4", name: "clip.mp4" },
    { type: "image/svg+xml", name: "layout.svg" },
    { type: "text/csv", name: "workers.csv" },
    { type: "application/pdf", name: "renamed.jpg" }, // a declared type wins over the name
    { type: "", name: "notes" },
    { type: "", name: ".jpg" },
  ]) assert.equal(isPhoto(f), false, JSON.stringify(f));
});

test("a blurred photo is saved as JPEG, except lossless pictures which stay PNG", () => {
  assert.deepEqual(outputFor({ type: "image/jpeg", name: "site.jpeg" }), { type: "image/jpeg", name: "site.jpg" });
  assert.deepEqual(outputFor({ type: "image/heic", name: "IMG_0001.HEIC" }), { type: "image/jpeg", name: "IMG_0001.jpg" });
  assert.deepEqual(outputFor({ type: "image/webp", name: "x.webp" }), { type: "image/jpeg", name: "x.jpg" });
  assert.deepEqual(outputFor({ type: "image/png", name: "screen.png" }), { type: "image/png", name: "screen.png" });
  assert.deepEqual(outputFor({ type: "image/gif", name: "anim.gif" }), { type: "image/png", name: "anim.png" });
  assert.deepEqual(outputFor({ type: "", name: "drawing.png" }), { type: "image/png", name: "drawing.png" });
  assert.deepEqual(outputFor({ type: "image/jpeg", name: "" }), { type: "image/jpeg", name: "photo.jpg" });
  assert.deepEqual(outputFor({ type: "image/jpeg", name: "my.site.photo.jpg" }), { type: "image/jpeg", name: "my.site.photo.jpg" });
});

test("the header names the same blur model as the edge gateways", () => {
  assert.equal(FACE_BLUR_HEADER, "x-face-blur");
  assert.equal(FACE_BLUR_HEADERS[FACE_BLUR_HEADER], BLUR_MODEL_VERSION);
  assert.equal(BLUR_MODEL_VERSION, "yunet-2023mar");
  assert.throws(() => { (FACE_BLUR_HEADERS as Record<string, string>)[FACE_BLUR_HEADER] = "none"; });
});
