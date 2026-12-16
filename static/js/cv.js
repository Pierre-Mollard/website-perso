/*
  The CV page (templates/cv.html, static/css/cv.css). A "module": it loads
  the 3D city from static/js/city/.

  The page opens as a plain CV. Meanwhile, out of sight, the city is made
  (prepare), in small steps so the page never freezes for long: generated
  in a worker (city/worker.js), while the graphics card's context is made
  and the shaders compiled; then handed to the card a piece at a time, one
  hidden frame drawn, and the quality this computer can hold measured.
  When it is ready, the night comes in, without a jump:
  1. the paper fades, the city appears behind it, dark (cv-night), and each
     section turns into a panel where it is on the page;
  2. each panel lifts off the page, exactly as it looks there, and flies
     to its place in the city (cv-3d): along the camera's way
     (city/route.js), some high, some low, some round a corner, each lit
     by a big neon sign; there the ones the camera is not at fold up. The
     signs, the lamps, the screens power on as the panels fly by them;
  3. now and then, a short glitch (cv-glitch).
  Then scrolling flies the camera down the main road from panel to panel
  (the arrow keys and the ‹ › buttons too, a swipe on a phone): the
  intro, each chapter's list, the sections after (city/route.js). A
  chapter's list (Experience, Side projects) is a menu: picking an entry
  takes the camera off the main road, round a corner into the chapter's
  detour, where each job or project has its own panel; scrolling then
  goes from one to the next, and past the last back onto the main road,
  at the next panel; "Back to the list" (a panel's link, the ↩ button,
  Esc, the browser's back) flies back to the list. The camera follows one
  path at a time (the main road's places, or a detour's), and changes
  path only where both are the same place (usePath). The automatic tour
  (cv-tour.js) follows the scroll bar's route, including both detours.
  The metro map and skill explorer (cv-guide.js) go straight to a station
  instead, like a deep link. Photo mode (cv-photo.js) pauses the tour to
  fly around (cv-flight.js) and frame a shot. The city's settings
  (cv-settings.js) open over the tour or the photo mode.
  The mouse turns the camera's head to look around (a sideways drag on a
  phone). On arrival a
  panel unfolds (is-open): its details open one by one, its side panel
  drops down beside it (cv.css). One panel hangs under a footbridge. Past
  the last panel, one more step: the camera goes on to the credits, a
  pixel billboard on the side of a building, with a quote on it (cv.toml
  `quote`; the footer is kept for screen readers); it boots when the
  camera comes.

  The panels are HTML over the city, so a building in front of one would
  not hide it: each frame, city/occlusion.js works out what of each panel
  the buildings hide, and the panel is clipped to the rest.

  The "Plain version" button goes back to the plain CV; the choice is
  remembered (localStorage), so a recruiter who chose plain gets plain next
  time. Without WebGL2 there is only the plain CV (and no button). For
  visitors whose system asks for less motion, nothing starts by itself;
  the button shows the night at once, without the flight, the flicker or
  the camera following the mouse.

  How the panels and the city line up: both use the same camera. The city
  is drawn by WebGL with a lens of FOV degrees; the panels are ordinary
  HTML placed with CSS 3D transforms, under a CSS "perspective" equal to
  the lens's focal length in pixels. At that distance from the camera, one
  unit of the world is one CSS pixel: a panel there looks exactly like the
  flat page, which is where each one starts its flight.
*/

// (the renderer, its shaders: loaded only when the city is made, after
// the page: prepare)
import { pose, multiply, translation, invertPose } from './city/math.js';
import { makeRoute } from './city/route.js';
import { makeOcclusion } from './city/occlusion.js';
import { makeGuide } from './cv-guide.js';
import { makePhoto } from './cv-photo.js';
import { makeSettings } from './cv-settings.js';
import { makeTour } from './cv-tour.js';

const root = document.documentElement;
const cv = document.querySelector('.cv');
const camera = document.querySelector('.cv-camera');
const panels = [...document.querySelectorAll('.cv-section')];
const ticket = camera.querySelector('.cv-tour-start');
let canvas = document.querySelector('.cv-gl');   // (a new one after a release: release())
const controls = document.querySelector('.cv-controls');
const spacer = document.querySelector('.cv-scroll');
const toggle = document.querySelector('.cv-toggle');
const where = document.querySelector('.cv-where');
const restart = document.querySelector('.cv-restart');
const header = document.querySelector('.site-header');
const { quote } = document.querySelector('.cv-scene').dataset;   // the billboard at the end: its lines, "|" between them
const guide = makeGuide(camera, visitStop);

// what each panel is (route.js plan): a chapter's list (data-chapter), a
// panel of its detour (data-detour), or of the main road; and what the city
// round it says about it (data-neon: its words, "|" between them;
// data-neon-more: its themes' words, for the smaller signs, the same way;
// data-screen: the pixel ad of its screens, data-caption: their name;
// data-neon-added: "below|word", a sign added under each sign of `below`;
// data-film, data-film-video: what its projector shows, city/films.js
// (data-film: its still, "a|b|c" for images side by side; data-film-frames:
// pictures shown in turns after it, "," between them, each "a|b|c" too);
// a job's data-ticker: its LED ticker's text, data-station: its metro
// station's name, data-sign: big letters on a roof by it)
const plan = panels.map((panel) => ({
  chapter: panel.dataset.chapter,
  detour: panel.dataset.detour,
  words: panel.dataset.neon ? panel.dataset.neon.split('|') : [],
  more: panel.dataset.neonMore ? panel.dataset.neonMore.split('|') : [],
  screen: panel.dataset.screen ?? null,
  caption: panel.dataset.caption ?? null,
  added: panel.dataset.neonAdded ? Object.fromEntries(panel.dataset.neonAdded.split('|').map((v, k) => [k ? 'word' : 'below', v])) : null,
  film: panel.dataset.film ? {
    still: panel.dataset.film.split('|'),
    video: panel.dataset.filmVideo ?? null,
    frames: panel.dataset.filmFrames ? panel.dataset.filmFrames.split(',').map((f) => f.split('|')) : [],
  } : null,
  ticker: panel.dataset.ticker ?? null,
  station: panel.dataset.station ?? null,
  sign: panel.dataset.sign ?? null,
}));
const route = makeRoute(plan);   // the camera's ways, a stop per panel
// the detour a panel is on (null: the main road)
const detourOf = (i) => route.detours.find((d) => d.panels.includes(i)) ?? null;
const STORE = 'cv-look';               // 'plain' or 'night'
const FOV = 50 * Math.PI / 180;        // the camera's vertical angle
const LOOK_DOWN = 0.07;                // the camera looks down a little at the panels
const FAR_DIM = 0.3;                   // the least opacity of a panel down the street
const FAR_MENU = 0.8;                  // the same for a chapter's menu (Experience, Side projects)
const INTRO_LIFT = 0.1;                // the first panel, higher than the middle (a share of the free part)
const OCCLUSION_PAD = 3;               // px of the screen: what hides a panel, a little larger (city/occlusion.js)
const ASIDE_GAP = 18;                  // between a panel and its side panel (cv.css)
const GROUND_CLEAR = 90;               // a panel at street level: its bottom this high at least
const CAMERA_LOW = 160;                // the camera never lower (the cars, the street furniture)
const HANGER = 34;                     // a panel under a footbridge hangs this far under it (cv.css cv-hangers)
// How much the mouse turns the head (yaw: left and right, pitch: up and
// down, in radians), and slides the camera that way (slide, units), at the
// edges of the box where it acts (box: its half-size in -1..1 of the
// window; band: round it, where the look fades out). Guided (the
// default): barely, over the whole window (so little that going for the
// buttons or the menu hardly moves it). Free view (its button): wide, in
// the middle of the window only.
const LOOKS = {
  guided: { yaw: 0.025, pitch: 0.012, slide: 15, box: 1, band: 0 },
  free: { yaw: 0.32, pitch: 0.16, slide: 140, box: 0.82, band: 0.15 },
};
let free = false;                      // free view: wide look, the camera stops anywhere
let freeMix = 0;                       // ease into that wider view, even with the mouse still
const SPEED = 9000;                    // a panel's flight from the page: units a second, along the way...
const FLIGHT_MIN = 1.3, FLIGHT_MAX = 4;  // ...but never shorter nor longer than that (s)
const TRAIL = 0.55;                    // s, how long the light trails of a flying panel last
// how far each panel flies up (+) or down (-) on its way, most a third of
// the way along: they part, some over the street, some down into it
const ARCS = [0, 900, -650, 1350, -850, 1750];
// At the lift-off, every other panel whose way crosses under a stop's own
// footbridge (route.js `bridge`) dives under it and climbs back: its top
// UNDER_GAP below the bridge's deck when there, down from UNDER_FROM
// before it and back up by UNDER_FROM after it (along the way). Not a
// panel landing within UNDER_LAND past it (no plunge at the end).
const UNDER_GAP = 220, UNDER_AT = 700, UNDER_FROM = 2600, UNDER_LAND = 3500;
const underBridges = route.main.map((i) => route.stops[i]).filter((st) => st.bridge)
  .map((st) => ({ s: st.s + st.bridge.ahead, y: st.bridge.y }));
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const phone = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 600;
const photo = makePhoto(reduceMotion);
const settings = makeSettings((values) => { options = values; renderer?.tune(values.city); });
let options = settings.values;   // what the visitor chose in the settings panel
let drive = null;   // the hidden driving mode, loaded when it is found (startDrive)
const tour = makeTour(ticket, controls, panels.length + 1, reduceMotion, advanceTour);   // plus the final billboard

let look = 'plain';     // where the page is going: 'plain' or 'night'
let renderer = null;    // the city, made once (prepare)
let preparing = null;   // its making: a promise of it
let cityData = null;    // the city, made by the worker (kept: release())
let visible = null;     // what of a panel the buildings leave seen (city/occlusion.js)
let running = false;    // the animation loop is on
let timers = [];

// ------------------------------------------------------------ memory

function remember(value) {
  try { localStorage.setItem(STORE, value); } catch (e) { /* private mode: not remembered */ }
}
function remembered() {
  try { return localStorage.getItem(STORE); } catch (e) { return null; }
}

// ------------------------------------------------------------ the city

function cssColor(name) {
  return getComputedStyle(root).getPropertyValue(name).trim();
}

// The city's making, once, in the background (a promise; it fails
// without WebGL2), in steps that each keep the page free in between: the
// city in a worker; meanwhile the renderer's context, then its shaders;
// then the city handed to it, a piece per task; one hidden frame; the
// quality measured. The page stays as it is meanwhile.
function prepare() {
  if (preparing) return preparing;
  preparing = (async () => {
    const palette = {
      sky: cssColor('--cv-sky'), fog: cssColor('--cv-fog'), cloud: cssColor('--cv-cloud'),
      moon: cssColor('--cv-moon'), ambient: cssColor('--cv-ambient'), lamp: cssColor('--cv-lamp'),
      warm: cssColor('--cv-window-warm'), cool: cssColor('--cv-window-cool'),
      neon: [1, 2, 3, 4, 5, 6, 7, 8].map((i) => cssColor(`--cv-neon-${i}`)),
    };
    // the code that draws the city, fetched at once (its imports with it)
    for (const module of ['renderer', 'gl', 'shaders', 'atlas', 'pixels', 'films', 'visibility']) preload(`./city/${module}.js`);
    // (made once: after a release, the night again only needs a renderer)
    let made = cityData;
    if (!made) {
      // the worker's code, into the browser's cache all at once: the worker
      // then finds it there instead of asking for one file after the other
      for (const module of ['worker', 'prepare', 'generate', 'atlas', 'pixels', 'format', 'route', 'math']) warmCache(`./city/${module}.js`);
      made = buildCity({ plan, palette, detail: phone ? 0.6 : 1, credits: quote.split('|') });
      made.catch(() => {});   // (a failure is handled where it is awaited, below)
    }
    const { CityRenderer } = await import('./city/renderer.js');
    await nextTask();
    // the graphics card's context: a short freeze of its own
    const r = new CityRenderer(canvas, { palette, calm: reduceMotion, light: phone });
    try {
      await nextTask();
      await r.init();
      cityData = await made;
      await r.load(cityData);
      await new Promise(requestAnimationFrame);
      r.resize();   // the window may have turned while the shaders compiled
      const start = route.roads[0].at(0);
      await r.warm(pose(start.x, 3000, start.z, start.yaw, -LOOK_DOWN), FOV);
      // the quality this computer can draw smoothly (renderer.js pickLevel);
      // even the lowest far too slow (no graphics card: drawn by the
      // processor), the plain CV only (?night: the night anyway, to try)
      // timed at the views of the first two panels: the heaviest of the way
      // (the long main street, its signs), the first the visitor scrolls through
      // (and half way between them, where the camera passes)
      const [s1, s2] = route.main.map((i) => route.stops[i]);
      const road = route.roads[0];
      const views = [[s1.s, s1.y], [(s1.s + s2.s) / 2, (s1.y + s2.y) / 2], [s2.s, s2.y]].map(([s, y]) => {
        const base = road.at(s - 1800), ahead = road.at(s - 900);
        return pose(base.x, y + 150, base.z, Math.atan2(-(ahead.x - base.x), -(ahead.z - base.z)), -LOOK_DOWN);
      });
      const ms = await r.pickLevel(14, 24, views);
      if (ms > 70 && !new URLSearchParams(location.search).has('night')) {
        throw new Error(`too slow here (${Math.round(ms)} ms a frame)`);
      }
    } catch (e) {
      r.dispose();   // its memory on the graphics card, freed
      throw e;
    }
    r.tune(settings.values.city);   // (after the timings: they are of the city as designed)
    visible = makeOcclusion(cityData.solids);
    renderer = r;
    return r;
  })();
  return preparing;
}

// a module asked for now, before it is imported (its own imports with it,
// rather than one after another)
function preload(path) {
  const href = new URL(path, import.meta.url).href;
  if (document.querySelector(`link[href="${href}"]`)) return;
  const link = document.createElement('link');
  link.rel = 'modulepreload';
  link.href = href;
  document.head.append(link);
}

