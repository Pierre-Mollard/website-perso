/*
  The ways the camera goes through the city of the CV page, and where the
  city has its streets: both cv.js (the camera, the panels) and
  generate.js (the streets, the special places) read them, so they agree.

  The CV's panels are of two kinds (cv.js reads them from the page, the
  "plan" below): the main road's, and the detours'. The main road goes
  straight down the main street, one stop per panel: the intro, the list
  of a chapter (Experience, Side projects: their "title scene"), the
  sections after (Skills, Education, Languages). Scrolling follows it.
  A chapter's list is at a corner: there a detour turns off, round a
  block (a side street out, down the avenue, a side street back), one
  stop per panel of the chapter (a job, a project), and comes back onto
  the main street just before the next stop of the main road. The
  camera takes a detour only when one of the list's entries is picked
  (cv.js). Each way is a "road": the main road (roads[0]), or the main
  road with one detour in it (roads[1], [2]...); they are the same up to
  the corner where the detour turns off.

  Five stops of the main road are special places, built for them by
  generate.js:
    bridge   under a footbridge between two towers: the panel hangs from it
    rooftop  high on a sky deck off the roofs, the street far below, ahead
             (the two chapters' lists: their far views turned opposite ways)
    market   a night market on a square, seen from low down
    roofs    the buildings round it low, roof terraces seen from above
    mega     a megastructure's atrium and its giant screen
  and three of the first detour: hollow (inside a building open on
  pillars, lit by a sign in it), rooftop (high up on a sky deck off a
  roof, the buildings round it low: the skyline) and ground (at street
  level, among the shops, under the elevated metro). After the last stop of the main road, the
  way goes on a little to the credits: a pixel billboard on the side of a
  building, the site's copyright on it.

  Directions as in math.js: the camera looks along -z; a heading is a yaw
  (0: along -z, positive: turned to the left). Corners are rounded.
*/

// the streets of the way: their middle, half the road's width, where the
// fronts are. The side streets of the detours are made by makeRoute.
export const MAIN = { name: 'main', axis: 'z', c: 0, road: 800, front: 1100 };
export const AVENUE = { name: 'avenue', axis: 'z', c: 10000, road: 650, front: 1000 };
const SIDE = { axis: 'x', road: 650, front: 1000 };

const RADIUS = 800;      // of the corners
const START = 3000;      // the way starts this far behind the first stop
const MORE = 3300;       // from one stop of the main street to the next
const FIRST_GAP = 4500;  // ... from the first (the intro) to the second: the next scene well behind it
// from a chapter's stop to the side street where its detour turns off
// (room for its panel, and for its special place: a megastructure runs
// 2700 past its stop, generate.js)
const OUT = { bridge: 2900, mega: 4200, default: 4300 };
const BACK = 4000;       // from the side street back to the next stop of the main street
// a side street's straight part, between the corners at its two ends
const SIDE_LENGTH = AVENUE.c - MAIN.c - 2 * RADIUS;
// a detour's stops along a straight part: the first this far past the
// corner, the last this far before the next one (room for its panel)
const FIRST = 400, LAST = 2200, STEP = 2700;
// (the avenue's straight part between a detour's corners: at least AVE_MIN)
const AVE_MIN = 6000;

// The stops of the main road, in order: on which side of the way the
// panel hangs (1: to the right of the way, -1: left), how high (its
// middle), what is there. hang: the panel hangs from a footbridge, this
// far ahead of the stop (along the way), its top this high (the bridge's
// underside): cv.js puts it there whatever its size, and frames it from
// the right distance; style: the bridge's (generate.js footbridge: 1 a glass
// tube, 2 an open truss; 0, arches, curved). bridge: a footbridge across
// the street, this far ahead, this high, of this style, no panel on it.
// before: this much further from the stop before it than MORE.
// roofs: on both sides of the street, the buildings
// round it stop well below it: roof terraces in glass seen from above
// (generate.js). rooftop: high on a sky deck off the roofs, the street far
// below and ahead (ROOFTOP_Y). Past these, plain stops, on alternate sides.
const ROOFTOP_Y = 6800;
const MAIN_STOPS = [
  { side: -1, y: 3000, scene: 'street' },                                                     // the intro
  { side: 1, y: ROOFTOP_Y, scene: 'rooftop', bridge: { ahead: 1300, y: 2400, style: 1 } },    // Experience
  { side: -1, y: ROOFTOP_Y, scene: 'rooftop' },                                               // Side projects
  { side: 1, y: 1300, scene: 'market' },                                                      // Skills
  { side: -1, y: 2200, scene: 'bridge', hang: { ahead: 1300, y: 2750, style: 2 } },           // Education
  { side: -1, y: 3200, scene: 'mega', before: 1700 },                                         // Languages
];
// the heights of a detour's panels, in turn
const DETOUR_Y = [2600, 3200, 2300, 3400, 2500, 3000, 2200, 3300, 2700];
// the first detour's special heights: its first panel high on a roof
// (rooftop, as above), its first on the avenue at street level (ground:
// among the shops, under the metro); cv.js keeps a panel's bottom above
// the street
const GROUND_Y = 560;
// The credits: a billboard sticking out of a front on the main street,
// AHEAD past the last stop, on the side of the way `side`; its middle y
// high, its size. It faces the camera coming (+z).
export const CREDITS = { ahead: 9000, side: -1, y: 2900, width: 1500, height: 640 };

