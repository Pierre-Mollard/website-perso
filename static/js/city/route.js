/*
  The way the camera goes through the city of the CV page, and where the
  city has its streets: both cv.js (the camera, the panels) and
  generate.js (the streets, the special places) read it, so they agree.

  The way: down the main street, round a corner into a wide side street,
  down an avenue parallel to the main street, back through another side
  street, and on down the main street. A CV panel hangs at each stop on
  the way, some high, some low; four stops are special places, built for
  them by generate.js:
    bridge  under a footbridge between two towers: the panel hangs from it
    hollow  inside a building open on pillars, lit by a sign in it
    market  a night market on a square along the avenue, seen from low down
    mega    a megastructure's atrium and its giant screen
  After the last stop, the way goes on a little to the credits: a pixel
  billboard on the side of a building, the site's copyright on it.

  Directions as in math.js: the camera looks along -z; a heading is a yaw
  (0: along -z, positive: turned to the left). Corners are rounded.
*/

// the streets of the way: their middle, half the road's width, where the fronts are
export const MAIN = { name: 'main', axis: 'z', c: 0, road: 800, front: 1100 };
export const AVENUE = { name: 'avenue', axis: 'z', c: 8200, road: 650, front: 1000 };
export const SIDE_1 = { name: 'side1', axis: 'x', c: -5600, road: 650, front: 1000 };
export const SIDE_2 = { name: 'side2', axis: 'x', c: -12000, road: 650, front: 1000 };
export const STREETS = [MAIN, AVENUE, SIDE_1, SIDE_2];

const RADIUS = 800;      // of the corners
const START = 3000;      // the way starts this far behind the first stop

// The stops, in order: in which street, where along it (z or x), on which
// side of the way the panel hangs (1: to the right of the way, -1: left),
// how high (its middle), what is there. Past these, more stops down the
// main street, every MORE. hang: the panel hangs from a footbridge, this far
// ahead of the stop (along the way), its top this high (the bridge's
// underside): cv.js puts it there whatever its size, and frames it from
// the right distance. roofs: on both sides of the street, the buildings
// round it stop well below it: roof terraces in glass seen from above
// (generate.js).
const STOPS = [
  { street: MAIN, at: 0, side: -1, y: 3000, scene: 'street' },
  { street: MAIN, at: -2700, side: 1, y: 2200, scene: 'bridge', hang: { ahead: 1300, y: 2750 } },
  { street: SIDE_1, at: 3900, side: -1, y: 3400, scene: 'hollow', roofs: true },
  { street: AVENUE, at: -8800, side: 1, y: 1300, scene: 'market' },
  { street: SIDE_2, at: 4300, side: 1, y: 2600, scene: 'street', roofs: true },
  { street: MAIN, at: SIDE_2.c - 3300, side: -1, y: 3200, scene: 'mega' },
];
const MORE = 2700;
// The credits: a billboard sticking out of a front on the main street,
// AHEAD past the last stop, on the side of the way `side`; its middle y
// high, its size. It faces the camera coming (+z).
export const CREDITS = { ahead: 6000, side: -1, y: 2900, width: 1500, height: 640 };

// the way's corners: (x, z)
const CORNERS = [
  [MAIN.c, START], [MAIN.c, SIDE_1.c], [AVENUE.c, SIDE_1.c], [AVENUE.c, SIDE_2.c], [MAIN.c, SIDE_2.c], [MAIN.c, SIDE_2.c - 80000],
];

// The way as pieces: straight lines, and quarter circles at the corners.
function pieces() {
  const out = [];
  let from = CORNERS[0];
  for (let i = 1; i < CORNERS.length; i++) {
    const a = CORNERS[i - 1], b = CORNERS[i], next = CORNERS[i + 1];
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

// The way for n stops: { length, at(s), stops, credits }. at(s): the point
// s along the way: { x, z, yaw }. stops: [{ s, x, z, yaw, side, y, scene,
// street, hang }]. credits: where the billboard is: { s (along the way, as
// far as its face), x (its middle), y, z (its face), width, height }.
export function makeRoute(n) {
  const parts = pieces();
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

  // where along the way a point of a street is (on a straight piece)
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

  const stops = [];
  for (let i = 0; i < n; i++) {
    const def = STOPS[i] ?? {
      street: MAIN, at: STOPS[STOPS.length - 1].at - (i - STOPS.length + 1) * MORE,
      side: i % 2 ? 1 : -1, y: i % 2 ? 2300 : 3300, scene: 'street',
    };
    const street = def.street;
    const [x, z] = street.axis === 'z' ? [street.c, def.at] : [def.at, street.c];
    const s = sOf(x, z);
    stops.push({ s, x, z, yaw: at(s).yaw, side: def.side, y: def.y, scene: def.scene, street, hang: def.hang ?? null, roofs: !!def.roofs });
  }
  // the billboard: from the front's line into the street (on the main
  // street, the way's last straight line, along -z)
  const last = stops[stops.length - 1];
  const cz = last.z - CREDITS.ahead;
  const cx = MAIN.c + CREDITS.side * (MAIN.front - 60 - CREDITS.width / 2);
  const credits = { s: sOf(MAIN.c, cz), x: cx, y: CREDITS.y, z: cz, width: CREDITS.width, height: CREDITS.height, side: CREDITS.side };
  return { length, at, stops, credits };
}