// a file fetched now, only into the browser's cache (a worker loads it
// later). A plain fetch, not <link rel=prefetch>: Safari ignores that.
function warmCache(path) {
  fetch(new URL(path, import.meta.url)).then((response) => response.arrayBuffer()).catch(() => {});
}

// Lets the page run (draw, scroll, answer a click) before the next step:
// a new task, when the browser is idle (requestIdleCallback; not in
// Safari), at most `wait` ms later.
function nextTask(wait = 100) {
  return new Promise((resolve) => {
    if (window.requestIdleCallback) requestIdleCallback(() => resolve(), { timeout: wait });
    else setTimeout(resolve, 0);
  });
}

// the city, made in a worker; where a module worker can't run (an old
// browser), here, on the page
function buildCity(args) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./city/worker.js', import.meta.url), { type: 'module' });
    // no answer within 10 s (it takes a tenth of that): on the page then
    const timer = setTimeout(() => { worker.terminate(); reject(new Error('the worker did not answer')); }, 10000);
    const done = () => { clearTimeout(timer); worker.terminate(); };
    worker.onmessage = ({ data }) => { done(); if (data.error) reject(new Error(data.error)); else resolve(data); };
    worker.onerror = (e) => { done(); reject(e); };
    worker.postMessage(args);
  }).catch(async (e) => {
    console.warn('cv: no worker, the city is made on the page:', e.message || e);
    // (the generator is loaded only then: the worker loads its own)
    const { makeCity } = await import('./city/prepare.js');
    return makeCity(args);
  });
}

// ------------------------------------------------------------ the layout in the street

// Sizes of the moment: the window, the lens, where each panel hangs and
// where the camera stops in front of it, the camera's paths. Recomputed
// on resize.
let view = null;
let activeKey = 'main';   // the camera's path now (view.active): 'main', or a detour's

function layout() {
  // Measure in one pass. In the street, sheets have a known border-box
  // size; there's no need to unfold and lay out every job to find it.
  const street = root.classList.contains('cv-3d');
  if (street && !phone) root.classList.add('cv-measure');
  // the window (what .cv fills once it is the street: not the paper's size
  // before, or the camera would be placed for a page as tall as the CV)
  const W = root.clientWidth || window.innerWidth;
  const H = root.clientHeight || window.innerHeight;
  const focal = H / 2 / Math.tan(FOV / 2);
  const narrow = W <= 760;  // cv.css: the side panel moves inside at 47.5rem
  // A phone (upright or sideways), or a narrow window: a scrollable sheet.
  const compact = narrow || phone;
  // Measure the bar in its new layout, including on crossing 760px.
  root.classList.toggle('cv-sheet', compact);
  // (compact and wider than tall, a phone held sideways: the sheet on the
  // right, the whole height; the city, the panel's place, on the left)
  const sideways = compact && W > 1.2 * H;
  // the part of the window free for a panel: under the site's header,
  // above the buttons; a panel shows in its middle
  const head = header?.getBoundingClientRect(), bar = controls.getBoundingClientRect();
  const top = Math.max(0, head?.bottom ?? 0) + 12;
  const bottom = (controls.hidden ? H : Math.min(H, bar.top)) - 12;
  const room = Math.max(0.5 * H, bottom - top);
  // (compact: in the band above the sheet, cv-sheet: the panel's place,
  // its big sign, there)
  const middle = (top + bottom) / 2 - H / 2;  // px under the window's middle
  // compact: the sheet's place on the screen (cv.css cv-sheet), from under
  // the header to above the buttons, 12 px from the sides (a phone held
  // sideways: the right part). Every panel is that size there (cv-compact:
  // the sheet, and its twin in the street the same), so at its place the
  // camera sees its twin exactly where its sheet then comes
  const sheetL = sideways ? Math.round(0.42 * W) : 12, sheetR = W - 12;
  const sheetW = sheetR - sheetL, sheetH = bottom - top;
  // the sizes of the panels unfolded, with their side panels (cv-measure:
  // all open at once, nothing moving), to frame them as they will be.
  // Leaving the compact layout on resize: measure as desktop panels.
  if (!compact) root.classList.remove('cv-compact');
  // Frame the ticket with the intro, as one stop. A phone splits its
  // fixed space between the sheet and the ticket in CSS.
  const ticketH = street && !compact ? ticket.offsetHeight : 0;
  const sizes = panels.map((panel, i) => {
    if (compact && street) return { w: sheetW, h: Math.round(sheetH), aw: 0, ah: 0 };
    const aside = panel.querySelector('.cv-aside');
    const beside = aside && !narrow && !compact;   // on a phone it is inside the panel, at its end
    const h = panel.offsetHeight + (i === 0 && ticketH ? ASIDE_GAP + ticketH : 0);
    return { w: panel.offsetWidth, h, aw: beside ? aside.offsetWidth + ASIDE_GAP : 0, ah: beside ? aside.offsetHeight : 0 };
  });
  root.classList.remove('cv-measure');
  root.classList.toggle('cv-compact', compact);
  if (compact) {
    cv.style.setProperty('--cv-sheet-w', `${sheetW}px`);
    cv.style.setProperty('--cv-sheet-h', `${Math.round(sheetH)}px`);
    cv.style.setProperty('--cv-bar', `${Math.round(bar.height)}px`);
    cv.style.setProperty('--cv-sheet-top', `${Math.round(top)}px`);
    cv.style.setProperty('--cv-sheet-left', `${sheetL}px`);
  }
  // what frames a thing of this size: the camera's distance to it (whole
  // on screen; compact: as wide as the screen, as tall as it is)
  const fitAll = (groupW, groupH, depth = 0) => Math.max(1.06 * focal, groupH * focal / (0.92 * room) + depth, groupW * focal / ((narrow ? 0.94 : 0.7) * W));
  const stops = panels.map((panel, i) => {
    const st = route.stops[i];   // on its road: the main one, or its detour's
    const { w, h, aw, ah } = sizes[i];
    const side = st.side;   // the panel on this side of the way (1: to its right)
    // the side panel goes toward the street's middle (cv.css cv-aside-left)
    panel.classList.toggle('cv-aside-left', side > 0);
    const groupW = w + aw, groupH = Math.max(h, ah);
    // far enough to fit in the free part (with room around); never nearer than 1:1
    // compact: the camera exactly where it sees the panel as its sheet:
    // the panel square to its line of sight (which looks down LOOK_DOWN),
    // at the depth D (along that line) that makes it the sheet's width,
    // its middle `toSheet` px right of the window's middle and `toTop` px
    // below it (its top edge at the sheet's top). In the camera's frame
    // the panel's middle is at (X, Y, D): back in the street, the camera
    // is `distance` before it along the way, camY high, camLat across.
    const cosL = Math.cos(LOOK_DOWN), sinL = Math.sin(LOOK_DOWN);
    const D = compact ? focal * groupW / sheetW : 0;
    const toSheet = (sheetL + sheetR) / 2 - W / 2;
    const toTop = top + h * focal / Math.max(1, D) / 2 - H / 2;
    const X = toSheet * D / focal, Y = -toTop * D / focal;
    // On wide, shallow windows, frame the intro and ticket by their
    // nearer edge. Limit their sideways shift below so tilting them
    // toward the camera brings that edge at most ~15% of their width closer.
    const withTicket = i === 0 && ticketH > 0;
    const depth = withTicket ? 0.15 * w : 0;
    const distance = compact ? sinL * Y + cosL * D : fitAll(groupW, groupH, depth);
    // where along the way: `distance` ahead of the stop (but short of the
    // next corner: st.room; then the camera further back), or, hanging
    // from a footbridge (route.js hang), where the bridge is, the camera
    // `distance` before it; its top under the bridge, whatever its height
    const hang = st.hang;
    if (!hang !== !panel.querySelector('.cv-hangers')) {
      if (hang) {
        const hangers = document.createElement('span');
        hangers.className = 'cv-hangers';
        hangers.setAttribute('aria-hidden', 'true');
        panel.prepend(hangers);
      } else {
        panel.querySelector('.cv-hangers').remove();
      }
    }
    // its glow (lit by its sign), the scanlines while it flies and the
    // flash when it lands: elements of their own (placePanels, cv.css),
    // whose changes the graphics card makes alone (opacity, transform):
    // the panel itself is not redrawn for them
    for (const name of ['cv-glow', 'cv-scan', 'cv-flash']) {
      if (panel.querySelector(`.${name}`)) continue;
      const fx = document.createElement('span');
      fx.className = name;
      fx.setAttribute('aria-hidden', 'true');
      panel.prepend(fx);
    }
    const ahead = hang ? hang.ahead : Math.min(distance, st.room);
    // (a panel at street level, route.js ground: its bottom, with its side
    // panel's, above the pavement)
    const y = hang ? hang.y - HANGER - h / 2 : Math.max(st.y, groupH - h / 2 + GROUND_CLEAR);
    // across the street (from the way's middle, to its right): beside the
    // way, so the camera flies past it, its outer edge clear of the fronts
    const lat = side * Math.max(w / 2 + 40, Math.min(w / 2 + 170, st.street.front - 120 - w / 2));
    const groupLat = lat - side * aw / 2;   // the middle of panel and side panel
    const fx = -Math.sin(st.yaw), fz = -Math.cos(st.yaw);   // along the way
    const rx = Math.cos(st.yaw), rz = -Math.sin(st.yaw);    // to its right
    const x = st.x + fx * ahead + rx * lat, z = st.z + fz * ahead + rz * lat;
    // the camera: in front of it, a little toward the street's middle, so
    // the panel sits off-centre on screen (centred on a phone), but whole
    // on screen: its edge at least 7% of the width from the side (it is
    // turned toward the camera: its near edge shows larger)
    const onScreen = groupW * focal / distance;
    const maxShift = withTicket ? 0.25 * focal : 0.17 * W;
    const shift = compact ? 0 : Math.max(0, Math.min(maxShift, W / 2 - onScreen / 2 - 0.07 * W));
    // (sideways: the panel's place in the left part, beside the sheet)
    const camLat = compact ? groupLat - X : groupLat - side * shift * distance / focal;
    // a little above it, looking down at it; higher still to show it lower
    // on screen, in the middle of the free part
    const camY = compact ? y - cosL * Y + sinL * D : y + distance * Math.tan(LOOK_DOWN) + middle * distance / focal;
    // taller than the free part of the screen: read in steps,
    // from its top at the top of the free part down to its bottom at its
    // bottom, each step three quarters of the screen further (camera
    // places: views, its height on screen lower by `off` px each)
    const tall = groupH * focal / (distance - depth);
    const reach = tall / 2 - room / 2 + 10;
    // (compact: one place; the panel is a flat sheet there, read by
    // scrolling it with a finger, cv-sheet below)
    const n = !compact && reach > 0 ? Math.ceil(2 * reach / (0.75 * room)) + 1 : 1;
    // the first panel (the name, the first thing seen): higher than the
    // middle, by INTRO_LIFT of the free part, its top still in it (the
    // camera lower: the panel shows higher)
    const lift = i === 0 && !compact && n === 1 ? Math.max(0, Math.min(INTRO_LIFT * room, (room - tall) / 2 - 16)) : 0;
    // at a job's panel (route.js aim), the camera turned toward what the
    // city has round it: it goes round the panel's middle (orbit), so the
    // panel stays where it was on the screen (not on a phone: its sheet)
    const aim = compact ? null : st.aim;
    const views = Array.from({ length: n }, (_, j) => (n > 1 ? reach - 2 * reach * j / (n - 1) : 0))
      .map((off) => orbit({ lat: camLat, y: Math.max(CAMERA_LOW, camY + (off - lift) * distance / focal) }, distance, groupLat, y, aim));
    // turned toward the camera, but not fully: it stays in perspective
    // (compact: fully, it fills the width: no edge nearer, larger)
    // (compact: square to the camera's line of sight, as flat as the sheet)
    const v0 = views[0];
    const yaw = compact ? st.yaw : st.yaw + Math.atan2(v0.lat - lat, distance - (v0.ds ?? 0)) * 0.7 + (aim?.yaw ?? 0) * 0.3;
    // (compact: facing the camera squarely, as flat as the sheet)
    const pitch = compact ? -LOOK_DOWN : (-LOOK_DOWN + (aim?.pitch ?? 0)) * 0.7;
    const still = pose(x, y, z, yaw, pitch);
    const matrix = multiply(still, translation(0, h / 2, 0));
    const parked = { still, matrix, transform: cssObject(matrix), arrived: 1, flying: false };
    if (withTicket) {
      // The ticket opens once the intro lands. Share its plane so both
      // panels follow the camera without another transform per frame.
      ticket.style.setProperty('--ticket-width', `${w}px`);
      ticket.style.setProperty('--ticket-pose', `${parked.transform} translateY(${h - ticketH}px)`);
    }
    return { x, y, z, yaw, pitch, w, h, aw, ah, side, hang: !!hang, distance, road: st.road, s: st.s + ahead - distance, views, parked };
  });
  // the credits: the camera in front of the billboard, framing it (with
  // its frame and its lamps), a little above it like the panels
  const cr = route.credits;
  const cd = fitAll(cr.width + 160, cr.height + 300);
  const camAt = route.roads[0].at(cr.s - cd);
  const credits = {
    s: cr.s - cd,
    cam: {
      lat: (cr.x - camAt.x) * Math.cos(camAt.yaw) - (cr.z - camAt.z) * Math.sin(camAt.yaw),
      y: cr.y + cd * Math.tan(LOOK_DOWN) + middle * cd / focal,
    },
  };
  // The camera's paths: its places in order, along one road, each
  // knowing its panel (a tall panel can have several: views);
  // `spans`: each panel's first and last place on the path.
  //   main      the main road: its panels, then the credits
  //   detours   the same places as the main road up to the chapter's list
  //             (branch: its last place there), then the detour's panels,
  //             then the first place of the panel after the list, further
  //             along the detour's road (rejoin; rejoinMain: that place on
  //             the main path)
  function makePath(key, road, panelsOn) {
    const places = [], spans = new Map();
    for (const i of panelsOn) {
      const first = places.length;
      for (const cam of stops[i].views) places.push({ s: stops[i].s + (cam.ds ?? 0), cam, panel: i });
      spans.set(i, [first, places.length - 1]);
    }
    return { key, road, main: road === 0, places, spans, branch: Infinity, rejoin: -1, rejoinMain: -1 };
  }
  const main = makePath('main', 0, route.main);
  main.places.push(credits);
  const paths = [main];
  for (const d of route.detours) {
    const path = makePath(`detour${d.road}`, d.road, [...route.main.slice(0, route.main.indexOf(d.chapter) + 1), ...d.panels]);
    path.branch = path.spans.get(d.chapter)[1];
    path.detour = d;
    if (d.rejoin >= 0) {
      path.places.push({ s: stops[d.rejoin].s + d.extra, cam: stops[d.rejoin].views[0], panel: d.rejoin });
      path.rejoin = path.places.length - 1;
      path.spans.set(d.rejoin, [path.rejoin, path.rejoin]);
      path.rejoinMain = main.spans.get(d.rejoin)[0];
    }
    paths.push(path);
  }
  // leaving a panel under a bridge, the camera rises only once past the bridge
  for (const path of paths) {
    for (const [i, [, last]] of path.spans) {
      const st = stops[i], next = path.places[last + 1];
      if (st.hang && next) path.places[last].riseFrom = Math.min(0.6, (st.distance + 700) / (next.s - path.places[last].s));
    }
  }
  // the rails the panels fly along at the lift-off: each road's places
  // (the main road's, a detour's: from the start, round its block)
  const rails = route.roads.map((road, r) => ({ road, places: paths.find((p) => p.road === r).places }));
  // the scroll: 90% of the window's height from one place to the next
  const step = 0.9 * H;
  const active = paths.find((p) => p.key === activeKey) ?? main;
  // the whole tour, in the page's order: every place of every panel, the
  // jobs' and the projects' too, then the credits. What the scroll bar
  // shows (barPlace); `firsts`: where each panel's first place is in it
  const tour = [], firsts = [];
  stops.forEach((st, i) => {
    firsts.push(tour.length);
    st.views.forEach((_, k) => tour.push({ panel: i, k }));
  });
  tour.push({ panel: -1, k: 0 });
  view = { W, H, focal, narrow, compact, stops, paths, active, path: active.places, rails, step, tour, firsts };
  // A phone (or a narrow window): the panels are not in the street but
  // the one in front is a flat sheet from under the header down to the
  // buttons at most, scrolled with a finger (cv.css cv-sheet); the city
  // flies from place to place behind it.
  if (!compact) dropPreviews();
  shown = '';   // the bar's label depends on the layout, too
  placesChanged = true;   // the panels' shadows are redrawn (placePanels)
  cv.style.perspective = `${focal}px`;
  // In the street only the sticky header and spacer take up space. A
  // fixed step per place, on either road, with the credits at the bottom.
  spacer.style.setProperty('--cv-scroll', `${(tour.length - 1) * step + H - (head?.height ?? 0)}px`);
}

