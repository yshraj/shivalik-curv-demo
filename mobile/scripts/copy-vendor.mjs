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
