/**
 * `fx('glazing')`: per-pane glass and a deeper room behind it. GLSL fragments spliced into the
 * glass shader in tower.ts; they use its locals (cvPane, cvFl, cvLv, cvLu, cvLines, cvSpan,
 * cvBlind) and add no geometry, textures or draw calls. All finishes are illustrative.
 */
export const GLAZING_DECL = /* glsl */ `
uniform vec3 uSunW; uniform float uGold; uniform float uInteriorDetail;
vec3 cvTint; float cvSlat; float cvShade;`;

export const GLAZING_MAP = (F2F: string) => /* glsl */ `
{
  float px = max(fwidth(cvArc), fwidth(vWPos.y));      // metres per pixel: fade fine detail before it shimmers
  float fine = 1.0 - smoothstep(0.05, 0.2, px);
  // coating batches and replaced units: cool blue, neutral silver, green, and a few bronze-grey panes
  float a = h21(vec2(cvPane + 57.0, cvFl + 3.0)), b = h21(vec2(cvPane + 5.0, cvFl + 71.0));
  cvTint = vec3(1.0);
  cvTint = mix(cvTint, vec3(0.78, 0.9, 1.08), step(0.55, a));
  cvTint = mix(cvTint, vec3(0.84, 1.02, 0.95), step(0.82, a));
  cvTint = mix(cvTint, vec3(1.08, 0.98, 0.86), step(0.94, a));
  cvTint *= 0.74 + 0.42 * b;
  // venetian slats on drawn blinds
  cvSlat = mix(0.5, smoothstep(0.25, 0.75, abs(fract(cvLv / 0.11) - 0.5) * 2.0), fine);
  diffuseColor.rgb *= 1.0 - cvBlind * (cvSlat - 0.5) * 0.35;
  // the slab edge seen through the shadow box: a paler concrete line at each floor
  float slab = (1.0 - smoothstep(0.05, 0.07, abs(cvLv - 0.34))) * cvSpan * (1.0 - cvLines);
  float slabWide = gridLine(vWPos.y - 0.9 - 0.34, ${F2F}, 0.11) * cvSpan;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.17, 0.165, 0.155), max(slab, slabWide) * 0.75);
  // mullion and transom caps project about 12 cm: they shade a strip on the side away from the sun
  vec3 n = normalize(vec3(vWNor.x, 0.0, vWNor.z) + vec3(1e-4));
  vec3 t = normalize(cross(n, vec3(0.0, 1.0, 0.0)));
  float sn = dot(uSunW, n);
  cvShade = 0.0;
  if (sn > 0.04 && uSunW.y > 0.0) {
    float ox = clamp(0.12 * dot(uSunW, t) / sn, -0.45, 0.45);
    float oy = clamp(0.16 * uSunW.y / sn, 0.0, 0.7);
    cvShade = clamp(gridLine(cvArc + ox, 1.45, 0.04) + gridLine(vWPos.y + oy - 0.9, ${F2F}, 0.07), 0.0, 1.0)
            * (1.0 - cvLines) * (1.0 - smoothstep(0.25, 0.6, px));
  }
  diffuseColor.rgb *= 1.0 - 0.6 * cvShade;
}`;

/** After lights_physical_fragment: the reflection itself varies pane by pane and warms or cools at golden hour. */
export const GLAZING_REFLECT = /* glsl */ `
{
  vec3 n = normalize(vec3(vWNor.x, 0.0, vWNor.z) + vec3(1e-4));
  float facing = smoothstep(-0.25, 0.65, dot(normalize(vec3(uSunW.x, 0.0, uSunW.z) + vec3(1e-4)), n));
  // low sun: sunward panes turn gold, the rest fall to deep blue-grey instead of a pale lilac
  cvTint *= mix(vec3(1.0), mix(vec3(0.42, 0.52, 0.7), vec3(1.05, 0.76, 0.44), facing), uGold);
  material.specularColor *= mix(vec3(1.0), cvTint, 1.0 - cvLines);
  material.specularF90 *= 1.0 - 0.5 * cvShade;
}`;

