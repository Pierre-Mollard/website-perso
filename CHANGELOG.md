# Changelog

What changed on www.pierremollard.com, newest first. A release is published
by pushing the tag `v<version>`: the version must match `pyproject.toml`, and
its section below becomes the notes of the GitHub release (see README.md).

## [Unreleased]

## [2.3.1] - 2026-12-22

### Changed
- terminal-anim and esp32-ledstripfx-lib are no longer marked "Work in
  progress" (nor the latter "in progress" on the CV). The terminal-anim page
  says that its development is paused.
- esp32-ledstripfx-lib page: installation and code example updated for the
  released version (v0.2.0).

## [2.3.0] - 2026-12-18

### Changed
- CV: CI/CD, testing, automation, AI agents, MCP and opencode among the
  skills, and on the jobs and the project where they were used. The job for
  Bosch now reads "Altran / Capgemini".

## [2.2.0] - 2026-12-16

### Added
- Fly through the CV's night city in photo mode. Use WASD (ZQSD on AZERTY)
  to move, Space to climb, C to descend and Shift to fly faster. Hold Shift
  and scroll to set the cruising speed from 0.1× to 8×. Drag or use the
  arrow keys to look around. Esc returns to the CV where you left it.
- Something hidden in the CV's night city, for those who grew up stealing cars
  in video games.
- Settings for the CV's night city: a small button in its bar, and in photo
  mode. Force the level of detail, or leave it automatic; choose the frame
  rate and the render distance; adjust the fog, light bloom, exposure and
  colour; switch off the traffic or the lens effects; show a performance
  counter. The city changes as you adjust it, and your choices are remembered.

## [2.1.0] - 2026-12-15

The CV is online, with its 3D night city.

Faster pages too, after a performance audit (Lighthouse on phones, tablets
and desktops, before the CV was added): every page scored 99 or 100 on
every device, each page loads about 590 KB less (maxicom 2.5 MB less), and
nothing jumps while a page loads any more.

