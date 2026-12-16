/*
  The shape of the city's data, shared by the modules that make it
  (generate.js, prepare.js, in the worker) and the one that draws it
  (renderer.js, on the page): small on purpose, so the page does not load
  the generator to know them.
*/

// Every thing of the city is a box (gl.js unitBox) of FLOATS numbers (an
// "instance", generate.js explains them), of one of these kinds
export const KIND = { BUILDING: 0, SOLID: 1, GLOW: 2, SIGN: 3, GROUND: 4, MOVER: 5, PANEL: 6, SCREEN: 7, GLASS: 8, FILM: 9, BEAM: 10, SEARCH: 11, CAR: 12 };
export const FLOATS = 16;

// Shared screen programs, in the order of shaders.js ad(). The next
// number is the screen that cycles through them all (generate.js SURF).
export const SCREEN_CAPTIONS = ['SCOPE 1GS/s', '/dev/ttyUSB0', 'WS2812', 'braille-snake', 'make flash', 'UART 8N1', 'ESP32', 'HEXDUMP',
  'FFT 1024', 'RADAR', 'HEX RAIN', 'TUNNEL', 'NOODLES', 'CUBE.EXE', 'ECG 72 BPM', 'SYNTAX'];

// A building is several boxes (tiers, towers, wings), which must go dark
// together in a blackout: each knows its building's one place, a point of
// a grid HOME_GRID wide. Kept in its last two numbers, the share of
// lit windows and their warmth (both 0..1): plus 2 for each step of the
// grid from the box's middle to that place, along x in the first, z in the
// second, HOME_ZERO steps being none (generate.js mass, shaders.js
// building).
// (not a round number: a box half way between two points would be rounded
// to one here and to the other in the shader)
export const HOME_GRID = 211, HOME_ZERO = 64;

// the cells the boxes are put in for drawing (prepare.js): their size on
// the ground, and the sizes by which a far cell leaves out its smallest
export const CELL = 6000;
export const STEPS = [1600, 800, 400, 200, 100, 50, 25];
// the depth pre-pass draws only the boxes at least this big (prepare.js
// importance): what hides much of what is behind
export const OCCLUDER = 400;
