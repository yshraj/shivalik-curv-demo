import { BackSide, Color, Mesh, ShaderMaterial, SphereGeometry, Vector3 } from 'three';

const vert = /* glsl */ `
varying vec3 vDir;
void main(){
  vDir = position;
  vec4 p = modelViewMatrix * vec4(position,1.0);
  gl_Position = projectionMatrix * p;
}`;

const frag = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 uSunDir, uZenith, uHorizon, uHaze, uCloudLit, uCloudShade, uSunColor;
uniform float uCover, uStars, uTime, uDisc;
float hash(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float hash3(vec3 p){ p = fract(p*vec3(443.897,441.423,437.195)); p += dot(p,p.yzx+19.19); return fract((p.x+p.y)*p.z); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<OCT;i++){ s+=a*noise(p); p=p*2.03+vec2(17.1,9.2); a*=.5; } return s; }
void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  float up = clamp(h,0.,1.);
  vec3 col = mix(uHorizon, uZenith, pow(up,0.5));
  col = mix(col, uHaze, exp(-up*7.0)*0.72);
  col = mix(col, uHaze, smoothstep(0.0,-0.06,h));
  float sd = max(dot(d,uSunDir),0.);
  float below = smoothstep(-0.02,0.04,h);
  col += uSunColor * (pow(sd,6.)*0.22 + pow(sd,64.)*0.35 + pow(sd,900.)*2.0 + smoothstep(0.99985,0.99995,sd)*uDisc*12.) * below;
  if(h > 0.0){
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
    vec3 sg = d*260.;
    float st = step(0.985, hash3(floor(sg))) * smoothstep(0.2, 0.0, length(fract(sg)-0.5));
    col += vec3(0.85,0.9,1.0)*st*0.6*uStars*smoothstep(0.04,0.3,h)*(1.0-c);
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
      defines: { OCT: octaves },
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
      },
    });
    this.mesh = new Mesh(new SphereGeometry(4000, 32, 16), this.material);
    this.mesh.renderOrder = -10;
    this.mesh.frustumCulled = false;
    this.envMesh = new Mesh(new SphereGeometry(50, 32, 16), this.material);
  }

  set(sunDir: Vector3, s: { zenith: Color; horizon: Color; fog: Color; cloudLit: Color; cloudShade: Color; sunColor: Color; cover: number; stars: number; disc: number }) {
    const u = this.material.uniforms;
    this.sun.copy(sunDir);
    u.uSunDir.value.copy(sunDir);
    u.uZenith.value.copy(s.zenith); u.uHorizon.value.copy(s.horizon); u.uHaze.value.copy(s.fog);
    u.uCloudLit.value.copy(s.cloudLit); u.uCloudShade.value.copy(s.cloudShade); u.uSunColor.value.copy(s.sunColor);
    u.uCover.value = s.cover; u.uStars.value = s.stars; u.uDisc.value = s.disc;
  }

  tick(time: number) { this.material.uniforms.uTime.value = time; }
}
