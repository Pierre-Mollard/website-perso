/*
  Small helpers around WebGL2, the browser's interface to the graphics card
  (static/js/city/renderer.js uses them).

  For someone new to it: the graphics card runs small programs written in
  GLSL ("shaders", see shaders.js). A vertex shader places each corner of
  each triangle on screen; a fragment shader gives each pixel its colour.
  The JavaScript side uploads data (buffers, textures), sets parameters
  ("uniforms") and asks for draws. A "framebuffer" is an image drawn into
  instead of the screen, to be reused by a later step (bloom, shadows).
*/

// Compile several programs at once without freezing the page, where the
// graphics card can (KHR_parallel_shader_compile: it compiles them on the
// side, and says when it is done); elsewhere, one after the other.
// list: { name: [vertex, fragment, defines] } -> a promise of { name: program }
export async function programs(gl, list) {
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  const head = (defines) => '#version 300 es\n' + Object.entries(defines).map(([k, v]) => `#define ${k} ${v}\n`).join('');
  const started = Object.entries(list).map(([name, [vertex, fragment, defines = {}]]) => {
    const prog = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, head(defines) + source);
      gl.compileShader(shader);
      gl.attachShader(prog, shader);
    }
    gl.linkProgram(prog);
    return [name, prog];
  });
  if (parallel) {
    // asking whether it is done does not wait
    const done = () => started.every(([, prog]) => gl.getProgramParameter(prog, parallel.COMPLETION_STATUS_KHR));
    while (!done()) await new Promise((resolve) => setTimeout(resolve, 16));
  }
  const out = {};
  for (const [name, prog] of started) {
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const logs = gl.getAttachedShaders(prog).map((sh) => gl.getShaderInfoLog(sh)).join(' ');
      throw new Error(`program ${name}: ${gl.getProgramInfoLog(prog)} ${logs}`);
    }
    out[name] = withUniforms(gl, prog);
  }
  return out;
}

// where each uniform is: prog.u.uTime, prog.u.uLightPos (an array)...
function withUniforms(gl, prog) {
  prog.u = {};
  const count = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const name = gl.getActiveUniform(prog, i).name.replace(/\[0\]$/, '');
    prog.u[name] = gl.getUniformLocation(prog, name);
  }
  return prog;
}

// compile a vertex + fragment shader pair into a program; `defines` are
// put at the top of both (#define NAME value), to make variants
export function program(gl, vertex, fragment, defines = {}) {
  const head = '#version 300 es\n' + Object.entries(defines).map(([k, v]) => `#define ${k} ${v}\n`).join('');
  const compile = (type, source) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, head + source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(`shader: ${gl.getShaderInfoLog(shader)}`);
    }
    return shader;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, vertex));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error(`program: ${gl.getProgramInfoLog(prog)}`);
  }
  return withUniforms(gl, prog);
}

// a texture to draw into or read from
export function texture(gl, width, height, internal, format, type, filter = gl.LINEAR) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, internal, width, height, 0, format, type, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  tex.width = width;
  tex.height = height;
  return tex;
}

// a depth texture for shadows: read with a "shadow sampler", which
// compares depths itself and smooths the edge between 4 texels
export function shadowTexture(gl, width, height) {
  const tex = texture(gl, width, height, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  return tex;
}

// a framebuffer drawing into a colour texture and/or a depth texture
export function framebuffer(gl, color, depth) {
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  if (color) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0);
  if (depth) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
  if (!color) {
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
  }
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (status !== gl.FRAMEBUFFER_COMPLETE) throw new Error(`framebuffer incomplete: ${status}`);
  fb.width = (color || depth).width;
  fb.height = (color || depth).height;
  return fb;
}

// A framebuffer with several samples per pixel (multisampling: smooth
// edges); it can't be read directly, only copied ("resolved") into a
// texture with blitFramebuffer.
export function multisampleFramebuffer(gl, width, height, internal, samples) {
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  const color = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, color);
  gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, internal, width, height);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
  const depth = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
  gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, width, height);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (status !== gl.FRAMEBUFFER_COMPLETE) throw new Error(`multisample framebuffer incomplete: ${status}`);
  fb.width = width;
  fb.height = height;
  fb.buffers = [color, depth];
  return fb;
}

export function deleteFramebuffer(gl, fb) {
  if (!fb) return;
  (fb.buffers || []).forEach((rb) => gl.deleteRenderbuffer(rb));
  gl.deleteFramebuffer(fb);
}

// A box of size 1: x and z from -0.5 to 0.5, y from 0 to 1 (its base on
// the ground), with a normal per face. Every building, sign, lamp... of
// the city is this box, stretched and moved ("instancing": one draw for
// thousands of boxes, each with its own data).
export function unitBox() {
  const faces = [
    // normal, then the 4 corners
    [[1, 0, 0], [[0.5, 0, 0.5], [0.5, 0, -0.5], [0.5, 1, -0.5], [0.5, 1, 0.5]]],
    [[-1, 0, 0], [[-0.5, 0, -0.5], [-0.5, 0, 0.5], [-0.5, 1, 0.5], [-0.5, 1, -0.5]]],
    [[0, 1, 0], [[-0.5, 1, 0.5], [0.5, 1, 0.5], [0.5, 1, -0.5], [-0.5, 1, -0.5]]],
    [[0, -1, 0], [[-0.5, 0, -0.5], [0.5, 0, -0.5], [0.5, 0, 0.5], [-0.5, 0, 0.5]]],
    [[0, 0, 1], [[-0.5, 0, 0.5], [0.5, 0, 0.5], [0.5, 1, 0.5], [-0.5, 1, 0.5]]],
    [[0, 0, -1], [[0.5, 0, -0.5], [-0.5, 0, -0.5], [-0.5, 1, -0.5], [0.5, 1, -0.5]]],
  ];
  const vertices = [];
  const indices = [];
  faces.forEach(([normal, corners], f) => {
    corners.forEach((c) => vertices.push(...c, ...normal));
    const i = f * 4;
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  });
  return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices) };
}
