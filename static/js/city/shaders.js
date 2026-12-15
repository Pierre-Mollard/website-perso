/*
  The shaders of the city: programs in GLSL (a C-like language) that run on
  the graphics card, for every corner (vertex shaders) and every pixel
  (fragment shaders) of what is drawn. renderer.js compiles them, with a
  few #defines put on top (gl.js programs()): MAX_LIGHTS, BANDS, HEROES, LAMP_ROWS,
  HOME_GRID, HOME_ZERO.

  Colours are computed in "linear light" and can be much brighter than
  white (HDR: a neon tube is 10 times white). The last step (COMPOSITE)
  brings them back to what a screen can show, the way a camera would: the
  brightest parts burn to white and glow around (bloom).
*/

// ---------------------------------------------------------------- shared

const COMMON = `
precision highp float;
precision highp int;

float hash11(float n) { return fract(sin(n * 127.1 + 311.7) * 43758.5453123); }
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
// smooth random values, and several layers of them ("fractal" noise)
float noise2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i), b = hash21(i + vec2(1, 0)), c = hash21(i + vec2(0, 1)), d = hash21(i + vec2(1, 1));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
// x to the 5th (Schlick's fresnel), with multiplications: pow() is two
// transcendental functions on most graphics cards, for every pixel
float pow5(float x) { float x2 = x * x; return x2 * x2 * x; }
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * noise2(p); p = p * 2.03 + 17.0; a *= 0.5; }
  return s;
}
`;

// The lights of the moment (renderer.js picks the MAX_LIGHTS that matter
// most around the camera), and the fog they glow in.
const LIGHTS = `
uniform vec4 uLightPos[MAX_LIGHTS];   // x, y, z, range
uniform vec4 uLightColor[MAX_LIGHTS]; // colour x power (x its state), shadow tile (-1: none)
uniform vec4 uLightDir[MAX_LIGHTS];   // direction, cos of the cone's half angle (-2: all round)
uniform int uLightCount;
uniform vec3 uCamPos;
uniform vec3 uFog;       // density at the ground, 1 / height where it thins out, glow strength
uniform vec3 uFogColor;
uniform vec3 uHaze;      // the far haze: where it starts, where it is thickest, how thick then

// how much fog between the camera and a point t away along rd: the fog
// thins with height (exponentially), so this is its exact integral
float opticalDepth(vec3 ro, vec3 rd, float t) {
  float k = uFog.x * exp(-uFog.y * ro.y);
  float b = uFog.y * rd.y;
  if (abs(b) < 1e-6) return k * t;
  return k * (1.0 - exp(-b * t)) / b;
}

// the glow of each light in the fog along the view ray: light falls off
// as 1 / distance², whose integral along a line is an arctangent. Only
// the FOG_LIGHTS strongest (they come first: renderer.js pickLights): the
// others' glow hardly shows, and this runs for every pixel.
// (fewer at the lowest quality levels: uFogLights, renderer.js LEVELS)
const int FOG_LIGHTS = 8;
const float GLOW_CORE = 200.0;   // a light's glow is no sharper than this: not a ball of light in the air
uniform int uFogLights;
vec3 inscatter(vec3 ro, vec3 rd, float t) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < FOG_LIGHTS; i++) {
    if (i >= uLightCount || i >= uFogLights || i >= MAX_LIGHTS) break;
    vec3 d = uLightPos[i].xyz - ro;
    float tc = dot(d, rd);
    float h = sqrt(max(dot(d, d) - tc * tc, GLOW_CORE * GLOW_CORE));
    // atan(a) + atan(b), as one arctangent: atan2(a + b, 1 - a b), the
    // same angle (this runs for every light of every pixel)
    float a = (t - tc) / h, b = tc / h;
    float along = atan(a + b, 1.0 - a * b) / h;
    float density = uFog.x * exp(-uFog.y * uLightPos[i].y);
    float fade = exp(-uFog.x * 0.6 * clamp(tc, 0.0, t));
    sum += uLightColor[i].rgb * (along * density * fade);
  }
  return sum * uFog.z;
}

// how much the far haze hides at a distance t: nothing near, then the
// city fades into it, out to where it ends
float haze(float t) { return uHaze.z * smoothstep(uHaze.x, uHaze.y, t); }

// The air round the camera is clear: the fog, and the lights' glow in it,
// start CLEAR units away (a little past the fronts of its street). Without it, a
// wall next to the camera was seen through the glow of every strong light
// near it: a grey veil.
const float CLEAR = 1500.0;
// the fog between the camera and a point t away along rd
float fogDepth(vec3 rd, float t) {
  return opticalDepth(uCamPos + rd * CLEAR, rd, max(t - CLEAR, 0.0));
}
// the lights' glow in it
vec3 fogGlow(vec3 rd, float t) {
  return inscatter(uCamPos + rd * CLEAR, rd, max(t - CLEAR, 0.0));
}

vec3 applyFog(vec3 color, vec3 p) {
  vec3 v = p - uCamPos;
  float t = length(v);
  if (t <= CLEAR) return color;
  vec3 rd = v / t;
  float transmit = exp(-fogDepth(rd, t));
  vec3 c = color * transmit + uFogColor * (1.0 - transmit) + fogGlow(rd, t);
  return mix(c, uFogColor * 1.25, haze(t));
}
`;

// ---------------------------------------------------------------- the city

// Each box of the city (generate.js): stretched and moved by its instance
// data. Also used for the shadow maps (uShadowPass: what doesn't cast a
// shadow is moved out of view) and for the depth pre-pass.
//
// The small lights (a glow: a lamp, a neon strip, a light trail; a car's
// lights) are grown by half a pixel on each side: far away they are
// thinner than a pixel, and drawn as they are a pixel either caught one
// (lit in full) or missed it, so they blinked and broke into pieces as
// the camera moved. Grown, every pixel they touch is drawn, and lit by the
// share of it the true box covers (SCENE_FS lightCover): the same light
// in all, spread smoothly. (Up close half a pixel changes nothing: it is
// their edge, smoothed.)
export const SCENE_VS = `
${COMMON}
layout(location = 0) in vec3 aLocal;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec4 iA;
layout(location = 3) in vec4 iB;
layout(location = 4) in vec4 iC;
layout(location = 5) in vec4 iD;
uniform mat4 uViewProj;
uniform float uTime;
uniform bool uShadowPass;
uniform float uPixel;   // a pixel's size at one unit in front of the camera (renderer.js render; 0: nothing grown)
uniform vec4 uEye;      // where the view is from (w 1), or toward (w 0: the moon, far away): the faces turned to it (facing)
out vec3 vWorld;
out vec3 vLocal;
flat out vec3 vNormal;
flat out vec4 vA;
flat out vec4 vB;
flat out vec4 vC;
flat out vec4 vD;
flat out vec3 vMid;     // a small light's middle (its true size: vB.xyz)

// The box's three faces (gl.js unitBox: +x, +y, +z) turned round to the
// side of each axis the eye is on (uEye): the three that can face it. A
// face turned round is mirrored along its axis and along one of its own
// sides too (two mirrors: its corners keep their turning order, so it
// still faces out), which leaves it covering the same square.
// local: a corner (x, z from -0.5 to 0.5, y from 0 to 1), normal: its
// face's; toEye: from the box's middle to the eye, in the box's own axes
// (or the direction to the eye, for an eye at infinity: the moon).
void facing(inout vec3 local, inout vec3 normal, vec3 toEye) {
  vec3 side = vec3(toEye.x < 0.0 ? -1.0 : 1.0, toEye.y < 0.0 ? -1.0 : 1.0, toEye.z < 0.0 ? -1.0 : 1.0);
  float f = dot(normal, side);
  if (f > 0.0) return;
  // mirrored along the face's axis and a side of it: x with z, y with x, z with x
  vec3 mirror = normal + (normal.x > 0.5 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0));
  vec3 q = vec3(local.x, local.y - 0.5, local.z) * (1.0 - 2.0 * mirror);
  local = vec3(q.x, q.y + 0.5, q.z);
  normal = -normal;
}

void main() {
  float kind = iA.w;
  vec3 p;
  vec3 local = aLocal;
  vec3 n = aNormal;
  if (kind == 6.0) {
    // a CV panel (shadows only): turned by its yaw around its middle
    float c = cos(iD.x), s = sin(iD.x);
    vec3 mid = iA.xyz + vec3(0.0, iB.y * 0.5, 0.0);
    vec3 e = uEye.xyz - mid * uEye.w;
    facing(local, n, vec3(c * e.x - s * e.z, e.y, s * e.x + c * e.z));
    vec3 q = local * iB.xyz;
    p = iA.xyz + vec3(c * q.x + s * q.z, q.y, -s * q.x + c * q.z);
    n = vec3(c * n.x + s * n.z, n.y, -s * n.x + c * n.z);
    vMid = iA.xyz;
  } else {
    vec3 base = iA.xyz;
    if (kind == 5.0) {
      // a car: moves along x (iD.x = 0) or z (1), back to start at the end
      // of its run; an elevator's cab (2): up then down its shaft
      if (iD.x > 1.5) {
        base.y += abs(mod(uTime * iD.y + iD.w, 2.0 * iD.z) - iD.z);
      } else {
        float off = mod(uTime * iD.y + iD.w, iD.z) - iD.z * 0.5;
        if (iD.x < 0.5) base.x += off; else base.z += off;
      }
    }
    vec3 size = iB.xyz;
    vMid = base + vec3(0.0, size.y * 0.5, 0.0);
    // a small light (a glow; a car's lights, not its body): half a pixel
    // more on each side, a pixel at its distance (clip w: its depth)
    if (kind == 2.0 || (kind == 5.0 && iC.w >= 0.0)) {
      size += uPixel * max((uViewProj * vec4(vMid, 1.0)).w, 1.0);
      base.y = vMid.y - size.y * 0.5;
    }
    facing(local, n, uEye.xyz - vMid * uEye.w);
    p = base + local * size;
  }
  vWorld = p;
  vLocal = local;
  vNormal = n;
  vA = iA; vB = iB; vC = iC; vD = iD;
  gl_Position = uViewProj * vec4(p, 1.0);
  // lights, signs, screens and flying cars cast no shadow (a sign would hide its own light)
  if (uShadowPass && (kind == 2.0 || kind == 3.0 || kind == 5.0 || kind == 7.0)) gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
}
`;

// depth only (shadow maps, pre-pass): no colour
export const DEPTH_FS = `
precision highp float;
out vec4 outColor;
void main() { outColor = vec4(0.0); }
`;