// At a job's panel (a ticker: generate.js "jobs' places") the camera
// turns toward what the city has for it, round the panel (cv.js: the
// panel stays where it is on the screen): across the street (its board),
// up or down; at a rooftop stop of the main road, toward the far view. { yaw (to the left), pitch (up) }, in
// radians, or null (straight down the way)
const AIM_ACROSS = 0.12;
const AIM_PITCH = {
  rooftop: -0.14,   // down onto the sky deck, the roofs, the radar's sweep
  ground: 0.17,     // up under the metro, to the ticker over the shop signs
  hollow: -0.06,    // a little down: its board ahead, its lab under its ticker
  sign: -0.03,      // its letters on a roof across, below
  other: 0.16,      // up to its board over the street (its ad over its ticker)
};
// (a rooftop stop of the main road: turned toward its panel's side, the
// street's far end, ahead, comes out from behind the panel: the far view)
const AIM_FAR = { yaw: 0.28, pitch: -0.05 };
function aimOf(st) {
  if (st.scene === 'rooftop' && !st.ticker) return { yaw: -st.side * AIM_FAR.yaw, pitch: AIM_FAR.pitch };
  if (!st.ticker) return null;
  const pitch = AIM_PITCH[st.scene] ?? (st.sign ? AIM_PITCH.sign : AIM_PITCH.other);
  // (on the roof: its deck and its radome are on the panel's side)
  const yaw = st.scene === 'rooftop' ? 0 : st.side * AIM_ACROSS;
  return { yaw, pitch };
}

// The way along corners (x, z) as pieces: straight lines, and quarter
// circles at the corners.
function pieces(corners) {
  const out = [];
  let from = corners[0];
  for (let i = 1; i < corners.length; i++) {
    const a = corners[i - 1], b = corners[i], next = corners[i + 1];
    const dir = unit(a, b);
    // stop RADIUS short of a corner, then turn round it
    const end = next ? [b[0] - dir[0] * RADIUS, b[1] - dir[1] * RADIUS] : b;
    out.push({ line: true, a: from, b: end, length: Math.hypot(end[0] - from[0], end[1] - from[1]) });
    if (next) {
      const dir2 = unit(b, next);
      const exit = [b[0] + dir2[0] * RADIUS, b[1] + dir2[1] * RADIUS];
      // the circle's middle: RADIUS from both lines, inside the turn
      const centre = [end[0] + dir2[0] * RADIUS, end[1] + dir2[1] * RADIUS];
      const a0 = Math.atan2(end[1] - centre[1], end[0] - centre[0]);
      let a1 = Math.atan2(exit[1] - centre[1], exit[0] - centre[0]);
      if (a1 - a0 > Math.PI) a1 -= 2 * Math.PI;
      if (a0 - a1 > Math.PI) a1 += 2 * Math.PI;
      out.push({ line: false, centre, a0, a1, length: RADIUS * Math.PI / 2 });
      from = exit;
    }
  }
  return out;
}

function unit(a, b) {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
}

const yawOf = (dx, dz) => Math.atan2(-dx, -dz);

