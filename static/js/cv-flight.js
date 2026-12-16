/*
  The viewfinder's free camera. Keep the tour's pose for the way back.
  WASD travels level, even while looking down; Space and C change height.
*/
import { FLOATS, KIND } from './city/format.js';

// The same physical keys on QWERTY and AZERTY. Accept the letters too:
// the language of the page needn't be the layout of the keyboard.
const DIRECTIONS = { KeyW: 'forward', KeyS: 'back', KeyA: 'left', KeyD: 'right' };
const LETTERS = { w: 'forward', z: 'forward', s: 'back', a: 'left', q: 'left', d: 'right', c: 'down' };
const CONTROLS = { ' ': 'up', ArrowLeft: 'turnLeft', ArrowRight: 'turnRight', ArrowUp: 'lookUp', ArrowDown: 'lookDown' };

const CRUISE = 1400;    // world units a second, about as fast as the flying cars
// A notch at a time, from lining up a close-up to crossing the whole city.
const SPEEDS = [0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8];
const CLEAR = 80;       // room for the near plane of the lens
const LOW = 160, HIGH = 40000;   // above the traffic, up past the tallest spires (about 30 000)

// Start with the buildings and bridges that hide the CV panels. Off the
// route the camera can also run into screens, signs and balconies.
function obstacles({ solids, instances }) {
  const blocks = solids.slice();
  for (let i = 0; i < instances.length; i += FLOATS) {
    const kind = instances[i + 3];
    if (kind !== KIND.SIGN && kind !== KIND.SCREEN && kind !== KIND.FILM && kind !== KIND.SOLID) continue;
    const x = instances[i], y = instances[i + 1], z = instances[i + 2];
    const w = instances[i + 4], h = instances[i + 5], d = instances[i + 6];
    // Leave out thin poles, wires and the like.
    if (kind === KIND.SOLID && [w, h, d].filter((size) => size >= CLEAR).length < 2) continue;
    blocks.push({ x0: x - w / 2, x1: x + w / 2, y0: y, top: y + h, z0: z - d / 2, z1: z + d / 2 });
  }
  return blocks;
}

// Sweep one axis at a time: stop at a wall, but keep sliding along it.
// Check the whole step so even a thin bridge can't be skipped at speed.
function slide(at, to, lo, hi) {
  if (at <= lo - CLEAR) return Math.min(to, lo - CLEAR);
  if (at >= hi + CLEAR) return Math.max(to, hi + CLEAR);
  return to;   // starting inside the clearance: let the camera out
}

function move(blocks, ground, at, delta) {
  const { x0, x1, z0, z1 } = ground;
  const [x, y, z] = at;
  let nx = Math.max(x0, Math.min(x1, x + delta[0]));
  let ny = Math.max(LOW, Math.min(HIGH, y + delta[1]));
  let nz = Math.max(z0, Math.min(z1, z + delta[2]));
  for (const b of blocks) {
    if (y <= b.y0 - CLEAR || y >= b.top + CLEAR) continue;
    if (z > b.z0 - CLEAR && z < b.z1 + CLEAR) nx = slide(x, nx, b.x0, b.x1);
  }
  for (const b of blocks) {
    if (nx <= b.x0 - CLEAR || nx >= b.x1 + CLEAR) continue;
    if (y > b.y0 - CLEAR && y < b.top + CLEAR) nz = slide(z, nz, b.z0, b.z1);
  }
  for (const b of blocks) {
    if (nx <= b.x0 - CLEAR || nx >= b.x1 + CLEAR) continue;
    if (nz > b.z0 - CLEAR && nz < b.z1 + CLEAR) ny = slide(y, ny, b.y0, b.top);
  }
  return [nx, ny, nz];
}

export function makeFlight(city, origin, calm) {
  let position = origin, blocks;
  const velocity = [0, 0, 0];
  const held = new Set(), tapped = new Set();
  let factor = 1, boost = false;
  const down = (key) => held.has(key) || tapped.has(key);
  const axis = (plus, minus) => Number(down(plus)) - Number(down(minus));

  function key(event) {
    boost = event.shiftKey;
    const action = DIRECTIONS[event.code] ?? LETTERS[event.key.toLowerCase()] ?? CONTROLS[event.key];
    if (!action) return false;
    if (event.type === 'keyup') held.delete(action);
    else if (!event.repeat) {
      held.add(action);
      tapped.add(action);   // a short tap can fall entirely between frames
    }
    return true;
  }

  function stop() {
    held.clear();
    tapped.clear();
    boost = false;
    velocity.fill(0);
  }

  function changeSpeed(step) {
    factor = SPEEDS[SPEEDS.indexOf(factor) + step] ?? factor;
    return factor;
  }

  function advance(yaw, pitch, fov, dt) {
    const forward = axis('forward', 'back'), right = axis('right', 'left'), up = axis('up', 'down');
    // Turn with the frame clock too, independent of keyboard repeat.
    // Steering slows down as the lens zooms in.
    const turn = axis('turnLeft', 'turnRight') * 2 * fov * dt;
    const tilt = axis('lookUp', 'lookDown') * 1.5 * fov * dt;
    tapped.clear();
    const length = Math.hypot(forward, right, up);
    const speed = CRUISE * factor * (boost ? 3 : 1) / (length || 1);
    const s = Math.sin(yaw + turn / 2), c = Math.cos(yaw + turn / 2);
    const direction = [right * c - forward * s, up, -forward * c - right * s];
    // Ease in, brake a little faster. Integrate the exponential over the
    // frame so a 30 Hz flight covers the same distance as one at 60 Hz.
    const tau = calm ? 0 : length ? 0.12 : 0.07;
    const gain = tau ? 1 - Math.exp(-dt / tau) : 1;
    const delta = direction.map((v, i) => {
      const target = v * speed, change = (target - velocity[i]) * gain;
      velocity[i] += change;
      if (!target && Math.abs(velocity[i]) < 1) velocity[i] = 0;
      return target * dt - change * tau;
    });
    if (delta.some(Boolean)) {
      blocks ??= obstacles(city);   // no need to build this just to take a photo
      const next = move(blocks, city.ground, position, delta);
      // Lose only the speed into a wall or map edge. Slide along it and
      // let the first keystroke away from it move the camera immediately.
      for (let i = 0; i < 3; i++) if (next[i] !== position[i] + delta[i]) velocity[i] = 0;
      position = next;
    }
    return [yaw + turn, pitch + tilt];
  }

  return {
    get position() { return position; },
    get moving() { return held.size > 0 || tapped.size > 0 || velocity.some(Boolean); },
    key, stop, advance, changeSpeed,
    reset() { stop(); position = origin; factor = 1; },
  };
}
