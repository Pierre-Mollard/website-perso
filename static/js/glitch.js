/*
  A click on a glitching title (class "glitch": the name on the home page,
  a project's name) makes it glitch at once: glitch.css draws the burst
  while the class "glitch-now" is on. The burst is the start of a 4 s
  cycle; after it, the class goes and the regular bursts resume. A second
  click restarts it.
*/
(function () {
  document.addEventListener('click', function (event) {
    const title = event.target.closest('.glitch');
    if (!title) return;
    title.classList.remove('glitch-now');
    void title.offsetWidth; // makes the browser notice the removal, so the burst can start again
    title.classList.add('glitch-now');
    clearTimeout(title.glitchTimer);
    title.glitchTimer = setTimeout(() => title.classList.remove('glitch-now'), 4000);
  });
})();
