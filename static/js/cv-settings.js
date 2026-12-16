/*
  The city's settings (templates/_cv_tools.html): how much of it is drawn,
  and how it looks. One panel, opened from the bar or the viewfinder; it
  isn't a modal window, so the city can still be explored behind it. Each
  change shows at once, and is remembered (localStorage).
*/
const STORE = 'cv-settings';
const LANG = document.documentElement.lang;

export function makeSettings(changed) {
  const panel = document.querySelector('.cv-settings');
  const fields = [...panel.elements].filter((field) => field.name);
  let opener = null;   // the button that opened it
  let back = null;     // ... and where the focus goes back to

  // The fields' values, in the units of the code that uses them: the
  // sliders in per cent become multipliers, a stop of exposure doubles
  // the light.
  function values() {
    const { detail, fps, distance, fog, bloom, exposure, saturation, lens, traffic, stats } = panel.elements;
    const share = (field) => field.valueAsNumber / 100;
    return {
      fps: fps.value,
      stats: stats.checked,
      city: {
        detail: detail.value,
        distance: share(distance), fog: share(fog), bloom: share(bloom), saturation: share(saturation),
        exposure: 2 ** exposure.valueAsNumber,
        lens: lens.checked, traffic: traffic.checked,
      },
    };
  }

  function show() {
    for (const field of fields) {
      if (field.type !== 'range') continue;
      const n = field.valueAsNumber;
      const text = field.name === 'exposure'
        ? `${n.toLocaleString(LANG, { signDisplay: 'exceptZero', minimumFractionDigits: 1 })} EV`
        : (n / 100).toLocaleString(LANG, { style: 'percent' });
      field.labels[0].nextElementSibling.value = text;
      field.setAttribute('aria-valuetext', text);
    }
  }
  function update() {
    show();
    changed(values());
  }
  function save() {
    const saved = Object.fromEntries(fields.map((f) => [f.name, f.type === 'checkbox' ? f.checked : f.value]));
    try { localStorage.setItem(STORE, JSON.stringify(saved)); } catch { /* (private mode) */ }
  }
  function restore() {
    let saved;
    try { saved = JSON.parse(localStorage.getItem(STORE)); } catch { /* (private mode, or not ours) */ }
    for (const field of fields) {
      const value = saved?.[field.name];
      if (value === undefined) continue;
      if (field.type === 'checkbox') field.checked = value === true;
      else field.value = value;   // (a slider keeps it within its ends by itself)
      if (field.selectedIndex === -1) field.value = 'auto';   // (a choice that is gone)
    }
    show();
  }

  function close() {
    if (panel.hidden) return;
    const focused = panel.contains(document.activeElement);
    panel.hidden = true;
    opener.setAttribute('aria-expanded', 'false');
    if (focused) back.focus({ preventScroll: true });
  }
  // host: where it goes. A modal window (the viewfinder) makes all that is
  // outside it inert: the panel must be in it to be used there.
  // focus: the button to go back to, when `button` is in a menu that closes.
  function toggle(host, button, focus = button) {
    const same = !panel.hidden && opener === button;
    close();
    if (same) return;
    opener = button;
    back = focus;
    host.append(panel);
    panel.hidden = false;
    opener.setAttribute('aria-expanded', 'true');
    panel.elements.detail.focus({ preventScroll: true });
  }

  panel.addEventListener('input', () => { update(); save(); });
  panel.addEventListener('submit', (event) => event.preventDefault());
  // (the fields have their first values back only after this event)
  panel.addEventListener('reset', () => setTimeout(() => { update(); save(); }));
  panel.querySelector('.cv-done').addEventListener('click', close);
  // The panel scrolls with the wheel; the camera doesn't zoom or move on.
  panel.addEventListener('wheel', (event) => {
    event.stopPropagation();
    // (nothing to scroll: the page behind it must not scroll instead)
    if (!event.ctrlKey && panel.scrollHeight <= panel.clientHeight) event.preventDefault();
  }, { passive: false });
  // The keys a control uses are its own. The others still fly the camera.
  panel.addEventListener('keydown', (event) => {
    const own = /^(Arrow|Page|Home|End|Enter| )/.test(event.key);
    if (own || event.target.matches('select')) event.stopPropagation();
  });
  // Esc closes the panel only, before the viewfinder or a detour. Not from
  // under another window (the map).
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || panel.hidden) return;
    if (!panel.closest('dialog') && document.querySelector('dialog[open]')) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }, true);

  restore();
  return { toggle, close, get values() { return values(); } };
}
