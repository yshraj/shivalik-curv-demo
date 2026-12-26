/**
 * City reflection probe for the tower glass (roadmap G3).
 *
 * The sky PMREM knows nothing about the city, so the lower half of every pane reflects a flat floor.
 * This captures sky, ground, trees and buildings from mid-height with the tower hidden, and the glass
 * shader cross-fades from the sky map to this one. The cross-fade means a time-of-day change never pops.
 */
import { CubeCamera, HalfFloatType, Object3D, PMREMGenerator, Scene, Texture, WebGLCubeRenderTarget, WebGLRenderer, WebGLRenderTarget, Vector3 } from 'three';

export class CityProbe {
  private cube: WebGLCubeRenderTarget;
  private camera: CubeCamera;
  private rt: WebGLRenderTarget | null = null;

  constructor(private renderer: WebGLRenderer, private pmrem: PMREMGenerator, size: number, position: Vector3) {
    // same face size as the sky environment, so one set of shader defines serves both maps
    this.cube = new WebGLCubeRenderTarget(size, { type: HalfFloatType });
    this.camera = new CubeCamera(2, 6000, this.cube);
    this.camera.position.copy(position);
  }

  /** `sky` follows the viewer, so it is moved to the probe for the capture and put back. */
  capture(scene: Scene, hide: Object3D, sky: Object3D): Texture {
    const wasVisible = hide.visible;
    const skyPos = sky.position.clone();
    hide.visible = false;
    sky.position.copy(this.camera.position);
    this.camera.update(this.renderer, scene);
    sky.position.copy(skyPos);
    hide.visible = wasVisible;
    // the typings disagree between releases about the reused target type
    this.rt = this.pmrem.fromCubemap(this.cube.texture, this.rt as never);
    return this.rt.texture;
  }
}