// Where the visitor is going. `goal` is the only thing that says so: a key,
// the wheel, a button, a swipe set it (go), the scroll bar too when it is
// moved by hand (barMoved); the camera goes to it. The bar only shows it
// (showBar): whatever the browser does with the bar (a window made taller,
// a scroll cut short), the camera still goes where it was asked to.
let goal = 0;       // a place of the path: 2, the third; 2.4, on the way (free view)
let lead = 0;       // what the camera follows: it joins the goal in half a second, so it sets off gently
let setOff = 0;     // not before then (clock): a phone's sheet fades out first (go)
// Scale the lead and the spring together: the same easing and braking,
// a little quicker. The city's clock and the input delays stay in seconds.
const TRAVEL_RATE = 1.15;
const LEAD = 6 * TRAVEL_RATE;     // how fast it joins it (1/s)
let barAt = 0;      // where showBar last left the bar: elsewhere, the visitor moved it
let barHeld = false;   // the visitor is moving it
let byBar = false;     // what is going on comes from the bar: it must not be moved under the hand
// where the camera is going, as a place of the tour: past what is between
// (pending, mainNext: a panel or a place it reaches by another path)
function barPlace() {
  if (pending !== null) return view.firsts[pending];
  const path = mainNext !== null ? view.paths[0] : view.active;
  const at = Math.max(0, Math.min(path.places.length - 1, mainNext ?? goal));
  const placeOf = (p) => {
    const i = path.places[p].panel;
    return i === undefined ? view.tour.length - 1 : view.firsts[i] + p - path.spans.get(i)[0];
  };
  return lerp(placeOf(Math.floor(at)), placeOf(Math.ceil(at)), at % 1);
}
function showBar() {
  if (byBar) return;
  window.scrollTo({ top: barPlace() * view.step, behavior: 'instant' });
  barAt = window.scrollY;
  barHeld = false;
}

// ------------------------------------------------------------ the camera

const mouse = { x: 0, y: 0, tx: 0, ty: 0 };  // now and target, -1..1
let progress = 0;      // along the way: 0 at the first panel, 1 at the second...
let speed = 0;         // velocity along the road, in warpOf's units per second

// From one place to the next, the camera moves like a weight on a spring
// that does not bounce (critically damped): it sets off gently, goes,
// slows down and stops, never jerks, whatever the scroll does. Slower on
// a narrow screen (a phone held upright: it sees a narrow slice of the
// city sideways, where the same turn of the camera sweeps by three times
// as fast): up to twice as slow. Slower too between two places far apart
// (the main road past a whole detour: several blocks): up to FAR_MAX.
// A step's length counts its corners as longer (warpOf): round a corner
// the camera goes slower, so it turns slowly.
const GLIDE = 3 * TRAVEL_RATE;   // the spring's rate (1/s) on a wide screen
const FAR = 4500;      // a step longer than this (units along the way) is slower...
const FAR_MAX = 3;     // ... up to this many times

// A place is useful for navigation, but a poor unit for motion. When
// stepping several times in a row the camera used to change speed at
// each stop in proportion to the length of the next street. Run the
// spring in distance instead, converting only at its two ends.
function distances(path) {
  if (path.distances) return path.distances;
  const road = route.roads[path.road], d = [0];
  for (let i = 1; i < path.places.length; i++) {
    const a = path.places[i - 1], b = path.places[i];
    // Two views of the same tall panel: a vertical move only.
    d.push(d[i - 1] + (warpOf(road, a, b).total || FAR));
  }
  path.distances = d;
  return d;
}

function distanceAt(d, p) {
  return lerp(d[Math.floor(p)], d[Math.ceil(p)], p % 1);
}

function placeAt(d, s) {
  if (s <= 0) return 0;
  for (let i = 1; i < d.length; i++) {
    if (s < d[i]) return i - 1 + (s - d[i - 1]) / (d[i] - d[i - 1]);
  }
  return d.length - 1;
}

function glide(t, dt) {
  if (reduceMotion || (Math.abs(goal - progress) < 1e-6 && Math.abs(speed) < 0.01 && Math.abs(goal - lead) < 1e-6)) {
    progress = lead = goal;
    speed = 0;
    return;
  }
  const d = distances(view.active);
  const start = distanceAt(d, progress), end = distanceAt(d, goal);
  // A reversal should brake straight away. Keep the camera's velocity,
  // but don't let a stale lead keep accelerating it away from the goal.
  const from = Math.max(Math.min(start, end), Math.min(Math.max(start, end), distanceAt(d, lead)));
  // Follow the middle of this frame's lead movement. That keeps the
  // take-off nearly identical at 30 and 60 Hz, including after a sheet.
  const elapsed = Math.max(0, Math.min(dt, t - setOff));
  const to = Math.abs(from - end) < 0.01 ? end : end + (from - end) * Math.exp(-elapsed * LEAD);
  lead = placeAt(d, to);
  const target = (from + to) / 2;
  const narrow = Math.min(2, Math.max(1, 1.6 * view.H / view.W));
  const last = Math.min(d.length - 1, Math.max(1, end >= start ? Math.ceil(goal) : Math.floor(goal) + 1));
  // Use the distance remaining at mid-frame, never less than the last
  // step: the spring shouldn't tighten suddenly just before it lands.
  const length = Math.max(Math.abs(end - start - speed * dt / 2), d[last] - d[last - 1]);
  const far = Math.min(FAR_MAX, Math.max(1, (length / FAR) ** 0.7));
  const w = GLIDE / narrow / far;
  const x = start - target, e = Math.exp(-w * dt);
  const next = target + (x + (speed + w * x) * dt) * e;
  speed = (speed - w * (speed + w * x) * dt) * e;
  progress = placeAt(d, next);
  if (next < 0 || next > d[d.length - 1]) speed = 0;
}
let lastTime = 0;

// The mouse: where it is in the window (or, in free view, in the middle
// of it: LOOKS box) turns the head that way (fully at the box's edges).
// Out of the box it eases back to straight ahead, over a band round the
// box: going for the buttons, the menu or the side panels leaves the
// camera alone. A finger
// (a phone): a sideways drag turns the head left and right, and it stays
// so (a drag up or down steps, or scrolls in free view)
let pointer = null;   // where the mouse is, -1..1 of the window
function aimLook() {
  if (!pointer) return;
  const { box, band } = free ? LOOKS.free : LOOKS.guided;
  const fade = (a) => (band > 0 ? 1 - smoothstep(box, box + band, Math.abs(a)) : 1);
  const f = fade(pointer[0]) * fade(pointer[1]);
  mouse.tx = Math.max(-1, Math.min(1, pointer[0] / box)) * f;
  mouse.ty = Math.max(-1, Math.min(1, pointer[1] / box)) * f;
}
let drag = null;
window.addEventListener('pointermove', (event) => {
  if (event.pointerType === 'mouse') {
    if (event.target.closest?.('dialog')) return;
    pointer = [(event.clientX / window.innerWidth) * 2 - 1, (event.clientY / window.innerHeight) * 2 - 1];
    aimLook();
  } else if (drag && event.pointerId === drag.id) {
    mouse.tx = Math.max(-1, Math.min(1, drag.from - 2.4 * (event.clientX - drag.x) / window.innerWidth));
  }
}, { passive: true });
window.addEventListener('pointerdown', (event) => {
  // (a phone's sheets: a sideways swipe goes to the next place instead)
  if (event.pointerType !== 'mouse' && !view?.compact && !event.target.closest?.('dialog, .cv-settings')) {
    drag = { id: event.pointerId, x: event.clientX, from: mouse.tx };
  }
}, { passive: true });
for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => { drag = null; }, { passive: true });
document.addEventListener('mouseleave', () => { mouse.tx = 0; mouse.ty = 0; });

const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

// At the lift-off the panels' places are worked out again, from their size
// as panels (layout): the camera's place in front of the first one moves a
// little. It must not jump (the city and the panels with it): it starts
// from where it was and glides there, CAM_SHIFT s, while the panels fly.
const CAM_SHIFT = 1.6 / TRAVEL_RATE;
let camShift = null;   // { lat, y, start, duration }: what it still has to go

// across the way, the camera moves over between these shares of a move
// (spread over it: no quick sideways swing)
const LAT_FROM = 0.05, LAT_TO = 0.95;
// the camera's pose for a place along its path (p: 1.5, half way from
// the second place to the third), with the mouse's sway
// A camera place (cam: { lat, y }, `distance` before a panel whose middle
// is at lat pLat, height pY) turned by aim ({ yaw: to the left, pitch: up },
// or null: as it is) round the panel's middle: the panel seen at the same
// place on the screen, what is beside it, over or under it, coming into
// view. The place gains ds (how much further along the way it is) and the
// turn (cameraPose adds it to where it looks).
function orbit(cam, distance, pLat, pY, aim) {
  if (!aim) return cam;
  // from the camera to the panel's middle: ahead (a), to the right (l), up (u)
  const a = distance, l = pLat - cam.lat, u = pY - cam.y;
  const cy = Math.cos(aim.yaw), sy = Math.sin(aim.yaw);
  const a1 = a * cy + l * sy, l1 = -a * sy + l * cy;          // turned to the left
  const f = Math.hypot(a1, l1);
  const cp = Math.cos(aim.pitch), sp = Math.sin(aim.pitch);
  const f2 = f * cp - u * sp, u2 = f * sp + u * cp;             // turned up
  const k = f2 / f;
  return { lat: pLat - l1 * k, y: pY - u2, ds: distance - a1 * k, aimYaw: aim.yaw, aimPitch: aim.pitch };
}

// Round a corner the camera goes slower: from a place to the next, how
// far along the way it is at f (0..1 of the move) follows a table where
// the stretches where its heading turns (it looks LOOK_AHEAD ahead: from
// before the corner to after it) count CORNER_SLOW times longer per
// radian turned over a RADIUS (route.js corners). total: the move's
// length so counted. Made once per pair of places (kept on the first).
const LOOK_AHEAD = 900, CORNER_SLOW = 2.5, CORNER_R = 800, WARP_N = 64;
function warpOf(road, a, b) {
  if (a.warp && a.warp.to === b.s) return a.warp;
  const lookYaw = (s) => { const p = road.at(s), q = road.at(s + LOOK_AHEAD); return Math.atan2(-(q.x - p.x), -(q.z - p.z)); };
  const ds = (b.s - a.s) / WARP_N;
  const cum = [0];
  let prev = lookYaw(a.s);
  for (let k = 1; k <= WARP_N; k++) {
    const yaw = lookYaw(a.s + ds * k);
    let turn = yaw - prev;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));   // (the short way round)
    prev = yaw;
    cum.push(cum[k - 1] + Math.abs(ds) + CORNER_SLOW * CORNER_R * Math.abs(turn));
  }
  a.warp = { to: b.s, cum, total: cum[WARP_N] };
  return a.warp;
}
// where along the way, f (0..1) of the move from place a to place b
function alongAt(road, a, b, f) {
  if (a.s === b.s) return a.s;
  const { cum, total } = warpOf(road, a, b);
  const want = f * total;
  let k = 1;
  while (k < WARP_N && cum[k] < want) k++;
  const u = cum[k] > cum[k - 1] ? (want - cum[k - 1]) / (cum[k] - cum[k - 1]) : 0;
  return a.s + (b.s - a.s) * (k - 1 + u) / WARP_N;
}

