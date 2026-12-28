// Static road map of the GIFT City area, drawn from the OpenStreetMap extract in research/osm.
// Roads only, no site marker (the extract holds no site coordinates). Map data (c) OpenStreetMap
// contributors, ODbL: the credit is printed on the page that shows this map.
// Output: public/media/map/gift-city.svg
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "../research/osm/site_raw.json");
const out = join(root, "public/media/map/gift-city.svg");
const data = JSON.parse(readFileSync(src, "utf8"));

const ROAD = new Set(["motorway", "trunk", "primary", "secondary", "tertiary", "residential", "service", "unclassified", "motorway_link", "trunk_link", "tertiary_link", "construction"]);
const ways = data.elements.filter((e) => e.type === "way" && e.geometry && ROAD.has(e.tags?.highway));

let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
for (const w of ways) for (const p of w.geometry) {
  minLat = Math.min(minLat, p.lat); maxLat = Math.max(maxLat, p.lat);
  minLon = Math.min(minLon, p.lon); maxLon = Math.max(maxLon, p.lon);
}
const lat0 = (minLat + maxLat) / 2;
const kx = Math.cos((lat0 * Math.PI) / 180);
const W = 1000;
const spanX = (maxLon - minLon) * kx, spanY = maxLat - minLat;
const H = Math.round((W * spanY) / spanX);
const proj = (p) => [((p.lon - minLon) * kx / spanX) * W, ((maxLat - p.lat) / spanY) * H];

const weight = { motorway: 6, trunk: 5, primary: 4, secondary: 3.5, tertiary: 3, unclassified: 2.4, residential: 2, service: 1.4, construction: 2, motorway_link: 3, trunk_link: 3, tertiary_link: 2 };
const groups = {};
for (const w of ways) {
  const k = w.tags.highway;
  (groups[k] ??= []).push(w);
}
const paths = Object.entries(groups).map(([k, list]) => {
  const d = list.map((w) => "M" + w.geometry.map((p) => proj(p).map((v) => v.toFixed(1)).join(",")).join("L")).join("");
  return `<path d="${d}" fill="none" stroke="${k.startsWith("motorway") || k === "trunk" ? "#3f3b33" : "#817b6e"}" stroke-width="${weight[k] ?? 1.5}" stroke-linecap="round" stroke-linejoin="round"/>`;
}).join("\n  ");

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Road map of the GIFT City area, north up">
  <rect width="${W}" height="${H}" fill="#f3f1ec"/>
  ${paths}
</svg>
`;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, svg);
console.log(`wrote ${out.replace(root + "/", "")}: ${ways.length} road ways, ${W}x${H}, ${(svg.length / 1024).toFixed(0)} KB`);
