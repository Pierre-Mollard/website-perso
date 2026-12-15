/*
  The viewfinder borrows the camera's position, not its controls. Turning
  and zooming here leave the tour exactly where it was, even mid-flight.
*/
import { pose } from './city/math.js';

export function makePhoto() {
  const dialog = document.querySelector('.cv-viewfinder');
  const zoom = dialog.querySelector('input');
  const value = dialog.querySelector('output');
  const size = dialog.querySelector('.cv-resolution');
  const save = dialog.querySelector('.cv-save');
  const error = dialog.querySelector('[role="alert"]');
  let start, lens, yaw, pitch, fov;
  let drag = null, changed = false, capture = false;

  function aim(horizontal, vertical) {
    // Keep the entire frame on the front side of the vertical axis:
    // the visibility pass projects onto a level horizon.
    const limit = (Math.PI - fov) / 2 - 0.02;
    yaw = horizontal;
    pitch = Math.max(-limit, Math.min(limit, vertical));
    changed = true;
  }
  function magnify(ratio) {
    zoom.value = ratio;
    value.value = `${zoom.value}×`;
    fov = 2 * Math.atan(lens / zoom.valueAsNumber);
    aim(yaw, pitch);
  }
  function reset() {
    yaw = start.yaw;
    pitch = start.pitch;
    magnify(1);
  }
  function open(cam, angle) {
    start = cam;
    lens = Math.tan(angle / 2);
    reset();
    drag = null;
    capture = false;
    error.hidden = true;
    dialog.classList.remove('is-clear');
    dialog.showModal();
  }
  dialog.querySelector('.cv-close').addEventListener('click', () => dialog.close());
  dialog.querySelector('.cv-reset').addEventListener('click', reset);
  zoom.addEventListener('input', () => magnify(zoom.value));
  dialog.addEventListener('wheel', (event) => {
    if (event.ctrlKey) return;
    event.preventDefault();
    magnify(zoom.valueAsNumber - Math.sign(event.deltaY) * 0.1);
  }, { passive: false });

  function toggleControls() {
    // Keep keyboard controls working when the focused button disappears.
    dialog.focus({ preventScroll: true });
    dialog.classList.toggle('is-clear');
  }

  // Drag the image with a finger or mouse. A tap leaves a clean screen;
  // going for the shutter doesn't change the framing.
  dialog.addEventListener('pointerdown', (event) => {
    if (event.target !== dialog || event.button !== 0 || !event.isPrimary) return;
    dialog.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, yaw, pitch, moved: false };
  });
  dialog.addEventListener('pointermove', (event) => {
    if (event.pointerId !== drag?.id) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    const perPixel = 2 * Math.tan(fov / 2) / window.innerHeight;
    aim(drag.yaw + dx * perPixel, drag.pitch + dy * perPixel);
  });
  dialog.addEventListener('pointerup', (event) => {
    if (event.pointerId === drag?.id && !drag.moved) toggleControls();
  });
  dialog.addEventListener('lostpointercapture', () => { drag = null; });
  dialog.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Tab') dialog.classList.remove('is-clear');
    if (event.key === 'h' || event.key === 'H') toggleControls();
    if (event.target === zoom) return;
    const step = fov / 12;
    switch (event.key) {
      case 'ArrowLeft': aim(yaw + step, pitch); break;
      case 'ArrowRight': aim(yaw - step, pitch); break;
      case 'ArrowUp': aim(yaw, pitch + step); break;
      case 'ArrowDown': aim(yaw, pitch - step); break;
      case '+': case '=': magnify(zoom.valueAsNumber + 0.1); break;
      case '-': magnify(zoom.valueAsNumber - 0.1); break;
      default: return;
    }
    event.preventDefault();
  });

  save.addEventListener('click', () => {
    error.hidden = true;
    capture = true;
  });
  function download(canvas) {
    save.disabled = true;
    const done = (blob) => {
      save.disabled = false;
      if (!blob) {
        dialog.classList.remove('is-clear');
        error.hidden = false;
        return;
      }
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'cv-city.png';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    };
    try { canvas.toBlob(done, 'image/png'); } catch { done(null); }
  }

  function render(renderer, t) {
    const m = start.matrix;
    // The aspect ratio can change when a phone turns, even at rest.
    renderer.setCamera(pose(m[12], m[13], m[14], yaw, pitch), fov);
    const resolution = `${renderer.fullWidth} × ${renderer.fullHeight}`;
    if (size.textContent !== resolution) size.textContent = resolution;
    renderer.render(t, { resting: !changed, capture, adapt: !capture });
    changed = false;
    // WebGL discards the drawing buffer after presentation. Take just
    // this frame, before returning to the browser, without preserving it
    // on every frame of the tour.
    if (capture && !renderer.lost) download(renderer.canvas);
    capture = false;
  }

  return {
    get active() { return dialog.open; },
    get still() { return !changed; },
    open, render, close: () => dialog.close(),
  };
}
