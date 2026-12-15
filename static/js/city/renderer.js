/*
  Draws the city of the CV page with WebGL2 (static/js/cv.js drives it).

  Each frame, in order:
  1. States: how lit each sign, lamp and blinking light is now (they power
     on in a wave, a few flicker), sent to the graphics card.
  2. Lights: of the ~150 lights of the city, the MAX_LIGHTS that matter
     most around the camera are given to the shaders.
  3. Shadows, only when the panels' places changed: the depth of the city
     seen from the moon, and from the big sign next to each panel (the
     HEROES signs nearest what the camera sees: assignSpots).
  4. The city, into an HDR image (brighter than white allowed): first its
     depth only, then its colour (so each pixel's costly colour is computed
     once), then the sky behind, then the glass over all (see-through).
     Only the cells of the city the camera sees, the nearest first, and of
     a far cell only what is big enough to be seen (prepare.js); each cell
     with only the lights that can reach it (lightMask).
  5. Bloom: the bright parts blurred wide.
  6. The final picture on screen (shaders.js COMPOSITE_FS).

  Quality follows the computer, as a level (LEVELS): multisampling, then
  fewer pixels, and on a slow device only, fewer lights. The images are
  made once at the screen's size; a lower level draws into a smaller part
  of them, stretched to the screen at the end (COMPOSITE_FS), so a change
  of level costs nothing and can happen at any frame. Two levels at a time:
  - `level`, while the camera moves: the best that holds 60 frames a
    second (pickLevel measures it, adapt follows it: too slow, down a
    level; fast again for a while, back up, but not to a level it had to
    leave twice);
  - `restLevel`, while the camera rests at a panel (render's `resting`):
    the best that holds 30 frames a second, so a panel being read has the
    city at its best; the resolution glides back up when the camera
    stops, and drops at once when it moves (unseen then).

  Made in steps, so the page never freezes for long: the constructor (the
  graphics card's context), init() (the shaders, one program per task),
  load(city) (the city's data, a piece per task), warm() (one hidden
  frame: the driver's last work), pickLevel() (how fast this computer is).
*/

import { programs, nextTask, texture, shadowTexture, framebuffer, multisampleFramebuffer, deleteFramebuffer, unitBox } from './gl.js';
import { SCENE_VS, SCENE_FS, DEPTH_FS, FULLSCREEN_VS, SKY_FS, DOWN_FS, UP_FS, COMPOSITE_FS } from './shaders.js';
import { KIND, FLOATS, STEPS, HOME_GRID, HOME_ZERO } from './format.js';
import { paintAtlas } from './atlas.js';
import { Films } from './films.js';
import { multiply, perspective, ortho, lookAt, invertPose, transformPoint, normalize, linearColor, hash } from './math.js';

// The blackout's wave (the same as SCENE_FS gridAt: keep them alike): how
// lit a thing is, d units from where a switch was, `since` s after it
// (on: the power back; jitter 0..1; calm: no flicker). It reaches a thing
// d / GRID_SPEED s after the switch (GRID_MAX s at the latest).
const GRID_SPEED = 2600, GRID_MAX = 6;
const LIGHT_SPEED = 7000;   // generate.js waveDelay: units of the ways a second of delay
function gridAt(on, since, d, jitter, calm) {
  const x = since - Math.min(d / GRID_SPEED, GRID_MAX) - jitter * 0.5;
  const flick = calm ? 1 : hash(Math.floor(x * 14) + jitter * 71) % 1 > 0.5 ? 1 : 0;
  if (on) return x < 0 ? 0 : x < 0.7 ? 0.05 + 0.95 * flick : 1;
  return x < 0 ? 1 : x < 0.6 ? (flick && hash(Math.floor(x * 14) + jitter * 13) % 1 > x / 0.6 ? 1 : 0.08) : 0;
}

const HEROES = 6;          // signs with shadows at a time: the nearest (assignSpots)
const LAMP_ROWS = 12;      // rows of street lamps the shader knows (generate.js lampRow)
const SPOT_COLS = 3;       // their shadow maps, side by side in one texture
const SPOT_ROWS = 2;
// the bloom: how much of each wider blur is added to the one before. Below
// 1 the halos round the lights stay, and the widest blurs, as wide as the
// screen, no longer lay a grey veil over the dark walls near the camera.
const BLOOM_SHARE = 0.8;
const ALL_LIGHTS = 0xffffffff;   // a light mask with every light in it (lightMask)

// The quality levels: share of the screen's pixels drawn (across and up),
// multisampling (smooth edges), share of the lights. The resolution goes
// first; the lights only on slow devices, at the bottom (measured: fewer
// pixels save the most for what they cost to the eye). The rooms behind
// the windows, the soft shadows, the whole bloom and the far details stay
// at every level: leaving them out saved 1% or less of a frame on a
// computer's graphics card. At the bottom only (a weak phone, a computer
// without a graphics card), where the boxes themselves weigh: `lod`, the
// smallest thing drawn far away in pixels (visibleRuns: 1 elsewhere), and
// the lights glowing in the fog follow the share of the lights (LIGHTS
// inscatter: 8 at most), and a drive-in's beam takes half its steps (from
// level 6, shaders.js beamColor). The last level lets such a device show the night
// rather than the plain CV (cv.js: too slow at the last level, plain).
const LEVELS = [
  { scale: 1, samples: true, lights: 1, lod: 1 },
  { scale: 1, samples: false, lights: 1, lod: 1 },
  { scale: 0.85, samples: false, lights: 1, lod: 1 },
  { scale: 0.72, samples: false, lights: 1, lod: 1 },
  { scale: 0.66, samples: false, lights: 1, lod: 1 },
  { scale: 0.6, samples: false, lights: 0.8, lod: 1 },
  { scale: 0.5, samples: false, lights: 0.6, lod: 1.5 },
  { scale: 0.42, samples: false, lights: 0.45, lod: 2 },
  { scale: 0.36, samples: false, lights: 0.35, lod: 3 },
];

