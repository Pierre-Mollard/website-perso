/*
  Easter egg: now and then, a small Claude-like pixel mascot with a red cape
  flies across the starfield, like Superman, behind the page's content.
  Loaded on the starfield pages (home, contact, projects) by base.html.

  Click it: it loses its cape (which floats down), falls to the bottom of
  the screen, and walks off by the nearest side. No other flight comes
  until it is gone.

  Nothing happens for visitors who ask for less motion, nor while the tab is
  hidden. The drawings are original pixel art, not Anthropic's artwork.
*/
(function () {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  // ---- how often -----------------------------------------------------------
  // The first flight 3 to 6 s after the page opens, then about every 10 s.
  const FIRST_S = 3;   // seconds before the first flight (at the earliest)
  const EVERY_S = 10;  // seconds between two flights, on average
  const FLIGHT_S = 7;  // seconds to cross the screen
  const WALK_PX_S = 150;  // walking speed, in pixels per second
  const GRAVITY = 2500;   // falling acceleration, in pixels per second²

  // ---- the drawings: pixel grids, each rect one or more pixels ---------------
  // The cape, two frames (A and B) swapped quickly so it flaps (site.css).
  const CAPE = `
  <g class="cape-a" fill="#db4b4b">
    <rect x="4" y="2" width="8" height="1"/><rect x="1" y="3" width="8" height="1"/>
    <rect x="0" y="4" width="6" height="1"/><rect x="2" y="5" width="3" height="1"/>
  </g>
  <g class="cape-b" fill="#db4b4b">
    <rect x="5" y="2" width="7" height="1"/><rect x="2" y="3" width="7" height="1"/>
    <rect x="0" y="4" width="7" height="1"/><rect x="1" y="5" width="2" height="1"/>
    <rect x="4" y="5" width="2" height="1"/>
  </g>`;

  // Flying, 28 x 13, facing right: the fist forward, the legs behind.
  const FLYING = `
<svg viewBox="0 0 28 13" width="112" height="52" shape-rendering="crispEdges" aria-hidden="true">
  ${CAPE}
  <g fill="#d97757">
    <rect x="9" y="3" width="10" height="8"/>   <!-- body -->
    <rect x="19" y="5" width="5" height="2"/>   <!-- arm, forward -->
    <rect x="24" y="4" width="2" height="3"/>   <!-- fist -->
    <rect x="3" y="6" width="6" height="2"/>    <!-- legs, trailing behind -->
    <rect x="4" y="9" width="5" height="2"/>
  </g>
  <g fill="#16161e">
    <rect x="14" y="5" width="1" height="2"/>   <!-- eyes -->
    <rect x="17" y="5" width="1" height="2"/>
  </g>
</svg>`;

  // The cape alone, at the same place in the same grid, to fall on its own.
  const CAPE_ALONE = `
<svg viewBox="0 0 28 13" width="112" height="52" shape-rendering="crispEdges" aria-hidden="true">${CAPE}</svg>`;

  // On foot, facing right: the body in a 16 x 13 grid (from 0, 0), with
  // room around it (from -2, -8) for the "!!" above its head. Falling, its
  // arms flail (two frames, A and B) and "!!" pops up; walking, its arms
  // are at its sides. The two frames of the legs (A and B) take turns,
  // fast while falling (kicking), slower while walking (site.css).
  const ON_FOOT = `
<svg viewBox="-2 -8 20 21" width="80" height="84" shape-rendering="crispEdges" aria-hidden="true">
  <g fill="#d97757">
    <rect x="3" y="2" width="10" height="8"/>   <!-- body -->
    <g class="flail-a"><rect x="1" y="-1" width="2" height="4"/><rect x="13" y="3" width="3" height="2"/></g>
    <g class="flail-b"><rect x="0" y="3" width="3" height="2"/><rect x="13" y="-1" width="2" height="4"/></g>
    <g class="arms-side"><rect x="1" y="5" width="2" height="2"/><rect x="13" y="5" width="2" height="2"/></g>
    <g class="legs-a"><rect x="4" y="10" width="1" height="3"/><rect x="6" y="10" width="1" height="3"/>
      <rect x="9" y="10" width="1" height="3"/><rect x="11" y="10" width="1" height="3"/></g>
    <g class="legs-b"><rect x="4" y="10" width="1" height="3"/><rect x="6" y="10" width="1" height="2"/>
      <rect x="9" y="10" width="1" height="3"/><rect x="11" y="10" width="1" height="2"/></g>
  </g>
  <g fill="#16161e">
    <rect x="7" y="4" width="1" height="2"/>    <!-- eyes, looking ahead -->
    <rect x="10" y="4" width="1" height="2"/>
  </g>
  <g class="feeling" fill="#ffffff">           <!-- "!!", its feelings -->
    <rect x="15" y="-8" width="1" height="4"/><rect x="15" y="-3" width="1" height="1"/>
    <rect x="17" y="-8" width="1" height="4"/><rect x="17" y="-3" width="1" height="1"/>
  </g>
  <g class="sweat">                             <!-- a drop of sweat, once landed -->
    <rect x="2" y="1" width="1" height="1" fill="#7dcfff"/>
    <rect x="1" y="2" width="3" height="2" fill="#7dcfff"/>
    <rect x="2" y="4" width="1" height="1" fill="#7dcfff"/>
    <rect x="1" y="2" width="1" height="1" fill="#ffffff"/>
  </g>
</svg>`;

  // a new drawing, just after the starfield: over the stars, under the content
  function add(className, svg) {
    const el = document.createElement('div');
    el.className = className;
    el.innerHTML = svg;
    document.getElementById('starfield').after(el);
    return el;
  }

  // ---- flying --------------------------------------------------------------

  const flying = new Set();  // the mascots in the air: { el, flight, angle }
  let grounded = false;      // one is falling or walking: no new flight
  let timer = null;

  function fly() {
    if (document.hidden || grounded) return; // nobody would see it, or busy

    // from one side to the other, at a random height, slightly rising or
    // diving; one flight in two goes right to left (the drawing flipped)
    const W = window.innerWidth, H = window.innerHeight;
    const leftToRight = Math.random() < 0.5;
    const y0 = H * (0.15 + Math.random() * 0.6);
    const y1 = y0 + (Math.random() - 0.5) * H * 0.3;
    const xStart = leftToRight ? -140 : W + 140;
    const xEnd = leftToRight ? W + 140 : -140;
    const flip = leftToRight ? 1 : -1;
    // the nose follows the slope: tilted down when diving, up when rising
    const angle = Math.atan2(y1 - y0, Math.abs(xEnd - xStart)) * 180 / Math.PI * flip;

    const el = add('easter-egg', FLYING);
    const flight = el.animate([
      { transform: `translate(${xStart}px, ${y0}px) rotate(${angle}deg) scaleX(${flip})` },
      { transform: `translate(${(xStart + xEnd) / 2}px, ${(y0 + y1) / 2 - 20}px) rotate(${angle}deg) scaleX(${flip})` },
      { transform: `translate(${xEnd}px, ${y1}px) rotate(${angle}deg) scaleX(${flip})` },
    ], { duration: FLIGHT_S * 1000, easing: 'linear' });
    const mascot = { el, flight, angle };
    flying.add(mascot);
    flight.onfinish = () => { el.remove(); flying.delete(mascot); };
  }

  // the next flight in EVERY_S seconds on average (between half and 1.5x)
  function schedule(seconds) {
    timer = setTimeout(() => {
      fly();
      schedule(EVERY_S * (0.5 + Math.random()));
    }, seconds * 1000);
  }
  schedule(FIRST_S + Math.random() * FIRST_S);

  // ---- clicked: the cape falls, the mascot falls and walks away ------------

  // The mascot flies under the content, so clicks never reach it: the page
  // checks each click instead. Links, buttons and menus keep their clicks.
  function hit(event) {
    if (event.target.closest('a, button, summary, input, label, select, textarea')) return null;
    for (const mascot of flying) {
      const r = mascot.el.getBoundingClientRect();
      const m = 12; // a little margin: it moves fast
      if (event.clientX > r.left - m && event.clientX < r.right + m &&
          event.clientY > r.top - m && event.clientY < r.bottom + m) return mascot;
    }
    return null;
  }

  document.addEventListener('click', (event) => {
    const mascot = hit(event);
    if (mascot) knockDown(mascot);
  });
  // the hand cursor over it, as a hint that it can be clicked
  document.addEventListener('mousemove', (event) => {
    document.documentElement.style.cursor = hit(event) ? 'pointer' : '';
  });

  function knockDown(mascot) {
    // where it is now, then the flight stops
    const r = mascot.el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    mascot.flight.cancel();
    mascot.el.remove();
    flying.delete(mascot);
    document.documentElement.style.cursor = '';
    // no new flight until it has walked off the screen
    grounded = true;
    clearTimeout(timer);

    const W = window.innerWidth, H = window.innerHeight;

    // the cape floats down on its own, swaying, and fades away
    const cape = add('easter-egg', CAPE_ALONE);
    const drop = H + 60 - y;
    cape.animate([
      { transform: `translate(${x}px, ${y}px) rotate(${mascot.angle}deg)`, opacity: 0.85 },
      { transform: `translate(${x + 40}px, ${y + drop * 0.25}px) rotate(18deg)` },
      { transform: `translate(${x - 30}px, ${y + drop * 0.5}px) rotate(-14deg)` },
      { transform: `translate(${x + 25}px, ${y + drop * 0.75}px) rotate(12deg)`, opacity: 0.7 },
      { transform: `translate(${x - 10}px, ${y + drop}px) rotate(-6deg)`, opacity: 0 },
    ], { duration: 2600, easing: 'ease-in', fill: 'forwards' }).onfinish = () => cape.remove();

    // the mascot, flailing, falls straight down to the bottom of the screen
    // (a free fall: the time grows with the square root of the height),
    // turned towards the nearest side
    const walker = add('easter-egg-walker falling', ON_FOOT);
    const ground = H - 42;  // its centre when its feet touch the bottom
    const dir = x < W / 2 ? -1 : 1;
    const at = (px, py, extra = '') => `translate(${px}px, ${py}px) ${extra} scaleX(${dir})`;
    const fallMs = 1000 * Math.sqrt(2 * Math.max(ground - y, 0) / GRAVITY) + 80;
    walker.animate([
      { transform: at(x, y, `rotate(${mascot.angle}deg)`) },
      { transform: at(x, ground, 'rotate(0deg)') },
    ], { duration: fallMs, easing: 'cubic-bezier(0.5, 0, 1, 0.5)', fill: 'forwards' }).onfinish = () => {
      // landing: squashed for a moment, arms back down, the "!!" gone, and
      // a drop of sweat for a second: phew
      walker.classList.remove('falling');
      walker.classList.add('sweating');
      setTimeout(() => walker.classList.remove('sweating'), 1100);
      walker.animate([
        { transform: at(x, ground + 6, 'scaleY(0.75)') },
        { transform: at(x, ground) },
      ], { duration: 220, easing: 'ease-out', fill: 'forwards' }).onfinish = () => {
        // then it walks off by the nearest side
        walker.classList.add('walking');
        const exit = dir < 0 ? -60 : W + 60;
        walker.animate([
          { transform: at(x, ground) },
          { transform: at(exit, ground) },
        ], { duration: 1000 * Math.abs(exit - x) / WALK_PX_S, easing: 'linear', fill: 'forwards' }).onfinish = () => {
          walker.remove();
          // gone: flights may come back
          grounded = false;
          schedule(EVERY_S * (0.5 + Math.random()));
        };
      };
    };
  }
})();