function cameraPose(p, t) {
  const road = route.roads[view.active.road];
  const last = view.path.length - 1;
  const i = Math.min(last, Math.max(0, Math.floor(p)));
  const j = Math.min(last, i + 1);
  const f = Math.min(1, Math.max(0, p - i));
  const a = view.path[i], b = view.path[j];
  // along the way, from one stop to the next (slower round corners:
  // alongAt); across it, the camera moves over through the move, a
  // little later than it goes along, so it passes beside the panel it
  // leaves; up or down to the next panel's height
  const along = alongAt(road, a, b, f);
  const base = road.at(along);
  let lat = lerp(a.cam.lat, b.cam.lat, smoothstep(LAT_FROM, LAT_TO, f));
  let y = lerp(a.cam.y, b.cam.y, smoothstep(a.riseFrom ?? 0, 1, f));
  // just after the lift-off: from where it was, gliding to its place
  if (camShift) {
    const k = smoothstep(0, 1, (t - camShift.start) / camShift.duration);
    if (k >= 1) camShift = null;
    else { lat += camShift.lat * (1 - k); y += camShift.y * (1 - k); }
  }
  const rx = Math.cos(base.yaw), rz = -Math.sin(base.yaw);
  let x = base.x + rx * lat, z = base.z + rz * lat;
  // it looks a little ahead along the way, so it turns into a corner
  // before reaching it, smoothly
  const ahead = road.at(along + LOOK_AHEAD);
  let yaw = Math.atan2(-(ahead.x - base.x), -(ahead.z - base.z)), pitch = -LOOK_DOWN;
  // turned at a job's panel (orbit), and back, as the camera moves across
  const turn = smoothstep(LAT_FROM, LAT_TO, f);
  yaw += lerp(a.cam.aimYaw ?? 0, b.cam.aimYaw ?? 0, turn);
  pitch += lerp(a.cam.aimPitch ?? 0, b.cam.aimPitch ?? 0, turn);
  if (!reduceMotion) {
    // The mouse turns the camera's head, as one looks around: toward the
    // right when it goes right, down when it goes down. The camera slides
    // a little the same way too, so the near things pass in front of the
    // far ones (that shows the depth). A slow drift as well, so the scene
    // breathes without a mouse.
    const dx = mouse.x + Math.sin(t * 0.21) * 0.05;
    const dy = mouse.y + Math.sin(t * 0.17 + 1) * 0.04;
    const slide = lerp(LOOKS.guided.slide, LOOKS.free.slide, freeMix);
    x += rx * dx * slide;
    z += rz * dx * slide;
    y -= dy * slide / 2;
    yaw -= dx * lerp(LOOKS.guided.yaw, LOOKS.free.yaw, freeMix);
    pitch -= dy * lerp(LOOKS.guided.pitch, LOOKS.free.pitch, freeMix);
  }
  return { matrix: pose(x, y, z, yaw, pitch), yaw, pitch };
}

// CSS wants the same matrices with y pointing down (the screen's way)
function cssCamera(m) {
  const v = Array.from(m, (n) => (Math.abs(n) < 1e-10 ? 0 : n));
  v[1] = -v[1]; v[5] = -v[5]; v[9] = -v[9]; v[13] = -v[13];
  return `matrix3d(${v.join(',')})`;
}
// (a panel hangs from the middle of its top edge: it unfolds downward)
function cssObject(m) {
  const v = Array.from(m, (n) => (Math.abs(n) < 1e-10 ? 0 : n));
  v[4] = -v[4]; v[5] = -v[5]; v[6] = -v[6]; v[7] = -v[7];
  return `translate(-50%, 0) matrix3d(${v.join(',')})`;
}

// ------------------------------------------------------------ the panels' flight

// for each panel: where it starts (on the page) and when, or null: in place
let flights = [];

// the pose where a panel looks exactly as on the flat page: in front of
// the camera at the focal distance, the middle of its top edge where it
// was on screen
function pagePose(rect, cam) {
  const cx = rect.left + rect.width / 2, cy = rect.top;
  const m = multiply(cam.matrix, translation(cx - view.W / 2, view.H / 2 - cy, -view.focal));
  return { x: m[12], y: m[13], z: m[14], yaw: cam.yaw, pitch: cam.pitch };
}


// The camera's rail along a road (view.rails): where the camera passes
// at a place s along it (across the way: lat; its height: y), the same as
// cameraPose between its places. Flying panels follow their own road's:
// it goes down the streets, round their corners, under the bridges, never
// through a building.
function railAt(rail, s) {
  const path = rail.places;
  let j = 0;
  while (j < path.length - 2 && path[j + 1].s < s) j++;
  const a = path[j], b = path[Math.min(j + 1, path.length - 1)];
  const f = b.s > a.s ? Math.min(1, Math.max(0, (s - a.s) / (b.s - a.s))) : 0;
  return {
    lat: lerp(a.cam.lat, b.cam.lat, smoothstep(LAT_FROM, LAT_TO, f)),
    y: lerp(a.cam.y, b.cam.y, smoothstep(a.riseFrom ?? 0, 1, f)),
  };
}

// a point of the world seen from a rail at s: { along, lat, up } (and back)
function toRail(rail, s, p) {
  const base = rail.road.at(s), at = railAt(rail, s);
  const dx = p[0] - base.x, dz = p[2] - base.z;
  const c = Math.cos(base.yaw), n = Math.sin(base.yaw);
  return { along: -n * dx - c * dz, lat: c * dx - n * dz - at.lat, up: p[1] - at.y };
}
function fromRail(rail, s, o) {
  const base = rail.road.at(s), at = railAt(rail, s);
  const c = Math.cos(base.yaw), n = Math.sin(base.yaw);
  const lat = at.lat + o.lat;
  return { x: base.x - n * o.along + c * lat, y: at.y + o.up, z: base.z - c * o.along - n * lat, yaw: base.yaw };
}

// A panel's flight: from where it was on the page (in front of the
// camera) to its place, along the rail, at a steady speed (only its first
// and last moments eased). On the way it keeps an offset from the rail,
// which goes from where it started to where it ends: it rises early from
// below the page, and keeps within the street's width.
function makeFlight(i, from, start, shortest = FLIGHT_MIN) {
  const st = view.stops[i];
  const rail = view.rails[st.road];
  const top = st.parked.matrix;
  const s0 = rail.places[0].s + toRail(rail, rail.places[0].s, [from.x, from.y, from.z]).along;
  const s1 = st.s + st.distance;
  const o0 = toRail(rail, s0, [from.x, from.y, from.z]);
  const o1 = toRail(rail, s1, [top[12], top[13], top[14]]);
  const duration = Math.min(FLIGHT_MAX, Math.max(shortest, 0.6 + Math.abs(s1 - s0) / SPEED));
  // (every other panel, its way under a bridge: underBridges)
  const under = i % 2 ? underBridges.find((b) => s0 < b.s - UNDER_FROM && s1 > b.s + UNDER_LAND) ?? null : null;
  return {
    rail, start, duration, s0, s1, o0, o1, w: st.w, arc: ARCS[i % ARCS.length] * (i < ARCS.length ? 1 : 0.5), under,
    yaw0: from.yaw - rail.road.at(s0).yaw, yaw1: st.yaw - rail.road.at(s1).yaw,
    pitch0: from.pitch, pitch1: st.pitch,
    trail: [],   // the places it went through lately (its light trails)
  };
}

// steady, but for a soft start and a soft stop
const steady = (k) => {
  const e = 0.1;   // the share eased at each end
  if (k < e) return k * k / (2 * e * (1 - e));
  if (k > 1 - e) return 1 - (1 - k) * (1 - k) / (2 * e * (1 - e));
  return (k - e / 2) / (1 - e);
};

// the pose of panel i now (of the middle of its top edge): in flight, or
// in place; `still`: the pose of its middle in place (its shadow);
// `flying`: on its way
function panelPose(i, t) {
  const { parked } = view.stops[i];
  const flight = flights[i];
  if (!flight) return parked;
  const k = Math.min(1, Math.max(0, (t - flight.start) / flight.duration));
  const along = lerp(flight.s0, flight.s1, steady(k));
  const rise = smoothstep(0, 0.35, k);              // up from below the page, early
  const turn = smoothstep(0, 1, k);
  const o = {
    along: lerp(flight.o0.along, flight.o1.along, turn),
    lat: lerp(flight.o0.lat, flight.o1.lat, turn),
    // (and its own arc, up or down: none at its two ends)
    up: lerp(flight.o0.up, flight.o1.up, rise) + flight.arc * 6.75 * k * (1 - k) * (1 - k),
  };
  // within the street (its fronts 1000 or more from its middle), soon after it starts
  const rail = railAt(flight.rail, along);
  const room = Math.max(0, 940 - flight.w / 2);
  const inside = Math.min(room, Math.max(-room, rail.lat + o.lat)) - rail.lat;
  o.lat = lerp(o.lat, inside, smoothstep(0, 0.2, k) * (1 - smoothstep(0.85, 1, k)));
  const p = fromRail(flight.rail, along, o);
  // under a bridge on the way: down below its deck as it passes it
  if (flight.under) {
    const b = flight.under;
    const dip = 1 - smoothstep(UNDER_AT, UNDER_FROM, Math.abs(along - b.s));
    p.y = Math.min(p.y, lerp(p.y, b.y - UNDER_GAP, dip));
  }
  const yaw = p.yaw + lerp(flight.yaw0, flight.yaw1, turn);
  const pitch = lerp(flight.pitch0, flight.pitch1, turn);
  if (k >= 1) flights[i] = null;
  return { matrix: pose(p.x, p.y, p.z, yaw, pitch), arrived: k, still: parked.still, flying: k < 1, flight, travelled: Math.abs(along - flight.s0) };
}

// ------------------------------------------------------------ the loop

// A panel's style, written only when it changes: a custom property (the
// colour of its lit edge...) set on a panel restyles all it holds, so
// setting the same value every frame would cost for nothing.
// A class on or off, only if it changes: classList.add or remove rewrites
// the class attribute even when the class is already there (or not), and
// then the browser restyles the element and all that is in it; placePanels
// runs every frame
function setClass(element, name, on) {
  if (element.classList.contains(name) !== on) element.classList.toggle(name, on);
}

function setStyle(panel, name, value) {
  const memo = panel.cvStyle || (panel.cvStyle = {});
  if (memo[name] === value) return;
  memo[name] = value;
  if (name.startsWith('--')) panel.style.setProperty(name, value);
  else panel.style[name] = value;
}

let exposure = 0, exposureTarget = 0;
let placesChanged = true;   // the panels' resting places changed since their shadows were drawn
let finale = 0;   // how much the credits are on
// Reading: the mouse over a panel (its text). The city behind loses some
// of its colour (renderer.js render's `reading`) so the panel stands out;
// it fades to grey (most of its colour gone, renderer.js) over a second
// or so, and the colour comes back a little quicker when the mouse leaves
// it. (Not on a phone: its sheet covers the city anyway.)
// Not at once: the mouse has to stay over a panel, the camera at rest, for
// READ_WAIT first. Passing over one, or flying to the next, keeps the city
// in colour, and each panel starts with its colours.
let reading = 0;
let readingFor = 0;          // s, how long the mouse has been over the panel
const READ_WAIT = 7;         // s, before the colour starts to go
const READ_FADE_IN = 0.45;   // s, time constant of the fade to grey
const READ_FADE_OUT = 0.25;  // s, ... and of the colour coming back
let overPanel = false;       // the mouse over a panel (a real one, not a phone's twin)
for (const type of ['pointerover', 'pointermove']) {
  window.addEventListener(type, (event) => {
    if (event.pointerType === 'mouse') overPanel = !!event.target.closest?.('.cv-camera .cv-section');
  }, { passive: true });
}
document.addEventListener('mouseleave', () => { overPanel = false; });
let nextGlitch = 0;
const startTime = performance.now() / 1000;
const clock = () => performance.now() / 1000 - startTime;
let motionTime = 0;   // seconds for the camera, panels and their trails

function frame(now) {
  if (!running) return;
  const t = now / 1000 - startTime;
  // Resting (the camera at a panel, nothing flying): the city at its best
  // quality, the one this computer holds at 30 frames a second
  // (renderer.js restLevel). Settled as well (the mouse or a finger still
  // for 2 s): 30 frames a second are enough (the signs and the cars move
  // slowly; the battery thanks it). Otherwise at most 60 a second, on a
  // screen of 120 or 144 Hz too (twice the work for a camera this slow,
  // and a phone warms up). Keep the next deadline on that cadence even if
  // the screen's rate isn't a multiple of it (e.g. 90 or 144 Hz).
  const street = look === 'night' && root.classList.contains('cv-3d');
  const held = tour.active && (tour.paused || guide.active || !menu.hidden || document.hidden);
  const resting = drive?.active ? false : photo.active ? photo.still : street && !camShift && !flights.some(Boolean)
    && (held || (Math.abs(goal - progress) < 0.002 && Math.abs(speed) < 0.01 * FAR))
    && (reduceMotion || Math.max(Math.abs(mouse.tx - mouse.x), Math.abs(mouse.ty - mouse.y), Math.abs(Number(free) - freeMix)) < 0.002);
  const settled = resting && (view.compact || t - lastMove > 2);
  // (resting at a quality that can't hold 60 a second: a steady 30 rather
  // than an uneven 35 to 50)
  const slowRest = resting && !renderer.forced && renderer.restMs > 14 && renderer.restLevel < renderer.level;
  // (or the rate the visitor chose; "max": as fast as the screen)
  const gap = options.fps === 'max' ? 0 : options.fps !== 'auto' ? 1 / Number(options.fps) : settled || slowRest ? 1 / 30 : 1 / 60;
  const due = Math.min(nextFrame, lastTime + gap);
  if (t + 0.001 < due) { requestAnimationFrame(frame); return; }
  // Resizing the drawing buffer clears it. Update the layout, camera and
  // image in the same frame, even when the camera is resting at 30 Hz.
  if (resizePending) resizeView(street);
  // Use the display timestamp for both motion and pacing. After a stall
  // (or a tab in the background) resume the glide instead of jumping.
  const dt = Math.min(0.05, Math.max(0, t - lastTime));
  nextFrame = (t - due < gap ? due : t) + gap;
  lastTime = t;
  if (drive?.active) drive.render(renderer, t, dt, options.city.traffic);
  else if (photo.active) photo.render(renderer, t, dt);
  else drawTour(t, dt, resting, street, held);
  showStats(t);
  // the graphics card gave up: plain, and no button (it would fail again)
  if (renderer.lost) { goPlain(); stop(); release(); toggle.hidden = true; return; }
  // back to plain, the city faded out: its memory freed (release)
  if (look === 'plain' && exposure < 0.01) { stop(); release(); return; }
  requestAnimationFrame(frame);
}

