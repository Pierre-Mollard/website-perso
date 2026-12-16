/*
  Accidents, for the hidden driving mode (cv-drive.js): the cars it hits
  are thrown off, burn and tumble; explosions, smoke, sparks.

  The city's cars run on rails, in the graphics card (shaders.js SCENE_VS).
  One that is hit is put out of sight there (its boxes far underground, in
  the city's data), and an identical one, made of the same boxes, flies off
  from the same place: a wreck. Its own car drives again once the wreck is
  gone and the place is out of view, or when the visitor leaves.

  All in boxes (KIND.CAR), fire and smoke too, like the rest of the city.
*/
import { FLOATS, KIND } from './city/format.js';
import { move } from './cv-flight.js';

const GRAVITY = 3000;
const MOST = 8;                  // wrecks at a time
const LASTS = 14, BURNS = 8;     // s, a wreck; its fire
const CHAIN = 1.5;               // s, how long cars running into a new wreck blow up too...
const CHAIN_LONG = 1;            // ... and how many in a row (then they push it out of the way)
const BITS = 320;                // pieces of fire, smoke and metal at a time
const HIDDEN = -1e5;             // the height of what is put out of sight
const BODY = -1;                 // (a strength below 0: not a light)

// ---- rotations as quaternions [x, y, z, w]: an axis and an angle; a after b; a point turned
export const turn = (x, y, z, a) => { const s = Math.sin(a / 2); return [x * s, y * s, z * s, Math.cos(a / 2)]; };
export const times = ([ax, ay, az, aw], [bx, by, bz, bw]) => [
  aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
  aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
export function rotate(q, [x, y, z]) {
  const [a, b, c] = times(times(q, [x, y, z, 0]), [-q[0], -q[1], -q[2], q[3]]);
  return [a, b, c];
}
// one box in the data of renderer.js setCar: its number, middle, size, colour, strength, rotation
export function putBox(data, k, p, size, color, strength, q) {
  data.set([p[0], p[1], p[2], KIND.CAR, size[0], size[1], size[2], 0, color[0], color[1], color[2], strength, q[0], q[1], q[2], q[3]], k * FLOATS);
}

const between = (a, b) => a + Math.random() * (b - a);
const spread = (v) => [between(-v, v), between(-v, v), between(-v, v)];
const normal = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };

