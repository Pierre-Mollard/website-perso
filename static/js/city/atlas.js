/*
  The words of the neon signs and screen captions, drawn once into one
  picture (a "texture atlas") that the graphics card reads; each sign knows
  which rectangle of it is its word.

  Each colour channel is a different part of a sign, so one picture serves
  every sign colour (the shader colours them):
    red    the neon tubes: the letters' outline and a frame
    green  the board behind, lit from inside (faint)
    blue   the letters filled (the "lightbox" signs)
  Vertical signs stack their letters from top to bottom.

  A strip (a ticker's text, too long for a row) fills whole rows, on a
  fixed grid of STRIP_CHARS letters a row, row under row: the shader
  (shaders.js ticker) reads it as one long line, letter k at row
  floor(k / STRIP_CHARS). Its letters only (blue), no board, no tubes.

  A board (the billboard at the end) is a picture of all its LEDs,
  BOARD_LED pixels each, from pixels.js: the quote in blue, its author in red.
*/

import { boardLeds } from './pixels.js';

const WIDTH = 2048;
const FONT = 'ui-monospace, "JetBrains Mono", "Cascadia Mono", Menlo, Consolas, monospace';
// sizes of a cell, in pixels of the atlas
const V_FONT = 60, V_WIDTH = 96, V_STEP = 74, V_PAD = 46;    // vertical: one letter per step
const H_FONT = 76, H_CHAR = 0.6 * H_FONT, H_PAD = 72, H_HEIGHT = 126;
// a strip: smaller letters (a ticker's LEDs are few: 16 high), its rows
// STRIP_H high, 4 apart, STRIP_CHARS letters each from STRIP_PAD in (the
// same in shaders.js ticker)
const STRIP_FONT = 26, STRIP_CHAR = 0.6 * STRIP_FONT, STRIP_H = 42;
export const STRIP_PAD = 4;
export const STRIP_CHARS = Math.floor((WIDTH - 2 * STRIP_PAD) / STRIP_CHAR);

// a board's LED: 4 pixels, still a whole one in a phone's atlas, 4 times smaller
const BOARD_LED = 4;

// (vertical: true, false, or 'strip'; a board has its own size: layoutAtlas)
function cellSize(word, vertical) {
  const n = [...word].length;
  if (vertical === 'strip') return [WIDTH, Math.ceil(n / STRIP_CHARS) * (STRIP_H + 4) - 4];
  return vertical ? [V_WIDTH, n * V_STEP + V_PAD] : [Math.ceil(n * H_CHAR + H_PAD), H_HEIGHT];
}
export const keyOf = (w) => `${w.text}|${w.vertical === 'strip' ? 's' : w.vertical === 'board' ? 'b' : w.vertical ? 'v' : 'h'}`;

// a word's shape (height / width): a sign of the same shape shows its
// letters unstretched (generate.js)
export function wordAspect(word, vertical) {
  const [w, h] = cellSize(word, vertical);
  return h / w;
}

