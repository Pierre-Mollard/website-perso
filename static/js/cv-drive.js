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

  Hit hard, another car blows up (cv-wrecks.js); the visitor's takes
  damage, smokes, and ends the same way.

  The camera follows behind. The mouse turns it round the car: dragged, or
  just moved once a click on the city has captured it (Esc frees it). It
  comes back behind by itself after a while.
*/
import { pose } from './city/math.js';
import { FLOATS, KIND } from './city/format.js';
import { obstacles, move } from './cv-flight.js';
import { makeWrecks, putBox, turn, times, rotate } from './cv-wrecks.js';

// By the key's place (WASD, ZQSD on a French keyboard), or its letter
const PLACES = { KeyW: 'forward', KeyS: 'back', KeyA: 'left', KeyD: 'right' };
const KEYS = {
  ArrowUp: 'forward', ArrowDown: 'back', ArrowLeft: 'left', ArrowRight: 'right',
  ' ': 'up', c: 'down', f: 'fly', r: 'respawn', v: 'view', b: 'behind',
};

const HALF = [85, 50, 200];      // half the car: across, up, along
const SKY_SCALE = 0.4;           // its size in the flying lanes
const TOP = { road: 3000, sky: 4000 }, PUSH = 1500;   // units a second (and per second)
const TURBO = 1.6;
const KMH = 0.07;                // a car's 400 units are about 4.5 m; the rest is generosity
const CRASH = 3300;              // hitting a wall at this speed ends the ride
const CRASH_TIME = 2.4;          // s, before the car is back on the road
const ACCIDENT = 1000;           // hitting another car this much faster than it goes: it blows up
const NEAR = 3500;               // how far round the car the walls are looked at

