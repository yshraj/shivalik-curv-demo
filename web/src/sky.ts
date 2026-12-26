import { BackSide, Color, Mesh, ShaderMaterial, SphereGeometry, Vector3 } from 'three';
import { fx } from './fx';

const vert = /* glsl */ `
varying vec3 vDir;
void main(){
  vDir = position;
  vec4 p = modelViewMatrix * vec4(position,1.0);
  gl_Position = projectionMatrix * p;
}`;

/**
 * Sky fragment shader with:
 * - Gradient sky (zenith to horizon)
 * - Low/mid-level cumulus clouds (existing fbm)
 * - Two-layer high-altitude cirrus clouds (H4 addition)
 * - Sun disc and glow
 * - Stars at night
 *
 * H4 from ROADMAP_v5.md: Two-layer fbm cirrus in the sky shader.
 * Cirrus are thin, wispy high-altitude clouds that add depth to the sky.
 */
const frag = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 uSunDir, uZenith, uHorizon, uHaze, uCloudLit, uCloudShade, uSunColor;
uniform float uCover, uStars, uTime, uDisc;
uniform float uCirrusCover;  // H4: cirrus cloud coverage (0-1)

float hash(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float hash3(vec3 p){ p = fract(p*vec3(443.897,441.423,437.195)); p += dot(p,p.yzx+19.19); return fract((p.x+p.y)*p.z); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<OCT;i++){ s+=a*noise(p); p=p*2.03+vec2(17.1,9.2); a*=.5; } return s; }

/**
 * H4: Two-layer cirrus fbm - higher frequency, more stretched for wispy appearance.
 * Layer 1: Fine, fast-moving wisps
 * Layer 2: Broader, slower streaks
 */
float cirrusFbm(vec2 p, float stretch) {
  // Stretch horizontally for that characteristic cirrus look
  p.x *= stretch;
  float a = 0.5, s = 0.0;
  for(int i = 0; i < 4; i++) {
    s += a * noise(p);
    p = p * 2.2 + vec2(31.7, 17.3);
    a *= 0.45;
  }
  return s;
}

void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  float up = clamp(h,0.,1.);
  vec3 col = mix(uHorizon, uZenith, pow(up,0.5));
  col = mix(col, uHaze, exp(-up*7.0)*0.72);
  col = mix(col, uHaze, smoothstep(0.0,-0.06,h));
  float sd = max(dot(d,uSunDir),0.);
  float below = smoothstep(-0.02,0.04,h);
#ifdef SOFT_HALO
  // L2: near the horizon the V5 disc and halo clipped into a white block once bloom spread them.
  float low = 1.0 - smoothstep(0.08, 0.45, uSunDir.y);
  col += uSunColor * (pow(sd,6.)*mix(0.22,0.17,low) + pow(sd,64.)*mix(0.35,0.17,low) + pow(sd,900.)*mix(2.0,0.35,low)
    + smoothstep(0.99985,0.99995,sd)*uDisc*mix(12.,3.0,low)) * below;
#else
  col += uSunColor * (pow(sd,6.)*0.22 + pow(sd,64.)*0.35 + pow(sd,900.)*2.0 + smoothstep(0.99985,0.99995,sd)*uDisc*12.) * below;