export const SCENE_FS = `
${COMMON}
precision highp sampler2DShadow;
${LIGHTS}
in vec3 vWorld;
in vec3 vLocal;
flat in vec3 vNormal;
flat in vec4 vA;
flat in vec4 vB;
flat in vec4 vC;
flat in vec4 vD;
flat in vec3 vMid;
uniform float uTime;
uniform mat4 uSpotVP[HEROES];
uniform sampler2DShadow uSpotShadow;
uniform vec2 uSpotTiles;
uniform mat4 uMoonVP;
uniform sampler2DShadow uMoonShadow;
uniform vec3 uMoonDir;
uniform vec3 uMoonColor;
uniform vec3 uAmbient;
uniform vec3 uWindowWarm;
uniform vec3 uWindowCool;
uniform sampler2D uAtlas;
uniform sampler2D uStates;
// The blackout (renderer.js setPower): the power cut, or back, in a wave
// from where the camera was; uGrid: (x, z) of it, s since the switch,
// 1 back on / 0 cut; uGridPrev: the switch before (its x, z, s from it
// to the last one, 1 / 0; -1: none). uGridCalm: 1, no flicker.
uniform vec4 uGrid;
uniform vec4 uGridPrev;
uniform float uGridCalm;
uniform float uEncode;
// the drive-ins' pictures (renderer.js films): the stills, 2 x 3 slots of
// 16:9 (sRGB), and the video playing (its slot: uLiveSlot, -1 none; its
// shape: uLiveAspect, width / height)
uniform sampler2D uFilms;
uniform sampler2D uFilmLive;
uniform float uLiveSlot;
uniform float uLiveAspect;
uniform vec3 uZenith;     // the sky overhead (glass mirrors it)
uniform vec4 uLampRow[LAMP_ROWS];   // the rows of street lamps (generate.js lampRow): along z (0) or x (1), their line across, the first's place, the step
uniform vec2 uLampCount[LAMP_ROWS]; // how many in the row, the first's state
uniform int uLampRows;
uniform vec2 uLampHead;   // the lamps' height, the reach of their light
uniform vec3 uLampColor;  // their colour x power
// One bit per light. The intersection of the bands along x, y and z
// gives a short list even on the ground, which spans the whole city.
uniform uvec3 uLightBands[BANDS];
uniform vec4 uBandGrid;   // origin, bands per world unit (renderer.js)
out vec4 outColor;

// the state of a sign, a lamp... (renderer.js): 0 off .. 1 on; index 0: always on
// (the same as renderer.js gridAt: keep them alike) how lit a thing at
// distance d from where switch g was, since s seconds, jitter in 0..1
const float GRID_SPEED = 2600.0;   // units a second
const float GRID_MAX = 6.0;        // s: the farthest, at the latest
float gridAt(vec4 g, float since, float d, float jitter) {
  float x = since - min(d / GRID_SPEED, GRID_MAX) - jitter * 0.5;
  float flick = uGridCalm > 0.5 ? 1.0 : step(0.5, hash11(floor(x * 14.0) + jitter * 71.0));
  if (g.w > 0.5) return x < 0.0 ? 0.0 : x < 0.7 ? mix(0.05, 1.0, flick) : 1.0;   // back on: stutters, like a tube starting
  return x < 0.0 ? 1.0 : x < 0.6 ? mix(0.08, 1.0, flick * step(x / 0.6, hash11(floor(x * 14.0) + jitter * 13.0))) : 0.0;   // cut: flickers, dies
}
float gridLevel(vec2 p, float jitter) {
  if (uGrid.z >= GRID_MAX + 1.2) return uGrid.w;
  float now = gridAt(uGrid, uGrid.z, distance(p, uGrid.xy), jitter);
  if (uGridPrev.w < -0.5) return uGrid.w > 0.5 ? 1.0 : now;
  float then = gridAt(uGridPrev, uGridPrev.z, distance(p, uGridPrev.xy), jitter);
  return uGrid.w > 0.5 ? max(now, then) : min(now, then);
}

// (state 0: what has no state of its own, always on but for a blackout:
// renderer.js updateStates keeps it at the power near the camera)
float stateOf(float index) {
  int k = int(index + 0.5);
  return texelFetch(uStates, ivec2(k % 256, k / 256), 0).r;
}

// Shadows: the depth seen from the light, stored in a texture beforehand;
// a point farther than that is in the shadow. 4 samples, each already
// smoothed by the graphics card, soften the edge.
float shadowLookup(sampler2DShadow map, vec2 uv, float depth, vec2 spread) {
  float s = texture(map, vec3(uv + vec2(-0.6, -0.6) * spread, depth));
  s += texture(map, vec3(uv + vec2(0.6, -0.6) * spread, depth));
  s += texture(map, vec3(uv + vec2(-0.6, 0.6) * spread, depth));
  s += texture(map, vec3(uv + vec2(0.6, 0.6) * spread, depth));
  return s * 0.25;
}

float spotShadow(int tile, vec3 p, vec3 n) {
  vec4 c = uSpotVP[tile] * vec4(p + n * 5.0, 1.0);
  if (c.w <= 0.0) return 0.0;
  vec3 q = c.xyz / c.w * 0.5 + 0.5;
  if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0 || q.z > 1.0) return 1.0;
  int cols = int(uSpotTiles.x);
  vec2 origin = vec2(float(tile % cols), float(tile / cols));
  vec2 uv = (origin + clamp(q.xy, 0.002, 0.998)) / uSpotTiles;
  return shadowLookup(uSpotShadow, uv, q.z - 0.0004, 1.2 / vec2(textureSize(uSpotShadow, 0)));
}

float moonShadow(vec3 p, vec3 n) {
  vec4 c = uMoonVP * vec4(p + n * 8.0, 1.0);
  vec3 q = c.xyz * 0.5 + 0.5;
  if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) return 1.0;
  return shadowLookup(uMoonShadow, q.xy, q.z - 0.0008, 1.0 / vec2(textureSize(uMoonShadow, 0)));
}

// The light one light sends from a surface to the camera. pos, color (x
// its power), dir (where it points; w: the cos of its cone's half angle,
// -2: all round), range, tile (its shadow map, -1: none). spec, gloss: how
// shiny (wet streets, glass); wet: the long reflections of lights in a
// wet street; r, across: the view mirrored, and sideways to it.
vec3 lightOne(vec3 p, vec3 n, vec3 v, vec3 r, vec3 across, vec3 albedo, float spec, float gloss, float wet,
              vec3 pos, vec3 color, vec4 dir, float range, float tile) {
  vec3 l = pos - p;
  float d2 = dot(l, l);
  if (d2 > range * range || (wet == 0.0 && dot(n, l) <= 0.0)) return vec3(0.0);
  float d = sqrt(d2);
  l /= d;
  float q = d2 / (range * range);   // (d / range)², squared again: its 4th power, without pow()
  float window = clamp(1.0 - q * q, 0.0, 1.0);
  float att = window * window / (d2 + 3600.0);
  if (dir.w > -1.5) att *= smoothstep(dir.w, dir.w + 0.3, dot(-l, dir.xyz));
  if (att <= 0.0) return vec3(0.0);
  if (tile >= 0.0) att *= spotShadow(int(tile), p, n);
  vec3 radiance = color * att;
  float ndl = max(dot(n, l), 0.0);
  vec3 h = normalize(l + v);
  float highlight = pow(max(dot(n, h), 0.0), gloss) * spec * (gloss + 8.0) * 0.04;
  vec3 c = radiance * (albedo + highlight) * ndl;
  if (wet > 0.0) {
    // a wet street mirrors each light as a streak stretched toward the
    // camera: narrow sideways, long up and down
    vec3 off = l - r;
    float side = dot(off, across);
    float streak = exp(-side * side / (0.0012 + 0.006 * (1.0 - wet)) - off.y * off.y / 0.09);
    c += radiance * streak * wet * 9.0;
  }
  return c;
}

vec3 acrossOf(vec3 r) {
  return normalize(cross(vec3(0.0, 1.0, 0.0), normalize(vec3(r.x, 0.0, r.z) + vec3(1e-4, 0.0, 0.0))));
}

// The light a surface sends to the camera: a little of the sky everywhere
// (darker near the ground: corners and streets get less), the moon, and
// each light of the moment.
vec3 shade(vec3 p, vec3 n, vec3 v, vec3 albedo, float spec, float gloss, float wet) {
  float ao = mix(0.35, 1.0, smoothstep(0.0, 600.0, p.y));
  vec3 color = albedo * uAmbient * (0.65 + 0.35 * n.y) * ao;
  float moon = max(dot(n, uMoonDir), 0.0);
  if (moon > 0.0) color += albedo * uMoonColor * moon * moonShadow(p, n);

  vec3 r = reflect(-v, n);
  // (sideways to the mirrored view: only a wet street's streaks need it, lightOne)
  vec3 across = wet > 0.0 ? acrossOf(r) : vec3(0.0);
  ivec3 band = ivec3(clamp((p - uBandGrid.xyz) * uBandGrid.w, 0.0, float(BANDS - 1)));
  uint mask = uLightBands[band.x].x & uLightBands[band.y].y & uLightBands[band.z].z;
  for (int i = 0; mask != 0u; i++, mask >>= 1u) {
    if ((mask & 1u) == 0u) continue;
    color += lightOne(p, n, v, r, across, albedo, spec, gloss, wet,
                      uLightPos[i].xyz, uLightColor[i].rgb, uLightDir[i], uLightPos[i].w, uLightColor[i].w);
  }
  return color;
}

// The street lamps' light on the streets of the way: the lamps are in
// rows, so the few near a point are found from where it is along the row.
// All of them light the street, as far as it can be seen (they aren't
// among the lights of the moment); each with its state, so a broken one
// flickers here too.
vec3 lampLight(vec3 p, vec3 n, vec3 v, vec3 albedo, float spec, float gloss, float wet) {
  vec3 r = reflect(-v, n);
  // (sideways to the mirrored view: only a wet street's streaks need it, lightOne)
  vec3 across = wet > 0.0 ? acrossOf(r) : vec3(0.0);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < LAMP_ROWS; i++) {
    if (i >= uLampRows) break;
    vec4 row = uLampRow[i];
    bool alongX = row.x > 0.5;
    if (abs((alongX ? p.z : p.x) - row.y) > uLampHead.y) continue;
    float k0 = floor(((alongX ? p.x : p.z) - row.z) / row.w);
    for (int j = -1; j <= 2; j++) {
      float k = k0 + float(j);
      if (k < 0.0 || k >= uLampCount[i].x) continue;
      float level = stateOf(uLampCount[i].y + k);
      if (level < 0.01) continue;
      float a = row.z + k * row.w;
      vec3 pos = alongX ? vec3(a, uLampHead.x, row.y) : vec3(row.y, uLampHead.x, a);
      sum += lightOne(p, n, v, r, across, albedo, spec, gloss, wet, pos, uLampColor * level, vec4(0.0, -1.0, 0.0, 0.35), uLampHead.y, -1.0);
    }
  }
  return sum;
}

// the sky mirrored in a direction r (glass): below the horizon, the haze
vec3 skyReflect(vec3 r) {
  vec3 sky = mix(uFogColor * 1.4, uZenith, smoothstep(0.0, 0.6, max(r.y, 0.0)));
  return mix(uFogColor * 0.6, sky, smoothstep(-0.12, 0.06, r.y));
}

// The room behind a lit window, seen through it ("interior mapping"): a
// box as big as the window's cell (size: its width and height), depth
// deep, lit by light. f: where in the cell (0..1); rd: the view's
// direction in the room (x along the front, y up, z into the building).
// Its ceiling lit, brightest under a lamp in the middle; its back wall,
// furniture against it, a poster in some; its floor dim.
vec3 room(vec2 f, vec3 rd, vec2 size, float depth, vec3 light, float rnd) {
  vec3 box = vec3(size, depth);
  vec3 o = vec3(f * size, 0.0);
  vec3 dist = mix(o, box - o, step(0.0, rd));
  vec3 tt = dist / max(abs(rd), vec3(1e-4));
  float t = min(tt.x, min(tt.y, tt.z));
  vec3 h = clamp((o + rd * t) / box, 0.0, 1.0);
  vec3 c;
  if (t == tt.z) {
    float col = floor(h.x * 3.0);
    float furniture = step(h.y, 0.22 + 0.2 * hash11(col + rnd * 13.0)) * step(0.35, hash11(col * 1.7 + rnd * 7.0));
    float poster = step(abs(h.x - 0.3 - 0.4 * rnd), 0.12) * step(abs(h.y - 0.6), 0.12) * step(0.5, rnd);
    c = light * (0.6 + 0.2 * rnd) * (1.0 - 0.8 * furniture) * (1.0 + 0.6 * poster);
  } else if (t == tt.y) {
    c = rd.y > 0.0 ? light * (1.1 + 0.8 * smoothstep(0.3, 0.0, length(h.xz - vec2(0.5, 0.45))))
                   : light * 0.2;
  } else {
    c = light * 0.42;
  }
  return c * mix(1.0, 0.55, h.z);
}

// ---- the kinds of boxes (generate.js KIND)

// How much of a pixel (w wide, at x) lies between lo and hi: a step up at
// lo and down at hi, smoothed over one pixel (step() is all or nothing:
// its edges crawl when the camera moves)
float band(float x, float lo, float hi, float w) {
  return clamp((min(x + 0.5 * w, hi) - max(x - 0.5 * w, lo)) / max(w, 1e-5), 0.0, 1.0);
}

// How much of the pixel at p a small light covers (its box grown by half a
// pixel, SCENE_VS): along each way on its face, the share of the pixel's
// width (half of it: h, from the change of p to the next pixel) inside the
// true box (vMid, vB.xyz). Summed over its pixels, the light of the true
// box, whatever falls where.
float lightCover(vec3 p, vec3 n, vec3 h) {
  vec3 d = p - vMid, s = vB.xyz * 0.5;
  vec3 c = clamp((min(d + h, s) - max(d - h, -s)) / (2.0 * h), 0.0, 1.0);
  // (across the face: no share, it is the face)
  return (abs(n.x) > 0.5 ? 1.0 : c.x) * (abs(n.y) > 0.5 ? 1.0 : c.y) * (abs(n.z) > 0.5 ? 1.0 : c.z);
}

// Describe the surface here and light it once in main(). Some drivers
// used to inline a copy of the entire lighting loop at every material,
// including three copies just for the different kinds of LED screen.
struct Surface {
  vec3 albedo;
  float spec;
  float gloss;
  float wet;
  vec3 emit;
};

Surface building(vec3 p, vec3 n, vec3 v) {
  vec3 albedo = vC.rgb;
  float style = mod(vC.w, 8.0);   // generate.js facade(): 0 grid .. 6 glass tower
  float shopCode = floor(vC.w / 8.0);   // its face with shops (generate.js mass)
  // (lit, warmth: 0..1, plus the way to the building's place, format.js HOME_GRID)
  vec2 steps = floor(vD.zw * 0.5);
  float floorH = vD.x, colW = vD.y, lit = vD.z - 2.0 * steps.x, warmth = vD.w - 2.0 * steps.y;
  // the blackout: the whole building at once, all its fronts, floors and
  // boxes (one place, one moment, one flicker)
  vec2 home = floor(vMid.xz / HOME_GRID + steps - HOME_ZERO + 0.5) * HOME_GRID;
  float power = gridLevel(home, fract(vB.w * 0.37));
  vec3 emit = vec3(0.0);
  float spec = 0.03, gloss = 12.0;

  if (n.y > 0.5) {
    // a roof: gravel in patches, the seams of its membrane
    vec2 seam = abs(fract(p.xz / 240.0) - 0.5);
    albedo *= (0.75 + 0.5 * noise2(p.xz / 70.0)) * (0.85 + 0.3 * noise2(p.xz / 900.0 + 3.0)) * (1.0 - 0.25 * step(0.48, max(seam.x, seam.y)));
  } else if (n.y < -0.5) {
    albedo *= 0.4;
  } else {
    // a front: u along it, floors up it
    float u = abs(n.x) > 0.5 ? p.z * sign(n.x) : -p.x * sign(n.z);
    float face = abs(n.x) > 0.5 ? (n.x > 0.0 ? 1.0 : 2.0) : (n.z > 0.0 ? 3.0 : 4.0);
    float seed = vB.w + face * 17.0;
    vec2 g = vec2(u / colW, p.y / floorH);
    vec2 cell = floor(g);
    vec2 f = fract(g);
    // weathering: darker streaks running down
    albedo *= 0.7 + 0.6 * noise2(vec2(u / 260.0 + seed, p.y / 1400.0));

    bool tower = style > 5.5;
    // a pixel's size here, in windows (across, up): the windows' edges
    // smoothed over it (band)
    vec2 fw = fwidth(g);
    float glass;
    vec2 key = cell;  // what is lit together
    if (style < 0.5 || (style > 3.5 && style < 4.5)) glass = band(f.x, 0.17, 0.83, fw.x) * band(f.y, 0.24, 0.86, fw.y);
    else if (style < 1.5) glass = band(f.y, 0.1, 0.94, fw.y);          // bands of glass
    else if (style < 2.5) glass = band(f.x, 0.44, 0.56, fw.x) * band(f.y, 0.18, 0.82, fw.y);  // slits
    else if (style < 3.5) {
      // strips of light up the front, lit in runs of a dozen floors
      glass = band(f.x, 0.42, 0.58, fw.x);
      key = vec2(cell.x, floor(cell.y / 12.0));
    }
    else if (style < 5.5) glass = band(f.x, 0.25, 0.75, fw.x) * band(f.y, 0.32, 0.8, fw.y);  // small, dense
    else glass = band(f.x, 0.035, 1.035, fw.x) * band(f.y, 0.05, 1.05, fw.y);  // a glass tower: all glass, thin mullions (the next cell's, past 1)
    glass *= band(p.y, 220.0, 1e9, fwidth(p.y));  // no windows at street level (doors, walls)

    // which windows are lit: some at random, and whole floors (offices)
    float rc = hash21(key + seed);
    float rf = hash21(vec2(cell.y, seed * 3.1));
    float isLit = min(1.0, step(rc, lit) + step(0.93, rf) * step(rc, 0.8) * step(style, 2.5));
    float tone = hash21(cell + seed + 7.0);
    vec3 inside = mix(uWindowWarm, uWindowCool, clamp(warmth + (tone - 0.5) * 0.5, 0.0, 1.0));
    if (style > 2.5 && style < 3.5) inside = mix(uWindowCool, vec3(0.6, 0.9, 1.0), tone) * 1.8;
    if (style > 3.5 && style < 4.5) {
      // lit in neon colours: magenta, cyan, amber or violet, one per building
      float pickT = floor(hash11(seed) * 4.0);
      vec3 neonTint = pickT < 1.0 ? vec3(1.0, 0.3, 0.7) : pickT < 2.0 ? vec3(0.3, 0.9, 1.0) : pickT < 3.0 ? vec3(1.0, 0.6, 0.25) : vec3(0.65, 0.45, 1.0);
      inside = mix(neonTint, inside, 0.3 + 0.3 * tone);
    }
    float bright = mix(0.2, 0.9, hash21(cell + seed + 3.0));
    float blind = step(hash21(cell + seed + 11.0), 0.3) * band(f.y, -1.0, mix(0.35, 0.7, tone), fw.y);
    vec3 window = inside * bright * (0.65 + 0.55 * f.y) * (1.0 - 0.8 * blind);

    // far away a window is smaller than a pixel: draw the average instead,
    // or the front would shimmer when the camera moves
    float detail = 1.0 - smoothstep(0.3, 0.75, max(fw.x, fw.y));
    // near enough, a lit window shows the room behind it (not the slits
    // and strips: no room behind those)
    if (detail > 0.01 && isLit * glass > 0.01 && (style < 1.5 || style > 3.5)) {
      vec3 tangent = abs(n.x) > 0.5 ? vec3(0.0, 0.0, sign(n.x)) : vec3(-sign(n.z), 0.0, 0.0);
      vec3 rd = vec3(-dot(v, tangent), -v.y, dot(v, n));
      window = room(f, rd, vec2(colW, floorH), colW * 1.4, inside * bright, rc) * (1.0 - 0.8 * blind);
    }
    if (tower) window *= 0.55;  // seen through tinted glass
    // a television's blue light in a few
    if (hash21(cell + seed + 23.0) > 0.988) window = vec3(0.4, 0.6, 1.1) * (0.5 + 0.7 * hash11(floor(uTime * 5.0) + rc * 91.0));

    float share = style < 0.5 ? 0.4 : style < 1.5 ? 0.84 : style < 2.5 ? 0.08 : style < 3.5 ? 0.3 : style < 4.5 ? 0.4 : style < 5.5 ? 0.25 : 0.9;
    vec3 average = (style > 2.5 && style < 4.5 ? inside : mix(uWindowWarm, uWindowCool, warmth)) * 0.6 * lit * share * step(220.0, p.y) * (tower ? 0.55 : 1.0);
    emit = mix(average, isLit * window * glass, detail) * power;

    // glass mirrors the sky, more at a grazing view: a glass tower most
    float fresnel = 0.04 + 0.96 * pow5(1.0 - max(dot(n, v), 0.0));
    float mirror = tower ? 1.0 : (style > 0.5 && style < 1.5) ? 0.6 : 0.3;
    emit += skyReflect(reflect(-v, n)) * fresnel * mirror * mix(share, glass, detail) * step(220.0, p.y);

    float g2 = glass * detail;
    albedo = mix(albedo, albedo * 0.3, g2);
    spec = tower ? 1.0 : mix(0.03, 0.6, g2);
    gloss = tower ? 220.0 : mix(12.0, 160.0, g2);
    // a ledge at each floor (a balcony on the dense blocks)
    if (!tower) albedo *= 1.0 + (style > 4.5 ? 1.4 : 0.7) * (1.0 - step(style > 4.5 ? 0.12 : 0.06, f.y)) * detail;
    // an air conditioner under some windows, on the homes
    if (style < 0.5 || (style > 4.5 && style < 5.5)) {
      float ac = step(0.7, f.x) * step(f.x, 0.92) * step(0.03, f.y) * step(f.y, 0.19) * step(hash21(cell + seed + 31.0), 0.35);
      albedo = mix(albedo, vec3(0.1, 0.1, 0.105), ac * detail);
    }

    // shop windows on the ground floor of its face on a street
    bool shopFace = shopCode < 0.5 ? false : shopCode < 1.5 ? n.x < -0.5 : shopCode < 2.5 ? n.x > 0.5 : shopCode < 3.5 ? n.z < -0.5 : n.z > 0.5;
    if (shopFace && p.y < 250.0) {
      float shop = band(p.y, 25.0, 235.0, fwidth(p.y));
      float alongShops = abs(n.x) > 0.5 ? p.z : p.x;
      float unit = floor(alongShops / 430.0);
      float fz = fract(alongShops / 430.0);
      float frame = band(fz, 0.04, 0.96, fwidth(alongShops / 430.0));
      float open = step(hash21(vec2(unit, seed)), 0.62);
      vec3 shopLight = mix(uWindowWarm, uWindowCool, hash21(vec2(unit, seed + 5.0))) * 2.2;
      emit = shop * frame * open * shopLight * (0.55 + 0.45 * smoothstep(25.0, 235.0, p.y)) * power;
      // closed: a ribbed shutter
      vec3 shutter = vec3(0.05) * (0.6 + 0.4 * step(0.5, fract(p.y / 14.0)));
      albedo = mix(albedo, shutter, shop * frame * (1.0 - open));
      spec = mix(spec, 0.6, shop * frame * open);
      gloss = mix(gloss, 200.0, shop * frame * open);
    }
  }
  return Surface(albedo, spec, gloss, 0.0, emit);
}

Surface ground(vec3 p, vec3 n, vec3 v) {
  float type = vD.x;  // 0: a road along z, 1: pavement, 2: a road along x, 3: the rest, 4: a square
  vec3 albedo = vC.rgb;
  float wet = 0.0;
  if (n.y > 0.5) {
    float puddle = smoothstep(0.5, 0.6, fbm(p.xz / 520.0 + vB.w));
    if (type < 0.5 || (type > 1.5 && type < 2.5)) {
      albedo *= 0.7 + 0.6 * noise2(p.xz / 35.0);
      // paint: the dashed middle line, the edges, on a wide road the lines
      // between the lanes, and zebra crossings near the ends of a piece
      bool alongZ = type < 0.5;
      float halfRoad = vD.y;  // half the road's width
      float along = alongZ ? p.z : p.x;
      float across = alongZ ? p.x - vA.x : p.z - vA.z;
      float paint = step(abs(across), 9.0) * step(0.5, fract(along / 380.0));
      paint = max(paint, step(abs(abs(across) - halfRoad + 40.0), 7.0));
      if (halfRoad > 500.0) paint = max(paint, step(abs(abs(across) - halfRoad * 0.375), 6.0) * step(0.55, fract(along / 300.0)));
      if (alongZ) {
        float toEnd = min(vA.z + vB.z * 0.5 - p.z, p.z - (vA.z - vB.z * 0.5));
        paint = max(paint, step(60.0, toEnd) * step(toEnd, 300.0) * step(0.5, fract(p.x / 100.0)) * step(abs(across), halfRoad - 60.0));
      }
      paint *= 0.55 + 0.45 * noise2(p.xz / 18.0);  // worn
      albedo = mix(albedo, vec3(0.3), paint);
      wet = mix(0.4, 1.0, puddle) * (1.0 - 0.6 * paint);
    } else if (type < 1.5) {
      vec2 slab = fract(p.xz / 130.0);
      float joint = min(1.0, step(slab.x, 0.03) + step(slab.y, 0.03));
      albedo *= (1.0 - 0.5 * joint) * (0.8 + 0.4 * hash21(floor(p.xz / 130.0)));
      wet = mix(0.2, 0.85, puddle);
    } else if (type > 3.5) {
      // a square: big slabs, wet
      vec2 slab = fract(p.xz / 260.0);
      float joint = min(1.0, step(slab.x, 0.02) + step(slab.y, 0.02));
      albedo *= (1.0 - 0.4 * joint) * (0.85 + 0.3 * hash21(floor(p.xz / 260.0)));
      wet = mix(0.45, 0.95, puddle);
    } else {
      albedo *= 0.8 + 0.4 * noise2(p.xz / 300.0);
      wet = 0.15 + 0.5 * puddle;
    }
    albedo *= mix(1.0, 0.5, wet);  // wet ground is darker...
  }
  float spec = mix(0.05, 1.0, wet), gloss = mix(16.0, 400.0, wet);
  vec3 extra = vec3(0.0);
  if (type < 2.5 || type > 3.5) extra = lampLight(p, n, v, albedo, spec, gloss, wet);
  // ...and mirrors the sky's haze
  float fresnel = pow5(1.0 - max(dot(n, v), 0.0));
  return Surface(albedo, spec, gloss, wet, extra + uFogColor * wet * (0.12 + 0.8 * fresnel));
}

Surface signBoard(vec3 n) {
  bool thinZ = vB.z < vB.x;  // a blade (seen along z) or flat on a front (seen along x)
  bool face = thinZ ? abs(n.z) > 0.5 : abs(n.x) > 0.5;
  float state = stateOf(vB.w);
  if (!face) return Surface(vec3(0.03), 0.3, 40.0, 0.0, vec3(0.0));
  // where on its word: read left to right from whichever side it's seen
  float u = thinZ ? (n.z > 0.0 ? vLocal.x + 0.5 : 0.5 - vLocal.x)
                  : (n.x > 0.0 ? 0.5 - vLocal.z : vLocal.z + 0.5);
  vec2 uv = vD.xy + vec2(u, 1.0 - vLocal.y) * vD.zw;
  vec3 t = texture(uAtlas, uv).rgb;
  vec3 c = vC.rgb;
  float strength = abs(vC.w);
  // the core of a tube burns white; the colour is in its glow (bloom)
  vec3 core = mix(c, vec3(1.0), 0.5);
  vec3 on = vC.w < 0.0
    ? (c * t.g * 0.3 + core * t.b) * strength         // a lightbox: filled letters
    : (core * t.r + c * t.g * 0.06) * strength;       // neon tubes
  vec3 off = c * (t.r + t.b) * 0.03 + vec3(0.006);
  return Surface(vec3(0.02), 0.5, 80.0, 0.0, mix(off, on, state));
}

// ---- the screens: little pixel ads, in an embedded theme

vec3 hue(float h) { return clamp(abs(fract(h + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0) - 1.0, 0.0, 1.0); }

// a made-up letter: 3 x 5 pixels of a 4 x 6 cell (px: the pixel in the cell)
float glyph(vec2 cell, vec2 px, float seed) {
  if (px.x > 2.5 || px.y > 4.5 || px.y < 0.5) return 0.0;
  return step(0.42, hash21(cell * 7.13 + px * 1.37 + seed));
}
float textAt(vec2 px, float scroll, float seed) {
  vec2 cell = vec2(floor(px.x / 4.0), floor(px.y / 6.0) - scroll);
  return glyph(cell, vec2(mod(px.x, 4.0), mod(px.y, 6.0)), seed);
}

// Program 18 (generate.js JOB_ADS, a job's: MBDA's): a multicore chip's
// die, seen from above: its pads round the edge, four cores, the tasks
// (squares of colour) in their slots. Every few seconds the tasks move
// round the cores; now and then a core fails (red, blinking) and its
// tasks go to the others' free slots: a dynamic reconfiguration.
vec3 multicore(vec2 px, vec2 res, float t, float seed) {
  vec3 c = vec3(0.02, 0.035, 0.06);                       // the silicon
  // (in LEDs) the pads round the edge: a ring 1 LED in, 2 wide (1 on a
  // small die), in diagonal dashes
  float e = min(min(px.x, px.y), min(res.x - 1.0 - px.x, res.y - 1.0 - px.y));   // LEDs from the edge
  float ringW = res.y >= 30.0 ? 2.0 : 1.0;
  c += vec3(0.85, 0.65, 0.25) * step(1.0, e) * step(e, ringW) * step(mod(px.x + px.y, 4.0), 1.5) * 0.8;
  // the cores: 2 x 2 boxes of whole LEDs (cs each), a dark LED between
  // them, centred inside the pads with 2 LEDs to spare
  float margin = ringW + 3.0;
  vec2 inner = res - 2.0 * margin;
  vec2 cs = max(vec2(3.0), floor((inner - 1.0) / 2.0));
  vec2 q = px - margin - floor((inner - (2.0 * cs + 1.0)) / 2.0);
  vec2 cell = floor(q / (cs + 1.0));
  vec2 f = q - cell * (cs + 1.0);                         // the LED in its core
  if (q.x < 0.0 || q.y < 0.0 || cell.x > 1.5 || cell.y > 1.5 || f.x > cs.x - 0.5 || f.y > cs.y - 0.5) return c;
  float core = cell.x + 2.0 * cell.y;
  float cycle = floor(t / 9.0 + seed);
  float failed = floor(hash11(cycle * 1.37) * 4.0);
  float failing = step(4.5, mod(t + seed * 9.0, 9.0));    // the second half of each cycle
  bool down = failing > 0.5 && abs(core - failed) < 0.5;
  float edge = float(f.x < 0.5 || f.y < 0.5 || f.x > cs.x - 1.5 || f.y > cs.y - 1.5);   // its outline, an LED wide
  vec3 outline = down ? vec3(1.0, 0.15, 0.1) * step(0.5, fract(t * 2.0)) : vec3(0.2, 0.85, 1.0);
  c += outline * edge * 0.9;
  // its 3 x 3 slots (ss LEDs each, 2 in from the outline), a task
  // filling one but its last row and column (a dark LED between two);
  // 8 tasks, each in a core and a slot
  float ss = max(2.0, floor((min(cs.x, cs.y) - 4.0) / 3.0));
  vec2 g = f - floor((cs - 3.0 * ss) / 2.0);
  vec2 slot = floor(g / ss), sf = g - slot * ss;
  if (g.x < 0.0 || g.y < 0.0 || slot.x > 2.5 || slot.y > 2.5) return c;
  float s = slot.x + 3.0 * slot.y;
  float shift = floor(t / 3.0 + seed);
  for (int i = 0; i < 8; i++) {
    float fi = float(i);
    float at = mod(fi + shift, 4.0);
    float sl = mod(fi * 2.0 + floor(shift / 4.0), 9.0);
    // its core failed: to the next one, in a slot the others leave free
    if (failing > 0.5 && abs(at - failed) < 0.5) { at = mod(at + 1.0 + mod(fi, 3.0), 4.0); if (abs(at - failed) < 0.5) at = mod(at + 1.0, 4.0); sl = mod(sl + 4.0, 9.0); }
    if (abs(at - core) < 0.5 && abs(sl - s) < 0.5) {
      float inside = float(sf.x < ss - 1.5 && sf.y < ss - 1.5);
      c = mix(c, hue(fi / 8.0) * 1.2, inside);
    }
  }
  return c;
}

// The ads are drawn in LEDs (px: the LED, whole numbers; res: how many),
// as a real LED matrix shows them: lines at least one LED thick and
// joined, things moving a whole LED at a time.

// A curve on the LEDs, as an oscilloscope draws it: in each column, lit
// from the lowest to the highest the curve goes across that column (lo,
// hi: in rows), so a steep part, a jump, stays one joined line.
float onCurve(float row, float lo, float hi) {
  return step(floor(lo), row) * step(row, floor(hi));
}

// a heart's trace over one beat (phase 0..1), 0..1 high: the P wave, the
// QRS spike, the T wave
float ecg(float p) {
  float g1 = (p - 0.12) / 0.035, q = (p - 0.27) / 0.012, r = (p - 0.3) / 0.012, s2 = (p - 0.33) / 0.012, g2 = (p - 0.55) / 0.05;
  return 0.3 + 0.08 * exp(-g1 * g1) - 0.06 * exp(-q * q) + 0.62 * exp(-r * r) - 0.14 * exp(-s2 * s2) + 0.13 * exp(-g2 * g2);
}

// Snake, on a grid of cells (gsize of them, a wall round),
// one step a tick, 8 a second, as the game: its head goes to the apple,
// across then up or down (each turn a quarter turn: it never turns back
// on itself), eats it and grows by 2 (its tail waits 2 ticks), up to
// 4 m long. Each apple is at least m cells from the head across and up
// or down: each straight run of its way is m long at least, so a loop
// back to its own body is 4 m long at least, longer than it: it never
// runs into itself (m: 4, less on a small screen). A game
// lasts SNAKE_PLAY ticks, its body then blinks (game over), and a new
// game starts, its apples elsewhere. The way is worked out from the
// game's start, apple after apple (each one where a hash says), so any
// tick of it is known at once. Returns the body (1: its head, brighter)
// and whether the apple is here.
const float SNAKE_TPS = 8.0;     // ticks a second
const float SNAKE_PLAY = 264.0;  // ticks of a game (33 s)
const float SNAKE_GAME = 288.0;  // ... and of the game over after it (3 s)
// one axis of the next apple: m cells or more from the head, on the side
// a hash says if there is room there (either way, the other side has)
float snakeAim(float from, float roomLow, float roomHigh, float h, float side, float m) {
  bool high = side > 0.5 ? roomHigh >= m : roomLow < m;
  float off = m + floor(h * ((high ? roomHigh : roomLow) - m + 1.0));
  return from + (high ? off : -off);
}
vec2 snake(vec2 cell, vec2 gsize, float t, float seed) {
  float tick = floor(t * SNAKE_TPS);
  float game = floor(tick / SNAKE_GAME);
  float n = min(tick - game * SNAKE_GAME, SNAKE_PLAY - 1.0);
  float gs = fract(seed * 0.173) * 61.0 + mod(game, 97.0) * 7.31;
  vec2 lo = vec2(1.0), hi = gsize - 2.0;           // inside the wall
  vec2 from = floor((lo + hi) * 0.5);              // it starts in the middle
  float m = clamp(floor((min(hi.x - lo.x, hi.y - lo.y) + 1.0) / 2.0), 1.0, 4.0);
  float start = 0.0;                               // the tick it leaves from
  float age = cell == from ? n : 1e9;              // ticks since the head was here
  float grown = 0.0;
  vec2 apple = vec2(-9.0);
  for (int i = 0; i < 32; i++) {
    float fi = float(i);
    vec2 to = vec2(snakeAim(from.x, from.x - lo.x, hi.x - from.x, hash11(gs + fi * 1.73), hash11(gs + fi * 3.37 + 9.0), m),
                   snakeAim(from.y, from.y - lo.y, hi.y - from.y, hash11(gs + fi * 2.91 + 5.0), hash11(gs + fi * 4.13 + 2.0), m));
    vec2 d = to - from, ad = abs(d);
    // this cell on its way there: along from's row, then along to's column
    float sx = (cell.x - from.x) * sign(d.x), sy = (cell.y - from.y) * sign(d.y);
    float k = -1.0;
    if (cell.y == from.y && sx >= 1.0 && sx <= ad.x) k = start + sx;
    else if (cell.x == to.x && sy >= 1.0 && sy <= ad.y) k = start + ad.x + sy;
    if (k >= 0.0 && k <= n) age = min(age, n - k);
    float eat = start + ad.x + ad.y;
    if (n < eat) { apple = to; break; }
    grown += min(2.0, n - eat);
    from = to;
    start = eat;
  }
  float len = min(4.0 + grown, 4.0 * m);
  float body = age < len ? (age < 0.5 ? 1.5 : 1.0 - 0.45 * age / len) : 0.0;
  if (tick - game * SNAKE_GAME >= SNAKE_PLAY) { body *= step(0.5, fract(t * 3.0)); apple = vec2(-9.0); }
  return vec2(body, apple == cell ? 1.0 : 0.0);
}

// Program 23 (generate.js PROJECT_ADS, FrancoQuiz's): the map of France
// in LEDs, in squares of departments (dark LEDs between them when they
// are 3 or more LEDs wide), its coast lit. A round every QUIZ_ROUND
// seconds: one department blinks yellow (the question), then turns green
// (right) or red (wrong, now and then). Over a game (QUIZ_GAME) more and
// more of the map turns green (learned), then it starts again.
const float QUIZ_ROUND = 2.5;
const float QUIZ_GAME = 40.0;
const vec2 FRANCE[16] = vec2[16](
  vec2(0.47, 0.97), vec2(0.62, 0.90), vec2(0.83, 0.78), vec2(0.80, 0.62),
  vec2(0.86, 0.38), vec2(0.80, 0.22), vec2(0.66, 0.16), vec2(0.56, 0.18),
  vec2(0.47, 0.10), vec2(0.28, 0.07), vec2(0.28, 0.25), vec2(0.30, 0.48),
  vec2(0.18, 0.60), vec2(0.05, 0.70), vec2(0.20, 0.78), vec2(0.36, 0.80));
// q (0..1 over the map's square) in France? (its mainland, and Corsica)
bool inFrance(vec2 q) {
  if (length((q - vec2(0.9, 0.12)) * vec2(1.6, 1.0)) < 0.05) return true;
  bool inside = false;
  for (int i = 0; i < 16; i++) {
    vec2 a = FRANCE[i], b = FRANCE[(i + 1) % 16];
    if ((a.y > q.y) != (b.y > q.y) && q.x < a.x + (q.y - a.y) / (b.y - a.y) * (b.x - a.x)) inside = !inside;
  }
  return inside;
}
vec3 quiz(vec2 px, vec2 res, float t, float seed) {
  // the map's square, as big as fits, centred; an LED in it
  float side = min(res.x, res.y);
  vec2 o = floor((res - side) / 2.0);
  vec2 at = px - o;
  vec2 q = (at + 0.5) / side;
  if (!inFrance(q)) return vec3(0.0);
  // the coast: an LED of France next to one outside it
  float coast = 0.0;
  for (int k = 0; k < 4; k++) {
    vec2 d = k == 0 ? vec2(1.0, 0.0) : k == 1 ? vec2(-1.0, 0.0) : k == 2 ? vec2(0.0, 1.0) : vec2(0.0, -1.0);
    if (!inFrance((at + d + 0.5) / side)) coast = 1.0;
  }
  if (coast > 0.5) return vec3(0.75, 0.85, 1.0) * 0.8;
  // its department: a square of cell LEDs (about 11 across the map)
  float cell = max(1.0, floor(side / 11.0));
  vec2 dep = floor(at / cell);
  float border = cell >= 3.0 && (mod(at.x, cell) < 0.5 || mod(at.y, cell) < 0.5) ? 1.0 : 0.0;
  // learned this far into the game: more and more of them
  float game = floor(t / QUIZ_GAME);
  float learned = step(hash21(dep + game * 3.7 + seed), fract(t / QUIZ_GAME) * 0.9);
  vec3 c = mix(vec3(0.12, 0.16, 0.26), vec3(0.25, 0.95, 0.55) * 0.7, learned);
  // this round's question: a department picked at random (tries until one
  // in France), blinking, then the answer
  float round = floor(t / QUIZ_ROUND);
  float into = t - round * QUIZ_ROUND;
  vec2 target = vec2(-9.0);
  for (int k = 0; k < 6; k++) {
    vec2 d = floor(vec2(hash11(round * 1.31 + float(k) * 7.7 + seed), hash11(round * 2.17 + float(k) * 3.1 + seed)) * side / cell);
    if (target.x < -1.0 && inFrance((d + 0.5) * cell / side)) target = d;
  }
  if (all(equal(dep, target))) {
    bool right = hash11(round * 4.3 + seed) > 0.2;
    c = into < 1.5 ? vec3(1.0, 0.85, 0.2) * step(0.5, fract(into * 3.0)) * 1.4
                   : (right ? vec3(0.3, 1.0, 0.5) : vec3(1.0, 0.2, 0.2)) * 1.3;
  }
  return c * (1.0 - 0.85 * border);
}

// Program 24 (generate.js PROJECT_ADS, Check-It's): its logger, a goal
// a row (each in its colour), a day a column of check-boxes (3 x 3 LEDs,
// a dark LED between), today on the right: its boxes get ticked one
// after the other, then a new day comes in and the days slide left. Over
// them (if there is room), each day's score as a bar, green, like the
// app's chart.
const float HABIT_DAY = 3.0;   // seconds a day
vec3 habits(vec2 px, vec2 res, float t, float seed) {
  float rows = clamp(floor((res.y - 2.0) / 4.0) - (res.y >= 22.0 ? 2.0 : 0.0), 2.0, 6.0);
  float cols = floor((res.x - 1.0) / 4.0);
  vec2 o = vec2(res.x - cols * 4.0, 1.0);              // the grid's bottom left
  vec2 g = floor((px - o) / 4.0), f = px - o - g * 4.0;
  float today = floor(t / HABIT_DAY);
  float into = (t - today * HABIT_DAY) / HABIT_DAY;    // 0..1 through today
  vec3 COLORS[6] = vec3[6](vec3(1.0, 0.6, 0.2), vec3(0.3, 1.0, 0.4), vec3(0.75, 0.35, 1.0), vec3(1.0, 0.35, 0.5), vec3(0.3, 0.6, 1.0), vec3(1.0, 0.9, 0.3));
  // the bars: above the grid, one per day
  float top = o.y + rows * 4.0;
  if (res.y >= 22.0 && px.y >= top + 1.0 && g.x >= 0.0 && f.x < 2.5) {
    float day = today - (cols - 1.0 - g.x);
    float score = 0.0;
    for (int r = 0; r < 6; r++) {
      if (float(r) >= rows) break;
      score += step(hash21(vec2(float(r), day) + seed), 0.72) * (g.x == cols - 1.0 ? step(float(r) + 1.0, into * rows * 1.4) : 1.0);
    }
    float h = floor(score / rows * (res.y - top - 2.0));
    return vec3(0.3, 1.0, 0.45) * step(px.y - top - 1.0, h - 0.5) * 0.9;
  }
  if (g.x < 0.0 || g.y < 0.0 || g.y >= rows || f.x > 2.5 || f.y > 2.5) return vec3(0.0);
  float day = today - (cols - 1.0 - g.x);
  float row = rows - 1.0 - g.y;                        // the first goal on top
  float done = step(hash21(vec2(row, day) + seed), 0.72);
  // today: ticked one after the other, through the first part of the day
  if (g.x == cols - 1.0) done *= step(row + 1.0, into * rows * 1.4);
  vec3 col = COLORS[int(mod(row + floor(seed), 6.0))];
  float rim = float(f.x < 0.5 || f.y < 0.5 || f.x > 1.5 || f.y > 1.5);
  vec3 c = done > 0.5 ? col * 1.2 : vec3(0.22, 0.26, 0.34) * rim;
  // today's column, a little brighter
  return c * (g.x == cols - 1.0 ? 1.25 : 0.9);
}

// one ad: uv 0..1 over its picture (the middle of an LED), res its size
// in LEDs, t the time
vec3 ad(float program, vec2 uv, vec2 res, float t, float seed) {
  vec2 px = floor(uv * res);
  vec3 c = vec3(0.0);
  if (program < 0.5) {
    // an oscilloscope: a trace sliding over a grid, a whole LED at a time,
    // a sine with a square wave on it; its height swells and ebbs, in steps
    vec2 div = max(vec2(4.0, 3.0), floor(res / vec2(8.0, 4.0)));
    float grid = (step(mod(px.x, div.x), 0.5) + step(mod(px.y, div.y), 0.5)) * 0.15;
    float shift = floor(t * res.x * 0.2);
    float amp = 0.6 + 0.4 * sin(floor(t * 10.0) * 0.07);
    float lo = 1e9, hi = -1e9;
    for (int k = 0; k <= 4; k++) {
      float x = (px.x + shift + float(k) * 0.25) / res.x;
      float y = (0.5 + 0.26 * sin(x * 17.0) * amp + 0.1 * sign(sin(x * 5.0 + 1.0))) * res.y;
      lo = min(lo, y);
      hi = max(hi, y);
    }
    c = vec3(0.25, 1.0, 0.55) * (grid + onCurve(px.y, lo, hi));
  } else if (program < 1.5) {
    // a serial console: lines of text scrolling up, a few errors in red
    float scroll = floor(t * 3.0);
    float line = floor(px.y / 6.0) - scroll;
    float len = 5.0 + hash11(line + seed) * (res.x / 4.0 - 6.0);
    float on = textAt(px, scroll, seed) * step(floor(px.x / 4.0), len);
    c = (hash11(line * 3.1 + seed) > 0.86 ? vec3(1.0, 0.3, 0.28) : vec3(1.0, 0.72, 0.3)) * on;
  } else if (program < 2.5) {
    // a WS2812 strip: a rainbow running, and a white chase under it
    float i = floor(px.x / 3.0);
    float led = step(mod(px.x, 3.0), 1.5);
    float strip1 = led * step(abs(px.y - floor(res.y * 0.6)), 1.5);
    float strip2 = led * step(abs(px.y - floor(res.y * 0.3)), 1.5);
    c = hue(fract(i / res.x * 4.5 - t * 0.35)) * strip1 * 1.4
      + vec3(1.0) * strip2 * step(0.6, fract(i * 0.08 - t * 1.2)) * 0.9;
  } else if (program < 3.5) {
    // snake (above), on cells of 2 x 2 LEDs (1 on a small screen: room to play)
    float size = res.y >= 16.0 ? 2.0 : 1.0;
    vec2 gsize = floor(res / size);
    vec2 cell = floor(px / size);
    vec2 game = snake(cell, gsize, t, seed);
    float border = float(cell.x < 0.5 || cell.y < 0.5 || cell.x > gsize.x - 1.5 || cell.y > gsize.y - 1.5) * 0.35;
    c = vec3(0.35, 1.0, 0.45) * max(game.x, border) + vec3(1.0, 0.2, 0.25) * game.y;
  } else if (program < 4.5) {
    // flashing firmware: a line of text, a progress bar, then a green blink
    // (in LEDs: the bar's middle row, hb; the frame one LED
    // round it, a dark LED between)
    float k = fract(t * 0.11);
    float mid = floor(res.y * 0.38), hb = floor(res.y * 0.06);   // (hb: half its height)
    float x0 = max(1.0, floor(res.x * 0.05)), x1 = res.x - 1.0 - x0;
    float dy = abs(px.y - mid);
    float inBar = step(dy, hb) * step(x0 + 2.0, px.x) * step(px.x, x1 - 2.0);
    float bar = inBar * step(px.x, x0 + 1.0 + floor((x1 - x0 - 3.0) * min(k / 0.9, 1.0)));
    float frame = min(1.0, step(abs(dy - hb - 2.0), 0.5) * step(x0, px.x) * step(px.x, x1)
                         + step(dy, hb + 2.0) * (step(abs(px.x - x0), 0.5) + step(abs(px.x - x1), 0.5)));
    // a line of text above it: one row of letters, whole
    float row = floor(res.y * 0.72 / 6.0);
    float txt = textAt(px, floor(t * 2.0), seed) * step(row * 6.0, px.y) * step(px.y, row * 6.0 + 5.0) * step(mid + hb + 3.0, row * 6.0)
              * step(row * 6.0 + 5.0, res.y - 1.0) * step(x0, px.x) * step(px.x, res.x * 0.75);
    c = vec3(0.3, 0.85, 1.0) * (bar + frame) + vec3(0.85) * txt;
    if (k > 0.9) c = vec3(0.3, 1.0, 0.5) * (inBar + frame) * step(0.5, fract(t * 3.0));
  } else if (program < 5.5) {
    // a logic analyzer: 4 channels of bits sliding by
    // (each channel h rows high; its low and high rows; a bit 4 LEDs long)
    float h = max(2.0, floor(res.y / 4.0));
    float ch = floor(px.y / h);
    float y = px.y - ch * h;                    // the row within the channel
    float lo = floor(h * 0.2), hi = h - 1.0 - floor(h * 0.2);
    float shift = floor(t * 30.0);
    float slot = floor((px.x + shift) / 4.0);
    float level = step(0.5, hash11(slot + ch * 91.0 + seed));
    float before = step(0.5, hash11(slot - 1.0 + ch * 91.0 + seed));
    float trace = step(abs(y - mix(lo, hi, level)), 0.5);
    float edge = step(mod(px.x + shift, 4.0), 0.5) * abs(level - before) * step(lo, y) * step(y, hi);
    c = (hue(ch * 0.23 + 0.05) * 0.7 + 0.3) * max(trace, edge) * step(ch, 3.5);
  } else if (program < 6.5) {
    // a microcontroller: its pins lighting one after the other
    // (in LEDs: its body 2B square; on each side, from one LED in, a pin
    // every other LED, L long; the pins numbered round it, the lit ones
    // going round)
    float B = max(2.0, floor(res.y * 0.22));
    vec2 d = px - floor(res / 2.0);              // -B .. B-1 on the body
    float body = step(-B, d.x) * step(d.x, B - 1.0) * step(-B, d.y) * step(d.y, B - 1.0);
    float L = max(1.0, floor(B * 0.45));
    float m = B - 1.0;                           // pins a side
    float idx = -1.0;
    vec2 j = (d + B - 1.0) / 2.0;                // a pin's number along a side
    bool alongX = d.x >= -B + 1.0 && d.x <= B - 2.0 && mod(d.x + B - 1.0, 2.0) < 0.5;
    bool alongY = d.y >= -B + 1.0 && d.y <= B - 2.0 && mod(d.y + B - 1.0, 2.0) < 0.5;
    if (alongX && d.y < -B + 0.5 && d.y >= -B - L) idx = j.x;                     // bottom, left to right
    else if (alongY && d.x > B - 1.5 && d.x <= B - 1.0 + L) idx = m + j.y;        // right, upward
    else if (alongX && d.y > B - 1.5 && d.y <= B - 1.0 + L) idx = 3.0 * m - 1.0 - j.x;   // top, right to left
    else if (alongY && d.x < -B + 0.5 && d.x >= -B - L) idx = 4.0 * m - 1.0 - j.y;  // left, downward
    float pin = idx >= 0.0 ? 1.0 : 0.0;
    float lit = step(mod(floor(t * 10.0) - idx, 4.0 * m), 2.5);
    float dot1 = B >= 3.0 && d.x == -B + 1.0 && d.y == B - 2.0 ? 1.0 : 0.0;   // pin 1's mark
    c = vec3(0.12) * body + vec3(0.9) * dot1 + mix(vec3(0.35), vec3(1.0, 0.75, 0.3), lit) * pin;
  } else if (program < 7.5) {
    // a hex dump: columns of bytes scrolling, one highlighted
    float scroll = floor(t * 1.5);
    float col = floor(px.x / 4.0);
    float gap = step(mod(col, 3.0), 1.5);  // two digits, a space
    float on = textAt(px, scroll, seed) * gap;
    float row = floor(px.y / 6.0) - scroll;
    float hot = step(0.97, hash21(vec2(floor(col / 3.0), row) + floor(t * 2.0)));
    c = mix(vec3(0.55, 0.85, 1.0), vec3(1.0, 0.45, 0.7), hot) * on * (hot > 0.5 ? 1.6 : 1.0);
  } else if (program < 8.5) {
    // a spectrum: bars bouncing to some music, their peaks falling slowly
    // (a bar 2 LEDs wide, a dark one between; its level and its peak in rows)
    float b = floor(px.x / 3.0);
    float inBar = step(mod(px.x, 3.0), 1.5);
    float level = 0.15 + 0.75 * pow(hash11(b * 7.3 + floor(t * 8.0) + seed), 1.5) * (0.6 + 0.4 * sin(b * 0.5 - t * 3.0));
    float peak = 0.2 + 0.75 * hash11(b * 7.3 + floor(t * 2.0) + seed);
    float top = floor(level * res.y);
    float peakRow = min(res.y - 1.0, floor(max(level, peak) * res.y));
    c = hue(0.55 - uv.y * 0.55) * inBar * (step(px.y, top - 1.0) + step(abs(px.y - peakRow), 0.5) * 1.5);
  } else if (program < 9.5) {
    // a radar: a sweep going round, blips lighting up as it passes
    // (in LEDs, from its middle LED: R its radius; its rings LEDs whose
    // middle is within half an LED of the circle; the axes the middle
    // row and column; a blip now and then in the middle of a 3 x 3 block)
    vec2 d = px - floor(res / 2.0);
    float R = max(3.0, floor(min(res.x, res.y) * 0.46));
    float r = length(d);
    float inside = step(r, R + 0.5);
    float a = atan(d.y, d.x);
    float sweep = fract((a + t * 1.6) / 6.2832);
    float trail = pow(sweep, 6.0) * inside;
    float rings = 0.0;
    for (int k = 1; k <= 3; k++) {
      float rk = floor(R * float(k) / 3.0 + 0.5);
      if (rk >= 3.0) rings = max(rings, step(abs(r - rk), 0.5));
    }
    float axes = (step(abs(d.x), 0.5) + step(abs(d.y), 0.5)) * inside * 0.3;
    vec2 block = floor((d + 1.0) / 3.0);
    float blip = step(0.9, hash21(block + seed)) * float(d == block * 3.0) * pow(sweep, 2.0) * step(r, R - 0.5) * step(1.5, r);
    c = vec3(0.3, 1.0, 0.5) * (trail * 0.6 + rings * 0.35 * inside + axes + blip * 1.8);
  } else if (program < 10.5) {
    // falling digits: columns of hex dropping, a bright head on each
    float colI = floor(px.x / 4.0);
    float speed = 4.0 + hash11(colI + seed) * 8.0;
    float head = fract(hash11(colI * 3.7 + seed) - t * speed / res.y * 0.6);
    float y = 1.0 - uv.y;
    float d = fract(y - head + 1.0);
    float tail = smoothstep(0.5, 0.0, d);
    float on = textAt(px, floor(t * speed), seed + colI);
    c = mix(vec3(0.2, 1.0, 0.6), vec3(0.9, 1.0, 0.95), step(d, 0.04)) * on * tail;
  } else if (program < 11.5) {
    // a tunnel: squares rushing toward you, their colour turning
    vec2 q = (uv - 0.5) * vec2(res.x / res.y, 1.0);
    float r = max(abs(q.x), abs(q.y));
    float z = 0.12 / max(r, 0.01) + t * 1.4;
    float ring = step(fract(z), 0.18) * smoothstep(0.02, 0.12, r);
    c = hue(fract(floor(z) * 0.13 + t * 0.05)) * ring * 1.3;
  } else if (program < 12.5) {
    // noodles: a bowl, chopsticks, steam rising and swaying
    vec2 q = (uv - vec2(0.5, 0.0)) * vec2(res.x / res.y, 1.0);
    float bowl = step(length(q - vec2(0.0, 0.42)), 0.3) * step(q.y, 0.42) * step(0.14, q.y);
    // (lines an LED thick: their widths in LEDs, 1 / res.y)
    float led = 1.0 / res.y;
    float rim = step(abs(px.y - floor(0.42 * res.y)), 0.5) * step(abs(q.x), 0.32);
    float sticks = step(abs(q.y - 0.55 - (q.x - 0.05) * 0.9), 0.75 * led) * step(-0.05, q.x) * step(q.x, 0.38);
    sticks += step(abs(q.y - 0.5 - (q.x - 0.05) * 0.7), 0.75 * led) * step(-0.05, q.x) * step(q.x, 0.38);
    float steam = 0.0;
    for (int k = -1; k <= 1; k++) {
      float sx = float(k) * 0.1 + 0.04 * sin(q.y * 14.0 - t * 2.5 + float(k) * 2.0);
      steam += step(abs(q.x - sx), 0.75 * led) * step(0.47, q.y) * step(q.y, 0.85) * step(0.4, fract(q.y * 6.0 - floor(t * 8.0) / 8.0));
    }
    c = vec3(1.0, 0.35, 0.25) * bowl + vec3(1.0, 0.85, 0.5) * (rim + sticks) + vec3(0.8) * steam;
  } else if (program < 13.5) {
    // a sale: a price in big blocks, the background flashing
    float flash = step(0.5, fract(t * 1.2));
    // (9 x 5 blocks of whole LEDs, centred; the frame its outer LEDs)
    vec2 bs = max(vec2(1.0), floor(res / vec2(9.0, 5.0)));
    vec2 q = floor((px - floor((res - bs * vec2(9.0, 5.0)) / 2.0)) / bs);
    float block = step(0.45, hash21(q + floor(t * 0.4) + seed)) * step(1.0, q.y) * step(q.y, 3.0) * step(1.0, q.x) * step(q.x, 7.0);
    float frame = float(px.x < 0.5 || px.y < 0.5 || px.x > res.x - 1.5 || px.y > res.y - 1.5);
    c = mix(vec3(1.0, 0.85, 0.2), vec3(1.0, 0.2, 0.45), flash) * (block * 1.3 + frame) + vec3(0.25, 0.04, 0.1) * flash;
  } else if (program < 14.5) {
    // a turning cube, in lines
    vec2 q = (uv - 0.5) * vec2(res.x / res.y, 1.0) * 2.6;
    float ca = cos(t * 0.9), sa = sin(t * 0.9), cb = cos(t * 0.6), sb = sin(t * 0.6);
    float lines = 0.0;
    for (int e = 0; e < 12; e++) {
      // the 12 edges: each fixes two coordinates, the third runs -1..1
      int ax = e / 4;
      vec2 fixedv = vec2(float(e % 2) * 2.0 - 1.0, float((e / 2) % 2) * 2.0 - 1.0);
      vec3 a3 = ax == 0 ? vec3(-1.0, fixedv) : ax == 1 ? vec3(fixedv.x, -1.0, fixedv.y) : vec3(fixedv, -1.0);
      vec3 b3 = ax == 0 ? vec3(1.0, fixedv) : ax == 1 ? vec3(fixedv.x, 1.0, fixedv.y) : vec3(fixedv, 1.0);
      a3 = vec3(ca * a3.x + sa * a3.z, a3.y, -sa * a3.x + ca * a3.z) * 0.55;
      b3 = vec3(ca * b3.x + sa * b3.z, b3.y, -sa * b3.x + ca * b3.z) * 0.55;
      a3 = vec3(a3.x, cb * a3.y - sb * a3.z, sb * a3.y + cb * a3.z);
      b3 = vec3(b3.x, cb * b3.y - sb * b3.z, sb * b3.y + cb * b3.z);
      vec2 a2 = a3.xy / (2.5 - a3.z) * 2.2, b2 = b3.xy / (2.5 - b3.z) * 2.2;
      vec2 pa = q - a2, ba = b2 - a2;
      float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
      lines = max(lines, step(length(pa - ba * h), 2.6 * 0.72 / res.y));   // (0.72 LED: thin, still joined)
    }
    c = hue(fract(t * 0.07 + 0.5)) * lines * 1.4;
  } else if (program < 15.5) {
    // a heart monitor, as a real one: the trace stays, a sweep rewrites it
    // left to right, a column at a time (the whole width in 3 s), the
    // heart at 72 a minute; just ahead of the sweep, a gap; the older the
    // trace, the dimmer. Each column shows the heart when the sweep wrote
    // it. The rate in letters, in the top row.
    float row = floor(res.y / 6.0) - 1.0;        // the letters' row (if there is room)
    float top = res.y >= 14.0 ? row * 6.0 - 1.0 : res.y;   // the trace under it
    float cps = res.x / 3.0;                     // columns a second
    float tick = floor(t * cps);
    float age = mod(mod(tick, res.x) - px.x, res.x);   // columns since the sweep was here
    float lo = 1e9, hi = -1e9;
    for (int k = 0; k <= 8; k++) {
      float y = (0.08 + 0.84 * ecg(fract((tick - age + float(k) * 0.125) / cps * 1.2))) * top;
      lo = min(lo, y);
      hi = max(hi, y);
    }
    float trace = onCurve(px.y, lo, hi) * step(age, res.x - 4.0) * step(px.y, top - 1.0);
    float digits = res.y >= 14.0 ? textAt(px, floor(t * 0.5), seed) * step(row * 6.0, px.y) * step(px.y, row * 6.0 + 5.0) * step(px.x, res.x * 0.4) : 0.0;
    c = vec3(0.3, 1.0, 0.55) * trace * (age < 0.5 ? 1.6 : 1.0 - 0.6 * age / res.x) + vec3(1.0, 0.3, 0.35) * digits;
  } else if (program < 16.5) {
    // highlighted code (a test script, tree-sitter-ptuscript): lines
    // scrolling up, indented, each word in its colour (keywords purple,
    // types blue, strings green, numbers orange), a comment line in grey
    // now and then, some lines empty
    float scroll = floor(t * 1.2);
    float row = floor(px.y / 6.0) - scroll;
    float k = floor(px.x / 4.0) - floor(hash11(row * 3.1 + seed) * 3.0) * 2.0;   // the cell in the line, past its indent
    float len = 6.0 + floor(hash11(row * 5.7 + seed) * 20.0);
    float inLine = step(0.0, k) * step(k, len) * step(hash11(row * 2.3 + seed + 5.0), 0.88);
    float space = step(3.5, mod(k, 5.0));   // words of 4 letters, a space after each
    float h = hash21(vec2(row, floor(k / 5.0)) + seed);
    vec3 ink = h < 0.25 ? vec3(0.73, 0.6, 1.0) : h < 0.45 ? vec3(0.48, 0.64, 0.97) : h < 0.6 ? vec3(0.62, 0.81, 0.42) : h < 0.7 ? vec3(1.0, 0.62, 0.39) : vec3(0.75, 0.79, 0.96);
    if (hash11(row * 7.7 + seed) > 0.85) ink = vec3(0.4, 0.45, 0.6);
    c = ink * textAt(px, scroll, seed) * inLine * (1.0 - space) * 1.2;
  } else if (program < 18.5) {
    c = multicore(px, res, t, seed);
  } else if (program < 23.5) {
    c = quiz(px, res, t, seed);
  } else {
    c = habits(px, res, t, seed);
  }
  return c;
}

// Program 17 (generate.js SURF): the big screen past the CV's first
// panel flicks through every ad, SURF_HOLD seconds each; round each
// switch, a burst of white noise: rows of snow and bands slipping
// sideways come in, all snow at the switch itself, then go
const float ADS = 17.0;
const float SURF_HOLD = 6.0;
const float SURF_BURST = 0.45;   // s each side of a switch
vec3 playAd(bool surf, vec2 uv, vec2 res, float t, float seed) {
  float k = floor(t / SURF_HOLD);
  float into = t - k * SURF_HOLD;
  float edge = min(into, SURF_HOLD - into);   // s to the nearest switch
  float burst = surf ? 1.0 - smoothstep(0.1, SURF_BURST, edge) : 0.0;
  vec2 px = floor(uv * res);
  // (the frame counted round small numbers: the hashes lose their
  // randomness on big ones, the snow would turn to a flat grey)
  float frame = mod(floor(t * 30.0), 97.0);
  float band = floor(px.y / 3.0);
  float slip = step(hash11(band + frame * 7.0 + seed), burst * 0.7) * (hash11(band * 3.1 + frame) - 0.5) * 0.3 * burst;
  if (surf) uv.x = fract(uv.x + slip);
  vec3 c = ad(surf ? mod(k, ADS) : vC.w, uv, res, t, seed);
  if (burst > 0.0) {
    float snow = hash21(px * 0.731 + vec2(frame * 1.37, frame * 0.53 + fract(seed) * 9.0));
    float rows = max(step(hash11(band * 1.7 + frame * 3.0 + seed), burst), step(0.85, burst));
    c = mix(c, vec3(snow * 0.9), rows);
  }
  return c;
}

// The credits (generate.js): big LEDs on a fixed pitch (8 units, the
// same for the board and its lines, so all their LEDs line up). Program
// 20: a line of text from the atlas, in pixels; 21: the board round the
// lines, a snake crawling its border after a blinking dot. on: its state,
// 0 off .. 1 on; while it rises, the LEDs come on at random and a bright
// line sweeps down, like a screen booting. Returns the LEDs' light.
vec3 credits(vec2 uv, float width, float on, float t) {
  vec2 res = max(floor(vec2(width, vB.y) / 8.0 + 0.5), vec2(6.0));
  vec2 cell = floor(uv * res);
  vec2 cuv = (cell + 0.5) / res;
  vec3 c = vec3(0.0);
  if (vC.w < 20.5) {
    // the word, its shape kept, centred; one atlas sample per LED (from
    // the level of the atlas whose texels are about an LED), on or off
    vec2 atlasSize = vec2(textureSize(uAtlas, 0));
    float wordShape = vD.w * atlasSize.y / (vD.z * atlasSize.x);
    float boxShape = vB.y / width;
    vec2 q = cuv;
    if (boxShape > wordShape) q.y = (q.y - 0.5) * boxShape / wordShape + 0.5;
    else q.x = (q.x - 0.5) * wordShape / boxShape + 0.5;
    if (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0) {
      float texels = vD.z * atlasSize.x / (res.x * min(1.0, boxShape / wordShape));
      float a = textureLod(uAtlas, vD.xy + vec2(q.x, 1.0 - q.y) * vD.zw, max(0.0, log2(texels) - 1.0)).b;
      // a shine running across now and then
      float shine = exp(-pow((cuv.x - fract(t * 0.09) * 2.0 + 0.4) * 5.0, 2.0));
      c = vC.rgb * step(0.32, a) * (1.0 + 1.3 * shine);
    }
  } else {
    // the border: a ring of LEDs 2 in from the edge, numbered round it
    vec2 k = cell - 2.0, n = res - 5.0;
    float idx = -1.0;
    if (abs(k.y) < 0.5 && k.x > -0.5 && k.x < n.x + 0.5) idx = k.x;
    else if (abs(k.x - n.x) < 0.5 && k.y > -0.5 && k.y < n.y + 0.5) idx = n.x + k.y;
    else if (abs(k.y - n.y) < 0.5 && k.x > -0.5 && k.x < n.x + 0.5) idx = n.x + n.y + (n.x - k.x);
    else if (abs(k.x) < 0.5 && k.y > -0.5 && k.y < n.y + 0.5) idx = 2.0 * n.x + n.y + (n.y - k.y);
    float ring = 2.0 * (n.x + n.y);
    if (idx >= 0.0) {
      float head = mod(floor(t * 16.0), ring);
      float back = mod(head - idx, ring);
      c = vec3(0.35, 1.0, 0.5) * (back < 28.0 ? 1.0 - back / 34.0 : 0.0)
        + vec3(1.0) * step(back, 0.5)                               // its head
        + vec3(1.0, 0.25, 0.2) * step(abs(mod(head + 37.0, ring) - idx), 0.5) * step(0.5, fract(t * 2.0))  // the dot it chases
        + vC.rgb * 0.06;                                           // the ring, faint
    }
    // a few LEDs twinkling inside
    c += vC.rgb * step(0.994, hash21(cell + floor(t * 0.7) * 13.1)) * 0.6;
  }
  // booting: LEDs on at random, a bright line sweeping down
  float shown = step(hash21(cell * 1.7 + 3.1), on * 1.25 - 0.15);
  float line = (1.0 - smoothstep(0.6, 0.85, on)) * on * exp(-abs(cuv.y - (1.0 - on)) * res.y * 0.6);
  c = c * shown + vec3(0.8, 0.9, 1.0) * line * 0.8 + vC.rgb * 0.012 * on;
  // round LEDs up close, flat from afar
  vec2 f = fract(uv * res);
  vec2 fw = fwidth(uv * res);
  float detail = 1.0 - smoothstep(0.25, 0.7, max(fw.x, fw.y));
  return c * mix(0.75, smoothstep(0.5, 0.25, length(f - 0.5)) * 1.6, detail);
}

// Program 22 (generate.js ticker): an LED ticker, a job's text scrolling
// right to left, in amber dots, TICK_ROWS of them high. Its text is a
// strip of the atlas (atlas.js): STRIP_CHARS letters a row, row under
// row, read as one long line that loops.
const float TICK_ROWS = 16.0;          // LEDs high: a letter's cell
const float TICK_CHARS = 130.0;        // atlas.js STRIP_CHARS
const float TICK_CHAR = 15.6;          // a letter's width in the atlas (atlas.js STRIP_CHAR)
const float TICK_CELL = 42.0;          // a row's height (atlas.js STRIP_H), its rows 4 apart
const float TICK_SPEED = 4.0;          // letters a second
const float TICK_LEDS = 6.0;           // LEDs a letter (TICK_CHAR / (TICK_CELL / TICK_ROWS) = 5.9, made whole)
vec3 ticker(vec2 uv, float width, float t) {
  float pitch = vB.y / TICK_ROWS;
  vec2 res = vec2(max(8.0, floor(width / pitch)), TICK_ROWS);
  vec2 cell = floor(uv * res);
  // a letter is TICK_LEDS LEDs wide (whole LEDs: each letter's LEDs
  // always read the same texels, so it keeps its shape as it slides, a
  // whole LED at a time, as on a real ticker)
  vec2 atlasSize = vec2(textureSize(uAtlas, 0));
  float rows = floor((vD.w * atlasSize.y + 4.0) / (TICK_CELL + 4.0) + 0.5);
  float total = rows * TICK_CHARS;
  float led = cell.x + floor(t * TICK_SPEED * TICK_LEDS);   // the LED along the whole text
  float k = mod(floor(led / TICK_LEDS), total);              // its letter
  float inner = mod(led, TICK_LEDS);                         // its column in the letter
  float row = floor(k / TICK_CHARS), col = k - row * TICK_CHARS;
  vec2 texel = vec2(4.0 + col * TICK_CHAR + (inner + 0.5) * TICK_CHAR / TICK_LEDS, row * (TICK_CELL + 4.0) + (1.0 - (cell.y + 0.5) / res.y) * TICK_CELL);
  float a = textureLod(uAtlas, vD.xy + texel / atlasSize, max(0.0, log2(TICK_CELL / TICK_ROWS) - 1.0)).b;
  vec3 c = vC.rgb * (step(0.35, a) + 0.04);
  // round LEDs up close, flat from afar
  vec2 f = fract(uv * res);
  vec2 fw = fwidth(uv * res);
  float detail = 1.0 - smoothstep(0.25, 0.7, max(fw.x, fw.y));
  return c * mix(0.75, smoothstep(0.5, 0.25, length(f - 0.5)) * 1.6, detail);
}

vec3 screenLight(vec2 uv, float width) {
  if (vC.w > 21.5 && vC.w < 22.5) return ticker(uv, width, uTime) * stateOf(vB.w);
  if (vC.w > 19.5 && vC.w < 21.5) return credits(uv, width, stateOf(vB.w), uTime);
  // an LED matrix: big pixels, about 46 across its short side (fewer on
  // a small screen, whose LEDs can't be smaller than 14 units)
  float pitch = max(min(width, vB.y) / 46.0, 14.0);
  vec2 res = max(floor(vec2(width, vB.y) / pitch), vec2(8.0));
  vec2 cellUv = (floor(uv * res) + 0.5) / res;
  float seed = fract(vA.x * 0.0131 + vA.z * 0.0071) * 100.0;
  float t = uTime + seed;
  // its top: the caption, from the atlas (a thinner band on a tall banner)
  // (none on the one flicking through the ads: no word for them all)
  bool surf = vC.w > 16.5 && vC.w < 17.5;
  float CAPTION = surf ? 0.0 : vB.y > width * 1.3 ? 0.1 : 0.2;
  vec3 c;
  if (cellUv.y > 1.0 - CAPTION) {
    vec2 cu = vec2(cellUv.x, (cellUv.y - 1.0 + CAPTION) / CAPTION);
    // the word keeps its shape: narrower than the band, centred
    vec2 atlasSize = vec2(textureSize(uAtlas, 0));
    float wordShape = vD.w * atlasSize.y / (vD.z * atlasSize.x);
    float bandShape = CAPTION * vB.y / width;
    float share = min(1.0, bandShape / wordShape);
    cu.x = (cu.x - 0.5) / share + 0.5;
    vec3 a = cu.x > 0.0 && cu.x < 1.0 ? textureLod(uAtlas, vD.xy + vec2(cu.x, 1.0 - cu.y) * vD.zw, 1.0).rgb : vec3(0.0);
    c = vC.rgb * max(a.r, a.b) * 1.2;
  } else {
    vec2 auv = vec2(cellUv.x, cellUv.y / (1.0 - CAPTION)), ares = vec2(res.x, floor(res.y * (1.0 - CAPTION)));
    c = playAd(surf, auv, ares, t, seed);
    c = mix(c, c * vC.rgb * 1.4, 0.3);  // tinted a little by the screen's colour
  }
  // round LEDs up close; from afar, flat (no shimmering)
  vec2 f = fract(uv * res);
  vec2 fw = fwidth(uv * res);
  float detail = 1.0 - smoothstep(0.25, 0.7, max(fw.x, fw.y));
  c *= mix(0.75, smoothstep(0.5, 0.25, length(f - 0.5)) * 1.6, detail);
  return c * stateOf(vB.w);
}

// ---- a drive-in (generate.js drive-ins): a side project's picture, as a
// projector throws it on a screen of cloth

// its picture at uv (0..1, from its bottom left), in linear light; lod:
// how blurred (the beam takes it very blurred)
vec3 filmPicture(float slot, vec2 uv, float lod) {
  uv = clamp(uv, vec2(0.002), vec2(0.998));
  if (abs(slot - uLiveSlot) < 0.5) {
    // the video, its shape kept: bars round it
    float a = max(uLiveAspect, 0.1) / (16.0 / 9.0);
    vec2 q = uv;
    if (a > 1.0) q.y = (q.y - 0.5) * a + 0.5; else q.x = (q.x - 0.5) / a + 0.5;
    if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) return vec3(0.0);
    return pow(textureLod(uFilmLive, vec2(q.x, 1.0 - q.y), lod).rgb, vec3(2.2));
  }
  vec2 cell = vec2(mod(slot, 2.0), floor(slot / 2.0));
  return pow(textureLod(uFilms, (cell + vec2(uv.x, 1.0 - uv.y)) * vec2(0.5, 1.0 / 3.0), lod).rgb, vec3(2.2));
}

// The screen: the picture, warm (the lamp: vC.rgb), brighter in the
// middle (the lamp's hot spot), its brightness trembling at 24 frames a
// second, the film jittering a little in the gate, specks of dust and now
// and then a scratch; where the picture is black, the cloth still faintly
// lit. vC.w: its slot. Both faces (the back one, against the wall, unseen).
Surface screen(vec3 n, bool film) {
  bool thinZ = vB.z < vB.x;
  bool face = thinZ ? abs(n.z) > 0.5 : abs(n.x) > 0.5;
  if (!face) return Surface(vec3(film ? 0.05 : 0.03), 0.3, 40.0, 0.0, vec3(0.0));
  float u = thinZ ? (n.z > 0.0 ? vLocal.x + 0.5 : 0.5 - vLocal.x)
                  : (n.x > 0.0 ? 0.5 - vLocal.z : vLocal.z + 0.5);
  vec2 uv = vec2(u, vLocal.y);
  if (!film) return Surface(vec3(0.005), 0.6, 120.0, 0.0, screenLight(uv, thinZ ? vB.x : vB.z) * 3.0 + vec3(0.004));
  // (the frame counted round small numbers: the hashes lose their randomness on big ones)
  float frame = mod(floor(uTime * 24.0), 251.0);
  float flicker = 0.93 + 0.07 * hash11(frame);
  vec2 q = uv + vec2(0.0, (hash11(frame * 1.7) - 0.5) * 0.002);
  vec3 img = filmPicture(vC.w, q, 0.6);
  vec2 c = (uv - 0.5) * vec2(1.0, 1.4);
  float spot = 1.15 - 0.9 * dot(c, c);
  float scratch = step(0.985, hash11(frame * 3.3)) * (1.0 - smoothstep(0.0, 0.003, abs(uv.x - hash11(frame * 5.1))));
  float specks = step(0.9993, hash21(floor(uv * vec2(320.0, 180.0)) + frame * 1.3));
  vec3 col = (img * spot * flicker + 0.015) * vC.rgb * (1.0 - 0.8 * specks) + vec3(0.15 * scratch);
  return Surface(vec3(0.03), 0.6, 30.0, 0.0, col * 2.4 * stateOf(vB.w));
}

// The beam: the light in the haze between the lens and the screen, in a
// box round it (drawn with the glass, added). Along the view ray through
// the box, in steps: at each point, where its light lands on the screen
// (from the lens, through it, on to the screen's plane): inside the
// picture, the picture's colour there (very blurred), less as the beam
// widens (about 1 / distance squared from the lens, not blinding at the
// lens), softer at its edges; and
// specks of dust drifting in it. vC.xyz: the lens; vC.w: (slot + 1), > 0
// when the screen faces along x; vD: the screen's plane, its middle along
// its front, its height, its half width.
// A searchlight's beam below the clouds (generate.js searchlights; above
// them: SKY_FS): turning in a slow circle (uSearchSpin 0: still, less
// motion asked), tilted from straight up. Where the view ray passes
// nearest its axis, a soft shaft, wider and fainter as it goes up. vC.xyz:
// its lamp, vC.w its angle at time 0; vD.x how fast it turns, vD.y its
// tilt, vD.z the clouds' height.
uniform float uSearchSpin;
const float SEARCH_GLOW = 0.5;   // how bright
// (its beam fades from this one to the sky's, SKY_FS searchlights, over
// the last SEARCH_FADE units under the clouds: the two weights make 1,
// no seam. The same in SKY_FS: keep them alike)
const float SEARCH_FADE = 1500.0;
const float RADAR_GLOW = 0.6;    // ... a radar's sweep
vec3 searchColor(vec3 p) {
  vec3 rd = normalize(p - uCamPos);
  vec3 o = vC.xyz;
  float a = vC.w + vD.x * uTime * uSearchSpin, tilt = vD.y;
  vec3 d = vec3(cos(a) * sin(tilt), cos(tilt), sin(a) * sin(tilt));
  vec3 w0 = uCamPos - o;
  float b = dot(rd, d), dd = dot(rd, w0), e = dot(d, w0);
  float den = max(1.0 - b * b, 1e-4);
  float tc = (b * e - dd) / den;
  float sc = (e - b * dd) / den;
  if (tc <= 0.0 || sc <= 0.0 || sc > (vD.z - o.y) / d.y) return vec3(0.0);
  float dist = length(w0 + rd * tc - d * sc);
  if (vD.w > 0.5) {
    // a radar's sweep (generate.js radome): green, thinner, fading out
    // along its reach (vD.z: the height where it ends)
    float rw = 26.0 + sc * 0.02;
    return vec3(0.25, 1.0, 0.5) * exp(-dist * dist / (rw * rw)) * (26.0 / rw) * exp(-sc / 2500.0) * RADAR_GLOW * stateOf(vB.w);
  }
  float width = 45.0 + sc * 0.035;
  float below = 1.0 - smoothstep(vD.z - SEARCH_FADE, vD.z, o.y + d.y * sc);
  // (its power: none of its own, state 0, what is near the camera: the blackout)
  return vec3(0.75, 0.82, 1.0) * exp(-dist * dist / (width * width)) * (45.0 / width) * exp(-sc / 14000.0) * SEARCH_GLOW * below * stateOf(vB.w);
}

const float BEAM = 0.0006;   // how bright the beam is in the haze
uniform int uBeamSteps;      // its steps through the beam (renderer.js LEVELS)
vec3 beamColor(vec3 p) {
  vec3 rd = normalize(p - uCamPos);
  vec3 lo = vA.xyz - vec3(vB.x * 0.5, 0.0, vB.z * 0.5), hi = lo + vB.xyz;
  // (never 1 / 0: a ray exactly along an axis)
  vec3 inv = 1.0 / mix(rd, sign(rd + 1e-9) * 1e-6, lessThan(abs(rd), vec3(1e-6)));
  vec3 tA = (lo - uCamPos) * inv, tB = (hi - uCamPos) * inv;
  float tIn = max(max(min(tA.x, tB.x), min(tA.y, tB.y)), min(tA.z, tB.z));
  float tOut = min(min(max(tA.x, tB.x), max(tA.y, tB.y)), max(tA.z, tB.z));
  tIn = max(tIn, 0.0);
  if (tOut <= tIn) return vec3(0.0);
  vec3 L = vC.xyz;
  bool alongZ = vC.w > 0.0;           // the screen faces along x: it stands along z
  float slot = abs(vC.w) - 1.0;
  float hw = vD.w, hh = vD.w * 9.0 / 16.0;
  // (20 steps; fewer at the lowest quality levels: uBeamSteps, renderer.js)
  const int STEPS = 20;
  int steps = min(uBeamSteps, STEPS);
  float ds = (tOut - tIn) / float(steps);
  float jitter = hash21(gl_FragCoord.xy + fract(uTime) * 37.0);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < STEPS; i++) {
    if (i >= steps) break;
    vec3 q = uCamPos + rd * (tIn + (float(i) + jitter) * ds);
    float la = alongZ ? L.x : L.z, qa = alongZ ? q.x : q.z;
    float s = (qa - la) / (vD.x - la);      // 0 at the lens, 1 at the screen
    if (s < 0.03 || s > 1.0) continue;
    float lb = alongZ ? L.z : L.x, qb = alongZ ? q.z : q.x;
    vec2 uv = vec2((lb + (qb - lb) / s - vD.y) / (2.0 * hw) + 0.5, (L.y + (q.y - L.y) / s - vD.z) / (2.0 * hh) + 0.5);
    vec2 edge = min(uv, 1.0 - uv);
    if (edge.x < 0.0 || edge.y < 0.0) continue;
    float soft = smoothstep(0.0, 0.05, min(edge.x, edge.y));
    vec3 col = filmPicture(slot, uv, 5.0) + 0.05;
    // dust: specks in a grid drifting slowly up and along
    vec3 g = floor(q / 22.0 + vec3(0.0, uTime * 0.35, uTime * 0.2));
    float dust = step(0.9985, hash21(g.xy * 0.37 + g.z * 1.91)) * 6.0;
    sum += col * (1.0 + dust) * soft / (s * s + 0.12);
  }
  return clamp(sum * ds * BEAM * stateOf(vB.w), 0.0, 20.0);
}

// Glass (generate.js glassBox): the sky mirrored, more at a grazing view,
// the lights' highlights, a faint glow of its tint; its frame (the box's
// edges and a grid of mullions) opaque. Returns the light it sends and
// how much it hides of what is behind (it is drawn over the rest).
vec4 glassColor(vec3 p, vec3 n, vec3 v) {
  float fresnel = 0.04 + 0.96 * pow5(1.0 - max(dot(n, v), 0.0));
  vec3 q = vLocal * vB.xyz;  // on the box, in world units: x, z from its middle, y from its base
  vec2 a, lo, hi;            // on this face: where, and its edges
  if (abs(n.x) > 0.5) { a = q.zy; lo = vec2(-0.5 * vB.z, 0.0); hi = vec2(0.5 * vB.z, vB.y); }
  else if (abs(n.y) > 0.5) { a = q.xz; lo = -0.5 * vB.xz; hi = 0.5 * vB.xz; }
  else { a = q.xy; lo = vec2(-0.5 * vB.x, 0.0); hi = vec2(0.5 * vB.x, vB.y); }
  vec2 toEdge = min(a - lo, hi - a);
  vec2 toBar = abs(fract(a / vD.x + 0.5) - 0.5) * vD.x;
  vec2 fw = fwidth(a) + 1e-3;
  float edge = 1.0 - smoothstep(vD.y * 1.5, vD.y * 1.5 + fw.x + fw.y, min(toEdge.x, toEdge.y));
  vec2 bar = 1.0 - smoothstep(vec2(vD.y * 0.5), vD.y * 0.5 + fw, toBar);
  // the mullions fade out when smaller than a pixel
  float frame = max(edge, max(bar.x, bar.y) * (1.0 - smoothstep(0.3, 0.8, max(fw.x, fw.y) / vD.x)));
  // the pane's light and the frame's colour each cost a loop over the
  // lights: mix() below needs the pane's only where frame < 1 and the
  // frame's only where frame > 0, so most pixels compute one of them
  vec3 light = vec3(0.0), frameColor = vec3(0.0);
  if (frame < 1.0) light = skyReflect(reflect(-v, n)) * fresnel * 1.3 + shade(p, n, v, vec3(0.0), 1.0, 400.0, 0.0) + vC.rgb * vD.z;
  float alpha = clamp(vC.w + fresnel * 0.55, 0.0, 0.95);
  if (frame > 0.0) frameColor = shade(p, n, v, vec3(0.05), 0.4, 60.0, 0.0);
  return vec4(mix(light, frameColor, frame), mix(alpha, 1.0, frame));
}

void main() {
  float kind = vA.w;
  vec3 p = vWorld;
  vec3 n = vNormal;
  vec3 v = normalize(uCamPos - p);
  // half a pixel's size here, along x, y, z (lightCover; outside any
  // branch: the graphics card needs the neighbouring pixels for it)
  vec3 halfPixel = max(fwidth(p) * 0.5, vec3(1e-3));
  if (kind == 11.0) {
    // a searchlight's beam: light added, dimmed by the fog before it (less
    // than a thing is: it is the fog itself, lit)
    vec3 dv = p - uCamPos;
    float d = length(dv);
    float through = sqrt(exp(-fogDepth(dv / d, d)) * (1.0 - haze(d)));
    outColor = vec4(searchColor(p) * through * uEncode, 0.0);
    return;
  }
  if (kind == 10.0) {
    // a drive-in's beam: light added (alpha 0), dimmed by the fog before it
    vec3 dv = p - uCamPos;
    float d = length(dv);
    float through = exp(-fogDepth(dv / d, d)) * (1.0 - haze(d));
    outColor = vec4(beamColor(p) * through * uEncode, 0.0);
    return;
  }
  if (kind == 8.0) {
    // glass, over what is behind: what fog lies before it dims it
    vec4 g = glassColor(p, n, v);
    vec3 dv = p - uCamPos;
    float d = length(dv);
    float through = exp(-fogDepth(dv / d, d)) * (1.0 - haze(d));
    outColor = vec4(g.rgb * through * uEncode, g.a * through);
    return;
  }
  vec3 color;
  if (kind == 2.0 || (kind == 5.0 && vC.w >= 0.0)) {
    color = vC.rgb * vC.w * lightCover(p, n, halfPixel);
    if (kind == 2.0) color *= stateOf(vB.w);  // cars keep their lights
  } else {
    Surface s;
    if (kind == 0.0) s = building(p, n, v);
    else if (kind == 1.0) s = Surface(vC.rgb, 0.04 + vC.w * 0.5, 16.0 + vC.w * 120.0, 0.0, vec3(0.0));
    else if (kind == 3.0) s = signBoard(n);
    else if (kind == 4.0) s = ground(p, n, v);
    else if (kind == 5.0) s = Surface(vC.rgb, 0.6, 90.0, 0.0, vec3(0.0));  // a car's body
    else s = screen(n, kind == 9.0);
    color = s.emit + shade(p, n, v, s.albedo, s.spec, s.gloss, s.wet);
  }
  outColor = vec4(applyFog(color, p) * uEncode, 1.0);
}
`;