export function makeWrecks({ instances }, calm) {
  let wrecks = [], bits = [], flashes = [];
  let gone = [];         // the cars out of sight: { car, rows: [[offset, height]...], wreck }
  let changed = false;   // the city's data did (renderer.js cityChanged)
  let boom = 0;          // how strong the explosions were since the last frame, where the visitor is

  // ------------------------------------------------------------ fire and smoke

  function bit(kind, p, v, size, life) {
    if (bits.length >= BITS) bits.shift();
    bits.push({ kind, p: p.slice(), v, size, life, age: 0, tone: Math.random(), axis: normal(spread(1)), spin: between(-7, 7) });
  }
  // an explosion at p, of a thing going at v (size 1: a car of the streets)
  function explode(p, v, size, from) {
    const many = calm ? 0.5 : 1, go = (k, up, out) => [v[0] * k + between(-out, out) * size, v[1] * k + between(0.1, 1) * up * size, v[2] * k + between(-out, out) * size];
    const about = (r) => p.map((x) => x + between(-r, r) * size);   // (not all from one point)
    for (let i = 0; i < 64 * many; i++) bit('fire', about(110), go(0.35, 1150, 750), between(22, 85) * size, between(0.3, 1));
    for (let i = 0; i < 26 * many; i++) bit('smoke', about(90), go(0.2, 700, 280), between(45, 120) * size, between(1.3, 2.8));
    for (let i = 0; i < 16; i++) bit('metal', about(60), go(0.6, 1900, 1300), between(10, 34) * size, between(1.2, 2.4));
    flashes.push({ p: [p[0], p[1] + 120 * size, p[2]], age: 0, size });
    if (flashes.length > 3) flashes.shift();
    boom = Math.max(boom, size * Math.min(1, 1500 / (Math.hypot(p[0] - from[0], p[1] - from[1], p[2] - from[2]) + 1)));
  }
  function sparks(p, v, size) {
    for (let i = 0; i < 9; i++) bit('spark', p, [v[0] * 0.5 + between(-500, 500) * size, between(100, 800) * size, v[2] * 0.5 + between(-500, 500) * size], between(5, 11) * size, between(0.2, 0.6));
  }
  // a little smoke (and fire) from something damaged
  function smoulder(p, v, size, fire) {
    bit('smoke', p, [v[0] * 0.5 + between(-50, 50), between(180, 380) * size, v[2] * 0.5 + between(-50, 50)], between(40, 100) * size, between(0.7, 1.6));
    if (fire) bit('fire', p, [v[0] * 0.8 + between(-70, 70) * size, between(150, 420) * size, v[2] * 0.8 + between(-70, 70) * size], between(30, 85) * size, between(0.25, 0.6));
  }

  // ------------------------------------------------------------ wrecks

  // A car (cv-drive.js readTraffic) at p, hit: off its rail with the
  // velocity v. chain: how many blew up in a row before it.
  function wreck(car, p, v, from, chain = 0) {
    const parts = [], rows = [];
    // its boxes: those on the same rail, at the same moment
    for (let i = 0; i < instances.length; i += FLOATS) {
      const kind = instances[i + 3];
      // (a parked car's: solid boxes and lights, all in its own place)
      if (car.parked ? kind !== KIND.SOLID && kind !== KIND.GLOW : kind !== KIND.MOVER || instances[i + 15] !== car.phase || instances[i + 13] !== car.speed || instances[i + 14] !== car.run || instances[i + 12] !== car.axis) continue;
      const [x, y, z, , w, h, d] = instances.subarray(i, i + 7);
      const at = [x - car.x, y + h / 2 - car.y, z - car.z];
      const within = !car.parked ? [400, 200, 400] : w < 180 && h < 70 && d < 440 ? [60, 70, 225] : null;
      if (!within || at.some((v, k) => Math.abs(v) > within[k])) continue;
      const light = instances[i + 11] >= 0;
      parts.push({ at, size: [w, h, d], color: light ? [0.05, 0.04, 0.04] : [...instances.subarray(i + 8, i + 11)].map((c) => c * 0.6) });
      rows.push([i + 1, y]);
      instances[i + 1] = HIDDEN;
    }
    const size = Math.max(car.half[0], car.half[2]) / 200;
    const w = { p: p.slice(), v, q: [0, 0, 0, 1], turning: spread(5), half: car.half, parts, size, age: 0, chain, falls: p[1] > 400 };
    wrecks.push(w);
    if (wrecks.length > MOST) wrecks.shift();
    car.gone = true;
    changed = true;
    gone.push({ car, rows, wreck: w });
    explode(p, v, Math.max(size, 0.45), from);
  }
  function bringBack({ car, rows }) {
    for (const [offset, y] of rows) instances[offset] = y;
    car.gone = false;
    changed = true;
  }

  // pushed (by the visitor, by a car that comes): off with the velocity v
  function shove(w, v) {
    w.v = [v[0] * 1.1, Math.max(w.v[1], 250 + 0.12 * Math.hypot(v[0], v[2])), v[2] * 1.1];
    w.turning = spread(4);
    sparks(w.p, v, w.size);
  }
  const touches = (w, p, half) => w.age > 0.25 && [0, 1, 2].every((i) => Math.abs(w.p[i] - p[i]) < half[i] + (i === 1 ? w.half[1] : Math.min(w.half[0], w.half[2]) + 25 * w.size));

  function tumble(w, dt, { walls, room, groundAt, from }) {
    // how far it reaches down, turned as it is
    const up = rotate([-w.q[0], -w.q[1], -w.q[2], w.q[3]], [0, 1, 0]);   // the vertical, seen from the wreck
    const tall = w.half.reduce((sum, h, i) => sum + h * Math.abs(up[i]), 0), wide = Math.min(w.half[0], w.half[2]);
    w.v[1] -= GRAVITY * dt;
    const step = w.v.map((v) => v * dt);
    const next = move(walls, { ...room, low: groundAt(w.p[0], w.p[2]) + tall }, w.p, step, [wide, tall, wide]);
    const hit = step.map((s, i) => Math.abs(next[i] - w.p[i] - s) > 0.01);
    w.p = next;
    if (hit[1] && w.v[1] < -1500 && w.falls) { w.falls = false; explode(w.p, [0, 0, 0], Math.max(w.size, 0.45), from); }
    hit.forEach((h, i) => { if (h) w.v[i] *= i === 1 && w.v[1] > -250 ? 0 : -0.35; });
    let rest = Math.exp(-dt * 0.3);
    if (hit[1]) {
      // on the ground: it slides to a stop, and comes to lie on a side
      const stop = Math.exp(-dt * 2.2);
      w.v[0] *= stop;
      w.v[2] *= stop;
      rest = Math.exp(-dt * 5);
      const side = up.map(Math.abs).indexOf(Math.max(...up.map(Math.abs)));
      const axis = rotate(w.q, [0, 1, 2].map((i) => (i === side ? Math.sign(up[i]) : 0)));
      const lean = [-axis[2], 0, axis[0]], angle = Math.asin(Math.min(1, Math.hypot(...lean)));   // (axis x vertical)
      if (angle > 0.001) w.q = times(turn(...normal(lean), angle * (1 - Math.exp(-dt * 7))), w.q);
    }
    w.turning = w.turning.map((v) => v * rest);
    const fast = Math.hypot(...w.turning);
    if (fast > 0.01) w.q = normal(times(turn(...normal(w.turning), fast * dt), w.q));
    if (w.age < BURNS && Math.random() < dt * (calm ? 8 : 20)) smoulder([w.p[0], w.p[1] + tall * 0.6, w.p[2]], w.v, w.size, true);
  }

  // ------------------------------------------------------------ each frame

  // traffic: the cars (none: no traffic shown), parked: those along the
  // kerbs, placeOf(car, t): where one is; from: where the visitor's car is
  function update(dt, t, traffic, parked, placeOf, world) {
    const { groundAt, from } = world;
    for (const w of wrecks.slice()) {
      w.age += dt;
      tumble(w, dt, world);
      for (const car of traffic) {
        if (car.gone || Math.abs(car.y - w.p[1]) > car.half[1] + w.half[1]) continue;
        const across = car.axis ? 0 : 2;
        if (Math.abs((across ? car.z : car.x) - w.p[across]) > car.half[across] + 200) continue;
        const p = placeOf(car, t);
        if (!touches(w, p, car.half)) continue;
        const v = car.axis ? [0, 0, car.speed] : [car.speed, 0, 0];
        // a metro car pushes everything aside; a car blows up too, at first
        if (car.half[1] < 50 && w.age < CHAIN && w.chain < CHAIN_LONG && wrecks.length < MOST) {
          wreck(car, p, [v[0] * 0.6 + between(-250, 250), between(500, 900), v[2] * 0.6 + between(-250, 250)], from, w.chain + 1);
        } else shove(w, v);
        break;
      }
      // rolling fast into a parked car: that one too
      if (Math.hypot(w.v[0], w.v[2]) < 700 || w.age > CHAIN || w.chain >= CHAIN_LONG || wrecks.length >= MOST) continue;
      const hit = parked.find((car) => !car.gone && touches(w, [car.x, car.y, car.z], car.half));
      if (hit) wreck(hit, [hit.x, hit.y, hit.z], [w.v[0] * 0.5, 700, w.v[2] * 0.5], from, w.chain + 1);
    }
    wrecks = wrecks.filter((w) => w.age < LASTS && Math.hypot(w.p[0] - from[0], w.p[2] - from[2]) < 9000);
    gone = gone.filter((g) => {
      const p = placeOf(g.car, t);
      if (wrecks.includes(g.wreck) || Math.hypot(p[0] - from[0], p[2] - from[2]) < 5000) return true;
      bringBack(g);
      return false;
    });

    for (const b of bits) {
      b.age += dt;
      const solid = b.kind === 'metal' || b.kind === 'spark';
      if (solid) b.v[1] -= GRAVITY * 0.8 * dt;
      else { const air = Math.exp(-dt * (b.kind === 'fire' ? 2.6 : 1.6)); b.v = b.v.map((v) => v * air); b.v[1] += 160 * dt; }
      b.p = b.p.map((p, i) => p + b.v[i] * dt);
      if (solid && b.v[1] < 0) {
        const low = groundAt(b.p[0], b.p[2]) + b.size / 2;
        if (b.p[1] < low) { b.p[1] = low; b.v = [b.v[0] * 0.6, b.v[1] * -0.4, b.v[2] * 0.6]; b.spin *= 0.6; }
      }
    }
    bits = bits.filter((b) => b.age < b.life);
    for (const f of flashes) f.age += dt;
    flashes = flashes.filter((f) => f.age < 0.7);
  }

  // Its boxes, into data from number k on; returns the next number. eye:
  // the camera's place (what flies at it stays small in the picture)
  function draw(data, k, eye) {
    const room = () => k < data.length / FLOATS;
    for (const w of wrecks) {
      const left = Math.min(1, LASTS - w.age);   // (shrinks away at the end)
      for (const part of w.parts) {
        if (!room()) return k;
        const at = rotate(w.q, part.at.map((v) => v * left));
        putBox(data, k++, at.map((v, i) => v + w.p[i]), part.size.map((v) => v * left), part.color, BODY, w.q);
      }
    }
    for (const b of bits) {
      if (!room()) return k;
      const x = b.age / b.life, q = turn(...b.axis, b.spin * b.age);
      let size = b.size, color = [0.02 + 0.05 * b.tone, 0.02 + 0.045 * b.tone, 0.02 + 0.045 * b.tone], strength = BODY;
      if (b.kind === 'fire') {
        // from white hot to a dull red, swelling then shrinking
        size *= Math.min(1, 0.35 + x * 4) * (1 - x * x);
        // (each its own shade, or they would melt into one flat shape)
        const heat = (1 - x) * (0.45 + 0.55 * b.tone);
        color = [1, 0.5 * heat ** 1.5 + 0.03, 0.16 * heat ** 4];
        strength = 4.5 * heat ** 1.3 + 0.25;
      } else if (b.kind === 'smoke') size *= Math.min(1, 0.3 + x * 2.5) * Math.min(1, (1 - x) * 2);
      else if (b.kind === 'spark') { color = [1, 0.6, 0.2]; strength = 12 * (1 - x); } else size *= Math.min(1, (1 - x) * 4);
      size = Math.min(size, 0.14 * Math.hypot(b.p[0] - eye[0], b.p[1] - eye[1], b.p[2] - eye[2]));
      putBox(data, k++, b.p, [size, size, size], color, strength, q);
    }
    return k;
  }
  function lights() {
    const fire = [1, 0.5, 0.16];
    const burning = wrecks.filter((w) => w.age < BURNS).slice(-3);
    return [
      ...flashes.map((f) => ({ own: true, pos: f.p, color: fire, power: 1.8e6 * f.size * (calm ? 0.4 : 1) * (1 - f.age / 0.7) ** 2, range: 4200, dir: [0, -1, 0], cone: -2, hero: -1 })),
      ...burning.map((w) => ({ own: true, pos: [w.p[0], w.p[1] + 120 * w.size, w.p[2]], color: fire, power: 1.6e5 * w.size * (1 - w.age / BURNS) * (calm ? 1 : between(0.7, 1.2)), range: 1800, dir: [0, -1, 0], cone: -2, hero: -1 })),
    ];
  }

  return {
    explode, sparks, smoulder, wreck, shove, update, draw, lights,
    // the first wreck in the way of something at p, half as big as `half`
    inWay: (p, half) => wrecks.find((w) => touches(w, p, half)),
    get count() { return wrecks.length; },
    takeBoom() { const b = boom; boom = 0; return b; },
    takeChanged() { const c = changed; changed = false; return c; },
    clear() {
      gone.forEach(bringBack);
      gone = [];
      wrecks = [];
      bits = [];
      flashes = [];
      boom = 0;
    },
  };
}
