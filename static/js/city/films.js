/*
  The drive-ins' pictures (generate.js drive-ins: a side project's film,
  thrown by a projector on a screen across the street from its panel).

  - The stills: one texture of 2 x 2 slots of 16:9 (1024 x 576 each), each
    image fitted in its slot, bars round it; black until it is loaded
    (then sent into its slot alone).
  - The video: of the screen nearest the camera, once the camera is within
    NEAR of it: one <video>, muted, looping, its frames copied into a
    texture of their own as they come; its still shows until it plays.
    None on a phone or when less motion is asked (`video` false): the
    stills only.

  shaders.js filmPicture reads them (uFilms, uFilmLive, uLiveSlot,
  uLiveAspect).
*/

const SLOT_W = 1024, SLOT_H = 576;   // a still's place (16:9), 2 x 2 of them
const NEAR = 6500;                    // the camera this near a screen: its video plays
// the texture unit its uploads use, none of the renderer's (binding a
// texture changes the active unit's: on one of the renderer's, it would
// replace, say, the moon's shadows for a frame, the whole city flickering)
const WORK_UNIT = 7;

export class Films {
  // gl: the city's context; films: generate.js films ({ slot, still, video, pos })
  constructor(gl, films, { video = true } = {}) {
    this.gl = gl;
    this.films = films;
    this.useVideo = video;
    this.live = null;     // the film whose video plays: { film, element, ready }
    this.stills = this.makeTexture(1, 1, true);
    this.liveTex = this.makeTexture(1, 1, false);
    if (!films.length) return;
    // the stills: black at first (a canvas the size of the whole, sent once)
    this.canvas = document.createElement('canvas');
    this.canvas.width = 2 * SLOT_W;
    this.canvas.height = 2 * SLOT_H;
    const ctx = this.canvas.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    this.upload();
    this.canvas = null;   // (black, sent: its memory freed; the images come through `slot`)
    // each image, as it comes, painted in a canvas of one slot and sent
    // into its slot only: a quarter of the whole sent again (an image may
    // come while the camera flies: less of a stall then)
    const slot = document.createElement('canvas');
    slot.width = SLOT_W;
    slot.height = SLOT_H;
    const slotCtx = slot.getContext('2d');
    for (const film of films) {
      const image = new Image();
      image.decoding = 'async';
      image.src = film.still;
      image.decode().then(() => {
        if (this.lost) return;
        const x = (film.slot % 2) * SLOT_W, y = Math.floor(film.slot / 2) * SLOT_H;
        const k = Math.min(SLOT_W / image.naturalWidth, SLOT_H / image.naturalHeight);
        const w = image.naturalWidth * k, h = image.naturalHeight * k;
        slotCtx.fillStyle = '#000';
        slotCtx.fillRect(0, 0, SLOT_W, SLOT_H);
        slotCtx.drawImage(image, (SLOT_W - w) / 2, (SLOT_H - h) / 2, w, h);
        this.uploadSlot(slot, x, y);
      }, () => {});   // (not there: its slot stays black)
    }
  }

  // a texture of its own bound for work, on WORK_UNIT
  use(tex) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + WORK_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, tex);
  }

  makeTexture(width, height, mipmaps) {
    const gl = this.gl;
    const tex = gl.createTexture();
    this.use(tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4 * width * height));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmaps ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  // the stills' canvas into its texture, with its smaller copies (the beam
  // reads them very blurred)
  upload() {
    const gl = this.gl;
    this.use(this.stills);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.canvas);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  // one slot's canvas into its place (x, y: its top-left in the stills),
  // the smaller copies made again
  uploadSlot(slot, x, y) {
    const gl = this.gl;
    this.use(this.stills);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, gl.RGBA, gl.UNSIGNED_BYTE, slot);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  // each frame: which video plays (the nearest screen's, near enough), and
  // its new frame into its texture
  update(camPos) {
    if (!this.useVideo || this.lost) return;
    let best = null, bestD = NEAR;
    for (const film of this.films) {
      if (!film.video) continue;
      const d = Math.hypot(film.pos[0] - camPos[0], film.pos[1] - camPos[1], film.pos[2] - camPos[2]);
      if (d < bestD) { best = film; bestD = d; }
    }
    if ((this.live?.film ?? null) !== best) {
      this.stop();
      if (best) this.play(best);
    }
    const live = this.live;
    if (live && live.fresh && live.element.readyState >= 2) {
      const gl = this.gl;
      this.use(this.liveTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, live.element);
      live.ready = true;
      // (with requestVideoFrameCallback: only when a new frame came)
      live.fresh = !live.element.requestVideoFrameCallback;
    }
  }

  play(film) {
    const element = document.createElement('video');
    element.muted = true;
    element.loop = true;
    element.playsInline = true;
    element.preload = 'auto';
    element.src = film.video;
    const live = { film, element, ready: false, fresh: true };
    if (element.requestVideoFrameCallback) {
      const next = () => { live.fresh = true; if (this.live === live) element.requestVideoFrameCallback(next); };
      element.requestVideoFrameCallback(next);
    }
    element.play().catch(() => {});   // (refused: its still stays)
    this.live = live;
  }

  stop() {
    if (!this.live) return;
    const { element } = this.live;
    element.pause();
    element.removeAttribute('src');
    element.load();   // (lets the browser drop what it loaded)
    this.live = null;
  }

  // its textures and uniforms for a program of the scene (units: two free ones)
  bind(renderer, prog, stillsUnit, liveUnit) {
    const gl = this.gl, u = prog.u;
    renderer.bindTexture(prog, 'uFilms', this.stills, stillsUnit);
    renderer.bindTexture(prog, 'uFilmLive', this.liveTex, liveUnit);
    const live = this.live?.ready ? this.live : null;
    gl.uniform1f(u.uLiveSlot, live ? live.film.slot : -1);
    gl.uniform1f(u.uLiveAspect, live ? live.element.videoWidth / Math.max(1, live.element.videoHeight) : 16 / 9);
  }

  dispose() {
    this.lost = true;
    this.stop();
  }
}