// A road through these corners: { length, at(s), sOf(x, z) }. at(s): the
// point s along it: { x, z, yaw }. sOf: where along it a point of one of
// its straight parts is.
function makeRoad(corners) {
  const parts = pieces(corners);
  const length = parts.reduce((sum, p) => sum + p.length, 0);

  function at(s) {
    s = Math.max(0, Math.min(length, s));
    for (const p of parts) {
      if (s <= p.length || p === parts[parts.length - 1]) {
        const t = Math.min(1, s / p.length);
        if (p.line) {
          return { x: p.a[0] + (p.b[0] - p.a[0]) * t, z: p.a[1] + (p.b[1] - p.a[1]) * t, yaw: yawOf(p.b[0] - p.a[0], p.b[1] - p.a[1]) };
        }
        const a = p.a0 + (p.a1 - p.a0) * t;
        const turn = Math.sign(p.a1 - p.a0);
        // the tangent of the circle, the way it goes round
        return { x: p.centre[0] + Math.cos(a) * RADIUS, z: p.centre[1] + Math.sin(a) * RADIUS, yaw: yawOf(-Math.sin(a) * turn, Math.cos(a) * turn) };
      }
      s -= p.length;
    }
    return null;
  }

  function sOf(x, z) {
    let s = 0;
    for (const p of parts) {
      if (p.line) {
        const dx = p.b[0] - p.a[0], dz = p.b[1] - p.a[1];
        const t = ((x - p.a[0]) * dx + (z - p.a[1]) * dz) / (dx * dx + dz * dz);
        const px = p.a[0] + dx * t, pz = p.a[1] + dz * t;
        if (t >= 0 && t <= 1 && Math.hypot(px - x, pz - z) < 1) return s + t * p.length;
      }
      s += p.length;
    }
    throw new Error(`route: (${x}, ${z}) is not on the way`);
  }
  return { length, at, sOf };
}

// Where k stops go along a straight part `length` long: evenly from
// FIRST past its start to LAST before its end (one alone: a third of the
// way in, its panel ahead of it)
function spread(length, k) {
  if (k === 1) return [Math.min(length * 0.35, length - LAST)];
  return Array.from({ length: k }, (_, j) => FIRST + (length - LAST - FIRST) * j / (k - 1));
}

