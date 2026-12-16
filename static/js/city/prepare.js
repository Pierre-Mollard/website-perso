/*
  The city's boxes put in order for drawing fast (renderer.js), done once,
  in the worker (city/worker.js) with the rest of the city's making.

  The city is cut in square cells of CELL units (on the ground): each a
  run of boxes, side by side in the instance buffer, with its bounding box.
  Each frame, the renderer draws only the cells the camera can see, the
  nearest first (the depth test then skips the hidden pixels of the
  farther ones), and of a far cell only its bigger things: within a cell,
  the boxes go from the biggest to the smallest, so "the n first" are its
  n biggest (`lod`: how many are at least STEPS[k] units big).

  The boxes that move (the cars: they cross many cells) are in cells of
  their own, by lane (prepareCity). Some boxes are in no cell (`always`,
  drawn every frame): the huge ones (the ground, the streets).

  The depth pre-pass (renderer.js) draws of each cell only its boxes at
  least OCCLUDER big (`occluders`: its first ones), and no car.
*/

import { generateCity } from './generate.js';
import { FLOATS, KIND, CELL, STEPS, OCCLUDER } from './format.js';
import { makeRoute } from './route.js';

// how big a box looks, for choosing what to leave out far away: its
// largest side, more for what glows (a lit window, a lamp: seen from afar)
function importance(src, i) {
  const o = i * FLOATS;
  const size = Math.max(src[o + 4], src[o + 5], src[o + 6]);
  const kind = src[o + 3];
  return kind === KIND.GLOW || kind === KIND.SIGN || kind === KIND.SCREEN ? size * 4 : size;
}

// where a moving box (a car, an elevator's cab: shaders.js SCENE_VS) can
// be, all its run long: [min [x, y, z], max]; grown by MOVER_PAD for its
// lights, grown on screen by a pixel far away
const MOVER_PAD = 120;
function moverReach(src, i) {
  const o = i * FLOATS;
  const [x, y, z, , w, h, d] = src.subarray(o, o + 7);
  const axis = src[o + 12], run = src[o + 14];
  const min = [x - w / 2, y, z - d / 2], max = [x + w / 2, y + h, z + d / 2];
  if (axis > 1.5) max[1] += run;                       // up and down its shaft
  else { const k = axis < 0.5 ? 0 : 2; min[k] -= run / 2; max[k] += run / 2; }   // along x or z
  return [min.map((v) => v - MOVER_PAD), max.map((v) => v + MOVER_PAD)];
}

// instances (Float32Array), count -> { instances (in their new order),
// cells: [{ start, count, min [x, y, z], max, lod [count per STEPS],
// occluders (how many of its first the depth pre-pass draws), moving
// (true: cars, no shadow), traffic (cars only, not the elevators) }],
// always: { start, count, occluders (all of them) } }
//
// The moving boxes (7 000 or so cars) are in cells of their own too, by
// the lane they drive in: the boxes of the lanes that go the same way, side
// by side (CELL apart at most), one cell, as big as the space they drive
// through. A lane out of view (a side street behind the camera, the
// traffic up high) is then not drawn. A far one is drawn whole (no lod:
// its lights are seen from afar), and never in the depth pre-pass.
export function prepareCity(instances, count) {
  const cells = new Map();   // "cx,cz" -> [indices]
  const lanes = new Map();   // "m axis,across,along" -> [indices]
  const always = [];
  for (let i = 0; i < count; i++) {
    const o = i * FLOATS;
    const kind = instances[o + 3], w = instances[o + 4], d = instances[o + 6];
    if (kind === KIND.MOVER) {
      // along x: grouped by its z (across) and its run's middle (along), and so on
      const axis = instances[o + 12];
      const across = axis < 0.5 ? instances[o + 2] : instances[o];
      const along = axis < 0.5 ? instances[o] : axis < 1.5 ? instances[o + 2] : instances[o + 1];
      const key = axis > 1.5
        ? `m2,${Math.floor(instances[o] / CELL)},${Math.floor(instances[o + 2] / CELL)}`
        : `m${axis},${Math.floor(across / CELL)},${Math.floor(along / (4 * CELL))},${Math.floor(instances[o + 1] / 1500)}`;
      if (!lanes.has(key)) lanes.set(key, []);
      lanes.get(key).push(i);
      continue;
    }
    if (w > 2 * CELL || d > 2 * CELL) { always.push(i); continue; }
    const key = `${Math.floor(instances[o] / CELL)},${Math.floor(instances[o + 2] / CELL)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(i);
  }
  const out = new Float32Array(count * FLOATS);
  let at = 0;
  const put = (i) => { out.set(instances.subarray(i * FLOATS, i * FLOATS + FLOATS), at * FLOATS); at++; };
  const list = [];
  for (const indices of cells.values()) {
    const sizes = new Map(indices.map((i) => [i, importance(instances, i)]));
    indices.sort((a, b) => sizes.get(b) - sizes.get(a));
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const i of indices) {
      const o = i * FLOATS;
      const [x, y, z, , w, h, d] = instances.subarray(o, o + 7);
      min[0] = Math.min(min[0], x - w / 2); max[0] = Math.max(max[0], x + w / 2);
      min[1] = Math.min(min[1], y); max[1] = Math.max(max[1], y + h);
      min[2] = Math.min(min[2], z - d / 2); max[2] = Math.max(max[2], z + d / 2);
    }
    const lod = STEPS.map((step) => indices.filter((i) => sizes.get(i) >= step).length);
    list.push({ start: at, count: indices.length, min, max, lod, occluders: indices.filter((i) => sizes.get(i) >= OCCLUDER).length });
    indices.forEach(put);
  }
  for (const [key, indices] of lanes) {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const i of indices) {
      const [lo, hi] = moverReach(instances, i);
      for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], lo[k]); max[k] = Math.max(max[k], hi[k]); }
    }
    list.push({ start: at, count: indices.length, min, max, lod: STEPS.map(() => indices.length), occluders: 0, moving: true, traffic: !key.startsWith('m2') });
    indices.forEach(put);
  }
  // (what is in no cell: the huge things, the ground and the streets)
  const alwaysStart = at;
  always.forEach(put);
  return { instances: out, cells: list, always: { start: alwaysStart, count: always.length, occluders: always.length } };
}

// The whole city, ready to draw: generated (generate.js) for the ways of
// the CV's panels (route.js: plan, one entry per panel), its boxes in
// cells, its glass sorted. In the worker (worker.js), or on the page where
// there is none (cv.js).
export function makeCity({ plan, palette, detail, credits }) {
  const city = generateCity({ route: makeRoute(plan), palette, detail, credits });
  const ready = prepareCity(city.instances, city.count);
  // the glass: drawn last, the farthest first, so the nearer is over it
  const order = [...Array(city.glassCount).keys()].sort((a, b) => city.glass[a * FLOATS + 2] - city.glass[b * FLOATS + 2]);
  const glass = new Float32Array(city.glass.length);
  order.forEach((from, i) => glass.set(city.glass.subarray(from * FLOATS, from * FLOATS + FLOATS), i * FLOATS));
  return { ...city, instances: ready.instances, cells: ready.cells, always: ready.always, glass };
}
