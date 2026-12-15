/*
  What of a CV panel the buildings hide. The panels are HTML drawn over
  the city (cv.js), not in it: a building between the camera and a panel
  would not hide it by itself. This works out, from the blocks of the
  buildings (generate.js `solids`), which part of a panel the camera sees,
  as a CSS clip-path polygon in the panel's own pixels.

  How: each block between the camera and the panel's plane is projected
  onto that plane from the camera, like a shadow from a lamp at the
  camera: a convex polygon there. Then, column by column across the
  panel, the shadows that reach its bottom edge hide it from there up
  (a building in front of it), those that reach its top edge hide it from
  there down (an overhang above); between the two, it is seen: the
  outline. A shadow floating in the middle, touching neither (a bridge
  across the street in front of it), is a hole in the outline: between
  two columns, a band from one's hidden part to the next one's. The
  outline and the holes make one CSS path, its holes cut out (evenodd:
  they never overlap, each column's hidden parts merged first).

  Each shadow is grown by `pad` (in the panel's pixels: cv.js gives a few
  pixels of the screen): the city's edges are not where the exact outline
  says to the pixel (the outline rounded to whole pixels; while the camera
  moves the city is drawn smaller and stretched, without smoothing, its
  edges softer and up to a pixel or two off), and a line of the panel
  would show along a bridge's floor or a roof's edge.
*/

const COLUMNS = 40;   // columns across a panel (plus one at each edge of each shadow)

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// the 12 edges of a box, as pairs of its corners (corner i: bit 0 x, bit 1 y, bit 2 z)
const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];

