/*
  The videos of the project pages (in place of GIFs: 2 to 6 times lighter).
  They come with preload="none": the browser loads only the poster, their
  first frame. This file plays a video when it comes near the screen (which
  loads it), and pauses it when it leaves. Visitors who ask for less motion
  keep the poster: nothing is played, nothing more is downloaded.
*/
(function () {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const watcher = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      // play() fails if the browser refuses (power saving): the poster stays
      if (entry.isIntersecting) entry.target.play().catch(() => {});
      else entry.target.pause();
    }
  }, { rootMargin: '200px' });  // start a little before it is on screen

  document.querySelectorAll('video[data-play]').forEach((video) => watcher.observe(video));
})();
