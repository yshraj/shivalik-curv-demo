import { BackSide, Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, Mesh, RepeatWrapping, RGBAFormat, ShaderMaterial, SphereGeometry, Vector3 } from 'three';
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

#ifdef CLOUDS_V7
// ---- V7 sky (behind fx 'clouds') ----
// Cumulus: domain-warped fbm with a coverage threshold; detail erodes only the edges, so the
// shapes read as cauliflower tops and flat-ish bases rather than smoke. Sun-side optical depth
// is three coarse taps; a Beer term lights the sun face, and a rim term (dens*(1-dens)) gives
// the silver lining. Octaves: BASE_OCT / DETAIL_OCT are derived from OCT (desktop 5, mobile 3).
#define BASE_OCT (OCT - 1)
#define DETAIL_OCT (OCT - 2)
const mat2 ROT = mat2(0.8, 0.6, -0.6, 0.8);

// Normalised fbm (divided by total amplitude) so coverage does not depend on the octave count
float fbmN(vec2 p, int n){
  float a = 0.5, s = 0.0, w = 0.0;
  for(int i = 0; i < 6; i++){
    if(i >= n) break;
    s += a * noise(p); w += a;
    p = ROT * p * 2.03 + vec2(17.1, 9.2);
    a *= 0.5;
  }
  return s / w;
}

// Low-frequency base field with two-pass domain warp
float baseField(vec2 p){
  vec2 q = vec2(fbmN(p + vec2(1.7, 9.2), 2), fbmN(p + vec2(8.3, 2.8), 2));
  return fbmN(p + 1.2 * (q - 0.5) * 2.0, BASE_OCT);
}

// Cheap density for the sun taps: no warp, two octaves
float coarseDensity(vec2 p, float th){ return smoothstep(th, th + 0.18, fbmN(p, 2)); }