export class CityRenderer {
  // canvas: the <canvas>; palette: colours from theme.css; options.calm: no
  // flicker nor blink (visitors who ask for less motion); options.light: a
  // phone. Then init(), load(city), warm(), pickLevel().
  constructor(canvas, { palette, calm = false, light = false }) {
    // (the browser chooses the graphics card: a laptop's powerful one is
    // not woken for a CV page; the quality follows what it can do)
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false });
    if (!gl) throw new Error('no WebGL2');
    this.gl = gl;
    this.canvas = canvas;
    this.calm = calm;
    this.light = light;
    this.lost = false;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (!this.disposing) this.lost = true; });

    // HDR needs drawing into half-float images; without, 8-bit ones with
    // the colours divided by 8 (less smooth, still working)
    this.hdr = !!gl.getExtension('EXT_color_buffer_float');
    this.encode = this.hdr ? 1 : 1 / 8;
    this.colorFormat = this.hdr ? gl.RGBA16F : gl.RGBA8;
    this.colorType = this.hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    this.aniso = gl.getExtension('EXT_texture_filter_anisotropic');

    this.maxLights = light ? 12 : 28;
    // multisampling at most 2x (on an HDR picture each sample is costly in
    // memory; the bloom and the fog soften the edges anyway); never on a phone
    this.maxSamples = light || !this.hdr ? 0 : Math.min(2, gl.getParameter(gl.MAX_SAMPLES));
    // the most pixels drawn: a 1440p screen on a computer, about a phone's
    // screen at twice its CSS size (render: a level draws a share of them)
    this.maxPixels = light ? 1.2e6 : 3.7e6;
    this.lodPixels = 1;   // the smallest thing drawn far away, in pixels on screen (visibleRuns; LEVELS lod)
    // the quality levels (LEVELS): measured by pickLevel, from the best
    // (a phone has no multisampling: its best is level 1)
    this.level = light ? 1 : 0;
    this.restLevel = this.level;
    this.drops = LEVELS.map(() => 0);   // how many times each level was left, too slow
    this.applyLevel();
    this.scaleNow = LEVELS[this.level].scale;   // the share of the pixels drawn now (render: it glides)

    // ---- colours (linear light)
    const c = (name) => linearColor(palette[name]);
    this.colors = {
      fog: c('fog'), zenith: c('sky'), cloud: c('cloud'), moon: c('moon').map((v) => v * 0.9),
      ambient: c('ambient'), warm: c('warm'), cool: c('cool'),
    };

    // where the lights glow: the camera's position (setCamera)
    this.camPos = [0, 400, 0];
    this.view = null;
    this.frameTimes = [];
    this.cpuTimes = [];
    this.restTimes = [];
    this.goodWindows = 0;
    // its time on the graphics card, where it can tell (adapt)
    this.timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.queries = [];
    this.gpuTimes = this.timer ? [] : null;
    // what the last frame took (cv.js ?debug)
    this.stats = { cpu: 0, gpu: null, runs: 0, boxes: 0, draws: 0, level: 0, rest: 0, scale: 1 };
    this.draws = 0;
    this.resize();
  }

  // the shaders, compiled without freezing the page (gl.js programs): the
  // biggest first, each in its own task
  async init() {
    // (the last two as GLSL decimals: "200.0")
    const defines = { MAX_LIGHTS: this.maxLights, HEROES, LAMP_ROWS, HOME_GRID: HOME_GRID.toFixed(1), HOME_ZERO: HOME_ZERO.toFixed(1) };
    Object.assign(this, await programs(this.gl, {
      scene: [SCENE_VS, SCENE_FS, defines],
      depth: [SCENE_VS, DEPTH_FS, defines],
      sky: [FULLSCREEN_VS, SKY_FS, { ...defines, FAR: '1.0' }],
      down: [FULLSCREEN_VS, DOWN_FS, { FAR: '0.0' }],
      up: [FULLSCREEN_VS, UP_FS, { FAR: '0.0' }],
      composite: [FULLSCREEN_VS, COMPOSITE_FS, { FAR: '0.0' }],
    }));
  }

  // The city, ready (prepare.js makeCity, made in city/worker.js), handed to
  // the graphics card a piece per task: its boxes, its glass, the words of
  // its signs (a big picture to paint and upload), its shadow maps.
  async load(city) {
    const gl = this.gl;
    this.city = city;
    this.cells = city.cells;
    this.always = city.always;
    this.lights = city.lights;
    this.heroes = [];
    for (const l of city.lights) {
      l.dir = normalize(l.dir[0] || l.dir[1] || l.dir[2] ? l.dir : [0, -1, 0]);
      // a sign next to a panel lights it through a 140° cone (cos 70°),
      // the angle of its shadow map's lens
      if (l.hero >= 0) { l.cone = 0.34; this.heroes[l.hero] = l; }
    }
    this.panelLights = [];

    // ---- geometry: the unit box, the city's instances, the panels' instances
    const boxMesh = unitBox();
    this.boxIndices = boxMesh.count;   // (three faces of a box: gl.js unitBox)
    const boxBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, boxBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, boxMesh.vertices, gl.STATIC_DRAW);
    const indexBuffer = gl.createBuffer();

    // the city's boxes, in cells (prepare.js)
    this.count = city.count;

    const makeVao = (instanceData, usage) => {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, boxBuffer);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, boxMesh.indices, gl.STATIC_DRAW);
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, instanceData, usage);
      for (let i = 0; i < 4; i++) {
        gl.enableVertexAttribArray(2 + i);
        gl.vertexAttribPointer(2 + i, 4, gl.FLOAT, false, FLOATS * 4, i * 16);
        gl.vertexAttribDivisor(2 + i, 1);
      }
      gl.bindVertexArray(null);
      return { vao, buffer };
    };
    const cityBoxes = makeVao(city.instances, gl.STATIC_DRAW);
    this.cityVao = cityBoxes.vao;
    this.cityBuffer = cityBoxes.buffer;
    const panels = makeVao(new Float32Array(FLOATS * 8), gl.DYNAMIC_DRAW);
    this.panelVao = panels.vao;
    this.panelBuffer = panels.buffer;
    this.panelCount = 0;
    // light trails (setTrails): glowing lines, a few hundred at most
    this.trailMax = 600;
    const trails = makeVao(new Float32Array(FLOATS * this.trailMax), gl.DYNAMIC_DRAW);
    this.trailVao = trails.vao;
    this.trailBuffer = trails.buffer;
    this.trailData = new Float32Array(FLOATS * this.trailMax);
    this.trailCount = 0;
    this.emptyVao = gl.createVertexArray();  // the full-screen triangle needs no data
    await nextTask();

    // the glass, drawn last, the farthest first so the nearer is over it:
    // four orders, for looking down a street along -z, +z, -x or +x (the
    // side streets run along x); the one for the camera's way is used
    this.glassCount = city.glassCount;
    this.glassVaos = {};
    if (this.glassCount) {
      const order = (key, sign) => {
        const idx = [...Array(city.glassCount).keys()].sort((a, b) => sign * (city.glass[a * FLOATS + key] - city.glass[b * FLOATS + key]));
        const out = new Float32Array(city.glass.length);
        idx.forEach((from, i) => out.set(city.glass.subarray(from * FLOATS, from * FLOATS + FLOATS), i * FLOATS));
        return makeVao(out, gl.STATIC_DRAW).vao;
      };
      // looking along -z the farthest are at the lowest z: first
      this.glassVaos = { '-z': order(2, 1), '+z': order(2, -1), '-x': order(0, 1), '+x': order(0, -1) };
    }
    await nextTask();

    // ---- textures: the signs' words (painted, then uploaded in a task of
    // its own), the states
    const words = paintAtlas(city.atlas, this.light ? 0.5 : 1);
    await nextTask();
    this.atlas = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, words);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (this.aniso) gl.texParameterf(gl.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(this.aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    // the drive-ins' pictures (films.js): their videos neither on a phone
    // nor when less motion is asked
    this.films = new Films(gl, city.films ?? [], { video: !this.light && !this.calm });
    // the searchlights, for the sky's shader (6 at most: SKY_FS SEARCH)
    const lights = (city.searchlights ?? []).slice(0, 6);
    this.search = { count: lights.length, at: new Float32Array(24), move: new Float32Array(24) };
    lights.forEach((l, i) => {
      this.search.at.set([...l.pos, l.phase], i * 4);
      this.search.move.set([this.calm ? 0 : l.speed, l.tilt, 0, 0], i * 4);
    });
    await nextTask();

    this.stateRows = Math.ceil(city.states.length / 256);
    this.stateData = new Float32Array(256 * this.stateRows);
    this.states = texture(gl, 256, this.stateRows, gl.R32F, gl.RED, gl.FLOAT, gl.NEAREST);

    // ---- shadow maps
    // (2048: about 22 units, a quarter of a storey, a texel over a city
    // 46 000 long; a longer one gets a bigger map on a computer, up to 4096,
    // for the same sharpness; a phone keeps 2048)
    const { firstZ, lastZ } = city.bounds;
    const moonSize = this.light ? 2048 : Math.min(4096, Math.max(2048, Math.ceil(2048 * (firstZ - lastZ) / 46300 / 256) * 256));
    this.moonMap = shadowTexture(gl, moonSize, moonSize);
    this.moonFb = framebuffer(gl, null, this.moonMap);
    const tile = this.light ? 512 : 1024;
    this.spotMap = shadowTexture(gl, tile * SPOT_COLS, tile * SPOT_ROWS);
    this.spotFb = framebuffer(gl, null, this.spotMap);
    this.tile = tile;
    this.spotVP = new Float32Array(16 * HEROES);
    // which sign has which tile of the spot map, and whose map is drawn in it
    this.tileOf = new Map();                       // sign (its panel) -> tile
    this.tileHero = new Array(HEROES).fill(-1);    // tile -> sign
    this.spotReady = new Set();
    // the moon: low, down the street and to the right
    this.moonDir = normalize([0.38, 0.42, -1]);
    this.moonVP = this.makeMoonVP();
    this.moonDirty = true;
    this.panelsCast = true;
    this.spotQueue = [];
    // the spot map starts empty (no shadow: depth 1)

    // the street lamps, for the shader: the same every frame
    const lamps = city.lamps, rows = lamps.rows.slice(0, LAMP_ROWS);
    this.lampRows = new Float32Array(LAMP_ROWS * 4);
    this.lampCounts = new Float32Array(LAMP_ROWS * 2);
    rows.forEach((r, k) => { this.lampRows.set([r.axis, r.c, r.from, r.step], k * 4); this.lampCounts.set([r.count, r.base], k * 2); });
    this.lampRowCount = rows.length;
    this.lampColor = lamps.color.map((c) => c * lamps.power);
  }

  // one frame, black, unseen (the scene is still hidden): the driver
  // finishes its work on the programs and the shadows are drawn, now
  // rather than on the first frame that shows
  warm(cameraMatrix, fovy) {
    this.setCamera(cameraMatrix, fovy);
    // all the shadows now: the moon's, every sign's near the camera
    this.assignSpots();
    this.spotQueue = [...this.tileOf.keys()];
    while (this.moonDirty || this.spotQueue.length) this.renderShadows(0);
    // and one light trail, just ahead, unlit (unseen too), kept for the
    // frames of pickLevel: the trails draw over the city without writing
    // depth, a way of drawing the city's own program has nowhere else,
    // which some drivers prepare at its first use, for each kind of
    // picture (with multisampling or not): a freeze at the first flight
    // between two panels (seconds when the processor draws). Now, before
    // the night shows. (cv.js gives the real trails every frame after.)
    const [x, y, z] = this.camPos, ahead = [-this.view[2], -this.view[6], -this.view[10]];
    const at = [x + 400 * ahead[0], y + 400 * ahead[1], z + 400 * ahead[2]];
    this.setTrails([[at[0] - 50, at[1], at[2], at[0] + 50, at[1], at[2], 0, 0, 0, 0]]);
    this.render(0, { exposure: 0, adapt: false });
    // (multisampled: one frame without too (LEVELS[1], the same size), the
    // kind of picture the first drop of quality brings (adapt): its ways of
    // drawing prepared now, not at that drop, when frames are already late)
    if (this.msaaFb && LEVELS[this.level].samples) {
      const level = this.level;
      this.level = 1;
      this.render(0, { exposure: 0, adapt: false });
      this.level = level;
    }
    this.frameTimes = [];
    this.lastT = undefined;
  }

  // How long a frame takes here, in ms, the picture finished. A "fence" is
  // put in the graphics card's queue after the frame, and asked once per
  // task whether the card is past it: the page never waits for it (reading
  // a pixel back, as before, froze the page until the card was done).
  async timeFrame() {
    let worst = 0;
    // (at each view given to pickLevel: the slowest counts)
    for (const view of this.views || [null]) {
      if (view) this.setCamera(view, this.fovy);
      worst = Math.max(worst, await this.timeOne());
    }
    return worst;
  }
  async timeOne() {
    const gl = this.gl;
    const t0 = performance.now();
    this.render(0, { exposure: 0, adapt: false });
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    // (WebGL updates the answer only between tasks)
    while (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) await new Promise((resolve) => setTimeout(resolve, 0));
    gl.deleteSync(fence);
    return performance.now() - t0;
  }

  // Before the night shows (the scene still hidden): the best level whose
  // frames take at most `budget` ms here (moving: 60 a second), tried one
  // after the other from the best, a few frames each; and the best of those
  // tried within `restBudget` ms (resting: 30 a second, with room to spare).
  // views: camera poses to time (the heaviest views the visitor sees first);
  // each level counts its slowest. Returns how long a frame takes at the
  // level chosen for moving. restMs: at the resting level (cv.js: over 14
  // ms, it can't hold 60 a second: resting frames come at a steady 30).
  async pickLevel(budget = 14, restBudget = 24, views = null) {
    const measured = [];
    this.views = views;
    for (;;) {
      this.applyLevel();
      this.scaleNow = LEVELS[this.level].scale;   // at once, not gliding
      await this.timeFrame();   // the first at a level is slower: not counted
      const ms = Math.min(await this.timeFrame(), await this.timeFrame());
      measured[this.level] = ms;
      if (ms <= budget || this.level === LEVELS.length - 1) break;
      // how many levels down: the pixels drawn go as the square of the
      // scale; straight to the first level whose pixels would fit the
      // budget, were the frame all pixels (it isn't: a part stays, so
      // that level is tried, and the next if it is still too slow). A slow
      // device measures two or three levels, not eight (each costs it
      // nine frames, before the night shows).
      const scale = LEVELS[this.level].scale;
      let next = this.level + 1;
      while (next < LEVELS.length - 1 && ms * (LEVELS[next].scale / scale) ** 2 > budget) next++;
      this.level = next;
    }
    // the resting level: levels skipped above may hold restBudget; the
    // best of them by the same guess (from the nearest level measured
    // above it) is measured too
    const moving = this.level;
    const above = (L) => { for (let k = L - 1; k >= 0; k--) if (measured[k] !== undefined) return k; return -1; };
    const guess = LEVELS.findIndex((q, L) => {
      if (L >= moving || measured[L] !== undefined) return false;
      const k = above(L);
      return k >= 0 && measured[k] * (q.scale / LEVELS[k].scale) ** 2 <= restBudget;
    });
    const fits = measured.findIndex((ms) => ms !== undefined && ms <= restBudget);
    if (guess >= 0 && (fits < 0 || fits > guess)) {
      this.level = guess;
      this.applyLevel();
      this.scaleNow = LEVELS[this.level].scale;
      await this.timeFrame();
      measured[guess] = Math.min(await this.timeFrame(), await this.timeFrame());
      this.level = moving;
      this.applyLevel();
      this.scaleNow = LEVELS[this.level].scale;
    }
    const rest = measured.findIndex((ms) => ms !== undefined && ms <= restBudget);
    this.restLevel = rest >= 0 && rest < this.level ? rest : this.level;
    this.restMs = measured[this.restLevel];
    this.views = null;
    this.setTrails([]);   // (warm's unseen trail)
    this.frameTimes = [];
    this.lastT = undefined;
    return measured[this.level];
  }

  // the moving level's settings (LEVELS): its share of the lights, used
  // whether moving or resting (more lights at rest would light up the
  // street when the camera stops); the resting level never worse than it
  applyLevel() {
    this.lightShare = LEVELS[this.level].lights;
    if (this.restLevel > this.level) this.restLevel = this.level;
    this.lodPixels = LEVELS[this.level].lod;
  }

  // ------------------------------------------------------------ sizes

  // The images, made at the screen's size (each level draws a share of
  // them, render): made again only when the window's size changes.
  resize() {
    const gl = this.gl;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = this.canvas.clientWidth || window.innerWidth;
    const cssH = this.canvas.clientHeight || window.innerHeight;
    // a phone: a little under its pixels (they are tiny; the city is soft anyway)
    const share = this.light ? 0.82 : 1;
    let w = cssW * dpr * share, h = cssH * dpr * share;
    const limit = Math.sqrt(this.maxPixels / (w * h));
    if (limit < 1) { w *= limit; h *= limit; }
    w = Math.max(2, Math.round(w));
    h = Math.max(2, Math.round(h));
    if (w === this.fullWidth && h === this.fullHeight) return;
    this.fullWidth = w;
    this.fullHeight = h;
    this.canvas.width = w;
    this.canvas.height = h;

    [this.sceneFb, this.msaaFb, this.resolveFb].forEach((fb) => deleteFramebuffer(gl, fb));
    (this.bloom || []).forEach((level) => { gl.deleteTexture(level.tex); deleteFramebuffer(gl, level.fb); });
    if (this.sceneTex) gl.deleteTexture(this.sceneTex);
    if (this.sceneDepth) gl.deleteTexture(this.sceneDepth);

    // the HDR picture and its depth; where multisampling is possible, also
    // a multisampled twin (level 0), copied into the picture once drawn
    this.sceneTex = texture(gl, w, h, this.colorFormat, gl.RGBA, this.colorType);
    this.sceneDepth = texture(gl, w, h, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, gl.NEAREST);
    this.sceneFb = framebuffer(gl, this.sceneTex, this.sceneDepth);
    this.msaaFb = this.maxSamples ? multisampleFramebuffer(gl, w, h, this.colorFormat, this.maxSamples) : null;
    this.resolveFb = this.maxSamples ? framebuffer(gl, this.sceneTex, null) : null;
    // the bloom steps, each half the one before
    this.bloom = [];
    let bw = w, bh = h;
    for (let i = 0; i < (this.light ? 5 : 6); i++) {
      bw = Math.max(1, bw >> 1);
      bh = Math.max(1, bh >> 1);
      const tex = texture(gl, bw, bh, this.colorFormat, gl.RGBA, this.colorType);
      this.bloom.push({ tex, fb: framebuffer(gl, tex, null), w: bw, h: bh, used: [bw, bh] });
    }
  }

  // ------------------------------------------------------------ inputs

  // the camera: its pose (math.js pose) and vertical field of view
  setCamera(worldMatrix, fovy) {
    const aspect = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
    this.view = invertPose(worldMatrix);
    this.proj = perspective(fovy, aspect, 20, 140000);
    this.fovy = fovy;
    this.viewProj = multiply(this.proj, this.view);
    this.camPos = [worldMatrix[12], worldMatrix[13], worldMatrix[14]];
  }

  // The CV panels: [{ matrix (pose), width, height }]. They cast shadows,
  // light the street a little, and the big sign next to each turns toward it.
  // Call it only when their places change (their shadows are redrawn).
  setPanels(panels) {
    const data = new Float32Array(FLOATS * Math.max(1, panels.length));
    this.panelLights = [];
    panels.forEach((panel, i) => {
      const m = panel.matrix;
      const cx = m[12], cy = m[13], cz = m[14];
      const yaw = Math.atan2(m[8], m[10]);
      // a thin box, its base under the middle, turned by its yaw
      data.set([cx, cy - panel.height / 2, cz, KIND.PANEL, panel.width, panel.height, 6, 0, 0, 0, 0, 0, yaw, 0, 0, 0], i * FLOATS);
      // its own soft light, in front of it
      this.panelLights.push({ pos: [cx + m[8] * 90, cy, cz + m[10] * 90], color: [0.75, 0.85, 1], power: 1.1e5 * (panel.glow ?? 1), range: 1800, dir: [0, 0, 0], cone: -2, state: 0, hero: -1 });
      this.panelLights[i].full = 1.1e5;
      const hero = this.heroes[i];
      if (hero) hero.dir = normalize([cx - hero.pos[0], cy - 150 - hero.pos[1], cz - hero.pos[2]]);
    });
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.panelBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    this.panelCount = panels.length;
    // the signs' shadows (the panels in them), one sign per frame
    // (renderShadows); the moon's are the city's only, drawn once
    this.spotQueue = [...this.tileOf.keys()];
  }

  // The shadow maps go to the HEROES signs nearest what the camera sees (a
  // point ahead of it): a sign that comes near takes the tile of one that
  // went away, and its map is drawn (renderShadows, one a frame); until
  // then its light casts no shadow (spotReady), rather than another sign's.
  // Every frame: a score per sign (twenty or so), nothing else while the
  // nearest stay the same.
  assignSpots() {
    const [fx, fy, fz] = this.focus();
    const near = [];
    this.heroes.forEach((h, i) => {
      const d = (h.pos[0] - fx) ** 2 + (h.pos[1] - fy) ** 2 + (h.pos[2] - fz) ** 2;
      near.push([i, d]);
    });
    near.sort((a, b) => a[1] - b[1]);
    const wanted = new Set(near.slice(0, HEROES).map(([i]) => i));
    for (let tile = 0; tile < HEROES; tile++) {
      const i = this.tileHero[tile];
      if (i >= 0 && !wanted.has(i)) {
        this.tileHero[tile] = -1;
        this.tileOf.delete(i);
        this.spotReady.delete(i);
      }
    }
    for (const i of wanted) {
      if (this.tileOf.has(i)) continue;
      const tile = this.tileHero.indexOf(-1);
      this.tileHero[tile] = i;
      this.tileOf.set(i, tile);
      this.spotQueue.push(i);
    }
  }

  // a point ahead of the camera (it looks down): the middle of what it sees
  focus() {
    const [cx, cy, cz] = this.camPos;
    const v = this.view;
    return [cx - (v ? v[2] : 0) * 2500, cy - (v ? v[6] : 0) * 2500, cz - (v ? v[10] : 1) * 2500];
  }

  // Each panel's own light now: [{ level (0..1), pos (null: in its place),
  // flying }]. Flying, it goes with the panel, brighter and neon blue: it
  // lights the street as it passes (no shadow to redraw).
  setPanelGlow(list) {
    list.forEach(({ level, pos, flying }, i) => {
      const l = this.panelLights[i];
      if (!l) return;
      if (!l.home) l.home = l.pos;
      l.pos = pos || l.home;
      l.power = flying ? 3e5 : l.full * level;
      l.color = flying ? [0.3, 0.85, 1] : [0.75, 0.85, 1];
      l.range = flying ? 2600 : 1800;
    });
  }

  // Light trails: [x0, y0, z0, x1, y1, z1, r, g, b, strength] each, glowing
  // lines (a thin box along the line's longest way; the lines are short)
  setTrails(lines) {
    const n = Math.min(lines.length, this.trailMax), d = this.trailData;
    for (let k = 0; k < n; k++) {
      const [x0, y0, z0, x1, y1, z1, r, g, b, strength] = lines[k];
      // long only along the way it goes most, thin across (a line rising
      // fast stays a line, not a wall of light)
      const ax = Math.abs(x1 - x0), ay = Math.abs(y1 - y0), az = Math.abs(z1 - z0);
      const most = Math.max(ax, ay, az);
      const o = k * FLOATS;
      d[o] = (x0 + x1) / 2; d[o + 2] = (z0 + z1) / 2; d[o + 3] = KIND.GLOW;
      d[o + 4] = most === ax ? ax + 8 : 8;
      d[o + 5] = most === ay ? ay + 6 : 6;
      d[o + 6] = most === az && most !== ax ? az + 8 : 8;
      d[o + 1] = (y0 + y1) / 2 - d[o + 5] / 2; d[o + 7] = 0;
      d[o + 8] = r; d[o + 9] = g; d[o + 10] = b; d[o + 11] = strength;
      d[o + 12] = d[o + 13] = d[o + 14] = d[o + 15] = 0;
    }
    this.trailCount = n;
    if (n) {
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.trailBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, d, 0, n * FLOATS);
    }
  }

  // the colour of the sign next to each panel and how lit it is now
  // (cv.js lights the panel's edge with it): { color [r, g, b] in 0..1 sRGB, level, pos }
  heroGlow(i) {
    const hero = this.heroes[i];
    if (!hero) return null;
    return { color: hero.color.map((v) => Math.pow(v, 1 / 2.2)), level: this.stateData[hero.state] || 0, pos: hero.pos };
  }

  // from now on, things power on (t: seconds, the clock render() is given)
  powerOn(t) { this.powerStart = t; }

  // The blackout (cv.js, the light switch): at t the power is cut (on:
  // false), or back (true), in a wave from where the camera is (at: its
  // x, z, and `delay`: when the power-on wave reached it, generate.js
  // waveDelay). What has a state goes by its own delay (how far along the
  // ways it is from the camera), the windows by how far they are (SCENE_FS
  // gridLevel); each flickers as it dies, stutters as it comes back. The
  // cars keep their lights, the moon and the stars stay.
  setPower(on, t, at) {
    if (on === (this.grid?.on ?? true)) return;
    this.grid = { on, t, ...at, prev: this.grid ?? null };
    if (this.grid.prev) this.grid.prev.prev = null;   // (two switches are enough to follow)
  }

  // how lit a thing is by the power (1: as usual, 0: cut), d: how far
  // from where the switches were (a function of a switch), jitter 0..1
  gridLevel(t, d, jitter) {
    const g = this.grid;
    if (!g) return 1;
    const at = (e, since) => gridAt(e.on, since, d(e), jitter, this.calm);
    const now = at(g, t - g.t);
    if (!g.prev) return g.on ? 1 : now;
    const then = at(g.prev, g.t - g.prev.t);
    return g.on ? Math.max(now, then) : Math.min(now, then);
  }

  // how much the credits are on (0..1, cv.js: when the camera comes to them)
  setFinale(level) { this.finale = level; }

  // ------------------------------------------------------------ per frame

  stateValue(s, t) {
    if (this.powerStart === undefined) return 0;
    const since = t - this.powerStart - (s.delay || 0);
    if (s.type === 'blink') {
      if (this.calm) return 1;
      return ((t / s.period + s.phase) % 1) < 0.09 ? 1 : 0.04;
    }
    if (s.type === 'finale') return this.finale || 0;
    if (since < 0 || s.type === 'off') return 0;
    if (s.type === 'power') return Math.min(1, since / 0.6);
    if (this.calm) return 1;
    // powering on: a few stutters, like a tube starting
    if (since < 0.7) return hash(Math.floor(since * 16) + s.seed * 7.1) > 0.45 ? 1 : 0.05;
    if (s.temper === 'broken') {
      // a faulty one: now and then it drops out for a moment
      const slot = Math.floor(t * 7);
      if (hash(slot + s.seed * 13.7) > 0.9) return 0.12;
      if (hash(Math.floor(t / 4) + s.seed) > 0.85 && hash(slot * 1.3 + s.seed) > 0.4) return 0.2;
    } else if (s.temper === 'buzz') {
      // a faint buzz, and once in a while a quick dip
      if (hash(Math.floor(t * 3) + s.seed * 5.3) > 0.94) return 0.55;
      return 0.9 + 0.1 * hash(Math.floor(t * 24) + s.seed);
    }
    return 1;
  }

  updateStates(t) {
    const data = this.stateData;
    // the blackout: by how far along the ways a thing is from the camera
    // at each switch (its delay against the camera's, as a distance); what
    // has no state of its own (0) goes as what is near the camera, a little later
    const grid = this.grid;
    const near = grid ? this.gridLevel(t, () => 0, 0.6) : 1;
    data[0] = near;
    this.gridHere = near;
    this.city.states.forEach((s, i) => {
      if (!s) return;
      let v = this.stateValue(s, t);
      // (the credits stay lit: the copyright, at the end)
      if (grid && s.type !== 'finale') v *= this.gridLevel(t, (e) => Math.abs((s.delay || 0) - e.delay) * LIGHT_SPEED, hash(i * 0.731) % 1);
      data[i] = v;
    });
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.states);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, this.stateRows, gl.RED, gl.FLOAT, data);
  }

  // the lights that matter most now: strong and near what the camera sees
  // (the street lamps aren't among them: the shader lights the street
  // with all of them, shaders.js lampLight)
  pickLights() {
    const [fx, fy, fz] = this.focus();
    // the best `n`, kept in order as the lights are scored (no list of
    // them all, no sorting: this runs every frame)
    const n = Math.max(4, Math.round(this.maxLights * this.lightShare));
    const best = this.bestLights || (this.bestLights = []);
    const scores = this.bestScores || (this.bestScores = []);
    best.length = 0;
    scores.length = 0;
    const consider = (l) => {
      const level = this.stateData[l.state || 0];   // (state 0: the power near the camera, updateStates)
      if (level <= 0.001) return;
      const dx = l.pos[0] - fx, dy = l.pos[1] - fy, dz = l.pos[2] - fz;
      const score = l.power * level / (dx * dx + dy * dy + dz * dz + 4e5);
      if (best.length === n && score <= scores[n - 1]) return;
      let k = Math.min(best.length, n - 1);
      while (k > 0 && scores[k - 1] < score) { scores[k] = scores[k - 1]; best[k] = best[k - 1]; k--; }
      scores[k] = score;
      best[k] = l;
    };
    for (const l of this.lights) consider(l);
    for (const l of this.panelLights) consider(l);
    if (!this.lightArrays) {
      this.lightArrays = { pos: new Float32Array(4 * this.maxLights), col: new Float32Array(4 * this.maxLights), dir: new Float32Array(4 * this.maxLights) };
    }
    const { pos, col, dir } = this.lightArrays;
    best.forEach((l, i) => {
      const level = this.stateData[l.state || 0];   // (state 0: the power near the camera, updateStates)
      const p = l.power * level, o = i * 4;
      pos[o] = l.pos[0]; pos[o + 1] = l.pos[1]; pos[o + 2] = l.pos[2]; pos[o + 3] = l.range;
      // (its shadow map's tile: a sign's, once drawn)
      col[o] = l.color[0] * p; col[o + 1] = l.color[1] * p; col[o + 2] = l.color[2] * p; col[o + 3] = l.hero >= 0 && this.spotReady.has(l.hero) ? this.tileOf.get(l.hero) : -1;
      dir[o] = l.dir[0]; dir[o + 1] = l.dir[1]; dir[o + 2] = l.dir[2]; dir[o + 3] = l.cone;
    });
    return { pos, col, dir, count: best.length };
  }

  // Which of the lights of the moment (pickLights) can reach a cell of the
  // city (its bounding box within the light's range): one bit each, for
  // the shader (SCENE_FS uLightMask). The others add exactly nothing to
  // that cell's pixels, so they are skipped there. No cell (what is drawn
  // every frame: the ground, the streets, the cars): all of them.
  lightMask(cell, lights) {
    if (!cell) return ALL_LIGHTS;
    const { min, max } = cell, p = lights.pos;
    let mask = 0;
    for (let i = 0; i < lights.count; i++) {
      const o = i * 4, x = p[o], y = p[o + 1], z = p[o + 2], r = p[o + 3];
      const dx = Math.max(min[0] - x, 0, x - max[0]);
      const dy = Math.max(min[1] - y, 0, y - max[1]);
      const dz = Math.max(min[2] - z, 0, z - max[2]);
      if (dx * dx + dy * dy + dz * dz <= r * r) mask |= 1 << i;
    }
    return mask >>> 0;
  }


  // ------------------------------------------------------------ shadows

  // the moon's view: parallel rays, over the whole street and its sides
  makeMoonVP() {
    const { firstZ, lastZ, x0, x1 } = this.city.bounds;
    const centre = [(x0 + x1) / 2, 0, (firstZ + lastZ) / 2];
    const eye = [centre[0] + this.moonDir[0] * 60000, centre[1] + this.moonDir[1] * 60000, centre[2] + this.moonDir[2] * 60000];
    const view = lookAt(eye, centre);
    let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const x of [x0, x1]) for (const y of [0, 26000]) for (const z of [firstZ, lastZ]) {
      const p = transformPoint(view, [x, y, z]);
      min = min.map((m, i) => Math.min(m, p[i]));
      max = max.map((m, i) => Math.max(m, p[i]));
    }
    return multiply(ortho(min[0], max[0], min[1], max[1], -max[2] - 100, -min[2] + 100), view);
  }

  // eye: where the view is from, to keep only the cells it sees (null: all)
  drawCasters(viewProj, eye = null) {
    const gl = this.gl;
    gl.uniformMatrix4fv(this.depth.u.uViewProj, false, viewProj);
    gl.bindVertexArray(this.cityVao);
    // (not the cars: they cast no shadow, SCENE_VS)
    if (eye) {
      const runs = this.visibleRuns(viewProj, eye, false).filter(([, , , cell]) => !cell?.moving).map(([start, count, distance]) => [start, count, distance, 0]);
      for (const [start, count] of mergeRuns(runs)) this.drawRun(start, count);
    } else {
      const all = this.cells.filter((cell) => !cell.moving).map((cell) => [cell.start, cell.count, 0, 0]);
      all.push([this.always.start, this.always.count, 0, 0]);
      for (const [start, count] of mergeRuns(all)) this.drawRun(start, count);
    }
    if (this.panelCount && this.panelsCast) {
      gl.bindVertexArray(this.panelVao);
      gl.drawElementsInstanced(gl.TRIANGLES, this.boxIndices, gl.UNSIGNED_SHORT, 0, this.panelCount);
    }
  }

  renderShadows(t) {
    const gl = this.gl;
    gl.useProgram(this.depth);
    gl.uniform1i(this.depth.u.uShadowPass, 1);
    gl.uniform1f(this.depth.u.uTime, t);
    gl.uniform1f(this.depth.u.uPixel, 0);   // (the lights cast no shadow: nothing grown)
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.depthMask(true);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(2, 3);
    if (this.moonDirty) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.moonFb);
      gl.viewport(0, 0, this.moonFb.width, this.moonFb.height);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      this.panelsCast = false;   // the moon: the city only
      // (seen from the moon, far away: the faces turned toward it)
      gl.uniform4f(this.depth.u.uEye, this.moonDir[0], this.moonDir[1], this.moonDir[2], 0);
      this.drawCasters(this.moonVP);
      this.panelsCast = true;
      this.moonDirty = false;
    }
    // one sign's shadow map a frame (its tile of the texture), so a change
    // never costs one long frame (a sign that lost its tile meanwhile: none)
    const i = this.spotQueue.shift();
    const tile = this.tileOf.get(i);
    if (tile !== undefined) {
      const hero = this.heroes[i];
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.spotFb);
      const x = (tile % SPOT_COLS) * this.tile, y = Math.floor(tile / SPOT_COLS) * this.tile;
      gl.viewport(x, y, this.tile, this.tile);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(x, y, this.tile, this.tile);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.SCISSOR_TEST);
      // the sign's view: a wide lens (140°) aimed at its panel
      const target = [hero.pos[0] + hero.dir[0], hero.pos[1] + hero.dir[1], hero.pos[2] + hero.dir[2]];
      const vp = multiply(perspective(140 * Math.PI / 180, 1, 30, hero.range), lookAt(hero.pos, target));
      this.spotVP.set(vp, tile * 16);
      gl.uniform4f(this.depth.u.uEye, hero.pos[0], hero.pos[1], hero.pos[2], 1);
      this.drawCasters(vp, hero.pos);
      this.spotReady.add(i);
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);
  }

  // ------------------------------------------------------------ the frame

  // t: seconds; exposure: 0 (black) .. 1; glitch: 0 .. 1; resting: the
  // camera rests at a panel (its own level, restLevel); adapt: this frame
  // counts for the moving level's governor (adapt); reading: 0 .. 1, how
  // much the visitor reads a panel (cv.js): the city loses some colour
  render(t, { exposure = 1, glitch = 0, reading = 0, adapt = true, resting = false } = {}) {
    if (this.lost || !this.viewProj || !this.city) return;
    const gl = this.gl;
    const cpuStart = performance.now();
    this.draws = 0;   // the city's draws this frame (drawRun; stats, cv.js ?debug)
    if (adapt) this.adapt(t); else this.lastT = undefined;
    this.checkRest(t, resting);
    const query = this.timerStart();
    this.updateStates(t);
    this.assignSpots();
    const lights = this.pickLights();
    if (this.moonDirty || this.spotQueue.length) this.renderShadows(t);

    // ---- how much of the images this frame draws: the level's share of
    // the pixels, gliding up (over about half a second) when the camera
    // comes to rest, dropping at once when it moves
    const shown = resting ? this.restLevel : this.level;
    const q = LEVELS[shown];
    const dt = this.lastRenderT === undefined ? 0 : Math.max(0, t - this.lastRenderT);
    this.lastRenderT = t;
    if (q.scale <= this.scaleNow || dt === 0) this.scaleNow = q.scale;
    else this.scaleNow = Math.min(q.scale, this.scaleNow + (q.scale - this.scaleNow) * (1 - Math.exp(-dt / 0.15)) + 0.002);
    const w = Math.max(2, Math.round(this.fullWidth * this.scaleNow));
    const h = Math.max(2, Math.round(this.fullHeight * this.scaleNow));
    this.width = w;
    this.height = h;
    const samples = q.samples && this.msaaFb;

    // ---- the city
    gl.bindFramebuffer(gl.FRAMEBUFFER, samples ? this.msaaFb : this.sceneFb);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 1);
    gl.clearDepth(1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    // a pixel's size at one unit in front of the camera, at this frame's
    // resolution: the small lights are grown by half of one (shaders.js
    // SCENE_VS), the same in both passes
    const pixel = 2 * Math.tan(this.fovy / 2) / h;

    // depth first...
    gl.useProgram(this.depth);
    gl.uniform1i(this.depth.u.uShadowPass, 0);
    gl.uniform1f(this.depth.u.uPixel, pixel);
    gl.uniform1f(this.depth.u.uTime, t);
    gl.uniformMatrix4fv(this.depth.u.uViewProj, false, this.viewProj);
    gl.uniform4f(this.depth.u.uEye, this.camPos[0], this.camPos[1], this.camPos[2], 1);
    gl.colorMask(false, false, false, false);
    gl.depthFunc(gl.LESS);
    const runs = this.visibleRuns();
    this.stats.runs = runs.length;
    this.stats.boxes = runs.reduce((sum, r) => sum + r[1], 0);
    // (only what hides much: of each cell, its boxes OCCLUDER units big or
    // more, its first ones (format.js, prepare.js); no car. The
    // small things, half the boxes, hide little: drawn here they cost more
    // than the pixels they would spare. They write their depth in the
    // colour pass instead.)
    gl.bindVertexArray(this.cityVao);
    const occluders = [];
    for (const [start, count, distance, cell] of runs) {
      const n = Math.min(count, cell ? cell.occluders : this.always.occluders);
      if (n) occluders.push([start, n, distance, 0]);
    }
    for (const [start, count] of mergeRuns(occluders)) this.drawRun(start, count);

    // ...then the colour of what is in front only (the rest of the boxes
    // writing their depth now)
    gl.colorMask(true, true, true, true);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    const s = this.scene, u = s.u;
    gl.useProgram(s);
    gl.uniformMatrix4fv(u.uViewProj, false, this.viewProj);
    gl.uniform4f(u.uEye, this.camPos[0], this.camPos[1], this.camPos[2], 1);
    gl.uniform1f(u.uTime, t);
    gl.uniform1i(u.uShadowPass, 0);
    gl.uniform1f(u.uPixel, pixel);
    this.lightUniforms(s, lights);
    gl.uniformMatrix4fv(u.uSpotVP, false, this.spotVP);
    gl.uniform2f(u.uSpotTiles, SPOT_COLS, SPOT_ROWS);
    gl.uniformMatrix4fv(u.uMoonVP, false, this.moonVP);
    gl.uniform3fv(u.uMoonDir, this.moonDir);
    gl.uniform3fv(u.uMoonColor, this.colors.moon.map((v) => v * 0.35));
    // (the city's light bouncing round: half of it gone in a blackout)
    const here = this.gridHere ?? 1;
    gl.uniform3fv(u.uAmbient, this.colors.ambient.map((v) => v * (0.5 + 0.5 * here)));
    gl.uniform3fv(u.uWindowWarm, this.colors.warm);
    gl.uniform3fv(u.uWindowCool, this.colors.cool);
    gl.uniform1f(u.uEncode, this.encode);
    gl.uniform3fv(u.uZenith, this.colors.zenith);
    gl.uniform4fv(u.uLampRow, this.lampRows);
    gl.uniform2fv(u.uLampCount, this.lampCounts);
    gl.uniform1i(u.uLampRows, this.lampRowCount);
    gl.uniform2f(u.uLampHead, this.city.lamps.y, this.city.lamps.range);
    gl.uniform3fv(u.uLampColor, this.lampColor);
    this.films.update(this.camPos);   // (first: it uploads a video's frame)
    this.bindTexture(s, 'uAtlas', this.atlas, 0);
    this.bindTexture(s, 'uStates', this.states, 1);
    this.bindTexture(s, 'uSpotShadow', this.spotMap, 2);
    this.bindTexture(s, 'uMoonShadow', this.moonMap, 3);
    this.films.bind(this, s, 4, 5);
    gl.uniform1f(u.uSearchSpin, this.calm ? 0 : 1);
    // the blackout (setPower; SCENE_FS gridLevel)
    const g = this.grid;
    if (g) {
      gl.uniform4f(u.uGrid, g.x, g.z, t - g.t, g.on ? 1 : 0);
      gl.uniform4f(u.uGridPrev, g.prev?.x ?? 0, g.prev?.z ?? 0, g.prev ? g.t - g.prev.t : 0, g.prev ? (g.prev.on ? 1 : 0) : -1);
    } else {
      gl.uniform4f(u.uGrid, 0, 0, 1e4, 1);
      gl.uniform4f(u.uGridPrev, 0, 0, 0, -1);
    }
    gl.uniform1f(u.uGridCalm, this.calm ? 1 : 0);
    // a drive-in's beam: 20 steps through it, 10 at the levels with fewer lights
    gl.uniform1i(u.uBeamSteps, this.lightShare < 0.7 ? 10 : 20);
    // each cell with the lights that can reach it
    // (cells side by side in the buffer with the same lights: one draw)
    let lastMask = -1;
    for (const [start, count, , mask] of mergeRuns(runs.map(([start, count, distance, cell]) => [start, count, distance, this.lightMask(cell, lights)]))) {
      if (mask !== lastMask) { gl.uniform1ui(u.uLightMask, mask); lastMask = mask; }
      this.drawRun(start, count);
    }
    // (what follows, with every light, over the city: no depth written)
    gl.uniform1ui(u.uLightMask, ALL_LIGHTS);
    gl.depthMask(false);

    // the light trails, glowing, hidden where the city is in front
    if (this.trailCount) {
      gl.bindVertexArray(this.trailVao);
      gl.drawElementsInstanced(gl.TRIANGLES, this.boxIndices, gl.UNSIGNED_SHORT, 0, this.trailCount);
    }

    // ---- the sky, where nothing was drawn
    gl.disable(gl.CULL_FACE);
    gl.useProgram(this.sky);
    this.lightUniforms(this.sky, lights);
    const su = this.sky.u;
    gl.uniformMatrix4fv(su.uInvViewProj, false, invert(this.viewProj));
    gl.uniform3fv(su.uMoonDir, this.moonDir);
    gl.uniform3fv(su.uMoonColor, this.colors.moon);
    gl.uniform3fv(su.uZenith, this.colors.zenith);
    // (the clouds lit from below by the city: dark in a blackout)
    gl.uniform3fv(su.uCloudLit, this.colors.cloud.map((v) => v * (0.25 + 0.75 * (this.gridHere ?? 1))));
    // the searchlights' beams (generate.js searchlights; none in a blackout)
    gl.uniform1i(su.uSearchCount, (this.gridHere ?? 1) > 0.5 ? this.search.count : 0);
    gl.uniform4fv(su.uSearch, this.search.at);
    gl.uniform4fv(su.uSearchMove, this.search.move);
    gl.uniform1f(su.uTime, t);
    gl.uniform1f(su.uEncode, this.encode);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // ---- the glass, over all: it lets through what it doesn't hide
    // (shaders.js glassColor: light, and how much it hides)
    if (this.glassCount) {
      gl.useProgram(s);  // its uniforms and textures are still set
      gl.enable(gl.CULL_FACE);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      // which way the camera looks, mostly
      const fx = -this.view[2], fz = -this.view[10];
      gl.bindVertexArray(this.glassVaos[Math.abs(fx) > Math.abs(fz) ? (fx > 0 ? '+x' : '-x') : (fz > 0 ? '+z' : '-z')]);
      gl.drawElementsInstanced(gl.TRIANGLES, this.boxIndices, gl.UNSIGNED_SHORT, 0, this.glassCount);
      gl.disable(gl.BLEND);
      gl.disable(gl.CULL_FACE);
    }
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(true);

    // multisampled: copy into the picture, a texture that can be read
    if (samples) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.msaaFb);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.resolveFb);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }

    // ---- bloom: down the steps, then back up, adding; each step the used
    // part of its texture (half the step before), read from the used part
    // of the one before (shaders.js DOWN_FS uUsed)
    gl.useProgram(this.down);
    let src = this.sceneTex, srcW = this.fullWidth, srcH = this.fullHeight, usedW = w, usedH = h;
    this.bloom.forEach((level, i) => {
      level.used = [Math.max(1, usedW >> 1), Math.max(1, usedH >> 1)];
      gl.bindFramebuffer(gl.FRAMEBUFFER, level.fb);
      gl.viewport(0, 0, level.used[0], level.used[1]);
      this.bindTexture(this.down, 'uSrc', src, 0);
      gl.uniform2f(this.down.u.uTexel, 1 / srcW, 1 / srcH);
      gl.uniform2f(this.down.u.uUsed, usedW / srcW, usedH / srcH);
      gl.uniform1i(this.down.u.uFirst, i === 0 ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      src = level.tex; srcW = level.w; srcH = level.h; [usedW, usedH] = level.used;
    });
    gl.useProgram(this.up);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = this.bloom.length - 1; i > 0; i--) {
      const from = this.bloom[i], to = this.bloom[i - 1];
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb);
      gl.viewport(0, 0, to.used[0], to.used[1]);
      this.bindTexture(this.up, 'uSrc', from.tex, 0);
      gl.uniform2f(this.up.u.uTexel, 1 / from.w, 1 / from.h);
      gl.uniform2f(this.up.u.uUsed, from.used[0] / from.w, from.used[1] / from.h);
      gl.uniform1f(this.up.u.uRadius, 1);
      gl.uniform1f(this.up.u.uShare, BLOOM_SHARE);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);

    // ---- on screen: the drawn part of the picture, stretched to it
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.fullWidth, this.fullHeight);
    gl.useProgram(this.composite);
    const cu = this.composite.u, b0 = this.bloom[0];
    this.bindTexture(this.composite, 'uScene', this.sceneTex, 0);
    this.bindTexture(this.composite, 'uBloom', b0.tex, 1);
    gl.uniform2f(cu.uSceneUsed, w / this.fullWidth, h / this.fullHeight);
    gl.uniform2f(cu.uSceneTexel, 1 / this.fullWidth, 1 / this.fullHeight);
    gl.uniform2f(cu.uBloomUsed, b0.used[0] / b0.w, b0.used[1] / b0.h);
    gl.uniform2f(cu.uBloomTexel, 1 / b0.w, 1 / b0.h);
    gl.uniform1f(cu.uExposure, exposure * 0.25);
    gl.uniform1f(cu.uBloomStrength, 0.2);
    gl.uniform1f(cu.uDecode, 1 / this.encode);
    gl.uniform1f(cu.uTime, t);
    gl.uniform1f(cu.uGlitch, glitch);
    gl.uniform1f(cu.uDesaturate, 0.8 * reading);    // at most: 80 % toward grey
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    if (query) { gl.endQuery(this.timer.TIME_ELAPSED_EXT); this.queries.push(query); }
    const cpu = performance.now() - cpuStart;
    this.stats.cpu = cpu;
    this.stats.draws = this.draws;
    this.stats.level = this.level;
    this.stats.rest = this.restLevel;
    this.stats.scale = this.scaleNow;
    if (adapt) this.cpuTimes.push(cpu / 1000);
  }

  lightUniforms(prog, lights) {
    const gl = this.gl, u = prog.u;
    gl.uniform4fv(u.uLightPos, lights.pos);
    gl.uniform4fv(u.uLightColor, lights.col);
    gl.uniform4fv(u.uLightDir, lights.dir);
    gl.uniform1i(u.uLightCount, lights.count);
    gl.uniform1i(u.uFogLights, Math.round(8 * this.lightShare));
    gl.uniform3fv(u.uCamPos, this.camPos);
    // fog: density at the ground, how fast it thins with height, glow of the lights in it
    gl.uniform3f(u.uFog, 1 / 7000, 1 / 2600, 0.05);
    gl.uniform3fv(u.uFogColor, this.colors.fog);
    // the far haze: from 22 km, thickest (but never whole) at 80 km, where
    // the city ends (generate.js EXTRA): no edge to be seen
    gl.uniform3f(u.uHaze, 22000, 80000, 0.95);
  }

  bindTexture(prog, name, tex, unit) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(prog.u[name], unit);
  }

  // The moving level follows the computer, over ~40 moving frames at a
  // time (half a second or so): slow frames, a level down (LEVELS); fast
  // for three such stretches in a row, a level up, unless that level had
  // to be left twice already (no pumping up and down). A change costs
  // nothing (the images keep their size: render).
  // Slow is judged on the work, not only on the time between frames: a
  // browser holding the page at 30 frames a second (a phone saving its
  // battery) has slow frames whatever the quality. Where the graphics card
  // says how long its part took (EXT_disjoint_timer_query_webgl2), frames
  // that were slow while the work was short are not the city's fault; and
  // a drop that did not make the frames quicker is undone, and frames as
  // slow are then taken as the browser's pace (`pace`).
  // cv.js pauses it while the page changes (holdUntil), and on frames it
  // does not count (render's `adapt`: resting, or held back on purpose).
  adapt(t) {
    if (t < (this.holdUntil || 0)) { this.frameTimes = []; this.lastT = undefined; return; }
    if (this.lastT !== undefined) this.frameTimes.push(t - this.lastT);
    this.lastT = t;
    if (this.frameTimes.length < 40) return;
    const median = (list) => list.slice().sort((a, b) => a - b)[list.length >> 1];
    const interval = median(this.frameTimes);
    const gpu = this.gpuTimes && this.gpuTimes.length > 10 ? median(this.gpuTimes) : null;
    const cpu = median(this.cpuTimes);
    this.frameTimes = [];
    this.cpuTimes = [];
    if (this.gpuTimes) this.gpuTimes = [];
    // the last drop: did it help?
    const last = this.lastDrop;
    this.lastDrop = null;
    if (last && interval > 0.9 * last.interval) {
      this.level = last.from;
      this.pace = Math.max(this.pace || 0, interval);
      this.goodWindows = 0;
      this.applyLevel();
      return;
    }
    const work = Math.max(cpu, gpu ?? 0);
    // (where the graphics card tells its time, slow only if the city itself
    // takes too long for 60 frames a second: frames late for another reason
    // would not come sooner with less detail)
    const slow = interval > 1 / 48
      && !(this.pace && interval < 1.25 * this.pace)      // the browser's pace
      && (gpu === null || work > 0.0145);                 // working too long, not waiting
    if (slow && this.level < LEVELS.length - 1) {
      this.drops[this.level]++;
      this.lastDrop = { from: this.level, interval };
      // far too slow: two levels at once
      this.level = Math.min(LEVELS.length - 1, this.level + (interval > 1 / 24 ? 2 : 1));
      this.goodWindows = 0;
    } else if ((interval < 1 / 57 || (this.pace && work < 0.4 * this.pace)) && this.level > 0 && this.drops[this.level - 1] < 2) {
      if (++this.goodWindows < 3) return;
      this.level--;
      this.goodWindows = 0;
    } else {
      this.goodWindows = 0;
      return;
    }
    this.applyLevel();
  }

  // The resting level, checked on the frames drawn at rest (30 to 60 a
  // second, cv.js): if they come slower than 24 a second, a level down
  // (never below the moving level's).
  checkRest(t, resting) {
    if (!resting || t < (this.holdUntil || 0)) { this.restTimes = []; this.lastRestT = undefined; return; }
    if (this.lastRestT !== undefined) this.restTimes.push(t - this.lastRestT);
    this.lastRestT = t;
    if (this.restTimes.length < 30) return;
    const interval = this.restTimes.slice().sort((a, b) => a - b)[this.restTimes.length >> 1];
    this.restTimes = [];
    // (where the graphics card tells its time: only if the city itself takes
    // too long for 30 frames a second)
    const gpu = this.stats.gpu;
    if (interval > 1 / 24 && this.restLevel < this.level && (gpu === null || gpu > 30)) this.restLevel++;
  }

  // the graphics card's time for each frame, where it can tell it (a query
  // around the frame, read a few frames later, when ready)
  timerStart() {
    const gl = this.gl, ext = this.timer;
    if (!ext) return null;
    if (gl.getParameter(ext.GPU_DISJOINT_EXT)) { this.queries.forEach((q) => gl.deleteQuery(q)); this.queries = []; }
    while (this.queries.length && gl.getQueryParameter(this.queries[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = this.queries.shift();
      const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
      gl.deleteQuery(q);
      this.stats.gpu = ms;
      this.gpuTimes.push(ms / 1000);
    }
    if (this.queries.length > 4) return null;   // results late: skip this one
    const q = gl.createQuery();
    gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
    return q;
  }

  // free the graphics card's memory (back to plain: cv.js makes a new
  // renderer, on a new canvas, if the night comes again)
  dispose() {
    this.disposing = true;
    this.films?.dispose();
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }


  // ------------------------------------------------------------ what to draw

  // Instances [start, start + count) of the city: their data is read from
  // that place in the buffer (WebGL2 can't start a draw at an instance)
  drawRun(start, count) {
    const gl = this.gl;
    this.draws++;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cityBuffer);
    for (let i = 0; i < 4; i++) gl.vertexAttribPointer(2 + i, 4, gl.FLOAT, false, FLOATS * 4, start * FLOATS * 4 + i * 16);
    gl.drawElementsInstanced(gl.TRIANGLES, this.boxIndices, gl.UNSIGNED_SHORT, 0, count);
  }

  // the runs of instances to draw now: the cells in the camera's view, the
  // nearest first, each down to the smallest thing it would show bigger
  // than lodPixels on screen; then what is in no cell (prepare.js).
  // Each run: [start, count, distance, cell (null: in no cell)]
  // (another view: viewProj, eye; lod false: all of each cell)
  visibleRuns(m = this.viewProj, eye = this.camPos, lod = true) {
    const [cx, cy, cz] = eye;
    // the 6 planes round the view (Gribb & Hartmann): a point is inside
    // when a.x + b.y + c.z + d >= 0 for each
    const planes = [];
    for (const [k, sign] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]) {
      planes.push([m[3] + sign * m[k], m[7] + sign * m[4 + k], m[11] + sign * m[8 + k], m[15] + sign * m[12 + k]]);
    }
    // a thing `size` big at `distance` is size * focal / distance pixels
    const focal = this.height / 2 / Math.tan(this.fovy / 2);
    const perUnit = lod ? this.lodPixels / focal : 0;
    const out = [];
    for (const cell of this.cells) {
      const { min, max } = cell;
      let inside = true;
      for (const [a, b, c, d] of planes) {
        // the corner of the box farthest along the plane's normal
        if (a * (a > 0 ? max[0] : min[0]) + b * (b > 0 ? max[1] : min[1]) + c * (c > 0 ? max[2] : min[2]) + d < 0) { inside = false; break; }
      }
      if (!inside) continue;
      const dx = Math.max(min[0] - cx, 0, cx - max[0]);
      const dy = Math.max(min[1] - cy, 0, cy - max[1]);
      const dz = Math.max(min[2] - cz, 0, cz - max[2]);
      const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const smallest = distance * perUnit;
      let count = cell.count;
      for (let k = 0; k < STEPS.length; k++) if (STEPS[k] <= smallest) { count = cell.lod[k]; break; }
      if (count) out.push([cell.start, count, distance, cell]);
    }
    out.sort((a, b) => a[2] - b[2]);
    // (drawn last: its distance, for the order of the draws, the farthest)
    if (this.always.count) out.push([this.always.start, this.always.count, Infinity, null]);
    return out;
  }
}

