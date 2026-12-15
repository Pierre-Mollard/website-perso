/*
  The view down a street can include nearly every cell of the city. Most
  of their boxes are behind a handful of towers. Rather than sending them
  all through both vertex passes, keep a tiny depth map here on the CPU.
  No GPU readback, no waiting for a previous frame. Only opaque building
  blocks that will actually be drawn can hide things.

  Use the camera's heading, but keep the horizon level. The map's axes
  are sideways and up, divided by horizontal depth. This makes a wall
  vertical even when looking down. A building writes only tiles it covers
  completely, at its *farthest* depth. A box can be left out only when
  every tile it so much as touches is nearer than its *nearest* depth.
  At the edges, near the eye, or in doubt, keep the box.
*/

import { FLOATS, KIND } from './format.js';

const W = 192, H = 96, SCALE = 48;   // slopes -2..2 across, -1..1 up
const DRIFT = 6, TURN = 0.003, REUSE = 0.2;   // world units, radians, seconds

export class Visibility {
  constructor(city) {
    this.src = city.instances;
    this.data = new Float32Array(this.src.length);
    this.depth = new Float32Array(W * H);
  }

  // The head drifts even at rest. Keep the same buffer for a short time
  // if the view is still inside the allowances made below. The shader
  // keeps moving the cars and drawing from the exact camera pose.
  reusable(runs, eye, view, proj, pixel, t) {
    const last = this.last;
    return last && t >= last.t && t - last.t < REUSE && pixel <= last.pixel &&
      proj[0] === last.proj[0] && proj[5] === last.proj[5] &&
      Math.hypot(eye[0] - last.eye[0], eye[1] - last.eye[1], eye[2] - last.eye[2]) < DRIFT &&
      Math.hypot(view[0] - last.view[0], view[8] - last.view[8]) < TURN &&
      Math.hypot(view[5] - last.view[5], view[6] - last.view[6]) < TURN &&
      runs.length === last.runs.length &&
      runs.every(([start, count], i) => start === last.runs[i][0] && count === last.runs[i][1]);
  }

  // A building's footprint, projected onto the horizontal axis, covers a
  // continuous interval. At either extreme of its depth the same tile must
  // fit between the base and roof. Round inward, also leaving a small gap
  // for floating-point rounding at the edges and in the depth buffer.
  wall(u, bottom, z, width, height, radius) {
    // Shrink the wall to allow for movement of the eye in any direction.
    width -= DRIFT;
    radius += DRIFT;
    bottom += DRIFT;
    height -= 2 * DRIFT;
    if (z - radius < 100) return;
    const near = SCALE / (z - radius), far = SCALE / (z + radius);
    const left = u - width, right = u + width, top = bottom + height;
    const x0 = Math.max(0, Math.ceil(W / 2 + left * (left < 0 ? far : near) + 0.02));
    const x1 = Math.min(W, Math.floor(W / 2 + right * (right > 0 ? far : near) - 0.02));
    if (x0 >= x1) return;
    const y0 = Math.max(0, Math.ceil(H / 2 + bottom * (bottom < 0 ? far : near) + 0.02));
    const y1 = Math.min(H, Math.floor(H / 2 + top * (top > 0 ? far : near) - 0.02));
    const depth = this.depth, back = z + radius + 16;
    for (let y = y0; y < y1; y++) {
      for (let k = y * W + x0; k < y * W + x1; k++) depth[k] = Math.min(depth[k], back);
    }
  }

  hidden(left, right, bottom, top, front, back) {
    if (front < 1) return false;
    const near = SCALE / front, far = SCALE / back;
    const x0 = Math.floor(W / 2 + left * (left < 0 ? near : far));
    const x1 = Math.floor(W / 2 + right * (right > 0 ? near : far));
    const y0 = Math.floor(H / 2 + bottom * (bottom < 0 ? near : far));
    const y1 = Math.floor(H / 2 + top * (top > 0 ? near : far));
    if (x0 < 0 || x1 >= W || y0 < 0 || y1 >= H) return false;
    for (let y = y0; y <= y1; y++) {
      for (let k = y * W + x0; k <= y * W + x1; k++) if (this.depth[k] >= front) return false;
    }
    return true;
  }

