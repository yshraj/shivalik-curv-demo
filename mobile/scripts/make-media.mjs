// Creates placeholder media for anything missing under public/media.
// Every write uses the "wx" flag, so an existing file (for example a real render
// the render lane has already written) is never overwritten.
// Usage: node scripts/make-media.mjs
import { mkdirSync, existsSync, writeFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import sharp from "sharp";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const media = join(root, "public/media");
const calibDir = join(root, "../modeling/renders/mobile/calib/1024");
const FACES = ["front", "right", "back", "left", "up", "down"];
let written = 0;
let skipped = 0;

function ensureDir(p) { mkdirSync(dirname(p), { recursive: true }); }

async function writeNew(path, buildBuffer) {
  ensureDir(path);
  if (existsSync(path)) { skipped++; return false; }
  const buf = await buildBuffer();
  try {
    writeFileSync(path, buf, { flag: "wx" });
    written++;
    console.log("placeholder:", path.replace(root + "/", ""));
    return true;
  } catch (e) {
    if (e.code === "EEXIST") { skipped++; return false; }
    throw e;
  }
}

function esc(s) { return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }

// Neutral placeholder: gradient plus a label. Hue marks each stop.
function placeholderSvg(w, h, label, sub, hue) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="hsl(${hue},18%,78%)"/><stop offset="1" stop-color="hsl(${hue},22%,46%)"/>
  </linearGradient></defs>
  <rect width="${w}" height="${h}" fill="url(#g)"/>
  <rect x="${w * 0.04}" y="${h * 0.04}" width="${w * 0.92}" height="${h * 0.92}" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="${Math.max(2, w / 300)}"/>
  <text x="50%" y="48%" text-anchor="middle" font-family="sans-serif" font-size="${Math.round(Math.min(w, h) / 9)}" font-weight="600" fill="#0a0a0a">${esc(label)}</text>
  <text x="50%" y="${Math.round(h * 0.48 + Math.min(w, h) / 9 * 1.2)}" text-anchor="middle" font-family="sans-serif" font-size="${Math.round(Math.min(w, h) / 22)}" fill="#1d1d1d">${esc(sub)}</text>
  <text x="50%" y="94%" text-anchor="middle" font-family="sans-serif" font-size="${Math.round(Math.min(w, h) / 30)}" fill="#1d1d1d">PLACEHOLDER: replaced by the render</text>
</svg>`;
}

// Hero layers: transparent where they must be.
function towerSvg(w, h) {
  // Simple stepped silhouette with a slight lean, used only as a stand-in.
  const cx = w / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
  <defs><linearGradient id="t" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4f4f1"/><stop offset="1" stop-color="#b9bcb8"/></linearGradient></defs>
  <polygon points="${cx - w * 0.16},${h} ${cx - w * 0.2},${h * 0.1} ${cx + w * 0.02},${h * 0.02} ${cx + w * 0.2},${h * 0.12} ${cx + w * 0.16},${h}" fill="url(#t)" opacity="0.92"/>
  <text x="${cx}" y="${h * 0.6}" text-anchor="middle" font-family="sans-serif" font-size="${Math.round(w / 14)}" fill="#0a0a0a">PLACEHOLDER</text>
  <text x="${cx}" y="${h * 0.6 + w / 12}" text-anchor="middle" font-family="sans-serif" font-size="${Math.round(w / 26)}" fill="#0a0a0a">tower layer</text>
</svg>`;
}