// Fewer draws: runs of instances [start, count, distance, key] that follow
// each other in the buffer, with the same key (the lights reaching them),
// made one; the nearest first still (each by its nearest part). Each draw
// costs the browser and the driver work of their own (a few hundred a
// frame before: about half of them join a neighbour).
function mergeRuns(list) {
  const byStart = list.slice().sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const run of byStart) {
    const last = out[out.length - 1];
    if (last && last[0] + last[1] === run[0] && last[3] === run[3]) {
      last[1] += run[1];
      last[2] = Math.min(last[2], run[2]);
    } else out.push(run.slice());
  }
  return out.sort((a, b) => a[2] - b[2]);
}

// a general 4x4 inverse (the sky needs the inverse of the camera's lens)
function invert(m) {
  const inv = new Float32Array(16);
  inv[0] = m[5] * m[10] * m[15] - m[5] * m[11] * m[14] - m[9] * m[6] * m[15] + m[9] * m[7] * m[14] + m[13] * m[6] * m[11] - m[13] * m[7] * m[10];
  inv[4] = -m[4] * m[10] * m[15] + m[4] * m[11] * m[14] + m[8] * m[6] * m[15] - m[8] * m[7] * m[14] - m[12] * m[6] * m[11] + m[12] * m[7] * m[10];
  inv[8] = m[4] * m[9] * m[15] - m[4] * m[11] * m[13] - m[8] * m[5] * m[15] + m[8] * m[7] * m[13] + m[12] * m[5] * m[11] - m[12] * m[7] * m[9];
  inv[12] = -m[4] * m[9] * m[14] + m[4] * m[10] * m[13] + m[8] * m[5] * m[14] - m[8] * m[6] * m[13] - m[12] * m[5] * m[10] + m[12] * m[6] * m[9];
  inv[1] = -m[1] * m[10] * m[15] + m[1] * m[11] * m[14] + m[9] * m[2] * m[15] - m[9] * m[3] * m[14] - m[13] * m[2] * m[11] + m[13] * m[3] * m[10];
  inv[5] = m[0] * m[10] * m[15] - m[0] * m[11] * m[14] - m[8] * m[2] * m[15] + m[8] * m[3] * m[14] + m[12] * m[2] * m[11] - m[12] * m[3] * m[10];
  inv[9] = -m[0] * m[9] * m[15] + m[0] * m[11] * m[13] + m[8] * m[1] * m[15] - m[8] * m[3] * m[13] - m[12] * m[1] * m[11] + m[12] * m[3] * m[9];
  inv[13] = m[0] * m[9] * m[14] - m[0] * m[10] * m[13] - m[8] * m[1] * m[14] + m[8] * m[2] * m[13] + m[12] * m[1] * m[10] - m[12] * m[2] * m[9];
  inv[2] = m[1] * m[6] * m[15] - m[1] * m[7] * m[14] - m[5] * m[2] * m[15] + m[5] * m[3] * m[14] + m[13] * m[2] * m[7] - m[13] * m[3] * m[6];
  inv[6] = -m[0] * m[6] * m[15] + m[0] * m[7] * m[14] + m[4] * m[2] * m[15] - m[4] * m[3] * m[14] - m[12] * m[2] * m[7] + m[12] * m[3] * m[6];
  inv[10] = m[0] * m[5] * m[15] - m[0] * m[7] * m[13] - m[4] * m[1] * m[15] + m[4] * m[3] * m[13] + m[12] * m[1] * m[7] - m[12] * m[3] * m[5];
  inv[14] = -m[0] * m[5] * m[14] + m[0] * m[6] * m[13] + m[4] * m[1] * m[14] - m[4] * m[2] * m[13] - m[12] * m[1] * m[6] + m[12] * m[2] * m[5];
  inv[3] = -m[1] * m[6] * m[11] + m[1] * m[7] * m[10] + m[5] * m[2] * m[11] - m[5] * m[3] * m[10] - m[9] * m[2] * m[7] + m[9] * m[3] * m[6];
  inv[7] = m[0] * m[6] * m[11] - m[0] * m[7] * m[10] - m[4] * m[2] * m[11] + m[4] * m[3] * m[10] + m[8] * m[2] * m[7] - m[8] * m[3] * m[6];
  inv[11] = -m[0] * m[5] * m[11] + m[0] * m[7] * m[9] + m[4] * m[1] * m[11] - m[4] * m[3] * m[9] - m[8] * m[1] * m[7] + m[8] * m[3] * m[5];
  inv[15] = m[0] * m[5] * m[10] - m[0] * m[6] * m[9] - m[4] * m[1] * m[10] + m[4] * m[2] * m[9] + m[8] * m[1] * m[6] - m[8] * m[2] * m[5];
  const det = m[0] * inv[0] + m[1] * inv[4] + m[2] * inv[8] + m[3] * inv[12];
  for (let i = 0; i < 16; i++) inv[i] /= det;
  return inv;
}