// ---------------------------------------------------------------- full screen

// one triangle covering the screen (no data needed: from the vertex number)
export const FULLSCREEN_VS = `
out vec2 vUv;
out vec2 vNdc;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p;
  vNdc = p * 2.0 - 1.0;
  // at the far end of the depth range: the sky, behind everything
  gl_Position = vec4(vNdc, FAR, 1.0);
}
`;

// the sky: dark, a deck of low clouds lit from below by the city, the
// moon behind them, haze at the horizon, the lights' glow in it
export const SKY_FS = `
${COMMON}
${LIGHTS}
in vec2 vNdc;
uniform mat4 uInvViewProj;
uniform vec3 uMoonDir;
uniform vec3 uMoonColor;
uniform vec3 uZenith;
uniform vec3 uCloudLit;
uniform float uTime;
uniform float uEncode;
out vec4 outColor;

// The searchlights (generate.js searchlights): each beam turning in a slow
// circle, tilted from straight up (uSearch: its lamp, its angle at time 0;
// uSearchMove: how fast it turns, its tilt). Seen in the haze, a soft
// shaft, wider and fainter as it goes up, hidden above the clouds where
// they are; and its spot on the clouds, moving round with it.
const int SEARCH = 6;
const float SEARCH_SHAFT = 0.5, SEARCH_SPOT = 0.7;   // how bright
const float SEARCH_FADE = 1500.0;   // (the same as SCENE_FS SEARCH_FADE)
uniform int uSearchCount;
uniform vec4 uSearch[SEARCH];
uniform vec4 uSearchMove[SEARCH];
vec3 searchlights(vec3 ro, vec3 rd, vec2 cloudAt, float cloud) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < SEARCH; i++) {
    if (i >= uSearchCount) break;
    vec3 o = uSearch[i].xyz;
    float a = uSearch[i].w + uSearchMove[i].x * uTime, tilt = uSearchMove[i].y;   // (still: speed 0, renderer.js)
    vec3 d = vec3(cos(a) * sin(tilt), cos(tilt), sin(a) * sin(tilt));
    // where the view ray passes nearest the beam's axis
    vec3 w0 = ro - o;
    float b = dot(rd, d), dd = dot(rd, w0), e = dot(d, w0);
    float den = max(1.0 - b * b, 1e-4);
    float tc = (b * e - dd) / den;   // along the view ray
    float sc = (e - b * dd) / den;   // along the beam
    if (tc > 0.0 && sc > 0.0) {
      float dist = length(w0 + rd * tc - d * sc);
      float width = 45.0 + sc * 0.035;
      float shaft = exp(-dist * dist / (width * width)) * (45.0 / width) * exp(-sc / 14000.0);
      // (below the clouds: drawn with the glass, searchColor; over the last
      // SEARCH_FADE under them, the two cross-fade: no seam)
      shaft *= smoothstep(7500.0 - SEARCH_FADE, 7500.0, o.y + d.y * sc) * (1.0 - cloud);
      sum += vec3(0.75, 0.82, 1.0) * shaft * SEARCH_SHAFT;
    }
    // its spot where it meets the clouds
    if (cloud > 0.0) {
      vec2 h = o.xz + d.xz * ((7500.0 - o.y) / d.y);
      float r = length(cloudAt - h);
      sum += vec3(0.8, 0.85, 1.0) * exp(-r * r / (650.0 * 650.0)) * cloud * SEARCH_SPOT;
    }
  }
  return sum;
}

void main() {
  vec4 a = uInvViewProj * vec4(vNdc, -1.0, 1.0);
  vec4 b = uInvViewProj * vec4(vNdc, 1.0, 1.0);
  vec3 rd = normalize(b.xyz / b.w - a.xyz / a.w);
  float up = max(rd.y, 0.0);
  vec3 sky = mix(uFogColor * 1.4, uZenith, smoothstep(0.0, 0.6, up));
  float m = max(dot(rd, uMoonDir), 0.0);
  float cloud = 0.0;
  vec2 cloudAt = vec2(1e9);   // where the view ray meets the clouds (x, z)
  if (rd.y > 0.005) {
    float t = (7500.0 - uCamPos.y) / rd.y;
    cloudAt = uCamPos.xz + rd.xz * t;
    vec2 q = cloudAt / 7000.0;
    cloud = smoothstep(0.38, 0.85, fbm(q + vec2(uTime * 0.003, 0.0)));
    cloud *= exp(-t / 90000.0);
    // lit from below by the city; the side toward the moon a little brighter
    sky = mix(sky, uCloudLit * (1.0 + 2.0 * pow(m, 8.0)), cloud * 0.9);
  }
  // dim stars, where the haze and the clouds let them through
  vec3 sp = rd * 260.0;
  vec3 starCell = floor(sp);
  float hs = fract(sin(dot(starCell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  if (hs > 0.982) {
    vec3 at = starCell + vec3(fract(hs * 13.1), fract(hs * 71.7), fract(hs * 37.3));
    float star = smoothstep(0.3, 0.0, length(sp - at)) * (0.35 + 0.65 * fract(hs * 911.0));
    star *= 0.75 + 0.25 * sin(uTime * (1.0 + hs * 3.0) + hs * 50.0);  // twinkling
    sky += vec3(0.85, 0.9, 1.0) * star * 0.6 * smoothstep(0.06, 0.35, rd.y) * (1.0 - cloud);
  }
  sky += searchlights(uCamPos, rd, cloudAt, cloud);
  float disc = smoothstep(0.99965, 0.99985, m);
  sky += uMoonColor * (disc * 9.0 + pow(m, 600.0) * 0.6 + pow(m, 24.0) * 0.05) * (1.0 - 0.85 * cloud);
  sky = mix(uFogColor, sky, smoothstep(-0.02, 0.18, rd.y));
  sky += fogGlow(rd, 40000.0);
  outColor = vec4(sky * uEncode, 1.0);
}
`;

