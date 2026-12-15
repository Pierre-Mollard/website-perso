/*
  The city of the CV page, generated from a seed: the same city at every
  visit, nothing to download. It is built round the camera's ways
  (route.js): the main street, an avenue parallel to it, and for each
  detour two wide side streets between them, each lined with fronts full
  of signs, screens and shops; special places at some stops (a footbridge
  between two towers, a building open on pillars, a night market, a
  megastructure, low roofs, a sky deck high on a roof, street level), and
  past the last one the credits, a pixel billboard with the copyright;
  footbridges across the streets ahead too. Round the jobs' panels, things
  of their own: an LED ticker of each one's missions, its screens playing
  its ad, a lab behind glass, a radome sweeping the skyline, big letters
  on a roof, and round their block an elevated metro with a station by
  each panel. Around them: more side streets, blocks of
  buildings out to the horizon with avenues between them, rare spires far
  above; a city made to be walked in, high up too: sky streets along the
  fronts, balconies, terraces and roof gardens, sky lobbies cut through
  towers, glass skybridges, passageways, outside stairs and glass
  elevators; buildings of many shapes. Neon signs, LED screens of all
  sizes playing little pixel ads (shaders.js screenColor), flying cars in
  lanes at many levels, traffic on the ground. Past the CV's end the city
  goes on, plainer, into a far haze.

  Everything is a box (gl.js unitBox) with 16 numbers (an "instance"):
    a  x, y, z of the middle of its base, and its kind (KIND below)
    b  its size along x, y, z, and a number (a seed, or its state: below)
    c  a colour and a parameter that depends on the kind
    d  4 more parameters, again by kind
  The shader (shaders.js) draws each kind its own way. Glass is drawn last,
  over the rest, so it has its own list (`glass`).

  Things that change over time (a sign that powers on, flickers, a blinking
  light) have a "state": a number per frame, computed in renderer.js and
  sent to the graphics card in a small texture. The light they cast uses
  the same number, so a sign and its glow on the walls flicker together.

  A "face": the side of a building seen from a street: { nx, nz } the way
  it looks (one of them 1 or -1), `at` where it is (its x if nx, else its
  z). Signs and screens are put on faces (onFace), whatever the street.
*/

import { seeded, linearColor, hash } from './math.js';
import { layoutAtlas, wordAspect as aspect, STRIP_CHARS } from './atlas.js';
import { MAIN, AVENUE } from './route.js';

import { KIND, FLOATS, HOME_GRID, HOME_ZERO } from './format.js';
export { KIND, FLOATS };   // (format.js: shared with the renderer)

// the main street (route.js MAIN), in world units (about CSS pixels: see math.js)
export const ROAD = MAIN.road;
const FRONT = MAIN.front;
const CROSS = 360;            // half the width of a side street (not the way's)

// the street lamps: one each side every LAMP_STEP, their head over the road
const LAMP_STEP = 950;
const LAMP_Y = 520;

// the pixel ads of the screens (shaders.js screenColor): their caption
export const SCREEN_CAPTIONS = ['SCOPE 1GS/s', '/dev/ttyUSB0', 'WS2812', 'braille-snake', 'make flash', 'UART 8N1', 'ESP32', 'HEXDUMP',
  'FFT 1024', 'RADAR', 'HEX RAIN', 'TUNNEL', 'NOODLES', 'SALE -50%', 'CUBE.EXE', 'ECG 72 BPM', 'SYNTAX'];

// how far apart two screens must be to play the same ad (mixedAd)
const AD_MIX = 6000;
const AD_FAR = 4;   // ... or among how many, at least
// a sign added under another (addOn): its size to it, the gap between
// them, how low it may go, how long after its sign it powers on (s)
const ADDON_SCALE = 0.75;
const ADDON_GAP = 70;
const ADDON_LOW = 350;
const ADDON_LATE = 1.2;
const ADDED_WIDTH = 600;   // the sign under the big one (addedUnder)

// the drive-ins (a side project's film): the screen's size (16:9), how
// far past the panel's stop (at least: else none), out from the front; the projector
// nearer by FILM_BACK, higher by FILM_RISE; how many (the pictures' slots,
// renderer.js)
const FILM_W = 1400, FILM_H = FILM_W * 9 / 16;
const FILM_AHEAD = 2500, FILM_MIN = 1000, FILM_OFF = 140;
const FILM_BACK = 1100, FILM_RISE = 550;
const FILM_SLOTS = 6;   // (films.js: 2 x 3 slots in its texture)

// The jobs' places (the stops of a detour with a ticker, a station: route.js;
// built in "jobs' places", below). The ads only a job's screens play
// (shaders.js ad, programs JOB_AD0...), not mixed with the others.
const JOB_ADS = ['MULTICORE'];
const JOB_AD0 = 18;
// ads of a project's screens that no other screen plays (shaders.js ad,
// programs PROJECT_AD0...: FrancoQuiz's map quiz, Check-It's logger)
const PROJECT_ADS = ['QUIZ', 'HABITS'];
const PROJECT_AD0 = 23;
// its LED ticker (shaders.js ticker, program TICKER): high, at most wide;
// its text, then a gap, looping
const TICKER = 22;
const TICK_H = 150;
const TICK_GAP = '     ///     ';
// each job's board (jobBoard): across the street, this far past its stop,
// in view beside its panel (the camera at its panel is about at its stop,
// cv.js); its ticker this wide, its posts
const BOARD_AHEAD = 3200, BOARD_W = 1500;
const BOARD_NEAR = 2000;   // nearer than that, it would be out of view
const BOARD_SIDE = 1400;   // ... then across the street turned into, this far to the side
// over the street (room enough ahead): facing the camera, GANTRY_W wide, on
// a post on the far pavement, GANTRY_UP over its panel's middle (the
// camera's way to the next panel goes under it: down, the jobs going down)
const GANTRY_W = 1200, GANTRY_UP = 450;
// the die of a job's own ad, a big square screen over its big sign
const DIE = 1100;
// a lab behind glass sticking out of a front (labPod): wide, high, how far out
const POD_W = 1000, POD_H = 420, POD_OUT = 240;
// the rooftop stop (route.js rooftop): its sky deck this far below the
// panel's middle, from DECK_FROM to DECK_TO ahead of its stop (the panel
// is there, wherever the screen's size puts it: cv.js), out over the
// street to DECK_IN from its middle; round it, the buildings on its side
// end at the deck, the others LOW_ACROSS below the panel (the skyline);
// a radome on its roof, its radar sweeping over the city (RADAR_REACH)
const DECK_DROP = 420, DECK_FROM = 600, DECK_TO = 3400, DECK_IN = 90;
const LOW_ACROSS = 2400;
const RADOME = 520, RADAR_REACH = 5200, RADAR_TILT = 1.62, RADAR_SPEED = 0.9;
// the elevated metro round the first detour's block: its deck's top, how
// far in from the fronts its line runs (over the pavement, clear of the
// lamps), its halls at the ends of each straight part (the trains go in
// and out of them), its pillars' step, its trains (cars: long, apart), a
// station by each job's panel, STATION_AHEAD past its stop
const TRACK_Y = 1500, TRACK_IN = 820, HALL = 1100, PILLAR_STEP = 1100;
const CAR_L = 400, CAR_GAP = 440, TRAIN_SPEED = 1300;
// a train every TRAIN_EVERY of track (two at least on a straight part);
// the main street's line from METRO_BEHIND behind the first panel to
// METRO_PAST past the last detour's way back
const TRAIN_EVERY = 6000, METRO_BEHIND = 3000, METRO_PAST = 700;
// ... its end hall wider by this on the buildings' side: into their front
const MAIN_HALL_IN = 330;
// a hall's extent across its line, `extra` wider on the line's side (into
// the front there): [from, to] for sg.box
const hallLat = (sg, extra = 0) => [-190 + Math.min(0, sg.side * extra), 190 + Math.max(0, sg.side * extra)];
const STATION_L = 1000, STATION_AHEAD = 1300;
// a panel at street level (route.js ground): the stretch of the street
// kept clear round it (no lamp, no pillar), from behind its stop to ahead
const GROUND_BACK = 400, GROUND_AHEAD = 3800;

// the searchlights: how many, their roofs' heights (below the clouds, at
// 7500), how far past the main street's fronts, how far apart
const SEARCH_COUNT = 6, SEARCH_LOW = 3000, SEARCH_HIGH = 5000, SEARCH_NEAR = 1800, SEARCH_APART = 7000;
const SEARCH_AHEAD = [18000, 32000];   // how far down the street ahead of a stop (nearer, the beam is above the picture)
const CLOUDS = 7500;   // the clouds' height (shaders.js SKY_FS)

// the screen by the CV's first panel that flicks through them all
// (shaders.js: program SURF, right after the ads)
const SURF = SCREEN_CAPTIONS.length;
const SURF_WIDTH = 550;    // a big one (dressFace: high up)
const SURF_AHEAD = 4500;   // at most this far ahead of the first panel
// ... and in view from about where the camera looks at that panel
// (cv.js: at its height, about SURF_EYE behind it, looking down a little,
// LOOK_DOWN): its middle at most SURF_UP up or down from the view's
// middle (the view's edge: 25 degrees), SURF_SIDE to the side
const SURF_EYE = 2000;
// ... and made big: up to SURF_BIG wide, SURF_TALL high, across the
// fronts of the buildings there (enlargeSurf)
const SURF_BIG = 1700, SURF_TALL = 950;
const SURF_UP = 0.3, SURF_SIDE = 0.6;   // radians
// put on purpose (surfSpot): its near end this far ahead of the first
// panel at least (nearer, its near end is out of the view, to the side),
// at most (the nearest that fits: close to the camera, still in full
// view), SURF_MIN wide at least; its bottom this far under the panel's
// middle (tried in turn)
const SURF_NEAR = 1200, SURF_NEAR_MAX = 3200, SURF_MIN = 1200;
const SURF_LOW = [800, 1000, 600, 1200];

// past the CV's last stop: the street's city for this long, then a
// plainer city for EXTRA more, into the haze; out to FAR_X on both sides
const EXTRA = 45000;
const FAR_X = 40000;
const DETAIL_X = 26000;   // beyond, the blocks are plain too

const VERTICAL = ['UART', 'GPIO', 'ESP32', 'RXTX', 'DMA', 'IRQ', '8N1', 'BAUD', 'SPI', 'I2C', 'BOOT', 'HEX', 'TTY', '0x1F', '115200', 'RUST', 'C99', 'ISR', 'ACK', 'NAK', 'VIM', 'TMUX', 'FIFO', 'CRC', 'JTAG', 'SWD', 'PWM', 'ADC', 'CAN', 'MISO', 'MOSI', 'RTOS'];
const HORIZONTAL = ['/dev/ttyUSB0', '115200 8N1', 'maxicom', 'ESP-IDF', 'FreeRTOS', 'HEXDUMP', 'NEOVIM', 'make flash', 'git push', 'PTU', 'WS2812', 'tree-sitter', 'OPEN 24/7', 'NO SIGNAL', 'CTRL-A X', 'SOLDER BAR', 'KiCad', 'LOGIC 8CH', 'idf.py monitor', 'Segfault Cafe', 'NOODLES', 'HOTEL'];
// the big signs next to the CV panels, one per stop, in order
const HERO = ['/dev/ttyUSB0', 'maxicom', 'make flash', '115200 8N1', 'git push', 'idf.py monitor', 'ESP-IDF', 'CTRL-A X', 'EOF'];
// the names over the shops (megastructures, sky streets, the market)
const SHOPS = ['NOODLES', 'SOLDER', 'PCB', 'RAM', 'CHIPS', 'LEDs', 'REPAIR', 'BAR', 'HOTEL', 'TEA', 'SCOPES', 'CABLES', 'FUSES'];
// (These three lists are drawn from at random while the city is made:
// changing their order or length changes how the whole city looks. More
// words for the same signs, given out at the end (spreadWords), go here.)
const MORE_WORDS = ['GO', 'OK', '5G', 'TCP', 'UDP', 'DNS', 'LAN', 'SSD', 'VRAM', 'DIFF', 'LOOP', 'NULL', 'VOID', 'WIFI', 'CLOCK', 'RESET', 'PATCH', 'TURBO', 'REBOOT', 'ONLINE', 'OVERFLOW', 'LOW BATTERY', 'PIXEL BAR', 'NIGHT SHIFT', 'HELLO WORLD', 'TAXI', 'SUSHI', 'KARAOKE', 'PARKING', 'CINEMA'];
const MORE_SHOPS = ['RAMEN', 'SUSHI', 'PIZZA', 'COFFEE', 'BAKERY', 'DINER', 'ARCADE', 'VINYL', 'BOOKS', 'TATTOO', 'PAWN', 'RADIO', 'VIDEO', 'KEYS', 'TOOLS', 'GAMES', 'COMICS', 'CAFE', 'SPA', 'GYM', 'SOUP', 'SAKE', 'LAMPS', 'MODEMS'];
// no two signs with the same word closer than this (farther than a sign is
// read down a street), while there are words enough (spreadWords)
const SPREAD = 9000;
// how far from a panel the signs still talk about it
const SCENE_REACH = 6000;

// glass tints (the colour it glows faintly, the colour of its frame's light)
const GLASS_COOL = [0.45, 0.75, 0.9];
const GLASS_PALE = [0.6, 0.78, 0.9];
const WARM = [1, 0.78, 0.5];
const CLAUDE = linearColor('#d97757');   // Claude's orange (claudeOnHoliday)

// Heights for flying lanes and things across a street, not where the
// panels of the way hang in it (with room round them): `levels` picks
// some among the candidates, below and above.
const CANDIDATES = [600, 1000, 1400, 1800, 2200, 2600, 3000, 3400, 3800, 4200, 4600, 5000, 5400, 5800, 6200];

