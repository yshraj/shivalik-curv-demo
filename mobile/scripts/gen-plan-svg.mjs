// Draws the floor-plate plan for the Architecture page from modeling/params/curv_params.json.
// Mirrors modeling/scripts/gen_geometry.py (Model.base_outline, xform, atrium_poly, core triangles).
// Output: public/media/plan/floor-plate.svg. Nothing here hard-codes a dimension.
// Plan frame: plan x = east, plan y = north. SVG y is flipped so north is up.
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const P = JSON.parse(readFileSync(join(root, "../modeling/params/curv_params.json"), "utf8"));
const out = join(root, "public/media/plan/floor-plate.svg");

const pv = (d, ...keys) => { for (const k of keys) d = d[k]; return d && typeof d === "object" && "value" in d ? d.value : d; };
const radians = (d) => (d * Math.PI) / 180;

function ease(name, t, custom) {
  t = Math.max(0, Math.min(1, t));
  if (name === "smoothstep") return t * t * (3 - 2 * t);
  if (name === "ease_in") return t * t;
  if (name === "ease_out") return 1 - (1 - t) ** 2;
  if (name === "custom" && custom) {
    for (let i = 0; i < custom.length - 1; i++) {
      const [t0, v0] = custom[i], [t1, v1] = custom[i + 1];
      if (t0 <= t && t <= t1) return v0 + (v1 - v0) * ((t - t0) / (t1 - t0 || 1));
    }
  }
  return t;
}

const wW = pv(P, "plate", "width_west_m");
const wE = pv(P, "plate", "width_east_m");
const L = pv(P, "plate", "length_ns_m");
const nPts = P.plate.outline_points;
const nLevels = pv(P, "levels", "above_ground_floors");
const twist = P.twist;
const rotTotal = radians(pv(twist, "total_rotation_deg")) * pv(twist, "direction");
const rotBase = radians(pv(twist, "base_offset_deg") ?? 0);
const lean = P.lean;
const leanTotal = pv(lean, "total_offset_m");
const a = radians(pv(lean, "direction_deg_from_east_ccw"));
const leanDir = [Math.cos(a), Math.sin(a)];

function baseOutline() {
  const n = Math.floor(nPts / 2);
  const pts = [];
  for (let i = 0; i < n; i++) {
    const ang = Math.PI / 2 + (Math.PI * i) / (n - 1);
    pts.push([wW * Math.cos(ang), (L / 2) * Math.sin(ang)]);
  }
  for (let i = 1; i < n - 1; i++) {
    const ang = -Math.PI / 2 + (Math.PI * i) / (n - 1);
    pts.push([wE * Math.cos(ang), (L / 2) * Math.sin(ang)]);
  }
  return pts;
}

// Same transform as Model.xform: rotate about the fixed origin, then shift by the lean.
function xform(p, t) {
  const th = rotBase + rotTotal * ease(pv(twist, "profile"), t, twist.custom_profile);
  const c = Math.cos(th), s = Math.sin(th);
  const off = ease(pv(lean, "profile"), t) * leanTotal;
  return [p[0] * c - p[1] * s + leanDir[0] * off, p[0] * s + p[1] * c + leanDir[1] * off];
}

function atriumPoly() {
  const [atrLen, atrWid] = pv(P, "atrium", "plan_size_m");
  const r = P.atrium.corner_radius_m;
  const hx = atrWid / 2, hy = atrLen / 2, cxo = P.atrium.centre_x_m?.value ?? P.atrium.centre_x_m ?? 0;
  const pts = [];
  const corners = [[hx - r, hy - r, 0], [-hx + r, hy - r, 90], [-hx + r, -hy + r, 180], [hx - r, -hy + r, 270]];
  for (const [cx, cy, a0] of corners) {
    for (let i = 0; i <= 6; i++) {
      const ang = radians(a0 + (90 * i) / 6);
      pts.push([cxo + cx + r * Math.cos(ang), cy + r * Math.sin(ang)]);
    }
  }
  return pts;
}

// Plan extent over all drawn shapes, with a margin, so the SVG frame is stable.
const groundTheta = rotBase;
const levels = [
  { label: "Ground", t: 0, cls: "ground" },
  { label: `Level ${Math.round(nLevels / 2)}`, t: Math.round(nLevels / 2) / nLevels, cls: "mid" },
  { label: `Level ${nLevels}`, t: 1, cls: "top" },
];
const outlines = levels.map((lv) => ({ ...lv, pts: baseOutline().map((p) => xform(p, lv.t)) }));
const cores = P.core.triangles ? [P.core.triangles.N, P.core.triangles.S] : [];
const atrium = atriumPoly();
const all = [...outlines.flatMap((o) => o.pts), ...atrium, ...cores.flat()];
const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
const pad = 3;
const minX = Math.min(...xs) - pad, maxX = Math.max(...xs) + pad;
const minY = Math.min(...ys) - pad, maxY = Math.max(...ys) + pad;
const W = 1000, H = Math.round((W * (maxY - minY)) / (maxX - minX));
const sx = (x) => ((x - minX) / (maxX - minX)) * W;
const sy = (y) => ((maxY - y) / (maxY - minY)) * H;
const poly = (pts) => pts.map((p) => `${sx(p[0]).toFixed(1)},${sy(p[1]).toFixed(1)}`).join(" ");

const style = {
  ground: 'fill="#e7e3da" stroke="#0a0a0a" stroke-width="3"',
  mid: 'fill="none" stroke="#38572b" stroke-width="3" stroke-dasharray="14 10"',
  top: 'fill="none" stroke="#5b5b5b" stroke-width="2.5"',
};
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="plan-title plan-desc">
  <title id="plan-title">Floor plate outlines at ground and two upper levels</title>
  <desc id="plan-desc">Plan drawn from the project parameters. Shows the plate turning from ground to the top floor, with the atrium and the two service cores. Plate dimensions are fitted estimates.</desc>
  <rect width="${W}" height="${H}" fill="#f3f1ec"/>
  ${outlines.filter((o) => o.cls === "ground").map((o) => `<polygon points="${poly(o.pts)}" ${style[o.cls]}/>`).join("\n  ")}
  <polygon points="${poly(atrium)}" fill="#dfe9d6" stroke="#38572b" stroke-width="2"/>
  ${cores.map((c) => `<polygon points="${poly(c)}" fill="#0a0a0a" opacity="0.85"/>`).join("\n  ")}
  ${outlines.filter((o) => o.cls !== "ground").map((o) => `<polygon points="${poly(o.pts)}" ${style[o.cls]}/>`).join("\n  ")}
  <g font-family="Inter, sans-serif" font-size="22" fill="#0a0a0a">
    ${outlines.map((o, i) => `<text x="${20}" y="${40 + i * 30}">${o.label}</text>`).join("\n    ")}
  </g>
  <g font-family="Inter, sans-serif" font-size="20" fill="#5b5b5b"><text x="${W - 20}" y="${H - 18}" text-anchor="end">North up. Plate outline is an estimate.</text></g>
</svg>
`;

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, svg);
console.log(`wrote ${out.replace(root + "/", "")} (${W}x${H}), twist ${pv(twist, "total_rotation_deg")} deg total`);