function drawTour(t, dt, resting, street, held) {
  // The lift-off and the camera use the same bounded step. A long first
  // paint mustn't skip part of the flight. Keep real time for measuring
  // the frame rate, the city's lights and input deadlines.
  motionTime += dt;
  const work = performance.now();

  if (!held) glide(t, dt);
  // on a detour: back on the main road's path where they are the same
  // place again, once the camera is there (and staying there)
  byBar = barHeld;
  const way = view.active;
  if (!way.main) {
    if (goal <= way.branch + 0.01 && progress <= way.branch + 0.01) leaveDetour(null);
    else if (way.rejoin >= 0 && goal >= way.rejoin - 0.01 && progress >= way.rejoin - 0.01) leaveDetour([way.rejoin, way.rejoinMain]);
  }
  // a panel asked for further on (openPanel), once at the place to go from
  if (pending !== null && Math.abs(progress - goal) < 0.01) {
    const i = pending;
    pending = null;
    flyToPanel(i);
  }
  byBar = false;
  mouse.x += (mouse.tx - mouse.x) * (1 - Math.exp(-dt * 3));
  mouse.y += (mouse.ty - mouse.y) * (1 - Math.exp(-dt * 3));
  freeMix += (Number(free) - freeMix) * (1 - Math.exp(-dt * 6));
  // the city's light: comes up slowly, goes quickly (back to plain)
  const fade = reduceMotion ? 30 : exposureTarget < exposure ? 6 : 1.6;
  exposure += (exposureTarget - exposure) * (1 - Math.exp(-dt * fade));

  // the rare glitch: a quarter of a second, every 9 to 18 s
  let glitch = 0;
  if (root.classList.contains('cv-glitch') && !reduceMotion) {
    if (t > nextGlitch + 0.25) nextGlitch = t + 9 + Math.random() * 9;
    if (t >= nextGlitch) glitch = 1 - (t - nextGlitch) / 0.25;
  }

  // the credits boot when the camera is nearly there (in a second and a
  // half), and go off quickly when it leaves (the main road's end only)
  const atEnd = view.active.main && progress > view.path.length - 1.35 ? 1 : 0;
  finale = reduceMotion ? atEnd : Math.max(0, Math.min(1, finale + (atEnd ? dt / 1.5 : -dt / 0.3)));
  renderer.setFinale(finale);

  // reading: the mouse over a panel, in the street (not a phone's sheet)
  readingFor = overPanel && resting && !view.compact && root.classList.contains('cv-3d') ? readingFor + dt : 0;
  const onText = readingFor > READ_WAIT;
  if (reduceMotion) reading = onText ? 1 : 0;
  else reading += ((onText ? 1 : 0) - reading) * (1 - Math.exp(-dt / (onText ? READ_FADE_IN : READ_FADE_OUT)));

  const cam = cameraPose(progress, motionTime);
  renderer.setCamera(cam.matrix, FOV);
  placePanels(cam, motionTime);
  showWhere();
  if (tour.active && !held && Math.abs(progress - goal) < 0.02) {
    const target = view.path[goal].panel;
    if (!flights[target]) tour.read(dt, panels[target], view.compact);
  }

  panelsMs = performance.now() - work;
  // The paper's layout transition isn't a measure of the city's speed.
  renderer.render(t, { exposure, glitch, reading, resting, adapt: street });
}

let nextFrame = 0;
let lastMove = 0;        // when the mouse or a finger last moved (clock)
for (const type of ['pointermove', 'pointerdown', 'wheel', 'keydown', 'touchmove']) {
  window.addEventListener(type, () => { lastMove = clock(); }, { passive: true });
}

// Back to plain, the city no longer shown: the graphics card's memory is
// freed (a quarter of a gigabyte on a big screen). The city's data stays:
// the night again makes a new renderer, on a new canvas, from it.
function release() {
  if (!renderer) return;
  renderer.dispose();
  renderer = null;
  preparing = null;
  debugBox?.remove();
  debugBox = null;
  const fresh = canvas.cloneNode(false);
  canvas.replaceWith(fresh);
  canvas = fresh;
}

// What each frame costs, in a corner (renderer.js stats): a line for the
// settings' performance counter, everything with ?debug
const debug = new URLSearchParams(location.search).has('debug');
// (and, for a look from the browser's console: cvDebug)
if (debug) window.cvDebug = { view: () => view, route, flights: () => flights, camShift: () => camShift, progress: () => progress, pose: (i) => panelPose(i, motionTime), drive: () => drive, camera: () => drive?.active ? drive.camera() : photo.active ? photo.camera() : cameraPose(progress, motionTime), open: (i) => openPanel(i) };
let debugBox = null, debugNext = 0, debugLast = 0, debugFrames = 0;
let panelsMs = 0;   // the time spent placing the panels (drawTour)
function showStats(t) {
  if (!debug && !options.stats) {
    debugBox?.remove();
    debugBox = null;
    return;
  }
  debugFrames++;
  if (!debugBox) {
    debugLast = t;
    debugFrames = 0;
    debugNext = t + 0.25;
    debugBox = document.createElement('pre');
    debugBox.className = 'cv-debug';
    debugBox.style.cssText = 'position:fixed;left:8px;top:70px;z-index:20;margin:0;padding:6px 8px;font:11px/1.4 monospace;color:#cfe;background:rgba(0,0,0,.7);pointer-events:none';
    document.body.append(debugBox);
  }
  if (t < debugNext) return;
  const s = renderer.stats;
  const fps = debugFrames / Math.max(0.001, t - debugLast);
  debugBox.textContent = !debug ? [
    `${fps.toFixed(0)} fps`,
    s.gpu === null ? `CPU ${s.cpu.toFixed(1)} ms` : `GPU ${s.gpu.toFixed(1)} ms`,
    `${renderer.width} × ${renderer.height}`,
  ].join(' · ') : [
    `${fps.toFixed(0)} fps (frames drawn)`,
    `render (cpu) ${s.cpu.toFixed(1)} ms   gpu ${s.gpu === null ? 'n/a' : s.gpu.toFixed(1) + ' ms'}`,
    `panels ${panelsMs.toFixed(1)} ms`,
    `level ${s.level} moving, ${s.rest} resting   ${renderer.width}x${renderer.height} (x${s.scale.toFixed(2)})`,
    `runs ${s.runs}   boxes ${s.boxes}   draws ${s.draws}`,
  ].join('\n');
  debugNext = t + 0.25;
  debugLast = t;
  debugFrames = 0;
}

// The panels where the camera sees them now (and their shadows, their lit
// edge). Called by each frame, and at once when they leave the page, so
// that no frame shows them before they are in place.
function placePanels(cam, t) {
  if (root.classList.contains('cv-3d')) {
    // the camera of the CSS scene: the inverse of the camera's pose
    const viewM = invertPose(cam.matrix);
    // (a phone: the panels are flat sheets, not in the 3D scene: cv-sheet)
    const lens = `translateZ(${view.focal}px) ${cssCamera(viewM)} translate(${view.W / 2}px, ${view.H / 2}px)`;
    camera.style.transform = view.compact ? 'none' : lens;
    previewBox.style.transform = view.compact ? lens : 'none';
    const forShadows = [], lights = [], lines = [];
    // A flat sheet hides every other twin, even where the glass is
    // translucent. Don't project and clip the hidden ones underneath it.
    const to = Math.round(goal);
    const target = view.path[to]?.panel;
    const sheetUp = view.compact && Math.abs(progress - to) < 0.03 && !flights[target] ? target : undefined;
    setClass(ticket, 'is-here', view.compact ? sheetUp === 0 : progress < 0.12 && !flights[0]);
    panels.forEach((panel, i) => {
      const p = panelPose(i, t);
      const st = view.stops[i];
      const m = p.matrix;
      const span = view.active.spans.get(i);
      const off = !span ? Infinity : progress < span[0] ? span[0] - progress : progress > span[1] ? progress - span[1] : 0;
      // Flying: it glitches (cv.css); landed: a flash, once.
      setClass(panel, 'is-flying', p.flying && p.arrived > 0.03);
      if (p.flight && !p.flying) {
        panel.classList.add('is-landing');
        setTimeout(() => panel.classList.remove('is-landing'), 700);
      }
      if (off < 0.12 && p.arrived >= 1) { setClass(panel, 'is-open', true); setClass(panel, 'is-here', true); } else {
        if (off > 0.3) setClass(panel, 'is-here', false);
        if (off > 0.6 && p.arrived >= 1) setClass(panel, 'is-open', false);
      }
      if (view.compact) {
        const shown = sheetUp === i;
        if (shown !== !!panel.cvShown) {
          panel.cvShown = shown;
          if (shown) {
            if (panel.cvShownAt !== undefined) panel.scrollTop = 0;
            panel.cvShownAt = t;
          }
          swapGlitch(panel, shown);
        }
        if (placesChanged) {
          setStyle(panel, 'transform', 'none');
          setStyle(panel, 'clipPath', '');
        }
        setStyle(panel, 'transition', shown ? `opacity ${SHEET_IN}s ease` : '');
        setStyle(panel, 'opacity', shown ? '1' : '0');
        setStyle(panel, 'pointerEvents', shown ? '' : 'none');
        setStyle(panel, 'visibility', shown || off < 1 ? '' : 'hidden');
        if (sheetUp !== undefined && (!shown || t - panel.cvShownAt > SHEET_IN)) {
          if (previews[i]) setStyle(previews[i], 'opacity', '0');
          return;
        }
      }
      const depth = viewM[2] * m[12] + viewM[6] * m[13] + viewM[10] * m[14] + viewM[14];
      // the next ones, further down the street, dimmer: the one in front
      // reads best; one the camera is passing fades away; behind the
      // camera, or about to be passed, or hidden by the buildings: none.
      // (Hidden by its opacity only: a screen reader still reads it, the
      // Tab key still reaches it, and that flies the camera to it.)
      // (a chapter's menu less so: its rows can be picked from afar, a
      // click flies straight to the entry)
      const own = st.distance;  // its distance at its stop
      const far = Math.max(plan[i].chapter ? FAR_MENU : FAR_DIM, Math.min(1, 1 - (-depth - own - 600) / 3500));
      // (flying: never; it leaves the page nearer than its place, and must
      // not fade for that)
      // (its nearest part counts: its edges, its side panel's outer edge,
      // `x` from its middle along m's x axis; the camera leaving a panel
      // for the next one passes close by its edge, which would fill the
      // screen)
      const across = viewM[2] * m[0] + viewM[6] * m[1] + viewM[10] * m[2];
      const outer = st.aw ? (st.side > 0 ? -1 : 1) * (st.w / 2 + st.aw) : 0;
      const nearest = -depth - Math.max(Math.abs(across) * st.w / 2, outer * across);
      const near = p.flying ? 1 : smoothstep(0.3 * own, 0.75 * own, nearest);
      // A flying panel leaves the page whole. Further along, the buildings
      // and bridges hide it, just as they hide panels in their places.
      const behind = depth > -150 || (view.compact && outsideView(m, viewM, st));
      const cut = behind ? 'hidden' : p.flying && p.travelled < CLEAR ? '' : clip(i, p, cam);
      const seen = cut !== 'hidden';
      if (view.compact) {
        const going = !!span && goal >= span[0] && goal <= span[1];
        const keep = p.flying || going ? 1 : smoothstep(0.7 * own, 1.2 * own, nearest);
        if (!seen || !keep) {
          if (previews[i]) setStyle(previews[i], 'opacity', '0');
          return;
        }
        const twin = previews[i] ??= makePreview(panel);
        setStyle(twin, 'transform', p.transform ?? cssObject(m));
        setStyle(twin, 'clipPath', cut);
        setStyle(twin, 'opacity', (far * keep).toFixed(2));
        return;
      }
      if (placesChanged) {
        setStyle(panel, 'visibility', '');
        setStyle(panel, 'transition', '');
        panel.cvShown = false;
      }
      setStyle(panel, 'transform', p.transform ?? cssObject(m));
      // Hide at once: opacity alone fades over 0.35 s, through the bridge.
      setStyle(panel, 'clipPath', seen ? cut : 'inset(50%)');
      setStyle(panel, 'opacity', seen ? (far * near).toFixed(2) : '0');
      setStyle(panel, 'pointerEvents', seen ? '' : 'none');
      if (placesChanged) forShadows.push({ matrix: p.still, width: st.w, height: st.h, glow: p.arrived });
      if (p.flight || trails[i]?.length) {
        const mid = [m[12] - m[4] * st.h / 2, m[13] - m[5] * st.h / 2, m[14] - m[6] * st.h / 2];
        lights[i] = { level: p.arrived, flying: p.flying, pos: p.flying ? [mid[0] + m[8] * 120, mid[1], mid[2] + m[10] * 120] : null };
        trailsOf(i, p, mid, t, lines);
      }
      // its edge lit by the sign next to it, flickering with it (on its
      // own element, cv-glow: only its opacity changes, nothing else of
      // the panel is redrawn)
      // (a phone: not in the street, no sign beside it: none, and nothing
      // written on the sheet each time a sign flickers)
      const g = renderer.heroGlow(i);
      if (g && placesChanged) {
        // which side of the panel the sign is on, seen from the front
        const fromLeft = (g.pos[0] - st.x) * Math.cos(st.yaw) - (g.pos[2] - st.z) * Math.sin(st.yaw) < 0;
        setStyle(panel, '--lit', g.color.map((c) => Math.round(c * 255)).join(','));
        setStyle(panel, '--lit-x', fromLeft ? '-1' : '1');
        setStyle(panel, '--lit-dir', fromLeft ? '90deg' : '270deg');
        panel.cvGlow = panel.querySelector('.cv-glow');
      }
      if (g && panel.cvGlow) setStyle(panel.cvGlow, 'opacity', (g.level * p.arrived).toFixed(2));
    });
    // their shadows (in their resting places) are redrawn only when those
    // change; their own lights; the light trails of those flying
    if (placesChanged) { renderer.setPanels(forShadows); placesChanged = false; }
    if (lights.length) renderer.setPanelGlow(lights);
    renderer.setTrails(lines);
  }
}