  // Pack the survivors in one reusable instance buffer, large occluders
  // first (one draw for depth, one for colour). Runs are nearest first:
  // each tower also helps cull the rest of its cell and the ones beyond.
  collect(runs, eye, view, proj, pixel, t) {
    if (this.reusable(runs, eye, view, proj, pixel, t)) return false;
    this.last = { runs, eye, view, proj, pixel, t };
    const src = this.src, data = this.data;
    const [cx, cy, cz] = eye;
    const rx = view[0], rz = view[8], ax = Math.abs(rx), az = Math.abs(rz);
    const sin = -view[6], cos = view[5];   // pitch (cameraPose has no roll)
    const tan = 1 / proj[5];
    const upper = Math.max(0, (sin + cos * tan) / (cos - sin * tan));
    const lower = Math.min(0, (sin - cos * tan) / (cos + sin * tan));
    const across = 1 / (proj[0] * (cos - Math.abs(sin) * tan));
    this.depth.fill(Infinity);
    let out = 0;
    for (const large of [true, false]) {
      for (const [start, count, , cell] of runs) {
        const split = cell ? Math.min(count, cell.occluders) : count;
        const end = (start + (large ? split : count)) * FLOATS;
        for (let o = (start + (large ? 0 : split)) * FLOATS; o < end; o += FLOATS) {
          const kind = src[o + 3];
          const w = src[o + 4] * 0.5, h = src[o + 5], d = src[o + 6] * 0.5;
          let x = src[o] - cx, y = src[o + 1] - cy, z = src[o + 2] - cz;
          let travel = 0;
          // A lane can run the length of the city. Test the cars where
          // they are now (SCENE_VS); keep both ends around a wrap.
          if (kind === KIND.MOVER) {
            const axis = src[o + 12], run = src[o + 14];
            const phase = t * src[o + 13] + src[o + 15];
            const period = axis > 1.5 ? 2 * run : run;
            const along = phase - Math.floor(phase / period) * period;   // GLSL mod, even in reverse
            travel = Math.abs(src[o + 13]) * REUSE + Math.abs(phase) * 1e-6;
            if (axis > 1.5) y += Math.abs(along - run);
            else {
              if (along < travel + 2 || along > run - travel - 2) {
                for (let k = 0; k < FLOATS; k++) data[out++] = src[o + k];
                continue;
              }
              if (axis < 0.5) x += along - run / 2; else z += along - run / 2;
            }
          }
          const u = rx * x + rz * z, ahead = rz * x - rx * z;
          const du = ax * w + az * d, dz = az * w + ax * d;
          // Allow for glowing lines grown by a pixel in the vertex shader.
          const reach = Math.abs(u) + du + Math.abs(ahead) + dz + Math.abs(y) + h + travel;
          const pad = DRIFT + 2 + travel + pixel * reach;
          const front = ahead - dz - pad, back = ahead + dz + pad;
          const top = y + h + pad, bottom = y - pad;
          // A slight turn can shift the edges of the view but cannot
          // change whether the line of sight crosses a building.
          const turn = 2 * TURN * reach, far = back + turn;
          if (far < 0 || Math.abs(u) > du + pad + turn + across * far ||
              bottom - turn > upper * far || top + turn < lower * far) continue;
          if (this.hidden(u - du - pad, u + du + pad, bottom, top, front, back)) continue;
          if (kind === KIND.BUILDING) this.wall(u, y, ahead, du, h, dz);
          for (let k = 0; k < FLOATS; k++) data[out++] = src[o + k];
        }
      }
      if (large) this.occluders = out / FLOATS;
    }
    this.count = out / FLOATS;
    return true;
  }
}
