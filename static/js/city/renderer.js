/*
  Draws the city of the CV page with WebGL2 (static/js/cv.js drives it).

  Each frame, in order:
  1. States: how lit each sign, lamp and blinking light is now (they power
     on in a wave, a few flicker), sent to the graphics card.
  2. Lights: of the ~150 lights of the city, the MAX_LIGHTS that matter
     most around the camera are given to the shaders.
  3. Shadows, only when the panels' places changed: the depth of the city
     seen from the moon, and from the big sign next to each panel.
  4. The city, into an HDR image (brighter than white allowed): first its
     depth only, then its colour (so each pixel's costly colour is computed
     once), then the sky behind, then the glass over all (see-through).
     Only the cells of the city the camera sees, the nearest first, and of
     a far cell only what is big enough to be seen (prepare.js).
  5. Bloom: the bright parts blurred wide.
  6. The final picture on screen (shaders.js COMPOSITE_FS).

  Quality follows the computer (adapt): too slow (frames over ~21 ms), it
  goes down a level: no multisampling, then fewer pixels (the browser
  stretches them), fewer lights, less bloom, fewer far details; fast again
  for a while, back up (not to a level it had to leave twice).

  Made in two steps, so the page never freezes: the constructor (quick),
  then init() (the shaders, compiled on the side where the graphics card
  can), then warm() draws one hidden frame (the driver's last work).
*/

import { programs, texture, shadowTexture, framebuffer, multisampleFramebuffer, deleteFramebuffer, unitBox } from './gl.js';
import { SCENE_VS, SCENE_FS, DEPTH_FS, FULLSCREEN_VS, SKY_FS, DOWN_FS, UP_FS, COMPOSITE_FS } from './shaders.js';
import { KIND, FLOATS, STEPS } from './format.js';
import { paintAtlas } from './atlas.js';
import { multiply, perspective, ortho, lookAt, invertPose, transformPoint, normalize, linearColor, hash } from './math.js';

const HEROES = 6;          // signs with shadows: one per panel
const LAMP_ROWS = 8;       // rows of street lamps the shader knows (generate.js lampRow)
const SPOT_COLS = 3;       // their shadow maps, side by side in one texture
const SPOT_ROWS = 2;

// the quality levels (adapt): share of the pixels drawn, multisampling,
// share of the lights, bloom steps left out, the smallest thing drawn far
// away (in pixels on screen)
// (cheap: the costliest touches left out: rooms behind the windows, soft
// shadow edges; shaders.js uCheap)
const LEVELS = [
  { scale: 1, samples: true, lights: 1, bloomCut: 0, lod: 1, cheap: false },
  { scale: 1, samples: false, lights: 1, bloomCut: 0, lod: 1.2, cheap: false },
  { scale: 0.85, samples: false, lights: 0.8, bloomCut: 0, lod: 1.6, cheap: false },
  { scale: 0.72, samples: false, lights: 0.6, bloomCut: 1, lod: 2.2, cheap: true },
  { scale: 0.6, samples: false, lights: 0.45, bloomCut: 1, lod: 3, cheap: true },
  { scale: 0.5, samples: false, lights: 0.35, bloomCut: 2, lod: 4, cheap: true },
];