// The light trails of panel i: two lines of light behind its two edges,
// where it went in the last TRAIL seconds, fading (a cyan one, a pink
// one); they fade away after it lands. Adds them to `lines` (renderer.js
// setTrails).
const trails = [];
const TRAIL_COLORS = [[0.16, 0.76, 0.87], [1, 0.24, 0.55]];
function trailsOf(i, p, mid, t, lines) {
  const list = trails[i] || (trails[i] = []);
  if (p.flying && !(list.length && t - list[list.length - 1].t < 1 / 60)) {
    const m = p.matrix, w = view.stops[i].w / 2;
    list.push({ t, a: [mid[0] - m[0] * w, mid[1] - m[1] * w, mid[2] - m[2] * w], b: [mid[0] + m[0] * w, mid[1] + m[1] * w, mid[2] + m[2] * w] });
  }
  while (list.length && t - list[0].t > TRAIL) list.shift();
  for (let k = 1; k < list.length; k++) {
    const fade = 1 - (t - list[k].t) / TRAIL;
    const strength = 6 * fade * fade;
    for (const [side, color] of [['a', TRAIL_COLORS[0]], ['b', TRAIL_COLORS[1]]]) {
      lines.push([...list[k - 1][side], ...list[k][side], ...color, strength]);
    }
  }
}

const CLEAR = 600;
// What the buildings leave seen of a panel, including its side panel,
// hangers and glow: a CSS clip, '' (whole) or 'hidden'.
function clip(i, p, cam) {
  const s = view.stops[i];
  const m = p.matrix, c = cam.matrix;
  const M = 60;
  const left = s.side > 0 ? s.aw : 0, right = s.side <= 0 ? s.aw : 0;
  const pad = OCCLUSION_PAD * Math.hypot(c[12] - m[12], c[13] - m[13], c[14] - m[14]) / view.focal;
  return visible([c[12], c[13], c[14]], {
    origin: [m[12], m[13], m[14]], right: [m[0], m[1], m[2]], up: [m[4], m[5], m[6]], normal: [m[8], m[9], m[10]],
    width: s.w, index: i, pad, u0: -left - M, u1: s.w + right + M, v0: -M - (s.hang ? HANGER : 0), v1: Math.max(s.h, s.ah) + M,
  }) ?? '';
}

// which panel is in front, between the ‹ › buttons: "2 / 6" on the main
// road, "Experience 3/9" on a detour (cv-detour: the ↩ button shows).
// The address follows the scene (address): #cv-skills, #cv-exp-3...
let shown = '';
function showWhere() {
  if (!root.classList.contains('cv-3d')) return;
  const way = view.active;
  const at = Math.min(view.path.length - 1, Math.round(progress));
  // at the credits: the button back to the start shows (cv.css cv-at-end)
  root.classList.toggle('cv-at-end', way.main && at >= view.path.length - 1);
  const i = view.path[at].panel ?? -1;   // (-1: the credits)
  if (`${way.key} ${i}` === shown) return;
  shown = `${way.key} ${i}`;
  if (tour.active) tour.locate(i);
  guide.locate(i < 0 ? END.slice(1) : panels[i].id);
  const d = i >= 0 ? detourOf(i) : null;
  root.classList.toggle('cv-detour', !!d);
  // (a phone's sheet: with the name of what it counts, "Experience ·
  // 3/5", in the bar's middle, cv.css cv-sheet)
  const label = (text) => {
    const name = document.createElement('span');
    name.className = 'cv-where-name';
    name.textContent = view.compact ? `${text} · ` : `${text} `;
    return name;
  };
  if (d) {
    // (the chapter's name: not shown on a narrow screen's bar, cv.css,
    // still read out; shown on a phone's sheet)
    where.replaceChildren(label(panels[d.chapter].dataset.name), `${d.panels.indexOf(i) + 1}/${d.panels.length}`);
  } else {
    const m = i >= 0 ? route.main.indexOf(i) : route.main.length - 1;
    // (a phone's sheet: on the main road just its name, "Skills", the
    // intro's the name at its top; a count only in a chapter, "3/5": one
    // number, one meaning)
    if (view.compact) where.textContent = i >= 0 ? sectionName(panels[i]) || document.querySelector('.cv-name')?.textContent || '' : '';
    else where.textContent = `${m + 1} / ${route.main.length}`;
  }
  address(i);
}

// ---- the scenes' addresses
// Each scene has its own address, so it can be linked to, and a reload
// comes back to it: a panel's id (#cv-skills, #cv-exp-3, #cv-p-maxicom),
// #cv-end for the credits, none for the intro (the CV's own address).
// The address is replaced as the camera goes, not added to the browser's
// history: its back button still leaves the page (or, on a detour entered
// from its list, goes back to the list: openPanel).
const END = '#cv-end';
// the scene an address names: a panel's index, -1 the credits, null none
function sceneOf(hash) {
  if (hash === END) return -1;
  const i = hash.length > 1 ? panels.findIndex((panel) => panel.id && `#${panel.id}` === hash) : -1;
  return i > 0 ? i : null;   // (0, the intro: no address of its own)
}
// the address of the scene at panel i (-1: the credits), now
function address(i) {
  const hash = i < 0 ? END : i > 0 && panels[i].id ? `#${panels[i].id}` : '';
  if (hash === location.hash) return;
  // (on a detour entered from its list, its step in the history keeps saying so)
  const state = Number.isInteger(history.state?.cvPanel) && i >= 0 && detourOf(i) ? { cvPanel: i } : history.state;
  history.replaceState(state, '', location.pathname + location.search + hash);
}
// the camera to a scene (sceneOf)
function flyToScene(scene) {
  if (scene === -1) { pending = null; goMain(view.paths[0].places.length - 1); } else flyToPanel(scene ?? 0);
}
// Where the camera starts (goNight): at the scene the address names, if
// any (a link to it, or the page reloaded there), not at the intro: no
// flight down the whole street first. Sets the path (activeKey: the
// scene's detour, if it is on one), lays the panels out (layout);
// returns its place on it. Its lights
// are on from the start (renderer.powerOn: they power on in a wave from
// the intro, generate.js waveDelay, LIGHT_SPEED 7000 units a second):
// the wave goes on from there.
function startScene() {
  const scene = sceneOf(location.hash);
  const d = scene > 0 ? detourOf(scene) : null;
  activeKey = d ? `detour${d.road}` : 'main';
  layout();
  if (scene === null) return { at: 0, lead: 0, named: false };
  const at = scene < 0 ? view.path.length - 1 : view.active.spans.get(scene)[0];
  const lead = Math.min(4.5, Math.max(0, view.path[at].s - route.stops[0].s - 800) / 7000);
  return { at, lead, named: true };
}
let start0 = { at: 0, lead: 0, named: false };   // (startScene, at the night's start)
// Started at a scene the address names: quicker. The paper goes in
// SWIFT_PAPER s, not 1.7 (cv.css cv-swift); the panel in front of the
// camera lands in SWIFT_FLIGHT s at least (it is near: its flight is
// short), and the camera settles as quickly (camShift).
const SWIFT_PAPER = 0.6;
const SWIFT_FLIGHT = 0.8 / TRAVEL_RATE;