void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  float up = clamp(h,0.,1.);
  vec3 col = mix(uHorizon, uZenith, pow(up,0.5));
  col = mix(col, uHaze, exp(-up * 9.0) * 0.6);   // horizon meets the fog colour, so skyline and ground seam
  float sd = max(dot(d,uSunDir),0.);
  float below = smoothstep(-0.02,0.04,h);
  float low = 1.0 - smoothstep(0.08, 0.45, uSunDir.y);
  vec3 warm = mix(uSunColor, vec3(1.0, 0.56, 0.28), low * 0.6);
  // Sun: wide warm glow, tight glow, and a bounded disc (bloom already spreads the core)
  col += warm * (pow(sd, 4.) * 0.08 + pow(sd, 24.) * 0.12 + pow(sd, 260.) * 0.45) * below;
  col += uSunColor * (pow(sd,900.) * mix(2.0, 0.35, low) + smoothstep(0.99985,0.99995,sd) * uDisc * mix(12.,3.0,low)) * below;

  float night = smoothstep(0.08, 0.3, uStars);
  if(h > 0.0){
    // Cirrus: thin wisps high up, lit warm near the sun (unchanged layout, sun rim added)
    float cirrusHeight = h + 0.15;
    vec2 cirrusUV = d.xz / (cirrusHeight + 0.08) * 0.35;
    vec2 c1 = cirrusUV + vec2(uTime * 0.012, uTime * 0.004);
    float cirrus1 = cirrusFbm(c1, 3.2);
    vec2 c2 = cirrusUV * 0.6 + vec2(uTime * 0.006, uTime * 0.002);
    float cirrus2 = cirrusFbm(c2, 2.4);
    float cirrusThresh1 = 0.52 - uCirrusCover * 0.15;
    float cirrusThresh2 = 0.48 - uCirrusCover * 0.12;
    float c1Mask = smoothstep(cirrusThresh1, cirrusThresh1 + 0.22, cirrus1);
    float c2Mask = smoothstep(cirrusThresh2, cirrusThresh2 + 0.28, cirrus2);
    float cirrusMask = max(c1Mask * 0.7, c2Mask * 0.5);
    float cirrusLit = clamp((cirrus1 - cirrus2) * 2.0 + 0.6, 0.0, 1.0);
    vec3 cirrusColor = mix(uCloudShade * 0.9, uCloudLit, cirrusLit);
    cirrusColor += warm * (0.05 * pow(sd, 3.0) + 0.12 * pow(sd, 16.0));
    cirrusMask *= smoothstep(0.08, 0.35, h) * smoothstep(0.9, 0.5, h);
    col = mix(col, cirrusColor, cirrusMask * 0.45 * uCirrusCover);

    // Cumulus layer: flat-plane projection, drifting slowly (uTime is zero under reduced motion)
    vec2 p = d.xz / (h + 0.055) * 1.0 + vec2(uTime * 0.0055, uTime * 0.0022);
    float fade = smoothstep(0.02, 0.3, h);           // detail fades out towards the horizon (shimmer)
    float th = 1.0 - uCover * 1.0 + 0.0;              // coverage threshold on the normalised base field
    float erode = (fbmN(p * 4.2 + vec2(4.2, 1.1), DETAIL_OCT) - 0.5) * 0.5 * fade;
    float dens = smoothstep(th, th + 0.13, baseField(p) - erode);

    // Optical depth towards the sun: three coarse taps stepped in the plane towards the sun
    vec2 sstep = uSunDir.xz / max(uSunDir.y + 0.2, 0.2) * 0.22;
    float tau = coarseDensity(p + sstep, th) + coarseDensity(p + sstep * 2.0, th) + coarseDensity(p + sstep * 3.0, th);
    float beer = exp(-tau * 1.5);
    float rim = 4.0 * dens * (1.0 - dens);            // edge of the cloud, where the light gets through
    float silver = pow(sd, 6.0) * rim * beer * 1.6;   // silver lining: sun behind a thin edge
    float litAmt = clamp(0.18 + 0.82 * beer, 0.0, 1.0);
    vec3 cc = mix(uCloudShade, uCloudLit, litAmt);
    cc += warm * (silver + 0.05 * pow(sd, 4.0) * dens);
    cc *= mix(0.72, 1.0, smoothstep(0.02, 0.28, h));  // flatter, darker bases near the horizon
    cc += uHorizon * 0.25 * night * (1.0 - smoothstep(0.02, 0.3, h));  // city glow under night cloud
    cc = mix(cc, uHaze, smoothstep(0.14, 0.0, h) * 0.7);  // aerial haze on the low cloud
    float c = dens * smoothstep(0.0, 0.07, h);
    col = mix(col, cc, c * 0.94);

    // Stars: sparse, varied brightness, hidden by cloud and cirrus
    vec3 sg = d * 280.;
    float hs = hash3(floor(sg));
    float st = step(0.985, hs) * smoothstep(0.2, 0.0, length(fract(sg) - 0.5)) * (0.45 + 0.55 * fract(hs * 37.0));
    col += vec3(0.85, 0.9, 1.0) * st * 0.7 * uStars * smoothstep(0.04, 0.3, h) * (1.0 - c) * (1.0 - cirrusMask);

    // Moon: a sun-direction disc at night only (uSunDir is the moon's direction there); cloud covers it
    float moonOn = night * smoothstep(0.05, 0.2, uSunDir.y);
    float md = smoothstep(0.99962, 0.99972, sd) * moonOn * (1.0 - c);
    col = mix(col, vec3(0.9, 0.92, 1.0), md);
    col += vec3(0.5, 0.56, 0.75) * pow(sd, 300.0) * 0.25 * moonOn * (1.0 - c);
  }
  gl_FragColor = vec4(col, 1.0);
  // no-ops when rendering to the desktop composer's linear target; needed when drawing straight to the screen (mobile)
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
#else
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
  // no-ops when rendering to the desktop composer's linear target; needed when drawing straight to the screen (mobile)
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
#endif`;

/** V8 cumulus sky (fx 'cumulus'). */
const frag8 = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 uSunDir, uZenith, uHorizon, uHaze, uCloudLit, uCloudShade, uSunColor;
uniform float uCover, uStars, uTime, uDisc;
uniform float uCirrusCover;