### Added
- A CV page (`/cv/`, WEB-3). Its texts are the validated CV, in
  French, and their English translation. It opens as a plain
  CV on paper; then the paper fades, a 3D night city lights up behind it,
  and each section lifts off the page to hang as a panel in the city.
  Scrolling flies the camera down the main street
  (`static/js/city/route.js`) from panel to panel: the intro, each
  chapter's list, Skills, Education, Languages. In the night look the
  Experience and Side projects lists are menus (rows like a terminal
  menu's entries, an arrow key on each, lit and glitching once under the
  mouse, a hint line with a blinking cursor; always open, seen from
  afar too, and a row clicked on a panel down the street flies straight
  to its entry): picking an entry takes the
  camera round a corner into the chapter's detour, a block of side
  streets and the avenue where each job and each project has its own
  panel (a project's: what it does, a link to its page), with a side
  box: "Back to the list", where it is in the list, its stack, and the
  next entry (after the last, the next chapter); scrolling goes on from
  one to the next and, past the last, back onto the main street at the
  next panel; "Back to the list" (in the side box, the ↩ button, Esc,
  the browser's back) flies back to the list. The address follows every
  scene, the main street's too (`#cv-skills`, `#cv-exp-3`, `#cv-end` for
  the credits, none for the intro), without adding steps to the browser's
  history; a link to one, or a reload there, opens the night right at
  that scene (no flight down the street first, its lights already on,
  the paper fading in 0.6 s and its panel landing in 0.8 s).
  Each list
  has its "In numbers" box (roles, companies, technologies; projects,
  technologies); in the night look, the jobs' box adds where they were,
  as a metro line (a station per place, newest at the top, the current
  one lit, its jobs' numbers flying to them, a dashed branch to the
  places a job went to), and Skills the technologies most used at work,
  made from the jobs' stacks. In the Experience menu, the jobs done
  while a student have a mortarboard before their number. On paper the jobs follow their title as a
  list (the roles at one company set in under its line, which the night
  look shows on each of their panels), the projects a line each. The
  panels hang some high,
  some low, five of them at special places (under a footbridge between
  two towers, a building open on pillars with a little street inside, a
  night market, a megastructure, low roofs with glass terraces). Past the last
  panel, one more step goes to the credits: a quote (Alan Kay) on a pixel
  LED billboard on the side of a building, booting as the camera comes
  (the footer stays for screen readers). Buildings in front of a panel hide
  it (each panel is clipped to what the camera sees of it), and so do
  the footbridges and skybridges across the street, their glass too (a
  panel never shows through a bridge, nor over one in the middle of it).
  The night
  comes in without a jump: the city is made in the background (a Web
  Worker, shaders compiled on the side, a hidden first frame), in small
  steps so the plain CV never freezes, scrolls freely and is not slowed
  by a test of the graphics card before it is drawn; the sections turn into panels on the page, then lift
  off exactly as they look there, and fly to their places down the
  streets (never through a building), some rising over the street,
  some diving into it, glitching like holograms in transit, light trails
  behind them; the city's signs, lamps and screens power on as they pass.
  On a phone (or a narrow window) the panels are not in the street: the
  one in front is a flat glass sheet over the lower part of the screen
  (on the right, the phone held sideways), above the buttons, with a
  neon edge; its text scrolls with a finger (or the wheel), a swipe
  sideways (or ‹ ›) goes to the next place: the sheet fades out, the
  camera flies, the next panel is seen hanging in the street ahead and
  comes forward as the sheet once there. Its bar is simple: ‹, the name
  of what is in front ("Experience · 3/5" in a chapter), ›, and a ⋯ menu
  (plain version, print); "◂ swipe ▸" shows until the first move.
  Turning the phone keeps the camera where it was. Quality follows the device: measured
  before the night shows, then adjusted both ways, the resolution first
  and the lights only on slow devices (the rooms behind the windows, soft
  shadows, the whole glow and the far details stay at every level), with
  no hitch when it changes; while the camera rests at a panel, the city
  has the best quality the device holds at 30 frames a second, and the
  resolution is lowered only while it moves. Only the parts of the city in
  view are drawn, each with only the lights that reach it. Far lights
  don't shimmer: a lamp, a neon strip, a car's lights or a light trail
  thinner than a pixel is spread over the pixels it touches, each lit by
  the share it covers (the same light in all, no blinking dots or broken
  lines as the camera moves), and the edges of lit windows and shop
  fronts are smoothed over a pixel; a device far
  too slow (no graphics card) keeps the plain CV. At most 60 frames a
  second, on 120 Hz screens too, 30 once settled; back to plain, it frees
  the graphics card's memory. `?debug` shows what each frame costs. On a slow connection the
  plain CV loads alone first (the city's code only after it; with "save
  data" or on 2G, only when asked); the camera glides from panel to panel
  like a spring that does not bounce, slower on a narrow (phone) screen. On arrival a panel unfolds: its details open one by
  one after a loading line, a side panel drops down beside it, language
  levels fill. A scroll comes to rest on a panel; ‹ › buttons and the
  arrow keys step through them; the mouse turns the camera's head a
  little (a sideways drag on a phone); a click on a panel flies to it. A
  "Free view" button: the mouse looks around widely (in the middle of the
  window, not on its way to the menu or the buttons), and the scroll stops
  anywhere between two panels.
  The camera always rests at a panel: a turn of the wheel, a swipe or a
  key moves one panel (Home and End too); at the end, a button goes back
  to the start. A "CV" link in the header.
  The city (`static/js/city/`, WebGL2, no library) is generated from a seed
  round that way: streets lined with fronts full of neon signs (the
  blade signs sticking out of the fronts keep some space between them,
  never packed side by side), LED
  screens of all sizes playing 16 little animated ads (some wrapping round
  corners) and shops; side streets; buildings of many shapes (setbacks,
  crosses, L shapes, twin towers joined by bridges, stacked blocks) and a
  full skyline with rare spires; a city to walk in, high up: sky streets
  along the fronts, balconies, terraces and roof gardens (pools, glass
  pavilions), sky lobbies, helipads, glass elevators, iron stairs,
  skybridges, passageways and footbridges with glass canopies across the
  streets ahead; lanes of flying cars at many levels, some
  crossing the streets, traffic on the ground; see-through glass, glass
  towers mirroring the sky, rooms seen behind lit windows, wet streets lit
  by every lamp, fog, shadows cast by the panels, HDR glow, dim stars.
  Past the CV's end the city goes on into a far haze.
  A button goes back to the plain CV (and remembers it); printing always
  gives the plain CV; without WebGL2 there is only the plain CV; visitors
  who ask for less motion get the plain CV and the night only on request.
  Its projects' names, pages, colours and features come from their own
  folders, so they are written once; the CV adds its own line for each
  (the mobile apps share one, each app linked to its page).
  Round each job's and project's panel the city speaks of it: the big
  neon sign by the panel shows its keyword (a job's, from `neon` in
  `content/cv.toml` or its stack) or its name (a project's), the
  Experience list's says EMBEDDED SYSTEMS (`experience_neon`), the signs
  nearby take their words from it, and a project's screens play its
  own pixel animation (the serial console for maxicom, the LED strip,
  the snake, a turning cube for the mobile apps, highlighted code
  scrolling for tree-sitter-ptuscript) captioned with its name. The
  screens' animations are drawn in whole LEDs, as a real LED matrix
  shows them: lines one LED thick and joined at every screen size
  (oscilloscope, heart monitor, radar, cube, steam, frames), shapes on
  the LED grid (microcontroller pins, spectrum bars, the
  multicore die), tickers sliding a whole LED at a time with letters
  that keep their shape; the snake plays a real game on its grid (a
  step a tick, quarter turns only, to each apple in turn, growing as it
  eats, never running into itself, game over and a new game); the heart
  monitor is rewritten by a sweep, as on a real one. Ahead of the
  intro, in view from it, a giant screen across the fronts of two
  buildings flicks through every ad, a burst of white noise between
  two (the signs it would cover move up over it). A light switch
  (⏻ Blackout, in the night's bar; in a phone's ⋯ menu) cuts the city's
  power in a wave from the camera: windows, signs, screens and street
  lamps flicker and die, the nearest first, the searchlights go out and
  the clouds darken; only the cars keep their lights (and what had no
  power of its own, the searchlights' beams under the clouds among them,
  now has the street's). The searchlights' beams fade into the clouds
  (they were cut in two there, the upper half dimmer). Text selected on
  the panels shows in the site's orange selection (it was light on light).
  On a phone, a panel's sheet takes over from its twin in the street with
  a short glitch instead of a fade (torn slices over the twin, a jolt,
  colours split, a scan line sweeping down), and tears away the same way
  when the camera moves on. With the mouse over a panel, the city behind
  it fades to almost grey over a second or so, so the text stands out,
  and gets its colour back when the mouse leaves (not on a phone, whose
  sheet covers the city). On the
  side projects' rooftop, Claude (the Claude Code mascot) stands on a sun
  lounger in sunglasses, a glowing cocktail on a table beside it. Pressed again, the
  power comes back the same way, each light stuttering on. The
  projects' streets are an alley of screens, the jobs' are thick with
  their keyword signs. A panel the camera leaves fades by its nearest
  edge (its side box too), so passing close by it never fills the screen.
  On the fronts nothing goes through anything else: signs, screens,
  balconies, iron stairs, elevators, sky streets, skybridges and
  footbridges each keep their own room (a thing that would cross another
  moves a little, or is left out; balconies stop where a screen hangs).
  The panels are glass a little more opaque, the city blurred behind
  them, for reading.
- Videos on project pages: a media file can be an `.mp4` with a `poster`
  (its first frame, shown at once). It loads and plays only when on screen
  (`static/js/video.js`), and never for visitors who ask for less motion:
  they keep the poster.
- `scripts/make_video.py`: turns a GIF or an animated WebP into an `.mp4`
  and its poster, keeping each frame's duration.

### Changed
- New portrait on the CV and in the header. The home page sets the name
  in PM Signal, a three-line display face drawn for it.
- CV, night, blackout: a building goes dark, and lights up again, all at
  once: all its sides, floors and wings. The wave used to cross each front
  window by window; it now goes from building to building.
- CV, night: the neon signs no longer repeat themselves (there were seven
  "RTOS" round the Experience list, eleven "TOEIC" round Education): no two
  with the same word within sight of each other, and they talk about the
  panel they are near. Their themes are in `content/cv.toml`
  (`[neon_themes]`, `[neon_scenes]`, a job's or project's `neon_themes`).
  Every sign keeps its place and colour; a few are a little smaller.
- CV, night: clearer air near the camera. The widest blurs of the bloom
  laid a grey veil over the dark walls beside it (half the light of the
  picture); they count less now, and the fog and the glow of the lights in
  it start a little way ahead. The halos round the signs and the haze down
  the streets stay.
- CV, night: the city goes grey behind a panel only after the mouse has
  been over it for 7 seconds, the camera at rest (it was at once).
- A project's page no longer has the menu of its category's other projects
  above it ("Terminal / braille-snake, terminal-anim"): it looked like the
  project's own pages. Tabs are now only for a project with several pages
  (an app and its legal documents).
- Apps and projects are one thing for the build: every one is a folder of
  `content/projects/` with a `project.toml`, drawn by one template from what
  it has (logo, store, GitHub, legal documents). `content/categories.toml`
  sorts them into families (Apps, Open source) and categories. No address
  changed.
- "Projects" is now "Open source", in the menu and on the home page: the
  apps are projects too, what sets the others apart is their public code.
- The apps' pages are laid out like the projects' pages: logo, tags,
  name, pitch and a longer description, then a sideways-scrolling row of
  phone screenshots (from their Google Play listings, the French ones on
  the French pages), their features and their stack, and the store's
  button again at the end. Above them, the presentation and the legal
  documents are tabs, in the app's colour (one row that scrolls sideways
  on a phone). New texts for the three apps, written from their store
  listings. The legal documents themselves are unchanged. The sections
  of a project's or an app's page are drawn by one shared template
  (`templates/_sections.html`), which has a new `gallery` kind.
- CV: the three apps are side projects like the others, 05 NeonCuber,
  06 FrancoQuiz and 07 Check-It (on paper, a line each, with the
  validated words of the former "Mobile apps" line). In the night look
  each has its own panel (its page's features, a link to it), its name on
  a big sign, its stack on the signs round it, its screens playing its
  own ad (NeonCuber the turning cube; new LED ads: FrancoQuiz a map of
  France, a department blinking as the question, the map turning green
  as it is learned; Check-It its logger, goals ticked day after day, the
  days' scores as bars) and its drive-in showing its real screenshots,
  three phones at a time, a new picture every 5 seconds while the camera
  is near (from its page's gallery, so each language shows its own). The
  drive-ins' pictures have 6 places (were 4), and a drive-in stops short
  of the next panel's on the same street. The projects detour has 7
  stops, so the city's random details (buildings, signs, screens) are
  all new; its streets and special places stay where they were.
- CV, night look: the main street is spaced out (its stops 3,300 apart,
  were 2,700; the intro 4,500 before the next, so the next panel no
  longer crowds its view). The two chapters' lists are both high on a
  rooftop deck with a far view of the city, turned opposite ways
  (Experience to the right, Side projects to the left); a straight glass
  footbridge crosses the street below Experience's deck. Education now
  hangs under a footbridge, a plain open truss (the arched canopy
  Experience hung from is gone). The detours' blocks are wider too (the
  avenue 10,000 from the main street, was 8,200; a detour's panels further
  apart). Education's signs have its own words (the school, the classes,
  the certifications). The big screen flicking through the ads is now
  across the street from the first panel, in the middle of its view, and
  close to the camera and as big as it gets (it used to be a screen
  picked among the ones made, sometimes low or on the panel's side). The
  Languages panel is further on (5,000 after Education), the credits
  further past it (9,000). The metro's stations stand on the buildings'
  side of the track, their platforms into the fronts (they hung over the
  street). The elevated metro also runs down the main
  street, from behind the first panel to past the side projects' block,
  over the pavement on the detours' side, a train every 6,000 or so: its
  line is seen far down the street from every stop. At the lift-off,
  every other panel flying past Experience's bridge dives under it and
  climbs back. The city's random details are new again. The main
  street's line goes on past the last crossing, its end hall into the
  front on its side (it ended over the crossing). Claude on holiday is on
  the Side projects deck only (Experience's deck had one too).
- CV, night look: "Back to the start" is always in the bar (it showed at
  the end only; on a phone, in the ⋯ menu, and in the bar at the end).
  The camera goes slower round corners (the stretch where it turns counts
  up to 3.5 times longer), slower on long moves (up to 3 times, was 2),
  a little slower overall, and moves sideways over the whole move instead
  of its middle (less of a zigzag between panels on either side).
- The "New: maxicom" link is gone from the header (`latest` left out of
  `site.toml`; set it again to show the latest thing there).
- Text over the star background is easier to read: the stars fly at half
  the speed (about 17 s across the screen, shorter streaks), and the text
  of the home, contact and project pages has a soft dark halo, so a star
  passing behind a letter fades out instead of crossing it.
- The site's JavaScript and CSS are published minified: the build leaves
  out comments and indentation (`rjsmin`, `rcssmin`, and the same for the
  shaders' GLSL), the sources in `static/` keep them. About 40% less to
  download: the CV page goes from 165 KB to 117 KB.
- `/en/` sends the visitor to the home page (`content/redirects.toml`, a
  new `[as_written]` table: one page, no `/fr/` copy). It was never a page,
  but Google tried it (the old site's script held the string) and Search
  Console listed it as a 404.
- The animations of the maxicom page (themes, plots, AI agent demo) and
  braille-snake's tmux demo are videos: 2 to 6 times lighter than the GIFs
  and animated WebPs they replace.
- Images have their width and height in the page, so the text no longer
  jumps down when they arrive; the first image of a project is fetched
  first instead of last.
- App logos, the header logo and the contact picture are shown as small
  WebP copies made by the build (Pillow, new in `scripts/requirements.txt`):
  about 615 KB less on every page, since the logos are in the menu. The
  PNGs stay as the pictures shown when a page is shared.
- One stylesheet (`css/style.css`, joined by the build from `theme.css`,
  `site.css` and `glitch.css`) instead of three; `lang.js` no longer holds
  up the pages other than the root home page.
- The favicons keep only their 16, 32 and 48 px images (118 KB -> 4 KB),
  at the same addresses.
- Project cards: under the mouse, the border takes the project's own
  accent colour (yellow for tree-sitter-ptuscript...) instead of the
  theme's cyan.
- tree-sitter-ptuscript title: the `-` before "ptuscript" is in the accent
  colour, like braille-snake and terminal-anim.
- terminal-anim is marked "Work in progress": the library is not quite
  ready yet.
- The tree-sitter-ptuscript pages and the CV (English and French) are in
  `scripts/frozen-urls.txt`.

### Fixed
- CV, night: the camera could get stuck before the end, the scroll bar at
  the bottom and no way on: a second press while it was arriving at the end
  of a detour, or a window made a little taller (full screen). Where the
  visitor is going is now kept by the page itself; the scroll bar shows it,
  and still sets it when moved by hand (`static/js/cv.js`, `goal`).
- CV, night: the scroll bar covers the whole tour, the jobs and the
  projects too: its thumb no longer changes size in the side streets, a
  place on it is always the same panel, and dragging it to a job or a
  project flies there.

## [2.0.3] - 2026-12-09

### Added
- tree-sitter-ptuscript page: syntax highlighting of PTU test scripts
  (RTRT, HCL OneTest Embedded) in Vim and Neovim. Written to be found by
  search engines: its own title and description (`seo_title`,
  `seo_description`), extra `keywords`, and questions and answers given to
  search engines as a FAQPage.
- Two section kinds for project pages: `code`, a source file coloured by
  `scripts/highlight_code.lua` with Neovim's tree-sitter highlighting (the
  colours are in `theme.css`), and `faq`, questions and answers.

### Changed
- Every project page tells search engines its tags as keywords (structured
  data).
- The project pages published in 2.0.2 (maxicom, braille-snake,
  terminal-anim, esp32-ledstripfx-lib, dotfiles, in English and French)
  are in `scripts/frozen-urls.txt`: the build fails if one goes missing.

## [2.0.2] - 2026-12-08

### Added
- An easter egg: now and then, a small pixel mascot with a red cape flies
  across the starfield, behind the content (`static/js/easter-egg.js`).
  Click it: it loses its cape, falls to the bottom of the screen (arms
  flailing, legs kicking, "!!" above its head), sweats a drop of relief
  once landed, and walks off by the nearest side; no other flight until
  it is gone. Never for visitors who ask for less motion.
- Project categories (WEB-38): `content/categories.toml` (Tools, Terminal,
  Embedded, Config); each project says its `category`. The menu is now
  Home · Apps ▾ · Projects ▾ (drop-down lists, the projects grouped by
  category), so it stays short however many projects there are.
- The home page shows the projects under the apps: one grid of cards, with
  a button per category to show only its projects.
- maxicom page (WEB-36), esp32-ledstripfx-lib and dotfiles pages (WEB-38).
- "New: maxicom" on the right of the header, a link to the latest thing on
  the site (`latest` in `site.toml`): the name in its own colour, the rest
  animated in orange and cyan (a slowly flowing border and "New:", a
  pulsing dot, a short glitch every 12 s). Not on phones (no room).
- A "Work in progress" badge (`status = "wip"`), and drafts
  (`draft = true`): shown by the preview only, never published.

### Changed
- The home page fits a 1920 x 1080 screen without scrolling: it uses the
  width of the header, the app cards are rows (logo on the left, same size)
  on wide screens, and the space around the title is tighter. No card got
  smaller.
- The titles glitch every 4 s instead of every 6.5 s, and at once when
  clicked (`static/js/glitch.js`).
- Selected text and scrollbars are orange (the theme's accent) instead of
  the browser's blue and grey; links and menu entries turn orange under the
  mouse (buttons and cards stay cyan).
- maxicom: the "User guide" button is a solid one, like GitHub's (a
  project's extra links can be `primary = true`), and the first screenshot
  is the animation of its looks, from the top of its README.
- Darker background: Tokyo Night's `bg_dark` (`#16161e`), the gradient of
  the starfield pages going down to the former background (`#1a1b26`).
  Text contrast goes up a little (body text 8.5:1).
- The projects moved from `/others/<project>/` to `/<project>/`, like the
  apps. The old addresses redirect to the new ones; `/others/` leads to the
  projects on the home page.

### Fixed
- The feature lists of the project pages split an item with `code` in it
  into columns.
- The starfield left a faint line behind every star: each frame now starts
  from a clear canvas, so the page's background gradient also shows again.

## [2.0.1] - 2026-12-07

### Added
- Search engines (WEB-37): `sitemap.xml` and `robots.txt`; on every page a
  description (the text under the title in Google's results), its official
  address (canonical) and its language versions (with `x-default`), a card
  for when it is shared (Open Graph), and structured data (schema.org: the
  home page as a person, each app as a mobile app, each project as source
  code). Page titles stay short. `scripts/check.py` checks all of it.
- Glitch effects (WEB-34), in `static/css/glitch.css`: the main titles and
  the contact logo split into orange and cyan slices for a moment on load
  and every few seconds; buttons, app cards and app logos glitch on hover.
  None on the legal pages, and none for visitors who ask for less motion.

### Changed
- Tokyo Night theme (WEB-33): orange `#ff9e64` as the main accent (buttons,
  current menu entry), cyan `#2ac3de` for links, code, the `$` prompts and
  every hover effect, Tokyo Night background and text colours, all readable
  (WCAG AA contrast). The project pages use Tokyo Night green
  (braille-snake) and purple (terminal-anim). The starfield takes its
  colours from the theme.
- Project screenshots and the braille-snake demo in WebP: 2.6 MB of images
  down to 0.7 MB, same look (`tmux.gif` stays a GIF: WebP wasn't smaller).

### Fixed
- Content (WEB-35): Check-It's description called the app "TrackIt"; the
  NeonCuber download button pointed to `com.creepierre.neoncuber`, which
  answers 404 (the app is published as `com.creepierre.turbocube`);
  terminal-anim has a real description.
- Legal texts, on purpose (WEB-35):
  - Check-It privacy policy (EN): "as a a Free service" -> "as a Free service".
  - NeonCuber privacy policy and terms (EN and FR): the Unity links point to
    `unity.com/legal/...` instead of the old `unity3d.com` address.
- The stars move at the same speed on every screen: they used to cross a
  phone screen 3 to 6 times faster than a desktop one, and twice as fast on
  120 Hz screens. Now about 8 s everywhere.
- The starfield no longer starts moving on a resize (e.g. a phone's address
  bar hiding) for visitors who ask their system for less motion.

## [2.0.0] - 2026-12-07

The site is rebuilt without Astro: plain HTML/CSS/JS generated by a small
Python script. Every address of the previous site still works.

### Changed
- Built by `scripts/build.py` (Python, markdown, Jinja2) from `content/`,
  instead of Astro, Tailwind and Node.
- Every page in the braille-snake "dev style": dark, monospace, with the
  colours of the whole site in one file (`static/css/theme.css`).
- Languages: English at `/`, French at `/fr/`, an EN/FR switch on every page
  that remembers the choice. Only the home page redirects, once, to the
  visitor's language. Links no longer change language on their own (WEB-28).
- Published only when a `v*` tag is pushed; every push is built and checked.

### Added
- The terminal-anim page (`/others/terminal-anim/`), in progress.
- A 404 page.
- Checks run before each publish: every frozen address exists, every link
  between pages works, every page exists in both languages.
- `scripts/compare_live.py`: compares the legal pages with the live site.
- `scripts/serve.py`: local preview, rebuilt on every change.

### Unchanged
- The legal texts (privacy policies, terms and conditions, delete account),
  word for word.

## [1.0.0] - 2025-04-05

First site, built with Astro: the apps Check-It, FrancoQuiz and NeonCuber with
their legal pages, contact page, braille-snake.
