// Copies the Basis/KTX2 transcoder from the three package into public/vendor/basis.
// Vite then ships it in dist/ and the walkthrough fetches it only when a stop uses KTX2.
import { copyFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "node_modules/three/examples/jsm/libs/basis");
const dst = join(root, "public/vendor/basis");
mkdirSync(dst, { recursive: true });
for (const f of ["basis_transcoder.js", "basis_transcoder.wasm"]) {
  if (!existsSync(join(src, f))) throw new Error(`missing ${f} in ${src}`);
  copyFileSync(join(src, f), join(dst, f));
}
console.log("transcoder copied to public/vendor/basis");

// The 3D view uses the web app's tower model, its light bake and the Draco decoder.
for (const [from, to] of [["models", ["curv_lm.glb", "curv_lm_b.webp"]], ["draco", ["draco_decoder.js", "draco_decoder.wasm", "draco_wasm_wrapper.js"]]]) {
  mkdirSync(join(root, "public", from), { recursive: true });
  for (const f of to) copyFileSync(join(root, "../web/public", from, f), join(root, "public", from, f));
}
console.log("tower model and Draco decoder copied");