float hash(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float hash3(vec3 p){ p = fract(p*vec3(443.897,441.423,437.195)); p += dot(p,p.yzx+19.19); return fract((p.x+p.y)*p.z); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
float cirrusFbm(vec2 p, float stretch) {
  p.x *= stretch;
  float a = 0.5, s = 0.0;
  for(int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.2 + vec2(31.7, 17.3); a *= 0.45; }
  return s;
}

// ---- V8 sky (behind fx 'cumulus') ----
// Two cumulus layers on world-space planes: the sky sphere is centred on the camera, so each
// layer's plane point is camera.xz + dir.xz * t with t = (altitude - camera.y) / dir.y. Moving the
// camera therefore slides the near layer more than the far one (parallax), and horizon perspective
// comes from the projection itself. Noise is a baked, tileable texture (one fetch = four octaves),
// so the fragment cost is a handful of texture reads instead of the V7 chain of hash noises.
const mat2 ROT8 = mat2(0.8, 0.6, -0.6, 0.8);
// fx 'softsky': the architect's renders show fine, thin, broken cloud rather than large bright cumulus
#ifdef SOFT_SKY
#define SKY_SCALE 1.8
#define SKY_WARP 0.25
#define SKY_OPACITY 0.66
#else
#define SKY_SCALE 1.0
#define SKY_WARP 0.45
#define SKY_OPACITY 1.0
#endif
uniform sampler2D uNoise;   // R/G/B/A: value noise with 4, 8, 16, 32 cells per tile
uniform vec3 uCam;          // camera world position (the sky sphere follows it)

// Coverage field: a four-octave fbm in a single fetch, weights sum to 1
float cover4(vec2 p){ return dot(texture2D(uNoise, p), vec4(0.42, 0.30, 0.18, 0.10)); }

// Warped base field with detail that erodes only the edges, so interiors stay solid and the
// boundary breaks into wisps instead of a hard flat outline
float layerDens(vec2 p, float th){
  vec2 w = texture2D(uNoise, p * 0.13 + vec2(0.37, 0.11)).rg - 0.5;
  vec2 q = ROT8 * (p + w * SKY_WARP);
  float base = cover4(q);
  float det = dot(texture2D(uNoise, q * 2.3 + vec2(0.31, 0.67)).gba, vec3(0.5, 0.3, 0.2)) - 0.5;   // cauliflower lumps
  // very low-frequency clustering: fields of cumulus with clear gaps, not an even mackerel pattern
  float cl = texture2D(uNoise, p * 0.23 + vec2(0.61, 0.23)).g - 0.5;
  float v = base + det * 0.22 * (1.0 - smoothstep(th + 0.05, th + 0.3, base)) + cl * 0.22;
  return smoothstep(th, th + 0.09, v);
}

// x: density, y: sun-lit fraction (Beer along three taps towards the sun), z: silver lining, w: forward scatter
vec4 cumulus(vec2 p, float th, float sd){
  float d0 = layerDens(p, th);
  if(d0 < 0.003) return vec4(0.0);
  vec2 st = uSunDir.xz / max(uSunDir.y, 0.14) * 0.022;  // one tap step, in tiles, towards the sun
  float tau = layerDens(p + st, th) + layerDens(p + st * 2.0, th);
#if OCT >= 5
  tau += layerDens(p + st * 3.2, th);
#endif
  float beer = exp(-tau * 1.7);
  float rim = 4.0 * d0 * (1.0 - d0);                    // thin edge where the sun gets through
  return vec4(d0, 0.2 + 0.8 * beer, pow(sd, 6.0) * rim * beer, pow(sd, 3.0) * (0.35 + 0.65 * d0));
}

void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  float up = clamp(h,0.,1.);
  vec3 col = mix(uHorizon, uZenith, pow(up,0.5));
  col = mix(col, uHaze, exp(-up * 9.0) * 0.6);
  col = mix(col, uHaze, 1.0 - smoothstep(-0.02, 0.05, h));   // full haze at the horizon: the fogged ground edge meets the same colour
  float sd = max(dot(d,uSunDir),0.);
  float below = smoothstep(-0.02,0.04,h);
  float low = 1.0 - smoothstep(0.08, 0.45, uSunDir.y);
  vec3 warm = mix(uSunColor, vec3(1.0, 0.56, 0.28), low * 0.6);
  col += warm * (pow(sd, 4.) * 0.08 + pow(sd, 24.) * 0.12 + pow(sd, 260.) * 0.45) * below;
  col += uSunColor * (pow(sd, 900.) * mix(2.0, 0.35, low) + smoothstep(0.99985,0.99995,sd) * uDisc * mix(12.,3.0,low)) * below;

  float night = smoothstep(0.08, 0.3, uStars);
  if(h > 0.0){
    // Cirrus: unchanged from V7
    float cirrusHeight = h + 0.15;
    vec2 cirrusUV = d.xz / (cirrusHeight + 0.08) * 0.35;
    vec2 c1 = cirrusUV + vec2(uTime * 0.012, uTime * 0.004);
    float cirrus1 = cirrusFbm(c1, 3.2);
    vec2 c2 = cirrusUV * 0.6 + vec2(uTime * 0.006, uTime * 0.002);
    float cirrus2 = cirrusFbm(c2, 2.4);
    float c1Mask = smoothstep(0.52 - uCirrusCover * 0.15, 0.74 - uCirrusCover * 0.15, cirrus1);
    float c2Mask = smoothstep(0.48 - uCirrusCover * 0.12, 0.76 - uCirrusCover * 0.12, cirrus2);
    float cirrusMask = max(c1Mask * 0.7, c2Mask * 0.5);
    float cirrusLit = clamp((cirrus1 - cirrus2) * 2.0 + 0.6, 0.0, 1.0);
    vec3 cirrusColor = mix(uCloudShade * 0.9, uCloudLit, cirrusLit);
    cirrusColor += warm * (0.05 * pow(sd, 3.0) + 0.12 * pow(sd, 16.0));
    cirrusMask *= smoothstep(0.08, 0.35, h) * smoothstep(0.9, 0.5, h);
    col = mix(col, cirrusColor, cirrusMask * 0.45 * uCirrusCover);

    // Cumulus: far layer first (thinner, hazier), then the near layer over it
    float fadeH = smoothstep(0.0, 0.05, h);
    float th = 0.78 - uCover * 0.42;
    vec2 wind = uTime * vec2(4.0, 1.5);                   // metres of drift per unit time
    float tF = max(2600.0 - uCam.y, 1.0) / (h + 0.26);   // a curved dome: less smearing near the horizon
               // distance to the far plane along dir
    vec4 fa = cumulus((uCam.xz + d.xz * tF + wind * 0.5) / 3800.0 * SKY_SCALE, th + 0.04, sd);
    float hzF = 1.0 - exp(-tF / 9000.0);
    float lining = 1.0 - 0.9 * night;                     // around the moon the thin-edge term draws bright outlines
    vec3 cF = mix(uCloudShade, uCloudLit, fa.y) + uSunColor * (fa.z * 1.2 * lining + fa.w * fa.x * 0.10);
    cF = mix(cF, uHaze, 0.35 + 0.6 * hzF);
    float aF = fa.x * fadeH * (1.0 - 0.5 * hzF) * 0.75 * SKY_OPACITY;
    col = mix(col, cF, aF);

    float tN = max(1000.0 - uCam.y, 1.0) / (h + 0.26);             // distance to the near plane
    vec4 na = cumulus((uCam.xz + d.xz * tN + wind) / 1350.0 * SKY_SCALE, th, sd);
    float hzN = 1.0 - exp(-tN / 12000.0);
    vec3 cN = mix(uCloudShade * 0.86, uCloudLit * 1.08, na.y);
    cN *= 1.0 - 0.14 * na.x * (1.0 - na.y);               // thick middles sit in their own shade
    // low sun: cream lit faces against mauve bases, or the golden-hour sky washes to one flat white
    float gold = low * (1.0 - night) * smoothstep(-0.02, 0.06, uSunDir.y);
    cN *= mix(vec3(1.0), mix(vec3(0.74, 0.62, 0.72), vec3(1.04, 0.90, 0.70), smoothstep(0.25, 0.9, na.y)), gold);
    cN += uSunColor * (na.z * 1.4 * lining + na.w * na.x * 0.12);
    cN += uHorizon * 0.10 * (1.0 - na.y);                  // bounce from the lit city and ground
    cN *= mix(0.78, 1.0, smoothstep(0.03, 0.35, h));       // darker bases towards the horizon
    cN = mix(cN, uHaze, hzN * 0.85);
    float aN = na.x * fadeH;
    col = mix(col, cN, aN * 0.94 * SKY_OPACITY);

    float c = max(aN, aF);
    col += uHorizon * 0.25 * night * smoothstep(0.0, 0.09, h) * (1.0 - smoothstep(0.02, 0.3, h)) * (1.0 - c);   // fades in from h=0, or the glow steps at the horizon

    // Stars: sparse, hidden by cloud and cirrus
    vec3 sg = d * 280.;
    float hs = hash3(floor(sg));
    float st = step(0.985, hs) * smoothstep(0.2, 0.0, length(fract(sg) - 0.5)) * (0.45 + 0.55 * fract(hs * 37.0));
    col += vec3(0.85, 0.9, 1.0) * st * 0.7 * uStars * smoothstep(0.04, 0.3, h) * (1.0 - c) * (1.0 - cirrusMask);

    float moonOn = night * smoothstep(0.05, 0.2, uSunDir.y);
    float md = smoothstep(0.99962, 0.99972, sd) * moonOn * (1.0 - c);
    col = mix(col, vec3(0.9, 0.92, 1.0), md);
    col += vec3(0.5, 0.56, 0.75) * pow(sd, 300.0) * 0.25 * moonOn * (1.0 - c);
  }
  gl_FragColor = vec4(col, 1.0);
  // no-ops when rendering to the desktop composer's linear target; needed when drawing straight to the screen (mobile)
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/**
 * V8: tileable value noise baked once at startup. Channels hold four octaves (4, 8, 16, 32 cells per
 * tile) so the cloud shader reads a full fbm with one texture fetch. Mipmapped, so distant clouds
 * blur into the horizon haze instead of shimmering.
 */
function bakeCloudNoise(size = 256): DataTexture {
  const cells = [4, 8, 16, 32];
  const data = new Uint8Array(size * size * 4);
  const lattice = (ch: number, i: number, j: number, n: number) => {
    let h = Math.imul(((i % n) + n) % n, 374761393) ^ Math.imul(((j % n) + n) % n, 668265263) ^ Math.imul(ch + 1, 2246822519);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
  for (let ch = 0; ch < 4; ch++) {
    const n = cells[ch];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = (x / size) * n, v = (y / size) * n;
        const i0 = Math.floor(u), j0 = Math.floor(v);
        const fu = u - i0, fv = v - j0;
        const su = fu * fu * (3 - 2 * fu), sv = fv * fv * (3 - 2 * fv);
        const a = lattice(ch, i0, j0, n), b = lattice(ch, i0 + 1, j0, n);
        const c = lattice(ch, i0, j0 + 1, n), d = lattice(ch, i0 + 1, j0 + 1, n);
        const val = (a + (b - a) * su) + ((c + (d - c) * su) - (a + (b - a) * su)) * sv;
        data[(y * size + x) * 4 + ch] = Math.round(val * 255);
      }
    }
  }
  const tex = new DataTexture(data, size, size, RGBAFormat);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export class Sky {
  readonly material: ShaderMaterial;
  readonly mesh: Mesh;
  readonly envMesh: Mesh;
  private sun = new Vector3();

  constructor(octaves: number) {
    // V8 cumulus replaces the V7 fragment when on; -cumulus falls back to the V7 path (CLOUDS_V7) and none to V5
    const v8 = fx('cumulus');
    this.material = new ShaderMaterial({
      vertexShader: vert,
      fragmentShader: v8 ? frag8 : frag,
      defines: {
        OCT: octaves,
        ...(fx('halo') ? { SOFT_HALO: '' } : {}),
        ...(fx('softsky') ? { SOFT_SKY: '' } : {}),
        // V7 clouds: the whole V7 fragment main sits behind this define; without it the V5/V6 path compiles unchanged
        ...(fx('clouds') ? { CLOUDS_V7: '' } : {}),
      },
      side: BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
      toneMapped: true,
      uniforms: {
        uSunDir: { value: new Vector3(0, 1, 0) },
        uZenith: { value: new Color() }, uHorizon: { value: new Color() }, uHaze: { value: new Color() },
        uCloudLit: { value: new Color() }, uCloudShade: { value: new Color() }, uSunColor: { value: new Color() },
        uCover: { value: 0.5 }, uStars: { value: 0 }, uTime: { value: 0 }, uDisc: { value: 1 },
        uCirrusCover: { value: 0.6 },  // H4: default cirrus coverage
        uNoise: { value: v8 ? bakeCloudNoise() : null },  // V8 baked cloud noise
        uCam: { value: new Vector3() },                   // V8: camera position, for layer parallax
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

  tick(time: number) {
    this.material.uniforms.uTime.value = time;
    // the sky sphere is centred on the camera (main.ts), so its position is the camera's world position
    this.material.uniforms.uCam.value.copy(this.mesh.position);
  }

  /**
   * H4: Get the current wind time for cloud shadow synchronization.
   */
  getWindTime(): number { return this.material.uniforms.uTime.value; }
}
