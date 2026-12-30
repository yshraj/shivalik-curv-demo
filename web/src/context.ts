import {
  AdditiveBlending, BoxGeometry, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, CylinderGeometry, Group,
  InstancedMesh, Matrix4, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Quality } from './config';
import { buildBuildings, type BuildingSet, type Obstacle } from './buildings';
import { buildGround, type Ground } from './ground';
import { buildRoads, type Roads } from './roads';
import { KEYS } from './rig';
import { OCC, ROADS, STATS, TOWER_KEEP, RAMP, carriagewayClearance, isSurfaced, nearestRoad, occNear, offsetPolyline, polylineLength, polylineNormals, slicePolyline } from './site/network';
import { buildTrees, type Trees } from './trees';
import { buildGroundcover, type Groundcover } from './groundcover';
import { fx } from './fx';
import { buildProps, type Props } from './props';
import { buildPeople, type People } from './people';
import { buildTraffic, type Traffic } from './traffic';
import { validate } from './site/validate';
import { mark, yieldMain } from './perf';

export interface Context {
  group: Group;
  obstacles: Obstacle[];
  setNight(glow: number, lamp: number): void;
  /** M2: Update cloud shadow strength and time. */
  setCloudShadow(strength: number, time: number): void;
  /** H5/H7: Update traffic with delta time and time-of-day index. */
  tickTraffic(dt: number, timeOfDay: number, reducedMotion: boolean): void;
  /** Frustum test for traffic's off-screen gridlock recycling. */
  setTrafficVisibility(test: (x: number, z: number) => boolean): void;
  tick(t: number): void;
  /** Placed instances for the spatial validation suite (tests/spatial.spec.ts). */
  validation(): unknown;
  carSnapshot(): { x: number; z: number; h: number }[];
  /** Debug: lane geometry and graph links. */
  laneInfo(id: number): unknown;
  stats: {
    trees: number;
    buildings: number;
    lamps: number;
    cars: number;
    furniture: number;
    flowerBlobs: number;
    landmarkTris: number;
    proceduralTris: number;
    roadTris: number;
    junctionPads: number;
    lanes: number;
    osmBuildings: number;
    illustrativeBuildings: number;
    /** `?fx=people`: placed figures (0 when the flag is off) */
    people: number;
  };
  dispose(): void;
}


/** Tower footprint and basement ramp kept free of trees (geometry from the GLB, see site/network.ts). */
const KEEP_CLEAR: Obstacle[] = [
  { ...TOWER_KEEP, h: 0 },
  { ...RAMP, h: 0 },
];
/**
 * Camera corridor: where the scroll path runs below 15 m nothing tall may stand within 13 m of it,
 * otherwise a canopy or a lamp passes through the lens. Derived from the rig's own keys.
 */
function cameraCorridor(): Obstacle[] {
  const curve = new CatmullRomCurve3(KEYS.map((k) => new Vector3(...k.p)), false, 'centripetal');
  const out: Obstacle[] = [];
  for (let i = 0; i <= 160; i++) {
    const p = curve.getPoint(i / 160);
    if (p.y < 15) out.push({ x0: p.x - 13, x1: p.x + 13, z0: p.z - 13, z1: p.z + 13, h: 0 });
  }
  return out;
}

/**
 * `onStep` fires as each part starts; `onDone` fires as it completes with the count of finished parts,
 * which is the only progress this function can report honestly. Parts build one after another on the
 * main thread and yield between them so the loader can paint and input is never starved for long.
 */
