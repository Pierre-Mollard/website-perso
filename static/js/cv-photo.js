/*
  The viewfinder borrows the camera's position, not its controls. Flying,
  turning and zooming here leave the tour exactly where it was.
*/
import { pose } from './city/math.js';
import { makeFlight } from './cv-flight.js';

export function makePhoto(reduceMotion) {
  const dialog = document.querySelector('.cv-viewfinder');
  const zoom = dialog.querySelector('input');
  const zoomValue = dialog.querySelector('.cv-zoom');
  const speed = dialog.querySelector('.cv-speed');
  const size = dialog.querySelector('.cv-resolution');
  const save = dialog.querySelector('.cv-save');
  const error = dialog.querySelector('[role="alert"]');
  let start, lens, yaw, pitch, fov, flight;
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
    zoomValue.value = `${zoom.value}×`;
    fov = 2 * Math.atan(lens / zoom.valueAsNumber);
    aim(yaw, pitch);
  }
  function reset() {
    flight.reset();
    speed.value = '';
    yaw = start.yaw;
    pitch = start.pitch;
    magnify(1);
  }
  function open(cam, angle, city) {
    start = cam;
    flight = makeFlight(city, [cam.matrix[12], cam.matrix[13], cam.matrix[14]], reduceMotion);
    lens = Math.tan(angle / 2);
    reset();
    capture = false;
    error.hidden = true;
    dialog.classList.remove('is-clear');
    dialog.showModal();
    dialog.focus({ preventScroll: true });   // Space lifts off instead of pressing Close
  }
  // Key releases can land in another window or after Escape.
  function stop() {
    drag = null;
    flight?.stop();
  }
  dialog.addEventListener('close', stop);
  window.addEventListener('blur', stop);
  document.addEventListener('visibilitychange', stop);
  dialog.addEventListener('keyup', (event) => flight.key(event));
  dialog.querySelector('.cv-close').addEventListener('click', () => dialog.close());
  dialog.querySelector('.cv-reset').addEventListener('click', reset);
  zoom.addEventListener('input', () => magnify(zoom.value));
  dialog.addEventListener('wheel', (event) => {
    if (event.ctrlKey) return;
    event.preventDefault();
    if (event.shiftKey) {
      // Some browsers turn Shift + wheel into a horizontal scroll.
      const factor = flight.changeSpeed(-Math.sign(event.deltaY || event.deltaX));
      speed.value = factor === 1 ? '' : `${factor.toLocaleString(document.documentElement.lang)}×`;
    } else if (event.deltaY) magnify(zoom.valueAsNumber - Math.sign(event.deltaY) * 0.1);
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
    // After using the shutter or slider with the mouse, steer again with
    // Space and the arrows. Tab still gives the controls their native keys.
    if (event.target.closest('.cv-shutter')) dialog.focus({ preventScroll: true });
    if (event.pointerId === drag?.id && !drag.moved) toggleControls();
  });
  dialog.addEventListener('lostpointercapture', () => { drag = null; });
  dialog.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    if (event.key === 'Tab') dialog.classList.remove('is-clear');
    if (event.key === 'h' || event.key === 'H') toggleControls();
    if (event.target === zoom && event.key.startsWith('Arrow')) return;
    if (event.key === ' ' && event.target.closest('button')) return;
    if (flight.key(event)) { event.preventDefault(); return; }
    switch (event.key) {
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
    // Disabling a focused shutter would send the next keystroke to the page.
    if (document.activeElement === save) dialog.focus({ preventScroll: true });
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

  function camera() {
    return { matrix: pose(...flight.position, yaw, pitch), yaw, pitch };
  }
  function render(renderer, t, dt) {
    if (flight.moving) aim(...flight.advance(yaw, pitch, fov, dt));
    // The aspect ratio can change when a phone turns, even at rest.
    renderer.setCamera(camera().matrix, fov);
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
    get still() { return !changed && !flight.moving; },
    open, camera, render, close: () => dialog.close(),
  };
}