// Where each word goes in the atlas (no drawing: this runs in the worker
// too, city/worker.js). words: [{ text, vertical (true, false, 'strip', or
// 'board': its lines, "\n" between them, with its cols and rows of LEDs) }] ->
// { height, places: [{ text, vertical, x, y, w, h }], rects: Map "text|v"
// (or "|h", "|s": a strip, "|b": a board) -> [u, v, width, height] in 0..1 }
export function layoutAtlas(words) {
  const unique = [...new Map(words.map((w) => [keyOf(w), w])).values()];
  // the boards first (their LEDs on whole pixels, however small the atlas),
  // then the strips, row under row; then shelf packing: cells side by
  // side on a row, a new row when full; the tallest first, so rows waste
  // little
  const strips = unique.filter((w) => w.vertical === 'strip');
  const boards = unique.filter((w) => w.vertical === 'board');
  const rest = unique.filter((w) => w.vertical !== 'strip' && w.vertical !== 'board');
  rest.sort((a, b) => cellSize(b.text, b.vertical)[1] - cellSize(a.text, a.vertical)[1]);
  const all = [];
  let x = 0, y = 0, rowHeight = 0;
  for (const { text, cols, rows } of boards) {
    all.push({ text, vertical: 'board', x: 0, y, w: cols * BOARD_LED, h: rows * BOARD_LED });
    y += rows * BOARD_LED + BOARD_LED;
  }
  for (const word of strips) {
    const [w, h] = cellSize(word.text, 'strip');
    all.push({ text: word.text, vertical: 'strip', x: 0, y, w, h });
    y += h + 4;
  }
  for (const word of rest) {
    const [w, h] = cellSize(word.text, word.vertical);
    if (x + w > WIDTH) { x = 0; y += rowHeight + 4; rowHeight = 0; }
    all.push({ text: word.text, vertical: !!word.vertical, x, y, w, h });
    x += w + 4;
    rowHeight = Math.max(rowHeight, h);
  }
  const height = Math.min(8192, Math.ceil((y + rowHeight) / 256) * 256);
  // no room left: the word is left out
  const places = all.filter((p) => p.y + p.h <= height);
  const rects = new Map(places.map((p) => [keyOf(p), [p.x / WIDTH, p.y / height, p.w / WIDTH, p.h / height]]));
  return { height, places, rects };
}

// The picture itself, from its layout: a <canvas> (only where there is a
// page); scale: smaller (a phone: half, a quarter of the memory; where each
// word is, in 0..1, does not change)
export function paintAtlas({ height, places }, scale = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, WIDTH, height);
  ctx.globalCompositeOperation = 'lighter';  // the channels add up, independent
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (const { text, vertical, x, y, w, h } of places) drawSign(ctx, { text, vertical }, x, y, w, h);
  return canvas;
}

function drawSign(ctx, word, x, y, w, h) {
  if (word.vertical === 'board') {
    for (const led of boardLeds(word.text.split('\n'), w / BOARD_LED, h / BOARD_LED)) {
      ctx.fillStyle = led.author ? 'rgb(255, 0, 0)' : 'rgb(0, 0, 255)';
      ctx.fillRect(x + led.x * BOARD_LED, y + led.y * BOARD_LED, BOARD_LED, BOARD_LED);
    }
    return;
  }
  if (word.vertical === 'strip') {
    // a strip: its letters only, filled (blue), each in its place on the
    // grid (shaders.js ticker reads them there)
    ctx.font = `700 ${STRIP_FONT}px ${FONT}`;
    ctx.fillStyle = 'rgb(0, 0, 255)';
    [...word.text].forEach((letter, k) => {
      const row = Math.floor(k / STRIP_CHARS), col = k % STRIP_CHARS;
      ctx.fillText(letter, x + STRIP_PAD + (col + 0.5) * STRIP_CHAR, y + row * (STRIP_H + 4) + STRIP_H / 2 + 1);
    });
    return;
  }
  // the board (green)
  ctx.fillStyle = 'rgb(0, 255, 0)';
  roundRect(ctx, x + 5, y + 5, w - 10, h - 10, 11);
  ctx.fill();
  // the frame tube (red)
  ctx.strokeStyle = 'rgb(255, 0, 0)';
  ctx.lineWidth = 4;
  roundRect(ctx, x + 11, y + 11, w - 22, h - 22, 9);
  ctx.stroke();

  const size = word.vertical ? V_FONT : H_FONT;
  ctx.font = `700 ${size}px ${FONT}`;
  const draw = (text, cx, cy) => {
    ctx.fillStyle = 'rgb(0, 0, 255)';  // filled letters (blue)
    ctx.fillText(text, cx, cy);
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgb(255, 0, 0)';  // the letters' tubes (red)
    ctx.strokeText(text, cx, cy);
  };
  if (word.vertical) {
    [...word.text].forEach((letter, i) => draw(letter, x + w / 2, y + V_PAD / 2 + V_STEP / 2 + i * V_STEP));
  } else {
    draw(word.text, x + w / 2, y + h / 2 + 3);
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
