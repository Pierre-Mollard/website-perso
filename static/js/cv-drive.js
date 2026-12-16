/*
  The hidden driving mode ("Grand Tour Auto"): a car to drive through the
  night city, on its streets or up in its flying lanes. cv.js loads this
  file only when the visitor finds it (startDrive).

  Nothing is added to the city for it: the roads, the traffic and the
  heights of the flying lanes are read from the city's own boxes
  (generate.js), the walls are the ones of the photo mode (cv-flight.js).

  The car: a place (the middle of its body), a direction (yaw, 0 toward
  -z, positive to the left) and a velocity of its own. The tyres pull the
  velocity back in line with the direction; the less grip, the longer it
  slides. In the sky it is drawn smaller, the size of the flying cars.
*/
import { pose } from './city/math.js';
import { FLOATS, KIND } from './city/format.js';
import { obstacles, move } from './cv-flight.js';

// By the key's place (WASD, ZQSD on a French keyboard), or its letter
const PLACES = { KeyW: 'forward', KeyS: 'back', KeyA: 'left', KeyD: 'right' };
const KEYS = {
  ArrowUp: 'forward', ArrowDown: 'back', ArrowLeft: 'left', ArrowRight: 'right',
  ' ': 'up', c: 'down', f: 'fly', r: 'respawn',
};

const HALF = [85, 50, 200];      // half the car: across, up, along
const SKY_SCALE = 0.4;           // its size in the flying lanes
const TOP = { road: 3000, sky: 4000 }, PUSH = 1500;   // units a second (and per second)
const TURBO = 1.6;
const KMH = 0.07;                // a car's 400 units are about 4.5 m; the rest is generosity
const CRASH = 3300;              // hitting a wall at this speed ends the ride
const CRASH_TIME = 1.8;          // s, before the car is back on the road
const NEAR = 3500;               // how far round the car the walls are looked at

const ease = (dt, rate) => 1 - Math.exp(-dt * rate);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// an angle brought back to -pi..pi
const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

// ------------------------------------------------------------ the city, read

// The grounds: [{ x0, x1, z0, z1, top }]; the roads among them, with
// their direction (axis 0: along x, 1: along z), middle line and half width
function readRoads({ instances }) {
  const grounds = [], roads = [];
  for (let i = 0; i < instances.length; i += FLOATS) {
    if (instances[i + 3] !== KIND.GROUND) continue;
    const [x, y, z, , w, h, d] = instances.subarray(i, i + 7);
    const area = { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, top: y + h };
    grounds.push(area);
    const type = instances[i + 12];   // (shaders.js ground: 0 a road along z, 2 along x)
    if (type === 0) roads.push({ ...area, axis: 1, c: x, half: instances[i + 13] });
    if (type === 2) roads.push({ ...area, axis: 0, c: z, half: instances[i + 13] });
  }
  return { grounds, roads };
}

// The other cars: the body of each (and of each metro car), with what it
// takes to know where it is at any time (shaders.js SCENE_VS, kind 5)
function readTraffic({ instances }) {
  const cars = [];
  for (let i = 0; i < instances.length; i += FLOATS) {
    if (instances[i + 3] !== KIND.MOVER || instances[i + 11] >= 0 || instances[i + 12] > 1.5) continue;
    const [x, y, z, , w, h, d] = instances.subarray(i, i + 7);
    const [axis, speed, run, phase] = instances.subarray(i + 12, i + 16);
    cars.push({ x, y: y + h / 2, z, half: [w / 2, h / 2, d / 2], axis, speed, run, phase });
  }
  return cars;
}
function placeOf(car, t) {
  const along = t * car.speed + car.phase;
  const off = along - Math.floor(along / car.run) * car.run - car.run / 2;
  return car.axis ? [car.x, car.y, car.z + off] : [car.x + off, car.y, car.z];
}

// ------------------------------------------------------------ the car, in boxes

const ORANGE = [1, 0.28, 0.08], CYAN = [0.1, 0.75, 1], RED = [1, 0.06, 0.04], WHITE = [1, 0.95, 0.85];
const PAINT = [0.75, 0.2, 0.06], DARK = [0.03, 0.03, 0.035], GLASS = [0.02, 0.03, 0.045];
const BODY = -1;   // (a strength below 0: not a light)

