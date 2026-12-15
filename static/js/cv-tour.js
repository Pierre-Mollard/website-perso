/*
  The automatic tour. The normal camera handles all travel, including
  turns onto side streets. Only count reading time once the panel is in
  view; no timer can fire while a dialog is open or the tab is away.
*/
export function makeTour(start, controls, total, reduceMotion, advance) {
  const stops = start.querySelector('small');
  const player = controls.querySelector('.cv-tour-player');
  const toggle = player.querySelector('.cv-tour-toggle');
  const count = player.querySelector('.cv-tour-count');
  const meter = player.querySelector('i');
  stops.textContent = stops.dataset.stops.replace('{n}', total);
  let paused = false, elapsed = 0;

  function locate(i) {
    const text = `${i < 0 ? total : i + 1} / ${total}`;
    if (count.textContent !== text) count.textContent = text;
  }

  function setPaused(on) {
    paused = on;
    const text = on ? toggle.dataset.resume : toggle.dataset.pause;
    toggle.title = text;
    toggle.setAttribute('aria-label', text);
    toggle.querySelector('span').textContent = text;
    toggle.classList.toggle('is-paused', on);
  }

  function stop() {
    if (player.hidden) return;
    const focused = player.contains(document.activeElement);
    player.hidden = true;
    start.disabled = false;
    if (focused) {
      const end = document.documentElement.classList.contains('cv-at-end');
      controls.querySelector(end ? '.cv-restart' : '.cv-next').focus({ preventScroll: true });
    }
  }

  start.addEventListener('click', () => {
    player.hidden = false;
    setPaused(false);
    locate(0);
    elapsed = 0;
    meter.style.transform = 'scaleX(0)';
    toggle.focus({ preventScroll: true });
    start.disabled = true;
    advance(true);
  });
  toggle.addEventListener('click', () => setPaused(!paused));
  player.querySelector('.cv-tour-stop').addEventListener('click', stop);

  function read(dt, panel, compact) {
    if (!panel) { stop(); return; }   // credits
    elapsed += dt;
    const duration = panel.classList.contains('cv-chapter') ? 5 : 8;
    if (!reduceMotion) meter.style.transform = `scaleX(${elapsed < duration ? elapsed / duration : 0})`;
    if (elapsed < duration) return;
    elapsed = 0;
    // On a phone, let the reader see each screenful before moving on.
    // Read the dimensions only at the deadline, after the panel unfolded.
    if (compact && panel.scrollTop + panel.clientHeight < panel.scrollHeight - 2) {
      panel.scrollBy({ top: panel.clientHeight * 0.8, behavior: reduceMotion ? 'instant' : 'smooth' });
      return;
    }
    advance(false);
  }

  return {
    get active() { return !player.hidden; },
    get paused() { return paused; },
    pause() { if (!player.hidden && !paused) setPaused(true); },
    locate, read, stop,
  };
}