// ---------------------------------------------------------------- bloom

// Bloom: the bright parts, blurred wide, added back: the glow around
// lights. Made by halving the picture several times (each step blurs),
// then growing it back and adding the steps up.
// The pictures may fill only part of their textures (renderer.js: a lower
// resolution is drawn into the lower-left corner, the textures keep their
// size): uUsed is that part, 0..1 of the texture across and up. vUv 0..1
// (the whole picture drawn) maps to 0..uUsed, and no sample reaches past
// it: as if its edge were the texture's.
export const DOWN_FS = `
precision highp float;
in vec2 vUv;
uniform sampler2D uSrc;
uniform vec2 uTexel;  // the size of a texel of uSrc
uniform vec2 uUsed;   // the part of uSrc in use
uniform bool uFirst;
out vec4 outColor;
// (on the first step, a pixel not a number, or infinite, counts as black:
// one such pixel, spread by the steps, would flash the whole screen)
vec3 s(vec2 o) {
  vec3 c = texture(uSrc, clamp(vUv * uUsed + o * uTexel, 0.5 * uTexel, uUsed - 0.5 * uTexel)).rgb;
  return uFirst && (any(isnan(c)) || any(isinf(c))) ? vec3(0.0) : c;
}
// on the first step, a tiny very bright dot weighs less (no flickering sparkles)
vec3 karis(vec3 c) { return c / (1.0 + max(c.r, max(c.g, c.b)) * 0.25); }
void main() {
  vec3 a = s(vec2(-2, 2)), b = s(vec2(0, 2)), c = s(vec2(2, 2));
  vec3 d = s(vec2(-2, 0)), e = s(vec2(0, 0)), f = s(vec2(2, 0));
  vec3 g = s(vec2(-2, -2)), h = s(vec2(0, -2)), i = s(vec2(2, -2));
  vec3 j = s(vec2(-1, 1)), k = s(vec2(1, 1)), l = s(vec2(-1, -1)), m = s(vec2(1, -1));
  vec3 color;
  if (uFirst) {
    color = karis((j + k + l + m) * 0.25) * 0.5 + karis((a + b + d + e) * 0.25) * 0.125
          + karis((b + c + e + f) * 0.25) * 0.125 + karis((d + e + g + h) * 0.25) * 0.125
          + karis((e + f + h + i) * 0.25) * 0.125;
  } else {
    color = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  }
  outColor = vec4(color, 1.0);
}
`;

