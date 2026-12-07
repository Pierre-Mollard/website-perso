// The animated star background of the home, contact and project pages:
// stars flying out from the centre, drawn on <canvas id="starfield">.
// Moved unchanged from the old site. A visitor whose system asks for less
// motion (prefers-reduced-motion) gets a still, dark background instead.
(function () {
  const canvas = document.getElementById('starfield');
  const ctx = canvas.getContext('2d');

  const STAR_COUNT = 300;
  const SPEED = 2.5;
  const MAX_RADIUS = 2.5;

  let W, H, cx, cy;
  let stars = [];
  let animId;

  function createStar(randomZ) {
    const angle = Math.random() * Math.PI * 2;
    const dist  = Math.random() * 60 + 1;
    return {
      x:  cx + Math.cos(angle) * dist,
      y:  cy + Math.sin(angle) * dist,
      z:  randomZ ? Math.random() * (W * 0.85) + W * 0.15 : W,
      pz: 0,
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

  function draw() {
    ctx.fillStyle = 'rgba(9, 10, 15, 0.35)';
    ctx.fillRect(0, 0, W, H);

    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      s.pz = s.z;
      s.z -= SPEED;

      if (s.z <= 0) {
        stars[i] = createStar(false);
        continue;
      }

      const sx  = (s.x - cx) * (W / s.z)  + cx;
      const sy  = (s.y - cy) * (W / s.z)  + cy;
      const spx = (s.x - cx) * (W / s.pz) + cx;
      const spy = (s.y - cy) * (W / s.pz) + cy;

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
      ctx.strokeStyle = `rgba(255, 255, 255, ${opacity * 0.8 * fadeIn})`;
      ctx.lineWidth = size;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(sx, sy, size * 0.6, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 255, 255, ${opacity * fadeIn})`;
      ctx.fill();
    }

    animId = requestAnimationFrame(draw);
  }

  window.addEventListener('resize', () => {
    cancelAnimationFrame(animId);
    init();
    draw();
  });

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    init();
    ctx.fillStyle = '#090A0F';
    ctx.fillRect(0, 0, W, H);
    return;
  }

  init();
  draw();
})();