// Rotations as quaternions [x, y, z, w]
const turn = (x, y, z, a) => { const s = Math.sin(a / 2); return [x * s, y * s, z * s, Math.cos(a / 2)]; };
const times = ([ax, ay, az, aw], [bx, by, bz, bw]) => [
  aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
  aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
function rotate(q, [x, y, z]) {
  const [a, b, c] = times(times(q, [x, y, z, 0]), [-q[0], -q[1], -q[2], q[3]]);
  return [a, b, c];
}

// The car's boxes, the nose toward -z, y from the ground: [middle, size,
// colour, strength, its own rotation]. fold: 0 wheels on the road .. 1
// folded flat under it, glowing (in the sky).
function boxes({ fold, spin, steer, braking, flame }) {
  const list = [
    [[0, 40, 0], [160, 36, 388], PAINT, BODY],
    [[0, 26, 0], [166, 14, 396], DARK, BODY],
    [[0, 60, -128], [148, 8, 136], PAINT, BODY, turn(1, 0, 0, -0.07)],   // bonnet
    [[0, 76, 22], [132, 40, 150], GLASS, BODY],                          // cabin
    [[0, 98, 26], [118, 6, 120], PAINT, BODY],                           // roof
    [[0, 78, -62], [126, 5, 74], GLASS, BODY, turn(1, 0, 0, 0.6)],       // windscreen
    [[0, 80, 116], [124, 5, 92], PAINT, BODY, turn(1, 0, 0, -0.42)],     // rear deck
    [[0, 88, 182], [168, 5, 34], DARK, BODY],                            // spoiler, on its feet
    [[-60, 72, 180], [6, 30, 22], DARK, BODY],
    [[60, 72, 180], [6, 30, 22], DARK, BODY],
    [[0, 46, -195], [150, 3, 4], CYAN, 3],                               // the light strip of the nose
    [[0, 52, 195], [148, 8, 4], RED, braking ? 14 : 4],
    [[0, 34, 197], [56, 12, 3], ORANGE, 0.8],                            // number plate
  ];
  for (const k of [-1, 1]) {
    list.push([[k * 56, 42, -195], [36, 9, 5], WHITE, 12]);
    list.push([[k * 84, 24, 0], [3, 4, 190], CYAN, 3]);
    list.push([[k * 46, 98, 26], [3, 8, 120], ORANGE, 1.6]);
    list.push([[k * 42, 28, 198], [22, 14, 8], DARK, BODY]);             // exhausts
    if (flame > 0) list.push([[k * 42, 28, 202 + flame * 45], [14, 10, flame * 90], ORANGE, 8]);
    for (const end of [-1, 1]) {
      // the wheels: each two boxes crossed, nearly round
      const at = [k * (76 - 10 * fold), 30 - 8 * fold, end * 122];
      const way = times(turn(0, 0, 1, k * fold * Math.PI / 2), times(turn(0, 1, 0, end < 0 ? steer * 0.45 * (1 - fold) : 0), turn(1, 0, 0, -spin)));
      list.push([at, [30, 56, 56], DARK, BODY, way]);
      list.push([at, [29, 56, 56], DARK, BODY, times(way, turn(1, 0, 0, Math.PI / 4))]);
      list.push([at, [32, 26, 26], fold > 0.5 ? CYAN : [0.5, 0.5, 0.55], fold > 0.5 ? 9 * fold : 0.35, way]);
    }
  }
  return list;
}

// ------------------------------------------------------------ the mode

export function makeDrive(calm) {
  const dialog = document.querySelector('.cv-drive');
  const kmh = dialog.querySelector('.cv-kmh');
  const lane = dialog.querySelector('.cv-lane');
  const wreck = dialog.querySelector('.cv-crash');
  const held = new Set(), tapped = new Set();
  const data = new Float32Array(FLOATS * 48);
  let turbo = false;
  let city, roads, grounds, traffic, walls, near, room, lens;
  let at, yaw, speed3, size, steer, spin, lean, dip, crashed, flame;
  let flying, level;                 // in the sky: the height of its lane
  let under;                         // s, how long it still slides out from under something
  let eye, look, tilt, wide;         // the camera: its place, direction, lens

  const down = (key) => held.has(key) || tapped.has(key);
  const axis = (plus, minus) => Number(down(plus)) - Number(down(minus));
  const ahead = (a) => [-Math.sin(a), -Math.cos(a)];
  const halfY = () => HALF[1] * size;
  // half the room the car takes along x, y, z, turned as it is (a little
  // less at its corners, so it doesn't catch on every wall)
  function reach(a = yaw) {
    const c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
    return [(c * HALF[0] + s * HALF[2]) * 0.92 * size, halfY(), (s * HALF[0] + c * HALF[2]) * 0.92 * size];
  }

  function groundAt(x, z) {
    let top = -12;
    for (const g of grounds) if (g.top > top && x > g.x0 && x < g.x1 && z > g.z0 && z < g.z1) top = g.top;
    return top;
  }
  // how far a point is from a road, and the way along it nearest to `a`
  const offRoad = (r, x, z) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));
  function along(r, a) {
    const way = r.axis ? 0 : Math.PI / 2;
    return Math.cos(a - way) >= 0 ? way : way + Math.PI;
  }
  // The road at (x, z), or the nearest: at a crossing, the one it follows
  function roadAt(x, z, a) {
    let best = null, least = Infinity;
    for (const r of roads) {
      const d = offRoad(r, x, z) + 400 * Math.abs(Math.sin(a - along(r, a)));
      if (d < least) { least = d; best = r; }
    }
    return best;
  }
  // The heights of a road's flying lanes: where its traffic is (the cars
  // of a lane aren't all at the same height), and more where there is none:
  // the city keeps the heights of the CV's panels free, hidden here
  function lanesOf(r) {
    if (r.lanes) return r.lanes;
    const heights = traffic.filter((c) => c.axis === r.axis && c.y > 400 && Math.abs((r.axis ? c.x : c.z) - r.c) < r.half && c.half[1] < 30).map((c) => c.y);
    const busy = [];
    for (const y of heights.sort((a, b) => a - b)) {
      const last = busy.at(-1);
      if (!last || y - last.from > 200) busy.push({ from: y, y, sum: y, n: 1 });
      else { last.sum += y; last.n++; last.y = last.sum / last.n; }
    }
    r.lanes = [];
    for (const y of [...busy.map((l) => l.y), 6200]) {
      for (let free = (r.lanes.at(-1) ?? 200) + 800; free < y - 400; free += 800) r.lanes.push(free);
      if (busy.length) r.lanes.push(y);
    }
    return r.lanes;
  }
  // the next lane up (1) or down (-1), or the nearest (0)
  function changeLane(way) {
    const lanes = lanesOf(roadAt(at[0], at[2], yaw));
    if (!way) level = lanes.reduce((a, b) => (Math.abs(b - at[1]) < Math.abs(a - at[1]) ? b : a));
    else level = (way > 0 ? lanes.find((y) => y > level + 100) : lanes.findLast((y) => y < level - 100)) ?? level;
  }

  const inside = (b, [x, y, z], [cx, cy, cz]) =>
    x > b.x0 - cx && x < b.x1 + cx && y > b.y0 - cy && y < b.top + cy && z > b.z0 - cz && z < b.z1 + cz;
  // Put the car on the nearest road, by the right kerb in line with the
  // parked ones, where there is room to pull out (the traffic goes past)
  function respawn() {
    const r = roadAt(at[0], at[2], yaw), way = along(r, yaw);
    const [fx, fz] = ahead(way), side = Math.max(r.half - 120, 320);
    yaw = way + (flying ? 0 : 0.32);   // (its nose already out, to the left)
    speed3 = [0, 0, 0];
    const x = r.axis ? r.c + Math.cos(way) * side : clamp(at[0], r.x0 + 600, r.x1 - 600);
    const z = r.axis ? clamp(at[2], r.z0 + 300, r.z1 - 300) : r.c - Math.sin(way) * side;
    const y = flying ? level : groundAt(x, z) + halfY() + 1;
    const spots = [...Array(80).keys()].map((k) => [x + fx * 150 * k, y, z + fz * 150 * k]);
    // (short of such a place not too far, anywhere it fits)
    const free = (from, ahead) => {
      const clear = reach(way).map((v, i) => v + (i === (r.axis ? 2 : 0) ? ahead : 20));
      return from.find((spot) => !walls.some((b) => inside(b, spot, clear)));
    };
    at = free(spots.slice(0, 25), 600) ?? free(spots, 100) ?? spots[0];
    near = null;
    crashed = 0;
    wreck.hidden = true;
    look = yaw;
    eye = null;
  }

  function setFlying(on) {
    flying = on;
    dialog.classList.toggle('is-flying', on);
    if (!on) return;
    level = at[1] + 500;
    changeLane(1);
  }

  function open(cam, fov, made) {
    if (city !== made) {
      city = made;
      ({ roads, grounds } = readRoads(city));
      traffic = readTraffic(city);
      // (not what lies flat on the ground: a car drives over it)
      walls = obstacles(city).filter((b) => b.top > 34);
      room = { x0: city.ground.x0 + 500, x1: city.ground.x1 - 500, z0: city.ground.z0 + 500, z1: city.ground.z1 - 500, high: 12000 };
    }
    lens = fov;
    at = [cam.matrix[12], 0, cam.matrix[14]];
    yaw = cam.yaw ?? Math.atan2(cam.matrix[8], cam.matrix[10]);
    size = 1;
    steer = spin = lean = dip = flame = wide = tilt = under = 0;
    release();
    setFlying(false);
    respawn();
    dialog.showModal();
    dialog.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------ the ride

  function drive(dt, t, withTraffic) {
    const live = crashed <= 0;
    const gas = live ? axis('forward', 'back') : 0;
    const wheel = live ? axis('left', 'right') : 0;
    const drift = live && !flying && down('up');
    const pushing = live && (turbo || down('turbo')) && gas > 0;
    steer += (wheel - steer) * ease(dt, 7);
    flame += (Number(pushing) - flame) * ease(dt, 9);

    // the velocity, along the car and across it
    const [fx, fz] = ahead(yaw), rx = -fz, rz = fx;
    let vf = speed3[0] * fx + speed3[2] * fz, vr = speed3[0] * rx + speed3[2] * rz;
    const top = (flying ? TOP.sky : TOP.road) * (pushing ? TURBO : 1);
    if (gas > 0) vf += PUSH * (pushing ? 2 : 1) * (vf < 0 ? 2.5 : 1 - vf / top) * dt;
    else if (gas < 0) vf = vf > 0 ? Math.max(0, vf - 3200 * dt) : Math.max(-900, vf - 900 * dt);
    else vf *= Math.exp(-dt * (live ? 0.4 : 2.5));
    if (drift) vf *= Math.exp(-dt * 0.8);
    vr *= Math.exp(-dt * (drift ? 1.3 : flying ? 2.6 : 7));
    speed3[0] = fx * vf + rx * vr;
    speed3[2] = fz * vf + rz * vr;

    const rate = steer * clamp(vf / 500, -1, 1) * (drift ? 2.3 : 1.55) / (1 + Math.abs(vf) / 7000);
    yaw += rate * dt;
    // hands off the wheel, it follows the road it is on, and comes back in
    // from along its edge (the parked cars, or in the sky the fronts)
    const road = roadAt(at[0], at[2], yaw);
    const onRoad = offRoad(road, at[0], at[2]) === 0;
    if (!wheel && onRoad && vf > 300) {
      const way = along(road, yaw);
      const right = road.axis ? (at[0] - road.c) * Math.cos(way) : (road.c - at[2]) * Math.sin(way);
      const out = Math.max(0, Math.abs(right) - 0.5 * road.half);
      const off = wrap(way + Math.sign(right) * Math.min(0.3, out / 400) - yaw);
      if (Math.abs(off) < 0.5) yaw += off * ease(dt, 1.6);
    }

    size += ((flying ? SKY_SCALE : 1) - size) * ease(dt, 1.4);
    if (flying) speed3[1] += (clamp((level - at[1]) * 2, -1300, 1300) - speed3[1]) * ease(dt, 4);
    else speed3[1] -= 3000 * dt;
    // something over it (the metro, a footbridge) on its way up: aside, to
    // the middle of the road, then along it
    if (under > 0 && flying) {
      under -= dt;
      const i = road.axis ? 0 : 2, aside = road.c - at[i];
      if (Math.abs(aside) > 60) speed3[i] = clamp(aside * 3, -600, 600);
      else speed3[2 - i] = Math.sign(ahead(along(road, yaw))[road.axis ? 1 : 0]) * Math.max(600, Math.abs(speed3[2 - i]));
    }

    // the walls near it (looked up again now and then: there are thousands)
    if (!near || Math.hypot(at[0] - near.x, at[2] - near.z) > NEAR / 3) {
      const [x, , z] = at;
      near = { x, z, walls: walls.filter((b) => b.x1 > x - NEAR && b.x0 < x + NEAR && b.z1 > z - NEAR && b.z0 < z + NEAR) };
    }
    room.low = groundAt(at[0], at[2]) + halfY();
    const step = speed3.map((v) => v * dt);
    const next = move(near.walls, room, at, step, reach());
    let shock = 0;
    for (let i = 0; i < 3; i++) {
      if (Math.abs(next[i] - at[i] - step[i]) < 0.01) continue;
      if (i === 1 && flying && step[i] > 0) under = 0.4;
      // (the edge of the map only stops it)
      const edge = i === 0 ? [room.x0, room.x1] : [room.z0, room.z1];
      if (i !== 1 && !edge.includes(next[i])) shock = Math.max(shock, Math.abs(speed3[i]));
      speed3[i] *= i === 1 ? 0 : -0.25;
    }
    at = next;
    if (withTraffic && live) shock = Math.max(shock, bump(t));
    if (shock > CRASH && live) {
      crashed = CRASH_TIME;
      wreck.hidden = false;
    }
    if (crashed > 0 && (crashed -= dt) <= 0) respawn();

    spin += vf * dt / (28 * size);
    lean += (clamp(rate * Math.abs(vf) / 3500, -1, 1) * (flying ? 0.5 : -0.05) - lean) * ease(dt, 5);
    dip += ((flying ? clamp(speed3[1] / 4000, -0.25, 0.25) : 0) - dip) * ease(dt, 4);
    return { gas, vf, road, onRoad, pushing };
  }

  // Into another car: pushed out of it by the shortest way, and off with
  // its speed (it never stops: it is on rails). Returns how hard.
  function bump(t) {
    const mine = reach();
    let shock = 0;
    for (const car of traffic) {
      // (quickly: its lane is elsewhere)
      const across = car.axis ? 0 : 2;
      if (Math.abs(car.y - at[1]) >= car.half[1] + mine[1] || Math.abs((across ? car.z : car.x) - at[across]) >= car.half[across] + mine[across]) continue;
      const p = placeOf(car, t), ahead = 2 - across;
      const deep = [0, 2].map((i) => car.half[i] + mine[i] - Math.abs(at[i] - p[i]));
      if (deep[0] <= 0 || deep[1] <= 0) continue;
      const i = deep[0] < deep[1] ? 0 : 2, way = Math.sign(at[i] - p[i]) || 1;
      const theirs = i === ahead ? car.speed : 0, gap = speed3[i] - theirs;
      // (through the walls' check, so it isn't pushed into one)
      const push = [0, 0, 0];
      push[i] = way * deep[i / 2];
      at = move(near.walls, room, at, push, mine);
      if (gap * way < 0) {
        shock = Math.max(shock, Math.abs(gap) * 0.6);
        speed3[i] = theirs - gap * 0.35;
      }
    }
    return shock;
  }

  // ------------------------------------------------------------ what is seen

  function film(dt, vf) {
    const fast = clamp(Math.abs(vf) / TOP.sky, 0, 1.2);
    look += wrap(yaw + (vf < -200 ? Math.PI : 0) - look) * (eye ? ease(dt, vf < -200 ? 2 : 4.5) : 1);
    const back = (820 + 160 * fast * Number(!calm)) * size, high = 290 * size;
    const from = [at[0], at[1] + halfY() + 30 * size, at[2]];
    // (from the car to its place behind: short of any wall on the way)
    const gap = 45 * Math.max(0.6, size);
    const [fx, fz] = ahead(look);
    eye = move(near?.walls ?? walls, { ...room, low: groundAt(at[0], at[2]) + 60 }, from, [-fx * back, high - 60 * size, -fz * back], [gap, gap * 0.7, gap]);
    const dx = at[0] - eye[0], dz = at[2] - eye[2], far = Math.hypot(dx, dz);
    const facing = far > 60 * size ? Math.atan2(-dx, -dz) : look;
    // (a phone held upright: higher up in the picture, over the pedals)
    const aim = innerHeight > innerWidth ? -90 : 130;
    tilt = clamp(Math.atan2(at[1] + aim * size - eye[1], Math.max(far, 1)), -0.6, 0.15);
    wide += ((calm ? 0 : fast * 0.2) - wide) * ease(dt, 3);
    return { matrix: pose(...eye, facing, tilt), yaw: facing, pitch: tilt };
  }

  function model(state) {
    // (toward -z, then raised, leaned and turned)
    const way = times(turn(0, 1, 0, yaw), times(turn(1, 0, 0, dip), turn(0, 0, 1, lean)));
    const fold = clamp((1 - size) / (1 - SKY_SCALE) * 1.6, 0, 1);
    const list = boxes({ fold, spin, steer, braking: state.gas < 0, flame });
    const place = (p) => rotate(way, [p[0] * size, (p[1] - HALF[1]) * size, p[2] * size]).map((v, i) => v + at[i]);
    list.forEach(([middle, dims, color, strength, own], k) => {
      data.set([...place(middle), KIND.CAR, ...dims.map((v) => v * size), 0, ...color, strength, ...(own ? times(way, own) : way)], k * FLOATS);
    });
    const beam = rotate(way, [0, -0.12, -1]);
    const lights = [
      { own: true, pos: place([0, 70, -230]), color: WHITE, power: 6e5 * size, range: 3200, dir: beam, cone: 0.86, hero: -1 },
      { own: true, pos: place([0, 14, 0]), color: flying ? CYAN : ORANGE, power: 5e4 * size * size, range: 700, dir: [0, -1, 0], cone: -2, hero: -1 },
    ];
    return { data, count: list.length, lights };
  }

  // In the sky: dashes of light along both edges of the lane
  function guides({ road, onRoad }) {
    if (!flying || !onRoad) return [];
    const lines = [], i = road.axis ? 2 : 0, way = along(road, yaw);
    const sign = i ? -Math.cos(way) : -Math.sin(way), first = Math.round(at[i] / 600) * 600;
    for (let k = -2; k < 14; k++) {
      const a = first + sign * k * 600;
      for (const side of [-1, 1]) {
        const c = road.c + side * road.half * 0.85, y = level - 70;
        const color = side * sign * (i ? -1 : 1) > 0 ? CYAN : ORANGE;
        lines.push([...(i ? [c, y, a - 110, c, y, a + 110] : [a - 110, y, c, a + 110, y, c]), ...color, 5]);
      }
    }
    return lines;
  }

  let shown = null;
  function camera() { return shown; }
  function render(renderer, t, dt, withTraffic) {
    const state = drive(dt, t, withTraffic);
    tapped.clear();
    shown = film(dt, state.vf);
    renderer.setCamera(shown.matrix, lens + wide);
    renderer.setCar(model(state));
    renderer.setTrails(guides(state));
    renderer.render(t, { glitch: crashed > 0 && !calm ? clamp(crashed / CRASH_TIME, 0, 1) : 0 });

    const text = String(Math.round(Math.hypot(speed3[0], speed3[2]) * KMH));
    if (kmh.value !== text) kmh.value = text;
    const lanes = flying ? lanesOf(state.road) : null;
    const where = flying ? `${lane.dataset.lane} ${lanes.filter((y) => y < level + 100).length}/${lanes.length}` : lane.dataset.street;
    if (lane.textContent !== where) lane.textContent = where;
    last = renderer;
  }

  // ------------------------------------------------------------ keys and buttons

  let last = null;   // the renderer, to take the car away on leaving
  function release() {
    held.clear();
    tapped.clear();
    turbo = false;
  }
  function press(action) {
    if (action === 'fly') setFlying(!flying);
    else if (action === 'respawn') respawn();
    else {
      if (flying && (action === 'up' || action === 'down')) changeLane(action === 'up' ? 1 : -1);
      held.add(action);
      tapped.add(action);   // (a short tap can fall between two frames)
    }
  }
  dialog.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    turbo = event.shiftKey;
    const action = PLACES[event.code] ?? KEYS[event.key] ?? KEYS[event.key.toLowerCase()];
    if (!action || (event.key === ' ' && event.target.closest('button'))) return;
    event.preventDefault();
    if (!event.repeat) press(action);
  });
  dialog.addEventListener('keyup', (event) => {
    turbo = event.shiftKey;
    held.delete(PLACES[event.code] ?? KEYS[event.key] ?? KEYS[event.key.toLowerCase()]);
  });
  for (const pedal of dialog.querySelectorAll('[data-hold]')) {
    const { hold } = pedal.dataset;
    pedal.addEventListener('pointerdown', (event) => { event.preventDefault(); pedal.setPointerCapture(event.pointerId); press(hold); });
    pedal.addEventListener('lostpointercapture', () => held.delete(hold));
    pedal.addEventListener('contextmenu', (event) => event.preventDefault());   // (a long press)
  }
  // (the keys go on driving after a click on a button)
  const button = (name, action) => dialog.querySelector(name).addEventListener('click', () => { action(); dialog.focus({ preventScroll: true }); });
  button('.cv-fly', () => press('fly'));
  button('.cv-respawn', respawn);
  dialog.querySelector('.cv-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    release();
    last?.setCar(null);
    last = null;
  });
  window.addEventListener('blur', release);
  document.addEventListener('visibilitychange', release);

  return {
    get active() { return dialog.open; },
    // (for cvDebug)
    get state() { return { at, yaw, speed: speed3, flying, level, size, crashed }; },
    open, render, camera, close: () => dialog.close(),
  };
}