function cloudSvg(w, h, seed) {
  const blobs = [0.2, 0.45, 0.7, 0.35, 0.6].map((x, i) =>
    `<ellipse cx="${w * x}" cy="${h * (0.5 + ((i * seed) % 3) * 0.08)}" rx="${w * (0.16 + (i % 2) * 0.05)}" ry="${h * 0.28}" fill="rgba(255,255,255,${0.55 + (i % 3) * 0.12})"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><g filter="url(#b)"><defs><filter id="b"><feGaussianBlur stdDeviation="${w / 60}"/></filter></defs>${blobs}</g></svg>`;
}

function skySvg(w, h) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
  <defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#dfe6ea"/><stop offset="0.6" stop-color="#f1ece2"/><stop offset="1" stop-color="#d8cdb8"/></linearGradient></defs>
  <rect width="${w}" height="${h}" fill="url(#s)"/>
  <text x="50%" y="${h * 0.9}" text-anchor="middle" font-family="sans-serif" font-size="${Math.round(w / 22)}" fill="#3d3d3d">PLACEHOLDER: sky layer</text></svg>`;
}

async function svgToWebp(svg, w, h, opts = {}) {
  return sharp(Buffer.from(svg)).resize(w, h).webp({ quality: 84, alphaQuality: 90, ...opts }).toBuffer();
}

async function main() {
  const stopsPath = join(media, "tour/stops.json");
  const stops = JSON.parse(readFileSync(stopsPath, "utf8"));

  // Hero layers.
  await writeNew(join(media, "hero/sky.webp"), () => svgToWebp(skySvg(1290, 2796), 1290, 2796));
  await writeNew(join(media, "hero/tower.webp"), () => sharp(Buffer.from(towerSvg(1450, 3140))).resize(1450, 3140).webp({ quality: 88, alphaQuality: 100 }).toBuffer());
  await writeNew(join(media, "hero/cloud-back.webp"), () => sharp(Buffer.from(cloudSvg(1600, 700, 1))).webp({ quality: 80, alphaQuality: 90 }).toBuffer());
  await writeNew(join(media, "hero/cloud-front.webp"), () => sharp(Buffer.from(cloudSvg(1600, 700, 2))).webp({ quality: 80, alphaQuality: 90 }).toBuffer());
  // Poster = the final frame: sky with the tower at scale 1.12 about its bottom centre.
  await writeNew(join(media, "hero/poster.webp"), async () => {
    // Tower at scale 1.12 (1445 px wide), cropped to the 1290 px frame, bottom anchored.
    const sky = await sharp(Buffer.from(skySvg(1290, 2796))).png().toBuffer();
    const tower = await sharp(Buffer.from(towerSvg(1450, 3140))).resize(1445, 3132).extract({ left: 77, top: 336, width: 1290, height: 2796 }).png().toBuffer();
    return sharp(sky).composite([{ input: tower, left: 0, top: 0 }]).webp({ quality: 84 }).toBuffer();
  });

  // Content stills (4:5).
  const stills = ["overview", "silhouette", "exoskeleton", "atrium", "crown", "arrive", "pause", "work", "meet"];
  for (const name of stills) {
    await writeNew(join(media, `stills/${name}.webp`), () => svgToWebp(placeholderSvg(1290, 1612, name, "still image", 205), 1290, 1612));
  }

  // Tour stops. Lobby uses the labelled calibration faces when present.
  for (const stop of stops.stops) {
    const base = join(root, "public", stop.base);
    const hue = { arrival: 40, lobby: 200, terrace: 110, office: 230, atrium: 260, rooftop: 15 }[stop.id] ?? 0;
    const size = stop.size;
    for (const face of FACES) {
      const out = join(base, `${face}.${stop.ext}`);
      const calib = join(calibDir, `${face}.png`);
      if (stop.id === "lobby" && existsSync(calib)) {
        await writeNew(out, () => sharp(calib).resize(size, size).webp({ quality: 88 }).toBuffer());
      } else {
        await writeNew(out, () => svgToWebp(placeholderSvg(size, size, `${stop.name}: ${face}`, `${stop.level}, looking ${face}`, hue), size, size));
      }
    }
    // Preview: one 1536x256 strip of six 256 px faces, in the face order.
    await writeNew(join(base, "preview.webp"), async () => {
      const parts = [];
      for (let i = 0; i < FACES.length; i++) {
        const f = join(base, `${FACES[i]}.${stop.ext}`);
        parts.push({ input: await sharp(existsSync(f) ? f : Buffer.from(placeholderSvg(256, 256, FACES[i], stop.name, hue))).resize(256, 256).png().toBuffer(), left: i * 256, top: 0 });
      }
      return sharp({ create: { width: 1536, height: 256, channels: 3, background: "#000" } }).composite(parts).webp({ quality: 80 }).toBuffer();
    });
    // Still: 9:16 crop of the front face.
    await writeNew(join(base, "still.webp"), async () => {
      const f = join(base, `front.${stop.ext}`);
      const src = existsSync(f) ? f : Buffer.from(placeholderSvg(size, size, stop.name, "still", hue));
      return sharp(src).resize(540, 960, { fit: "cover" }).webp({ quality: 82 }).toBuffer();
    });
  }

  // Entry clip: 3.5 s, portrait, no audio. Placeholder is a still of the lobby.
  const entryMp4 = join(media, "entry/entry.mp4");
  if (!existsSync(entryMp4)) {
    ensureDir(entryMp4);
    const lobbyFront = join(media, "tour/lobby/front.webp");
    const png = await sharp(lobbyFront).resize(1080, 1920, { fit: "cover" }).png().toBuffer();
    const tmp = join(process.env.TMPDIR || "/tmp", `curv-entry-${process.pid}.png`);
    writeFileSync(tmp, png);
    try {
      execFileSync("ffmpeg", ["-y", "-loop", "1", "-i", tmp, "-t", "3.5", "-vf", "fps=30,format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "24", "-movflags", "+faststart", "-an", "-flags", "+bitexact", entryMp4], { stdio: "ignore" });
      written++;
      console.log("placeholder: public/media/entry/entry.mp4");
    } catch (e) {
      console.warn("ffmpeg failed, no entry clip written:", e.message);
    }
  } else skipped++;
  await writeNew(join(media, "entry/entry-poster.webp"), () => sharp(join(media, "tour/lobby/still.webp")).resize(1080, 1920, { fit: "cover" }).webp({ quality: 82 }).toBuffer());

  console.log(`done: ${written} written, ${skipped} existing files kept`);
}

main().catch((e) => { console.error(e); process.exit(1); });