export async function buildContext(q: Quality, aniso: number, onStep?: (label: string) => void, onDone?: (done: number, total: number) => void): Promise<Context> {
  const total = q.lamps ? 6 : 5;
  let done = 0;
  const finished = async (label: string) => { mark(`ctx-${label}`); onDone?.(++done, total); await yieldMain(); };
  const group = new Group();
  group.name = 'GIFT_City_context_illustrative';

  onStep?.('ground');
  const ground: Ground = buildGround(q.groundTex, q.nearTex, aniso);
  group.add(ground.group);
  const roads: Roads = buildRoads(q.mobile);
  group.add(roads.group);
  await finished('ground');

  onStep?.('buildings');
  const buildings: BuildingSet = buildBuildings(q.buildingRings);
  group.add(buildings.group);
  await finished('buildings');

  onStep?.('trees');
  const corridor = cameraCorridor();
  const trees: Trees = buildTrees(q.treeRadius, q.treeSpacing, buildings.footprints, KEEP_CLEAR.concat(corridor), q.mobile, q.vegetationLOD);
  group.add(trees.group);
  // `?fx=scrub`: tufts and gravel from OSM land use replace the trees.ts vacant-land scrub (which `?fx=none` keeps)
  const cover: Groundcover | null = fx('scrub') ? buildGroundcover(q.treeRadius, q.mobile, buildings.footprints.concat(KEEP_CLEAR, corridor)) : null;
  if (cover) group.add(cover.group);
  await finished('trees');

  onStep?.('props');
  const props: Props = buildProps(q.mobile, buildings.footprints);
  group.add(props.group);
  // human scale: figures on the footways and at the drop-off (`?fx=people`), inside the props step
  const people: People | null = buildPeople(q.mobile, buildings.footprints, props.parked, KEEP_CLEAR);
  if (people) group.add(people.group);
  await finished('props');

  // H5: Build moving traffic
  onStep?.('traffic');
  const traffic: Traffic = buildTraffic(q.mobile);
  group.add(traffic.group);
  await finished('traffic');

  // street lamps and light pools
  let lampCount = 0;
  let lamps2Out: { x: number; z: number; ry: number }[] = [];
  const disposables: { dispose(): void }[] = [];
  const headMat = new MeshBasicMaterial({ color: new Color('#fff0d8') });
  const poolMat = new MeshBasicMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0, color: new Color('#ffb36a'),
  });
  if (q.lamps) {
    onStep?.('lamps');
    const lamps: { x: number; z: number; ry: number }[] = [];
    // On every sidewalk of a surfaced road near the site, at the kerb, arm over the carriageway.
    const blockedByCorridor = (x: number, z: number) => corridor.some((o) => x > o.x0 && x < o.x1 && z > o.z0 && z < o.z1);
    for (const r of ROADS) {
      if (!isSurfaced(r) || r.construction || r.sidewalk <= 0) continue;
      const L = polylineLength(r.pts), nr = polylineNormals(r.pts);
      const pitch = r.cls === 'tertiary' || r.cls === 'trunk' ? 34 : 40;
      for (const side of [1, -1]) {
        if ((side > 0 && !r.walkLeft) || (side < 0 && !r.walkRight)) continue;
        // a road narrower than two arm reaches is lit from one side only, otherwise opposite arms
        // meet over the lane and read as a gantry; wider roads stagger the two sides half a pitch
        if (r.width < 9 && side < 0 && r.walkLeft) continue;
        const line = offsetPolyline(r.pts, side * (r.width / 2 + 0.7), nr);
        for (let t = side > 0 ? pitch / 2 : pitch; t < L - 6; t += pitch) {
          const seg = slicePolyline(line, t, t + 1);
          if (seg.length < 2) continue;
          const p = seg[0], q2 = seg[seg.length - 1];
          if (Math.hypot(p[0], p[1]) > 380 || occNear(p[0], p[1], 5, OCC.JUNCTION) || occNear(p[0], p[1], 1, OCC.BUILDING) || blockedByCorridor(p[0], p[1])) continue;
          // twin carriageways: never stand a pole on the neighbouring road
          if (carriagewayClearance(p[0], p[1], 30) < 0.3 || nearestRoad(p[0], p[1], 30, (o) => o !== r && isSurfaced(o)).edge < 1.5) continue;
          const tl = Math.hypot(q2[0] - p[0], q2[1] - p[1]) || 1;
          const nx = (q2[1] - p[1]) / tl * side, nz = -(q2[0] - p[0]) / tl * side; // outward from the road
          lamps.push({ x: p[0], z: p[1], ry: Math.atan2(nz, -nx) });
        }
      }
    }
    const lamps2 = lamps;
    lampCount = lamps2.length;
    lamps2Out = lamps2;
    const pole = new CylinderGeometry(0.1, 0.16, 9, 6).translate(0, 4.5, 0).toNonIndexed();
    const arm = new BoxGeometry(3.2, 0.12, 0.12).translate(1.6, 9, 0).toNonIndexed();
    pole.deleteAttribute('uv'); arm.deleteAttribute('uv');
    const poleGeo = mergeGeometries([pole, arm], false) as BufferGeometry;
    const poleMat = new MeshStandardMaterial({ color: '#4a4d52', roughness: 0.5, metalness: 0.7 });
    const poles = new InstancedMesh(poleGeo, poleMat, lampCount);
    const headGeo = new BoxGeometry(0.9, 0.18, 0.45).translate(3.1, 8.9, 0);
    const heads = new InstancedMesh(headGeo, headMat, lampCount);
    const poolGeo = new PlaneGeometry(21, 21).rotateX(-Math.PI / 2);
    const poolTex = radial();
    poolMat.map = poolTex;
    const pools = new InstancedMesh(poolGeo, poolMat, lampCount);
    const m = new Matrix4(), r = new Matrix4();
    lamps2.forEach((l, i) => {
      r.makeRotationY(l.ry);
      m.copy(r).setPosition(l.x, 0, l.z);
      poles.setMatrixAt(i, m);
      heads.setMatrixAt(i, m);
      // pool lands under the arm head, 3.1 m out along the arm (local +x after rotation ry)
      const px = l.x + Math.cos(l.ry) * 3.1, pz = l.z - Math.sin(l.ry) * 3.1;
      pools.setMatrixAt(i, new Matrix4().makeTranslation(px, 0.08, pz));
    });
    for (const im of [poles, heads, pools]) { im.instanceMatrix.needsUpdate = true; im.frustumCulled = false; group.add(im); }
    pools.renderOrder = 5;
    poles.castShadow = false;
    disposables.push(poleGeo, poleMat, headGeo, poolGeo, poolTex);
    await finished('lamps');
  }

  const lampBase = new Color('#fff0d8');
  return {
    group,
    obstacles: buildings.obstacles,
    stats: {
      trees: trees.count,
      buildings: buildings.mesh.count,
      lamps: lampCount,
      landmarkTris: buildings.stats.landmarkTris,
      proceduralTris: buildings.stats.proceduralTris,
      roadTris: roads.stats.triangles,
      junctionPads: roads.stats.pads,
      lanes: traffic.stats.lanes,
      osmBuildings: buildings.stats.osm,
      illustrativeBuildings: buildings.stats.illustrative,
      people: people?.count ?? 0,
      ...props.stats,
      cars: props.stats.cars + traffic.stats.cars,  // H5: Include moving traffic count
    },
    setNight(glow, lamp) {
      buildings.uniforms.uGlow.value = glow;
      buildings.uniforms.uNight.value = glow;
      trees.setNight(glow);
      props.setNight(lamp);
      people?.setNight(glow);
      traffic.setNight(lamp);  // H5: Update traffic lights
      headMat.color.copy(lampBase).multiplyScalar(0.25 + lamp * 0.5);
      poolMat.opacity = lamp * 0.30;
    },
    /** M2: Update cloud shadow on ground layers. */
    setCloudShadow(strength: number, time: number) {
      ground.setCloudShadow(strength, time);
    },
    /** H5/H7: Update traffic with delta time and time-of-day index. */
    setTrafficVisibility(test: (x: number, z: number) => boolean) { traffic.setVisibility(test); },
    tickTraffic(dt: number, timeOfDay: number, reducedMotion: boolean) {
      traffic.tick(dt, timeOfDay, reducedMotion);
    },
    tick(t) { trees.tick(t); },
    carSnapshot() { return traffic.snapshot(); },
    laneInfo(id: number) { const l = traffic.graph.lanes[id]; return l && { id, road: l.road.id, cls: l.road.cls, oneway: l.road.oneway, width: l.road.width, from: l.from, to: l.to, next: l.next, len: l.len, a: l.pts[0], b: l.pts[l.pts.length - 1] }; },
    validation() {
      const snap = { buildings: buildings.placed, trees: trees.positions, lamps: lamps2Out, cars: traffic.snapshot(), parked: props.parked };
      return { network: STATS, recycledStuck: traffic.recycledStuck, people: people ? { count: people.count, violations: people.violations, positions: people.positions } : null, trees: trees.positions, ...validate(snap, traffic.graph) };
    },
    dispose() {
      ground.dispose(); roads.dispose(); buildings.dispose(); trees.dispose(); cover?.dispose(); props.dispose(); traffic.dispose(); people?.dispose();
      headMat.dispose(); poolMat.dispose(); disposables.forEach((d) => d.dispose());
    },
  };
}

function radial() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return new CanvasTexture(c);
}