// a section's name: a chapter's (data-name), or its heading's words
// ("Skills", without its number); the intro has none
function sectionName(panel) {
  if (panel.dataset.name) return panel.dataset.name;
  const heading = panel.querySelector('.cv-heading');
  return heading ? [...heading.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join('').trim() : '';
}

function start() {
  if (running) return;
  running = true;
  motionTime = lastTime = clock();
  nextFrame = lastTime;
  requestAnimationFrame(frame);
}
function stop() { running = false; }

// ------------------------------------------------------------ plain <-> night

function later(ms, fn) { timers.push(setTimeout(fn, ms)); }
function clearTimers() { timers.forEach(clearTimeout); timers = []; }

async function goNight() {
  clearTimers();
  look = 'night';
  updateButton();
  // A second click while fading back to paper: the street is still here.
  if (root.classList.contains('cv-leaving')) {
    root.classList.remove('cv-leaving');
    shown = '';
    exposureTarget = 1;
    return;
  }
  try {
    await prepare();
  } catch (e) {
    // no WebGL2, or the graphics card refused: the plain CV stays
    console.warn('cv: no night look:', e.message);
    toggle.hidden = true;
    look = 'plain';
    return;
  }
  if (look !== 'night') return;   // plain chosen meanwhile
  start0 = startScene();   // (and the layout)
  progress = goal = lead = start0.at;
  speed = 0;
  freeMix = Number(free);
  finale = 0;
  const instant = reduceMotion;
  renderer.setCamera(cameraPose(progress, clock()).matrix, FOV);
  start();

  // 1. the paper fades, the city appears behind it; the sections turn into
  // panels where they are (cv.css), their side panels tuck away (from
  // their height to none: set, then 0 at the next frame)
  root.classList.remove('cv-quick');
  root.classList.toggle('cv-swift', start0.named);
  root.classList.add('cv-night');
  exposureTarget = 0.55;
  if (!instant && window.innerWidth >= 760) {
    const asides = [...document.querySelectorAll('.cv-aside')];
    const heights = asides.map((aside) => aside.offsetHeight);
    asides.forEach((aside, i) => { aside.style.maxHeight = `${heights[i]}px`; });
    requestAnimationFrame(() => {
      root.classList.add('cv-tuck');
      asides.forEach((aside) => { aside.style.maxHeight = '0px'; });
    });
  }
  // 2. the panels lift off the page, as they are there (and the city lights up as they fly)
  later(instant ? 0 : start0.named ? SWIFT_PAPER * 1000 : 1700, liftOff);
  // 3. the glitches, the first one a few seconds later
  later(instant ? 0 : 7000, () => {
    nextGlitch = clock() + 3;
    root.classList.add('cv-glitch');
  });
}

// Each panel leaves the page from where it is on screen (wherever the page
// is scrolled), unfolded as it is there; all in one frame: nothing jumps.
// First its change into a panel on the page must be over (it is, but for
// a very slow computer): it leaves exactly as it looks.
async function liftOff() {
  // (its own changes and those inside it, its side panel tucking away;
  // not the endless ones)
  const changing = (camera.getAnimations?.({ subtree: true }) ?? [])
    .filter((a) => a.effect?.getTiming().iterations !== Infinity);
  await Promise.all(changing.map((a) => a.finished.catch(() => {})));
  if (look !== 'night' || root.classList.contains('cv-3d')) return;
  const { lead: lit, named } = start0;
  const before = view.path[start0.at];   // where the camera is on paper
  const rects = panels.map((panel) => panel.getBoundingClientRect());
  // their text keeps its width (content-box: the width of the text); one
  // not on the page (a project's own panel: hidden on paper) is as wide
  // as its chapter's
  const widths = phone ? null : panels.map((panel) => getComputedStyle(panel).width);
  panels.forEach((panel, i) => {
    if (widths) panel.style.width = rects[i].height ? widths[i] : widths[detourOf(i)?.chapter ?? 0];
    panel.classList.add('is-open');
  });
  root.classList.remove('cv-tuck', 'cv-swift');
  document.querySelectorAll('.cv-aside').forEach((aside) => { aside.style.maxHeight = ''; });
  root.classList.add('cv-3d');
  guide.links(true);
  wheelSteps(true);
  // in the street the page's scroll is the camera's place: the browser
  // must not put back one it kept when its back button is used (popstate)
  history.scrollRestoration = 'manual';
  layout();
  const at = firstPlace(before.panel);
  progress = goal = lead = at;
  // the camera stays where it was, for now (camShift)
  const t = motionTime;
  const after = view.path[at].cam;
  camShift = reduceMotion ? null : { lat: before.cam.lat - after.lat, y: before.cam.y - after.y, start: t, duration: named ? SWIFT_FLIGHT : CAM_SHIFT };
  const cam = cameraPose(at, t);
  // (one not on the page: in its place at once, out of sight down its
  // detour; they leave one after the other, the camera's first)
  const first = view.path[at].panel ?? panels.length - 1;
  flights = panels.map((_, i) => (reduceMotion || !rects[i].height ? null : makeFlight(i, pagePose(rects[i], cam), t + Math.abs(i - first) * 0.12, named && i === first ? SWIFT_FLIGHT : FLIGHT_MIN)));
  // the city's lights power on now, in a wave along the way, as the panels
  // fly by (generate.js powerDelay): they seem to switch it on
  // (started at a scene further on: from there, lit already)
  renderer.powerOn(clock() - lit);
  // in place now, before the browser draws: no jump
  placePanels(cam, t);
  showWhere();
  showBar();   // scrolling can force layout: after all the style changes
  exposureTarget = 1;
}

function goPlain() {
  clearTimers();
  tour.stop();
  guide.close();
  settings.close();
  photo.close();
  drive?.close();
  setMenu(false);
  look = 'plain';
  updateButton();
  exposureTarget = 0;
  if (!root.classList.contains('cv-3d')) {
    // the sections never left the page: just bring the paper back
    root.classList.add('cv-quick');
    root.classList.remove('cv-night', 'cv-glitch', 'cv-tuck', 'cv-swift');
    document.querySelectorAll('.cv-aside').forEach((aside) => { aside.style.maxHeight = ''; });
    return;
  }
  // the panels fade out, then the page comes back flat
  root.classList.add('cv-leaving');
  pending = null;
  mainNext = null;
  // (the plain CV opens at its top: the address no longer names a scene)
  history.replaceState(Number.isInteger(history.state?.cvPanel) ? null : history.state, '', location.pathname + location.search);
  later(reduceMotion ? 0 : 420, () => {
    root.classList.add('cv-quick');
    root.classList.remove('cv-3d', 'cv-night', 'cv-glitch', 'cv-leaving', 'cv-at-end', 'cv-detour');
    activeKey = 'main';
    history.scrollRestoration = 'auto';
    wheelSteps(false);
    guide.links(false);
    flights = [];
    camera.style.transform = '';
    previewBox.style.transform = '';
    if (dark) setDark(false);
    dropPreviews();
    cv.style.perspective = '';
    setFree(false);
    panels.forEach((panel) => {
      panel.classList.remove('is-open', 'is-here', 'is-flying', 'is-landing', 'cv-aside-left');
      panel.style.pointerEvents = '';
      panel.style.transform = '';
      panel.style.width = '';
      panel.style.visibility = '';
      panel.style.opacity = '';
      panel.style.clipPath = '';
      panel.style.scale = '';
      panel.style.transition = '';
      panel.cvStyle = {};
      panel.cvShown = false;
      panel.cvShownAt = undefined;
      panel.querySelector('.cv-hangers')?.remove();
    });
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
}

function updateButton() {
  toggle.textContent = look === 'night' ? toggle.dataset.plain : toggle.dataset.night;
}

// ------------------------------------------------------------ events

toggle.addEventListener('click', () => {
  if (look === 'night') goPlain(); else goNight();
  remember(look);
});
document.querySelector('.cv-print').addEventListener('click', () => window.print());

// From one place to the next, one at a time: the camera always rests at a
// panel (or the credits), never between two (Jira WEB-3, phase 3). A turn
// of the wheel, a swipe, a key, a button: one step, counted from where the
// camera is going (goal: quick presses add up). The scroll bar still
// works: it covers the whole tour, jobs and projects too (barMoved).
function step(by) {
  if (!root.classList.contains('cv-3d') || !view) return;
  tour.stop();
  pending = null;   // (the visitor goes elsewhere: a panel asked for earlier is forgotten)
  const way = view.active;
  // (past a detour's end already: counted from there, go)
  const past = mainNext !== null && way.rejoin >= 0 && goal === way.rejoin ? mainNext - way.rejoinMain : 0;
  const at = Math.round(goal) + past;
  // on the way back from a detour to its list ("Back to the list", the
  // camera not there yet): onward means along the main road, once at the
  // list (leaveDetour), not back into the detour
  if (!way.main && by > 0 && at === way.branch && progress > way.branch + 0.01) {
    mainNext = (mainNext ?? way.branch) + by;
    showBar();
    return;
  }
  go(at + by);
}
// To place i of the camera's path now. On a detour, further than its end
// (past its last panel): to its end, then on along the main road
// (mainNext, leaveDetour).
let mainNext = null;   // the main road's place to go on to, once off the detour
let pending = null;    // a panel to fly to once the camera is where it can go from (frame)
function go(i) {
  const way = view.active;
  mainNext = null;   // (asked to go elsewhere meanwhile: forgotten)
  if (!way.main && way.rejoin >= 0 && i > way.rejoin) {
    mainNext = way.rejoinMain + (i - way.rejoin);
    i = way.rejoin;
  }
  const to = Math.max(0, Math.min(view.path.length - 1, i));
  // (a phone's sheet: it fades out first, the camera sets off after it,
  // SHEET_OUT s later; the next one shows once the camera is there:
  // placePanels)
  if (view.compact && Math.abs(to - goal) > 0.01) {
    moved();
    if (root.classList.contains('cv-3d')) setOff = clock() + SHEET_OUT;
  }
  goal = to;
  showBar();
}
const SHEET_OUT = 0.2;
const SHEET_IN = 0.34;   // (cv.css cv-swap-in: its twin stays under it until then)

// A phone: a sheet coming in over its twin, or going, glitches (cv.css
// cv-swap-in, cv-swap-out) for SHEET_IN or SHEET_OUT s; then its class
// goes (the animation's last frame must not stay over the sheet's own
// opacity). Started again on the next frame if it was already on (a
// class taken off and put back in the same frame restarts nothing).
function swapGlitch(panel, shown) {
  if (reduceMotion) return;
  const name = shown ? 'cv-swap-in' : 'cv-swap-out';
  panel.classList.remove('cv-swap-in', 'cv-swap-out');
  clearTimeout(panel.cvSwapTimer);
  requestAnimationFrame(() => {
    panel.classList.add(name);
    panel.cvSwapTimer = setTimeout(() => panel.classList.remove(name), (shown ? SHEET_IN : SHEET_OUT) * 1000 + 40);
  });
}

// A phone's sheet: each panel's twin in the street (cv.css cv-previews),
// where it hangs on a computer: seen as the camera comes, it gives way to
// the panel itself, the sheet, once there (placePanels). A copy for the
// eye only: hidden from screen readers, no keyboard, no clicks (inert),
// no ids. Only make a copy when it first comes into view.
const previewBox = document.createElement('div');
previewBox.className = 'cv-previews';
previewBox.setAttribute('aria-hidden', 'true');
// (before the camera's layer: under the sheets, which are in it)
camera.before(previewBox);
const previews = [];
function makePreview(panel) {
  const twin = panel.cloneNode(true);
  twin.removeAttribute('id');
  twin.querySelectorAll('[id]').forEach((e) => e.removeAttribute('id'));
  twin.classList.remove('is-here', 'is-flying', 'is-landing', 'cv-swap-in', 'cv-swap-out');
  twin.classList.add('cv-preview', 'is-open');
  twin.removeAttribute('hidden');
  twin.inert = true;
  // Keep the content's own styles (notably each project's --tint).
  // placePanels sets the twin's transform, clip and opacity below.
  for (const name of ['visibility', 'pointerEvents', 'transition']) twin.style[name] = '';
  previewBox.append(twin);
  return twin;
}
function dropPreviews() {
  previewBox.replaceChildren();
  previews.length = 0;
}

// In camera space, bound all four corners of the preview and its glow.
// Most haven't lifted into view yet: don't lay out or clip their text.
function outsideView(m, v, st) {
  const p = multiply(v, m);   // middle of the top edge, y pointing up
  const centre = (i) => p[12 + i] - p[4 + i] * st.h / 2;
  const radius = (i) => Math.abs(p[i]) * (st.w / 2 + 60) + Math.abs(p[4 + i]) * (st.h / 2 + 60);
  const scale = (radius(2) - centre(2)) / (2 * view.focal);
  return Math.abs(centre(0)) > radius(0) + view.W * scale || Math.abs(centre(1)) > radius(1) + view.H * scale;
}
// A phone's sheet: "◂ swipe ▸" over the bar (cv.css cv-swipe) until the
// visitor first moves, here or on an earlier visit (remembered)
function moved() {
  root.classList.add('cv-moved');
  try { localStorage.setItem('cv-moved', '1'); } catch { /* (private mode) */ }
}
try { if (localStorage.getItem('cv-moved')) root.classList.add('cv-moved'); } catch { /* (private mode) */ }

// The bar and its ⋯ menu share the same actions.
const menuButton = document.querySelector('.cv-menu-button');
const menu = document.querySelector('.cv-menu');
function setMenu(open) {
  menu.hidden = !open;
  menuButton.setAttribute('aria-expanded', String(open));
}
menuButton.addEventListener('click', () => setMenu(menu.hidden));
controls.addEventListener('click', (event) => {
  const what = event.target.closest('button')?.dataset.do;
  if (!what || look !== 'night' || !root.classList.contains('cv-3d')) return;
  // A dialog restores focus to its opener, which must still be visible.
  if (!menu.hidden) menuButton.focus({ preventScroll: true });
  setMenu(false);
  settings.close();
  if (what === 'map' || what === 'skills') guide.open(what);
  else if (what === 'photo') {
    photo.open(cameraPose(progress, motionTime), FOV, cityData);
    renderer.setPanels([]);
    renderer.setTrails([]);
    placesChanged = true;   // restore the panels and their shadows on return
  } else if (what === 'plain') toggle.click();
  else if (what === 'restart') restart.click();
  else if (what === 'blackout') setDark(!dark);
  else if (what === 'print') window.print();
});
// The settings panel, above the bar or in the viewfinder: where its button is.
for (const button of document.querySelectorAll('[data-settings]')) {
  button.addEventListener('click', () => {
    const inMenu = menu.contains(button);
    settings.toggle(button.closest('dialog') ?? controls, button, inMenu ? menuButton : button);
    if (inMenu) setMenu(false);
  });
}
for (const dialog of document.querySelectorAll('.cv-viewfinder')) dialog.addEventListener('close', settings.close);

// The secret: type "gta" in the night city (or tap the name of the place,
// between ‹ and ›, five times in a row) to drive a car through it
// (cv-drive.js, only downloaded then).
let finding = false;
async function startDrive() {
  if (finding || !renderer || !view || look !== 'night' || !root.classList.contains('cv-3d')) return;
  finding = true;
  try {
    const { makeDrive } = await import('./cv-drive.js');
    drive ??= makeDrive(reduceMotion);
    // (the visitor may have left, or opened something, while it loaded)
    if (!renderer || look !== 'night' || document.querySelector('dialog[open]')) return;
    settings.close();
    setMenu(false);
    drive.open(cameraPose(progress, motionTime), FOV, cityData);
    renderer.setPanels([]);
    renderer.setTrails([]);
    placesChanged = true;   // (as for a photo, above)
  } catch (e) {
    console.warn('cv: no car today:', e.message || e);
  } finally {
    finding = false;
  }
}
const SECRET = 'gta';
let typed = '', taps = [];
where.addEventListener('click', () => {
  const now = clock();
  taps = [...taps, now].filter((t) => now - t < 3);
  if (taps.length < 5) return;
  taps = [];
  startDrive();
});
// (the menu closed by a tap anywhere else, or Esc)
document.addEventListener('click', (event) => {
  if (!menu.hidden && !event.target.closest('.cv-menu, .cv-menu-button')) setMenu(false);
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !menu.hidden) { event.stopPropagation(); setMenu(false); }   // (only the menu: not back to the list too)
});

// ---- the main road and the detours

// The camera's path changes, where the two are the same place: up to a
// chapter's list (the same place numbers on both), or at the panel after
// it (from: [its number on the path left, on the new one]). Neither the
// camera nor the scroll bar moves.
function usePath(path, from = null) {
  // We change roads within a small tolerance of the junction. Preserve
  // the actual distance to it: 1% of a long street isn't 1% of a short one.
  const branch = Math.min(view.active.branch, path.branch);
  if (from || progress > branch) {
    const [before, after] = from ?? [branch, branch];
    const old = distances(view.active), next = distances(path);
    progress = placeAt(next, next[after] + distanceAt(old, progress) - old[before]);
    goal += after - before;
  }
  selectPath(path);
  // The lead can be several places ahead on a road we're no longer on,
  // even beyond the end of the new one. Keep the velocity at the fork.
  lead = progress;
  showBar();
}
function selectPath(path) {
  activeKey = path.key;
  view.active = path;
  view.path = path.places;
  shown = '';
}
// back on the main road (frame: the camera is where they meet)
function leaveDetour(from) {
  usePath(view.paths[0], from);
  if (Number.isInteger(history.state?.cvPanel)) history.replaceState(null, '', location.pathname + location.search);
  if (mainNext !== null) {
    const i = mainNext;
    mainNext = null;
    go(i);
  }
}
// To place m of the main road, from wherever the camera is: on a detour,
// through its end (or back to its list, where it has no end), then on.
function goMain(m) {
  const way = view.active;
  if (way.main || m <= way.branch) { go(m); return; }
  go(way.rejoin >= 0 ? way.rejoin : way.branch);
  mainNext = m;
  showBar();
}
// The camera to panel i: on the main road, or on its detour, which it
// takes at the chapter's list (going there first if it is further on).
function flyToPanel(i) {
  // there already (a tall panel read in steps: wherever in it)
  const here = view.active.spans.get(i);
  if (here && [progress, goal].every((p) => p >= here[0] - 0.01 && p <= here[1] + 0.01) && pending === null) return;
  const d = detourOf(i);
  if (!d) { goMain(view.paths[0].spans.get(i)[0]); return; }
  const path = view.paths.find((p) => p.detour === d);
  const at = path.spans.get(i)[0];
  if (view.active === path) { go(at); return; }
  // where this detour and the camera's path are still the main road: take it there
  if (progress <= path.branch + 0.01 && progress <= view.active.branch + 0.01) {
    usePath(path);
    go(at);
    return;
  }
  pending = i;
  goMain(view.paths[0].spans.get(d.chapter)[1]);
}
// A list's entry picked: the camera flies to its panel, and the browser's
// history gets a step (its back, a phone's back gesture: back to the list)
function openPanel(i) {
  if (i < 0) return;
  tour.stop();
  pending = null;
  if (detourOf(i)) {
    const state = { cvPanel: i }, address = `#${panels[i].id}`;
    if (Number.isInteger(history.state?.cvPanel)) history.replaceState(state, '', address);
    else history.pushState(state, '', address);
  }
  flyToPanel(i);
}
// The metro is a shortcut. Go straight to the same place as a deep link,
// even mid-flight or on another branch. Riding the roads between two
// distant stations can otherwise take several seconds and two transfers.
function visitStop(id) {
  tour.stop();
  const i = sceneOf(`#${id}`) ?? 0;
  const branch = detourOf(i);
  const path = branch ? view.paths.find((p) => p.detour === branch) : view.paths[0];
  if (path !== view.active && Number.isInteger(history.state?.cvPanel)) history.replaceState(null, '');
  selectPath(path);
  pending = mainNext = null;
  speed = setOff = 0;
  progress = goal = lead = firstPlace(i < 0 ? undefined : i);
  if (flights.some(Boolean)) {
    flights = [];
    trails.length = 0;
    placesChanged = true;
  }
  camShift = null;
  // A shortcut during lift-off can outrun the wave that lights the signs.
  renderer.powerOn();
  if (view.compact) moved();
  showBar();
  showWhere();
  // A skill button that opened the guide can now be off screen.
  if (camera.contains(document.activeElement)) controls.querySelector('[data-do="map"]').focus({ preventScroll: true });
  if (!reduceMotion) cv.parentElement.animate({ opacity: [0, 1] }, { duration: 360, easing: 'ease-out' });
}
// "Back to the list": by the browser's history if the detour put a step
// in it (popstate, below), so its back button does the same
function goBack() {
  tour.stop();
  if (view.active.main) return;
  if (Number.isInteger(history.state?.cvPanel)) history.back();
  else backToList();
}
function backToList() {
  if (view.active.main) return;
  pending = null;
  go(view.active.branch);
}
window.addEventListener('popstate', (event) => {
  if (!root.classList.contains('cv-3d') || !view) return;
  tour.stop();
  const i = event.state?.cvPanel;
  if (Number.isInteger(i)) { flyToPanel(i); return; }
  // (an address typed, or a step back to the list: its address)
  const scene = sceneOf(location.hash);
  if (scene !== null) flyToScene(scene);
  else if (location.hash === '' && view.active.main) flyToScene(0);
  else backToList();
});
// The automatic tour takes the same route as the scroll bar. Find the
// next place in the current layout: a resize can change how many views
// a tall panel needs. No history entry for each job or project.
function advanceTour(first) {
  if (free) setFree(false);
  const next = first ? 1 : Math.round(barPlace()) + 1;
  goToPlace(view.tour[next]);
}
function goToPlace({ panel, k }) {
  pending = null;
  if (panel < 0) goMain(view.paths[0].places.length - 1);
  else if (view.active.spans.has(panel)) {
    const [first, last] = view.active.spans.get(panel);
    go(Math.min(first + k, last));
  } else flyToPanel(panel);
}
// The scroll bar moved by hand: the camera goes to the nearest place.
// Moved by showBar: nothing to do.
function barMoved() {
  if (!root.classList.contains('cv-3d') || !view || Math.abs(window.scrollY - barAt) < 2) return;
  tour.stop();
  barAt = window.scrollY;
  barHeld = true;
  // (at its very end: the credits, whatever the page's height)
  const last = view.tour.length - 1;
  const end = barAt >= root.scrollHeight - window.innerHeight - 2;
  byBar = true;
  goToPlace(view.tour[end ? last : Math.min(last, Math.round(barAt / view.step))]);
  byBar = false;
}
// Let go of: the bar comes to rest on the place the camera goes to
function barRest() {
  if (!barHeld || !root.classList.contains('cv-3d') || !view) return;
  showBar();
}
// Free view: the wheel, or a finger up and down, moves the camera along
// its path by so many pixels, stopping anywhere
function roll(px) {
  pending = null;
  mainNext = null;
  goal = Math.max(0, Math.min(view.path.length - 1, goal + px / view.step));
  showBar();
}
// (where the browser has no scrollend event, Safari before 26.2: when no
// scroll came for 150 ms)
const hasScrollEnd = 'onscrollend' in window;
let quiet;
window.addEventListener('scroll', () => {
  barMoved();
  if (!hasScrollEnd) { clearTimeout(quiet); quiet = setTimeout(barRest, 150); }
}, { passive: true });
if (hasScrollEnd) window.addEventListener('scrollend', barRest, { passive: true });

// The wheel: its events are taken (no scrolling by them), and a turn makes
// one step. A trackpad sends a stream of them, still coming for a second
// after the fingers left (its momentum): after a step, the stream must
// stop (QUIET) before the next turn counts.
// Listened to only in the street (wheelSteps, from the lift-off to the way
// back): a listener that may stop the wheel makes the browser wait for the
// page before scrolling at all, so on the plain CV, while the city is made
// in the background, the wheel would scroll in jerks.
const QUIET = 0.22;   // s without a wheel event: the turn is over
let wheelSum = 0, wheelLast = 0, wheelSpent = false;
function wheelSteps(on) {
  if (on) window.addEventListener('wheel', onWheel, { passive: false });
  else window.removeEventListener('wheel', onWheel);
}
function onWheel(event) {
  // (ctrl + wheel: the browser's zoom)
  if (!root.classList.contains('cv-3d') || event.ctrlKey || event.target.closest?.('dialog, .cv-menu, .cv-settings')) return;
  // Reading within a sheet pauses the tour. Changing stations takes over.
  if (view?.compact && event.target.closest?.('.cv-section')) { tour.pause(); return; }
  event.preventDefault();
  const turn = event.deltaY * (event.deltaMode === 1 ? 30 : event.deltaMode === 2 ? 600 : 1);
  if (free) { roll(turn); return; }
  const now = performance.now() / 1000;
  if (now - wheelLast > QUIET) { wheelSum = 0; wheelSpent = false; }
  wheelLast = now;
  if (wheelSpent) return;
  wheelSum += turn;
  if (Math.abs(wheelSum) > 40) {
    step(Math.sign(wheelSum));
    wheelSpent = true;
  }
}

// A finger: a swipe up or down makes one step (the page itself does not
// scroll: cv.css touch-action); sideways, it turns the head (above).
// A phone's sheet (cv-sheet): up and down on it scroll it (its text),
// a swipe sideways anywhere goes to the next place (to the left) or the
// one before; up and down on the city above it still make a step.
let swipe = null;
window.addEventListener('touchstart', (event) => {
  swipe = null;
  if (event.touches.length === 1 && !event.target.closest?.('.cv-controls, dialog')) {
    swipe = { x: event.touches[0].clientX, y: event.touches[0].clientY, sheet: !!event.target.closest?.('.cv-section') };
  }
}, { passive: true });
window.addEventListener('touchmove', (event) => {
  if (swipe?.sheet && view?.compact) tour.pause();
  if (!free || !swipe || !view || !root.classList.contains('cv-3d') || event.touches.length !== 1) return;
  if (view.compact && swipe.sheet) return;   // (a phone's sheet: its text scrolls)
  const y = event.touches[0].clientY;
  roll((swipe.last ?? swipe.y) - y);
  swipe.last = y;
}, { passive: true });
window.addEventListener('touchend', (event) => {
  if (!swipe || !root.classList.contains('cv-3d') || free) return;
  const t = event.changedTouches[0];
  const dx = t.clientX - swipe.x, dy = t.clientY - swipe.y;
  const { sheet } = swipe;
  swipe = null;
  if (view?.compact && Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) step(dx < 0 ? 1 : -1);
  else if (!(view?.compact && sheet) && Math.abs(dy) > 40 && Math.abs(dy) > 1.5 * Math.abs(dx)) step(dy < 0 ? 1 : -1);
}, { passive: true });

document.querySelector('.cv-prev').addEventListener('click', () => step(-1));
document.querySelector('.cv-next').addEventListener('click', () => step(1));
document.querySelector('.cv-up').addEventListener('click', goBack);
// at the end, back to the start: the camera flies back along the way
restart.addEventListener('click', () => { tour.stop(); pending = null; go(0); });
// Free view (cv.css cv-free-view): the mouse looks around widely, and the
// wheel or a finger moves the camera freely, stopping anywhere between two
// places (the keys, ‹ › and the scroll bar still go from place to place). Back to
// guided: to the nearest place.
const freeButton = document.querySelector('.cv-freeview');
function setFree(on) {
  free = on;
  root.classList.toggle('cv-free-view', on);
  freeButton.setAttribute('aria-pressed', String(on));
  aimLook();
  if (!on && view && root.classList.contains('cv-3d')) go(Math.round(goal));
}
freeButton.addEventListener('click', () => { tour.stop(); setFree(!free); });

// The light switch: the city's power cut (a blackout), or back, in a wave
// from where the camera is (renderer.js setPower): the signs, the
// screens, the windows, the lamps flicker and die, the nearest first; the
// cars keep their lights. Again: they come back the same way, stuttering.
// The panels stay as they are (they are the CV). Its buttons: in the bar,
// in a phone's ⋯ menu.
let dark = false;
const blackoutButtons = [document.querySelector('.cv-blackout'), document.querySelector('.cv-menu [data-do="blackout"]')];
function setDark(on) {
  dark = on;
  blackoutButtons.forEach((b) => b?.setAttribute('aria-pressed', String(on)));
  root.classList.toggle('cv-dark', on);
  if (!renderer || !view) return;
  // where the camera is, and when the power-on wave reached that place
  // (generate.js waveDelay: from the first panel, LIGHT_SPEED along the way)
  const m = cameraPose(progress, motionTime).matrix;
  const path = view.path, i = Math.min(path.length - 1, Math.max(0, Math.floor(progress)));
  const j = Math.min(path.length - 1, i + 1);
  const along = lerp(path[i].s, path[j].s, Math.min(1, progress - i));
  const delay = 0.15 + Math.min(4.5, Math.max(0, along - route.stops[0].s - 800) / 7000);
  renderer.setPower(!on, clock(), { x: m[12], z: m[14], delay });
}
blackoutButtons[0].addEventListener('click', () => setDark(!dark));
window.addEventListener('keydown', (event) => {
  if (photo.active || drive?.active || guide.active || event.altKey || event.ctrlKey || event.metaKey || event.target.closest?.('input, textarea, select')) return;
  if (event.key === ' ' && event.target.closest?.('button, a')) return;   // (there it presses the button)
  if (!root.classList.contains('cv-3d') || !view) return;
  typed = (typed + event.key.toLowerCase()).slice(-SECRET.length);
  if (typed === SECRET) { typed = ''; startDrive(); return; }
  const by = { ArrowRight: 1, ArrowDown: 1, PageDown: 1, ' ': event.shiftKey ? -1 : 1, ArrowLeft: -1, ArrowUp: -1, PageUp: -1 }[event.key];
  if (by) { event.preventDefault(); step(by); }
  else if (event.key === 'Home') { event.preventDefault(); restart.click(); }
  else if (event.key === 'End') { event.preventDefault(); tour.stop(); pending = null; goMain(view.paths[0].places.length - 1); }
  else if (event.key === 'Escape' && tour.active) { event.preventDefault(); tour.stop(); }
  else if (event.key === 'Escape' && !view.active.main) { event.preventDefault(); goBack(); }
});

// The first view of a panel, or the credits. A tall panel can occupy
// several places on one screen but just one on another.
function firstPlace(panel) {
  return panel === undefined ? view.path.length - 1 : view.active.spans.get(panel)[0];
}

let resizeTimer, resizePending = false;
function resizeView(street) {
  resizePending = false;
  renderer.resize();
  if (look !== 'night') return;
  const old = view.path;
  layout();
  // Keep gliding through a resize, including a fractional free-view
  // position. Only re-anchor if a tall panel gained or lost a step.
  if (old.length !== view.path.length || old.some((place, i) => place.panel !== view.path[i].panel)) {
    progress = goal = lead = firstPlace(old[Math.round(goal)].panel);
    if (!street) start0.at = goal;
    speed = 0;
  }
  if (street) showBar();
}

// (a phone's toolbar, hiding as the page scrolls, changes the window's
// height by a little: ignored, or the city would be laid out again
// mid-scroll and the camera jump. On a computer, full screen or a toolbar
// shown does it too: laid out again)
let lastSize = [window.innerWidth, window.innerHeight];
window.addEventListener('resize', () => {
  // (a taller window can push the bar back: not the visitor moving it)
  if (view && root.classList.contains('cv-3d')) showBar();
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    const [w, h] = lastSize;
    if (window.innerWidth === w && (window.innerHeight === h || (phone && Math.abs(window.innerHeight - h) < 0.2 * h))) return;
    lastSize = [window.innerWidth, window.innerHeight];
    if (!renderer) return;
    if (running) resizePending = true;
    else renderer.resize();
  }, 120);
});