export class CityRenderer {
  // canvas: the <canvas>; palette: colours from theme.css; city: the city,
  // ready (prepare.js makeCity, made in city/worker.js); options.calm: no
  // flicker nor blink (visitors who ask for less motion); options.light: a
  // phone. Then init(), then warm().
  constructor(canvas, { palette, city, calm = false, light = false }) {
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
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');

    this.maxLights = light ? 12 : 28;
    // multisampling at most 2x (on an HDR picture each sample is costly in
    // memory; the bloom and the fog soften the edges anyway)
    this.maxSamples = light || !this.hdr ? 0 : Math.min(2, gl.getParameter(gl.MAX_SAMPLES));
    this.maxPixels = light ? 1.2e6 : 2.6e6;
    // the quality level (LEVELS): a phone starts lower
    this.level = light ? 2 : 0;
    this.drops = LEVELS.map(() => 0);   // how many times each level was left, too slow
    this.applyLevel();

    // ---- colours (linear light)
    const c = (name) => linearColor(palette[name]);
    this.colors = {
      fog: c('fog'), zenith: c('sky'), cloud: c('cloud'), moon: c('moon').map((v) => v * 0.9),
      ambient: c('ambient'), warm: c('warm'), cool: c('cool'),
    };

    // ---- the city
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
    // the glass, drawn last (sorted: the farthest first, so the nearer is over it)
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
    const panels = makeVao(new Float32Array(FLOATS * 8), gl.DYNAMIC_DRAW);
    this.panelVao = panels.vao;
    // light trails (setTrails): glowing lines, a few hundred at most
    this.trailMax = 600;
    const trails = makeVao(new Float32Array(FLOATS * this.trailMax), gl.DYNAMIC_DRAW);
    this.trailVao = trails.vao;
    this.trailBuffer = trails.buffer;
    this.trailData = new Float32Array(FLOATS * this.trailMax);
    this.trailCount = 0;
    this.panelBuffer = panels.buffer;
    this.panelCount = 0;
    this.emptyVao = gl.createVertexArray();  // the full-screen triangle needs no data

    // ---- textures: the signs' words, the states
    this.atlas = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, paintAtlas(city.atlas, light ? 0.5 : 1));
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));

    this.stateRows = Math.ceil(city.states.length / 256);
    this.stateData = new Float32Array(256 * this.stateRows);
    this.states = texture(gl, 256, this.stateRows, gl.R32F, gl.RED, gl.FLOAT, gl.NEAREST);

    // ---- shadow maps
    // (2048: about 22 units, a quarter of a storey, a texel over the city)
    const moonSize = 2048;
    this.moonMap = shadowTexture(gl, moonSize, moonSize);
    this.moonFb = framebuffer(gl, null, this.moonMap);
    const tile = light ? 512 : 1024;
    this.spotMap = shadowTexture(gl, tile * SPOT_COLS, tile * SPOT_ROWS);
    this.spotFb = framebuffer(gl, null, this.spotMap);
    this.tile = tile;
    this.spotVP = new Float32Array(16 * HEROES);
    // the moon: low, down the street and to the right
    this.moonDir = normalize([0.38, 0.42, -1]);
    this.moonVP = this.makeMoonVP();
    this.moonDirty = true;
    this.panelsCast = true;
    this.spotQueue = [];
    // the spot map starts empty (no shadow: depth 1)

    // where the lights glow: the camera's position (setCamera)
    this.camPos = [0, 400, 0];
    this.view = null;
    this.frameTimes = [];
    this.cpuTimes = [];
    this.goodWindows = 0;
    // its time on the graphics card, where it can tell (adapt)
    this.timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.queries = [];
    this.gpuTimes = this.timer ? [] : null;
    // what the last frame took (cv.js ?debug)
    this.stats = { cpu: 0, gpu: null, runs: 0, boxes: 0, level: 0 };
    // the street lamps, for the shader: the same every frame
    const lamps = city.lamps, rows = lamps.rows.slice(0, LAMP_ROWS);
    this.lampRows = new Float32Array(LAMP_ROWS * 4);
    this.lampCounts = new Float32Array(LAMP_ROWS * 2);
    rows.forEach((r, k) => { this.lampRows.set([r.axis, r.c, r.from, r.step], k * 4); this.lampCounts.set([r.count, r.base], k * 2); });
    this.lampRowCount = rows.length;
    this.lampColor = lamps.color.map((c) => c * lamps.power);
    this.resize();
  }

  // the shaders, compiled without freezing the page (gl.js programs)
  async init() {
    const defines = { MAX_LIGHTS: this.maxLights, HEROES, LAMP_ROWS };
    Object.assign(this, await programs(this.gl, {
      scene: [SCENE_VS, SCENE_FS, defines],
      depth: [SCENE_VS, DEPTH_FS, defines],
      sky: [FULLSCREEN_VS, SKY_FS, { ...defines, FAR: '1.0' }],
      down: [FULLSCREEN_VS, DOWN_FS, { FAR: '0.0' }],
      up: [FULLSCREEN_VS, UP_FS, { FAR: '0.0' }],
      composite: [FULLSCREEN_VS, COMPOSITE_FS, { FAR: '0.0' }],
    }));
  }

  // one frame, black, unseen (the scene is still hidden): the driver
  // finishes its work on the programs and the shadows are drawn, now
  // rather than on the first frame that shows
  warm(cameraMatrix, fovy) {
    this.setCamera(cameraMatrix, fovy);
    // all the shadows now: the moon's, every sign's
    this.spotQueue = this.heroes.map((_, i) => i).filter((i) => this.heroes[i] && i < HEROES);
    while (this.moonDirty || this.spotQueue.length) this.renderShadows(0);
    this.render(0, { exposure: 0, adapt: false });
    this.frameTimes = [];
    this.lastT = undefined;
  }

  // How long a frame takes here, in ms, the picture finished (reading one
  // of its pixels waits for the graphics card)
  timeFrame() {
    const gl = this.gl;
    const t0 = performance.now();
    this.render(0, { exposure: 0, adapt: false });
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.pixel || (this.pixel = new Uint8Array(4)));
    return performance.now() - t0;
  }

  // Before the night shows (the scene still hidden): the best level whose
  // frames take at most `budget` ms here, tried one after the other, a
  // frame or two each, one per animation frame (the page never freezes
  // long). Returns how long a frame takes at the level chosen.
  async pickLevel(budget = 14) {
    const nextFrame = () => new Promise(requestAnimationFrame);
    for (;;) {
      await nextFrame();
      this.timeFrame();   // the first at a new size is slower: not counted
      await nextFrame();
      const first = this.timeFrame();
      await nextFrame();
      const ms = Math.min(first, this.timeFrame());
      if (ms <= budget || this.level === LEVELS.length - 1) {
        this.frameTimes = [];
        this.lastT = undefined;
        return ms;
      }
      // how many levels down: the pixels drawn go as the square of the scale
      this.level = Math.min(LEVELS.length - 1, this.level + (ms > 3 * budget ? 2 : 1));
      this.applyLevel();
      this.width = 0;
      this.resize();
    }
  }

  // the quality level's settings (LEVELS)
  applyLevel() {
    const q = LEVELS[this.level];
    this.scale = q.scale * (this.light ? 0.82 : 1);
    this.samples = q.samples ? this.maxSamples : 0;
    this.lightShare = q.lights;
    this.bloomCut = q.bloomCut;
    this.lodPixels = q.lod;
    this.cheap = q.cheap;
  }

  // ------------------------------------------------------------ sizes

  resize() {
    const gl = this.gl;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = this.canvas.clientWidth || window.innerWidth;
    const cssH = this.canvas.clientHeight || window.innerHeight;
    let w = cssW * dpr * this.scale, h = cssH * dpr * this.scale;
    const limit = Math.sqrt(this.maxPixels / (w * h));
    if (limit < 1) { w *= limit; h *= limit; }
    w = Math.max(2, Math.round(w));
    h = Math.max(2, Math.round(h));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.canvas.width = w;
    this.canvas.height = h;

    // the HDR picture (and its multisampled version, if any), the bloom steps
    [this.sceneFb, this.resolveFb].forEach((fb) => deleteFramebuffer(gl, fb));
    (this.bloom || []).forEach((level) => { gl.deleteTexture(level.tex); deleteFramebuffer(gl, level.fb); });
    if (this.sceneTex) gl.deleteTexture(this.sceneTex);
    if (this.sceneDepth) gl.deleteTexture(this.sceneDepth);

    this.sceneTex = texture(gl, w, h, this.colorFormat, gl.RGBA, this.colorType);
    if (this.samples) {
      this.sceneFb = multisampleFramebuffer(gl, w, h, this.colorFormat, this.samples);
      this.resolveFb = framebuffer(gl, this.sceneTex, null);
    } else {
      this.sceneDepth = texture(gl, w, h, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, gl.NEAREST);
      this.sceneFb = framebuffer(gl, this.sceneTex, this.sceneDepth);
      this.resolveFb = null;
    }
    this.bloom = [];
    let bw = w, bh = h;
    const levels = (this.light ? 5 : 6) - this.bloomCut;
    for (let i = 0; i < levels; i++) {
      bw = Math.max(1, bw >> 1);
      bh = Math.max(1, bh >> 1);
      const tex = texture(gl, bw, bh, this.colorFormat, gl.RGBA, this.colorType);
      this.bloom.push({ tex, fb: framebuffer(gl, tex, null), w: bw, h: bh });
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
    this.spotQueue = this.heroes.map((_, i) => i).filter((i) => this.heroes[i] && i < HEROES);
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
    data[0] = 1;
    this.city.states.forEach((s, i) => { if (s) data[i] = this.stateValue(s, t); });
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.states);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, this.stateRows, gl.RED, gl.FLOAT, data);
  }

  // the lights that matter most now: strong and near what the camera sees
  // (the street lamps aren't among them: the shader lights the street
  // with all of them, shaders.js lampLight)
  pickLights() {
    const [cx, cy, cz] = this.camPos;
    // a point ahead of the camera (it looks down): the middle of what it sees
    const v = this.view;
    const fx = cx - (v ? v[2] : 0) * 2500;
    const fy = cy - (v ? v[6] : 0) * 2500;
    const fz = cz - (v ? v[10] : 1) * 2500;
    // the best `n`, kept in order as the lights are scored (no list of
    // them all, no sorting: this runs every frame)
    const n = Math.max(4, Math.round(this.maxLights * this.lightShare));
    const best = this.bestLights || (this.bestLights = []);
    const scores = this.bestScores || (this.bestScores = []);
    best.length = 0;
    scores.length = 0;
    const consider = (l) => {
      const level = l.state ? this.stateData[l.state] : 1;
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
      const level = l.state ? this.stateData[l.state] : 1;
      const p = l.power * level, o = i * 4;
      pos[o] = l.pos[0]; pos[o + 1] = l.pos[1]; pos[o + 2] = l.pos[2]; pos[o + 3] = l.range;
      col[o] = l.color[0] * p; col[o + 1] = l.color[1] * p; col[o + 2] = l.color[2] * p; col[o + 3] = l.hero >= 0 ? l.hero : -1;
      dir[o] = l.dir[0]; dir[o + 1] = l.dir[1]; dir[o + 2] = l.dir[2]; dir[o + 3] = l.cone;
    });
    return { pos, col, dir, count: best.length };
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
    if (eye) for (const [start, count] of this.visibleRuns(viewProj, eye, false)) this.drawRun(start, count);
    else this.drawRun(0, this.count);
    if (this.panelCount && this.panelsCast) {
      gl.bindVertexArray(this.panelVao);
      gl.drawElementsInstanced(gl.TRIANGLES, 36, gl.UNSIGNED_SHORT, 0, this.panelCount);
    }
  }

  renderShadows(t) {
    const gl = this.gl;
    gl.useProgram(this.depth);
    gl.uniform1i(this.depth.u.uShadowPass, 1);
    gl.uniform1f(this.depth.u.uTime, t);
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
      this.drawCasters(this.moonVP);
      this.panelsCast = true;
      this.moonDirty = false;
    }
    // one sign's shadow map a frame (its tile of the texture), so a change
    // never costs one long frame
    const i = this.spotQueue.shift();
    if (i !== undefined) {
      const hero = this.heroes[i];
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.spotFb);
      const x = (i % SPOT_COLS) * this.tile, y = Math.floor(i / SPOT_COLS) * this.tile;
      gl.viewport(x, y, this.tile, this.tile);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(x, y, this.tile, this.tile);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.SCISSOR_TEST);
      // the sign's view: a wide lens (140°) aimed at its panel
      const target = [hero.pos[0] + hero.dir[0], hero.pos[1] + hero.dir[1], hero.pos[2] + hero.dir[2]];
      const vp = multiply(perspective(140 * Math.PI / 180, 1, 30, hero.range), lookAt(hero.pos, target));
      this.spotVP.set(vp, i * 16);
      this.drawCasters(vp, hero.pos);
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);
  }

  // ------------------------------------------------------------ the frame

  // t: seconds; exposure: 0 (black) .. 1; glitch: 0 .. 1
  render(t, { exposure = 1, glitch = 0, adapt = true } = {}) {
    if (this.lost || !this.viewProj) return;
    const gl = this.gl;
    const cpuStart = performance.now();
    if (adapt) this.adapt(t); else this.lastT = undefined;
    const query = this.timerStart();
    this.updateStates(t);
    const lights = this.pickLights();
    if (this.moonDirty || this.spotQueue.length) this.renderShadows(t);

    // ---- the city
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFb);
    gl.viewport(0, 0, this.width, this.height);
    gl.clearColor(0, 0, 0, 1);
    gl.clearDepth(1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    // depth first...
    gl.useProgram(this.depth);
    gl.uniform1i(this.depth.u.uShadowPass, 0);
    gl.uniform1f(this.depth.u.uTime, t);
    gl.uniformMatrix4fv(this.depth.u.uViewProj, false, this.viewProj);
    gl.colorMask(false, false, false, false);
    gl.depthFunc(gl.LESS);
    const runs = this.visibleRuns();
    this.stats.runs = runs.length;
    this.stats.boxes = runs.reduce((sum, r) => sum + r[1], 0);
    gl.bindVertexArray(this.cityVao);
    for (const [start, count] of runs) this.drawRun(start, count);

    // ...then the colour of what is in front only
    gl.colorMask(true, true, true, true);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);
    const s = this.scene, u = s.u;
    gl.useProgram(s);
    gl.uniformMatrix4fv(u.uViewProj, false, this.viewProj);
    gl.uniform1f(u.uTime, t);
    gl.uniform1i(u.uShadowPass, 0);
    this.lightUniforms(s, lights);
    gl.uniformMatrix4fv(u.uSpotVP, false, this.spotVP);
    gl.uniform2f(u.uSpotTiles, SPOT_COLS, SPOT_ROWS);
    gl.uniformMatrix4fv(u.uMoonVP, false, this.moonVP);
    gl.uniform3fv(u.uMoonDir, this.moonDir);
    gl.uniform3fv(u.uMoonColor, this.colors.moon.map((v) => v * 0.35));
    gl.uniform3fv(u.uAmbient, this.colors.ambient);
    gl.uniform3fv(u.uWindowWarm, this.colors.warm);
    gl.uniform3fv(u.uWindowCool, this.colors.cool);
    gl.uniform1f(u.uEncode, this.encode);
    gl.uniform1f(u.uCheap, this.cheap ? 1 : 0);
    gl.uniform3fv(u.uZenith, this.colors.zenith);
    gl.uniform4fv(u.uLampRow, this.lampRows);
    gl.uniform2fv(u.uLampCount, this.lampCounts);
    gl.uniform1i(u.uLampRows, this.lampRowCount);
    gl.uniform2f(u.uLampHead, this.city.lamps.y, this.city.lamps.range);
    gl.uniform3fv(u.uLampColor, this.lampColor);
    this.bindTexture(s, 'uAtlas', this.atlas, 0);
    this.bindTexture(s, 'uStates', this.states, 1);
    this.bindTexture(s, 'uSpotShadow', this.spotMap, 2);
    this.bindTexture(s, 'uMoonShadow', this.moonMap, 3);
    for (const [start, count] of runs) this.drawRun(start, count);

    // the light trails, glowing, hidden where the city is in front
    if (this.trailCount) {
      gl.bindVertexArray(this.trailVao);
      gl.drawElementsInstanced(gl.TRIANGLES, 36, gl.UNSIGNED_SHORT, 0, this.trailCount);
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
    gl.uniform3fv(su.uCloudLit, this.colors.cloud);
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
      gl.drawElementsInstanced(gl.TRIANGLES, 36, gl.UNSIGNED_SHORT, 0, this.glassCount);
      gl.disable(gl.BLEND);
      gl.disable(gl.CULL_FACE);
    }
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(true);

    // multisampled: copy into a texture that can be read
    if (this.resolveFb) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.sceneFb);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.resolveFb);
      gl.blitFramebuffer(0, 0, this.width, this.height, 0, 0, this.width, this.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }

    // ---- bloom: down the steps, then back up, adding
    gl.useProgram(this.down);
    let src = this.sceneTex, sw = this.width, sh = this.height;
    this.bloom.forEach((level, i) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, level.fb);
      gl.viewport(0, 0, level.w, level.h);
      this.bindTexture(this.down, 'uSrc', src, 0);
      gl.uniform2f(this.down.u.uTexel, 1 / sw, 1 / sh);
      gl.uniform1i(this.down.u.uFirst, i === 0 ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      src = level.tex; sw = level.w; sh = level.h;
    });
    gl.useProgram(this.up);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = this.bloom.length - 1; i > 0; i--) {
      const from = this.bloom[i], to = this.bloom[i - 1];
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb);
      gl.viewport(0, 0, to.w, to.h);
      this.bindTexture(this.up, 'uSrc', from.tex, 0);
      gl.uniform2f(this.up.u.uTexel, 1 / from.w, 1 / from.h);
      gl.uniform1f(this.up.u.uRadius, 1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);

    // ---- on screen
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.composite);
    const cu = this.composite.u;
    this.bindTexture(this.composite, 'uScene', this.sceneTex, 0);
    this.bindTexture(this.composite, 'uBloom', this.bloom[0].tex, 1);
    gl.uniform1f(cu.uExposure, exposure * 0.25);
    gl.uniform1f(cu.uBloomStrength, 0.2);
    gl.uniform1f(cu.uDecode, 1 / this.encode);
    gl.uniform1f(cu.uTime, t);
    gl.uniform1f(cu.uGlitch, glitch);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    if (query) { gl.endQuery(this.timer.TIME_ELAPSED_EXT); this.queries.push(query); }
    const cpu = performance.now() - cpuStart;
    this.stats.cpu = cpu;
    this.stats.level = this.level;
    if (adapt) this.cpuTimes.push(cpu / 1000);
  }

  lightUniforms(prog, lights) {
    const gl = this.gl, u = prog.u;
    gl.uniform4fv(u.uLightPos, lights.pos);
    gl.uniform4fv(u.uLightColor, lights.col);
    gl.uniform4fv(u.uLightDir, lights.dir);
    gl.uniform1i(u.uLightCount, lights.count);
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

  // The quality follows the computer, over ~40 frames at a time (half a
  // second or so): slow frames, a level down (LEVELS); fast for three
  // such stretches in a row, a level up, unless that level had to be left
  // twice already (no pumping up and down).
  // Slow is judged on the work, not only on the time between frames: a
  // browser holding the page at 30 frames a second (a phone saving its
  // battery) has slow frames whatever the quality. Where the graphics card
  // says how long its part took (EXT_disjoint_timer_query_webgl2), frames
  // that were slow while the work was short are not the city's fault; and
  // a drop that did not make the frames quicker is undone, and frames as
  // slow are then taken as the browser's pace (`pace`).
  // cv.js pauses it while the page changes (holdUntil), and on frames it
  // skips on purpose (render's `adapt`).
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
      this.width = 0;
      this.resize();
      return;
    }
    const work = Math.max(cpu, gpu ?? 0);
    const slow = interval > 1 / 48
      && !(this.pace && interval < 1.25 * this.pace)      // the browser's pace
      && !(gpu !== null && work < 0.6 * interval);        // waiting, not working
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
    this.width = 0;  // force the new size
    this.resize();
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
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }


  // ------------------------------------------------------------ what to draw

  // Instances [start, start + count) of the city: their data is read from
  // that place in the buffer (WebGL2 can't start a draw at an instance)
  drawRun(start, count) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cityBuffer);
    for (let i = 0; i < 4; i++) gl.vertexAttribPointer(2 + i, 4, gl.FLOAT, false, FLOATS * 4, start * FLOATS * 4 + i * 16);
    gl.drawElementsInstanced(gl.TRIANGLES, 36, gl.UNSIGNED_SHORT, 0, count);
  }

  // the runs of instances to draw now: the cells in the camera's view, the
  // nearest first, each down to the smallest thing it would show bigger
  // than lodPixels on screen; then what is in no cell (prepare.js)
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
      if (count) out.push([cell.start, count, distance]);
    }
    out.sort((a, b) => a[2] - b[2]);
    if (this.always.count) out.push([this.always.start, this.always.count, 0]);
    return out;
  }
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