// palette: colours from theme.css (--cv-*), read by cv.js: { neon: [hex...], lamp };
// route: the camera's ways (route.js makeRoute)
export function generateCity({ route, palette, seed = 1983, detail = 1, credits: creditLines = ['EOF', ''] }) {
  const rand = seeded(seed);
  const between = (a, b) => a + rand() * (b - a);
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const chance = (p) => rand() < p;

  const data = [];
  const glass = [];       // the glass boxes: drawn last, see-through
  const states = [null];  // index 0: always on
  const lights = [];
  const words = [];       // { offset of its instance, word }: the atlas fills their rectangle
  const megas = [];       // where the megastructures are: { side, z, x0, x1, z0, z1 }
  const footprints = [];  // every block of building: { x0, x1, z0, z1, y0, top } (where lanes may cross; what hides the panels: cv.js)
  const occluders = [];   // other blocks that hide the panels (footbridges' decks): the same, and `panel`: the one hanging under it (not hidden by it)
  const lampRows = [];    // the rows of street lamps, for the shader (below)
  let hollows = 0;        // buildings open on pillars, so far

  // (quiet: a thing left out, onFront below: nothing kept; -1, no box)
  function box(kind, x, y, z, w, h, d, b3, c0, c1, c2, c3, d0 = 0, d1 = 0, d2 = 0, d3 = 0) {
    if (quiet) return -1;
    data.push(x, y, z, kind, w, h, d, b3, c0, c1, c2, c3, d0, d1, d2, d3);
    return data.length - FLOATS;
  }
  // a pane or a box of glass: its tint, how opaque it is seen straight on,
  // the size of its panes (the frame's grid), the frame's width, how much
  // it glows of its tint (lit from inside)
  function glassBox(x, y, z, w, h, d, tint, opacity, grid, frame, glow = 0) {
    if (quiet) return;
    glass.push(x, y, z, KIND.GLASS, w, h, d, 0, ...tint, opacity, grid, frame, glow, 0);
  }

  // ------------------------------------------------------------ room on the fronts

  // What hangs on the fronts and over the streets (balconies, iron stairs,
  // signs, screens, elevators, awnings, sky streets, skybridges, cables,
  // footbridges) must not go through each other. Each takes its room, a
  // box in the world; a thing whose room is already taken is left out:
  // drawn quietly (`quiet`), it draws its random numbers all the same (so
  // the rest of the city stays as it was), but none of its boxes, lights
  // or words are kept. Balconies and fins, rows of the same thing up a
  // front, are put last (later) and cut round what is there: a balcony left
  // out where a screen hangs, a fin stopped under a sign, going on above.
  const ROOM_GRID = 2000;          // the grid's squares on the ground, to find near rooms fast
  const rooms = new Map();         // "gx,gz" -> [room]
  let quiet = 0;                   // > 0: what is drawn now is left out
  const later = [];                // the balconies and fins put off (laterOn)
  // the room of a box (x, z its middle, y its base, w h d its sizes)
  const roomOf = (x, y, z, w, h, d) => ({ x0: x - w / 2, x1: x + w / 2, y0: y, y1: y + h, z0: z - d / 2, z1: z + d / 2 });
  const gridKeys = (r) => {
    const keys = [];
    for (let gx = Math.floor(r.x0 / ROOM_GRID); gx <= Math.floor(r.x1 / ROOM_GRID); gx++) {
      for (let gz = Math.floor(r.z0 / ROOM_GRID); gz <= Math.floor(r.z1 / ROOM_GRID); gz++) keys.push(`${gx},${gz}`);
    }
    return keys;
  };
  // (closer than 4 units counts as through: things barely apart look merged)
  const through = (a, b, m = 4) => a.x0 < b.x1 + m && b.x0 < a.x1 + m && a.y0 < b.y1 + m && b.y0 < a.y1 + m && a.z0 < b.z1 + m && b.z0 < a.z1 + m;
  const roomsNear = (r, test) => gridKeys(r).flatMap((k) => (rooms.get(k) || []).filter((t) => test(r, t)));
  const isFree = (r) => roomsNear(r, through).length === 0;
  function take(r) {
    for (const k of gridKeys(r)) {
      if (!rooms.has(k)) rooms.set(k, []);
      rooms.get(k).push(r);
    }
  }
  // Draw a thing (draw()) if its room `r` is free, and take the room; else
  // draw it quietly (left out). must: drawn whatever is there (a panel's
  // sign). Returns what draw() returns.
  function onFront(r, draw, must = false) {
    if (must || isFree(r)) {
      take(r);
      return draw();
    }
    quiet++;
    try {
      return draw();
    } finally {
      quiet--;
    }
  }
  // The first free spot among candidates, tried in order: [{ r (its
  // room), ... }], or null. (Moving a thing a little rather than leaving
  // it out: chosen without random numbers, so nothing else changes.)
  const firstFree = (spots) => spots.find((spot) => isFree(spot.r)) ?? null;
  // Blade signs keep their distance from each other (packed side by side
  // they read as clutter): each also has an elbow room, wider than the
  // blade along its front and above and below it (bladeOn), that no other
  // blade's elbow room may cross. Only blades look at these, so the rest
  // of the city is placed as before.
  const BLADE_GAP = 450;           // half the space kept between two blades along a front
  const BLADE_GAP_Y = 250;         // half the space kept between two blades one over the other
  const elbows = new Map();        // "gx,gz" -> [elbow room]
  const elbowFree = (r) => gridKeys(r).every((k) => !(elbows.get(k) || []).some((t) => through(r, t, 0)));
  function takeElbow(r) {
    for (const k of gridKeys(r)) {
      if (!elbows.has(k)) elbows.set(k, []);
      elbows.get(k).push(r);
    }
  }
  // Places along a front, near `at`: at itself, then a step each way, then
  // two... within [lo, hi]
  function slides(at, lo, hi, step, n = 4) {
    const out = [at];
    for (let k = 1; k <= n; k++) for (const s of [at - k * step, at + k * step]) if (s >= lo && s <= hi) out.push(s);
    return out;
  }
  // Put something off until the rest of the street is on its fronts
  // (putLater, below); its random numbers are drawn now, as before.
  //   'blade' (a blade sign): at the first free place among spots (its
  //     room free, its elbow room clear of other blades', and
  //     draw(spot)), or left out; it gives way to the screens;
  //   'balcony': left out if its room is taken;
  //   'fin': cut round what crosses it.
  const laterOn = (kind, entry) => later.push({ kind, ...entry });
  function putLater() {
    for (const kind of ['blade', 'balcony', 'fin']) {
      for (const e of later) {
        if (e.kind !== kind) continue;
        if (kind === 'blade') {
          const spot = e.spots.find((s) => isFree(s.r) && elbowFree(s.elbow));
          if (spot) { take(spot.r); takeElbow(spot.elbow); e.draw(spot); }
        } else if (kind === 'balcony') {
          if (isFree(e.r)) { take(e.r); e.draw(); }
        } else {
          // a fin: its pieces between what crosses it (its column, any height)
          const column = { ...e.r, y0: -Infinity, y1: Infinity };
          const cuts = roomsNear(column, through).sort((a, b) => a.y0 - b.y0);
          let y = e.r.y0;
          for (const c of cuts) {
            if (c.y0 - 8 - y >= 40) e.draw({ ...e.r, y0: y, y1: c.y0 - 8 });
            y = Math.max(y, c.y1 + 8);
          }
          if (e.r.y1 - y >= 40) e.draw({ ...e.r, y0: y });
        }
      }
    }
    later.length = 0;
  }
  function state(s) {
    states.push(s);
    return states.length - 1;
  }

  const neon = palette.neon.map(linearColor);
  const lampColor = linearColor(palette.lamp);
  const stops = route.stops;
  // the streets of the ways: the main street, the avenue, the detours' side streets
  const STREETS = route.streets, SIDES = route.sides;
  const firstZ = 5000;
  const deepest = Math.min(...SIDES.map((s) => s.c), ...stops.map((s) => s.z));
  const lastZ = deepest - 20000 * detail - 6000;     // the end of the street's city
  const endZ = lastZ - EXTRA * detail;               // the end of the plainer city beyond
  const midZ = (firstZ + lastZ) / 2;
  const plainAt = (z) => z < lastZ;
  // When a thing powers on (s after the panels leave the page, renderer.js
  // powerOn): as the flying panels reach it along the ways (cv.js: they fly
  // them at about LIGHT_SPEED), as if they switched the city on as they
  // pass; what is off the ways a little later, the farther the later.
  // (Where the ways are the same, the main road's place counts: the first.)
  const LIGHT_SPEED = 7000;
  const samples = [];
  for (const road of route.roads) {
    for (let s = 0; s <= road.length; s += 250) { const p = road.at(s); samples.push([s, p.x, p.z]); }
  }
  const startS = stops[0].s + 800;   // about where the panels leave the page
  // (waveDelay: without the little random part, for what must draw no random number)
  const waveDelay = (z, x = 0) => {
    let best = Infinity, along = 0;
    for (const [s, sx, sz] of samples) {
      const d = (sx - x) * (sx - x) + (sz - z) * (sz - z);
      if (d < best) { best = d; along = s; }
    }
    const off = Math.sqrt(best);
    return 0.15 + Math.min(4.5, Math.max(0, along - startS) / LIGHT_SPEED + off / (1.5 * LIGHT_SPEED));
  };
  const powerDelay = (z, x = 0) => waveDelay(z, x) + rand() * 0.5;
  // how a sign behaves: most steady, some with a faint buzz, a few faulty
  const temper = () => { const r = rand(); return r < 0.1 ? 'broken' : r < 0.35 ? 'buzz' : 'steady'; };
  const power = (z, x) => state({ type: 'power', delay: powerDelay(z, x) });

  // ------------------------------------------------------------ the way's streets

  // For each street of the way: the heights kept clear in it (where its
  // panels hang, with room round), and the levels of its flying lanes.
  // (a rooftop stop: high over its street, on its sky deck: not in the
  // band, which would leave the street no lane at all; the lanes only kept
  // off its deck and its panel)
  for (const street of STREETS) {
    const here = stops.filter((s) => s.street === street);
    const ys = here.filter((s) => s.scene !== 'rooftop').map((s) => s.y);
    const high = here.filter((s) => s.scene === 'rooftop');
    street.band = ys.length ? [Math.min(...ys) - 950, Math.max(...ys) + 950] : [0, 0];
    street.lanes = CANDIDATES.filter((y) => (y < street.band[0] - 150 || y > street.band[1] + 150)
      && high.every((s) => y < s.y - DECK_DROP - 700 || y > s.y + 700));
  }
  // can something span the street at y, h high (clear of its panels and lanes)?
  const clearIn = (street, y, h) => (y + h < street.band[0] || y > street.band[1]) && street.lanes.every((l) => y > l + 110 || y + h < l - 110);

  // The big sign of each panel: across the street from it, a little nearer
  // the camera, at the panel's height, on the front there: `face` (see
  // above), `along` (where along the face), `y`. On the main street and the
  // avenue the building there is made tall enough (heroAt); in a side
  // street, the block there; at the market, it stands on a pylon.
  const heroes = stops.map((st, i) => {
    const fx = -Math.sin(st.yaw), fz = -Math.cos(st.yaw);   // the way's direction
    const rx = Math.cos(st.yaw), rz = -Math.sin(st.yaw);    // to its right
    const street = st.street;
    // its panel's first word (a job's keyword, a project's name), or one
    // of the street's
    const word = st.words[0] ?? (i === stops.length - 1 ? 'EOF' : HERO[i % (HERO.length - 1)]);
    const top = st.y - 260 + 950 * aspect(word, false);
    if (street.axis === 'z') {
      const across = -Math.sign(rx * st.side);   // the side of the street the sign is on
      return { i, st, street, word, top, worldSide: across, face: { nx: -across, nz: 0, at: street.c + across * street.front }, along: st.z + fz * 700 };
    }
    const across = -Math.sign(rz * st.side);
    return { i, st, street, word, top, worldSide: across, face: { nx: 0, nz: -across, at: street.c + across * street.front }, along: st.x + fx * 700 };
  });
  // a sign of the way's stops on this side of this z street, near z?
  const heroAt = (street, side, zHigh, zLow, margin) =>
    heroes.find((h) => h.street === street && h.worldSide === side && h.along < zHigh + margin && h.along > zLow - margin);

  // The stop whose panel has something to say about the place (x, z): the
  // nearest within NEAR that has words or a screen, or null. Round it the
  // signs take their words from it (wordNear), the screens play its ad
  // (screenOn): a job's street shows its keywords, a project's its screen.
  const NEAR = 2800;
  const telling = stops.filter((st) => st.words.length || st.screen);
  function stopNear(x, z) {
    let best = null, bestD = NEAR;
    for (const st of telling) {
      const d = Math.hypot(st.x - x, st.z - z);
      if (d < bestD) { best = st; bestD = d; }
    }
    return best;
  }
  // a word for a sign at (x, z): most of the time one of the panel's near
  // there (vertical signs: only short ones fit), else one of `list`
  function wordNear(x, z, list, vertical) {
    const st = stopNear(x, z);
    const own = st ? st.words.filter((w) => !vertical || [...w].length <= 7) : [];
    return own.length && chance(0.75) ? pick(own) : pick(list);
  }

  // ------------------------------------------------------------ footbridges (where)

  // Footbridges across the way's streets, from front to front: one carries
  // a panel (a stop with `hang`, route.js: the panel hangs from a rail
  // under it), the others are seen ahead, at other heights. Where they
  // are is decided here, before the buildings: the fronts at their ends
  // are made tall enough (`anchors`), no side street goes there. Built
  // later (footbridge). Each: its street, where along it (at), the height
  // of its underside (y), its depth along the street (d), the side the
  // camera sees it from (toward: 1, its face toward +z, or +x), its look
  // (style: 0 a glass canopy on arches, 1 a glass tube, 2 open, a truss
  // each side), the stop it carries.
  const BRIDGE_H = 700;   // from its underside to its canopy's top
  const bridges = [];
  // { x0, x1, z0, z1, need, met, board }: a building there goes at least
  // `need` high (met: one did); board: the credits hang from it
  const anchors = [];
  const anchorRect = (street, side, a0, a1) => {
    const f0 = street.c + side * street.front, f1 = f0 + side * 400;   // the front, and into the building
    return street.axis === 'z'
      ? { x0: Math.min(f0, f1), x1: Math.max(f0, f1), z0: a0, z1: a1 }
      : { x0: a0, x1: a1, z0: Math.min(f0, f1), z1: Math.max(f0, f1) };
  };
  function addBridge(street, at, y, d, toward, style, stop = null) {
    const ends = [-1, 1].map((k) => ({ ...anchorRect(street, k, at - d / 2 - 60, at + d / 2 + 60), need: y + BRIDGE_H + 600, met: false }));
    anchors.push(...ends);
    // its room, from front to front: nothing on the fronts goes through it
    // (a panel's bridge reaches a little toward the camera: footbridge b0)
    const across = street.front + 240, along = d / 2 + 110, mid = at + toward * (stop ? 60 - d / 2 : 0);
    take(street.axis === 'z'
      ? { x0: street.c - across, x1: street.c + across, y0: y - 130, y1: y + BRIDGE_H + 40, z0: mid - along, z1: mid + along }
      : { x0: mid - along, x1: mid + along, y0: y - 130, y1: y + BRIDGE_H + 40, z0: street.c - across, z1: street.c + across });
    bridges.push({ street, at, y, d, toward, style, stop, ends });
    // no flying lane through it (they are put clear of it: most go above or below)
    street.lanes = street.lanes.filter((l) => l < y - 250 || l > y + BRIDGE_H + 200);
  }
  // how high a building with this footprint must go (0: free); mark: it will
  // (the bridge is built only if both its ends were)
  function anchorNeed(x0, x1, z0, z1, mark = true) {
    let need = 0;
    for (const a of anchors) {
      if (x0 < a.x1 && x1 > a.x0 && z0 < a.z1 && z1 > a.z0) {
        need = Math.max(need, a.need);
        if (mark) a.met = true;
      }
    }
    return need;
  }
  const boardAt = (x0, x1, z0, z1) => anchors.some((a) => a.board && x0 < a.x1 && x1 > a.x0 && z0 < a.z1 && z1 > a.z0);
  // the panel's bridge: its underside the panel's top, the rail under it
  // where the panel hangs (cv.js puts it at the same place)
  for (const st of stops) {
    if (!st.hang) continue;
    const fx = -Math.sin(st.yaw), fz = -Math.cos(st.yaw);
    const zAxis = st.street.axis === 'z';
    const at = zAxis ? st.z + fz * st.hang.ahead : st.x + fx * st.hang.ahead;
    addBridge(st.street, at, st.hang.y, 520, -Math.sign(zAxis ? fz : fx), st.hang.style ?? 0, st);
  }
  // a stop's own footbridge, no panel on it (route.js `bridge`): seen on
  // the way up to a rooftop, and from the stop before
  for (const st of stops) {
    if (!st.bridge) continue;
    const fx = -Math.sin(st.yaw), fz = -Math.cos(st.yaw);
    const zAxis = st.street.axis === 'z';
    const at = zAxis ? st.z + fz * st.bridge.ahead : st.x + fx * st.bridge.ahead;
    addBridge(st.street, at, st.bridge.y, 520, -Math.sign(zAxis ? fz : fx), st.bridge.style);
  }
  // ahead on the main street, past the last stop and the credits; on the
  // avenue past the end of each detour, seen ahead as the camera turns
  // back (within the heights the streets keep clear for their panels: no
  // flying lane there; where the camera never goes)
  const finalStop = stops[route.main[route.main.length - 1]];
  const theCredits = route.credits;
  for (const [at, y, style] of [[finalStop.z - 3000, 1500, 0], [theCredits.z - 3500, 2000, 1], [theCredits.z - 9000, 3300, 2], [theCredits.z - 15000, 1200, 0]]) {
    if (at > lastZ + 1500) addBridge(MAIN, at, y, between(380, 560), 1, style);
  }
  for (const d of route.detours) addBridge(AVENUE, d.back.c - 2600, 900, 500, 1, 2);
  // the credits' building
  anchors.push({ ...anchorRect(MAIN, theCredits.side, theCredits.z - 500, theCredits.z + 500), need: theCredits.y + theCredits.height / 2 + 1500, met: false, board: true });
  // ------------------------------------------------------------ drive-ins

  // A side project's film (route.js `film`), like an open-air cinema: a
  // screen on legs against the front across the street, a little past its
  // panel (so the camera sees both), and on the panel's side, higher and
  // nearer, a projector on a bracket, its beam crossing the street through
  // the haze. What it shows: renderer.js (its picture, `films` below, a
  // video when the camera is near), shaders.js filmColor and beamColor.
  // Its room taken before the buildings, so nothing on the fronts goes
  // there; no random number drawn (the rest of the city stays the same).
  const films = [];   // { stop (its index), slot (its place in the pictures), still, video, frames, pos (the screen's middle) }
  for (const [i, st] of stops.entries()) {
    if (!st.film || films.length >= FILM_SLOTS) continue;
    const zAxis = st.street.axis === 'z';
    const fwd = zAxis ? [0, -Math.sign(Math.cos(st.yaw))] : [-Math.sign(Math.sin(st.yaw)), 0];   // along the way
    const right = [-fwd[1], fwd[0]];                                                             // its right, on the ground
    // the screen's side of the way (1: its right): across from the panel
    // (never on its side), its projector on the panel's side
    const across = -st.side;
    const out = [right[0] * across, right[1] * across];   // from the middle of the street toward the screen's front
    const street = st.street;
    // where along: a little past the panel, short of the next corner
    // (st.room: how far its street goes on straight past the stop, less 400)
    let ahead = Math.min(FILM_AHEAD, (st.room ?? Infinity) + 400 - FILM_W / 2 - 250);
    // the next panel on this street with a film too: this screen short of
    // it (its projector comes back toward this one's screen)
    const next = stops[i + 1];
    if (next?.film && next.street === st.street) ahead = Math.min(ahead, Math.hypot(next.x - st.x, next.z - st.z) - FILM_W / 2 - 400);
    if (ahead < FILM_MIN) continue;
    const mid = (k) => [st.x + fwd[0] * k, st.z + fwd[1] * k];
    // the screen: its face FILM_OFF out from the front, toward the street
    const front = street.front - FILM_OFF;
    const [cx0, cz0] = mid(ahead);
    const sx = zAxis ? street.c + out[0] * front : cx0, sz = zAxis ? cz0 : street.c + out[1] * front;
    const yMid = st.y + 150, y0 = yMid - FILM_H / 2;
    const thin = (w) => (zAxis ? [16, w] : [w, 16]);    // a flat thing on that front: [size along x, along z]
    const [rw, rd] = zAxis ? [FILM_OFF + 120, FILM_W + 160] : [FILM_W + 160, FILM_OFF + 120];
    const screenRoom = roomOf(sx + out[0] * 40, 0, sz + out[1] * 40, rw, y0 + FILM_H + 120, rd);
    // the projector: on the panel's side, nearer, higher
    const pfront = street.front - 260;
    const [px0, pz0] = mid(ahead - FILM_BACK);
    const lx = zAxis ? street.c - out[0] * pfront : px0, lz = zAxis ? pz0 : street.c - out[1] * pfront;
    const ly = yMid + FILM_RISE;
    const projRoom = roomOf(lx - out[0] * 130, ly - 120, lz - out[1] * 130, zAxis ? 520 : 240, 260, zAxis ? 240 : 520);
    if (!isFree(screenRoom) || !isFree(projRoom)) continue;
    take(screenRoom);
    take(projRoom);
    const slot = films.length;
    films.push({ stop: i, slot, still: st.film.still, video: st.film.video, frames: st.film.frames ?? [], pos: [sx, yMid, sz] });
    const on = state({ type: 'power', delay: waveDelay(sz, sx) + 0.8 });
    const steel = [0.05, 0.05, 0.055];
    // the screen (its picture: shaders.js filmColor), its frame, its legs
    const [w0, d0] = thin(FILM_W);
    box(KIND.FILM, sx, y0, sz, w0, FILM_H, d0, on, 1, 0.96, 0.88, slot);
    const bar = (a, y, w, h) => {
      const [bx, bz] = zAxis ? [sx + out[0] * 6, sz + a] : [sx + a, sz + out[1] * 6];
      box(KIND.SOLID, bx, y, bz, zAxis ? 30 : w, h, zAxis ? w : 30, 0, ...steel, 0.35);
    };
    bar(0, y0 - 40, FILM_W + 80, 40);
    bar(0, y0 + FILM_H, FILM_W + 80, 40);
    for (const k of [-1, 1]) {
      bar(k * (FILM_W / 2 + 20), y0 - 40, 40, FILM_H + 80);
      // its legs, to the pavement, and a stay back to the wall
      const a = k * FILM_W * 0.36;
      const [gx, gz] = zAxis ? [sx + out[0] * 20, sz + a] : [sx + a, sz + out[1] * 20];
      box(KIND.SOLID, gx, 0, gz, 34, y0 - 40, 34, 0, ...steel, 0.3);
      const [tx, tz] = zAxis ? [sx + out[0] * (FILM_OFF / 2 + 20), sz + a] : [sx + a, sz + out[1] * (FILM_OFF / 2 + 20)];
      box(KIND.SOLID, tx, y0 + FILM_H * 0.7, tz, zAxis ? FILM_OFF + 20 : 18, 18, zAxis ? 18 : FILM_OFF + 20, 0, ...steel, 0.3);
    }
    // the light it throws back on the street (the picture's, about)
    lights.push({ pos: [sx - out[0] * 400, yMid, sz - out[1] * 400], color: [1, 0.92, 0.8], power: 4e5, range: 3000,
      dir: [-out[0], -0.15, -out[1]], cone: -0.1, state: on, hero: -1 });
    // the projector: a box, its lens toward the screen, a bracket to the wall
    box(KIND.SOLID, lx, ly - 90, lz, 200, 180, 200, 0, 0.06, 0.06, 0.065, 0.5);
    box(KIND.SOLID, lx - out[0] * 190, ly - 20, lz - out[1] * 190, zAxis ? 190 : 24, 24, zAxis ? 24 : 190, 0, ...steel, 0.3);
    const lens = [lx + out[0] * 104, ly, lz + out[1] * 104];
    box(KIND.GLOW, lens[0], ly - 22, lens[2], 44, 44, 44, on, 1, 0.93, 0.8, 14);
    // the beam: a box round it, drawn with the glass (shaders.js beamColor):
    // the lens, the slot (its sign: which way the screen faces), the screen's
    // plane, its middle along, its height, its half width
    const plane = zAxis ? sx - out[0] * 8 : sz - out[1] * 8;
    const xs = [lens[0], ...(zAxis ? [plane, plane] : [sx - FILM_W / 2, sx + FILM_W / 2])];
    const zs = [lens[2], ...(zAxis ? [sz - FILM_W / 2, sz + FILM_W / 2] : [plane, plane])];
    const bx0 = Math.min(...xs) - 10, bx1 = Math.max(...xs) + 10, bz0 = Math.min(...zs) - 10, bz1 = Math.max(...zs) + 10;
    const by0 = Math.min(ly, y0) - 10, by1 = Math.max(ly, y0 + FILM_H) + 10;
    if (!quiet) {
      glass.push((bx0 + bx1) / 2, by0, (bz0 + bz1) / 2, KIND.BEAM, bx1 - bx0, by1 - by0, bz1 - bz0, on,
        lens[0], lens[1], lens[2], (slot + 1) * (zAxis ? 1 : -1), plane, zAxis ? sz : sx, yMid, FILM_W / 2);
    }
  }

  // round a stop with `roofs`: on both sides of the street, the buildings
  // from behind the camera to past the panel stop 1500 below the panel
  // (not the one carrying its sign), a terrace on top
  const terraces = [];
  for (const st of stops) {
    if (!st.roofs) continue;
    const fx = -Math.sin(st.yaw), fz = -Math.cos(st.yaw);
    const rx = Math.cos(st.yaw), rz = -Math.sin(st.yaw);
    const zAxis = st.street.axis === 'z';
    const side = Math.sign(zAxis ? rx * st.side : rz * st.side);   // the panel's side, in the world
    const a0 = zAxis ? st.z - fz * 1500 : st.x - fx * 1500, a1 = zAxis ? st.z + fz * 3500 : st.x + fx * 3500;
    for (const k of [side, -side]) terraces.push({ ...anchorRect(st.street, k, Math.min(a0, a1), Math.max(a0, a1)), cap: st.y - 1500 });
  }
  // (lots: a lot of a street along z asks: not the ones of a side street's blocks only)
  const terraceAt = (x0, x1, z0, z1, lots = false) => terraces.find((a) => !(lots && a.blocks) && x0 < a.x1 && x1 > a.x0 && z0 < a.z1 && z1 > a.z0);
  const nearBridge = (street, along, margin) => bridges.some((b) => b.street === street && Math.abs(b.at - along) < b.d / 2 + margin);

  // ------------------------------------------------------------ side streets

  // where side streets cross the main street and the avenue: the detours'
  // (wide, lined with fronts), and more, narrower, now and then
  const crossings = SIDES.map((s) => ({ z: s.c, half: s.front, road: s.road, street: s }));
  for (let z = firstZ - 2000; z > endZ; z -= between(2400, 4000)) {
    if (crossings.some((c) => Math.abs(c.z - z) < c.half + CROSS + 1400)) continue;
    // not where a panel's sign is, nor across the market or the megastructure
    // (a panel at street level: as one in the street, the side streets as near)
    if (heroes.some((h) => h.street.axis === 'z' && Math.abs(h.along - z) < CROSS + (['street', 'ground'].includes(h.st.scene) ? 800 : 1900))) continue;
    // nor where a footbridge or the credits need their buildings
    if (nearBridge(MAIN, z, CROSS + 700) || nearBridge(AVENUE, z, CROSS + 700) || Math.abs(z - theCredits.z) < CROSS + 900) continue;
    crossings.push({ z, half: CROSS, road: CROSS, street: null });
  }
  crossings.sort((a, b) => b.z - a.z);
  const crossingAt = (z, margin = 0) => crossings.find((c) => Math.abs(z - c.z) < c.half + margin);
  const inCrossing = (z, margin = 0) => crossingAt(z, margin) !== undefined;

  // the ground of every block: one big slab, under everything
  box(KIND.GROUND, AVENUE.c / 2, -14, (firstZ + endZ) / 2, FAR_X * 2 + 30000, 2, firstZ - endZ + 24000, 1, 0.05, 0.05, 0.055, 0, 3);
  // the streets along z (the main street, the avenue) and their pavements, cut at each crossing
  for (const st of [MAIN, AVENUE]) {
    const cuts = [firstZ, ...crossings.flatMap((c) => [c.z + c.half, c.z - c.half]), endZ];
    for (let i = 0; i < cuts.length; i += 2) {
      const z0 = cuts[i], z1 = cuts[i + 1];
      const len = z0 - z1, mid = (z0 + z1) / 2;
      box(KIND.GROUND, st.c, -12, mid, st.road * 2, 12, len, rand() * 100, 0.03, 0.03, 0.033, 0, 0, st.road);
      for (const side of [-1, 1]) {
        // the pavement: a little higher than the road (the kerb)
        box(KIND.GROUND, st.c + side * (st.road + st.front) / 2, -12, mid, st.front - st.road, 30, len, rand() * 100, 0.07, 0.07, 0.075, 0, 1);
      }
    }
  }
  // the side streets, across the whole city (the way's with pavements)
  for (const c of crossings) {
    box(KIND.GROUND, AVENUE.c / 2, -12.5, c.z, FAR_X * 2 + 4000, 12, c.road * 2, rand() * 100, 0.03, 0.03, 0.033, 0, 2, c.road);
    if (c.street) {
      for (const side of [-1, 1]) {
        box(KIND.GROUND, AVENUE.c / 2, -12.5, c.z + side * (c.road + c.half) / 2, FAR_X * 2 + 4000, 30, c.half - c.road, rand() * 100, 0.07, 0.07, 0.075, 0, 1);
      }
    }
  }

  // ------------------------------------------------------------ jobs' places (where)

  // Round the panels of the jobs (the stops with a ticker, a station:
  // route.js), things of their own, where the camera at the panel sees
  // them: across the street a little ahead, each one's board, an LED
  // ticker on posts (with a job's own ad over it, a lab behind glass under
  // it); at the rooftop stop, a sky deck off the roofs, the buildings
  // round it low, a radome; at the ground stop, a
  // lab at street level, no lamp in the way; round the block of their
  // detour, an elevated metro, a station by each panel. Their rooms are taken
  // here, before the buildings (nothing on the fronts goes there), and
  // they are drawn once the buildings are up ("jobs' places (built)").
  // None draws a random number: only what would have been in their rooms
  // moves.

  // on a face: the point `off` out from it, at `along` (its z if it looks
  // along x, else its x); the size of a thing `thick` out and `wide` along it
  const onFace = (face, along, off) => (face.nx ? [face.at + face.nx * off, along] : [along, face.at + face.nz * off]);
  const sizeOn = (face, thick, wide) => (face.nx ? [thick, wide] : [wide, thick]);
  // the face of the front on `side` (-1, 1: in the world) of a street, toward its middle
  const faceOf = (street, side) => (street.axis === 'z'
    ? { nx: -side, nz: 0, at: street.c + side * street.front }
    : { nx: 0, nz: -side, at: street.c + side * street.front });
  // A stop's directions on the ground: along its way (fwd), to its panel's
  // side (out); along(k): where k ahead of it is along its street (its x
  // or z); sideW: its panel's side of the street (-1, 1, in the world)
  function stopFrame(st) {
    const zAxis = st.street.axis === 'z';
    const fwd = zAxis ? [0, -Math.sign(Math.cos(st.yaw))] : [-Math.sign(Math.sin(st.yaw)), 0];
    const out = [-fwd[1] * st.side, fwd[0] * st.side];
    const along = (k) => (zAxis ? st.z + fwd[1] * k : st.x + fwd[0] * k);
    return { zAxis, fwd, out, along, sideW: zAxis ? Math.sign(out[0]) : Math.sign(out[1]) };
  }
  // (lo, hi): a span along a street, in order
  const span = (a, b) => [Math.min(a, b), Math.max(a, b)];
  // a box across (lat0..lat1, across the street, in the world) and along
  // (a0..a1) a street, from y0 to y1
  const streetBox = (street, lat0, lat1, a0, a1, y0, y1) => (street.axis === 'z'
    ? { x0: Math.min(lat0, lat1), x1: Math.max(lat0, lat1), z0: Math.min(a0, a1), z1: Math.max(a0, a1), y0, y1 }
    : { x0: Math.min(a0, a1), x1: Math.max(a0, a1), z0: Math.min(lat0, lat1), z1: Math.max(lat0, lat1), y0, y1 });
  const pinned = [];     // the buildings ending at a sky deck: { x, z, w, d, top, stop }
  const terraced = [];   // the roofs with a terrace (roofTerrace): { x, z, w, d, top }

  // the rooftop stop: on its side the buildings end at its deck (pinned:
  // a flat roof, its front straight up), across they stay LOW_ACROSS below
  // the panel; its deck out over the street, under where its panel is
  const decks = [];
  for (const [i, st] of stops.entries()) {
    if (st.scene !== 'rooftop') continue;
    const F = stopFrame(st), street = st.street;
    const [a0, a1] = span(F.along(-1500), F.along(3600));
    const deckY = st.y - DECK_DROP;
    // (on a side street, its own blocks only: the main street's corners as they were)
    const blocks = street.axis === 'x';
    terraces.unshift({ ...anchorRect(street, F.sideW, a0, a1), cap: deckY, pin: true, stop: i, blocks });
    terraces.push({ ...anchorRect(street, -F.sideW, a0, a1), cap: st.y - LOW_ACROSS, blocks });
    // (short of the next side street: st.room)
    const r = streetBox(street, street.c + F.sideW * DECK_IN, street.c + F.sideW * street.front, F.along(DECK_FROM), F.along(Math.min(DECK_TO, st.room + 200)), deckY - 40, deckY);
    decks.push({ i, st, F, deckY, r });
    // (its room: its struts under it, its railing over it)
    take({ ...r, y0: deckY - 320, y1: deckY + 140 });
    occluders.push({ x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1, y0: deckY - 40, top: deckY, panel: i });
  }

  // the ground stop: clear round its panel (groundClear: no lamp, no
  // pillar there, on its side); across the street, a little ahead, a lab
  // at street level
  const grounds = stops.filter((st) => st.scene === 'ground').map((st) => {
    const F = stopFrame(st);
    const [a0, a1] = span(F.along(-GROUND_BACK), F.along(GROUND_AHEAD));
    return { st, F, street: st.street, side: F.sideW, a0, a1 };
  });
  const groundClear = (street, side, a) => grounds.some((g) => g.street === street && g.side === side && a >= g.a0 && a <= g.a1);
  const pods = [];   // labs at street level, drawn later: { face, along, y, kind }
  for (const g of grounds) {
    const face = faceOf(g.street, -g.side), along = g.F.along(2300);
    const [rx, rz] = onFace(face, along, (POD_OUT + 10) / 2), [rsx, rsz] = sizeOn(face, POD_OUT + 10, POD_W + 20);
    take(roomOf(rx, 0, rz, rsx, POD_H + 130, rsz));
    pods.push({ face, along, y: 0, kind: 'bench', stop: g.st });
  }

  // Each job's board, facing the camera at its panel, ahead of it on the
  // far side from the panel: over the street BOARD_AHEAD past its stop,
  // on a post on the far pavement (a gantry: an arm along its top); its
  // ticker (at street level, over its lab), its own ad over it (a job's:
  // JOB_ADS), a lab under it (hollow). Drawn later (jobBoard).
  // (Short of room ahead on its street before the next corner, it would
  // be too much to the side: it goes on the front across the street the
  // way turns into, facing the camera, on the far side from the panel.
  // At street level, its ticker goes over its lab.)
  const boards = [];
  for (const st of stops) {
    if (!st.ticker) continue;
    const F = stopFrame(st);
    const toward = (a) => (F.zAxis ? { nx: 0, nz: -F.fwd[1], at: a } : { nx: -F.fwd[0], nz: 0, at: a });   // a face toward the camera, at a along the street
    const ahead = Math.min(BOARD_AHEAD, st.room + 300 - BOARD_W / 2);
    let face, along, tickY, width = BOARD_W, posts;
    const pod = pods.find((p) => p.stop === st);
    if (pod) {
      ({ face, along } = pod);
      tickY = POD_H + 200;
      posts = [along - width * 0.4, along + width * 0.4];
    } else if (ahead < BOARD_NEAR) {
      const cEnd = F.along(st.room + 1200);   // the street turned into (route.js: its corner 400 + RADIUS past the room)
      const next = STREETS.find((t) => t.axis !== st.street.axis && Math.abs(t.c - cEnd) < 50);
      if (!next) continue;
      face = toward(cEnd + (F.zAxis ? F.fwd[1] : F.fwd[0]) * next.front);
      along = st.street.c - F.sideW * BOARD_SIDE;
      tickY = Math.max(st.y - 200, 760);
      posts = [along - width * 0.4, along + width * 0.4];
    } else {
      width = GANTRY_W;
      face = toward(F.along(ahead));
      const post = st.street.c - F.sideW * (st.street.front - 120);
      along = post + F.sideW * (width / 2 + 40);
      tickY = st.y + GANTRY_UP;
      posts = [post];
    }
    const dieY = JOB_ADS.includes(st.screen) ? tickY + TICK_H + 140 : null;
    const podY = st.scene === 'hollow' ? tickY - 140 - POD_H - 130 : null;
    const top = dieY !== null ? dieY + DIE + 30 : tickY + TICK_H + 20;
    const bottom = podY !== null ? podY : tickY - 20;
    const [rx, rz] = onFace(face, along, (POD_OUT + 10) / 2), [rsx, rsz] = sizeOn(face, POD_OUT + 10, Math.max(width, DIE) + 80);
    take(roomOf(rx, bottom, rz, rsx, top - bottom, rsz));
    for (const p of posts) {
      const [px, pz] = onFace(face, p, 10), [psx, psz] = sizeOn(face, 40, 40);
      take(roomOf(px, 0, pz, psx, bottom, psz));
    }
    boards.push({ st, face, along, width, posts, tickY, dieY, podY, top });
  }

  // The elevated metro round the block of the detour of the jobs: a line
  // over the pavement on the block's side of its three streets (out, down
  // the avenue, back), and down the main street; a hall at each end of each straight part (its
  // trains go in and out of them), pillars, a station by each panel with
  // a station. Its rooms; built later (metro).
  let metroPlan = null;
  {
    const d = route.detours.find((dd) => dd.panels.some((i) => stops[i].station));
    if (d) {
      const xm = MAIN.c + MAIN.front + 150, xa = AVENUE.c - TRACK_IN, zo = d.out.c - TRACK_IN, zb = d.back.c + TRACK_IN;
      // each straight part: along x (axis 0) or z (1), from a to b (as the
      // way goes), its street, the track's side of it (in the world)
      // (and a line down the main street, on the side the detours turn to,
      // from behind the first panel to past the last detour: seen ahead,
      // far down the street, from every stop on the way)
      const zm0 = stops[route.main[0]].z + METRO_BEHIND, zm1 = route.detours[route.detours.length - 1].back.c - METRO_PAST;
      const segs = [
        { axis: 1, a: [MAIN.c + TRACK_IN, zm0], b: [MAIN.c + TRACK_IN, zm1], street: MAIN, side: 1 },
        { axis: 0, a: [xm, zo], b: [xa, zo], street: d.out, side: -1 },
        { axis: 1, a: [xa, zo], b: [xa, zb], street: AVENUE, side: -1 },
        { axis: 0, a: [xa, zb], b: [xm, zb], street: d.back, side: 1 },
      ];
      for (const sg of segs) {
        const k = sg.axis;   // the coordinate along it: x (0) or z (1)
        sg.lat = k ? sg.a[0] : sg.a[1];   // the line across
        sg.from = k ? sg.a[1] : sg.a[0];
        sg.to = k ? sg.b[1] : sg.b[0];
        sg.dir = Math.sign(sg.to - sg.from);
        sg.length = Math.abs(sg.to - sg.from);
        sg.box = (lat0, lat1, a0, a1, y0, y1) => streetBox(sg.street, sg.lat + lat0, sg.lat + lat1, a0, a1, y0, y1);
        // its deck and the trains on it, its halls
        take(sg.box(-120, 120, sg.from, sg.to, TRACK_Y - 60, TRACK_Y + 170));
        sg.halls = [[sg.from, sg.from + sg.dir * HALL], [sg.to - sg.dir * HALL, sg.to]];
        for (const [h0, h1] of sg.halls) {
          const r = sg.box(-190, 190, h0, h1, TRACK_Y - 60, TRACK_Y + 380);
          take(r);
          occluders.push({ x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1, y0: r.y0, top: r.y1 });
        }
        const r = sg.box(-100, 100, sg.from, sg.to, TRACK_Y - 60, TRACK_Y);
        occluders.push({ x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1, y0: r.y0, top: r.y1 });
        // its pillars (not in a crossing, nor by a panel at street level)
        sg.pillars = [];
        for (let a = sg.from + sg.dir * HALL / 2; (sg.to - a) * sg.dir > HALL / 2 - 1; a += sg.dir * PILLAR_STEP) {
          if ((k && inCrossing(a, 80)) || groundClear(sg.street, sg.side, a)) continue;
          sg.pillars.push(a);
          take(sg.box(-40, 40, a - 40, a + 40, 0, TRACK_Y - 60));
        }
        sg.pillars.push(sg.to - sg.dir * HALL / 2);
        // its stations: by each panel of its street that has one, a little
        // ahead (not in a hall); the platform on the buildings' side, from
        // the track into their front (held by it, not over the street)
        sg.stations = [];
        for (const i of d.panels) {
          const st = stops[i];
          if (!st.station || st.street !== sg.street) continue;
          const F = stopFrame(st);
          const lo = Math.min(sg.from, sg.to) + HALL + STATION_L / 2 + 150, hi = Math.max(sg.from, sg.to) - HALL - STATION_L / 2 - 150;
          const at = Math.min(hi, Math.max(lo, F.along(STATION_AHEAD)));
          const wall = sg.side;   // from the track toward the front
          sg.stations.push({ at, name: st.station.toLocaleUpperCase('fr'), wall });
          take(sg.box(wall * 330, -wall * 130, at - STATION_L / 2, at + STATION_L / 2, TRACK_Y - 60, TRACK_Y + 380));
        }
        // The main street's line, built longer than the room it took above
        // (taking more would move the city's random details): on past the
        // last crossing, its end hall into the front on its side
        // (MAIN_HALL_IN), not over the crossing. Its pillars there, none in
        // the crossing.
        if (sg.street === MAIN) {
          const past = route.detours[route.detours.length - 1].back;
          const to = past.c - past.front - HALL - 150;
          sg.pillars.pop();   // (its old end hall's, in the crossing)
          for (let a = sg.to; (to - a) * sg.dir > HALL / 2 - 1; a += sg.dir * PILLAR_STEP) if (!inCrossing(a, 80)) sg.pillars.push(a);
          sg.pillars.push(to - sg.dir * HALL / 2);
          const r = sg.box(-100, 100, sg.to, to, TRACK_Y - 60, TRACK_Y);
          occluders.push({ x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1, y0: r.y0, top: r.y1 });
          sg.halls[1] = [to - sg.dir * HALL, to, MAIN_HALL_IN];
          const h = sg.box(...hallLat(sg, MAIN_HALL_IN), to - sg.dir * HALL, to, TRACK_Y - 60, TRACK_Y + 380);
          occluders.push({ x0: h.x0, x1: h.x1, z0: h.z0, z1: h.z1, y0: h.y0, top: h.y1 });
          sg.to = to;
          sg.length = Math.abs(sg.to - sg.from);
        }
      }
      metroPlan = { segs };
    }
  }

  // a ticker's text: in capitals, a gap after it, as long as whole rows
  // of its strip in the atlas (atlas.js), so it loops round seamlessly
  function tickerText(text) {
    const t = [...(text.toLocaleUpperCase('fr') + TICK_GAP)];
    while (t.length % STRIP_CHARS) t.push(' ');
    return t.join('');
  }

  // An LED ticker flat on a face at (along, y), `width` wide: amber dots
  // on black in a dark frame, its text scrolling (shaders.js ticker); its
  // light (its room is taken already)
  function drawTicker(face, along, y, width, text) {
    const [sx, sz] = sizeOn(face, 16, width), [fsx, fsz] = sizeOn(face, 22, width + 40);
    const [x, z] = onFace(face, along, 32), [bx, bz] = onFace(face, along, 25);
    const on = state({ type: 'power', delay: waveDelay(z, x) + 0.4 });
    box(KIND.SOLID, bx, y - 20, bz, fsx, TICK_H + 40, fsz, 0, 0.03, 0.03, 0.035, 0.3);
    const offset = box(KIND.SCREEN, x, y, z, sx, TICK_H, sz, on, 1, 0.55, 0.18, TICKER);
    if (offset >= 0) words.push({ offset, word: { text: tickerText(text), vertical: 'strip' } });
    const [lx, lz] = onFace(face, along, 280);
    if (!quiet) lights.push({ pos: [lx, y + TICK_H / 2, lz], color: [1, 0.55, 0.18], power: 2.5e5 * width / 1000, range: 2200, dir: [face.nx, -0.3, face.nz], cone: -0.1, state: on, hero: -1 });
  }

  // A job's board (boards): its posts, its ticker, its ad over it (the die
  // of a job's own ad, a big square screen, its name as the caption), its
  // lab under it
  function jobBoard({ st, face, along, width, posts, tickY, dieY, podY, top }) {
    const steel = [0.05, 0.05, 0.055];
    for (const p of posts) {
      const [px, pz] = onFace(face, p, 10), [psx, psz] = sizeOn(face, 40, 40);
      box(KIND.SOLID, px, 0, pz, psx, top, psz, 0, ...steel, 0.3);
    }
    // (on one post: an arm along its top, from the post)
    if (posts.length === 1) {
      const [ax, az] = onFace(face, along, 10), [asx, asz] = sizeOn(face, 30, width + 80);
      box(KIND.SOLID, ax, top - 10, az, asx, 30, asz, 0, ...steel, 0.3);
    }
    drawTicker(face, along, tickY, width, st.ticker);
    if (dieY !== null) {
      const [x, z] = onFace(face, along, 30), [sx, sz] = sizeOn(face, 16, DIE);
      const on = state({ type: 'power', delay: waveDelay(z, x) + 0.5 });
      const offset = box(KIND.SCREEN, x, dieY, z, sx, DIE, sz, on, 0.85, 0.95, 1, adProgram(st.screen));
      if (offset >= 0) words.push({ offset, word: { text: st.caption ?? st.screen, vertical: false } });
      const [bx, bz] = onFace(face, along, 24), [fsx, fsz] = sizeOn(face, 20, DIE + 60);
      box(KIND.SOLID, bx, dieY - 30, bz, fsx, DIE + 60, fsz, 0, 0.03, 0.03, 0.035, 0.3);
      const [lx, lz] = onFace(face, along, 320);
      if (!quiet) lights.push({ pos: [lx, dieY + DIE / 2, lz], color: [0.6, 0.85, 1], power: 5e5 * DIE / 1000, range: 3600, dir: [face.nx, -0.3, face.nz], cone: -0.1, state: on, hero: -1 });
    }
    if (podY !== null) labPod(face, along, podY, 'racks', null, true);
  }

  // A lab behind glass sticking out of a face, about at (along, y), within
  // limits (nearSpot; none: there): racks of blinking LEDs, a climatic
  // chamber and a scope (kind 'racks'), or benches with their monitors
  // ('bench'); its back wall lit, LAB over it. must: its room is taken already
  function labPod(face, along, y, kind, limits = null, must = false) {
    const [rsx, rsz] = sizeOn(face, POD_OUT + 10, POD_W + 20);
    const spotAt = (a, b) => { const [rx, rz] = onFace(face, a, (POD_OUT + 10) / 2); return { a, b, r: roomOf(rx, b, rz, rsx, POD_H + 130, rsz) }; };
    const spot = must ? spotAt(along, y) : nearSpot(along, y, POD_W + 20, POD_H + 130, limits, spotAt);
    if (spot.b < 0) return;
    onFront(spot.r, () => drawPod(face, spot.a, spot.b, kind), must);
  }
  function drawPod(face, a, y, kind) {
    const at = (off, along = a) => onFace(face, along, off);
    const size = (thick, wide) => sizeOn(face, thick, wide);
    const [cx, cz] = at(POD_OUT / 2);
    const on = state({ type: 'power', delay: waveDelay(cz, cx) + 0.3 });
    const steel = [0.05, 0.05, 0.055];
    const [sx, sz] = size(POD_OUT, POD_W);
    box(KIND.SOLID, cx, y, cz, sx, 18, sz, 0, 0.08, 0.08, 0.085, 0.3);             // its floor
    box(KIND.SOLID, cx, y + POD_H - 18, cz, sx, 18, sz, 0, ...steel, 0.3);         // its roof
    const [wx, wz] = at(5), [wsx, wsz] = size(6, POD_W - 20);
    box(KIND.GLOW, wx, y + 18, wz, wsx, POD_H - 36, wsz, on, 0.75, 0.88, 1, 0.3);  // its back wall, lit
    // its glass: the front, the two ends
    const [gx, gz] = at(POD_OUT - 4), [gsx, gsz] = size(6, POD_W);
    glassBox(gx, y + 18, gz, gsx, POD_H - 36, gsz, GLASS_COOL, 0.16, 140, 3, 0.05);
    for (const k of [-1, 1]) {
      const [ex, ez] = at(POD_OUT / 2, a + k * (POD_W / 2 - 3)), [esx, esz] = size(POD_OUT, 6);
      glassBox(ex, y + 18, ez, esx, POD_H - 36, esz, GLASS_COOL, 0.16, 140, 3, 0.05);
    }
    const [tx, tz] = at(POD_OUT - 2), [tsx, tsz] = size(6, POD_W);
    box(KIND.GLOW, tx, y + POD_H - 24, tz, tsx, 5, tsz, on, 0.3, 0.9, 1, 2.5);    // a lit strip along its roof's edge
    // a monitor: a small screen flicking through the ads (no caption: SURF)
    const monitor = (along, yy, w, hh) => {
      const [mx, mz] = at(POD_OUT * 0.45, along), [msx, msz] = size(8, w);
      box(KIND.SCREEN, mx, yy, mz, msx, hh, msz, on, 0.85, 0.95, 1, SURF);
    };
    const bench = (along, w) => {
      const [bx, bz] = at(POD_OUT * 0.45, along), [bsx, bsz] = size(90, w);
      box(KIND.SOLID, bx, y + 18, bz, bsx, 90, bsz, 0, 0.04, 0.04, 0.045, 0.3);
    };
    if (kind === 'bench') {
      for (const k of [-1, 1]) {
        bench(a + k * POD_W * 0.24, POD_W * 0.4);
        monitor(a + k * POD_W * 0.24 - 65, y + 125, 120, 85);
        monitor(a + k * POD_W * 0.24 + 70, y + 125, 120, 85);
      }
    } else {
      // racks along the back, their LEDs blinking; a climatic chamber, its
      // window lit; a bench and its scope
      for (let k = 0; k < 4; k++) {
        const ra = a - POD_W * 0.4 + k * 95;
        const [rx, rz] = at(50, ra), [rsx, rsz] = size(70, 80);
        box(KIND.SOLID, rx, y + 18, rz, rsx, 320, rsz, 0, 0.03, 0.03, 0.035, 0.4);
        for (let j = 0; j < 3; j++) {
          const blink = state({ type: 'blink', period: 0.4 + 0.3 * hash(k * 3.1 + j * 7.7), phase: hash(k + j * 5.3) });
          const [lx, lz] = at(87, ra - 25 + j * 25), [lsx, lsz] = size(3, 6);
          box(KIND.GLOW, lx, y + 60, lz, lsx, 240, lsz, blink, ...(j === 1 ? [1, 0.6, 0.2] : [0.3, 1, 0.5]), 3);
        }
      }
      const ca = a + POD_W * 0.08;
      const [kx, kz] = at(85, ca), [ksx, ksz] = size(150, 220);
      box(KIND.SOLID, kx, y + 18, kz, ksx, 300, ksz, 0, 0.06, 0.06, 0.065, 0.3);
      const [nx, nz] = at(161, ca), [nsx, nsz] = size(3, 110);
      box(KIND.GLOW, nx, y + 140, nz, nsx, 100, nsz, on, 1, 0.45, 0.15, 1.2);
      bench(a + POD_W * 0.33, POD_W * 0.28);
      monitor(a + POD_W * 0.33, y + 125, 140, 95);
    }
    // LAB over it, a lightbox
    const word = 'LAB', width = 260, height = width * aspect(word, false);
    const [lx, lz] = at(POD_OUT - 10), [lsx, lsz] = size(12, width), [px, pz] = at(POD_OUT + 160);
    sign(lx, y + POD_H + 14, lz, lsx, height, lsz, word, false, neon[4], -6,
      [px, y + POD_H, pz], [face.nx, -0.2, face.nz], -0.15, 1.2e5, { fixed: true }, on);
    const [ox, oz] = at(POD_OUT + 200);
    if (!quiet) lights.push({ pos: [ox, y + POD_H * 0.6, oz], color: [0.75, 0.88, 1], power: 2e5, range: 1600, dir: [face.nx, -0.2, face.nz], cone: -0.2, state: on, hero: -1 });
  }

  // ------------------------------------------------------------ fronts

  // The look of a building's fronts (shaders.js building): style
  //   0 a grid of windows   1 bands of glass   2 slits
  //   3 lit vertical strips 4 windows lit in neon colours   5 small dense windows
  //   6 a glass tower: all glass, mirroring the sky
  // floorH, colW: the size of a floor and of a window column; lit: the
  // share of lit windows; warmth: 0 warm (homes) .. 1 cool (offices).
  function facade() {
    const r = rand();
    let f;
    if (r < 0.25) f = { style: 0, floorH: between(105, 122), colW: between(70, 100), lit: between(0.22, 0.5), grey: between(0.05, 0.085), tint: [0.96, 0.98, 1.04], warmth: between(0.5, 1) };
    else if (r < 0.43) f = { style: 0, floorH: between(88, 100), colW: between(58, 80), lit: between(0.1, 0.28), grey: between(0.06, 0.1), tint: [1.05, 1.0, 0.94], warmth: between(0, 0.35) };
    else if (r < 0.55) f = { style: 1, floorH: between(100, 115), colW: between(40, 52), lit: between(0.08, 0.24), grey: between(0.025, 0.045), tint: [0.95, 0.98, 1.06], warmth: between(0.5, 1) };
    else if (r < 0.61) f = { style: 2, floorH: between(130, 160), colW: between(100, 160), lit: between(0.03, 0.1), grey: between(0.05, 0.08), tint: [1, 1, 1], warmth: between(0.3, 1) };
    else if (r < 0.68) f = { style: 3, floorH: between(110, 130), colW: between(120, 220), lit: between(0.1, 0.3), grey: between(0.03, 0.05), tint: [0.95, 0.97, 1.05], warmth: between(0.6, 1) };
    else if (r < 0.76) f = { style: 4, floorH: between(95, 115), colW: between(60, 90), lit: between(0.15, 0.35), grey: between(0.04, 0.07), tint: [1, 0.97, 1.03], warmth: rand() };
    else if (r < 0.87) f = { style: 5, floorH: between(70, 82), colW: between(42, 56), lit: between(0.15, 0.35), grey: between(0.07, 0.1), tint: [1.04, 1, 0.96], warmth: between(0, 0.5) };
    else f = { style: 6, floorH: between(95, 112), colW: between(110, 170), lit: between(0.12, 0.3), grey: between(0.018, 0.03), tint: [0.8, 1.0, 1.1], warmth: between(0.6, 1) };
    f.color = f.tint.map((t) => f.grey * t);
    f.seed = rand() * 1000;
    return f;
  }

  // One box of a building, with its fronts. code: which of its faces has
  // shop windows on its ground floor (shaders.js building): 0 none, 1 the
  // one looking to -x, 2 +x, 3 -z, 4 +z.
  // The building's place (format.js HOME_GRID): its first box's middle, for
  // all its boxes (the same f).
  function mass(x, y, z, w, h, d, f, code = 0) {
    f.home ??= [x, z].map((v) => Math.round(v / HOME_GRID) * HOME_GRID);
    const [hx, hz] = [f.home[0] - x, f.home[1] - z].map((v) => 2 * (HOME_ZERO + Math.max(-HOME_ZERO, Math.min(HOME_ZERO, Math.round(v / HOME_GRID)))));
    box(KIND.BUILDING, x, y, z, w, h, d, f.seed, f.color[0], f.color[1], f.color[2], f.style + 8 * code, f.floorH, f.colW, f.lit + hx, f.warmth + hz);
    if (!quiet) footprints.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, y0: y, top: y + h });
  }

  // ------------------------------------------------------------ buildings

  // The street whose fronts are being built (the main street, the avenue):
  // its middle S.c, its fronts at S.c ± S.front. The helpers that dress a
  // front (balconies, fins, sky streets) put things on its fronts.
  let S = MAIN;
  // the face of the front on side `side` (-1, 1) of the street S
  const frontFace = (side) => ({ nx: -side, nz: 0, at: S.c + side * S.front });

  // A building: x, z the middle of its footprint, w its size along x, d
  // along z, h its height. front: it lines the street S (balconies...);
  // its front on the street goes at least minFront high. code: its shop
  // face (mass). plain: far away, one block (the city fading in the haze).
  // shaped: may be other than a box. open: open on pillars (at `level`).
  // Returns the height of its roof and of its front on the street (a
  // setback can make it lower), and whether it is a simple block
  // (passageways can join it).
  function building(x, z, w, d, h, { front = false, minFront = 0, plain = false, open = false, level = null, code = 0, shaped: mayShape = true, terrace = false, flat = false } = {}) {
    const f = facade();
    const side = Math.sign(x - S.c);
    if (front) code = side < 0 ? 2 : 1;
    if (plain) {
      mass(x, 0, z, w, h, d, f, code);
      box(KIND.SOLID, x, h, z, w, 24, d, 0, 0.06, 0.06, 0.06, 0.05);
      if (h > 2500 && chance(0.2)) crown(x, h, z, w, d);
      return { top: h, frontTop: h, block: true };
    }
    // rare (or asked for: open): open on pillars between two levels, a
    // little street inside
    if (open || (minFront === 0 && Math.min(w, d) > 1000 && h > 2800 && chance(front ? 0.06 : 0.035) && !flat)) {
      hollows++;
      return hollow(x, z, w, d, Math.max(h, 4400 + rand() * 1200), f, code, level);
    }
    // many aren't a box: crosses, L shapes, twin towers, stacks (not on a
    // street's front: its face stays straight, for the signs)
    if (!front && !code && mayShape && !flat && Math.min(w, d) > 700 && chance(0.45)) return shaped(x, z, w, d, h, f);
    // setbacks: a tall building narrows as it rises, in 1 to 3 tiers
    let tiers = [[x, z, w, d, 0, h]];
    // (flat: a roof at its full height, its front straight up: a sky deck's)
    if (h > 2400 && chance(0.75) && !flat) {
      const h1 = Math.max(h * between(0.4, 0.7), minFront);
      if (h - h1 > 500) {
        const shrink = between(0.12, 0.3);
        const w2 = w * (1 - shrink), d2 = d * (1 - shrink);
        // the upper part keeps its front on the street, mostly
        const x2 = x + (front && chance(0.6) ? -side * (w - w2) / 2 : (chance(0.5) ? 0 : (w - w2) / 2 * (chance(0.5) ? 1 : -1)));
        tiers = [[x, z, w, d, 0, h1], [x2, z, w2, d2, h1, h - h1]];
        if (h > 5500 && chance(0.7)) {
          const h2 = (h - h1) * between(0.45, 0.75);
          tiers[1][5] = h2;
          tiers.push([x2, z, w2 * between(0.45, 0.7), d2 * between(0.45, 0.7), h1 + h2, h - h1 - h2]);
        }
      }
    }
    // the front on the street: as high as the tiers that keep it (their
    // face on the street), up to a sky lobby (below: signs stay under it)
    let frontTop = front ? 0 : tiers[0][5];
    for (const [tx, , tw, , y0, th] of tiers) {
      if (front && Math.abs(Math.abs(tx - side * tw / 2 - S.c) - S.front) < 2 && y0 <= frontTop + 1) frontTop = y0 + th;
    }
    for (let i = 0; i < tiers.length; i++) {
      const [tx, tz, tw, td, y0, th] = tiers[i];
      // now and then a sky lobby: a floor cut open through the tower, lit
      // (not in one that carries a panel's sign: it would cut under the sign)
      if (minFront === 0 && th > 2600 && Math.min(tw, td) > 500 && chance(front ? 0.3 : 0.12)) {
        const gapY = y0 + th * between(0.3, 0.7), gapH = between(240, 340);
        mass(tx, y0, tz, tw, gapY - y0, td, f, code);
        skyLobby(tx, gapY, tz, tw, td, gapH, front);
        mass(tx, gapY + gapH, tz, tw, y0 + th - gapY - gapH, td, f, code);
        if (gapY < frontTop && y0 < frontTop) frontTop = gapY;
      } else {
        mass(tx, y0, tz, tw, th, td, f, code);
      }
      if (y0 > 0) {
        // the ledge where a tier steps back; often a terrace on it
        box(KIND.SOLID, tx, y0 - 10, tz, tw + 30, 10, td + 30, 0, f.grey * 1.3, f.grey * 1.3, f.grey * 1.3, 0.1);
        const [lx, lz, lw, ld] = tiers[i - 1];
        if (chance(front ? 0.6 : 0.25)) place([lx, lz, lw, ld], [tx, tz, tw, td], y0, front);
      }
    }
    const [rx, rz, rw, rd, ry, rh] = tiers[tiers.length - 1];
    if (terrace) { roofTerrace(rx, ry + rh, rz, rw, rd); terraced.push({ x: rx, z: rz, w: rw, d: rd, top: ry + rh }); }
    else roof(rx, ry + rh, rz, rw, rd, h, front);

    if (front) {
      const lowFront = Math.min(tiers[0][5], frontTop);
      if ((f.style === 0 || f.style === 5 || chance(0.25)) && chance(0.55)) balconies(side, z, d, lowFront, f);
      else if (f.style !== 6 && chance(0.25)) fins(side, z, d, lowFront, f);
      if (chance(0.06)) fireEscape(S.c + side * S.front, z + between(-0.25, 0.25) * d, -side, Math.min(lowFront, 3600));
    } else if (!code) {
      if (h > 4000 && chance(0.1)) {
        // a screen on a far tower, toward the camera's end of the city (+z)
        const sw = Math.min(w * 0.8, between(900, 1800));
        screenOn({ nx: 0, nz: 1, at: z + d / 2 }, x, between(2500, h * 0.8), sw, sw * between(0.5, 0.7));
      }
      outsideExtras(x, z, w, d, tiers[0][5]);
    }
    return { top: ry + rh, frontTop, block: tiers.length === 1 };
  }

  // On a building off the main street, on its face toward the main street
  // or toward the camera (+z): now and then a glass elevator, an iron
  // stair, a screen.
  function outsideExtras(x, z, w, d, top) {
    const side = Math.sign(x);
    const towardStreet = chance(0.5);
    const fx = towardStreet ? x - side * w / 2 : x + between(-0.3, 0.3) * w;
    const fz = towardStreet ? z + between(-0.3, 0.3) * d : z + d / 2;
    const [nx, nz] = towardStreet ? [-side, 0] : [0, 1];
    if (top > 2400 && chance(0.06)) {
      const [lo, hi] = towardStreet ? [z - d / 2 + 80, z + d / 2 - 80] : [x - w / 2 + 80, x + w / 2 - 80];
      const along = towardStreet ? fz : fx;
      elevator(slides(along, lo, hi, 120).map((a) => (towardStreet ? [fx, a] : [a, fz])), nx, nz, top);
    } else if (chance(0.035)) fireEscape(fx, fz, nx, Math.min(top, 3600), nz);
    if (towardStreet && Math.abs(x) < 16000 && top > 1600 && chance(0.16)) {
      const big = chance(0.4);
      const sw = big ? Math.min(d * 0.8, between(900, 1800)) : between(260, 600);
      const sh = big ? sw * between(0.5, 0.7) : sw * (chance(0.5) ? between(1.6, 3) : between(0.6, 1));
      if (top - sh - 200 > 500) screenOn({ nx: -side, nz: 0, at: x - side * w / 2 }, z, between(500, top - sh - 200), sw, sh,
        { lo: z - d / 2 + sw / 2 + 40, hi: z + d / 2 - sw / 2 - 40, y0: 500, y1: top - sh - 200 });
    }
  }

  // A glass elevator on a face (at fx, fz; its outward normal nx, nz): the
  // shaft, a glass tube on a frame; its lit cab going up and down
  // (shaders.js SCENE_VS: a mover along y, there and back).
  // (at: [[fx, fz]...], places on the face to try in order: the first free)
  function elevator(at, nx, nz, top) {
    const s = 80, y0 = 150, run = top - y0 - 260;
    if (run < 800) return;
    const spots = at.map(([fx, fz]) => ({ fx, fz, r: roomOf(fx + nx * 48, y0, fz + nz * 48, nx ? 96 : s + 20, top - y0 + 60, nx ? s + 20 : 96) }));
    const { fx, fz, r } = firstFree(spots) ?? spots[0];
    const x = fx + nx * (s / 2 + 4), z = fz + nz * (s / 2 + 4);
    onFront(r, () => {
      glassBox(x, y0, z, s, top - y0, s, GLASS_PALE, 0.14, 220, 3, 0.05);
      box(KIND.SOLID, x, top, z, s + 20, 30, s + 20, 0, 0.05, 0.05, 0.055, 0.3);
      box(KIND.GLOW, x, top + 30, z, 12, 12, 12, power(z), ...WARM, 6);
      const speed = between(160, 320);
      for (let i = 0; i < (run > 2500 ? 2 : 1); i++) {
        box(KIND.MOVER, x, y0 + 20, z, s - 24, 100, s - 24, 0, ...WARM, 2.2, 2, speed * between(0.8, 1.2), run, rand() * 2 * run);
      }
    });
  }

  // An iron stair up a face (at fx, fz; outward normal nx, nz): a landing
  // every two floors, its railing, flights of steps going one way then
  // the other, a lamp here and there.
  function fireEscape(fx, fz, nx, top, nz = 0) {
    const out = 110, run = 320, rise = 240;
    const iron = [0.05, 0.045, 0.045];
    const at = (o, t) => (nx ? [fx + nx * o, fz + t] : [fx + t, fz + nz * o]);
    const size = (o, t) => (nx ? [o, t] : [t, o]);
    const part = (o, t, y, so, st, sy, c = iron, kind = KIND.SOLID, strength = 0.3) => {
      const [px, pz] = at(o, t), [sx, sz] = size(so, st);
      box(kind, px, y, pz, sx, sy, sz, 0, ...c, strength);
    };
    // (its room: from the wall out, its landings' length, up to its last flight)
    const flights = Math.max(0, Math.min(14, Math.ceil((top - 200 - 300) / rise)));
    const [rx, rz] = at(out / 2, 0), [rsx, rsz] = size(out, run + 120);
    onFront(roomOf(rx, 290, rz, rsx, flights * rise + 60, rsz), () => {
    for (let k = 0, y = 300; y < top - 200 && k < 14; k++, y += rise) {
      part(out / 2, 0, y - 10, out, run + 120, 10);
      part(out - 2, 0, y, 4, run + 120, 40);
      const dir = k % 2 ? 1 : -1;
      for (let i = 0; i < 6; i++) part(out * 0.28, dir * (run / 2 - (i + 0.5) * run / 6), y + (i + 1) * rise / 6 - 8, out * 0.5, run / 6, 8);
      if (chance(0.15)) part(4, dir * run / 2, y + 150, 8, 14, 14, WARM, KIND.GLOW, 4);
    }
    });
  }

  // A building that isn't a box: a cross (its corners cut), an L (a tall
  // wing and a low one with a terrace), twin towers on a podium joined by
  // bridges, or blocks stacked askew.
  function shaped(x, z, w, d, h, f) {
    const code = 0;
    const r = rand();
    const parapet = (px, py, pz, pw, pd) => box(KIND.SOLID, px, py, pz, pw, 24, pd, 0, 0.06, 0.06, 0.06, 0.05);
    if (r < 0.28) {
      const k = between(0.6, 0.8);
      mass(x, 0, z, w, h, d * k, f, code);
      mass(x, 0, z, w * k, h, d, f, code);
      parapet(x, h, z, w, d * k);
      roof(x, h, z, w * k, d, h, false);
    } else if (r < 0.52) {
      const sz = chance(0.5) ? 1 : -1, sx = chance(0.5) ? 1 : -1;
      const d1 = d * between(0.45, 0.6), d2 = d - d1;
      const w2 = w * between(0.5, 0.8), h2 = h * between(0.3, 0.6);
      const zt = z + sz * (d - d1) / 2, zl = z - sz * (d - d2) / 2, xl = x + sx * (w - w2) / 2;
      mass(x, 0, zt, w, h, d1, f, code);
      roof(x, h, zt, w, d1, h, false);
      mass(xl, 0, zl, w2, h2, d2, f, code);
      parapet(xl, h2, zl, w2, d2);
      if (chance(0.6)) place([xl, zl, w2, d2], null, h2 + 24, false);
    } else if (r < 0.76) {
      const ph = between(300, 900);
      mass(x, 0, z, w, ph, d, f, code);
      parapet(x, ph, z, w, d);
      const alongZ = d >= w;
      const tw = alongZ ? w * between(0.6, 0.9) : w * between(0.3, 0.4);
      const td = alongZ ? d * between(0.3, 0.4) : d * between(0.6, 0.9);
      const off = (alongZ ? d / 2 - td / 2 : w / 2 - tw / 2) - between(0, 60);
      const hs = [h, h * between(0.7, 1)];
      [-1, 1].forEach((k, i) => {
        const tx = alongZ ? x : x + k * off, tz = alongZ ? z + k * off : z;
        mass(tx, ph, tz, tw, hs[i] - ph, td, f, code);
        roof(tx, hs[i], tz, tw, td, hs[i], false);
      });
      // bridges between the two, at a few heights
      const span = 2 * off - (alongZ ? td : tw);
      const low = Math.min(...hs) - 300;
      for (let i = 0, n = 1 + Math.floor(rand() * 3); i < n && low > ph + 500; i++) {
        const y = between(ph + 400, low);
        const bh = between(110, 200), bw = (alongZ ? tw : td) * between(0.25, 0.45);
        const [bx, bz, sx, sz] = alongZ ? [x, z, bw, span] : [x, z, span, bw];
        if (chance(0.5)) {
          box(KIND.SOLID, bx, y, bz, sx, 14, sz, 0, 0.05, 0.05, 0.055, 0.4);
          box(KIND.GLOW, bx, y + bh - 12, bz, alongZ ? 6 : sx - 20, 4, alongZ ? sz - 20 : 6, power(z), ...WARM, 2.5);
          glassBox(bx, y, bz, sx, bh, sz, GLASS_COOL, 0.18, 110, 3, 0.06);
        } else {
          const g = facade();
          g.style = 1;
          mass(bx, y, bz, sx, bh, sz, g, code);
        }
      }
    } else {
      // stacked: each block shifted, some turned; terraces where one steps in
      const n = 3 + Math.floor(rand() * 3);
      let y = 0, prev = null;
      for (let i = 0; i < n; i++) {
        const bh = i === n - 1 ? h - y : (h / n) * between(0.7, 1.3);
        if (bh < 200) break;
        const bw = w * between(0.6, 1), bd = d * between(0.6, 1);
        const bx = x + between(-1, 1) * (w - bw) / 2, bz = z + between(-1, 1) * (d - bd) / 2;
        mass(bx, y, bz, bw, bh, bd, f, code);
        if (prev) {
          box(KIND.SOLID, bx, y - 10, bz, bw + 20, 10, bd + 20, 0, f.grey * 1.3, f.grey * 1.3, f.grey * 1.3, 0.1);
          if (chance(0.35)) place(prev, [bx, bz, bw, bd], y, false);
        }
        prev = [bx, bz, bw, bd];
        y += bh;
      }
      roof(prev[0], y, prev[1], prev[2], prev[3], h, false);
    }
    outsideExtras(x, z, w, d, h * 0.5);
    return { top: h, frontTop: 0, block: false };
  }

  // Rare: a building open between two levels, its upper part on pillars.
  // In the open level, on its floor, a little street: houses and shops
  // lit along a lane, lamps, a sign or two, strings of lights.
  function hollow(x, z, w, d, h, f, code, level = null) {
    const v0 = level ? level.v0 : between(1200, 2200), vh = level ? level.vh : between(1300, 1800);
    h = Math.max(h, v0 + vh + 1200);
    const top = v0 + vh;
    mass(x, 0, z, w, v0, d, f, code);
    box(KIND.SOLID, x, v0, z, w, 24, d, 0, 0.06, 0.06, 0.065, 0.6);   // the open level's floor, its paving
    // the upper part, its underside lit by strips
    mass(x, top, z, w, h - top, d, f, code);
    box(KIND.SOLID, x, top - 40, z, w + 30, 40, d + 30, 0, 0.04, 0.04, 0.045, 0.2);
    const st = power(z);
    const alongZ = d >= w;
    for (let k = -1; k <= 1; k++) {
      const [lx, lz] = alongZ ? [x + k * w * 0.3, z] : [x, z + k * d * 0.3];
      box(KIND.GLOW, lx, top - 48, lz, alongZ ? 8 : w * 0.9, 6, alongZ ? d * 0.9 : 8, st, 0.8, 0.9, 1, 3);
    }
    // pillars round the edge
    for (let t = -0.5; t <= 0.5001; t += 1 / Math.max(2, Math.round(w / 500))) {
      for (const k of [-1, 1]) box(KIND.SOLID, x + t * (w - 100), v0, z + k * (d / 2 - 50), 90, vh, 90, 0, 0.05, 0.05, 0.055, 0.3);
    }
    for (let t = -0.5; t <= 0.5001; t += 1 / Math.max(2, Math.round(d / 500))) {
      for (const k of [-1, 1]) box(KIND.SOLID, x + k * (w / 2 - 50), v0, z + t * (d - 100), 90, vh, 90, 0, 0.05, 0.05, 0.055, 0.3);
    }
    // the lane down the middle, lamps along it, houses and shops each side
    const L = (alongZ ? d : w) - 260, across = (alongZ ? w : d) / 2 - 140;
    const lane = 70;
    const put = (a, c, y, sa, sc, sy) => (alongZ ? [x + c, y, z + a, sc, sy, sa] : [x + a, y, z + c, sa, sy, sc]);
    for (let a = -L / 2; a < L / 2; a += 320) {
      for (const k of [-1, 1]) {
        const [px, py, pz] = put(a, k * (lane - 10), v0 + 24);
        box(KIND.SOLID, px, py, pz, 8, 150, 8, 0, 0.05, 0.05, 0.05, 0.3);
        box(KIND.GLOW, px, py + 150, pz, 16, 8, 16, st, ...WARM, 7);
      }
    }
    for (const k of [-1, 1]) {
      for (let a = -L / 2; a < L / 2 - 150;) {
        const len = between(150, 360);
        if (a + len > L / 2) break;
        const deep = (across - lane) * between(0.5, 0.95);
        const hh = between(180, Math.min(650, vh - 250));
        const g = facade();
        if (g.style === 6 || g.style === 3) g.style = 5;
        g.lit = between(0.6, 0.95);
        const [hx, hy, hz, sx, sy, sz] = put(a + len / 2, k * (lane + deep / 2), v0 + 24, len - between(10, 40), deep, hh);
        mass(hx, hy, hz, sx, sy, sz, g, 0);
        // its shop front on the lane, lit
        if (chance(0.7)) {
          const c = chance(0.5) ? [1, 0.8, 0.55] : pick(neon);
          const [gx, gy, gz, gsx, gsy, gsz] = put(a + len / 2, k * (lane + 3), v0 + 34, len * 0.7, 6, 110);
          box(KIND.GLOW, gx, gy, gz, gsx, gsy, gsz, st, ...c, between(0.8, 1.6));
        }
        a += len;
      }
    }
    // strings of lights over the lane
    for (let a = -L / 2 + 200; a < L / 2; a += between(300, 600)) {
      const [sx, sy, sz, ssx, ssy, ssz] = put(a, 0, v0 + 24 + between(260, 360), 3, lane * 2 + 40, 3);
      box(KIND.GLOW, sx, sy, sz, ssx, ssy, ssz, st, ...WARM, 2.2);
    }
    // lanterns hanging over it, at all heights, warm and neon
    for (let a = -L / 2 + 80; a < L / 2; a += between(110, 220)) {
      const c = chance(0.6) ? WARM : pick(neon);
      const hang = between(250, vh - 250);
      const [lx, ly, lz] = put(a, between(-1, 1) * (across - 60), v0 + 24 + hang);
      box(KIND.SOLID, lx, ly + 34, lz, 3, top - 40 - ly - 34, 3, 0, 0.03, 0.03, 0.03, 0.1);
      box(KIND.GLOW, lx, ly, lz, 26, 34, 26, st, ...c, between(3, 6));
    }
    // signs hanging from its ceiling, near its edges
    for (let i = 0; i < 2 + Math.floor(rand() * 3); i++) {
      const word = pick(VERTICAL);
      const out = between(90, 140), hs = Math.min(out * aspect(word, true), vh * 0.45);
      const k = chance(0.5) ? 1 : -1;
      const [sx, , sz] = put(between(-0.4, 0.4) * L, k * (across - 30), 0);
      const facesZ = !alongZ;   // its faces seen from outside, across its edge
      sign(sx, top - 50 - hs, sz, facesZ ? out : 16, hs, facesZ ? 16 : out, word, true, pick(neon), between(5, 10),
        [sx, top - 50 - hs / 2, sz], [0, 0, 0], -2, 1.2e5 * (hs / 600));
    }
    for (let i = 0; i < 2; i++) {
      const [lx, ly, lz] = put((i - 0.5) * L * 0.5, 0, v0 + vh * 0.6);
      lights.push({ pos: [lx, ly, lz], color: WARM, power: 2.2e5, range: 1500, dir: [0, 0, 0], cone: -2, state: st, hero: -1 });
    }
    roof(x, h, z, w, d, h, code > 0);
    return { top: h, frontTop: v0, block: false, open: [v0, top] };
  }

  // A sky lobby: between y and y + gh, the tower is open all round. In it,
  // a lit core behind glass, pillars at the corners, strip lights under the
  // floor above, a lit railing round the edge.
  function skyLobby(x, y, z, w, d, gh, front) {
    const st = power(z);
    const c = chance(0.6) ? WARM : chance(0.5) ? [0.75, 0.9, 1] : pick(neon);
    const cw = w * between(0.45, 0.65), cd = d * between(0.45, 0.65);
    box(KIND.GLOW, x, y, z, cw, gh - 20, cd, st, ...c, between(0.35, 0.6));
    glassBox(x, y, z, cw + 80, gh - 10, cd + 80, GLASS_PALE, 0.2, between(80, 120), 4, 0.04);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) box(KIND.SOLID, x + sx * (w / 2 - 40), y, z + sz * (d / 2 - 40), 50, gh, 50, 0, 0.05, 0.05, 0.055, 0.2);
    }
    box(KIND.GLOW, x, y + gh - 8, z, w - 140, 4, 10, st, ...c, 3);
    box(KIND.GLOW, x, y + gh - 8, z, 10, 4, d - 140, st, ...c, 3);
    const rail = chance(0.5) ? pick(neon) : [0.85, 0.92, 1];
    box(KIND.GLOW, x, y + 60, z + d / 2 - 12, w - 24, 4, 4, st, ...rail, 3);
    box(KIND.GLOW, x, y + 60, z - d / 2 + 12, w - 24, 4, 4, st, ...rail, 3);
    box(KIND.GLOW, x + w / 2 - 12, y + 60, z, 4, 4, d - 24, st, ...rail, 3);
    box(KIND.GLOW, x - w / 2 + 12, y + 60, z, 4, 4, d - 24, st, ...rail, 3);
    if (front) lights.push({ pos: [x, y + gh * 0.6, z], color: c, power: 2e5, range: 1600, dir: [0, 0, 0], cone: -2, state: st, hero: -1 });
  }

  // Balconies on a front on the main street: stacks of them, one per floor
  // or every other floor, over a window or two (on the windows' grid,
  // shaders.js building), each with its railing (glass or a bar).
  function balconies(side, z, d, top, f) {
    const { colW, floorH } = f;
    // the front's columns: u = -side * z along it (shaders.js building)
    const u0 = Math.min(-side * (z - d / 2), -side * (z + d / 2)), u1 = Math.max(-side * (z - d / 2), -side * (z + d / 2));
    const c0 = Math.ceil(u0 / colW) + 1, c1 = Math.floor(u1 / colW) - 3;
    if (c1 < c0) return;
    const stacks = 1 + Math.floor(rand() * 3 * detail);
    const glassRail = chance(0.45);
    const wide = chance(0.4) ? 2 : 1;
    const out = between(70, 110);
    for (let s = 0; s < stacks; s++) {
      const c = c0 + Math.floor(rand() * (c1 - c0 + 1));
      const zc = -side * (c + wide / 2) * colW;
      const bw = colW * (wide === 2 ? 1.9 : 0.92);
      const every = chance(0.5) ? 1 : 2;
      const j0 = Math.ceil(450 / floorH);
      const j1 = Math.min(Math.floor((top - 200) / floorH), j0 + 40);
      for (let j = j0 + Math.floor(rand() * every); j <= j1; j += every) {
        if (chance(0.12)) continue;  // one missing here and there
        const y = j * floorH;
        const lamp = chance(0.08);
        const fx = S.c + side * (S.front - out / 2);
        laterOn('balcony', { r: roomOf(fx, y - 16, zc, out, 60, bw), draw: () => {
          box(KIND.SOLID, fx, y - 12, zc, out, 12, bw, 0, 0.065, 0.065, 0.07, 0.2);
          if (glassRail) glassBox(S.c + side * (S.front - out + 3), y, zc, 6, 44, bw, GLASS_PALE, 0.22, 1000, 2);
          else box(KIND.SOLID, S.c + side * (S.front - out + 2), y, zc, 4, 44, bw, 0, 0.035, 0.035, 0.04, 0.3);
          if (lamp) box(KIND.GLOW, fx, y - 16, zc, out * 0.5, 4, 22, 0, ...WARM, 2.5);
        } });
      }
    }
  }

  // vertical fins up a front, on the lines between its window columns
  function fins(side, z, d, top, f) {
    let step = f.colW * (chance(0.5) ? 1 : 2);
    if (step < 120) step = f.colW * Math.ceil(120 / f.colW);
    const out = between(25, 60);
    const u0 = Math.min(-side * (z - d / 2), -side * (z + d / 2)) + 30, u1 = Math.max(-side * (z - d / 2), -side * (z + d / 2)) - 30;
    const c = f.color.map((v) => v * 1.3);
    for (let k = Math.ceil(u0 / step); k * step <= u1; k++) {
      const fx = S.c + side * (S.front - out / 2), fz = -side * k * step;
      laterOn('fin', { r: roomOf(fx, 240, fz, out, top - 260, 12), draw: (r) => box(KIND.SOLID, fx, r.y0, fz, out, r.y1 - r.y0, 12, 0, ...c, 0.15) });
    }
  }

  // ------------------------------------------------------------ places to be

  // somewhere on a rectangle (lo: x, z, w, d) for something of w x d, not
  // on the rectangle `up` (the tier above, or null); null if none found
  function placeIn(lo, up, w, d) {
    const [lx, lz, lw, ld] = lo;
    if (w > lw - 60 || d > ld - 60) return null;
    for (let k = 0; k < 10; k++) {
      const x = lx + between(-1, 1) * (lw - w - 60) / 2;
      const z = lz + between(-1, 1) * (ld - d - 60) / 2;
      if (up) {
        const [ux, uz, uw, ud] = up;
        if (Math.abs(x - ux) < (uw + w) / 2 + 30 && Math.abs(z - uz) < (ud + d) / 2 + 30) continue;
      }
      return [x, z];
    }
    return null;
  }

  // A place to be, at height y on a terrace (a tier's ledge) or a roof
  // (lo: x, z, w, d; up: what rises from it, or null): a lit railing,
  // strings of lights, planters and trees, sometimes a pool lit from
  // inside or a glass pavilion, lit.
  function place(lo, up, y, front) {
    const [lx, lz, lw, ld] = lo;
    const st = power(lz);
    const rail = chance(0.5) ? pick(neon) : [0.9, 0.95, 1];
    box(KIND.GLOW, lx, y + 70, lz + ld / 2 - 8, lw - 16, 4, 4, st, ...rail, 2.5);
    box(KIND.GLOW, lx, y + 70, lz - ld / 2 + 8, lw - 16, 4, 4, st, ...rail, 2.5);
    box(KIND.GLOW, lx + lw / 2 - 8, y + 70, lz, 4, 4, ld - 16, st, ...rail, 2.5);
    box(KIND.GLOW, lx - lw / 2 + 8, y + 70, lz, 4, 4, ld - 16, st, ...rail, 2.5);
    const strings = 1 + Math.floor(rand() * 3 * detail);
    for (let i = 0; i < strings; i++) {
      const len = between(0.3, 0.7) * (chance(0.5) ? lw : ld);
      const alongX = len <= lw - 80 && (len > ld - 80 || chance(0.5));
      const at = alongX ? placeIn(lo, up, len, 8) : placeIn(lo, up, 8, len);
      if (at) box(KIND.GLOW, at[0], y + between(170, 220), at[1], alongX ? len : 3, 3, alongX ? 3 : len, st, ...WARM, 2.2);
    }
    const plants = Math.floor(between(2, 7) * detail);
    for (let i = 0; i < plants; i++) {
      const s = between(40, 90);
      const at = placeIn(lo, up, s, s);
      if (!at) continue;
      if (chance(0.4)) {  // a tree
        box(KIND.SOLID, at[0], y, at[1], 14, 90, 14, 0, 0.04, 0.03, 0.02, 0.05);
        box(KIND.SOLID, at[0], y + 70, at[1], s * 1.4, between(70, 110), s * 1.4, 0, 0.012, 0.035, 0.018, 0.05);
      } else {
        box(KIND.SOLID, at[0], y, at[1], s, between(25, 50), s, 0, 0.02, 0.045, 0.025, 0.05);
      }
    }
    if (chance(0.25)) {  // a pool
      const pw = between(160, 300), pd = between(250, 480);
      const at = placeIn(lo, up, pw + 40, pd + 40);
      if (at) {
        box(KIND.SOLID, at[0], y, at[1], pw + 40, 14, pd + 40, 0, 0.12, 0.12, 0.13, 0.3);
        box(KIND.GLOW, at[0], y + 2, at[1], pw, 13, pd, st, 0.12, 0.65, 1, 1.1);
      }
    }
    if (chance(0.35)) {  // a glass pavilion
      const gw = between(220, 420), gd = between(220, 420), gh = between(190, 260);
      const at = placeIn(lo, up, gw + 20, gd + 20);
      if (at) {
        box(KIND.SOLID, at[0], y + gh, at[1], gw + 20, 14, gd + 20, 0, 0.05, 0.05, 0.055, 0.3);
        box(KIND.GLOW, at[0], y + gh - 10, at[1], gw * 0.7, 6, gd * 0.7, st, ...WARM, 2);
        box(KIND.SOLID, at[0] - gw * 0.2, y, at[1], 60, 40, 60, 0, 0.06, 0.05, 0.04, 0.2);
        box(KIND.SOLID, at[0] + gw * 0.2, y, at[1] + gd * 0.15, 60, 40, 60, 0, 0.06, 0.05, 0.04, 0.2);
        glassBox(at[0], y, at[1], gw, gh, gd, GLASS_PALE, 0.15, between(60, 110), 3, 0.08);
      }
    }
    if (front) lights.push({ pos: [lx, y + 250, lz], color: WARM, power: 1.2e5, range: 1100, dir: [0, 0, 0], cone: -2, state: st, hero: -1 });
  }

  // A roof terrace (a stop with `roofs`, route.js), seen from above: a
  // pale deck, a glass balustrade all round, lit at its foot and along its
  // rail, a place to be on it (place: plants, strings of lights, maybe a
  // pool), a glass pavilion lit inside, lounge lamps.
  function roofTerrace(x, top, z, w, d) {
    const st = power(z, x);
    const y = top + 20;
    box(KIND.SOLID, x, top, z, w - 10, 20, d - 10, 0, 0.09, 0.085, 0.08, 0.35);
    const rail = chance(0.5) ? pick(neon) : [0.85, 0.93, 1];
    for (const [ex, ez, sx, sz] of [[0, d / 2 - 14, w - 20, 6], [0, -d / 2 + 14, w - 20, 6], [w / 2 - 14, 0, 6, d - 20], [-w / 2 + 14, 0, 6, d - 20]]) {
      glassBox(x + ex, y, z + ez, sx, 130, sz, GLASS_COOL, 0.22, 260, 3, 0.1);
      box(KIND.GLOW, x + ex, y + 130, z + ez, sx + 4, 4, sz + 4, st, ...rail, 2.8);
      box(KIND.GLOW, x + ex, y + 2, z + ez, sx, 3, sz + 8, st, ...rail, 1.4);
    }
    place([x, z, w - 60, d - 60], null, y, true);
    // the pavilion, in a corner
    const gw = Math.min(w * 0.35, 420), gd = Math.min(d * 0.35, 420);
    const px = x + (chance(0.5) ? 1 : -1) * (w / 2 - gw / 2 - 50), pz = z + (chance(0.5) ? 1 : -1) * (d / 2 - gd / 2 - 50);
    box(KIND.SOLID, px, y + 240, pz, gw + 24, 14, gd + 24, 0, 0.05, 0.05, 0.055, 0.3);
    box(KIND.GLOW, px, y, pz, gw * 0.8, 200, gd * 0.8, st, ...WARM, 0.35);
    glassBox(px, y, pz, gw, 240, gd, GLASS_PALE, 0.18, 80, 3, 0.1);
    // lounge lamps round the deck
    for (let i = 0; i < 6; i++) {
      const lx = x + between(-0.4, 0.4) * w, lz = z + between(-0.4, 0.4) * d;
      box(KIND.SOLID, lx, y, lz, 70, 30, 70, 0, 0.05, 0.045, 0.04, 0.2);
      box(KIND.GLOW, lx, y + 30, lz, 14, 40, 14, st, ...WARM, 3);
    }
  }

  // a helicopter pad on a roof: its edge lit amber, an H in white
  function helipad(x, y, z) {
    const s = between(300, 380);
    const st = power(z);
    box(KIND.SOLID, x, y, z, s, 12, s, 0, 0.07, 0.07, 0.075, 0.2);
    const amber = [1, 0.55, 0.15];
    box(KIND.GLOW, x, y + 12, z + s / 2 - 6, s, 3, 6, st, ...amber, 2.5);
    box(KIND.GLOW, x, y + 12, z - s / 2 + 6, s, 3, 6, st, ...amber, 2.5);
    box(KIND.GLOW, x + s / 2 - 6, y + 12, z, 6, 3, s, st, ...amber, 2.5);
    box(KIND.GLOW, x - s / 2 + 6, y + 12, z, 6, 3, s, st, ...amber, 2.5);
    box(KIND.GLOW, x - s * 0.15, y + 12, z, 14, 2, s * 0.45, st, 1, 1, 1, 1.4);
    box(KIND.GLOW, x + s * 0.15, y + 12, z, 14, 2, s * 0.45, st, 1, 1, 1, 1.4);
    box(KIND.GLOW, x, y + 12, z, s * 0.3, 2, 14, st, 1, 1, 1, 1.4);
  }

  // what is on a roof: seen from above now, so a lot
  function roof(rx, top, rz, rw, rd, h, front) {
    const grey = 0.06;
    box(KIND.SOLID, rx, top, rz, rw, 24, rd, 0, grey, grey, grey, 0.05);  // parapet
    const big = rw > 450 && rd > 450;
    let pad = false;
    if (h > 4500 && big && chance(0.22)) {
      helipad(rx, top + 24, rz);
      pad = true;
    } else if (big && chance(front ? 0.2 : 0.1)) {
      place([rx, rz, rw, rd], null, top + 24, front);  // a roof garden
    } else {
      const units = Math.floor(between(1, 6) * detail);
      for (let i = 0; i < units; i++) {  // air units, some with a fan on top
        const s = between(40, 110), uh = between(30, 70);
        const ux = rx + between(-0.35, 0.35) * rw, uz = rz + between(-0.35, 0.35) * rd;
        box(KIND.SOLID, ux, top + 24, uz, s, uh, s * between(0.6, 1.4), 0, 0.06, 0.06, 0.065, 0.15);
        if (chance(0.5)) box(KIND.SOLID, ux, top + 24 + uh, uz, s * 0.6, 6, s * 0.6, 0, 0.03, 0.03, 0.03, 0.1);
      }
      if (chance(0.4)) {  // pipes along it
        const n = 1 + Math.floor(rand() * 3);
        const pz = rz + between(-0.3, 0.3) * rd;
        for (let i = 0; i < n; i++) box(KIND.SOLID, rx, top + 30, pz + i * 18, rw * between(0.4, 0.8), 12, 12, 0, 0.07, 0.065, 0.06, 0.3);
      }
      if (chance(0.15)) {  // a water tank
        box(KIND.SOLID, rx + between(-0.3, 0.3) * rw, top + 24, rz + between(-0.3, 0.3) * rd, 110, 170, 110, 0, 0.05, 0.045, 0.04, 0.05);
      }
    }
    if (!pad && chance(h > 5000 ? 0.75 : 0.3)) {  // an antenna, a light blinking at its tip
      const ax = rx + between(-0.25, 0.25) * rw, az = rz + between(-0.25, 0.25) * rd;
      const ah = between(150, h > 5000 ? 1400 : 400);
      box(KIND.SOLID, ax, top, az, 12, ah, 12, 0, 0.08, 0.08, 0.08, 0.2);
      const blink = state({ type: 'blink', period: between(1.6, 3), phase: rand() });
      box(KIND.GLOW, ax, top + ah, az, 20, 20, 20, blink, ...(chance(0.6) ? [1, 0.12, 0.08] : [1, 1, 1]), 14);
    }
    if (h > 6000) {  // red lights at its corners, for the aircraft
      const blink = state({ type: 'blink', period: between(1.2, 2), phase: rand() });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(KIND.GLOW, rx + sx * (rw / 2 - 12), top + 24, rz + sz * (rd / 2 - 12), 16, 16, 16, blink, 1, 0.1, 0.06, 10);
    }
    if (h > 2200 && chance(0.25)) crown(rx, top, rz, rw, rd);
    if (!front && !pad && h < 9000 && chance(0.2 * detail)) rooftopSign(rx, top + 24, rz, Math.min(rw, rd) * 0.8);
  }

  // a lit crown: a band of light round the top of a building
  function crown(rx, top, rz, rw, rd) {
    const c = chance(0.45) ? [0.8, 0.9, 1] : pick(neon);
    const st = power(rz);
    const y = top - 40;
    box(KIND.GLOW, rx, y, rz + rd / 2 + 2, rw, 14, 4, st, ...c, 3);
    box(KIND.GLOW, rx, y, rz - rd / 2 - 2, rw, 14, 4, st, ...c, 3);
    box(KIND.GLOW, rx + rw / 2 + 2, y, rz, 4, 14, rd, st, ...c, 3);
    box(KIND.GLOW, rx - rw / 2 - 2, y, rz, 4, 14, rd, st, ...c, 3);
  }

  // ------------------------------------------------------------ signs and screens

  // aspect(word, vertical): a word's shape in the atlas (height / width),
  // so a sign has the same proportions and its letters aren't stretched

  // (onFace, sizeOn: in "jobs' places (where)")

  // a blade sticking out of a face, its foot between yMin and yMax: its two
  // faces are seen from along the street
  // (put off until the screens of its street are up: it gives way to them,
  // sliding along its front, between lo and hi, to a free place)
  function bladeOn(face, along, yMin, yMax, lo = along, hi = along) {
    const word = wordNear(...onFace(face, along, 0), VERTICAL, true);
    let out = between(150, 240);
    let height = out * aspect(word, true);
    if (height > 1600) { out *= 1600 / height; height = 1600; }
    if (yMax - height < yMin) return;
    const y = between(yMin, yMax - height);
    const [x0, z0] = onFace(face, along, out / 2 + 10);
    const [sx, sz] = sizeOn(face, out, 22);
    const color = pick(neon);
    const strength = chance(0.75) ? between(5, 11) : -between(3, 6);
    const st = signState(z0, x0);
    // (its room: from the wall to its outer edge, its bracket's width; its
    // elbow room: BLADE_GAP each way along the front, BLADE_GAP_Y above
    // and below)
    const heights = [y, y + height + 100, y - height - 100].filter((b) => b >= yMin && b <= yMax - height);
    const spots = slides(along, lo, hi, 140).flatMap((a) => heights.map((b) => {
      const [rx, rz] = onFace(face, a, (out + 10) / 2), [rsx, rsz] = sizeOn(face, out + 10, 60);
      const [esx, esz] = sizeOn(face, out + 10, 60 + 2 * BLADE_GAP);
      return { a, b, r: roomOf(rx, b, rz, rsx, height + 10, rsz),
        elbow: roomOf(rx, b - BLADE_GAP_Y, rz, esx, height + 10 + 2 * BLADE_GAP_Y, esz) };
    }));
    laterOn('blade', { spots, draw: ({ a, b }) => {
      const [x, z] = onFace(face, a, out / 2 + 10);
      sign(x, b, z, sx, height, sz, word, true, color, strength,
        [x, b + height / 2, z], [0, 0, 0], -2, 2.2e5 * (height / 900), {}, st);
      // its bracket on the wall
      const [bx, bz] = onFace(face, a, 6), [bsx, bsz] = sizeOn(face, 12, 60);
      box(KIND.SOLID, bx, b + height - 30, bz, bsx, 40, bsz, 0, 0.05, 0.05, 0.05, 0.3);
    } });
  }

  // a sign flat on a face, its words across it
  function flatOn(face, along, y, width, word, color, strength, extra, limits = null) {
    const height = width * aspect(word, false);
    const [sx, sz] = sizeOn(face, 14, width);
    const spotAt = (a, b) => { const [x, z] = onFace(face, a, 9); return { a, b, r: roomOf(x, b, z, sx, height, sz) }; };
    const spot = (extra?.hero ?? -1) >= 0 ? spotAt(along, y) : nearSpot(along, y, width, height, limits, spotAt);
    const [x, z] = onFace(face, spot.a, 9), [lx, lz] = onFace(face, spot.a, 140), yy = spot.b;
    return onFront(spot.r, () => sign(x, yy, z, sx, height, sz, word, false, color, strength,
      [lx, yy + height / 2, lz], [face.nx, -0.25, face.nz], -0.15, 3.2e5 * (width / 900), extra), (extra?.hero ?? -1) >= 0);
  }
  // A free spot for a thing w wide and h high on a front, near (along, y):
  // there, else a little along the front or up or down within limits
  // { lo, hi, y0, y1 } (its middle along, its base); none free: the first
  // (it is then left out). spotAt(along, y) -> { a, b, r }.
  function nearSpot(along, y, w, h, limits, spotAt) {
    const spots = [spotAt(along, y)];
    if (limits) {
      const { lo, hi, y0, y1 } = limits;
      for (const a of slides(along, lo, hi, w * 0.5 + 20, 3)) {
        for (const b of [y, y + h + 120, y - h - 120, y + 2 * (h + 120), y - 2 * (h + 120)]) {
          if (b >= y0 && b <= y1 && (a !== along || b !== y)) spots.push(spotAt(a, b));
        }
      }
    }
    return firstFree(spots) ?? spots[0];
  }

  // The ad of a screen that is not a project's: one that no screen near it
  // plays already (no copy within AD_MIX), so a view shows several, not
  // the same one three times; where every ad is near (a busy street), one
  // of the AD_FAR whose nearest copy is the farthest. (r: its random draw,
  // one per screen as before, so the rest of the city stays the same)
  const adsShown = [];   // { x, z, program } of the screens so far

  // The big screen the visitor sees first, past the CV's first panel: it
  // flicks through every ad (shaders.js surfing), no caption. Of the big
  // ones ahead of that panel on its street (within SURF_AHEAD), the
  // nearest to it that the camera sees there (SURF_EYE); chosen once the
  // city is made (finishing, below)
  const surfCandidates = [];   // { offset of its box, x, y (its middle), z }
  const first = route.stops[route.main[0]];
  const isFirstView = (x, z) => z < first.z && z > first.z - SURF_AHEAD && Math.abs(x - first.x) < 2 * FRONT;
  function mixedAd(x, z, r) {
    const nearest = SCREEN_CAPTIONS.map(() => Infinity);
    for (const a of adsShown) nearest[a.program] = Math.min(nearest[a.program], Math.hypot(a.x - x, a.z - z));
    const order = SCREEN_CAPTIONS.map((_, i) => i).sort((a, b) => nearest[b] - nearest[a]);
    const free = order.filter((i) => nearest[i] >= AD_MIX);
    const from = free.length >= AD_FAR ? free : order.slice(0, AD_FAR);
    return from[Math.floor(r * from.length)];
  }

  // the program of an ad by its name (SCREEN_CAPTIONS, JOB_ADS, PROJECT_ADS), or -1
  const adProgram = (name) => (SCREEN_CAPTIONS.includes(name) ? SCREEN_CAPTIONS.indexOf(name)
    : JOB_ADS.includes(name) ? JOB_AD0 + JOB_ADS.indexOf(name)
    : PROJECT_ADS.includes(name) ? PROJECT_AD0 + PROJECT_ADS.indexOf(name) : -1);

  // A screen on a face: its tint (the ads mix their own colours with it),
  // its program (which ad), its caption in the atlas, its frame.
  function screenOn(face, along, y0, width, height, limits = null) {
    // near a project's panel, its own ad (its animation), its name as the
    // caption; elsewhere any ad, with its own caption
    const [px, pz] = onFace(face, along, 0);
    const near = stopNear(px, pz);
    const own = near?.screen ? adProgram(near.screen) : -1;
    // (a job's screens drew their random number before they had an ad of
    // their own: they still do, so the rest of the city stays the same)
    const r = own < 0 || near.ticker ? rand() : 0;
    const program = own >= 0 ? own : mixedAd(px, pz, r);
    adsShown.push({ x: px, z: pz, program });
    const caption = own >= 0 ? near.caption ?? near.screen : SCREEN_CAPTIONS[program];
    const tint = chance(0.5) ? [0.85, 0.95, 1] : pick(neon);
    // (its room: its frame, from the wall to the screen's face; a free one
    // near, within limits)
    const [rsx, rsz] = sizeOn(face, 18, width + 60);
    const spotAt = (a, b) => { const [rx, rz] = onFace(face, a, 9); return { a, b, r: roomOf(rx, b - 30, rz, rsx, height + 60, rsz) }; };
    const spot = nearSpot(along, y0, width + 60, height + 60, limits, spotAt);
    along = spot.a;
    const y = spot.b;
    const [x, z] = onFace(face, along, 10);
    const [sx, sz] = sizeOn(face, 16, width);
    onFront(spot.r, () => {
      const st = power(z, x);
      const offset = box(KIND.SCREEN, x, y, z, sx, height, sz, st, ...tint, program);
      if (offset >= 0) words.push({ offset, word: { text: caption, vertical: false } });
      if (offset >= 0 && own < 0 && width >= SURF_WIDTH && isFirstView(x, z)) surfCandidates.push({ offset, x, y: y + height / 2, z });
      const [fx, fz] = onFace(face, along, 4), [fsx, fsz] = sizeOn(face, 20, width + 60);
      box(KIND.SOLID, fx, y - 30, fz, fsx, height + 60, fsz, 0, 0.03, 0.03, 0.035, 0.3);
      const [lx, lz] = onFace(face, along, 300);
      if (!quiet) lights.push({ pos: [lx, y + height / 2, lz], color: tint, power: 5e5 * (width / 1000), range: 3600, dir: [face.nx, -0.3, face.nz], cone: -0.1, state: st, hero: -1 });
    });
  }

  // Dress a face along a street, between along a0 and a1, up to top: signs,
  // screens big and small, a sign across, an awning, now and then a glass
  // elevator.
  function dressFace(face, a0, a1, top) {
    const len = a1 - a0, mid = (a0 + a1) / 2;
    if (len < 250) return;
    // round a project's panel, an alley of screens (they play its ad,
    // screenOn); round a job's, more signs (with its words, wordNear)
    // (a job with a screen of its own, route.js ticker: still a job's district)
    const near = stopNear(...onFace(face, mid, 0));
    const project = !!near?.screen && !near.ticker;
    const screens = project ? 1.7 : 1, signs = near && !project ? 1.6 : 1;
    if (chance(0.45)) {  // an awning over the shop
      const [x, z] = onFace(face, mid, 70), [sx, sz] = sizeOn(face, 140, len * between(0.4, 0.8));
      onFront(roomOf(x, 250, z, sx, 12, sz), () => box(KIND.SOLID, x, 250, z, sx, 12, sz, 0, 0.04, 0.04, 0.045, 0.35));
    }
    const blades = Math.floor(between(0.3, 3) * detail * signs);
    for (let i = 0; i < blades; i++) bladeOn(face, between(a0 + 0.15 * len, a1 - 0.15 * len), 280, Math.min(4200, top - 150), a0 + 60, a1 - 60);
    // (a thing w wide can move along this front within the lot, its base between y0 and y1)
    const within = (w, y0, y1) => ({ lo: a0 + w / 2 + 40, hi: a1 - w / 2 - 40, y0, y1 });
    // the screens: a big one high up, a tall banner, a small one lower down
    if (top > 2600 && chance(Math.min(0.95, 0.6 * screens)) && len > 600) {
      const sw = Math.min(len * 0.8, between(700, 1700));
      const sh = sw * between(0.5, 0.75);
      if (top - sh - 300 > 900) screenOn(face, mid, between(900, top - sh - 300), sw, sh, within(sw, 900, top - sh - 300));
    } else if (chance(Math.min(0.9, 0.35 * signs)) && len > 700) {
      const width = Math.min(len * 0.7, between(500, 1100));
      const word = wordNear(...onFace(face, mid, 0), HORIZONTAL, false);
      const high = Math.min(3600, top - 300) - width * aspect(word, false);
      if (high > 400) flatOn(face, mid, between(400, high), width, word, pick(neon), between(4, 9), undefined, within(width, 400, high));
    }
    if (top > 2200 && chance(Math.min(0.9, 0.45 * screens))) {
      const sw = between(260, 480), sh = sw * between(1.8, 3.2);
      if (top - sh - 200 > 500) screenOn(face, mid + between(-0.3, 0.3) * len, between(500, top - sh - 200), sw, sh, within(sw, 500, top - sh - 200));
    }
    if (chance(Math.min(0.9, 0.5 * screens)) && len > 500) {
      const sw = between(240, 520), sh = sw * between(0.55, 1.1);
      const high = Math.min(2000, top - 200) - sh;
      if (high > 380) screenOn(face, mid + between(-0.3, 0.3) * len, between(380, high), sw, sh, within(sw, 380, high));
    }
    if (top > 2400 && chance(0.12)) {
      const along = mid + between(-0.3, 0.3) * len;
      const at = slides(along, a0 + 80, a1 - 80, 120).map((a) => onFace(face, a, 0));
      elevator(at, face.nx, face.nz, top);
    }
  }

  // The big sign of panel i (heroes above): flat on its face, lit like
  // no other, casting the shadows of the panel (renderer.js "hero"
  // lights). Where there is no front to carry it, on a pylon.
  function heroSign(h, pylon) {
    const color = neon[[1, 0, 2, 3, 4, 1, 6, 3, 0][h.i % 9]];
    const width = 950, y = h.st.y - 260;
    // (it powers on when its panel comes: as the wave reaches its place)
    const [hx, hz] = onFace(h.face, h.along, 0);
    const light = flatOn(h.face, h.along, y, width, h.word, color, 9,
      { delay: powerDelay(hz, hx), temper: 'steady', hero: h.i, range: 4600 });
    light.power = 1.6e6;
    if (h.st.added) addedUnder(h, y);
    if (!pylon) return;
    const steel = [0.05, 0.05, 0.055];
    for (const k of [-1, 1]) {
      const [px, pz] = onFace(h.face, h.along + k * width * 0.38, -40), [sx, sz] = sizeOn(h.face, 40, 40);
      box(KIND.SOLID, px, 0, pz, sx, h.top + 60, sz, 0, ...steel, 0.3);
    }
    for (let b = 380; b < y - 100; b += 420) {
      const [px, pz] = onFace(h.face, h.along, -40), [sx, sz] = sizeOn(h.face, 18, width * 0.76);
      box(KIND.SOLID, px, b, pz, sx, 18, sz, 0, ...steel, 0.3);
    }
    const [tx, tz] = onFace(h.face, h.along, -40);
    box(KIND.GLOW, tx, h.top + 60, tz, 22, 22, 22, state({ type: 'blink', period: 2.4, phase: rand() }), 1, 0.12, 0.08, 14);
  }

  // Under the big sign of a panel with a sign added later (route.js
  // `added`): a sign of its `below` word, so there is always one (in the
  // street they are drawn at random), and under it the add-on (addOn).
  // Its own state, no random number drawn (waveDelay): only what would
  // have been in its room moves.
  function addedUnder(h, heroY) {
    const word = h.st.added.below;
    const width = ADDED_WIDTH, height = width * aspect(word, false);
    const y = heroY - ADDON_GAP - height;
    const [x, z] = onFace(h.face, h.along, 9), [lx, lz] = onFace(h.face, h.along, 140);
    const [sx, sz] = sizeOn(h.face, 14, width);
    const on = state({ type: 'sign', delay: waveDelay(z, x) + 0.55, temper: 'steady', seed: 0 });
    // (its room, its add-on's under it too: nothing else goes there)
    const below = ADDON_GAP + width * ADDON_SCALE * aspect(h.st.added.word, false);
    onFront(roomOf(x, y - below, z, sx, height + below, sz), () => sign(x, y, z, sx, height, sz, word, false, neon[1], 6,
      [lx, y + height / 2, lz], [h.face.nx, -0.25, h.face.nz], -0.15, 2.2e5 * (width / 900), { fixed: true }, on), true);
  }

  // a sign facing along z (a blade sticking out of a front: its two faces
  // are seen from up and down the street) or along x (flat on a front)
  // a sign's state: when it powers on, how it behaves (random numbers)
  const signState = (z, x, extra = {}) => state({ type: 'sign', delay: extra.delay ?? powerDelay(z, x), temper: extra.temper ?? temper(), seed: rand() * 100 });
  function sign(x, y, z, w, h, d, word, vertical, color, strength, lightPos, lightDir, cone, power, extra = {}, st = signState(z, x, extra)) {
    // strength < 0: a lightbox (filled letters) instead of tubes
    const offset = box(KIND.SIGN, x, y, z, w, h, d, st, ...color, strength);
    // free: spreadWords may give it another word (not a panel's big sign, a
    // station's name, a sign with another hanging under it); shop: a shop's
    const entry = { offset, word: { text: word, vertical }, free: !extra.fixed && !extra.addOn && !(extra.hero >= 0), shop: !!extra.shop };
    if (offset >= 0) words.push(entry);
    const light = { pos: lightPos, color, power, range: extra.range ?? 3200, dir: lightDir, cone, state: st, hero: extra.hero ?? -1 };
    if (!quiet) lights.push(light);
    if (offset >= 0 && !extra.addOn && addOn(x, y, z, w, h, d, word, vertical, color, lightPos, lightDir, cone)) entry.free = false;
    return light;
  }

  // A sign added later under a sign of a panel (route.js `added`: under
  // the Experience list's "C / C++", a "RUST"): smaller, in the site's
  // orange, hanging from it on two cables, powering on a moment after it.
  // No room is taken (it hangs in the one under its sign, BLADE_GAP_Y for
  // a blade) and no random number drawn: the rest of the city stays the same.
  // Returns whether one was hung.
  function addOn(x, y, z, w, h, d, word, vertical, color, lightPos, lightDir, cone) {
    const st = stopNear(x, z);
    if (!st?.added || st.added.below !== word) return false;
    const text = st.added.word;
    const thinX = w < d;                     // its face across z (thin along x), or across x
    const span = (thinX ? d : w) * ADDON_SCALE;
    const height = span * aspect(text, vertical);
    const y2 = y - ADDON_GAP - height;
    if (y2 < ADDON_LOW) return false;              // no room down there: no add-on
    const orange = neon[2] === color ? neon[3] : neon[2];
    const on = state({ type: 'sign', delay: waveDelay(z, x) + 0.25 + ADDON_LATE, temper: 'steady', seed: 0 });
    // (its light as its sign's, lower down)
    sign(x, y2, z, thinX ? w : span, height, thinX ? span : d, text, vertical, orange, 5,
      [lightPos[0], lightPos[1] - (y - y2), lightPos[2]], lightDir, cone, 1.4e5 * (span / 900), { addOn: true }, on);
    // the cables, near its ends
    for (const k of [-0.35, 0.35]) {
      box(KIND.SOLID, thinX ? x : x + k * span, y2 + height, thinX ? z + k * span : z, 6, ADDON_GAP, 6, 0, 0.05, 0.05, 0.05, 0.3);
    }
    return true;
  }

  function rooftopSign(x, y, z, width) {
    const word = pick(HORIZONTAL);
    const height = width * aspect(word, false);
    const color = pick(neon);
    // on its frame, facing the main street (x = 0) or the camera (+z)
    if (chance(0.5)) {
      sign(x, y + 80, z, 14, height, width, word, false, color, between(4, 8),
        [x - Math.sign(x) * 200, y + 80 + height / 2, z], [-Math.sign(x), 0, 0], -0.2, 6e5 * (width / 900));
    } else {
      sign(x, y + 80, z, width, height, 14, word, false, color, between(4, 8),
        [x, y + 80 + height / 2, z + 200], [0, 0, 1], -0.2, 6e5 * (width / 900));
    }
    box(KIND.SOLID, x, y, z, 12, 80, 12, 0, 0.05, 0.05, 0.05, 0.2);
  }

  // ------------------------------------------------------------ megastructures

  // A huge block on the main street: open at its foot (an atrium as tall
  // as several floors, deep into the building), with walkways on levels,
  // lit rails, shop windows on the back wall, signs hanging inside,
  // pillars on the street. Above it, the block goes on up to a roof plaza
  // under the camera (a glass canopy over part of it), and towers rise
  // from its back, far above the camera.
  function megastructure(side, zStart, len, minTop = 0, under = Infinity) {
    const s = side;
    const depth = between(2400, 3200);
    const H = between(9000, 15000);
    const openH = between(1500, 1800);   // the atrium's height
    const openD = between(800, 1200);    // how deep it goes in
    const endW = between(350, 550);      // the walls at both ends
    const zMid = zStart - len / 2;
    megas.push({ side, z: zMid, x0: FRONT, x1: FRONT + depth, z0: zStart - len, z1: zStart });
    const f = facade();
    f.style = chance(0.5) ? 0 : 3;
    // the two ends and the back of the atrium
    mass(s * (FRONT + depth / 2), 0, zStart - endW / 2, depth, openH, endW, f, s < 0 ? 2 : 1);
    mass(s * (FRONT + depth / 2), 0, zStart - len + endW / 2, depth, openH, endW, f, s < 0 ? 2 : 1);
    const backX = FRONT + openD;
    mass(s * (backX + (depth - openD) / 2), 0, zMid, depth - openD, openH, len - 2 * endW, f, 0);
    // the block above
    const upper = Math.max(between(1800, 2600), minTop - openH);
    const top = openH + upper;
    mass(s * (FRONT + depth / 2), openH, zMid, depth, upper, len, f, s < 0 ? 2 : 1);
    box(KIND.SOLID, s * (FRONT + depth / 2), openH - 40, zMid, depth + 40, 40, len + 40, 0, 0.04, 0.04, 0.045, 0.2);
    box(KIND.SOLID, s * (FRONT + depth / 2), top, zMid, depth, 24, len, 0, 0.06, 0.06, 0.06, 0.05);  // its parapet
    MAIN_LOTS[side].push({ z0: zStart, z1: zStart - len, h: top, mega: true });
    // towers at its back
    const towers = 1 + Math.floor(rand() * 3);
    const plaza = depth * between(0.38, 0.48);   // the street side of the roof: the plaza
    for (let i = 0; i < towers; i++) {
      const tw = (depth - plaza) * between(0.75, 0.95), td = len / towers * between(0.5, 0.8);
      const tz = zStart - (i + 0.5) * len / towers;
      const th = (H - top) * between(0.7, 1);
      const g = facade();
      const tx = s * (FRONT + depth - tw / 2 - between(0, depth - plaza - tw));
      mass(tx, top, tz, tw, th, td, g, 0);
      roof(tx, top + th, tz, tw, td, H, false);
    }
    // the plaza: a place to be, half under a glass canopy on posts
    const px = s * (FRONT + plaza / 2);
    place([px, zMid, plaza, len], null, top + 24, true);
    const cl = len * between(0.3, 0.5), cz = zMid + between(-0.2, 0.2) * len;
    glassBox(px, top + 24 + 420, cz, plaza * 0.85, 14, cl, GLASS_COOL, 0.22, 160, 5, 0.06);
    for (let z = cz - cl / 2 + 60; z < cz + cl / 2; z += 400) {
      for (const k of [-1, 1]) box(KIND.SOLID, px + k * plaza * 0.38, top + 24, z, 16, 420, 16, 0, 0.06, 0.06, 0.065, 0.3);
    }
    // a giant screen on the block above the atrium
    // (under a panel's sign, if one is on its front: `under`, its foot)
    const sh = Math.min(len * 0.6 * 0.56, upper - 400, under - 250 - openH - 180);
    screenOn({ nx: -s, nz: 0, at: s * FRONT }, zMid, openH + 180, sh / 0.56, sh);

    // inside the atrium
    const levels = 2 + Math.floor(rand() * 2);
    const innerLen = len - 2 * endW;
    for (let k = 1; k < levels; k++) {
      const y = openH * k / levels;
      // a walkway along the back, its edge lit
      box(KIND.SOLID, s * (backX - 160), y - 24, zMid, 320, 24, innerLen, 0, 0.05, 0.05, 0.055, 0.3);
      box(KIND.GLOW, s * (backX - 322), y - 8, zMid, 4, 6, innerLen, power(zMid), ...(chance(0.5) ? [0.85, 0.95, 1] : pick(neon)), 4);
    }
    // shop windows on the back wall, on each level, each in its frame,
    // many with their name lit above
    for (let k = 0; k < levels; k++) {
      const y0 = openH * k / levels + 20, lh = openH / levels;
      for (let z = zStart - endW - between(40, 200); z > zStart - len + endW + 300;) {
        const w = between(260, 520);
        if (chance(0.8)) {
          const c = chance(0.4) ? [1, 0.82, 0.6] : chance(0.3) ? [0.75, 0.88, 1] : pick(neon);
          const wh = lh * between(0.4, 0.55);
          box(KIND.SOLID, s * (backX - 2), y0 + 10, z - w / 2, 8, wh + 20, w + 20, 0, 0.02, 0.02, 0.022, 0.5);
          box(KIND.GLOW, s * (backX - 7), y0 + 20, z - w / 2, 6, wh, w, power(z), ...c, between(0.7, 1.8));
          if (chance(0.6)) {
            const word = pick(SHOPS);
            const sw = Math.min(w * 0.8, between(180, 320));
            const sh = sw * aspect(word, false);
            if (y0 + 40 + wh + sh < openH * (k + 1) / levels - 20) {
              const sx = s * (backX - 14);
              sign(sx, y0 + 34 + wh, z - w / 2, 10, sh, sw, word, false, pick(neon), chance(0.5) ? between(4, 8) : -between(2, 4),
                [s * (backX - 160), y0 + 34 + wh + sh / 2, z - w / 2], [-s, -0.3, 0], -0.1, 0.6e5 * (sw / 300), { shop: true });
            }
          }
        }
        z -= w + between(40, 140);
      }
    }
    // light rails along the ceiling, showing how deep it goes
    for (let k = 1; k <= 3; k++) {
      box(KIND.GLOW, s * (FRONT + openD * k / 4), openH - 48, zMid, 10, 6, innerLen - 100, power(zMid), 0.8, 0.9, 1, 3.5);
    }
    // signs hanging in the atrium, lights inside, pillars on the street
    for (let i = 0; i < 2 + rand() * 3; i++) {
      const word = pick(VERTICAL);
      const out = between(120, 180), height = Math.min(out * aspect(word, true), openH * 0.5);
      const x = s * between(FRONT + 150, backX - 200);
      const z = zMid + between(-0.4, 0.4) * innerLen;
      sign(x, openH - 60 - height, z, out, height, 18, word, true, pick(neon), between(5, 10),
        [x, openH - 60 - height / 2, z], [0, 0, 0], -2, 1.6e5 * (height / 700));
    }
    for (let i = 0; i < 3; i++) {
      lights.push({ pos: [s * (FRONT + openD / 2), openH * 0.8, zMid + (i - 1) * innerLen * 0.33], color: [1, 0.86, 0.7], power: 7e5, range: 2200, dir: [0, -1, 0], cone: -2, state: power(zMid), hero: -1 });
    }
    for (let z = zStart - endW; z > zStart - len + endW; z -= between(500, 750)) {
      box(KIND.SOLID, s * (FRONT + 40), 0, z, 70, openH - 40, 70, 0, 0.05, 0.05, 0.055, 0.3);
    }
  }

  // ------------------------------------------------------------ sky streets

  // A street in the air along the fronts: a deck on brackets, a glass
  // balustrade lit at its foot, shop fronts and their names on the wall,
  // little lamps, sometimes a glass roof over part of it.
  // (others: other heights to try, in order, if y is taken)
  function skyStreet(side, zA, zB, y, others = []) {
    const len = zA - zB, mid = (zA + zB) / 2;
    const deckW = between(240, 340);
    // (its room: along the fronts, from the supports under it to a canopy over it)
    const spots = [y, ...others].map((l) => ({ l, r: roomOf(S.c + side * (S.front - (deckW + 40) / 2), l - 170, mid, deckW + 40, 570, len) }));
    const spot = firstFree(spots) ?? spots[0];
    onFront(spot.r, () => skyStreetOn(side, zA, zB, spot.l, len, mid, deckW));
  }
  function skyStreetOn(side, zA, zB, y, len, mid, deckW) {
    const edge = S.c + side * (S.front - deckW + 4);
    const st = power(mid);
    box(KIND.SOLID, S.c + side * (S.front - deckW / 2), y - 30, mid, deckW, 30, len, 0, 0.05, 0.05, 0.055, 0.5);
    glassBox(edge, y, mid, 6, 70, len, GLASS_COOL, 0.16, 400, 3, 0.1);
    const railColor = chance(0.5) ? pick(neon) : [0.85, 0.92, 1];
    box(KIND.GLOW, edge, y + 2, mid, 8, 5, len, st, ...railColor, 3.5);
    box(KIND.GLOW, edge + side * 16, y - 34, mid, 6, 4, len, st, ...railColor, 2);
    for (let z = zA - 200; z > zB + 100; z -= between(500, 800)) {
      box(KIND.SOLID, S.c + side * (S.front - deckW * 0.4), y - 160, z, deckW * 0.8, 130, 24, 0, 0.04, 0.04, 0.045, 0.2);
    }
    for (let z = zA - between(40, 160); z > zB + 260;) {
      const w = between(180, 420);
      if (chance(0.75)) {
        const c = chance(0.45) ? [1, 0.8, 0.55] : chance(0.3) ? [0.75, 0.88, 1] : pick(neon);
        const wh = between(150, 210);
        box(KIND.SOLID, S.c + side * (S.front - 2), y + 6, z - w / 2, 8, wh + 16, w + 16, 0, 0.02, 0.02, 0.022, 0.5);
        box(KIND.GLOW, S.c + side * (S.front - 6), y + 14, z - w / 2, 6, wh, w, power(z), ...c, between(0.8, 1.8));
        if (chance(0.3)) {
          const word = pick(SHOPS);
          const sw = Math.min(w * 0.8, between(150, 240));
          const sh = sw * aspect(word, false);
          sign(S.c + side * (S.front - 14), y + 30 + wh, z - w / 2, 10, sh, sw, word, false, pick(neon), chance(0.5) ? between(4, 8) : -between(2, 4),
            [S.c + side * (S.front - 160), y + 30 + wh + sh / 2, z - w / 2], [-side, -0.3, 0], -0.1, 0.5e5 * (sw / 300), { range: 900, shop: true });
        }
      }
      z -= w + between(30, 120);
    }
    for (let z = zA - 150; z > zB + 100; z -= between(380, 520)) {
      box(KIND.SOLID, edge + side * 26, y, z, 8, 150, 8, 0, 0.05, 0.05, 0.05, 0.3);
      box(KIND.GLOW, edge + side * 26, y + 150, z, 18, 8, 18, st, ...WARM, 8);
    }
    if (chance(0.45)) {
      const cl = len * between(0.25, 0.5), cz = mid + between(-0.25, 0.25) * (len - cl);
      glassBox(S.c + side * (S.front - deckW / 2), y + between(300, 380), cz, deckW, 10, cl, GLASS_COOL, 0.22, 140, 4, 0.05);
    }
    for (let z = zA - 700; z > zB; z -= 1800) {
      if (!quiet) lights.push({ pos: [S.c + side * (S.front - deckW / 2), y + 200, z], color: WARM, power: 1.2e5, range: 1300, dir: [0, 0, 0], cone: -2, state: st, hero: -1 });
    }
  }

  // ------------------------------------------------------------ the night market

  // A square along a street where a block would be (z from z0 down to z1,
  // on side `side` of S), full of a night market: rows of stalls under lit
  // awnings, strings of lanterns, a holographic pillar in the middle, its
  // paving wet; the screens on the fronts round it.
  function market(side, z0, z1) {
    const depth = 1500;
    const x0 = S.c + side * S.front, xm = x0 + side * depth / 2, zm = (z0 + z1) / 2, len = z0 - z1;
    box(KIND.GROUND, xm, -12, zm, depth, 26, len, rand() * 100, 0.06, 0.06, 0.065, 0, 4);
    const st = power(zm, xm);
    // the stalls, in rows across the square
    for (let row = 0; row < 3; row++) {
      const x = x0 + side * (220 + row * 430);
      for (let z = z0 - 160; z > z1 + 200; z -= between(220, 300)) {
        if (Math.abs(z - zm) < 260 && row === 1) continue;   // the pillar's place
        const sw = between(150, 210);
        const c = chance(0.55) ? pick(neon) : WARM;
        box(KIND.SOLID, x, 18, z - sw / 2, 150, 120, sw, 0, 0.05, 0.045, 0.04, 0.2);   // its counter
        box(KIND.GLOW, x, 140, z - sw / 2, 190, 8, sw + 20, st, ...c, between(1.2, 2.2));   // its lit awning
        box(KIND.SOLID, x, 148, z - sw / 2, 200, 14, sw + 30, 0, 0.04, 0.04, 0.045, 0.3);
        if (chance(0.3)) box(KIND.GLOW, x + side * 76, 40, z - sw / 2, 4, 60, sw * 0.7, st, ...WARM, 1.5);   // its goods, lit
      }
    }
    // strings of lanterns across it, over the stalls
    for (let z = z0 - 100; z > z1; z -= between(160, 260)) {
      const y = between(320, 420);
      box(KIND.SOLID, xm, y + 10, z, depth - 60, 2, 2, 0, 0.03, 0.03, 0.03, 0.1);
      for (let x = x0 + side * 80; Math.abs(x - x0) < depth - 80; x += side * between(90, 150)) {
        box(KIND.GLOW, x, y - 18, z, 18, 24, 18, st, ...(chance(0.7) ? [1, 0.45, 0.25] : pick(neon)), between(2.5, 4.5));
      }
    }
    // the pillar: a column of light, rings round it
    const px = x0 + side * 650;
    box(KIND.SOLID, px, 0, zm, 160, 60, 160, 0, 0.06, 0.06, 0.065, 0.4);
    box(KIND.GLOW, px, 60, zm, 50, 1100, 50, st, 0.4, 0.9, 1, 2.5);
    for (let k = 0; k < 6; k++) {
      const c = k % 2 ? neon[1] : neon[0];
      box(KIND.GLOW, px, 160 + k * 170, zm, 220 - k * 18, 6, 220 - k * 18, st, ...c, 3);
    }
    lights.push({ pos: [px, 500, zm], color: [0.5, 0.85, 1], power: 4e5, range: 2400, dir: [0, 0, 0], cone: -2, state: st, hero: -1 });
    lights.push({ pos: [xm, 350, zm + len * 0.3], color: [1, 0.6, 0.35], power: 2.5e5, range: 1800, dir: [0, 0, 0], cone: -2, state: st, hero: -1 });
    lights.push({ pos: [xm, 350, zm - len * 0.3], color: [1, 0.5, 0.4], power: 2.5e5, range: 1800, dir: [0, 0, 0], cone: -2, state: st, hero: -1 });
    // the fronts round it: the buildings at its two ends and behind, tall,
    // their faces on the square covered in screens
    const backX = x0 + side * (depth + 500);
    building(backX, zm, 1000, len, between(5000, 8000), { code: side < 0 ? 2 : 1, shaped: false });
    const back = { nx: -side, nz: 0, at: backX - side * 500 };
    for (let k = -1; k <= 1; k++) {
      const sw = k ? between(500, 800) : between(1000, 1500);
      screenOn(back, zm + k * len * 0.32, between(600, 1400), sw, sw * (k ? between(1.2, 1.8) : 0.6));
    }
    for (const [zFace, nz] of [[z0, -1], [z1, 1]]) {
      const face = { nx: 0, nz, at: zFace };
      screenOn(face, xm, between(500, 1600), between(600, 1000), between(400, 700));
      bladeOn(face, xm + side * between(-400, 400), 300, 3000);
    }
  }

  // ------------------------------------------------------------ the streets along z

  // the buildings along each street along z, side by side, in order down
  // the street: { z0, z1 (its two ends), h (how high its front on the street goes) }
  const LOTS = new Map(), MAIN_LOTS = { [-1]: [], [1]: [] };
  LOTS.set(MAIN, MAIN_LOTS);
  LOTS.set(AVENUE, { [-1]: [], [1]: [] });

  // The fronts of a street along z (S): side by side, cut by the side
  // streets; now and then a megastructure (on the main street); the
  // places of the way's stops (a tall front for a panel's sign, the
  // market, the megastructure); what hangs on the fronts.
  function zStreet(street) {
    S = street;
    const lots = LOTS.get(street);
    for (const side of [-1, 1]) {
      let z = firstZ;
      let lastMega = Infinity;
      while (z > endZ) {
        const inside = crossingAt(z - 1);
        if (inside) { z = inside.z - inside.half; continue; }
        const plain = plainAt(z);
        const crossingAhead = (length) => crossings.find((c) => c.z + c.half < z && c.z + c.half > z - length);
        const hero = heroAt(street, side, z, z - 1500, 0);
        // the market: a square instead of buildings
        if (hero && hero.st.scene === 'market' && z <= hero.along + 1300 + 1 && z > hero.along - 1300) {
          const z1 = hero.along - 1300;
          market(side, z, z1);
          heroSign(hero, true);
          lots[side].push({ z0: z, z1, h: 0, mega: true });
          z = z1;
          continue;
        }
        // the megastructure of the finale, or one now and then (on the main street)
        const finale = hero && hero.st.scene === 'mega' && z <= hero.along + 1700 + 1;
        if (street === MAIN && !plain && (finale || (lastMega - z > 7000 && chance(0.16)))) {
          const len = finale ? 3400 : between(2600, 3600);
          const lx = [S.c + side * S.front, S.c + side * (S.front + 3200)];
          const free = !anchorNeed(Math.min(...lx), Math.max(...lx), z - len, z, false);
          if (crossingAhead(len) === undefined && z - len > lastZ && (finale || (free && !heroAt(street, side, z, z - len, 700)))) {
            megastructure(side, z, len, finale ? hero.top + 300 : 0, finale ? hero.st.y - 260 : Infinity);
            if (finale) heroSign(hero, false);
            lastMega = z;
            z -= len;
            continue;
          }
        }
        const length = between(500, 1500);
        const crossing = crossingAhead(length);
        let lotEnd = crossing !== undefined ? crossing.z + crossing.half : z - length;
        // a market or a megastructure at a stop ahead: the lot ends where it
        // starts (above: its sign 1300 or 1400 ahead, within the 1500
        // heroAt looks ahead), so no lot steps over it
        const place = heroes.find((h) => h.street === street && h.worldSide === side && (h.st.scene === 'market' || h.st.scene === 'mega'));
        const placeAt = place ? place.along + (place.st.scene === 'market' ? 1300 : 1400) : -Infinity;
        if (placeAt < z - 1 && placeAt > lotEnd) lotEnd = placeAt;
        const len = z - lotEnd;
        if (len < 250) { z = lotEnd; continue; }
        let depth = between(800, 1500);
        // taller than before: most a little above the camera's way
        const r = rand();
        let h = r < 0.4 ? between(2600, 4500) : r < 0.8 ? between(4500, 7000) : r < 0.95 ? between(7000, 10000) : between(12000, 20000);
        // under a panel's sign: its front straight up past the sign
        const signHere = heroAt(street, side, z, lotEnd, 480);
        // at a footbridge's end, or the credits': its front tall enough
        const fx = [S.c + side * S.front, S.c + side * (S.front + depth)];
        const need = anchorNeed(Math.min(...fx), Math.max(...fx), lotEnd, z);
        const board = boardAt(Math.min(...fx), Math.max(...fx), lotEnd, z);
        const minFront = Math.max(signHere ? signHere.top + 250 : 0, need);
        if (signHere || need) h = Math.max(h, minFront + between(0, 2500));
        // by a stop with roofs: low, a terrace on top
        const low = !signHere && !need && !plain && terraceAt(Math.min(...fx), Math.max(...fx), lotEnd, z, true);
        if (low) { const k = between(0.85, 1); h = low.pin ? low.cap : low.cap * k; }
        const gap = chance(0.3) ? between(10, 40) : 0;
        // one building open on pillars on the main street, for everyone to see
        const open = street === MAIN && !plain && !signHere && !need && !low && hollows === 0 && z < -2500 && len >= 1000;
        if (open) depth = Math.max(depth, 1300);
        const zc = z - len / 2, d = len - gap;
        const { frontTop } = building(S.c + side * (S.front + depth / 2), zc, depth, d, h, { front: true, minFront, plain, open, terrace: !!low, flat: !!low?.pin });
        if (low?.pin) pinned.push({ x: S.c + side * (S.front + depth / 2), z: zc, w: depth, d, top: h, stop: low.stop });
        lots[side].push({ z0: z, z1: lotEnd, h: frontTop });
        if (signHere && ['street', 'bridge', 'ground', 'rooftop'].includes(signHere.st.scene) && !signHere.done) {
          signHere.done = true;
          heroSign(signHere, false);
        }
        if (plain) {
          if (chance(0.5)) bladeOn(frontFace(side), zc, 280, Math.min(4200, frontTop - 150), zc - d / 2 + 60, zc + d / 2 - 60);
        } else {
          if (!board) dressFace(frontFace(side), lotEnd + gap, z, frontTop);
          // at a corner on a side street: a screen wrapping round it
          const corner = crossing !== undefined ? -1 : crossingAt(z + 1, 40) ? 1 : 0;
          if (corner && frontTop > 2000 && chance(0.55)) {
            const sh = between(500, 900), y = between(600, Math.max(700, Math.min(frontTop, 5000) - sh - 200));
            const zEnd = corner < 0 ? zc - d / 2 : zc + d / 2;
            const w1 = between(400, 700), w2 = between(400, 700);
            screenOn(frontFace(side), zEnd - corner * (w1 / 2 + 30), y, w1, sh);
            screenOn({ nx: 0, nz: corner, at: zEnd }, S.c + side * (S.front + w2 / 2 + 30), y, w2, sh);
          }
        }
        z = lotEnd;
      }
    }

    // along runs of buildings tall enough, side by side (no side street, no
    // megastructure between), now and then a sky street, clear of the panels
    const levels = [1350, 2050, 2750, 3450, 4150, 4850].filter((y) => clearIn(street, y - 200, 600));
    for (const side of [-1, 1]) {
      const row = lots[side];
      for (let i = 0; i < row.length && levels.length;) {
        if (row[i].mega || plainAt(row[i].z0) || !chance(0.35)) { i++; continue; }
        const y = pick(levels);
        let j = i, zEnd = row[i].z0;
        while (j < row.length && !row[j].mega && row[j].h > y + 500 && (j === i || Math.abs(row[j].z0 - row[j - 1].z1) < 80) && row[i].z0 - row[j].z1 < 6500) {
          zEnd = row[j].z1;
          j++;
        }
        if (row[i].z0 - zEnd > 1400) {
          // (taken at y: another height its buildings are tall enough for, clear of the way)
          const lowest = Math.min(...row.slice(i, j).map((l) => l.h));
          const others = [];
          for (let t = 1200; t + 500 < lowest; t += 100) if (t !== y && clearIn(street, t - 200, 600)) others.push(t);
          skyStreet(side, row[i].z0 - 30, zEnd + 30, y, others.sort((a, b) => Math.abs(a - y) - Math.abs(b - y)));
          i = j + 1;
        } else {
          i++;
        }
      }
    }

    // how high the front goes at z (0: none, or a megastructure, the market)
    const heightAt = (side, z) => {
      const lot = lots[side].find((l) => z <= l.z0 && z >= l.z1);
      return lot && !lot.mega ? lot.h : 0;
    };
    // cables strung across the street, between the fronts, clear of the way
    for (let z = firstZ - 800; z > lastZ; z -= between(900, 1900)) {
      if (inCrossing(z, 100)) continue;
      const top = Math.min(heightAt(-1, z), heightAt(1, z)) - 200;
      const n = 1 + Math.floor(rand() * 3);
      for (let tries = 0; tries < 5; tries++) {
        const y = between(700, top);
        if (y + n * 60 > top || !clearIn(street, y, n * 60)) continue;
        onFront(roomOf(S.c, y, z + n * 15, S.front * 2, n * 60 + 4, n * 30 + 4), () => {
          for (let i = 0; i < n; i++) box(KIND.SOLID, S.c, y + i * between(20, 60), z + i * 30, S.front * 2, 4, 4, 0, 0.02, 0.02, 0.02, 0.1);
        });
        break;
      }
    }
    // skybridges between the two sides, where both are tall enough, clear
    // of the way: glass tubes lit inside, closed ones with windows, open
    // walkways with glass balustrades
    for (let z = firstZ - between(1000, 2500); z > lastZ; z -= between(1200, 2600)) {
      if (inCrossing(z, 300) || nearBridge(street, z, 600)) continue;
      const h = between(110, 260), d = between(160, 380);
      const top = Math.min(heightAt(-1, z - d / 2), heightAt(-1, z + d / 2), heightAt(1, z - d / 2), heightAt(1, z + d / 2)) - 250;
      let y = -1;
      for (let tries = 0; tries < 8 && y < 0; tries++) {
        const t = between(900, top - h);
        if (t + h < top && clearIn(street, t, h)) y = t;
      }
      if (y < 0) continue;
      // (taken there: higher or lower, a little along the street, still
      // clear of the way, of the crossings and of the footbridges)
      const heights = [y, ...[1, 2, 3, 4, 5, 6].flatMap((k) => [y + k * 160, y - k * 160])].filter((t) => t >= 900 && clearIn(street, t, h));
      const alongs = [z, z - 220, z + 220, z - 440, z + 440].filter((zz) => !inCrossing(zz, 300) && !nearBridge(street, zz, 600));
      const spots = alongs.flatMap((zz) => {
        const tall = Math.min(heightAt(-1, zz - d / 2), heightAt(-1, zz + d / 2), heightAt(1, zz - d / 2), heightAt(1, zz + d / 2)) - 250;
        return heights.filter((t) => t + h < tall).map((t) => ({ t, zz, r: roomOf(S.c, t - 8, zz, S.front * 2, h + 12, d + 4) }));
      });
      const spot = firstFree(spots) ?? { t: y, zz: z, r: roomOf(S.c, y - 8, z, S.front * 2, h + 12, d + 4) };
      onFront(spot.r, () => skybridge(spot.zz, spot.t, h, d));
    }
    function skybridge(z, y, h, d) {
      const st = power(z, S.c);
      const c = chance(0.6) ? [0.85, 0.92, 1] : pick(neon);
      const r = rand(), span = S.front * 2;
      // (what of the panels behind it it hides, glass too, as a footbridge;
      // one of building is a building's block, mass)
      if (!quiet && (r < 0.4 || r >= 0.75)) occluders.push({ x0: S.c - span / 2, x1: S.c + span / 2, z0: z - d / 2, z1: z + d / 2, y0: y, top: y + (r < 0.4 ? h : 78) });
      if (r < 0.4) {
        box(KIND.SOLID, S.c, y, z, span, 16, d, 0, 0.05, 0.05, 0.055, 0.4);
        box(KIND.GLOW, S.c, y + h - 14, z, span - 40, 4, d * 0.3, st, ...c, 2.5);
        box(KIND.GLOW, S.c, y + 16, z + d / 2 - 10, span - 40, 4, 4, st, ...c, 2);
        box(KIND.GLOW, S.c, y + 16, z - d / 2 + 10, span - 40, 4, 4, st, ...c, 2);
        glassBox(S.c, y, z, span, h, d, GLASS_COOL, 0.18, between(90, 140), 4, 0.06);
      } else if (r < 0.75) {
        const f = facade();
        f.style = 1;
        f.lit = between(0.3, 0.7);
        mass(S.c, y, z, span, h, d, f);
      } else {
        box(KIND.SOLID, S.c, y, z, span, 18, d, 0, 0.05, 0.05, 0.055, 0.4);
        for (const k of [-1, 1]) {
          glassBox(S.c, y + 18, z + k * (d / 2 - 3), span, 60, 6, GLASS_PALE, 0.2, 300, 3, 0.05);
          box(KIND.GLOW, S.c, y + 80, z + k * (d / 2 - 3), span - 20, 4, 6, st, ...c, 3);
        }
      }
      box(KIND.GLOW, S.c, y - 4, z, span - 60, 4, 24, st, ...c, 4);
    }
    // parked cars along the kerbs
    for (const side of [-1, 1]) {
      for (let z = firstZ - between(0, 800); z > lastZ; z -= between(600, 2600)) {
        if (inCrossing(z, 300)) continue;
        const cx = S.c + side * (S.road - 120);
        const shade = between(0.02, 0.06);
        box(KIND.SOLID, cx, 22, z, 170, 62, 430, 0, shade, shade, shade * 1.1, 0.9);
        box(KIND.SOLID, cx, 84, z + 20, 150, 52, 230, 0, shade * 0.6, shade * 0.6, shade * 0.7, 1.0);
        box(KIND.GLOW, cx - 55, 60, z + 216, 30, 10, 4, 0, 1, 0.08, 0.06, 2.5);
        box(KIND.GLOW, cx + 55, 60, z + 216, 30, 10, 4, 0, 1, 0.08, 0.06, 2.5);
      }
    }
    // the balconies and fins of its fronts, now that all the rest is there
    putLater();
  }
  zStreet(MAIN);
  zStreet(AVENUE);
  S = MAIN;

  // ------------------------------------------------------------ the blocks beyond

  // Between two side streets, columns of blocks out to the horizon, the
  // same columns all along: the avenues between them run parallel to the
  // main street (flying lanes in them, below). Not where the avenue of
  // the way and its fronts are. Taller further out, a full skyline; rare
  // spires far above.
  const columns = { [-1]: [], [1]: [] };
  const avenueZone = [AVENUE.c - AVENUE.front - 1650, AVENUE.c + AVENUE.front + 1650];
  for (const side of [-1, 1]) {
    for (let ax = FRONT + 1900; ax < FAR_X * Math.sqrt(detail);) {
      const bw = between(900, 1700);
      const gap = between(260, 820);
      if (side > 0 && ax + bw > avenueZone[0] && ax < avenueZone[1]) { ax = avenueZone[1]; continue; }
      // the flying lane of the avenue after it, if wide enough (below)
      columns[side].push({ ax, bw, laneY: gap >= 420 ? between(500, 2600) : -1, blocks: [] });
      ax += bw + gap;
    }
  }
  // footbridges across each detour's two side streets, ahead of the
  // camera where it turns: between the two blocks of a column, one each
  // side (within the heights the street keeps clear for its panels):
  // beyond the avenue for the street out, beyond the main street for the
  // street back
  {
    const beyond = columns[1].filter((c) => c.ax > avenueZone[1]);
    const near = columns[-1];
    const bridgeOn = (street, col, side, y, style, toward) =>
      addBridge(street, side * (col.ax + col.bw / 2), y, Math.min(520, col.bw * 0.55), toward, style);
    for (const d of route.detours) {
      if (beyond[0]) bridgeOn(d.out, beyond[0], 1, 2700, 0, -1);
      if (beyond[2]) bridgeOn(d.out, beyond[2], 1, 3500, 1, -1);
      if (near[0]) bridgeOn(d.back, near[0], -1, 1900, 2, 1);
      if (near[2]) bridgeOn(d.back, near[2], -1, 2800, 0, 1);
    }
  }
  const onMega = (side, x0, x1, z0, z1) => megas.some((m) => m.side === side && x0 < m.x1 + 100 && z0 < m.z1 + 100 && z1 > m.z0 - 100);
  const bands = [{ z: firstZ, half: 0 }, ...crossings, { z: endZ, half: 0 }];
  for (let i = 0; i + 1 < bands.length; i++) {
    const above = bands[i], below = bands[i + 1];
    const z0 = above.z - above.half - 40, z1 = below.z + below.half + 40;
    if (z0 - z1 < 400) continue;
    for (const side of [-1, 1]) {
      for (const col of columns[side]) {
        const { ax, bw } = col;
        const x = side * (ax + bw / 2);
        let z = z0;
        while (z > z1 + 300) {
          const len = Math.min(z - z1, between(700, 2200));
          const first = z === z0, last = len === z - z1;
          const far = Math.min(1.4, (ax - 2900) / 15000);
          let h = chance(0.05)
            ? between(12000, 24000) + far * 4000
            : between(3000, 6500) + far * 3000 + Math.pow(rand(), 3) * 5000;
          const d = len - between(60, 260);
          const plain = plainAt(z) || ax > DETAIL_X * detail;
          const zc = z - len / 2;
          z -= len;
          if (onMega(side, ax, ax + bw, zc - len / 2, zc + len / 2)) continue;
          // at a footbridge's end: tall enough, a plain block (no hollow, no shape)
          const need = anchorNeed(Math.min(side * ax, side * (ax + bw)), Math.max(side * ax, side * (ax + bw)), zc - d / 2, zc + d / 2);
          if (need) h = Math.max(h, need + between(500, 4000));
          // on one of the way's side streets: a front, dressed, with shops
          const onSide = (first && above.street) ? above.street : (last && below.street) ? below.street : null;
          if (onSide && !plain && ax < AVENUE.c + 6000) {
            const nz = onSide === above.street ? 1 : -1;   // its face on that street looks this way
            const face = { nx: 0, nz, at: zc + nz * d / 2 };
            // a panel's sign there? its block carries it (open on pillars
            // round it for the "hollow" stop)
            const hero = heroes.find((hh) => hh.street === onSide && hh.face.nz === nz && Math.abs(hh.along - x) < bw / 2 + 400 && !hh.done);
            let opts = { code: nz > 0 ? 4 : 3, shaped: false, minFront: need };
            if (hero) {
              hero.done = true;
              hero.along = x;
              if (hero.st.scene === 'hollow') opts = { ...opts, open: true, level: { v0: hero.st.y - 700, vh: 1700 } };
              else h = Math.max(h, hero.top + 400);
              hero.face = { nx: 0, nz, at: face.at };
            }
            // by a stop with roofs (not under its sign): low, a terrace on top
            const low = !need && !hero && terraceAt(Math.min(side * ax, side * (ax + bw)), Math.max(side * ax, side * (ax + bw)), zc - d / 2, zc + d / 2);
            if (low) { const k = between(0.85, 1); h = low.pin ? low.cap : low.cap * k; opts = { ...opts, terrace: true, flat: !!low.pin }; }
            const b = building(x, zc, bw, d, h, opts);
            if (low?.pin) pinned.push({ x, z: zc, w: bw, d, top: h, stop: low.stop });
            if (hero) heroSign(hero, false);
            dressFace(face, x - bw / 2, x + bw / 2, b.open ? b.open[0] : Math.min(b.frontTop, h));
            continue;
          }
          const b = building(x, zc, bw, d, h, need ? { plain, minFront: need, shaped: false } : { plain });
          if (b.block && !plain) col.blocks.push({ z0: zc + d / 2, z1: zc - d / 2, h });
          // the first of the band, on a side street: its front on it,
          // toward the camera, often carries a screen
          if (first && i > 0 && !plain && ax < 16000 && h > 1600 && chance(0.5)) {
            const banner = chance(0.3);
            const sw = banner ? between(300, 520) : Math.min(bw * 0.8, between(400, 1600));
            const sh = banner ? sw * between(1.8, 3) : sw * between(0.5, 0.75);
            if (h - sh - 200 > 600) screenOn({ nx: 0, nz: 1, at: zc + d / 2 }, x + between(-0.2, 0.2) * (bw - sw), between(600, h - sh - 200), sw, sh,
              { lo: x - bw / 2 + sw / 2 + 40, hi: x + bw / 2 - sw / 2 - 40, y0: 600, y1: h - sh - 200 });
          }
        }
      }
    }
  }
  // the blades of the side streets' fronts, put off until their screens were up
  putLater();
  // any panel's sign still without a front (a gap between blocks): on a pylon
  for (const h of heroes) {
    if (h.street.axis === 'x' && !h.done) { h.done = true; heroSign(h, true); }
  }

  // passageways between two blocks across an avenue, here and there, clear
  // of the avenue's flying lane: glass tubes, or closed ones with windows
  for (const side of [-1, 1]) {
    const cols = columns[side];
    for (let c = 0; c + 1 < cols.length; c++) {
      const a = cols[c], b = cols[c + 1];
      const x0 = a.ax + a.bw, x1 = b.ax;
      if (x1 - x0 < 150) continue;
      for (const blk of a.blocks) {
        if (!chance(0.08 * detail)) continue;
        const z = between(blk.z1 + 150, blk.z0 - 150);
        const other = b.blocks.find((o) => z < o.z0 - 150 && z > o.z1 + 150);
        if (!other) continue;
        const top = Math.min(blk.h, other.h) - 300;
        const ph = between(110, 200), pd = between(140, 260);
        let y = -1;
        for (let t = 0; t < 5 && y < 0; t++) {
          const yy = between(700, top - ph);
          if (yy + ph < top && (a.laneY < 0 || yy > a.laneY + 160 || yy + ph < a.laneY - 160)) y = yy;
        }
        if (y < 0) continue;
        const px = side * (x0 + x1) / 2, span = x1 - x0 + 20;
        if (chance(0.55)) {
          box(KIND.SOLID, px, y, z, span, 14, pd, 0, 0.05, 0.05, 0.055, 0.4);
          box(KIND.GLOW, px, y + ph - 12, z, span - 20, 4, 6, power(z), ...WARM, 2.5);
          glassBox(px, y, z, span, ph, pd, GLASS_COOL, 0.18, 120, 3, 0.06);
        } else {
          const g = facade();
          g.style = 1;
          g.lit = between(0.3, 0.7);
          mass(px, y, z, span, ph, pd, g, false);
        }
        box(KIND.GLOW, px, y - 4, z, span - 30, 4, 12, power(z), ...(chance(0.5) ? [0.85, 0.92, 1] : pick(neon)), 3);
      }
    }
  }

  // ------------------------------------------------------------ jobs' places (built)

  // (what "jobs' places (where)" took the rooms for, drawn now)
  const steelGrey = [0.05, 0.05, 0.055];
  const siteOrange = linearColor('#ff9e64');

  // The rooftop stop's sky deck: a slab out over the street from the roofs
  // that end there (pinned), a glass balustrade round its street side, lit
  // at its foot and its rail, steel struts under it into the wall; on a
  // roof by it, the radome
  for (const { i, st, F, deckY, r } of decks) {
    const street = st.street;
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    const on = state({ type: 'power', delay: waveDelay(cz, cx) });
    box(KIND.SOLID, cx, deckY - 40, cz, r.x1 - r.x0, 40, r.z1 - r.z0, 0, 0.09, 0.09, 0.095, 0.35);
    // (a box by its edge across the street (lat: from the street's middle,
    // on the deck's side) and along it)
    const [d0, d1] = span(F.along(DECK_FROM), F.along(Math.min(DECK_TO, st.room + 200)));
    const edge = (lat0, lat1, a0, a1, y0, y1) => streetBox(street, street.c + F.sideW * lat0, street.c + F.sideW * lat1, a0, a1, y0, y1);
    const put = (b, kind, ...rest) => box(kind, (b.x0 + b.x1) / 2, b.y0, (b.z0 + b.z1) / 2, b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0, ...rest);
    const pane = (b) => glassBox((b.x0 + b.x1) / 2, b.y0, (b.z0 + b.z1) / 2, b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0, GLASS_COOL, 0.2, 260, 3, 0.08);
    const front = street.front;
    // its balustrade: along its street edge, and its two ends
    pane(edge(DECK_IN, DECK_IN + 6, d0, d1, deckY, deckY + 120));
    put(edge(DECK_IN - 2, DECK_IN + 8, d0, d1, deckY + 120, deckY + 124), KIND.GLOW, on, ...siteOrange, 2.8);
    put(edge(DECK_IN, DECK_IN + 10, d0, d1, deckY + 2, deckY + 5), KIND.GLOW, on, 0.85, 0.93, 1, 1.6);
    for (const a of [d0, d1]) {
      pane(edge(DECK_IN, front, a - 3, a + 3, deckY, deckY + 120));
      put(edge(DECK_IN, front, a - 4, a + 4, deckY + 120, deckY + 124), KIND.GLOW, on, ...siteOrange, 2.8);
    }
    // its lit underside's edge, and struts every 500 into the wall, deeper toward it
    put(edge(DECK_IN, DECK_IN + 6, d0, d1, deckY - 46, deckY - 40), KIND.GLOW, on, 0.3, 0.85, 1, 2);
    for (let a = d0 + 150; a < d1; a += 500) {
      for (const [l0, depth] of [[DECK_IN + 200, 40], [front - 520, 130], [front - 260, 260]]) {
        put(edge(l0, front, a - 14, a + 14, deckY - 40 - depth, deckY - 40), KIND.SOLID, 0, ...steelGrey, 0.4);
      }
    }
    // lamps on it, a little light round the panel
    for (let a = d0 + 300; a < d1; a += 700) put(edge(front - 120, front - 100, a - 10, a + 10, deckY, deckY + 90), KIND.GLOW, on, ...WARM, 4);
    const [mx, mz] = street.axis === 'z' ? [street.c + F.sideW * front * 0.5, (d0 + d1) / 2] : [(d0 + d1) / 2, street.c + F.sideW * front * 0.5];
    lights.push({ pos: [mx, deckY + 260, mz], color: WARM, power: 1.4e5, range: 1500, dir: [0, 0, 0], cone: -2, state: on, hero: -1 });

    // the side projects' deck only (not a job's, nor Experience's): Claude on holiday
    if (st.chapter === 'projects') claudeOnHoliday(edge, put, F, deckY, on);

    // the radome (a job's: LMDC's radars): on the roof by the deck that has
    // room for it, nearest a little ahead of the panel and into the
    // building; else on the deck
    if (!st.ticker) continue;
    const target = street.axis === 'z' ? [street.c + F.sideW * (front + 650), F.along(2600)] : [F.along(2600), street.c + F.sideW * (front + 650)];
    const roofs = pinned.filter((p) => p.stop === i && Math.min(p.w, p.d) >= RADOME + 140)
      .sort((p, q) => Math.hypot(p.x - target[0], p.z - target[1]) - Math.hypot(q.x - target[0], q.z - target[1]));
    if (roofs.length) {
      const p = roofs[0], m = RADOME / 2 + 60;
      radome(Math.min(p.x + p.w / 2 - m, Math.max(p.x - p.w / 2 + m, target[0])), p.top + 24, Math.min(p.z + p.d / 2 - m, Math.max(p.z - p.d / 2 + m, target[1])));
    } else {
      const far = F.along(DECK_TO - 400);
      radome(street.axis === 'z' ? street.c + F.sideW * (front - 330) : far, deckY, street.axis === 'z' ? far : street.c + F.sideW * (front - 330));
    }
  }

  // Claude on holiday, on the side projects' sky deck: the mascot of
  // Claude Code (an orange block, four stubby legs, two stubby arms),
  // standing on a sun lounger in black sunglasses, a cocktail glowing on a
  // side table, a lamp in front of them. In blocks, like the rest of the
  // city: the lounger's back in steps. Where the camera
  // at that panel sees it: right of the panel, by the deck's street rail
  // (lat: from the street's middle toward the wall; k: ahead of the stop;
  // y: above the deck). The lounger along the street, Claude facing the camera. On the
  // deck's room (taken by the deck), no random number drawn: the rest of
  // the city stays the same.
  function claudeOnHoliday(edge, put, F, deckY, on) {
    const at = (lat0, lat1, k0, k1, y0, y1) => edge(lat0, lat1, F.along(k0), F.along(k1), deckY + y0, deckY + y1);
    const L0 = 120, L1 = 240;          // the lounger across the deck (its street side, by the rail; its wall side)
    const K0 = 1600, K1 = 1930;        // along: its feet end (the camera's side), its head end
    const teak = [0.22, 0.1, 0.04], white = [0.75, 0.74, 0.7], teal = [0.04, 0.42, 0.48];
    // the lounger: four legs, a teak frame, a striped cushion, its back in
    // five steps rising to its head end
    for (const l of [[L0 + 8, L0 + 20], [L1 - 20, L1 - 8]]) for (const k of [[K0 + 10, K0 + 22], [K1 - 22, K1 - 10]]) put(at(...l, ...k, 0, 36), KIND.SOLID, 0, ...teak, 0.3);
    put(at(L0, L1, K0, K1, 36, 46), KIND.SOLID, 0, ...teak, 0.4);
    for (let k = K0, n = 0; k < K1 - 110; k += 30, n++) put(at(L0 + 6, L1 - 6, k, Math.min(k + 30, K1 - 110), 46, 58), KIND.SOLID, 0, ...(n % 2 ? teal : white), 0.2);
    for (let j = 0; j < 5; j++) put(at(L0 + 6, L1 - 6, K1 - 110 + 22 * j, K1 - 88 + 22 * j, 46, 82 + 24 * j), KIND.SOLID, 0, ...(j % 2 ? teal : white), 0.2);
    // Claude, as its mascot is: a block of orange, a stubby arm each side,
    // four short legs, standing on the lounger's seat, its face to the
    // camera; in black sunglasses, a glint on one
    const c0 = L0 + 10, c1 = L1 - 10;                       // its width across
    const f0 = (K0 + K1 - 110) / 2 - 30, f1 = f0 + 60;      // its depth along (f0: its face)
    for (const l of [[c0 + 6, c0 + 22], [c0 + 30, c0 + 46], [c1 - 46, c1 - 30], [c1 - 22, c1 - 6]]) put(at(...l, f0 + 15, f1 - 15, 58, 82), KIND.SOLID, 0, ...CLAUDE, 0.15);
    put(at(c0, c1, f0, f1, 82, 182), KIND.SOLID, 0, ...CLAUDE, 0.15);
    put(at(c0 - 20, c0, f0 + 15, f1 - 15, 112, 136), KIND.SOLID, 0, ...CLAUDE, 0.15);
    put(at(c1, c1 + 20, f0 + 15, f1 - 15, 112, 136), KIND.SOLID, 0, ...CLAUDE, 0.15);
    for (const l of [[c0 + 10, c0 + 44], [c1 - 44, c1 - 10]]) put(at(...l, f0 - 6, f0, 140, 160), KIND.SOLID, 0, 0.01, 0.01, 0.012, 0.9);
    put(at(c0 + 44, c1 - 44, f0 - 5, f0, 152, 157), KIND.SOLID, 0, 0.01, 0.01, 0.012, 0.9);
    put(at(c0 + 14, c0 + 20, f0 - 8, f0 - 6, 153, 158), KIND.GLOW, on, 1, 1, 1, 3);
    // the side table by the lounger (on the wall's side), a cocktail on it: a
    // glass, its drink glowing orange, a straw, a slice of lemon, a little
    // umbrella
    const t0 = L1 + 40, t1 = L1 + 110, tk0 = K1 - 175, tk1 = K1 - 105;
    put(at((t0 + t1) / 2 - 6, (t0 + t1) / 2 + 6, (tk0 + tk1) / 2 - 6, (tk0 + tk1) / 2 + 6, 0, 80), KIND.SOLID, 0, ...white, 0.4);
    put(at(t0 + 20, t1 - 20, tk0 + 20, tk1 - 20, 0, 4), KIND.SOLID, 0, ...white, 0.4);
    put(at(t0, t1, tk0, tk1, 80, 88), KIND.SOLID, 0, ...teak, 0.5);
    const gl = (t0 + t1) / 2, gk = (tk0 + tk1) / 2;
    const g = at(gl - 12, gl + 12, gk - 12, gk + 12, 88, 150);
    glassBox((g.x0 + g.x1) / 2, g.y0, (g.z0 + g.z1) / 2, g.x1 - g.x0, g.y1 - g.y0, g.z1 - g.z0, GLASS_COOL, 0.18, 1000, 0, 0.05);
    put(at(gl - 9, gl + 9, gk - 9, gk + 9, 90, 132), KIND.GLOW, on, 1, 0.45, 0.08, 1.4);
    put(at(gl + 4, gl + 7, gk - 2, gk + 1, 110, 178), KIND.SOLID, 0, 0.9, 0.2, 0.45, 0.3);       // the straw
    put(at(gl - 16, gl - 10, gk - 9, gk + 9, 136, 152), KIND.SOLID, 0, 0.95, 0.85, 0.15, 0.3);   // the lemon
    put(at(gl - 3, gl - 1, gk + 2, gk + 4, 132, 190), KIND.SOLID, 0, ...white, 0.3);             // the umbrella: its stick...
    put(at(gl - 22, gl + 18, gk - 17, gk + 23, 190, 196), KIND.SOLID, 0, 0.95, 0.3, 0.55, 0.3);  // ...and its top
    // a warm lamp in front of them, a little up (the camera sees them at
    // night, Claude's face lit)
    const m = at(L0, L1, K1 - 330, K1 - 330, 300, 300);
    if (!quiet) lights.push({ pos: [(m.x0 + m.x1) / 2, m.y0, (m.z0 + m.z1) / 2], color: WARM, power: 1.6e5, range: 900, dir: [0, 0, 0], cone: -2, state: on, hero: -1 });
  }

  // A radome on a roof (x, y its base, z): a drum, a dome of white panels in
  // steps, lit from below; a red light blinking on top; its radar sweeping
  // round, a green beam just under the horizon over the roofs (shaders.js
  // searchColor, a radar's)
  function radome(x, y, z) {
    const R = RADOME / 2;
    const on = state({ type: 'power', delay: waveDelay(z, x) + 0.6 });
    box(KIND.SOLID, x, y, z, RADOME * 0.85, 150, RADOME * 0.85, 0, 0.07, 0.07, 0.075, 0.4);
    box(KIND.GLOW, x, y + 150, z, RADOME * 0.87, 5, RADOME * 0.87, on, 0.3, 1, 0.55, 2.5);
    const n = 7, y0 = y + 155;
    for (let k = 0; k < n; k++) {
      const mid = (k + 0.5) / n;
      const half = R * Math.sqrt(1 - mid * mid);
      box(KIND.SOLID, x, y0 + k * R / n, z, 2 * half, R / n + 1, 2 * half, 0, 0.42, 0.43, 0.45, 0.25);
    }
    const blink = state({ type: 'blink', period: 1.6, phase: hash(x * 0.01 + z * 0.003) });
    box(KIND.GLOW, x, y0 + R, z, 18, 18, 18, blink, 1, 0.12, 0.08, 14);
    for (const k of [-1, 1]) {
      lights.push({ pos: [x + k * RADOME * 0.9, y + 60, z + k * RADOME * 0.9], color: [0.8, 0.9, 1], power: 1.6e5, range: 900, dir: [-k, 0.6, -k], cone: 0.2, state: on, hero: -1 });
    }
    // the sweep: a box round all the places its beam turns through
    const oy = y0 + R * 0.6;
    const yEnd = oy + RADAR_REACH * Math.cos(RADAR_TILT);
    const reach = RADAR_REACH * Math.sin(RADAR_TILT) + 200;
    if (!quiet) glass.push(x, yEnd - 100, z, KIND.SEARCH, 2 * reach, oy - yEnd + 200, 2 * reach, 0, x, oy, z, hash(x * 0.003) * Math.PI * 2, RADAR_SPEED, RADAR_TILT, yEnd, 1);
  }

  // the labs at street level, the jobs' boards (their rooms taken before)
  for (const p of pods) labPod(p.face, p.along, p.y, p.kind, null, true);
  for (const b of boards) jobBoard(b);

  // The metro (metroPlan): its decks, rails lit, its halls, pillars,
  // stations, and its trains: on each straight part two of three cars,
  // going the way's way, in and out of the halls at its ends (where they
  // go back to its start: shaders.js SCENE_VS, a car's run)
  if (metroPlan) {
    for (const sg of metroPlan.segs) {
      const put = (b, kind, ...rest) => box(kind, (b.x0 + b.x1) / 2, b.y0, (b.z0 + b.z1) / 2, b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0, ...rest);
      const midA = (sg.from + sg.to) / 2;
      const [mx, mz] = sg.axis ? [sg.lat, midA] : [midA, sg.lat];
      const on = state({ type: 'power', delay: waveDelay(mz, mx) });
      // the deck, its rails lit, its edges
      put(sg.box(-100, 100, sg.from, sg.to, TRACK_Y - 50, TRACK_Y), KIND.SOLID, 0, 0.06, 0.06, 0.065, 0.35);
      for (const l of [-45, 45]) put(sg.box(l - 3, l + 3, sg.from, sg.to, TRACK_Y, TRACK_Y + 4), KIND.GLOW, on, 0.3, 0.85, 1, 1.2);
      for (const l of [-100, 100]) put(sg.box(l - 3, l + 3, sg.from, sg.to, TRACK_Y - 34, TRACK_Y - 22), KIND.GLOW, on, ...siteOrange, 2.2);
      // (its underside lit, seen from the street under it)
      put(sg.box(-30, 30, sg.from, sg.to, TRACK_Y - 54, TRACK_Y - 50), KIND.GLOW, on, 0.3, 0.85, 1, 1.6);
      // its halls: dark steel, a band of frosted windows lit, the mouth
      // the trains go in by framed in light
      for (const [h0, h1, extra] of sg.halls) {
        const [l0, l1] = hallLat(sg, extra);
        put(sg.box(l0, l1, h0, h1, TRACK_Y - 50, TRACK_Y + 360), KIND.SOLID, 0, 0.035, 0.035, 0.04, 0.3);
        put(sg.box(l0 - 3, l1 + 3, h0 + sg.dir * 60, h1 - sg.dir * 60, TRACK_Y + 140, TRACK_Y + 210), KIND.GLOW, on, ...WARM, 0.7);
        // (its roof's edges lit: along both sides, across both ends)
        for (const l of [l0 - 3, l1 + 3]) put(sg.box(l - 4, l + 4, h0, h1, TRACK_Y + 352, TRACK_Y + 360), KIND.GLOW, on, ...siteOrange, 2.2);
        for (const a of [h0, h1]) put(sg.box(l0 - 3, l1 + 3, a - 4, a + 4, TRACK_Y + 352, TRACK_Y + 360), KIND.GLOW, on, ...siteOrange, 2.2);
        const mouth = Math.abs(h0 - sg.from) < 1 ? h1 : h0;   // its end toward the open track
        for (const l of [-80, 80]) put(sg.box(l - 5, l + 5, mouth - 6, mouth + 6, TRACK_Y, TRACK_Y + 180), KIND.GLOW, on, 0.85, 0.93, 1, 2.5);
        put(sg.box(-85, 85, mouth - 6, mouth + 6, TRACK_Y + 180, TRACK_Y + 188), KIND.GLOW, on, 0.85, 0.93, 1, 2.5);
      }
      // its pillars, a lit band at their head
      for (const a of sg.pillars) {
        put(sg.box(-35, 35, a - 35, a + 35, 0, TRACK_Y - 50), KIND.SOLID, 0, 0.05, 0.05, 0.055, 0.35);
        put(sg.box(-60, 60, a - 60, a + 60, TRACK_Y - 110, TRACK_Y - 50), KIND.SOLID, 0, 0.06, 0.06, 0.065, 0.35);
      }
      // its stations: a platform between the track and the front (into
      // it), its edge lit yellow, a canopy over it and the track, its
      // posts against the front, lamps under it, the station's name
      // hanging from it over the track, toward the camera coming
      for (const stn of sg.stations) {
        const a0 = stn.at - STATION_L / 2, a1 = stn.at + STATION_L / 2, k = stn.wall;
        put(sg.box(k * 110, k * 330, a0, a1, TRACK_Y - 50, TRACK_Y + 10), KIND.SOLID, 0, 0.08, 0.08, 0.085, 0.3);
        put(sg.box(k * 108, k * 120, a0, a1, TRACK_Y + 10, TRACK_Y + 13), KIND.GLOW, on, 1, 0.8, 0.2, 2);
        put(sg.box(k * 330, -k * 120, a0 - 40, a1 + 40, TRACK_Y + 330, TRACK_Y + 350), KIND.SOLID, 0, ...steelGrey, 0.3);
        for (const a of [a0 + 60, stn.at, a1 - 60]) put(sg.box(k * 300, k * 320, a - 10, a + 10, TRACK_Y + 10, TRACK_Y + 330), KIND.SOLID, 0, ...steelGrey, 0.3);
        put(sg.box(k * 150, k * 290, a0 + 40, a1 - 40, TRACK_Y + 322, TRACK_Y + 328), KIND.GLOW, on, ...WARM, 2.4);
        const width = Math.min(620, 90 + stn.name.length * 46), height = width * aspect(stn.name, false);
        const facing = -sg.dir;   // its face toward the camera coming
        // (over the track and the platform, short of the front: TRACK_IN
        // from the street's middle, its front 1000)
        const sl = k * Math.min(0, 170 - width / 2);
        const sb = sg.box(sl - 4, sl + 4, stn.at - width / 2, stn.at + width / 2, TRACK_Y + 316 - height, TRACK_Y + 316);
        // (a sign seen along the street: thin along it)
        const [sx, sz] = sg.axis ? [width, 12] : [12, width];
        const [cx, cz] = [(sb.x0 + sb.x1) / 2, (sb.z0 + sb.z1) / 2];
        const lp = sg.axis ? [cx, TRACK_Y + 250, cz + facing * 200] : [cx + facing * 200, TRACK_Y + 250, cz];
        sign(cx, sb.y0, cz, sx, height, sz, stn.name, false, [0.9, 0.95, 1], -5, lp, sg.axis ? [0, -0.2, facing] : [facing, -0.2, 0], -0.2, 1.1e5, { fixed: true }, on);
        const [px, pz] = sg.axis ? [sg.lat + k * 100, stn.at] : [stn.at, sg.lat + k * 100];
        lights.push({ pos: [px, TRACK_Y + 250, pz], color: WARM, power: 1.4e5, range: 1300, dir: [0, 0, 0], cone: -2, state: on, hero: -1 });
      }
      // its trains
      const run = sg.length - HALL, speed = sg.dir * TRAIN_SPEED;
      const base = (sg.from + sg.to) / 2;
      const part = (off, y, sAlong, sAcross, sy, color, strength, phase) => {
        const a = base + off;
        const [px, pz] = sg.axis ? [sg.lat, a] : [a, sg.lat];
        const [sx, sz] = sg.axis ? [sAcross, sAlong] : [sAlong, sAcross];
        box(KIND.MOVER, px, y, pz, sx, sy, sz, 0, ...color, strength, sg.axis, speed, run, phase);
      };
      const trains = Math.max(2, Math.round(run / TRAIN_EVERY));
      for (let t = 0; t < trains; t++) {
        for (let j = 0; j < 3; j++) {
          const phase = ((t * run / trains - sg.dir * j * CAR_GAP) % run + run) % run;
          part(0, TRACK_Y + 12, CAR_L, 130, 120, [0.05, 0.055, 0.07], -1, phase);
          part(0, TRACK_Y + 62, CAR_L - 40, 136, 34, [0.8, 0.9, 1], 1.4, phase);
          part(0, TRACK_Y + 132, CAR_L * 0.8, 24, 3, siteOrange, 2.2, phase);
          if (j === 0) part(sg.dir * CAR_L / 2, TRACK_Y + 34, 6, 110, 18, [1, 0.96, 0.88], 7, phase);
          if (j === 2) part(-sg.dir * CAR_L / 2, TRACK_Y + 34, 6, 110, 18, [1, 0.12, 0.08], 4, phase);
        }
      }
    }
  }

  // A job's sign on a roof (route.js `sign`): on a terrace roof ahead of
  // its panel (across the street from it, the widest across the way, then
  // the nearest a little past it), big letters facing the camera coming, up on a steel frame tall
  // enough to be seen from the panel (the roofs round it are low, well
  // under the camera's eye), strings of bulbs over the terrace
  for (const st of stops) {
    if (!st.sign) continue;
    const F = stopFrame(st);
    const ahead = (t) => (t.x - st.x) * F.fwd[0] + (t.z - st.z) * F.fwd[1];
    const acrossOf = (t) => (F.zAxis ? t.w : t.d);   // its size across the way
    const target = [st.x + F.fwd[0] * 2200, st.z + F.fwd[1] * 2200];
    // (across the street from the panel first: on its side, the panel hides it)
    const across0 = (t) => ((t.x - st.x) * F.out[0] + (t.z - st.z) * F.out[1] < 0 ? 0 : 1);
    const roof = terraced.filter((t) => ahead(t) > 1200 && ahead(t) < 4200 && Math.hypot(t.x - st.x, t.z - st.z) < 4500 && acrossOf(t) > 450)
      .sort((p, q) => across0(p) - across0(q) || acrossOf(q) - acrossOf(p) || Math.hypot(p.x - target[0], p.z - target[1]) - Math.hypot(q.x - target[0], q.z - target[1]))[0];
    if (!roof) continue;
    const across = acrossOf(roof);
    const width = Math.min(1100, across + 200), height = width * aspect(st.sign, false);
    const deck = roof.top + 20;
    // (at the roof's far end, the most in view)
    const deep = F.zAxis ? roof.d : roof.w;   // the roof along the way
    const cx = roof.x + F.fwd[0] * (deep / 2 - 100), cz = roof.z + F.fwd[1] * (deep / 2 - 100);
    const y = Math.max(deck + 160, st.y - 700 - height);
    const on = state({ type: 'sign', delay: waveDelay(cz, cx) + 0.8, temper: 'steady', seed: 0 });
    // (seen along the way: thin along it, its face toward the camera coming)
    const [sx, sz] = F.zAxis ? [width, 16] : [16, width];
    sign(cx, y, cz, sx, height, sz, st.sign, false, siteOrange, 9,
      [cx - F.fwd[0] * 400, y + height / 2, cz - F.fwd[1] * 400], [-F.fwd[0], -0.3, -F.fwd[1]], -0.2, 3e5 * width / 1000, { fixed: true }, on);
    // its frame behind it: posts from the roof, bars across every 260
    const back = [cx + F.fwd[0] * 50, cz + F.fwd[1] * 50];
    for (const t of [-0.42, 0, 0.42]) {
      const [px, pz] = F.zAxis ? [cx + t * width, back[1]] : [back[0], cz + t * width];
      box(KIND.SOLID, px, deck, pz, 22, y + height + 20 - deck, 22, 0, ...steelGrey, 0.3);
    }
    for (let yy = deck + 150; yy < y + height + 20; yy += 260) {
      box(KIND.SOLID, back[0], yy, back[1], F.zAxis ? width : 12, 12, F.zAxis ? 12 : width, 0, ...steelGrey, 0.3);
    }
    box(KIND.SOLID, back[0], y + height + 10, back[1], F.zAxis ? width : 12, 12, F.zAxis ? 12 : width, 0, ...steelGrey, 0.3);
    // strings of bulbs from its frame down to the terrace's near edge,
    // sagging, in the neon colours
    const bulbs = state({ type: 'power', delay: waveDelay(cz, cx) + 1 });
    for (let s = 0; s < 3; s++) {
      const l = (s - 1) * across * 0.35;       // across the way
      const n = 16;
      for (let b = 0; b <= n; b++) {
        const t = b / n, dist = t * (deep - 160);   // from the sign toward the camera
        const yy = y - 20 - (y - 20 - deck - 200) * t - 70 * 4 * t * (1 - t);
        const [bx, bz] = F.zAxis ? [roof.x + l, cz - F.fwd[1] * dist] : [cx - F.fwd[0] * dist, roof.z + l];
        box(KIND.GLOW, bx, yy, bz, 10, 10, 10, bulbs, ...neon[(b + s) % neon.length], 5);
      }
    }
  }

  // ------------------------------------------------------------ footbridges (built)

  // A footbridge (bridges, above): a deck from front to front, girders
  // under it, lit strips; on it a walk between glass balustrades, lamps,
  // and a glass canopy on stepped arches, or a glass tube, or a truss each
  // side; a lit portal where it goes into each building; a sign on its
  // face toward the camera. The panel's: a rail under it, lit, where the
  // panel hangs; the deck goes a little past it toward the camera, and
  // nothing hangs lower than the rail in front of the panel.
  function footbridge(br) {
    const { street, at, y, d, toward, style, stop } = br;
    const zAxis = street.axis === 'z';
    const reach = street.front + (zAxis ? 60 : 220);   // into the buildings
    const span = 2 * reach;
    // a box: `a` across the street (from its middle), `b` along it from
    // `at` (toward the camera's side), sizes the same way
    const put = (a, bb) => (zAxis ? [street.c + a, at + toward * bb] : [at + toward * bb, street.c + a]);
    const size = (sa, sb) => (zAxis ? [sa, sb] : [sb, sa]);
    const part = (kind, a, yy, bb, sa, sy, sb, ...rest) => {
      const [x, z] = put(a, bb), [sx, sz] = size(sa, sb);
      return box(kind, x, yy, z, sx, sy, sz, ...rest);
    };
    const pane = (a, yy, bb, sa, sy, sb, ...rest) => {
      const [x, z] = put(a, bb), [sx, sz] = size(sa, sb);
      glassBox(x, yy, z, sx, sy, sz, ...rest);
    };
    const [wx, wz] = put(0, 0);
    const st = power(wz, wx);
    const steel = [0.05, 0.05, 0.055];
    const c = stop ? neon[1] : chance(0.5) ? [0.85, 0.92, 1] : pick(neon);
    const b0 = stop ? 60 - d / 2 : 0;          // the deck's middle, along
    const top = y + 60;                        // the walk
    // the deck, its lit edges, the girders, the strips under it
    part(KIND.SOLID, 0, y, b0, span, 60, d, 0, ...steel, 0.4);
    // (what of the panels behind it it hides: from its girders up to the
    // roof of its walk, its glass too: a panel is drawn over the city, it
    // can't be seen dimmed through glass, it would look in front of it;
    // an open truss is seen through above the balustrades; the panel
    // hanging under it is not behind it, cv.js leaves it out)
    const panel = stop ? stops.indexOf(stop) : -1;
    const block = (a, sa, bb, sb, y0, top) => {
      const [x, z] = put(a, bb), [sx, sz] = size(sa, sb);
      occluders.push({ x0: x - sx / 2, x1: x + sx / 2, z0: z - sz / 2, z1: z + sz / 2, y0, top, panel });
    };
    const hides = (a, sa, roof) => {
      block(a, sa, b0, d, y - (stop ? 22 : 90), y + 60 + roof);
      // (carrying a panel, under its deck: deeper than its shallow girder
      // in front, the strip in the middle and the girder at the back)
      if (stop) {
        block(a, sa, 0, 30, y - 31, y);
        block(a, sa, b0 - (d / 2 - 40), 40, y - 90, y);
      }
    };
    if (style !== 0) hides(0, span, style === 1 ? 320 : 116);
    for (const k of [-1, 1]) {
      part(KIND.GLOW, 0, y + 6, b0 + k * (d / 2 + 2), span - 40, 5, 4, st, ...c, 3);
      const shallow = stop && k > 0;   // in front of the panel: no deeper than the rail
      part(KIND.SOLID, 0, y - (shallow ? 22 : 90), b0 + k * (d / 2 - 40), span, shallow ? 22 : 90, 40, 0, ...steel, 0.3);
      part(KIND.GLOW, 0, y - 3, b0 + k * d * 0.16, span - 120, 3, 6, st, 0.85, 0.92, 1, 2.2);
    }
    if (stop) {
      part(KIND.SOLID, 0, y - 26, 0, span - 240, 26, 30, 0, 0.03, 0.03, 0.035, 0.5);
      part(KIND.GLOW, 0, y - 31, 0, span - 260, 5, 10, st, ...c, 4);
    }
    // the walk: balustrades, a handrail lit, lamps
    for (const k of [-1, 1]) {
      pane(0, top, b0 + k * (d / 2 - 8), span, 110, 6, GLASS_COOL, 0.18, 300, 3, 0.08);
      part(KIND.GLOW, 0, top + 112, b0 + k * (d / 2 - 8), span, 4, 8, st, ...c, 2.5);
      for (let a = -reach + 260; a < reach - 200; a += 480) {
        part(KIND.SOLID, a, top, b0 + k * (d / 2 - 34), 10, 230, 10, 0, ...steel, 0.3);
        part(KIND.GLOW, a, top + 230, b0 + k * (d / 2 - 34), 22, 10, 22, st, ...WARM, 6);
      }
    }
    if (style === 0) {
      // a glass canopy on arches, in steps, their ribs lit
      const n = 8, w = span / n;
      for (let i = 0; i < n; i++) {
        const a = -reach + (i + 0.5) * w;
        const h = 330 + 240 * Math.sin(Math.PI * (i + 0.5) / n);
        hides(a, w + 2, h + 14);
        pane(a, top + h, b0, w + 2, 10, d - 30, GLASS_COOL, 0.22, 120, 4, 0.06);
        for (const k of [-1, 1]) {
          part(KIND.GLOW, a, top + h + 10, b0 + k * (d / 2 - 15), w + 2, 4, 6, st, ...c, 3);
          part(KIND.SOLID, a - w / 2, top, b0 + k * (d / 2 - 15), 12, h + 10, 12, 0, ...steel, 0.3);
        }
      }
    } else if (style === 1) {
      // a glass tube, lit inside
      pane(0, top, b0, span, 320, d - 16, GLASS_COOL, 0.2, 110, 4, 0.08);
      part(KIND.GLOW, 0, top + 312, b0, span - 60, 4, d * 0.4, st, ...c, 2.5);
    } else {
      // open, a truss each side
      for (const k of [-1, 1]) {
        part(KIND.SOLID, 0, top + 270, b0 + k * (d / 2 - 10), span, 22, 22, 0, ...steel, 0.4);
        part(KIND.GLOW, 0, top + 292, b0 + k * (d / 2 - 10), span, 3, 6, st, ...c, 2.5);
        for (let a = -reach + 150; a < reach; a += 300) part(KIND.SOLID, a, top, b0 + k * (d / 2 - 10), 14, 270, 14, 0, ...steel, 0.3);
      }
    }
    // a portal where it goes into each building: a frame, lit, the light inside
    for (const e of [-1, 1]) {
      const a = e * (street.front + (zAxis ? 0 : 40));
      part(KIND.SOLID, a - e * 20, top + 430, b0, 40, 50, d + 60, 0, ...steel, 0.4);
      for (const k of [-1, 1]) part(KIND.SOLID, a - e * 20, y - 90, b0 + k * (d / 2 + 15), 40, 620, 30, 0, ...steel, 0.4);
      part(KIND.GLOW, a - e * 42, top + 424, b0, 4, 5, d, st, ...c, 4);
      part(KIND.GLOW, a - e * 3, top, b0, 4, 410, d - 40, st, ...WARM, 0.9);
    }
    // a sign on its face toward the camera (the panel's: on the other side
    // of the street from the panel)
    const word = stop?.words.length ? pick(stop.words) : pick(HORIZONTAL);
    const sh = 120, sw = Math.min(reach * 0.6, sh / aspect(word, false));
    let a = between(-0.35, 0.35) * reach;
    if (stop) {
      const side = zAxis ? Math.sign(Math.cos(stop.yaw) * stop.side) : Math.sign(-Math.sin(stop.yaw) * stop.side);
      a = -side * reach * 0.42;
    }
    const [sx, sz] = put(a, b0 + d / 2 + 8), [ssx, ssz] = size(sw, 10);
    const [lx, lz] = put(a, b0 + d / 2 + 300);
    const color = pick(neon);
    sign(sx, y - 95, sz, ssx, sh, ssz, word, false, color, between(5, 9), [lx, y - 40, lz],
      zAxis ? [0, -0.2, toward] : [toward, -0.2, 0], -0.1, 0.6e5, { range: 1600 });
    // light on the walk, and under it
    const [mx, mz] = put(0, b0);
    lights.push({ pos: [mx, top + 220, mz], color: WARM, power: 1.6e5, range: 1800, dir: [0, 0, 0], cone: -2, state: st, hero: -1 });
    if (stop) lights.push({ pos: [mx, y - 160, mz], color: c, power: 1.2e5, range: 1400, dir: [0, 0, 0], cone: -2, state: st, hero: -1 });
  }
  // the bridges whose both ends found a building (all of them, normally)
  for (const br of bridges) if (br.ends.every((e) => e.met)) footbridge(br);

  // ------------------------------------------------------------ the credits

  // The credits (route.js credits): a billboard sticking out of a front,
  // facing the camera coming, the site's copyright on it in big pixels,
  // two lines (creditLines), round them a snake crawling the border
  // (shaders.js screenColor, programs 20 and 21). They switch on, pixel by
  // pixel, when the camera comes (a 'finale' state: renderer.js). Steel
  // arms from the front, lamps over it.
  {
    const cr = theCredits;
    const W = cr.width, H = cr.height, P = 8;    // P: its LEDs' pitch (shaders.js credits)
    const x0 = cr.x - W / 2, y0 = cr.y - H / 2;
    const on = state({ type: 'finale' });
    const st = power(cr.z, cr.x);
    const orange = linearColor('#ff9e64'), cyan = linearColor('#2ac3de');
    // the board: behind, the snake's screen; in front, the two lines
    box(KIND.SOLID, cr.x, y0 - 40, cr.z - 32, W + 80, H + 80, 40, 0, 0.03, 0.03, 0.035, 0.3);
    box(KIND.SCREEN, cr.x, y0, cr.z, W, H, 24, on, ...cyan, 21);
    const lines = creditLines.filter((l) => l);
    const lw = W - 18 * P;   // the lines: 9 LEDs in from each side
    const heights = lines.map((l, i) => Math.round(Math.min(H * 0.34, lw * aspect(l, false) * (i ? 0.8 : 1)) / P) * P);
    const gap = 4 * P, total = heights.reduce((s, h) => s + h, 0) + gap * (lines.length - 1);
    let ly = y0 + Math.round((H - total) / 2 / P) * P + total;
    lines.forEach((text, i) => {
      ly -= heights[i];
      const w = Math.round(Math.min(lw, heights[i] / aspect(text, false) * 1.15) / P) * P;
      const offset = box(KIND.SCREEN, x0 + Math.round((W - w) / 2 / P) * P + w / 2, ly, cr.z + 8, w, heights[i], 24, on, ...(i ? cyan : orange), 20);
      words.push({ offset, word: { text, vertical: false } });
      ly -= gap;
    });
    // its frame, lit
    for (const [yy, hh] of [[y0 - 16, 6], [y0 + H + 10, 6]]) box(KIND.GLOW, cr.x, yy, cr.z + 6, W + 40, hh, 8, st, ...orange, 2.5);
    for (const k of [-1, 1]) box(KIND.GLOW, cr.x + k * (W / 2 + 17), y0 - 16, cr.z + 6, 6, H + 32, 8, st, ...orange, 2.5);
    // the arms, from the front, over and under it; posts at its far end
    const front = MAIN.c + cr.side * MAIN.front, far = cr.x - cr.side * (W / 2 + 60);
    const armX = (front + far) / 2, armW = Math.abs(far - front) + 120;
    for (const yy of [y0 - 90, y0 + H + 40]) box(KIND.SOLID, armX, yy, cr.z - 30, armW, 50, 50, 0, 0.04, 0.04, 0.045, 0.4);
    box(KIND.SOLID, far, y0 - 90, cr.z - 30, 40, H + 180, 40, 0, 0.04, 0.04, 0.045, 0.4);
    // a stay from high on the front to the arms' far end, in steps
    for (let k = 1; k <= 4; k++) {
      const t = k / 5;
      box(KIND.SOLID, front + (far - front) * t, y0 + H + 90 + (1 - t) * 700, cr.z - 30, 24, 110, 24, 0, 0.04, 0.04, 0.045, 0.4);
    }
    // lamps over it, on short arms, lighting it
    for (let k = 0; k < 5; k++) {
      const lx = x0 + (k + 0.5) * W / 5;
      box(KIND.SOLID, lx, y0 + H + 80, cr.z + 40, 10, 10, 140, 0, 0.04, 0.04, 0.045, 0.4);
      box(KIND.GLOW, lx, y0 + H + 66, cr.z + 110, 34, 14, 22, st, ...WARM, 5);
    }
    lights.push({ pos: [cr.x, cr.y, cr.z + 500], color: [1, 0.7, 0.5], power: 7e5, range: 3200, dir: [0, -0.1, 1], cone: -0.1, state: on, hero: -1 });
    lights.push({ pos: [cr.x, y0 + H + 60, cr.z + 160], color: WARM, power: 1.5e5, range: 1200, dir: [0, -1, 0], cone: 0.3, state: st, hero: -1 });
  }

  // ------------------------------------------------------------ street furniture

  // Street lamps: a pole on the kerb, an arm over the road, a warm light,
  // in rows along the streets of the way. Their light on the street is
  // computed by the shader from the rows (shaders.js lampLight), so all of
  // them light it, as far as can be seen. A row: along z (axis 0) or x
  // (1), its line across (c), its first lamp (from), the step, how many;
  // lamp k of a row has the state base + k (a few are broken).
  // (hide(a): a lamp left out there, off, its random numbers drawn all the
  // same: by a panel at street level)
  function lampRow(axis, c, from, to, side, skip, hide = () => false) {
    const dir = Math.sign(to - from);
    const base = states.length;
    let count = 0;
    for (let a = from; (to - a) * dir > 0; a += dir * LAMP_STEP, count++) {
      if (skip(a)) { state({ type: 'off' }); continue; }
      const [px, pz] = axis ? [a, c + side * 170] : [c + side * 170, a];
      const st = state({ type: 'lamp', delay: axis ? powerDelay(c, a) : powerDelay(a, c), temper: chance(0.07) ? 'broken' : 'steady', seed: rand() * 100 });
      const hidden = hide(a);
      if (hidden) { states[st] = { type: 'off' }; quiet++; }
      box(KIND.SOLID, px, 0, pz, 16, 560, 16, 0, 0.05, 0.05, 0.05, 0.4);
      const [ax, az] = axis ? [a, c + side * 80] : [c + side * 80, a];
      box(KIND.SOLID, ax, 548, az, axis ? 12 : 190, 10, axis ? 190 : 12, 0, 0.05, 0.05, 0.05, 0.4);
      const [hx, hz] = axis ? [a, c] : [c, a];
      box(KIND.GLOW, hx, 538, hz, axis ? 28 : 70, 10, axis ? 70 : 28, st, ...lampColor, 16);
      if (hidden) quiet--;
    }
    lampRows.push({ axis, c, from, step: dir * LAMP_STEP, count, base });
  }
  for (const st of [MAIN, AVENUE]) {
    for (const side of [-1, 1]) lampRow(0, st.c + side * (st.road - 100), firstZ - 300, endZ, side, (z) => inCrossing(z, 120), (z) => groundClear(st, side, z));
  }
  for (const st of SIDES) {
    const inStreet = (x) => Math.abs(x - MAIN.c) < MAIN.front + 120 || Math.abs(x - AVENUE.c) < AVENUE.front + 120;
    for (const side of [-1, 1]) lampRow(1, st.c + side * (st.road - 100), MAIN.c - 9000, AVENUE.c + 9000, side, inStreet);
  }

  // ------------------------------------------------------------ traffic

  // A car: moving along z (axis 1) or x (axis 0) at `speed`, back to the
  // start of its run when it reaches the end (shaders.js SCENE_VS). Its
  // body (shaded: strength < 0), a white light at its front, a red one at
  // its back; a flying one has a neon strip on its roof, seen from above.
  function car(x, y, z, axis, speed, run, phase, { scale = 1, flying = true } = {}) {
    const dir = Math.sign(speed);
    const L = (flying ? 110 : 400) * scale, W = (flying ? 46 : 170) * scale, H = (flying ? 20 : 55) * scale;
    const part = (along, yy, sAlong, sAcross, sy, color, strength) => {
      const [px, pz] = axis ? [x, z + along] : [x + along, z];
      const [sx, sz] = axis ? [sAcross, sAlong] : [sAlong, sAcross];
      box(KIND.MOVER, px, yy, pz, sx, sy, sz, 0, ...color, strength, axis, speed, run, phase);
    };
    const grey = between(0.03, 0.08);
    part(0, y, L, W, H, [grey, grey, grey * 1.15], -1);
    if (flying) part(0, y + H, L * 0.7, W * 0.25, 3 * scale, pick(neon), 3);
    else part(-dir * L * 0.05, y + H, L * 0.55, W * 0.85, H * 0.7, [grey * 0.7, grey * 0.7, grey * 0.8], -1);
    part(dir * L / 2, y + H * 0.3, 6 * scale, W * 0.9, H * 0.35, [1, 0.96, 0.88], flying ? 9 : 7);
    part(-dir * L / 2, y + H * 0.3, 6 * scale, W * 0.9, H * 0.35, [1, 0.12, 0.08], flying ? 6 : 4);
  }

  // the lanes along the way's streets, at their levels (clear of the
  // panels): each way, both directions, a few far above too
  const run = firstZ - lastZ;
  for (const st of STREETS) {
    const levels = st.lanes.filter((y) => y < 7000);
    const lanes = Math.round(10 * detail);
    for (let k = 0; k < lanes; k++) {
      const dir = k % 2 ? 1 : -1;
      const off = dir * between(120, st.road - 140);
      const y = levels[Math.floor(k / 2) % levels.length] + between(-40, 40);
      const speed = dir * between(700, 1500);
      const cars = Math.round(between(14, 34) * detail);
      for (let i = 0; i < cars; i++) {
        if (st.axis === 'z') car(st.c + off + between(-25, 25), y, midZ, 1, -speed, run, (i + rand() * 0.6) / cars * run);
        else if (i < cars * 0.6) car(AVENUE.c / 2, y, st.c + off + between(-25, 25), 0, speed, 24000, (i + rand() * 0.6) / (cars * 0.6) * 24000);
      }
    }
    // on the ground, keeping right
    for (const lane of [-0.55, -0.2, 0.2, 0.55]) {
      const speed = (lane < 0 ? 1 : -1) * between(450, 800);
      const cars = Math.round(14 * detail);
      for (let i = 0; i < cars; i++) {
        if (st.axis === 'z') car(st.c + lane * st.road + between(-12, 12), 4, midZ, 1, speed, run, (i + rand() * 0.7) / cars * run, { flying: false });
        else if (i < cars * 0.6) car(AVENUE.c / 2, 4, st.c - lane * st.road, 0, -speed, 24000, (i + rand() * 0.7) / (cars * 0.6) * 24000, { flying: false });
      }
    }
  }
  // across the other side streets, stacked (clear of the panels of the
  // main street and the avenue), and their ground traffic
  const crossLevels = CANDIDATES.filter((y) => y < 7000 && [MAIN, AVENUE].every((st) => y < st.band[0] - 150 || y > st.band[1] + 150));
  for (const c of crossings) {
    if (c.street || plainAt(c.z)) continue;
    for (const level of crossLevels.slice(0, 4)) {
      if (!chance(0.75)) continue;
      for (const k of [-1, 1]) {
        const speed = k * between(500, 1100);
        for (let i = 0; i < 6 * detail; i++) car(0, level + between(-30, 30), c.z + k * 90, 0, speed, 50000, rand() * 50000);
      }
    }
    for (const k of [-1, 1]) {
      const speed = k * between(400, 700);
      for (let i = 0; i < 6 * detail; i++) car(0, 4, c.z - k * 150, 0, speed, 40000, rand() * 40000, { flying: false });
    }
  }
  // across the streets over the roofs, here and there: over all the roofs
  // on their way
  for (let z = firstZ - between(2000, 4000); z > lastZ + 2000; z -= between(2500, 5000)) {
    if (inCrossing(z, 400) || nearBridge(MAIN, z, 800) || nearBridge(AVENUE, z, 800)) continue;
    let roofs = 0;
    for (const f of footprints) {
      if (f.z0 < z + 100 && f.z1 > z - 100 && f.x0 < 18000 && f.x1 > -15000) roofs = Math.max(roofs, f.top);
    }
    if (roofs > 14000) continue;
    const y = roofs + 500;
    for (const k of [-1, 1]) {
      const speed = k * between(600, 1200);
      for (let i = 0; i < 10 * detail; i++) car(AVENUE.c / 2, y, z + k * 70, 0, speed, 34000, rand() * 34000);
    }
  }
  // along the avenues between the blocks, low between their fronts
  for (const side of [-1, 1]) {
    const cols = columns[side];
    for (let c = 0; c + 1 < cols.length; c++) {
      const gap = cols[c + 1].ax - (cols[c].ax + cols[c].bw);
      if (cols[c].laneY < 0 || cols[c].ax < FRONT + 3500 || cols[c].ax > DETAIL_X || !chance(0.6 * detail)) continue;
      const x = side * (cols[c].ax + cols[c].bw + gap / 2);
      const y = cols[c].laneY;
      for (const k of [-1, 1]) {
        const speed = k * between(600, 1300);
        const cars = Math.round(14 * detail);
        for (let i = 0; i < cars; i++) car(x + k * gap * 0.18, y + k * 40, midZ, 1, speed, run, rand() * run, { scale: 1.3 });
      }
    }
  }
  // a few high over the city, far off
  for (let k = 0; k < 6 * detail; k++) {
    const x = (chance(0.5) ? 1 : -1) * between(3500, 16000);
    const y = between(9000, 14000);
    const speed = (chance(0.5) ? 1 : -1) * between(600, 1400);
    for (let i = 0; i < 20; i++) car(x, y, midZ, 1, speed, run, rand() * run, { scale: 1.6 });
  }

  // ------------------------------------------------------------ searchlights

  // On the roofs of a few buildings by the main street, below the clouds:
  // a searchlight sweeping the sky in a slow circle, like at a premiere
  // (shaders.js searchColor and SKY_FS: its beam in the haze, its spot on
  // the clouds). From a stop the camera sees the sky only at the end of
  // the street: for each stop of the main road, one on a roof far down the
  // street ahead of it (SEARCH_AHEAD), by its fronts, its beam rising into
  // that strip of sky. The tallest there; far apart; no random number drawn
  // (the rest of the city stays the same).
  const searchlights = [];   // { pos [x, y, z], phase, speed, tilt }
  {
    const roofs = [];
    for (const i of route.main) {
      const st = stops[i];
      const ahead = footprints.filter((f) => {
        const x = (f.x0 + f.x1) / 2, z = (f.z0 + f.z1) / 2;
        return f.top > SEARCH_LOW && f.top < SEARCH_HIGH && z < st.z - SEARCH_AHEAD[0] && z > st.z - SEARCH_AHEAD[1]
          && Math.abs(x - MAIN.c) > MAIN.front && Math.abs(x - MAIN.c) < MAIN.front + SEARCH_NEAR;
      }).sort((a, b) => b.top - a.top);
      roofs.push(...ahead.slice(0, 3));
    }
    for (const f of roofs) {
      if (searchlights.length >= SEARCH_COUNT) break;
      const x = (f.x0 + f.x1) / 2, z = (f.z0 + f.z1) / 2;
      if (searchlights.some((l) => Math.hypot(l.pos[0] - x, l.pos[2] - z) < SEARCH_APART)) continue;
      const k = searchlights.length;
      const y = f.top + 120;
      searchlights.push({ pos: [x, y, z], phase: hash(k * 7.31 + 1.7) * Math.PI * 2, speed: (k % 2 ? 1 : -1) * (0.09 + 0.05 * hash(k * 3.17)), tilt: 0.32 + 0.18 * hash(k * 5.71) });
      // its beam below the clouds: a box round all the places it turns
      // through, drawn with the glass (shaders.js searchColor; above the
      // clouds, the sky's)
      const l = searchlights[k], reach = (CLOUDS - y) * Math.tan(l.tilt) + 300;
      if (!quiet) glass.push(x, y, z, KIND.SEARCH, 2 * reach, CLOUDS - y, 2 * reach, 0, x, y, z, l.phase, l.speed, l.tilt, CLOUDS, 0);
      // its lamp: a drum on a stand, its lens lit
      box(KIND.SOLID, x, f.top, z, 60, 80, 60, 0, 0.05, 0.05, 0.055, 0.3);
      box(KIND.SOLID, x, f.top + 80, z, 150, 90, 150, 0, 0.07, 0.07, 0.075, 0.5);
      box(KIND.GLOW, x, f.top + 170, z, 110, 14, 110, 0, 0.85, 0.9, 1, 12);
    }
  }

  // ------------------------------------------------------------ finishing

  // the screen that flicks through the ads: put on purpose across the
  // street from the first panel (on its side, the panel hides it and
  // crowds the view), in the middle of the view from there (surfSpot);
  // else one of the screens made (surfCandidates): its program, and no
  // caption, the nearest seen from the camera at the first panel (if none
  // is, the nearest)
  const seen = (c) => {
    const ahead = first.z + SURF_EYE - c.z;
    return Math.abs(Math.atan2(c.y - first.y, ahead) + 0.07) < SURF_UP && Math.abs(Math.atan2(c.x - first.x, ahead)) < SURF_SIDE;
  };
  const nearFirst = (a, b) => Math.hypot(a.x - first.x, a.z - first.z) - Math.hypot(b.x - first.x, b.z - first.z);
  const placed = surfSpot();
  const surf = placed !== null ? null : surfCandidates.filter(seen).sort(nearFirst)[0] ?? surfCandidates.sort(nearFirst)[0];
  if (placed !== null) enlargeSurf(placed);
  if (surf) {
    data[surf.offset + 11] = SURF;
    words.splice(words.findIndex((w) => w.offset === surf.offset), 1);
    enlargeSurf(surf.offset);
  }

  // The screen that flicks through the ads, made big (SURF_BIG wide,
  // SURF_TALL high): from its near end, it grows ahead along its front,
  // across the buildings there, as far as a front high enough to hang it
  // on goes (an alley up to SURF_ALLEY wide bridged). What hangs in front
  // of it goes, but for a flat sign, which moves up over it if a front is
  // there for it and nothing in its way. Its light, one for its new size.
  // (After all is made, nothing random drawn: the rest of the city stays
  // the same.)
  // A spot for it on the front across from the first panel: its near end
  // SURF_NEAR to SURF_NEAR_MAX ahead of the panel, its bottom at
  // SURF_LOW... (from the view's middle down), where the front goes up
  // high enough over SURF_MIN at least; there, a small screen and its frame (as
  // screenOn makes them), enlargeSurf grows it. Returns its offset, or null.
  function surfSpot() {
    const side = -first.side;                  // across the street
    const wall = MAIN.c + side * MAIN.front;   // the front's face
    const onWall = footprints.filter((f) => Math.abs((side > 0 ? f.x0 : f.x1) - wall) < 40);
    const frontUpTo = (zz) => {
      let h = 0;
      for (const f of onWall.filter((b) => b.z0 <= zz && b.z1 >= zz).sort((a, b) => a.y0 - b.y0)) if (f.y0 <= h + 1) h = Math.max(h, f.top);
      return h;
    };
    for (let near = SURF_NEAR; near <= SURF_NEAR_MAX; near += 100) {
      for (const low of SURF_LOW) {
        const y0 = first.y - low, need = y0 + SURF_TALL + 60;
        let ok = true;
        for (let a = near; a <= near + SURF_MIN && ok; a += 50) ok = frontUpTo(first.z - a) >= need;
        if (!ok) continue;
        const z = first.z - near - 150, x = wall - side * 10;
        const on = state({ type: 'power', delay: waveDelay(z, x) });
        const o = box(KIND.SCREEN, x, y0 + 100, z, 16, 300, 300, on, 0.85, 0.95, 1, SURF);
        box(KIND.SOLID, wall - side * 4, y0 + 70, z, 20, 360, 360, 0, 0.03, 0.03, 0.035, 0.3);
        if (o >= 0) return o;
      }
    }
    return null;
  }

  function enlargeSurf(o) {
    const SURF_ALLEY = 200, STEP = 25;
    const frame = o + FLOATS;   // (screenOn: its frame, right after it)
    // (only on a front along the main street, thin across x)
    if (data[o + 4] > data[o + 6] || data[frame + 3] !== KIND.SOLID || Math.abs(data[frame + 2] - data[o + 2]) > 1) return;
    const x = data[o];
    const out = Math.sign(x - data[frame]);                 // toward the street
    const wallX = data[frame] - out * data[frame + 4] / 2;  // the front, behind its frame
    const y0 = data[o + 1] - 100, y1 = y0 + SURF_TALL;
    const near = data[o + 2] + data[o + 6] / 2 * Math.sign(first.z - data[o + 2]);
    const ahead = -Math.sign(first.z - data[o + 2]) || -1;  // along the street, away from the first panel
    // is there a front at z up to `high`: the blocks on this front, stacked from the ground
    const onWall = footprints.filter((f) => Math.abs((out < 0 ? f.x0 : f.x1) - wallX) < 40);
    const frontUpTo = (zz) => {
      let h = 0;
      for (const f of onWall.filter((b) => b.z0 <= zz && b.z1 >= zz).sort((a, b) => a.y0 - b.y0)) if (f.y0 <= h + 1) h = Math.max(h, f.top);
      return h;
    };
    let far = near, gap = 0;
    for (let zz = near; Math.abs(zz - near) <= SURF_BIG; zz += ahead * STEP) {
      if (frontUpTo(zz) >= y1 + 60) { far = zz; gap = 0; } else if ((gap += STEP) > SURF_ALLEY) break;
    }
    const width = Math.abs(far - near);
    if (width < data[o + 6] + 300) return;   // (no room to grow: as it is)
    const zc = (near + far) / 2;
    // a box in front of it: across x between the front and SURF_REACH out
    const box6 = (p) => [data[p] - data[p + 4] / 2, data[p] + data[p + 4] / 2, data[p + 1], data[p + 1] + data[p + 5], data[p + 2] - data[p + 6] / 2, data[p + 2] + data[p + 6] / 2];
    const lo = Math.min(wallX, wallX + out * 450), hi = Math.max(wallX, wallX + out * 450);
    const hits = (b, ya, yb, za, zb) => b[0] < hi && b[1] > lo && b[2] < yb && b[3] > ya && b[4] < zb && b[5] > za;
    const z0 = Math.min(near, far) - 30, z1 = Math.max(near, far) + 30;
    const gone = (p) => { data[p + 1] = -1e4; data[p + 4] = data[p + 5] = data[p + 6] = 0; };
    const others = [];
    for (let p = 0; p < data.length; p += FLOATS) {
      const k = data[p + 3];
      if (p === o || p === frame || k === KIND.BUILDING || k === KIND.GROUND || k === KIND.MOVER) continue;
      others.push(p);
    }
    const lifts = [];
    for (const p of others) {
      if (!hits(box6(p), y0 - 30, y1 + 5, z0, z1)) continue;   // (a blade just over it stays)
      if (data[p + 3] === KIND.SIGN && data[p + 4] < data[p + 6]) lifts.push(p); else gone(p);
    }
    for (const p of lifts) {
      const b = box6(p), ny = y1 + 120, nh = data[p + 5];
      const wall = [b[4], data[p + 2], b[5]].every((zz) => frontUpTo(zz) >= ny + nh + 60);
      const free = others.every((q) => q === p || lifts.includes(q) || !hits(box6(q), ny - 20, ny + nh + 20, b[4] - 20, b[5] + 20));
      if (wall && free) data[p + 1] = ny; else gone(p);
    }
    // the lights of what was there (not the big signs'), out; its own
    for (let i = lights.length - 1; i >= 0; i--) {
      const l = lights[i];
      if (l.hero < 0 && Math.abs(l.pos[0] - (wallX + out * 300)) < 120 && l.pos[1] > y0 - 400 && l.pos[1] < y1 + 400 && l.pos[2] > z0 - 200 && l.pos[2] < z1 + 200) lights.splice(i, 1);
    }
    lights.push({ pos: [wallX + out * 300, (y0 + y1) / 2, zc], color: [data[o + 8], data[o + 9], data[o + 10]], power: 5e5 * width / 1000, range: 4200, dir: [out, -0.3, 0], cone: -0.1, state: data[o + 7], hero: -1 });
    data[o + 1] = y0; data[o + 2] = zc; data[o + 5] = SURF_TALL; data[o + 6] = width;
    data[frame + 1] = y0 - 30; data[frame + 2] = zc; data[frame + 5] = SURF_TALL + 60; data[frame + 6] = width + 60;
  }

  // The words of the signs, given out again now that all are up. Drawn one
  // by one, the few words of a panel that fit a blade came again and again
  // (seven RTOS round the Experience list). Each free sign gets a word that
  // no sign within SPREAD has: one of the nearest panel's own, else of its
  // themes' (cv.toml [neon_themes]), else of the street's. Those nearest
  // the panels choose first. Every word that fits already near: the one
  // whose copy is the farthest.
  // Nothing random is drawn and no sign is added, moved or left out: the
  // new word has as many letters, or one or two fewer, and the sign is
  // then that much smaller (a vertical one keeps its top, where it hangs).
  function spreadWords() {
    const at = ({ offset: o }) => [data[o], data[o + 1], data[o + 2]];
    const count = (text) => [...text].length;
    const placed = new Map();   // a word (in capitals) -> where it is already
    const atlasHas = new Set();   // the words used so far, "text|vertical"
    const put = (w) => {
      const key = w.word.text.toUpperCase();
      if (!placed.has(key)) placed.set(key, []);
      placed.get(key).push(at(w));
      atlasHas.add(`${w.word.text}|${w.word.vertical}`);
    };
    const nearestCopy = (text, p) => Math.min(...(placed.get(text.toUpperCase()) ?? []).map((q) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2])), Infinity);
    const free = [];
    for (const w of words) {
      if (data[w.offset + 5] <= 0) continue;   // (taken away: enlargeSurf)
      if (!w.free) { put(w); continue; }
      const p = at(w);
      let scene = null, near = SCENE_REACH;
      for (const st of stops) {
        const d = Math.hypot(st.x - p[0], st.z - p[2]);
        if (d < near) { scene = st; near = d; }
      }
      free.push({ w, p, scene, near });
    }
    free.sort((a, b) => a.near - b.near || a.w.offset - b.w.offset);
    for (const { w, p, scene } of free) {
      const { text, vertical } = w.word, long = count(text);
      const fits = (t) => count(t) > 1 && count(t) <= long && count(t) >= long - 2;
      const street = [...(vertical ? VERTICAL : HORIZONTAL), ...MORE_WORDS];
      const lists = (w.shop ? [[...SHOPS, ...MORE_SHOPS]] : scene ? [scene.words, scene.more, street] : [street]).map((list) => list.filter(fits));
      let best = null;
      for (const list of lists) {
        const open = list.filter((t) => nearestCopy(t, p) >= SPREAD);
        if (!open.length) continue;
        const longest = Math.max(...open.map(count));   // (the sign keeps its size if it can)
        let same = open.filter((t) => count(t) === longest);
        // (the street's words: rather one the atlas has already, for a sign
        // far away, than one more to paint: its picture stays small)
        if (list === lists[lists.length - 1]) {
          const painted = same.filter((t) => atlasHas.has(`${t}|${vertical}`));
          if (painted.length) same = painted;
        }
        best = same[Math.floor(hash(p[0] * 0.013 + p[1] * 0.0071 + p[2] * 0.0037) * same.length)];
        break;
      }
      best ??= [text, ...lists.flat()].reduce((a, b) => (nearestCopy(b, p) > nearestCopy(a, p) ? b : a));
      const ratio = aspect(best, vertical) / aspect(text, vertical), o = w.offset;
      if (vertical) {
        data[o + 1] += data[o + 5] * (1 - ratio);
        data[o + 5] *= ratio;
      } else {
        data[o + (data[o + 4] > data[o + 6] ? 4 : 6)] /= ratio;   // (its width: along x or z)
      }
      w.word = { text: best, vertical };
      put(w);
    }
  }
  spreadWords();

  // where each word is in the atlas (the picture is painted where there is
  // a page: renderer.js, atlas.js paintAtlas)
  const atlas = layoutAtlas(words.map((s) => s.word));
  for (const s of words) {
    const rect = atlas.rects.get(`${s.word.text}|${s.word.vertical === 'strip' ? 's' : s.word.vertical ? 'v' : 'h'}`) || [0, 0, 0, 0];
    data.splice(s.offset + 12, 4, ...rect);
  }
  return {
    instances: new Float32Array(data),
    count: data.length / FLOATS,
    glass: new Float32Array(glass),
    glassCount: glass.length / FLOATS,
    states,
    lights,
    // the rows of street lamps (lampRow), for the shader; their height,
    // reach, colour and power
    lamps: { rows: lampRows, y: LAMP_Y, range: 2200, color: lampColor, power: 3.2e5 },
    atlas: { height: atlas.height, places: atlas.places },
    bounds: { firstZ, lastZ, endZ, x0: -9000, x1: AVENUE.c + 9000 },
    megas,
    // the blocks of the buildings and of the footbridges (cv.js hides what
    // of a panel is behind them)
    solids: footprints.concat(occluders),
    // the side projects' films (drive-ins): renderer.js loads their pictures
    films,
    // the searchlights on the roofs (their beams: shaders.js SKY_FS)
    searchlights,
  };
}
