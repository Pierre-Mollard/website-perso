// The animated star background of the home, contact and project pages:
// stars flying out from the centre, drawn on <canvas id="starfield">.
// A visitor whose system asks for less motion (prefers-reduced-motion) gets a
// still background instead. The star colour comes from theme.css (--star);
// behind the canvas, the page's own background shows through.
(function () {
  const canvas = document.getElementById('starfield');
  const ctx = canvas.getContext('2d');

  // "#c0caf5" -> "192, 202, 245", to build rgba() colours with an opacity
  function rgb(variable, fallback) {
    const hex = getComputedStyle(document.documentElement).getPropertyValue(variable).trim() || fallback;
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255].join(', ');
  }
  const STAR = rgb('--star', '#ffffff');

  const STAR_COUNT = 300;
  // Speed, as a share of the window width per second. A star starts at a
  // depth equal to the width, so this sets how long it takes to cross the
  // screen (here about 17 s), the same on a phone and on a wide screen, at
  // 60 or 120 frames per second. Kept slow: faster streaks sliding under
  // the text pulled the eye away from it.
  const SPEED = 0.06;
  const MAX_RADIUS = 2.5;
  // Length of a star's streak: where it was this many seconds ago.
  const TRAIL = 0.06;

  let W, H, cx, cy;
  let stars = [];
  let animId;
  let last = 0;  // time of the previous frame, in ms

  function createStar(randomZ) {
    const angle = Math.random() * Math.PI * 2;
    const dist  = Math.random() * 60 + 1;
    return {
      x:  cx + Math.cos(angle) * dist,
      y:  cy + Math.sin(angle) * dist,
      z:  randomZ ? Math.random() * (W * 0.85) + W * 0.15 : W,
    };
  }

  function init() {
    W  = canvas.width  = window.innerWidth;
    H  = canvas.height = window.innerHeight;
    cx = W / 2;
    cy = H / 2;
    // Reinitialize all stars relative to new center
    stars = Array.from({ length: STAR_COUNT }, () => createStar(true));
  }

  function draw(now) {
    // seconds since the previous frame; capped, so coming back to a tab that
    // was hidden for a while doesn't make every star jump at once
    const dt = last ? Math.min((now - last) / 1000, 0.05) : 1 / 60;
    last = now;
    const step = SPEED * W * dt;

    // Each frame starts from a clear canvas: the page's background shows
    // through, and a star's streak is drawn whole every time (below).
    // (Painting the background half-transparent over the last frame to fade
    // it never fully erased it: 8-bit colour rounding left a faint line
    // behind every star.)
    ctx.clearRect(0, 0, W, H);

    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      s.z -= step;

      if (s.z <= 0) {
        stars[i] = createStar(false);
        continue;
      }

      const sx  = (s.x - cx) * (W / s.z)  + cx;
      const sy  = (s.y - cy) * (W / s.z)  + cy;
      // the tail of the streak: where the star was TRAIL seconds ago
      const tz  = Math.min(W, s.z + SPEED * W * TRAIL);
      const spx = (s.x - cx) * (W / tz) + cx;
      const spy = (s.y - cy) * (W / tz) + cy;

      if (sx < 0 || sx > W || sy < 0 || sy > H) {
        stars[i] = createStar(false);
        continue;
      }

      const size    = Math.max(0.1, (1 - s.z / W) * MAX_RADIUS);
      const opacity = 1 - s.z / W;

      // Fade in based on distance from center in screen space
      const distFromCenter = Math.hypot(sx - cx, sy - cy);
      const fadeIn = Math.min(1, distFromCenter / (Math.min(W, H) * 0.08));

      ctx.beginPath();
      ctx.moveTo(spx, spy);
      ctx.lineTo(sx, sy);
      ctx.strokeStyle = `rgba(${STAR}, ${opacity * 0.8 * fadeIn})`;
      ctx.lineWidth = size;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(sx, sy, size * 0.6, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${STAR}, ${opacity * fadeIn})`;
      ctx.fill();
    }

    animId = requestAnimationFrame(draw);
  }

  // Less motion asked: a still background. Checked at every (re)start, so a
  // resize (on phones, the address bar hiding is one) never starts the
  // animation for these visitors, and changing the setting applies at once.
  const lessMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  function start() {
    cancelAnimationFrame(animId);
    init();
    if (lessMotion.matches) {
      ctx.clearRect(0, 0, W, H);  // no stars: the page's background alone
      return;
    }
    last = 0;
    animId = requestAnimationFrame(draw);
  }

  window.addEventListener('resize', start);
  lessMotion.addEventListener('change', start);
  start();
})();
