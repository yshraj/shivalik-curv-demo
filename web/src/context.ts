import {
  AdditiveBlending, BoxGeometry, BufferGeometry, CanvasTexture, Color, CylinderGeometry, Group,
  InstancedMesh, Matrix4, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Quality } from './config';
import { buildBuildings, type BuildingSet, type Obstacle } from './buildings';
import { buildGround, GRID, roadX, roadZ, type Ground } from './ground';
import { buildTrees, type Trees } from './trees';
import { buildProps, type Props } from './props';
import { buildTraffic, type Traffic } from './traffic';

export interface Context {
  group: Group;
  obstacles: Obstacle[];
  setNight(glow: number, lamp: number): void;
  /** M2: Update cloud shadow strength and time. */
  setCloudShadow(strength: number, time: number): void;
  /** H5/H7: Update traffic with delta time and time-of-day index. */
  tickTraffic(dt: number, timeOfDay: number, reducedMotion: boolean): void;
  tick(t: number): void;
  stats: {
    trees: number;
    buildings: number;
    lamps: number;
    cars: number;
    furniture: number;
    flowerBlobs: number;
    landmarkTris: number;
    proceduralTris: number;
  };
  dispose(): void;
}

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/** Tower footprint + ramp zone kept free of trees. */
const KEEP_CLEAR: Obstacle[] = [
  { x0: -40, x1: 36, z0: -48, z1: 58, h: 0 },
  { x0: 4, x1: 22, z0: -90, z1: -40, h: 0 },
  // Camera corridor. The scroll path runs along the southern ring road at eye
  // height, so planting inside it puts a canopy through the lens; this band is
  // the carriageway itself, which would not be planted in any case.
  { x0: -140, x1: 290, z0: 60, z1: 112, h: 0 },
];

export async function buildContext(q: Quality, aniso: number, onStep?: (label: string) => void): Promise<Context> {
  const group = new Group();
  group.name = 'GIFT_City_context_illustrative';

  onStep?.('ground');
  const ground: Ground = buildGround(q.groundTex, q.nearTex, aniso);
  group.add(ground.group);
  await frame();

  onStep?.('buildings');
  const buildings: BuildingSet = buildBuildings(q.buildingRings);
  group.add(buildings.group);
  await frame();

  onStep?.('trees');
  const trees: Trees = buildTrees(q.treeRadius, q.treeSpacing, buildings.footprints, KEEP_CLEAR);
  group.add(trees.group);
  await frame();

  onStep?.('props');
  const props: Props = buildProps(q.mobile, buildings.footprints);
  group.add(props.group);
  await frame();

  // H5: Build moving traffic
  onStep?.('traffic');
  const traffic: Traffic = buildTraffic(q.mobile, buildings.footprints);
  group.add(traffic.group);
  await frame();

  // street lamps and light pools
  let lampCount = 0;
  const disposables: { dispose(): void }[] = [];
  const headMat = new MeshBasicMaterial({ color: new Color('#fff0d8') });
  const poolMat = new MeshBasicMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0, color: new Color('#ffb36a'),
  });
  if (q.lamps) {
    onStep?.('lamps');
    const lamps: { x: number; z: number; ry: number }[] = [];
    const span = 2;
    for (let i = -span; i <= span + 1; i++) {
      const rx = roadX(i), rz = roadZ(i);
      for (let t = -330; t <= 330; t += 42) {
        for (const off of [-13.8, 13.8]) {
          lamps.push({ x: rx + off, z: t, ry: off < 0 ? 0 : Math.PI });
          lamps.push({ x: t, z: rz + off, ry: off < 0 ? Math.PI / 2 : -Math.PI / 2 });
        }
      }
    }
    const lamps2 = lamps.filter((l) => Math.hypot(l.x, l.z) < 340 && !isInsideIntersection(l.x, l.z));
    lampCount = lamps2.length;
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
      // pool lands under the arm head, 3 m toward the carriageway
      const px = l.x + Math.cos(l.ry) * 3.1, pz = l.z - Math.sin(l.ry) * 3.1;
      pools.setMatrixAt(i, new Matrix4().makeTranslation(px, 0.08, pz));
    });
    for (const im of [poles, heads, pools]) { im.instanceMatrix.needsUpdate = true; im.frustumCulled = false; group.add(im); }
    pools.renderOrder = 5;
    poles.castShadow = false;
    disposables.push(poleGeo, poleMat, headGeo, poolGeo, poolTex);
    await frame();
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
      ...props.stats,
      cars: props.stats.cars + traffic.stats.cars,  // H5: Include moving traffic count
    },
    setNight(glow, lamp) {
      buildings.uniforms.uGlow.value = glow;
      buildings.uniforms.uNight.value = glow;
      trees.setNight(glow);
      props.setNight(lamp);
      traffic.setNight(lamp);  // H5: Update traffic lights
      headMat.color.copy(lampBase).multiplyScalar(0.25 + lamp * 0.5);
      poolMat.opacity = lamp * 0.30;
    },
    /** M2: Update cloud shadow on ground layers. */
    setCloudShadow(strength: number, time: number) {
      ground.setCloudShadow(strength, time);
    },
    /** H5/H7: Update traffic with delta time and time-of-day index. */
    tickTraffic(dt: number, timeOfDay: number, reducedMotion: boolean) {
      traffic.tick(dt, timeOfDay, reducedMotion);
    },
    tick(t) { trees.tick(t); },
    dispose() {
      ground.dispose(); buildings.dispose(); trees.dispose(); props.dispose(); traffic.dispose();
      headMat.dispose(); poolMat.dispose(); disposables.forEach((d) => d.dispose());
    },
  };
}

function isInsideIntersection(x: number, z: number) {
  const dx = ((x - GRID.ox) % GRID.px + GRID.px) % GRID.px, dz = ((z - GRID.oz) % GRID.pz + GRID.pz) % GRID.pz;
  const nx = Math.min(dx, GRID.px - dx), nz = Math.min(dz, GRID.pz - dz);
  return nx < 19 && nz < 19;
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

