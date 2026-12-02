// Copies the onnxruntime-web files the "Analyse a video" face blur needs into public/vendor/ort, where the
// browser loads them at run time (outside the Next bundle). Runs before `next dev` and `next build`.
const fs = require("fs");
const path = require("path");

const FILES = ["ort.wasm.min.mjs", "ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"];
const src = path.join(__dirname, "..", "node_modules", "onnxruntime-web", "dist");
const dst = path.join(__dirname, "..", "public", "vendor", "ort");
fs.mkdirSync(dst, { recursive: true });
for (const f of FILES) {
  const from = path.join(src, f);
  if (!fs.existsSync(from)) throw new Error(`onnxruntime-web is missing ${f}; run npm install`);
  fs.copyFileSync(from, path.join(dst, f));
}
console.log(`copy-ort: ${FILES.length} files → public/vendor/ort`);