// the camera's angle above the car, how far it may be turned up and down
// from there, how far a pixel of the mouse turns it; s before it comes back
const RISE = 0.34, TURN_DOWN = -0.42, TURN_UP = 0.6, MOUSE = 0.0028, COME_BACK = 2;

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
// The cars parked along the kerbs (generate.js: a body, a cabin, two
// lights), the same way, but standing still
const isParked = (w, h, d) => (w === 170 && h === 62 && d === 430) || (w === 150 && h === 52 && d === 230);
function readParked({ instances }) {
  const cars = [];
  for (let i = 0; i < instances.length; i += FLOATS) {
    if (instances[i + 3] !== KIND.SOLID || instances[i + 5] !== 62 || !isParked(...instances.subarray(i + 4, i + 7))) continue;
    cars.push({ x: instances[i], y: instances[i + 1] + 31, z: instances[i + 2], half: [85, 31, 215], axis: 1, speed: 0, run: 1, phase: 0.5, parked: true });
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
  const data = new Float32Array(FLOATS * 420);   // (renderer.js carMax)
  let turbo = false;
  let city, roads, grounds, traffic, parked, walls, near, room, lens;
  let at, yaw, speed3, size, steer, spin, lean, dip, crashed, flame;
  let flying, level;                 // in the sky: the height of its lane
  let under;                         // s, how long it still slides out from under something
  let wrecks, damage;                // 0 as new .. 1 the end
  let eye, look, tilt, wide;         // the camera: its place, direction, lens
  let round = [0, 0], idle = 0;      // how far the visitor turned it (sideways, up), s since
  let view = 0, zoom = 1;            // behind, further behind, on the bonnet
  let out = 1;                       // how much of its way back it has, past the walls
  let shake = 0;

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
      return from.find((spot) => !walls.some((b) => inside(b, spot, clear))
        && !parked.some((c) => !c.gone && [0, 1, 2].every((i) => Math.abs([c.x, c.y, c.z][i] - spot[i]) < c.half[i] + clear[i])));
    };
    at = free(spots.slice(0, 25), 600) ?? free(spots, 100) ?? spots[0];
    near = null;
    crashed = damage = lean = dip = 0;
    round = [0, 0];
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
      parked = readParked(city);
      wrecks = makeWrecks(city, calm);
      // (not what lies flat on the ground: a car drives over it; nor the
      // parked cars: they can be hit)
      walls = obstacles(city).filter((b) => b.top > 34 && !isParked(b.x1 - b.x0, b.top - b.y0, b.z1 - b.z0));
      room = { x0: city.ground.x0 + 500, x1: city.ground.x1 - 500, z0: city.ground.z0 + 500, z1: city.ground.z1 - 500, high: 12000 };
    }
    lens = fov;
    at = [cam.matrix[12], 0, cam.matrix[14]];
    yaw = cam.yaw ?? Math.atan2(cam.matrix[8], cam.matrix[10]);
    size = 1;
    steer = spin = lean = dip = flame = wide = tilt = under = shake = 0;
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
    if (flying && live) speed3[1] += (clamp((level - at[1]) * 2, -1300, 1300) - speed3[1]) * ease(dt, 4);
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
    if (shock > 700) wrecks.sparks([at[0] + step[0] * 2, at[1], at[2] + step[2] * 2], speed3, size);
    const others = withTraffic ? traffic : [];
    if (live) shock = Math.max(shock, bump(t, others), bump(t, parked));
    const inWay = wrecks.inWay(at, reach());
    if (inWay && Math.hypot(speed3[0], speed3[2]) > 100) {
      wrecks.shove(inWay, speed3);
      speed3 = speed3.map((v) => v * 0.9);
    }
    if (live) {
      if (shock > 700) damage += 0.5 * shock / CRASH;
      if (damage > 0.5 && Math.random() < dt * 25) {
        const [nx, nz] = ahead(yaw);
        wrecks.smoulder([at[0] + nx * 140 * size, at[1] + 30 * size, at[2] + nz * 140 * size], speed3, size * 0.8, damage > 0.8);
      }
      if (shock > CRASH || damage >= 1) {
        crashed = CRASH_TIME;
        wreck.hidden = false;
        wrecks.explode(at, speed3, size, at);
        speed3[1] = 900;
      }
    }
    wrecks.update(dt, t, others, parked, placeOf, { walls: near.walls, room, groundAt, from: at });
    if (crashed > 0 && (crashed -= dt) <= 0) respawn();

    spin += vf * dt / (28 * size);
    if (crashed > 0) {   // (thrown over, until it is down again)
      if (at[1] > room.low + 20) { lean += 3.2 * dt; dip += 1.1 * dt; }
    } else lean += (clamp(rate * Math.abs(vf) / 3500, -1, 1) * (flying ? 0.5 : -0.05) - lean) * ease(dt, 5);
    if (crashed <= 0) dip += ((flying ? clamp(speed3[1] / 4000, -0.25, 0.25) : 0) - dip) * ease(dt, 4);
    return { gas, vf, road, onRoad, pushing };
  }

  // Into another car: fast, it blows up and the visitor's goes on through,
  // slower. Otherwise pushed out of it by the shortest way, and off with
  // its speed (it never stops: it is on rails). Returns how hard.
  function bump(t, cars) {
    const mine = reach();
    let shock = 0;
    for (const car of cars) {
      if (car.gone) continue;
      // (quickly: its lane is elsewhere)
      const across = car.axis ? 0 : 2;
      if (Math.abs(car.y - at[1]) >= car.half[1] + mine[1] || Math.abs((across ? car.z : car.x) - at[across]) >= car.half[across] + mine[across]) continue;
      const p = placeOf(car, t), ahead = 2 - across;
      const deep = [0, 2].map((i) => car.half[i] + mine[i] - Math.abs(at[i] - p[i]));
      if (deep[0] <= 0 || deep[1] <= 0) continue;
      const i = deep[0] < deep[1] ? 0 : 2, way = Math.sign(at[i] - p[i]) || 1;
      const theirs = i === ahead ? car.speed : 0, gap = speed3[i] - theirs;
      const own = car.axis ? [0, 0, car.speed] : [car.speed, 0, 0];
      const hard = Math.hypot(speed3[0] - own[0], speed3[2] - own[2]);
      if (hard > ACCIDENT && car.half[1] < 50) {   // (not a metro car: too heavy)
        const thrown = own.map((v, k) => v * 0.35 + speed3[k] * 0.75);
        thrown[1] = clamp(300 + hard * 0.3, 0, 1300);
        wrecks.wreck(car, p, thrown, at);
        speed3 = speed3.map((v, k) => v * 0.72 + own[k] * 0.1);
        shock = Math.max(shock, hard * 0.45);
        continue;
      }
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

  // The mouse (or a finger) moved by x, y pixels: the camera round the car
  function lookAround(x, y) {
    round = [wrap(round[0] - x * MOUSE), clamp(round[1] + y * MOUSE, TURN_DOWN, TURN_UP)];
    idle = 0;
  }

  // How much of the way (0..1) from a point is free of walls, `gap` round it
  function sight(from, way, gap) {
    let free = 1;
    for (const b of near?.walls ?? walls) {
      const lo = [b.x0, b.y0, b.z0], hi = [b.x1, b.top, b.z1];
      let enter = -Infinity, leave = Infinity;
      for (let i = 0; i < 3; i++) {
        const a = (lo[i] - gap - from[i]) / (way[i] || 1e-9), c = (hi[i] + gap - from[i]) / (way[i] || 1e-9);
        enter = Math.max(enter, Math.min(a, c));
        leave = Math.min(leave, Math.max(a, c));
      }
      if (enter > 0 && enter < leave) free = Math.min(free, enter);   // (not one it is already in)
    }
    return Math.max(0.12, free);
  }

  function film(dt, t, vf) {
    const fast = clamp(Math.abs(vf) / TOP.sky, 0, 1.2);
    const [side, up] = round;
    idle = drag ? 0 : idle + dt;
    if (idle > COME_BACK && Math.abs(vf) > 400) round = round.map((v) => v * (1 - ease(dt, 2.5)));
    look += wrap(yaw + (vf < -200 && view < 2 ? Math.PI : 0) - look) * (eye && view < 2 ? ease(dt, vf < -200 ? 2 : 4.5) : 1);
    const toward = look + side + (down('behind') ? Math.PI : 0);
    let facing = toward;
    if (view === 2 && crashed <= 0) {
      // on the bonnet, just ahead of the roof
      const [fx, fz] = ahead(yaw);
      eye = [at[0] + fx * 70 * size, at[1] + 68 * size, at[2] + fz * 70 * size];
      tilt = clamp(dip * 0.6 - 0.05 - up, -0.7, 0.5);
    } else {
      const far = Math.hypot(820 + 160 * fast * Number(!calm), 290) * size * zoom * (view ? 1.9 : 1);
      const back = far * Math.cos(RISE + up), high = far * Math.sin(RISE + up);
      const from = [at[0], at[1] + halfY() + 30 * size, at[2]];
      // (from the car to its place behind: short of any wall on the way)
      const gap = 45 * Math.max(0.6, size);
      const [fx, fz] = ahead(toward);
      const way = [-fx * back, high - 60 * size, -fz * back];
      way[1] = Math.max(way[1], groundAt(at[0], at[2]) + 60 - from[1]);
      // (in at once, back out gently)
      const clear = sight(from, way, gap);
      out = Math.min(clear, eye ? out + (1 - out) * ease(dt, 3) : 1);
      eye = from.map((v, i) => v + way[i] * out);
      const dx = at[0] - eye[0], dz = at[2] - eye[2], off = Math.hypot(dx, dz);
      if (off > 60 * size) facing = Math.atan2(-dx, -dz);
      // (a phone held upright: higher up in the picture, over the pedals)
      const aim = innerHeight > innerWidth ? -90 : 130;
      tilt = clamp(Math.atan2(at[1] + aim * size - eye[1], Math.max(off, 1)), -0.95, 0.35);
    }
    wide += ((calm ? 0 : fast * 0.2) - wide) * ease(dt, 3);
    // an explosion nearby
    shake = calm ? 0 : Math.max(shake * (1 - ease(dt, 5)), wrecks.takeBoom());
    facing += shake * 0.025 * Math.sin(t * 61);
    const pitch = tilt + shake * 0.025 * Math.sin(t * 73 + 1);
    return { matrix: pose(...eye, facing, pitch), yaw: facing, pitch };
  }

  function model(state) {
    // (toward -z, then raised, leaned and turned)
    const way = times(turn(0, 1, 0, yaw), times(turn(1, 0, 0, dip), turn(0, 0, 1, lean)));
    const fold = clamp((1 - size) / (1 - SKY_SCALE) * 1.6, 0, 1);
    const list = boxes({ fold, spin, steer, braking: state.gas < 0, flame });
    const place = (p) => rotate(way, [p[0] * size, (p[1] - HALF[1]) * size, p[2] * size]).map((v, i) => v + at[i]);
    const burnt = crashed > 0;   // (black, its lights out)
    list.forEach(([middle, dims, color, strength, own], k) => {
      putBox(data, k, place(middle), dims.map((v) => v * size), burnt ? [0.03, 0.028, 0.028] : color, burnt ? BODY : strength, own ? times(way, own) : way);
    });
    const count = wrecks.draw(data, list.length, eye);
    if (burnt) return { data, count, lights: wrecks.lights() };
    const beam = rotate(way, [0, -0.12, -1]);
    const lights = [
      { own: true, pos: place([0, 70, -230]), color: WHITE, power: 6e5 * size, range: 3200, dir: beam, cone: 0.86, hero: -1 },
      { own: true, pos: place([0, 14, 0]), color: flying ? CYAN : ORANGE, power: 5e4 * size * size, range: 700, dir: [0, -1, 0], cone: -2, hero: -1 },
    ];
    return { data, count, lights: [...lights, ...wrecks.lights()] };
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
    if (wrecks.takeChanged()) renderer.cityChanged();
    shown = film(dt, t, state.vf);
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
    else if (action === 'view') { view = (view + 1) % 3; round = [0, 0]; }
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
  // The camera: the mouse or a finger dragged on the city. A click captures
  // the mouse: moving it is then enough (Esc: the browser frees it).
  let drag = null;
  const captured = () => document.pointerLockElement === dialog;
  dialog.addEventListener('pointerdown', (event) => {
    if (event.target !== dialog || event.button !== 0 || drag || captured()) return;
    dialog.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
  });
  dialog.addEventListener('pointermove', (event) => {
    if (captured()) { lookAround(event.movementX, event.movementY); return; }
    if (event.pointerId !== drag?.id) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    lookAround(dx * 1.6, dy * 1.6);
    Object.assign(drag, { x: event.clientX, y: event.clientY, moved: true });
  });
  dialog.addEventListener('pointerup', (event) => {
    if (event.pointerId !== drag?.id) return;
    // (a browser may refuse: dragging still works)
    if (!drag.moved && event.pointerType === 'mouse') dialog.requestPointerLock?.()?.catch?.(() => {});
    drag = null;
  });
  dialog.addEventListener('lostpointercapture', () => { drag = null; });
  dialog.addEventListener('wheel', (event) => {
    if (event.ctrlKey) return;
    event.preventDefault();
    zoom = clamp(zoom * (event.deltaY > 0 ? 1.12 : 1 / 1.12), 0.6, 2.2);
  }, { passive: false });
  // (the keys go on driving after a click on a button)
  const button = (name, action) => dialog.querySelector(name).addEventListener('click', () => { action(); dialog.focus({ preventScroll: true }); });
  button('.cv-fly', () => press('fly'));
  button('.cv-respawn', respawn);
  dialog.querySelector('.cv-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    release();
    if (captured()) document.exitPointerLock();
    wrecks.clear();   // (the city as it was)
    last?.cityChanged();
    last?.setCar(null);
    last = null;
  });
  window.addEventListener('blur', release);
  document.addEventListener('visibilitychange', release);

  return {
    get active() { return dialog.open; },
    // (for cvDebug)
    get state() { return { at, yaw, speed: speed3, flying, level, size, crashed, damage, round, view, wrecks: wrecks.count }; },
    open, render, camera, close: () => dialog.close(),
  };
}
