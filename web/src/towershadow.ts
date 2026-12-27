/**
 * A second shadow map fitted to the tower alone (`fx('fitshadow')`).
 *
 * The scene's sun map has to cover about 460 m of city, so a mullion-deep detail on the tower is
 * a fraction of a texel there. This map covers only the tower bounds (about 6 cm a texel on
 * desktop) and only the tower samples it, so ring beams and columns throw crisp shadows onto each
 * other and onto the glass. It is redrawn only when the sun moves. The city map still applies, so
 * trees and neighbours keep shading the tower base.
 */
import {
  Box3, DepthTexture, DoubleSide, LessEqualCompare, LinearFilter, Matrix4, Mesh, MeshBasicMaterial,
  type Material, type Object3D, OrthographicCamera, UnsignedIntType, Vector2, Vector3, WebGLRenderTarget, type WebGLRenderer,
} from 'three';

export class TowerShadow {
  readonly uniforms: { uTsMap: { value: DepthTexture }; uTsMat: { value: Matrix4 }; uTsTexel: { value: Vector2 }; uTsOn: { value: number } };
  private rt: WebGLRenderTarget;
  private cam = new OrthographicCamera();
  private depthMat = new MeshBasicMaterial({ colorWrite: false, side: DoubleSide });
  private last = new Vector3();

  constructor(size: number) {
    const depth = new DepthTexture(size, size, UnsignedIntType);
    depth.compareFunction = LessEqualCompare;
    depth.minFilter = depth.magFilter = LinearFilter;
    this.rt = new WebGLRenderTarget(size, size, { depthTexture: depth });
    this.uniforms = { uTsMap: { value: depth }, uTsMat: { value: new Matrix4() }, uTsTexel: { value: new Vector2(1 / size, 1 / size) }, uTsOn: { value: 0 } };
  }

  /** `sunDir` points from the scene towards the sun. */
  update(renderer: WebGLRenderer, tower: Object3D, sunDir: Vector3) {
    renderer.initRenderTarget(this.rt);   // a shadow sampler must never see an unallocated texture
    if (this.uniforms.uTsOn.value && this.last.distanceToSquared(sunDir) < 1e-7) return;
    this.last.copy(sunDir);
    if (sunDir.y <= 0.005) { this.uniforms.uTsOn.value = 0; return; }
    tower.updateMatrixWorld(true);
    const box = new Box3().setFromObject(tower);
    const centre = box.getCenter(new Vector3());
    const cam = this.cam;
    cam.position.copy(centre).addScaledVector(sunDir, 400);
    cam.up.set(0, 1, 0);
    cam.lookAt(centre);
    cam.updateMatrixWorld(true);
    const view = cam.matrixWorld.clone().invert(), lit = new Box3(), p = new Vector3();
    for (let i = 0; i < 8; i++) {
      p.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(view);
      lit.expandByPoint(p);
    }
    Object.assign(cam, { left: lit.min.x - 1, right: lit.max.x + 1, bottom: lit.min.y - 1, top: lit.max.y + 1, near: -lit.max.z - 5, far: -lit.min.z + 5 });
    cam.updateProjectionMatrix();

    const saved: [Mesh, Material | Material[]][] = [];
    tower.traverse((o) => { const m = o as Mesh; if (m.isMesh) { saved.push([m, m.material]); m.material = this.depthMat; } });
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(tower, cam);
    renderer.setRenderTarget(prev);
    for (const [m, mat] of saved) m.material = mat;

    this.uniforms.uTsMat.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    this.uniforms.uTsOn.value = 1;
  }

  /** Wraps a lit material so the sun's direct light is also attenuated by this map. */
  patch(mat: Material) {
    const prevCompile = mat.onBeforeCompile.bind(mat);
    const prevKey = mat.customProgramCacheKey.bind(mat);
    const base = prevKey();
    mat.customProgramCacheKey = () => `${base}|ts`;
    mat.onBeforeCompile = (sh, renderer) => {
      prevCompile(sh, renderer);
      Object.assign(sh.uniforms, this.uniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform mat4 uTsMat; varying vec3 vTsPos;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  vec3 tsN = normalize(mat3(modelMatrix) * objectNormal);
  vTsPos = (uTsMat * vec4((modelMatrix * vec4(position, 1.0)).xyz + tsN * 0.12, 1.0)).xyz;
}`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
uniform highp sampler2DShadow uTsMap; uniform vec2 uTsTexel; uniform float uTsOn; varying vec3 vTsPos;
float tsShadow() {
  if (uTsOn < 0.5 || vTsPos.z >= 1.0) return 1.0;
  float z = vTsPos.z - 0.0006, s = 0.0;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) s += texture(uTsMap, vec3(vTsPos.xy + vec2(i, j) * uTsTexel * 1.2, z));
  return s / 9.0;
}`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
{
  float tsF = tsShadow();
  reflectedLight.directDiffuse *= tsF;
  reflectedLight.directSpecular *= tsF;
}`);
    };
    mat.needsUpdate = true;
  }
}