// The ways for the CV's panels. plan: one entry per panel, in the page's
// order (cv.js reads it from the page): { chapter } for a chapter's list
// (its detour turns off after it), { detour } for a panel of a chapter's
// detour (its name), {} for the others; and, if any, what the city round
// it says about it: words (its neon signs, the first on its big sign),
// more (its themes' words, for the smaller signs: generate.js spreadWords),
// screen (the pixel ad its screens play, generate.js SCREEN_CAPTIONS),
// caption (the name they show), added ({ below, word }: a sign added
// under each sign of `below`, generate.js addOn), film ({ still, video }:
// what its projector shows, generate.js drive-ins), a job's ticker (the
// text of its LED ticker), station (its metro station's name) and sign
// (big letters on a roof by it) (generate.js jobs' places). Returns:
//   roads    [main road, then one per detour]: { length, at(s), sOf(x, z) }
//   stops    one per panel: { road (its index in roads), s (along it), x,
//            z, yaw, side, y, scene, street, hang, roofs, room (how far its
//            street goes on straight ahead of it: its panel stays short of
//            the next corner), words, screen, caption, added, film, ticker,
//            station, sign, chapter (from its plan), aim (aimOf) }
//   main     the panels of the main road, in order
//   detours  [{ chapter (its list's panel), panels (in order), rejoin (the
//            next panel of the main road, or -1), road, out, back (its side
//            streets), extra (how much longer than the main road it is, past
//            its end) }]
//   streets  the streets of the way: the main street, the avenue, the side streets
//   sides    the side streets
//   credits  where the billboard is: { s (along the main road, as far as
//            its face), x (its middle), y, z (its face), width, height }
export function makeRoute(plan) {
  const stops = plan.map(() => null);
  const main = plan.map((p, i) => (p.detour ? -1 : i)).filter((i) => i >= 0);
  const detours = [];
  const sides = [];

  // the main road's stops, and the side streets of the detours between them
  let z = 0;
  main.forEach((i, k) => {
    const def = MAIN_STOPS[k] ?? { side: k % 2 ? 1 : -1, y: k % 2 ? 2300 : 3300, scene: 'street' };
    z -= def.before ?? 0;
    stops[i] = { ...def, x: MAIN.c, z, street: MAIN, hang: def.hang ?? null, bridge: def.bridge ?? null, roofs: !!def.roofs, room: Infinity };
    const name = plan[i].chapter;
    const panels = name ? plan.map((p, j) => (p.detour === name ? j : -1)).filter((j) => j >= 0) : [];
    if (!panels.length) { z -= k === 0 ? FIRST_GAP : MORE; return; }
    // its detour: how many stops on the side street out, on the avenue,
    // on the side street back; the avenue as long as its stops need
    const n = panels.length;
    const outN = Math.min(3, Math.ceil(n / 3));
    const backN = Math.min(3, Math.ceil((n - outN) / 2));
    const aveN = n - outN - backN;
    const aveLength = Math.max(AVE_MIN, LAST + FIRST + (aveN - 1) * STEP);
    const out = { ...SIDE, name: `side${sides.length + 1}`, c: z - (OUT[def.scene] ?? OUT.default) };
    const back = { ...SIDE, name: `side${sides.length + 2}`, c: out.c - aveLength - 2 * RADIUS };
    sides.push(out, back);
    // its panel's room, before the side street
    stops[i].room = z - (out.c + out.front) - 400;
    detours.push({ chapter: i, panels, out, back, counts: [outN, aveN, backN] });
    z = back.c - BACK;
  });

  // the roads: the main one straight down the main street, each detour round its block
  const end = z - 80000;
  const roads = [makeRoad([[MAIN.c, START], [MAIN.c, end]])];
  for (const d of detours) {
    d.road = roads.length;
    roads.push(makeRoad([[MAIN.c, START], [MAIN.c, d.out.c], [AVENUE.c, d.out.c], [AVENUE.c, d.back.c], [MAIN.c, d.back.c], [MAIN.c, end]]));
    d.rejoin = main[main.indexOf(d.chapter) + 1] ?? -1;
    d.extra = roads[d.road].sOf(MAIN.c, end) - roads[0].sOf(MAIN.c, end);
  }
  for (const i of main) {
    const st = stops[i];
    st.road = 0;
    st.s = roads[0].sOf(st.x, st.z);
    st.yaw = roads[0].at(st.s).yaw;
  }

  // each detour's stops: along the side street out (eastward), the avenue
  // (down it), the side street back (westward), spread along each
  detours.forEach((d, k) => {
    const road = roads[d.road];
    const [outN, aveN, backN] = d.counts;
    const aveLength = d.out.c - d.back.c - 2 * RADIUS;
    const places = [
      ...spread(SIDE_LENGTH, outN).map((a) => ({ street: d.out, x: MAIN.c + RADIUS + a, z: d.out.c, room: SIDE_LENGTH - a - 400 })),
      ...spread(aveLength, aveN).map((a) => ({ street: AVENUE, x: AVENUE.c, z: d.out.c - RADIUS - a, room: aveLength - a - 400 })),
      ...spread(SIDE_LENGTH, backN).map((a) => ({ street: d.back, x: AVENUE.c - RADIUS - a, z: d.back.c, room: SIDE_LENGTH - a - 400 })),
    ];
    d.panels.forEach((i, j) => {
      const p = places[j];
      const s = road.sOf(p.x, p.z);
      stops[i] = {
        ...p, road: d.road, s, yaw: road.at(s).yaw,
        side: j % 2 ? 1 : -1, y: DETOUR_Y[j % DETOUR_Y.length], scene: 'street', hang: null, bridge: null, roofs: false,
      };
    });
    // the first detour's special places: in the middle of its side
    // streets, a building open on pillars (out), low roofs round it (back);
    // its first panel on a roof, high up; its first on the avenue at
    // street level
    if (k === 0) {
      const mid = (from, count) => (count > 1 ? d.panels[from + Math.floor(count / 2)] : -1);
      const hollow = mid(0, outN), roofs = mid(outN + aveN, backN);
      if (hollow >= 0) Object.assign(stops[hollow], { scene: 'hollow', y: 3400 });
      if (roofs >= 0) stops[roofs].roofs = true;
      if (outN > 1) Object.assign(stops[d.panels[0]], { scene: 'rooftop', y: ROOFTOP_Y });
      if (aveN > 0) Object.assign(stops[d.panels[outN]], { scene: 'ground', y: GROUND_Y });
    }
    delete d.counts;
  });

  // the billboard: from the front's line into the street, past the last
  // stop of the main road (along -z)
  const last = stops[main[main.length - 1]];
  const cz = last.z - CREDITS.ahead;
  const cx = MAIN.c + CREDITS.side * (MAIN.front - 60 - CREDITS.width / 2);
  const credits = { s: roads[0].sOf(MAIN.c, cz), x: cx, y: CREDITS.y, z: cz, width: CREDITS.width, height: CREDITS.height, side: CREDITS.side };
  // what the city round each stop says about its panel (generate.js)
  plan.forEach((p, i) => Object.assign(stops[i], { chapter: p.chapter ?? null, words: p.words ?? [], more: p.more ?? [], screen: p.screen ?? null, caption: p.caption ?? null, added: p.added ?? null, film: p.film ?? null,
    ticker: p.ticker ?? null, station: p.station ?? null, sign: p.sign ?? null }));
  // where the camera looks at a job's panel (aimOf)
  stops.forEach((st) => { st.aim = aimOf(st); });
  return { roads, stops, main, detours, streets: [MAIN, AVENUE, ...sides], sides, credits };
}