export const UP_FS = `
precision highp float;
in vec2 vUv;
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform vec2 uUsed;   // the part of uSrc in use (as in DOWN_FS)
uniform float uRadius;
uniform float uShare;  // how much of this wider blur is added to the step before
out vec4 outColor;
vec3 s(vec2 o) { return texture(uSrc, clamp(vUv * uUsed + o, 0.5 * uTexel, uUsed - 0.5 * uTexel)).rgb; }
void main() {
  vec2 o = uTexel * uRadius;
  vec3 c = s(vec2(0.0)) * 4.0;
  c += (s(vec2(-o.x, 0)) + s(vec2(o.x, 0)) + s(vec2(0, -o.y)) + s(vec2(0, o.y))) * 2.0;
  c += s(vec2(-o.x, -o.y)) + s(vec2(o.x, -o.y)) + s(vec2(-o.x, o.y)) + s(vec2(o.x, o.y));
  outColor = vec4(c / 16.0 * uShare, 1.0);
}
`;

// ---------------------------------------------------------------- final picture

// HDR -> screen: exposure, bloom, a filmic curve (ACES: bright colours burn
// toward white, as on film), a grade that keeps the dark parts close to
// black and white, a vignette, a little film grain, the rare glitch, and less colour
// while a panel is read.
export const COMPOSITE_FS = `
${COMMON}
in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uBloom;
// the part of each texture in use, and the size of its texels (as in
// DOWN_FS): a picture drawn at a lower resolution is stretched to the
// screen here, smoothly (the graphics card blends neighbouring texels)
uniform vec2 uSceneUsed;
uniform vec2 uSceneTexel;
uniform vec2 uBloomUsed;
uniform vec2 uBloomTexel;
uniform float uExposure;
uniform float uBloomStrength;
uniform float uDecode;
uniform float uTime;
uniform float uGlitch;
uniform float uDesaturate;   // 0 .. 1: how far toward grey (a panel being read)
out vec4 outColor;

vec3 hdr(vec2 uv) {
  vec2 a = clamp(uv * uSceneUsed, 0.5 * uSceneTexel, uSceneUsed - 0.5 * uSceneTexel);
  vec2 b = clamp(uv * uBloomUsed, 0.5 * uBloomTexel, uBloomUsed - 0.5 * uBloomTexel);
  vec3 scene = texture(uScene, a).rgb;
  if (any(isnan(scene)) || any(isinf(scene))) scene = vec3(0.0);   // (as in DOWN_FS)
  return (scene + texture(uBloom, b).rgb * uBloomStrength) * uDecode;
}
vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

void main() {
  vec2 uv = vUv;
  if (uGlitch > 0.0) {
    // a few horizontal bands slip sideways
    float band = floor(uv.y * 34.0);
    float frame = floor(uTime * 24.0);
    if (hash11(band + frame * 7.0) < 0.35 * uGlitch) uv.x += (hash11(band * 3.1 + frame) - 0.5) * 0.06 * uGlitch;
  }
  vec2 fromCentre = uv - 0.5;
  float split = 0.0015 + 0.008 * uGlitch;  // colours drift apart toward the edges
  vec3 c = vec3(hdr(uv - fromCentre * split).r, hdr(uv).g, hdr(uv + fromCentre * split).b);
  c *= uExposure;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, 0.5 + 0.5 * smoothstep(0.04, 0.7, l));
  c = aces(c);
  // toward grey of the same brightness (after the curve: what the eye sees)
  c = mix(c, vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), uDesaturate);
  c *= 1.0 - 0.4 * pow(length(fromCentre) * 1.3, 2.4);
  c = pow(c, vec3(1.0 / 2.2));
  c += (hash21(gl_FragCoord.xy + fract(uTime * 7.3) * 113.0) - 0.5) * 0.03;
  outColor = vec4(c, 1.0);
}
`;
