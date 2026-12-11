/*
  Makes the city away from the page (a Web Worker): generating it takes a
  moment (a tenth of a second on a fast computer, more on a phone), and
  done on the page it would freeze it. cv.js (makeCity) sends what is
  needed, gets the city back, ready to draw (prepare.js makeCity); its
  big arrays are handed over, not copied.

  In: { plan (the CV's panels: route.js makeRoute), palette, detail, credits }
  Out: the city (prepare.js makeCity), or
  { error }.
*/

import { makeCity } from './prepare.js';

self.onmessage = ({ data }) => {
  try {
    const city = makeCity(data);
    self.postMessage(city, [city.instances.buffer, city.glass.buffer]);
  } catch (e) {
    self.postMessage({ error: String(e && e.stack || e) });
  }
};