#endif

  if(h > 0.0){
    // --- H4: Two-layer cirrus clouds (high altitude, thin wisps) ---
    // Cirrus appear higher in the sky (above cumulus), so we use a different projection
    float cirrusHeight = h + 0.15;  // Simulate higher altitude
    vec2 cirrusUV = d.xz / (cirrusHeight + 0.08) * 0.35;

    // Layer 1: Fine, fast wisps (wind-driven)
    vec2 c1 = cirrusUV + vec2(uTime * 0.012, uTime * 0.004);
    float cirrus1 = cirrusFbm(c1, 3.2);

    // Layer 2: Broader, slower streaks
    vec2 c2 = cirrusUV * 0.6 + vec2(uTime * 0.006, uTime * 0.002);
    float cirrus2 = cirrusFbm(c2, 2.4);

    // Combine layers with different thresholds
    float cirrusThresh1 = 0.52 - uCirrusCover * 0.15;
    float cirrusThresh2 = 0.48 - uCirrusCover * 0.12;
    float c1Mask = smoothstep(cirrusThresh1, cirrusThresh1 + 0.22, cirrus1);
    float c2Mask = smoothstep(cirrusThresh2, cirrusThresh2 + 0.28, cirrus2);

    // Combine both layers (max blend for overlapping wisps)
    float cirrusMask = max(c1Mask * 0.7, c2Mask * 0.5);

    // Cirrus are very thin, so they're semi-transparent and lit by sun
    float cirrusLit = clamp((cirrus1 - cirrus2) * 2.0 + 0.6, 0.0, 1.0);
    vec3 cirrusColor = mix(uCloudShade * 0.9, uCloudLit, cirrusLit);
    cirrusColor += uSunColor * 0.06 * pow(sd, 3.0);

    // Cirrus fade out near horizon and are strongest high up
    cirrusMask *= smoothstep(0.08, 0.35, h) * smoothstep(0.9, 0.5, h);

    // Apply cirrus (subtle, wispy overlay)
    col = mix(col, cirrusColor, cirrusMask * 0.45 * uCirrusCover);

    // --- Existing cumulus clouds (lower altitude) ---
    vec2 p = d.xz/(h+0.055)*0.72 + vec2(uTime*0.0055, uTime*0.0022);
    float n = fbm(p);
    float lo = 1.0 - uCover;
    float c = smoothstep(lo, lo+0.32, n);
    float n2 = fbm(p + uSunDir.xz*0.1/(h+0.2));
    float lit = clamp((n - n2)*3.2 + 0.55, 0., 1.);
    vec3 cc = mix(uCloudShade, uCloudLit, lit);
    cc += uSunColor*0.08*pow(sd,4.);
    c *= smoothstep(0.0,0.07,h);
    col = mix(col, cc, c*0.92);

    // Stars (reduced by cloud coverage)
    vec3 sg = d*260.;
    float st = step(0.985, hash3(floor(sg))) * smoothstep(0.2, 0.0, length(fract(sg)-0.5));
    col += vec3(0.85,0.9,1.0)*st*0.6*uStars*smoothstep(0.04,0.3,h)*(1.0-c)*(1.0-cirrusMask);
  }
  gl_FragColor = vec4(col,1.0);
}`;

export class Sky {
  readonly material: ShaderMaterial;
  readonly mesh: Mesh;
  readonly envMesh: Mesh;
  private sun = new Vector3();

  constructor(octaves: number) {
    this.material = new ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      defines: fx('halo') ? { OCT: octaves, SOFT_HALO: '' } : { OCT: octaves },
      side: BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
      toneMapped: false,
      uniforms: {
        uSunDir: { value: new Vector3(0, 1, 0) },
        uZenith: { value: new Color() }, uHorizon: { value: new Color() }, uHaze: { value: new Color() },
        uCloudLit: { value: new Color() }, uCloudShade: { value: new Color() }, uSunColor: { value: new Color() },
        uCover: { value: 0.5 }, uStars: { value: 0 }, uTime: { value: 0 }, uDisc: { value: 1 },
        uCirrusCover: { value: 0.6 },  // H4: default cirrus coverage
      },
    });
    this.mesh = new Mesh(new SphereGeometry(4000, 32, 16), this.material);
    this.mesh.renderOrder = -10;
    this.mesh.frustumCulled = false;
    this.envMesh = new Mesh(new SphereGeometry(50, 32, 16), this.material);
  }

  set(sunDir: Vector3, s: { zenith: Color; horizon: Color; fog: Color; cloudLit: Color; cloudShade: Color; sunColor: Color; cover: number; stars: number; disc: number; cirrus?: number }) {
    const u = this.material.uniforms;
    this.sun.copy(sunDir);
    u.uSunDir.value.copy(sunDir);
    u.uZenith.value.copy(s.zenith); u.uHorizon.value.copy(s.horizon); u.uHaze.value.copy(s.fog);
    u.uCloudLit.value.copy(s.cloudLit); u.uCloudShade.value.copy(s.cloudShade); u.uSunColor.value.copy(s.sunColor);
    u.uCover.value = s.cover; u.uStars.value = s.stars; u.uDisc.value = s.disc;
    // H4: cirrus coverage, defaults to 0.6 if not provided
    u.uCirrusCover.value = s.cirrus ?? 0.6;
  }

  tick(time: number) { this.material.uniforms.uTime.value = time; }

  /**
   * H4: Get the current wind time for cloud shadow synchronization.
   */
  getWindTime(): number { return this.material.uniforms.uTime.value; }
}