// a click on a panel (not on one of its links), or tabbing to a link in
// it, flies to that panel (a job's, a project's: by its detour)
function flyTo(target) {
  if (!root.classList.contains('cv-3d') || !view) return;
  // The ticket is a separate control, not a destination. A skill on the
  // current panel holds the tour until the guide closes or a stop is chosen.
  const i = panels.indexOf(target.closest('.cv-section'));
  if (i < 0) return;
  if (tour.active && target.closest('.is-here .cv-skill')) return;
  tour.stop();
  flyToPanel(i);
}
cv.addEventListener('focusin', (event) => flyTo(event.target));
// In the street, the links within the page (#cv-...: a list's entries,
// "Back to the list") fly instead of jumping: the page doesn't scroll to
// them, the camera goes there.
cv.addEventListener('click', (event) => {
  const link = event.target.closest('a');
  if (!link) { flyTo(event.target); return; }
  if (!root.classList.contains('cv-3d') || !view || !link.hash.startsWith('#cv-') || link.pathname !== location.pathname) return;
  event.preventDefault();
  if (link.classList.contains('cv-back')) goBack();
  else openPanel(panels.indexOf(document.getElementById(link.hash.slice(1))));
});

// ------------------------------------------------------------ start

// the page loaded, and a quiet moment (the plain CV first)
function afterLoad() {
  const loaded = document.readyState === 'complete' ? Promise.resolve() : new Promise((resolve) => window.addEventListener('load', resolve, { once: true }));
  return loaded.then(() => nextTask(500));
}

controls.hidden = false;
// WebGL2 at all? Without it there is only the plain CV: no night button.
// (Only whether the browser knows it: making a context to be sure would
// freeze the page for a moment, before it is even drawn. If the graphics
// card refuses one later, prepare() fails and the button goes then.)
if (!('WebGL2RenderingContext' in window)) {
  toggle.hidden = true;
} else {
  // the night comes by itself, unless the visitor chose plain last time
  // or asks for less motion (then only the button brings it): the city is
  // made now, in the background, and the night comes when it is ready (at
  // the earliest 2.2 s after the page). Otherwise it is made when the
  // pointer comes to the button (or the keyboard), so a click finds it
  // ready.
  // (a slow connection, or the visitor saving data: no night by itself
  // either, nothing more downloaded unless the button is pressed)
  const net = navigator.connection;
  const slowNet = !!net && (net.saveData || /(^|-)2g$/.test(net.effectiveType || ''));
  if (!reduceMotion && !slowNet && remembered() !== 'plain') {
    look = 'night';  // the button offers "Plain version" from the start
    const opened = performance.now();
    // (an address naming a scene: as soon as ready, the visitor came for it)
    const soonest = sceneOf(location.hash) === null ? 2200 : 0;
    afterLoad().then(prepare).then(
      () => { if (look === 'night') later(Math.max(0, soonest - (performance.now() - opened)), goNight); },
      () => goNight(),   // it says why, and hides the button
    );
  } else {
    for (const type of ['pointerenter', 'focus']) toggle.addEventListener(type, () => { prepare().catch(() => {}); }, { once: true });
  }
}
updateButton();
