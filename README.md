# www.pierremollard.com

My website: the legal pages of my apps (privacy policies, terms and
conditions, account deletion), the apps themselves and my side projects.

Plain HTML, CSS and a little JavaScript, generated from `content/` by a small
Python script. No framework, nothing to install in the browser.

## Preview

```sh
python3 scripts/serve.py      # then open http://localhost:8000
```

The first run creates `.venv/` and installs the Python packages
(`scripts/requirements.txt`). The site is rebuilt and checked on every saved
change: refresh the browser to see it. Stop with Ctrl+C.

## Where things are

| Folder | What | Edited by hand |
|---|---|---|
| `content/` | everything the site says | yes |
| `templates/` | the HTML skeleton of each kind of page (Jinja2) | when the layout changes |
| `static/` | CSS, JavaScript, images, `CNAME`, `app-ads.txt`, icons: copied as is, but the CSS and JavaScript are published minified (comments and indentation left out; the three CSS files are joined into `css/style.css`) | yes |
| `scripts/` | build, checks, preview | rarely |
| `site/` | the built site, what goes online | never (generated, not in git) |

Inside `content/`:

- `site.toml`: address and languages (the first at `/`, the others under `/<lang>/`)
- `strings.toml`: the interface text (menus, buttons) in each language
- `home.toml`, `contact.toml`: those two pages
- `projects/<project>/`: every project, app or tool alike: `project.toml`
  (the page, section by section), its images and, for an app in a store, its
  legal documents `<document>.<lang>.md` (`privacy-policy`,
  `terms-conditions`, `delete-account`). Served at `/<project>/`, whatever
  its category
- `categories.toml`: how they are sorted. A family (Apps, Open source) is a list
  of the menu and a block of the home page; a category (Mobile, Tools,
  Terminal...) is in one family
- `redirects.toml`: old addresses sent to their new place

A text that differs by language is written `{ en = "...", fr = "..." }`; the
build stops if a language is missing.

## Common changes

- **Edit a legal text**: edit the `.md` file in both languages. Before
  releasing, `python scripts/compare_live.py` lists what differs from the live
  site: it should only be what you changed.
- **Add a project** of any kind: a new folder in `content/projects/` with
  `project.toml` and its images (copy the closest existing one). Its
  `category` places it in the menu and on the home page. Its page shows what
  it has, all optional: `logo`, `store_url` (Google Play button), `github`
  (GitHub button), `links` (more buttons, another store for example: see
  `maxicom`), `description`, `status = "wip"` (a badge), and tabs if it has
  legal documents. Add its addresses to `scripts/frozen-urls.txt` once it is
  online.
- **Add a kind of project** (VR, hardware...): a `[categories.<name>]` in
  `content/categories.toml`, in an existing family; or a new
  `[families.<name>]` for a list of its own in the menu and on the home page.
- **Help search engines find a project**: in its `project.toml`,
  `seo_title` (the browser tab and the link in Google's results; the name
  otherwise), `seo_description` (the text under it, about 155 characters;
  the subtitle otherwise), `keywords`, and a `faq` section: the questions
  people would type, with their answers (see `tree-sitter-ptuscript`).
- **Show an animation (a screen recording)**: as a video, not a GIF (2 to 6
  times lighter). `.venv/bin/python scripts/make_video.py <the .gif or
  animated .webp>` writes the `.mp4` and its `-poster.webp` (the first frame)
  next to it; in the media section,
  `{ file = "x.mp4", poster = "x-poster.webp", alt = "..." }`. It plays
  only on screen, and never for visitors who ask for less motion. Needs
  `ffmpeg`.
- **Images and speed**: the build writes each image's size into the page (so
  nothing jumps while it loads) and fetches the first image of a project
  first. App logos and `static/images/logo.png` and `contact.png` get a
  small WebP copy for display, made by the build (`STATIC_WEBP` in
  `scripts/build.py`); the PNG stays the picture shown when a page is
  shared. Supply both portraits in `static/images/`: `me.jpg` (224 px) for
  the CV and `me.webp` (64 px) for the header. Keep images at most about
  1400 px wide: the column is 800 px.
- **Show coloured source code**: a `code` section with an `.html` file made
  by `scripts/highlight_code.lua` (Neovim colours the file with tree-sitter,
  the way the editor shows it; the command is at the top of the script).
  Rerun it when the source changes: the build doesn't need Neovim.
- **Change the "New: ..." link of the header**: `latest` in
  `content/site.toml` (the folder name of a project).
- **Prepare a project that isn't ready**: add `draft = true` to its
  `project.toml`. The preview (`serve.py`) shows it with a "Draft" badge;
  CI and releases leave it out. Remove the line to publish it.
- **Change the colours or fonts**: `static/css/theme.css` only.

## Checks

`python scripts/check.py` (run by the preview, by CI on every push and before
every publish) fails if:

- an address of `scripts/frozen-urls.txt` is missing. The stores and other
  sites link to them: never remove a line, redirect instead
  (`content/redirects.toml`);
- a link between pages of the site leads nowhere;
- a page is missing in one language, or has no title;
- a page lacks what search engines need: a description, a canonical link,
  a sharing image, valid structured data, an entry in `sitemap.xml`.

## Publish

Pushing to `main` builds and checks the site (GitHub Actions, `ci.yml`) but
publishes nothing. To publish:

1. Bump `version` in `pyproject.toml` (e.g. `2.0.1`).
2. Move the `[Unreleased]` notes of `CHANGELOG.md` under `## [2.0.1] - <date>`.
3. Commit, then tag and push: `git tag v2.0.1 && git push origin main v2.0.1`.

`release.yml` then checks the tag matches `pyproject.toml` and has a
CHANGELOG section, builds, checks, publishes to GitHub Pages and creates the
GitHub release. The domain comes from `static/CNAME`.

## Rules of this project

1. Every address the site ever served keeps working (`scripts/frozen-urls.txt`).
2. Legal texts are never reworded by accident (`scripts/compare_live.py`).
3. Every change is built and checked before it goes online.
4. Simple over clever: no web framework, the code is commented.
5. Each text is written once; menus and languages are generated.