// the convex hull of 2D points [u, v] (Andrew's monotone chain), in order round it
function hull(points) {
  const p = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

// where the vertical line at u crosses a convex polygon: [vMin, vMax], or null
function across(poly, u) {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    if ((a[0] - u) * (b[0] - u) > 0) continue;
    if (a[0] === b[0]) {
      lo = Math.min(lo, a[1], b[1]);
      hi = Math.max(hi, a[1], b[1]);
    } else {
      const v = a[1] + (b[1] - a[1]) * (u - a[0]) / (b[0] - a[0]);
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  }
  return lo <= hi ? [lo, hi] : null;
}

// solids: [{ x0, x1, z0, z1, y0, top }]. Returns visible(camera, panel):
//   camera: its position [x, y, z]
//   panel: { origin (the middle of its top edge), right, up, normal (unit
//     vectors, the normal toward its front), width (its element's), index
//     (its number: a block whose `panel` it is, its own bridge, is not in
//     front of it), pad (how much each shadow is grown, in its pixels), and
//     the region to work out, in its pixels from its top-left corner
//     (u0, u1 across, v0, v1 down) }
// and gives null (all seen), 'hidden' (none), or a CSS polygon() or path().
//
// The blocks are found through a grid on the ground (GRID units a cell,
// each cell listing the blocks over it): only those in the cells under the
// space between the camera and the panel are looked at, a few dozen of
// the thousands of the city (this runs for every panel, every frame).
const GRID = 2000;
const heights = new Float64Array(8);   // (work space: a block's corners over a panel's plane)
export function makeOcclusion(solids) {
  let gx = Infinity, gz = Infinity, gx1 = -Infinity, gz1 = -Infinity;
  for (const f of solids) { gx = Math.min(gx, f.x0); gz = Math.min(gz, f.z0); gx1 = Math.max(gx1, f.x1); gz1 = Math.max(gz1, f.z1); }
  const nx = Math.max(1, Math.ceil((gx1 - gx) / GRID)), nz = Math.max(1, Math.ceil((gz1 - gz) / GRID));
  const cellX = (x) => Math.min(nx - 1, Math.max(0, Math.floor((x - gx) / GRID)));
  const cellZ = (z) => Math.min(nz - 1, Math.max(0, Math.floor((z - gz) / GRID)));
  const grid = Array.from({ length: nx * nz }, () => []);
  solids.forEach((f, i) => {
    for (let z = cellZ(f.z0); z <= cellZ(f.z1); z++) for (let x = cellX(f.x0); x <= cellX(f.x1); x++) grid[z * nx + x].push(i);
  });
  // (a block over several cells is looked at once: marked with the query's number)
  const seenAt = new Int32Array(solids.length);
  let query = 0;
  const found = [];
  // The blocks whose cells meet the box lo..hi. Their order doesn't
  // matter: the columns below merge the shadows before drawing the clip.
  const near = (lo, hi) => {
    query++;
    found.length = 0;
    for (let z = cellZ(lo[2]); z <= cellZ(hi[2]); z++) {
      for (let x = cellX(lo[0]); x <= cellX(hi[0]); x++) {
        for (const i of grid[z * nx + x]) if (seenAt[i] !== query) { seenAt[i] = query; found.push(i); }
      }
    }
    return found;
  };
  return function visible(camera, panel) {
    return clip(camera, panel, solids, near);
  };
}

// The four sides of the pyramid from the eye to the padded panel. A
// block wholly outside any one side cannot cast a shadow on the panel.
// Test its farthest corner along the inward normal, before projecting
// all eight corners and building a polygon.
function outside(block, eye, plane) {
  const [x, y, z] = plane;
  return x * ((x > 0 ? block.x1 : block.x0) - eye[0])
    + y * ((y > 0 ? block.top : block.y0) - eye[1])
    + z * ((z > 0 ? block.z1 : block.z0) - eye[2]) < -0.01;
}

function clip(C, panel, solids, near) {
  const { origin: O, right: R, up: U, normal: N, width, index = -1, pad = 0, u0, u1, v0, v1 } = panel;
  const eye = [C[0] - O[0], C[1] - O[1], C[2] - O[2]];
  let sC = dot(N, eye);
  if (Math.abs(sC) < 1) return null;
  // On the panel, each side's equation is just a bound along R or U.
  // Tilt it about that edge until the eye lies on the plane too.
  const side = (axis, bound, sign) => {
    const tilt = (bound - dot(axis, eye)) / sC;
    return axis.map((a, i) => sign * (a + tilt * N[i]));
  };
  const left = side(R, u0 - pad - width / 2, 1), right = side(R, u1 + pad - width / 2, -1);
  const top = side(U, pad - v0, -1), bottom = side(U, -v1 - pad, 1);
  const flip = Math.sign(sC);
  sC *= flip;
  const sMax = 0.995 * sC;   // nearer the camera than that: no matter (it would spread to infinity)
  // the region's corners in the world
  const at = (u, v) => [0, 1, 2].map((k) => O[k] + R[k] * (u - width / 2) - U[k] * v);
  const corners = [at(u0, v0), at(u1, v0), at(u0, v1), at(u1, v1), C];
  const lo = [0, 1, 2].map((k) => Math.min(...corners.map((p) => p[k])));
  const hi = [0, 1, 2].map((k) => Math.max(...corners.map((p) => p[k])));

  const shadows = [];
  for (const n of near(lo, hi)) {
    const f = solids[n];
    // only blocks in the space between the camera and the region
    if (f.x0 > hi[0] || f.x1 < lo[0] || f.y0 > hi[1] || f.top < lo[1] || f.z0 > hi[2] || f.z1 < lo[2]) continue;
    if (f.panel !== undefined && f.panel === index) continue;
    if (outside(f, C, left) || outside(f, C, right) || outside(f, C, top) || outside(f, C, bottom)) continue;
    // (each corner's height over the panel's plane, first without making
    // any array: most blocks stop here, wholly behind it or beyond the camera)
    let sLo = Infinity, sHi = -Infinity;
    for (let i = 0; i < 8; i++) {
      const px = i & 1 ? f.x1 : f.x0, py = i & 2 ? f.top : f.y0, pz = i & 4 ? f.z1 : f.z0;
      const h = flip * (N[0] * (px - O[0]) + N[1] * (py - O[1]) + N[2] * (pz - O[2]));
      heights[i] = h;
      if (h < sLo) sLo = h;
      if (h > sHi) sHi = h;
    }
    if (sHi <= 0 || sLo >= sMax) continue;
    const s = heights;
    const P = [];
    for (let i = 0; i < 8; i++) P.push([i & 1 ? f.x1 : f.x0, i & 2 ? f.top : f.y0, i & 4 ? f.z1 : f.z0]);
    // the part of the block between the panel's plane and the camera:
    // its corners there, and where its edges cross the two limits
    const kept = [];
    for (let i = 0; i < 8; i++) if (s[i] >= 0 && s[i] <= sMax) kept.push(P[i]);
    for (const [i, j] of EDGES) {
      for (const limit of [0, sMax]) {
        if ((s[i] - limit) * (s[j] - limit) < 0) {
          const t = (limit - s[i]) / (s[j] - s[i]);
          kept.push([0, 1, 2].map((k) => P[i][k] + (P[j][k] - P[i][k]) * t));
        }
      }
    }
    // their shadows on the plane, from the camera, in the panel's pixels
    const flat = kept.map((p) => {
      const sp = flip * dot(N, [p[0] - O[0], p[1] - O[1], p[2] - O[2]]);
      const k = sC / (sC - sp);
      const x = [0, 1, 2].map((m) => C[m] + (p[m] - C[m]) * k - O[m]);
      return [dot(R, x) + width / 2, -dot(U, x)];
    });
    const poly = hull(flat);
    if (poly.length < 3) continue;
    const us = poly.map((p) => p[0]), vs = poly.map((p) => p[1]);
    const minU = Math.min(...us), maxU = Math.max(...us);
    if (minU - pad > u1 || maxU + pad < u0 || Math.min(...vs) - pad > v1 || Math.max(...vs) + pad < v0) continue;
    // One convex shadow covers all four corners: no need for columns
    // or the other buildings behind it.
    if (minU <= u0 && maxU >= u1) {
      const a = across(poly, u0), b = across(poly, u1);
      if (a && b && a[0] <= v0 && a[1] >= v1 && b[0] <= v0 && b[1] >= v1) return 'hidden';
    }
    shadows.push({ poly, minU, maxU });
  }
  if (!shadows.length) return null;

  // the columns: evenly, and on both sides of each shadow's edges (sharp
  // corners; its edges `pad` further out)
  const xs = [];
  for (let i = 0; i <= COLUMNS; i++) xs.push(u0 + (u1 - u0) * i / COLUMNS);
  for (const sh of shadows) {
    const a = sh.minU - pad, b = sh.maxU + pad;
    for (const u of [a - 0.5, a + 0.5, b - 0.5, b + 0.5]) if (u > u0 && u < u1) xs.push(u);
  }
  xs.sort((a, b) => a - b);
  // a column at u: hidden from the top down to a, from the bottom up to b,
  // and its floating hidden parts in between (merged, in order)
  const column = (u) => {
    const spans = [];
    for (const sh of shadows) {
      if (u < sh.minU - pad || u > sh.maxU + pad) continue;
      // (in the `pad` beside it: as at its edge)
      const span = across(sh.poly, Math.min(Math.max(u, sh.minU), sh.maxU));
      if (span) spans.push([span[0] - pad, span[1] + pad]);
    }
    let a = v0, b = v1, grew = true;
    while (grew) {
      grew = false;
      for (const [lo2, hi2] of spans) {
        if (lo2 <= a + 0.5 && hi2 > a) { a = hi2; grew = true; }
        if (hi2 >= b - 0.5 && lo2 < b) { b = lo2; grew = true; }
      }
    }
    const band = [];
    if (a < b) {
      const inside = spans.map(([l, h]) => [Math.max(l, a), Math.min(h, b)]).filter(([l, h]) => h > l).sort((p, q) => p[0] - q[0]);
      for (const [l, h] of inside) {
        const last = band[band.length - 1];
        if (last && l <= last[1] + 0.5) last[1] = Math.max(last[1], h);
        else band.push([l, h]);
      }
    }
    return { u, a, b, band };
  };
  // The holes join each floating part to the same one of the next column;
  // where two columns don't have the same parts (one floating here, there
  // already joined to the top: a bridge's edge crossing the panel's), the
  // strip between them would have none: more columns there, halving the
  // gap, until it is under a pixel.
  const alike = (p, q) => p.band.length === q.band.length && p.band.every(([l, h], j) => l < q.band[j][1] && q.band[j][0] < h);
  let cols = xs.map(column);
  for (let pass = 0; pass < 8; pass++) {
    const more = [];
    for (let k = 0; k + 1 < cols.length; k++) {
      if (cols[k + 1].u - cols[k].u > 1 && !alike(cols[k], cols[k + 1])) more.push((cols[k].u + cols[k + 1].u) / 2);
    }
    if (!more.length) break;
    cols = cols.concat(more.map(column)).sort((p, q) => p.u - q.u);
  }
  xs.length = 0;
  let open = 0, shut = 0, floating = 0;
  const tops = [], bottoms = [];
  const bands = [];   // per column: its floating hidden parts
  for (const { u, a: a0, b: b0, band } of cols) {
    let a = a0, b = b0;
    xs.push(u);
    if (band.length) floating++;
    bands.push(band);
    if (a >= b) { a = b = Math.min(Math.max((a + b) / 2, v0), v1); shut++; }
    else if (a <= v0 && b >= v1 && !band.length) open++;
    tops.push([u, Math.max(a, v0)]);
    bottoms.push([u, Math.min(b, v1)]);
  }
  if (open === xs.length) return null;
  if (shut === xs.length) return 'hidden';
  // (without the points in the middle of a straight edge)
  const all = tops.concat(bottoms.reverse()).map(([u, v]) => [Math.round(u), Math.round(v)]);
  const points = all.filter((q, i) => {
    const a = all[(i + all.length - 1) % all.length], b = all[(i + 1) % all.length];
    return !(a[1] === q[1] && b[1] === q[1]) && !(a[0] === q[0] && b[0] === q[0]);
  });
  if (!floating) return `polygon(${points.map(([u, v]) => `${u}px ${v}px`).join(',')})`;
  // the holes: along a run of columns with as many floating parts (a
  // shadow's edge between two runs has a column on each side, half a
  // pixel off: no hole there), the j-th part of each joined to the
  // next's: its top edge along, its bottom edge back
  const r = (x) => Math.round(x * 10) / 10;
  const ring = (pts) => {
    // (without the points in the middle of a straight edge, flat or upright)
    const kept = pts.filter((q, i) => {
      const a = pts[(i + pts.length - 1) % pts.length], b = pts[(i + 1) % pts.length];
      return !(a[1] === q[1] && b[1] === q[1]) && !(a[0] === q[0] && b[0] === q[0]);
    });
    return `M${kept.map(([u, v]) => `${u} ${v}`).join('L')}Z`;
  };
  let d = ring(points);
  for (let k = 0; k < xs.length;) {
    const n = bands[k].length;
    let m = k;
    while (m + 1 < xs.length && bands[m + 1].length === n && alike({ band: bands[m] }, { band: bands[m + 1] })) m++;
    if (n && m > k) {
      for (let j = 0; j < n; j++) {
        const top = [], bottom = [];
        for (let c = k; c <= m; c++) {
          top.push([r(xs[c]), r(bands[c][j][0])]);
          bottom.push([r(xs[c]), r(bands[c][j][1])]);
        }
        d += ring(top.concat(bottom.reverse()));
      }
    }
    k = m + 1;
  }
  return `path(evenodd, "${d}")`;
}
