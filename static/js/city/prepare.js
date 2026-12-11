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

  Some boxes are in no cell (`always`, drawn every frame): those that move
  (the cars: they cross many cells), and the huge ones (the ground, the
  streets).
*/

import { generateCity } from './generate.js';
import { FLOATS, KIND, CELL, STEPS } from './format.js';
import { makeRoute } from './route.js';

// how big a box looks, for choosing what to leave out far away: its
// largest side, more for what glows (a lit window, a lamp: seen from afar)
function importance(src, i) {
  const o = i * FLOATS;
  const size = Math.max(src[o + 4], src[o + 5], src[o + 6]);
  const kind = src[o + 3];
  return kind === KIND.GLOW || kind === KIND.SIGN || kind === KIND.SCREEN ? size * 4 : size;
}

// instances (Float32Array), count -> { instances (in their new order),
// cells: [{ start, count, min [x, y, z], max, lod [count per STEPS] }],
// always: { start, count } }
export function prepareCity(instances, count) {
  const cells = new Map();   // "cx,cz" -> [indices]
  const always = [];
  for (let i = 0; i < count; i++) {
    const o = i * FLOATS;
    const kind = instances[o + 3], w = instances[o + 4], d = instances[o + 6];
    if (kind === KIND.MOVER || w > 2 * CELL || d > 2 * CELL) { always.push(i); continue; }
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
    list.push({ start: at, count: indices.length, min, max, lod });
    indices.forEach(put);
  }
  const alwaysStart = at;
  always.forEach(put);
  return { instances: out, cells: list, always: { start: alwaysStart, count: always.length } };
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