/** Replaces the flat room colour: ceiling grid and light strips, columns, partitions and daylight that falls off with depth. */
export const GLAZING_ROOM = /* glsl */ `
  if (abs(vWNor.y) < 0.9) {   // slab-top and soffit faces have no room behind them; their ray maths is undefined
    float dep = max(t * dz, 0.0);                        // metres behind the glass; a near-zero ray component can make t negative
    vec3 hp = p0 + vec3(dx, dy, dz) * t;
    float fineR = 1.0 - smoothstep(0.06, 0.25, max(fwidth(cvArc), fwidth(vWPos.y)));
    float ceil_ = (t == ty && dy > 0.0) ? 1.0 : 0.0, floor_ = (t == ty && dy <= 0.0) ? 1.0 : 0.0, back = t == tz ? 1.0 : 0.0;
    float dayK = (1.0 - uGlow) * (1.3 + 2.2 * uInteriorMix);
    // offices keep lights on by day: about half the bays show their ceiling strips
    float dayOn = step(0.5, h21(vec2(cvBay + 3.0, cvFl * 1.7))) * (1.0 - uGlow);
    vec3 alb = vec3(0.5, 0.49, 0.47);
    float e = 0.1;
    
    // Quality-tier branching: detailed interior for desktop (uInteriorDetail > 0.5), simplified for mobile
    if (uInteriorDetail > 0.5) {
      // Desktop: full detailed interior
      if (ceil_ > 0.5) {
        // Enhanced ceiling: visible grid tiles, lighting tracks, and service runs
        float grid = max(1.0 - smoothstep(0.02, 0.05, abs(fract(hp.x / 1.2) - 0.5) * 1.2), 1.0 - smoothstep(0.02, 0.05, abs(fract(hp.z / 1.2) - 0.5) * 1.2));
        float strip = (1.0 - smoothstep(0.07, 0.1, abs(fract(hp.z / 2.4) - 0.5) * 2.4)) * fineR;
        // Service runs - darker bands perpendicular to strips
        float service = (1.0 - smoothstep(0.05, 0.08, abs(fract(hp.x / 4.8) - 0.5) * 4.8)) * fineR * 0.3;
        alb = vec3(0.72) * (1.0 - 0.3 * grid * fineR - 0.15 * service);
        e = 0.3 * exp(-dep * 0.28);
        room += lc * strip * (lights * 1.1 + 0.16 * dayK + 0.55 * dayOn * exp(-dep * 0.12));
      } else if (floor_ > 0.5) {
        // Enhanced floor: subtle tile pattern and variation
        float tile = max(1.0 - smoothstep(0.015, 0.025, abs(fract(hp.x / 0.6) - 0.5) * 0.6), 1.0 - smoothstep(0.015, 0.025, abs(fract(hp.z / 0.6) - 0.5) * 0.6));
        alb = vec3(0.16, 0.17, 0.2) * (1.0 - 0.08 * tile * fineR);
        e = 0.34 * exp(-dep * 0.35);
      } else if (back > 0.5) {
        float unit = floor((hp.x + cvBay * 4.35) / 1.45);
        float door = step(0.72, h21(vec2(unit, cvFl))) * step(hp.y, 2.4);
        
        // Enhanced furniture: desks at varied depths - use deskDepth for depth-varied desk rendering
        float deskDepth = 2.0 + 2.0 * h21(vec2(unit + 2.0, cvFl + 1.0));
        float deskVisible = step(dep, deskDepth);  // only show desk if we haven't passed its depth
        float desk = deskVisible * step(hp.y, 0.75 + 0.5 * step(0.5, h21(vec2(unit + 9.0, cvFl)))) * step(0.3, h21(vec2(unit, cvFl + 4.0)));
        
        // Shelving and cabinets against back wall
        float shelf = step(1.2, hp.y) * step(hp.y, 2.0) * step(0.65, h21(vec2(unit + 3.0, cvFl + 2.0)));
        
        // Partition panels between workstations (glass or solid)
        float partUnit = floor((hp.x + cvBay * 4.35) / 2.9);
        float cvPartn = (1.0 - smoothstep(0.03, 0.06, abs(fract((hp.x + cvBay * 4.35) / 2.9) - 0.5) * 2.9)) * step(hp.y, 1.4) * step(0.4, h21(vec2(partUnit, cvFl)));
        
        alb = mix(mix(vec3(0.55, 0.52, 0.47), vec3(0.32, 0.22, 0.14), door), vec3(0.07, 0.075, 0.09), desk * fineR);
        alb = mix(alb, vec3(0.35, 0.33, 0.30), shelf * fineR);
        alb = mix(alb, vec3(0.45, 0.47, 0.52), cvPartn * fineR * 0.4);
        e = 0.11;
      } else {
        // Side walls with subtle variation
        alb = vec3(0.42, 0.42, 0.43);
        e = 0.3 * exp(-dep * 0.3);
      }
      room = room * 0.6 + alb * e * dayK + alb * e * lights * 0.8 * lc;
      
      // Enhanced column rendering: columns at two depths (1.6m and 5m)
      float tc = 1.6 / dz;
      if (tc < t) {
        float cx_ = cvArc + dx * tc;
        float col = 1.0 - smoothstep(0.26, 0.3, abs(mod(cx_, 8.7) - 2.9));
        room = mix(room, vec3(0.5, 0.49, 0.46) * (0.09 * dayK + 0.2 * lights * lc), col);
      }
      
      // Deeper columns (structural grid) visible through open plan
      float tc2 = 5.0 / dz;
      if (tc2 < t) {
        float cx2 = cvArc + dx * tc2;
        float col2 = 1.0 - smoothstep(0.35, 0.4, abs(mod(cx2, 8.7) - 4.35));
        room = mix(room, vec3(0.42, 0.41, 0.40) * (0.06 * dayK + 0.12 * lights * lc), col2 * 0.5);
      }
    } else {
      // Mobile: simplified interior - basic surfaces without detailed patterns
      if (ceil_ > 0.5) {
        alb = vec3(0.68);
        e = 0.28 * exp(-dep * 0.28);
        float strip = (1.0 - smoothstep(0.1, 0.15, abs(fract(hp.z / 2.4) - 0.5) * 2.4));
        room += lc * strip * (lights * 0.9 + 0.12 * dayK);
      } else if (floor_ > 0.5) {
        alb = vec3(0.16, 0.17, 0.2);
        e = 0.32 * exp(-dep * 0.35);
      } else if (back > 0.5) {
        alb = vec3(0.5, 0.48, 0.44);
        e = 0.1;
      } else {
        alb = vec3(0.42, 0.42, 0.43);
        e = 0.28 * exp(-dep * 0.3);
      }
      room = room * 0.6 + alb * e * dayK + alb * e * lights * 0.75 * lc;
    }
    
    // Per-room brightness variation based on occupancy
    float roomBright = 0.85 + 0.3 * h21(vec2(cvBay + 7.0, cvFl + 11.0));
    room *= roomBright;
    
    room *= mix(vec3(1.0), cvTint, 0.35) * (1.0 - 0.45 * cvShade);
  }`;
