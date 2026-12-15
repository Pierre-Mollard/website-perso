#!/usr/bin/env python3
"""Build the website: content/ + templates/ + static/ -> site/.

    python3 scripts/serve.py     # build, check and preview (see that script)
    python scripts/build.py      # only build into site/ (what CI runs)
    python scripts/build.py --drafts   # also the projects marked draft = true

How it works, for someone new to websites:
- A website on GitHub Pages is just a folder of files. A URL like
  /check-it/privacy-policy/ is served from the file
  site/check-it/privacy-policy/index.html.
- This script writes that folder. It reads the content (markdown and .toml
  data files in content/), fills the HTML skeletons in templates/ with it
  (Jinja2: {{ value }} inserts a value, {% for %} / {% if %} repeat or hide
  parts), and copies static/ (CSS, JavaScript, images, CNAME...), the CSS
  and JavaScript minified (see minify_assets).
- Each page is written once per language: the first language of
  content/site.toml at the root (/...), the others under /<lang>/... .

Translations in the .toml files: a text that differs by language is written
{ en = "...", fr = "..." } where it is used; a text without that form is the
same in every language. A missing language stops the build.

The build stops with an error rather than producing a half-right site: a
translation missing, a legal document missing in one language, an unknown
template variable.

Drafts: a project with `draft = true` in its project.toml (or the CV, with
`draft = true` in content/cv.toml) is only built with --drafts, which the preview (serve.py) passes and CI doesn't. So a page can be
written and looked at locally long before it goes online.
"""

from __future__ import annotations

import argparse
import datetime
import re
import shutil
import sys
import tomllib
from dataclasses import dataclass, field
from pathlib import Path

import jinja2
import markdown
import rcssmin
import rjsmin
from markupsafe import Markup
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
CONTENT = ROOT / "content"
TEMPLATES = ROOT / "templates"
STATIC = ROOT / "static"
OUT = ROOT / "site"

# files of content/projects/<project>/ that are data, read by the build and
# not copied to site/ (images and others are, next to the page). An .html in content/ is a fragment
# included in a page (a "code" section), not a page of its own.
DATA_SUFFIXES = {".toml", ".md", ".html"}

# The stylesheets of static/css/, joined in this order into one file,
# site/css/style.css: one download instead of three before the page can be
# drawn. They stay separate here, to be read and edited.
CSS_FILES = ["theme.css", "site.css", "glitch.css"]
# The other files of static/css/ are published as they are, for the one page
# that loads them (cv.css: the CV page only).

# Small WebP copies for display, twice the size shown for sharp screens.
# The original stays for sharing and, for the portrait, the CV and print.
# A template asks for the copy with the webp filter:
# {{ "/images/logo.png" | webp }} -> /images/logo.webp
STATIC_WEBP = {"/images/logo.png": 64, "/images/contact.png": 512, "/images/me.jpg": 64}

# The JavaScript files whose `...` strings are GLSL shaders (programs for
# the graphics card): minify_assets takes their comments and indentation
# out too (the JavaScript minifier leaves strings as they are).
GLSL_FILES = ["js/city/shaders.js"]
LOGO_WEBP = 256  # the projects' logos: shown at 24 (menu), 96 (home) and 128 px (their page)


class BuildError(Exception):
    """A problem in the content: reported without a Python traceback."""


@dataclass
class Page:
    """One page to write, in one language.

    path: the URL without the language prefix, ending in "/" for a page
          (e.g. "/check-it/privacy-policy/"); the same in every language.
    """

    path: str
    lang: str
    template: str
    title: str  # the browser tab: keep it short
    context: dict = field(default_factory=dict)
    # for search engines and social networks (see templates/base.html):
    description: str = ""  # the text under the title in Google's results
    image: str = ""  # the picture when the page is shared (a site path)
    structured: dict | None = None  # what the page is about (schema.org JSON-LD)


@dataclass
class Project:
    """A project, of any kind: an app, a tool... (content/projects/<slug>/).

    Nothing here says which kind it is: what its folder has (a logo, a
    store address, legal documents...) decides what its page shows."""

    slug: str
    folder: Path
    base: str  # URL folder of its pages and files: "/check-it/", "/braille-snake/"
    data: dict  # its project.toml, translations not yet picked
    # its legal documents, if any: name ("privacy-policy") -> language -> file
    docs: dict[str, dict[str, Path]] = field(default_factory=dict)

    @property
    def name(self) -> str:
        return self.data["name"]

    @property
    def title(self) -> str:
        """Its name as its page writes it: title = ["led", "stripfx"], in two
        colours, is "ledstripfx"."""
        return "".join(self.data["title"])

    @property
    def page(self) -> str:
        """URL of its presentation page: its folder, unless `page` says else."""
        return self.data.get("page", self.base)

    def file_url(self, name: str) -> str:
        """URL of a file of the folder (an image...), the same in every language."""
        if not (self.folder / name).is_file():
            raise BuildError(f"{self.folder.relative_to(ROOT)}: no file {name}")
        return self.base + name

    def media(self, item: dict) -> dict:
        """One file of a "media" section, as the template shows it: an image,
        or a video (.mp4) with its poster (a still image, its first frame,
        shown until it plays and to visitors who ask for less motion).

        width and height are the file's size in pixels: written in the page,
        they let the browser keep its place before it arrives, so the text
        under it doesn't jump down when it does."""
        src = self.file_url(item["file"])
        poster = None
        if item["file"].endswith(".mp4"):
            if "poster" not in item:
                raise BuildError(f"{self.folder.relative_to(ROOT)}: {item['file']} needs a poster (see scripts/make_video.py)")
            poster = self.file_url(item["poster"])
        with Image.open(self.folder / (item["poster"] if poster else item["file"])) as image:
            width, height = image.size
        return {"src": src, "poster": poster, "width": width, "height": height}

    def fragment(self, name: str) -> Markup:
        """An HTML file of the folder, included as is in the page (the
        highlighted code of a "code" section, made by scripts/highlight_code.lua)."""
        path = self.folder / name
        if not path.is_file():
            raise BuildError(f"{self.folder.relative_to(ROOT)}: no file {name}")
        return Markup(path.read_text(encoding="utf-8"))


# ---------------------------------------------------------------- loading


def load_toml(path: Path) -> dict:
    try:
        with path.open("rb") as f:
            return tomllib.load(f)
    except FileNotFoundError as e:
        raise BuildError(f"missing {path.relative_to(ROOT)}") from e
    except tomllib.TOMLDecodeError as e:
        raise BuildError(f"{path.relative_to(ROOT)}: {e}") from e


def key_paths(table: dict, prefix: str = "") -> set[str]:
    """All keys of a nested table, as "section.key" strings."""
    keys = set()
    for k, v in table.items():
        if isinstance(v, dict):
            keys |= key_paths(v, f"{prefix}{k}.")
        else:
            keys.add(f"{prefix}{k}")
    return keys


def load_strings(languages: list[str]) -> dict[str, dict]:
    """content/strings.toml, checked: every language has the same keys."""
    strings = load_toml(CONTENT / "strings.toml")
    for lang in languages:
        if lang not in strings:
            raise BuildError(f"strings.toml: no [{lang}] section")
    reference = key_paths(strings[languages[0]])
    for lang in languages[1:]:
        keys = key_paths(strings[lang])
        if keys != reference:
            missing = sorted(reference - keys)
            extra = sorted(keys - reference)
            raise BuildError(
                f"strings.toml: [{lang}] differs from [{languages[0]}]"
                f" - missing: {missing or 'none'}, extra: {extra or 'none'}"
            )
    return strings


def localize(value, lang: str, languages: list[str], where: str):
    """The value in one language: every { en = ..., fr = ... } picked.

    Also checks every translation is complete, so a forgotten language is a
    build error and not a blank on the site.
    """
    if isinstance(value, dict):
        keys = set(value)
        if keys and keys <= set(languages):
            if keys != set(languages):
                missing = sorted(set(languages) - keys)
                raise BuildError(f"{where}: no {', '.join(missing)} translation")
            return value[lang]
        return {k: localize(v, lang, languages, f"{where}.{k}") for k, v in value.items()}
    if isinstance(value, list):
        return [localize(v, lang, languages, f"{where}[{i}]") for i, v in enumerate(value)]
    return value


def require(data: dict, keys: list[str], where: str) -> None:
    for key in keys:
        if key not in data:
            raise BuildError(f"{where}: missing '{key}'")


def load_docs(folder: Path, languages: list[str], doc_names: list[str]) -> dict[str, dict[str, Path]]:
    """A project's legal documents, its <document>.<lang>.md files, as
    { document: { language: file } }; empty for most projects."""
    rel = folder.relative_to(ROOT)
    docs: dict[str, dict[str, Path]] = {}
    for md in sorted(folder.glob("*.md")):
        # "privacy-policy.fr.md" -> ("privacy-policy", "fr")
        doc, _, lang = md.stem.rpartition(".")
        if lang not in languages or doc not in doc_names:
            raise BuildError(
                f"{rel}/{md.name}: expected <document>.<lang>.md with a"
                f" document of {doc_names} and a language of {languages}"
            )
        docs.setdefault(doc, {})[lang] = md
    for doc, files in docs.items():
        missing = [lang for lang in languages if lang not in files]
        if missing:
            raise BuildError(f"{rel}: {doc} has no version in {missing}")
    # in the order of [docs] in strings.toml (privacy, terms, delete)
    return {doc: docs[doc] for doc in doc_names if doc in docs}


# what a project's `status` may be; only "wip" is shown (a badge)
STATUSES = ("stable", "wip")


# how the home page may draw a family's projects
CARDS = ("logo", "text")


def load_categories() -> tuple[dict[str, dict], dict[str, dict]]:
    """content/categories.toml: the families (a drop-down list of the menu and
    a block of the home page each) and the categories, both in menu order."""
    where = "content/categories.toml"
    data = load_toml(CONTENT / "categories.toml")
    require(data, ["families", "categories"], where)
    families, categories = data["families"], data["categories"]
    for key, family in families.items():
        require(family, ["menu", "title", "cards"], f"{where} [families.{key}]")
        if family["cards"] not in CARDS:
            raise BuildError(f"{where} [families.{key}]: cards {family['cards']!r} is not one of {list(CARDS)}")
    for key, category in categories.items():
        require(category, ["family", "name"], f"{where} [categories.{key}]")
        if category["family"] not in families:
            raise BuildError(f"{where} [categories.{key}]: family {category['family']!r} is not one of {list(families)}")
    return families, categories


def load_projects(families: dict, categories: dict, languages: list[str], doc_names: list[str], drafts: bool) -> list[Project]:
    """content/projects/<slug>/: project.toml, its images, and its legal
    documents if it has some.

    A project's pages are at /<slug>/: its category is in the data, not in
    the URL, so moving a project to another category never breaks a link.
    Sorted like the menu: by family, by category, then by `order`.
    """
    projects = []
    for folder in sorted((CONTENT / "projects").glob("*/")):
        rel = folder.relative_to(ROOT)
        data = load_toml(folder / "project.toml")
        where = f"{rel}/project.toml"
        require(data, ["name", "category", "order", "accent", "subtitle", "tags"], where)
        if data["category"] not in categories:
            raise BuildError(f"{where}: category {data['category']!r} is not one of {list(categories)} (content/categories.toml)")
        # what the rest of its data calls for
        if families[categories[data["category"]]["family"]]["cards"] == "logo":
            require(data, ["logo", "summary"], f"{where} (its family's cards show them)")
        if "store_url" in data:
            require(data, ["store_category"], f"{where} (it has a store_url)")
        if "github" in data:
            require(data, ["language"], f"{where} (it has a github)")
        if data.setdefault("status", "stable") not in STATUSES:
            raise BuildError(f"{where}: status {data['status']!r} is not one of {list(STATUSES)}")
        data.setdefault("title", [data["name"]])
        data.setdefault("sections", [])
        project = Project(folder.name, folder, f"/{folder.name}/", data, load_docs(folder, languages, doc_names))
        if not project.page.startswith(project.base):
            raise BuildError(f"{where}: page {project.page!r} must start with {project.base!r}")
        if data.setdefault("draft", False) and not drafts:
            continue  # not online yet: only in the preview
        projects.append(project)
    order = [key for family in families for key, c in categories.items() if c["family"] == family]
    return sorted(projects, key=lambda p: (order.index(p.data["category"]), p.data["order"]))


def by_family(projects: list[Project], families: dict, categories: dict) -> list[tuple[str, dict, list]]:
    """The projects as the menu and the home page group them:
    [(family key, family, [(category key, category, [project, ...]), ...]), ...],
    without the empty categories and families."""
    out = []
    for key, family in families.items():
        groups = []
        for name, category in categories.items():
            members = [p for p in projects if p.data["category"] == name]
            if category["family"] == key and members:
                groups.append((name, category, members))
        if groups:
            out.append((key, family, groups))
    return out


def has_placeholder(value):
    """Whether any table of the parsed TOML, at any depth, says placeholder = true."""
    if isinstance(value, dict):
        return value.get("placeholder") is True or any(has_placeholder(v) for v in value.values())
    if isinstance(value, list):
        return any(has_placeholder(v) for v in value)
    return False


def load_cv(projects: list[Project], drafts: bool) -> dict | None:
    """content/cv.toml, or None while it is a draft and drafts aren't built.

    Two of its lists are made ready for the page: `jobs`, every role one
    after the other (cv_jobs), and `projects`, each with what its own
    folder of content/projects/ says (cv_projects): a project's name, page and tags are written once, in its folder; the CV
    only adds its own words for it."""
    data = load_toml(CONTENT / "cv.toml")
    if data.get("draft", False) and not drafts:
        return None
    # drafts and invented entries (cv.toml PLACEHOLDERS): never online
    if not data.get("draft", False) and has_placeholder(data):
        raise BuildError("content/cv.toml: placeholder entries are left (placeholder = true): replace or delete them before draft = false")
    require(data, ["title", "meta_description", "role", "city", "summary", "headings", "experience", "education", "skills", "projects", "languages", "colon"], "content/cv.toml")
    data["jobs"] = cv_jobs(data["experience"])
    data["stations"] = cv_stations(data["jobs"])
    data["most_used"] = cv_most_used(data["jobs"], data.get("most_used", []), datetime.date.today())
    data["projects"] = cv_projects(data["projects"], {p.slug: p for p in projects})
    cv_neon_more(data)
    return data


def cv_neon_more(cv: dict) -> None:
    """Night look: the words of the signs round each panel beyond its own:
    those of its themes (cv.toml [neon_themes]), each once. A job's and a
    project's go in its `neon_more`; the other sections' in the CV's
    `neon_more`, by name ([neon_scenes])."""
    themes = cv.get("neon_themes", {})

    def words(names: list[str], where: str) -> list[str]:
        for name in names:
            if name not in themes:
                raise BuildError(f"content/cv.toml {where}: {name!r} is not one of [neon_themes]: {sorted(themes)}")
        return list(dict.fromkeys(word for name in names for word in themes[name]))

    cv["neon_more"] = {key: words(names, f"[neon_scenes] {key}") for key, names in cv.get("neon_scenes", {}).items()}
    for i, job in enumerate(cv["jobs"]):
        job["neon_more"] = words(job.get("neon_themes", []), f"job {i + 1}")
    for project in cv["projects"]:
        project["neon_more"] = words(project.get("neon_themes", []), f"project {project['id']}")


def cv_jobs(experience: list[dict]) -> list[dict]:
    """The roles of cv.toml's experience, in order, each as a job: an entry
    with one role is one; a company where I had several (`roles`) gives
    each of them, with the company as its `employer` (its line above them
    on paper) and `first`, whether it is the first of them."""
    jobs = []
    for i, entry in enumerate(experience):
        where = f"content/cv.toml experience[{i}]"
        if "roles" not in entry:
            require(entry, ["role", "company", "dates", "points"], where)
            jobs.append(entry)
            continue
        require(entry, ["company", "dates"], where)
        employer = {key: entry[key] for key in ("company", "dates", "place") if key in entry}
        for k, role in enumerate(entry["roles"]):
            require(role, ["role", "company", "dates", "points"], f"{where}.roles[{k}]")
            jobs.append({**role, "employer": employer, "first": k == 0})
    return jobs


def cv_stations(jobs: list[dict]) -> list[dict]:
    """The places of the jobs, as the stations of a metro line (the night
    look's Experience box), newest first: each { place, jobs (the numbers
    of its jobs in the list, from 1), trips (the places its jobs went to
    from there: a job's `trips`), current (a job there goes on: its dates
    end in words, "2024 – present") }. A role of a company with several
    is at the company's place."""
    stations = []
    for n, job in enumerate(jobs, 1):
        place = job.get("place", job.get("employer", {}).get("place"))
        if place is None:
            continue
        station = next((st for st in stations if st["place"] == place), None)
        if station is None:
            station = {"place": place, "jobs": [], "trips": [], "current": False}
            stations.append(station)
        station["jobs"].append(n)
        station["trips"] += [t for t in job.get("trips", []) if t not in station["trips"]]
        dates = job["dates"]["en"] if isinstance(job["dates"], dict) else job["dates"]
        station["current"] = station["current"] or bool(ONGOING.search(dates))
    return stations


# how long a role lasted, from its dates (in English): "2022 · 10 months",
# "2022 – 2024" (whole years), "2024 – present" (to today)
MONTHS = re.compile(r"(\d+)\s*months?\b")
SPAN = re.compile(r"\b((?:19|20)\d\d)\s*[–-]\s*((?:19|20)\d\d)\b")


def role_years(dates: str, today: datetime.date) -> float:
    """A role's length in years, from its dates as cv.toml writes them
    (0: none found)."""
    if m := MONTHS.search(dates):
        return int(m.group(1)) / 12
    if m := SPAN.search(dates):
        return int(m.group(2)) - int(m.group(1))
    if ONGOING.search(dates):
        start = int(re.search(r"(?:19|20)\d\d", dates).group(0))
        return today.year + (today.month - 1) / 12 - start
    return 0


def cv_most_used(jobs: list[dict], picked: list, today: datetime.date) -> list[dict]:
    """The technologies cv.toml `most_used` picks, for the night look's
    Skills box, the longest practised first: each { item (as written),
    years (rounded to whole years, at least 1), share (of the longest: its
    bar) }. A name alone is one of the roles' stacks (in English): its
    time is the sum of the lengths of the roles whose stack has it; a
    { name, years } gives its years itself (one practised outside the
    roles' stacks: side projects, an OS in every job)."""
    total: dict[str, float] = {}
    items: dict[str, object] = {}
    for job in jobs:
        dates = job["dates"]["en"] if isinstance(job["dates"], dict) else job["dates"]
        length = role_years(dates, today)
        for item in job.get("stack", []):
            key = item["en"] if isinstance(item, dict) else item
            items.setdefault(key, item)
            total[key] = total.get(key, 0) + length
    rows = []
    for k, pick in enumerate(picked):
        if isinstance(pick, dict):
            require(pick, ["name", "years"], f"content/cv.toml most_used[{k}]")
            rows.append((pick["name"], float(pick["years"])))
        elif pick in total:
            rows.append((items[pick], total[pick]))
        else:
            raise BuildError(f"content/cv.toml most_used: {pick!r} is in no role's stack (give its years: {{ name, years }})")
    rows.sort(key=lambda row: -row[1])   # (ties: in the order picked)
    longest = max((years for _, years in rows), default=1) or 1
    return [{"item": item, "years": max(1, round(years)), "share": years / longest} for item, years in rows]


def film_frames(project: Project, per_frame: int, where: str):
    """The pictures a projector shows of an app (night CV): its screenshots,
    each picture "a|b|c", the URLs of those side by side in it. From the
    gallery of its page: its upright (phone) screenshots `per_frame` at a
    time (a last one with fewer is left out, unless it would be the only
    one), each wide one alone. A gallery with one list per language gives
    one list of pictures per language ({ en = [...], fr = [...] }, picked
    when the CV is put in the page's language)."""
    def frames(images: list[dict]) -> list[str]:
        tall, wide = [], []
        for image in images:
            m = project.media(image)
            (wide if m["width"] > m["height"] else tall).append(m["src"])
        groups = [tall[k:k + per_frame] for k in range(0, len(tall), per_frame)]
        if len(groups) > 1 and len(groups[-1]) < per_frame:
            groups.pop()
        return ["|".join(g) for g in groups] + wide

    found = [s for s in project.data.get("sections", []) if s.get("kind") == "gallery"]
    if not found:
        raise BuildError(f"{where}: {project.slug}'s page has no gallery of screenshots")
    images = found[0]["images"]
    if isinstance(images, dict):
        return {lang: frames(list_) for lang, list_ in images.items()}
    return frames(images)


def cv_projects(entries: list[dict], folders: dict[str, Project]) -> list[dict]:
    """cv.toml's projects, each with what its folder says, all the template
    needs: id (its panel is #cv-p-<id>), name, path (its page), tint (its
    colour), core_stack (the short list for the map and signs), stack
    (all the chips of its panel), features (its page's list of them, if any)."""
    out = []
    for i, entry in enumerate(entries):
        where = f"content/cv.toml projects[{i}]"
        require(entry, ["slug", "tags", "text"], where)
        if entry["slug"] not in folders:
            raise BuildError(f"{where}: {entry['slug']!r} is not a folder of content/projects/ (or it is a draft)")
        e = folders[entry["slug"]]
        core_stack = entry.get("stack", e.data.get("tags", []))
        # its colour: its page's (its card's may be too dark on the night)
        features = [s for s in e.data.get("sections", []) if s.get("kind") == "features"]
        out.append({**entry, "name": e.title, "path": e.page, "tint": e.data["accent"], "id": entry["slug"],
                    "core_stack": core_stack, "stack": core_stack + entry.get("keywords", []),
                    "features": features[0]["items"] if features else []})
    # its film (the projector across its panel, night): URLs of the site,
    # its folder's files after its page's path; each file must exist. An
    # app: `screenshots = n` instead, its screenshots in turns, n side by
    # side (film_frames), the first of them as its still
    for i, p in enumerate(out):
        film = p.get("film")
        if not film:
            continue
        where = f"content/cv.toml projects[{i}].film"
        e = folders[p["slug"]]
        if "screenshots" in film:
            frames = film_frames(e, film["screenshots"], where)
            if isinstance(frames, dict):
                p["film"] = {"still": {k: v[0] for k, v in frames.items()}, "frames": {k: v[1:] for k, v in frames.items()}}
            else:
                p["film"] = {"still": frames[0], "frames": frames[1:]}
            continue
        require(film, ["still"], where)
        urls = {}
        for key in ("still", "video"):
            if key not in film:
                continue
            name = film[key]
            if name.startswith("/"):
                urls[key], source = name, STATIC / name.lstrip("/")
            else:
                urls[key], source = e.base + name, e.folder / name
            if not source.is_file():
                raise BuildError(f"{where}: {source} does not exist")
        p["film"] = urls
    ids = [p["id"] for p in out]
    if len(set(ids)) != len(ids):
        raise BuildError("content/cv.toml: a project is there twice")
    return out


def check_slugs(projects: list[Project], languages: list[str]) -> None:
    """Projects, /contact/, /cv/, /fr/ and the folders of static/ all share
    the root of the site: two of them with the same name would overwrite
    each other."""
    taken = {name: "a language" for name in languages}
    taken["contact"] = "the contact page"
    taken["cv"] = "the CV page"
    taken.update({f.name: f"static/{f.name}" for f in STATIC.iterdir()})
    for entry in projects:
        if entry.slug in taken:
            raise BuildError(f"{entry.folder.relative_to(ROOT)}: the name {entry.slug!r} is already used by {taken[entry.slug]}")
        taken[entry.slug] = str(entry.folder.relative_to(ROOT))


# ---------------------------------------------------------------- markdown


MARKDOWN_EXTENSIONS = [
    "extra",  # tables, fenced code, footnotes, attributes...
    "sane_lists",  # lists behave as on GitHub
    "smarty",  # "quotes" -> “curly quotes”, -- -> –, ... -> …
    "pymdownx.magiclink",  # bare URLs and emails become links
]
MARKDOWN_CONFIG = {"pymdownx.magiclink": {"hide_protocol": False}}


def render_markdown(text: str) -> str:
    """Markdown to HTML, the way the old site (GitHub markdown) did."""
    md = markdown.Markdown(extensions=MARKDOWN_EXTENSIONS, extension_configs=MARKDOWN_CONFIG)
    return md.convert(text)


def markdown_inline(text: str) -> Markup:
    """A one-line markdown text (a caption, a list item) as HTML without the
    paragraph around it: "Recorded with `asciinema`" -> Recorded with <code>..."""
    html = render_markdown(text)
    return Markup(re.sub(r"^<p>(.*)</p>$", r"\1", html, flags=re.S))


# a span still going on: a year, a dash, then words ("2024 – present",
# "2024 – aujourd'hui"): the CV's current job
ONGOING = re.compile(r"\b(?:19|20)\d\d\s*[–-]\s*[^\W\d]")


# ---------------------------------------------------------------- pages


def project_structured(data: dict, url: str, image: str, author: dict) -> dict:
    """What a project is, for search engines (schema.org): an app if it is in
    a store, else source code if it is on GitHub, else just a work. `data`:
    its project.toml in the page's language; `url`, `image`: full addresses."""
    tags = ", ".join(dict.fromkeys(data["tags"] + data.get("keywords", [])))
    about = {"name": data["name"], "description": data.get("description", data["subtitle"]), "url": url, "author": author}
    if image:
        about["image"] = image
    if "store_url" in data:
        about |= {
            "@type": "MobileApplication",
            "operatingSystem": "Android",
            "applicationCategory": data["store_category"],
            "downloadUrl": data["store_url"],
            "offers": {"@type": "Offer", "price": "0", "priceCurrency": "EUR"},
        }
    elif "github" in data:
        about |= {"@type": "SoftwareSourceCode", "codeRepository": data["github"], "programmingLanguage": data["language"], "keywords": tags}
    else:
        about |= {"@type": "CreativeWork", "keywords": tags}
    # a "faq" section is also given to search engines as questions and
    # answers (schema.org FAQPage), next to the project
    faq = [item for s in data.get("sections", []) if s["kind"] == "faq" for item in s["items"]]
    if not faq:
        return {"@context": "https://schema.org", **about}
    return {"@context": "https://schema.org", "@graph": [
        about,
        {"@type": "FAQPage", "url": url, "mainEntity": [
            {"@type": "Question", "name": item["q"],
             "acceptedAnswer": {"@type": "Answer", "text": str(markdown_inline(item["a"]))}}
            for item in faq
        ]},
    ]}


def make_pages(site, languages, strings, projects, redirects, cv) -> list[Page]:
    default = languages[0]

    def address(path: str, lang: str) -> str:
        """The full address of a page: https://www.pierremollard.com/fr/..."""
        return site["url"] + ("" if lang == default else f"/{lang}") + path

    pages = []
    for lang in languages:
        t = strings[lang]

        def loc(value, where, lang=lang):
            return localize(value, lang, languages, where)

        home = loc(load_toml(CONTENT / "home.toml"), "content/home.toml")
        contact = loc(load_toml(CONTENT / "contact.toml"), "content/contact.toml")
        require(home, ["description", "job_title", "city"], "content/home.toml")
        require(contact, ["meta_description"], "content/contact.toml")

        # who the site is about, for search engines; the projects
        # point to it as their author
        person = {
            "@type": "Person",
            "@id": site["url"] + "/#person",
            "name": site["author"],
            "jobTitle": home["job_title"],
            "address": {"@type": "PostalAddress", "addressLocality": home["city"]},
            "url": address("/", lang),
            "sameAs": [link["url"] for link in contact["links"] if link["url"].startswith("https://")],
        }
        author = {"@id": person["@id"]}

        pages.append(
            Page("/", lang, "home.html", home["name"], {"home": home, "starfield": True, "wide": True},
                 description=home["description"],
                 structured={"@context": "https://schema.org", "@graph": [
                     person,
                     {"@type": "WebSite", "name": home["name"], "url": address("/", lang), "inLanguage": lang},
                 ]})
        )
        pages.append(
            Page("/contact/", lang, "contact.html", t["nav"]["contact"], {"contact": contact, "starfield": True},
                 description=contact["meta_description"],
                 structured={"@context": "https://schema.org", "@type": "ContactPage",
                             "url": address("/contact/", lang), "about": person})
        )
        if cv:
            # every text of it in the page's language, the projects' too
            # (load_cv copied what the template needs from their folders)
            data = loc(cv, "content/cv.toml")
            pages.append(
                Page("/cv/", lang, "cv.html", f"{data['title']} · {site['author']}", {"cv": data, "contact": contact},
                     description=data["meta_description"],
                     structured={"@context": "https://schema.org", "@type": "ProfilePage",
                                 "url": address("/cv/", lang), "mainEntity": person})
            )
        for project in projects:
            data = loc(project.data, f"content/projects/{project.slug}/project.toml")
            tabs = project_tabs(project)
            logo = project.file_url(data["logo"]) if "logo" in data else ""
            # for search engines, all optional: seo_title (the browser tab and
            # Google's blue link, the name otherwise), seo_description (the
            # text under it; the subtitle otherwise, with the summary if any)
            description = data["subtitle"]
            if "summary" in data:
                description = f"{description}. {data['summary']}"
            pages.append(
                Page(project.page, lang, "project.html", data.get("seo_title", project.name),
                     # (the stars: not behind tabs, whose other pages are long texts)
                     {"project": project, "data": data, "tabs": tabs, "starfield": not tabs},
                     description=data.get("seo_description", description),
                     image=logo,
                     structured=project_structured(data, address(project.page, lang), site["url"] + logo if logo else "", author))
            )
            for doc, files in project.docs.items():
                html = render_markdown(files[lang].read_text(encoding="utf-8"))
                pages.append(
                    Page(
                        f"{project.base}{doc}/",
                        lang,
                        "doc.html",
                        f"{t['docs'][doc]} · {project.name}",
                        {"project": project, "doc": doc, "html": html, "tabs": tabs},
                        description=t["doc_description"].format(doc=t["docs"][doc], app=project.name),
                        image=logo,
                    )
                )
        for old, new in redirects.items():
            if old == "as_written":
                continue
            pages.append(Page(old, lang, "redirect.html", new, {"target": new}))
    # (redirects.toml [as_written]: once, in the default language, its path
    # as it is, no language prefix)
    for old, new in redirects.get("as_written", {}).items():
        pages.append(Page(old, default, "redirect.html", new, {"target": new}))
    return pages


def make_sitemap(site, languages, pages: list[Page]) -> str:
    """sitemap.xml: every real page (not the redirects), each with the
    address of its other language versions, so search engines find them all
    and know they are translations of each other."""
    default = languages[0]

    def address(path, lang):
        return site["url"] + ("" if lang == default else f"/{lang}") + path

    paths = list(dict.fromkeys(p.path for p in pages if p.template != "redirect.html"))
    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"',
        '        xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ]
    for path in paths:
        for lang in languages:
            lines.append("  <url>")
            lines.append(f"    <loc>{address(path, lang)}</loc>")
            for other in languages:
                lines.append(f'    <xhtml:link rel="alternate" hreflang="{other}" href="{address(path, other)}"/>')
            lines.append(f'    <xhtml:link rel="alternate" hreflang="x-default" href="{address(path, default)}"/>')
            lines.append("  </url>")
    lines.append("</urlset>")
    return "\n".join(lines) + "\n"


def project_tabs(project: Project) -> list[dict] | None:
    """The tabs above a project's pages: its presentation and its legal
    documents. None without documents: one page needs no tabs.
    Labels are string keys ("docs.privacy-policy"), translated by the template."""
    if not project.docs:
        return None
    tabs = [{"key": "nav.presentation", "path": project.page}]
    return tabs + [{"key": f"docs.{doc}", "path": f"{project.base}{doc}/"} for doc in project.docs]


def make_nav(projects: list[Project], families: dict, categories: dict, cv: dict | None, strings: dict) -> list[dict]:
    """The main menu: a drop-down list per family of projects ("Apps",
    "Open source"), then a plain link to the CV (an entry with a `path` and no
    `groups`), left out while the CV is a draft and drafts aren't built.

    Each list has groups, one per category, with its name as a title if there
    are several, of entries: `label` (a name, the same in every language),
    `path` (its page), `section` (the URL folder that marks the list as the
    one the visitor is in), `logo` (or None), `status` and `draft` (its badge).
    Labels and titles are { en, fr } tables, translated by the template, so
    the menu is written once for every language.
    """
    nav = []
    for _, family, groups in by_family(projects, families, categories):
        nav.append({"label": family["menu"], "groups": [
            {"title": category["name"] if len(groups) > 1 else None, "items": [
                {"label": p.name, "path": p.page, "section": p.base, "status": p.data["status"], "draft": p.data["draft"],
                 "logo": p.file_url(p.data["logo"]) if "logo" in p.data else None}
                for p in members
            ]}
            for _, category, members in groups
        ]})
    if cv:
        nav.append({"label": {lang: t["nav"]["cv"] for lang, t in strings.items()}, "path": "/cv/"})
    return nav


def find_latest(site: dict, projects: list[Project]) -> dict | None:
    """site.toml's `latest`: the project shown on the right of the header
    ("New: maxicom"), with its page and its own colour."""
    slug = site.get("latest")
    if not slug:
        return None
    for p in projects:
        if p.slug == slug:
            return {"label": p.name, "path": p.page, "color": p.data["accent"]}
    raise BuildError(f"content/site.toml: latest = {slug!r} is not a project (or it is a draft)")


def check_paths(pages: list[Page]) -> None:
    seen = set()
    for page in pages:
        if not (page.path.startswith("/") and page.path.endswith("/")):
            raise BuildError(f"page path {page.path!r} must start and end with /")
        if (page.lang, page.path) in seen:
            raise BuildError(f"two pages for {page.path} in {page.lang}")
        seen.add((page.lang, page.path))


def copy_files(projects: list[Project], out: Path) -> None:
    """The images (and any other non-data file) of each project, next to
    its pages: content/projects/check-it/logo.png -> site/check-it/logo.png."""
    for project in projects:
        for f in project.folder.iterdir():
            if f.is_file() and f.suffix not in DATA_SUFFIXES:
                target = out / project.base.strip("/") / f.name
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(f, target)


def make_webp(source: Path, target: Path, width: int, url: str, made: set[str]) -> None:
    """A small WebP copy of an image (see STATIC_WEBP), `width` pixels wide;
    its URL joins `made`, the copies the webp filter may give out."""
    with Image.open(source) as image:
        height = round(image.height * width / image.width)
        image.resize((width, height), Image.LANCZOS).save(target, quality=85, method=6)
    made.add(url)


def join_css(out: Path) -> None:
    """static/css/*.css (CSS_FILES) -> site/css/style.css, one file."""
    parts = []
    for name in CSS_FILES:
        parts.append(f"/* ---------------- {name} ---------------- */\n")
        parts.append((STATIC / "css" / name).read_text(encoding="utf-8"))
        (out / "css" / name).unlink()  # only the joined file is published
    (out / "css" / "style.css").write_text("\n".join(parts), encoding="utf-8")


def minify_glsl(source: str) -> str:
    """The GLSL in the `...` strings of a JavaScript file, without its //
    comments, indentation and empty lines. The line breaks stay: a
    #define or #version line must stand on a line of its own."""

    def strip(match: re.Match) -> str:
        lines = []
        for line in match.group(1).split("\n"):
            line = re.sub(r"//.*$", "", line).strip()
            if line:
                lines.append(re.sub(r"\s+", " ", line))
        return "`" + "\n".join(lines) + "\n`"

    return re.sub(r"`([^`]*)`", strip, source)


def minify_assets(out: Path) -> None:
    """Every .js and .css file of site/, minified: comments, indentation and
    line breaks left out, the code itself unchanged (rjsmin and rcssmin
    only remove what the browser ignores). About 40% less to download
    (the CV page: 165 KB to 117 KB). The commented sources stay in static/."""
    for path in sorted(out.rglob("*")):
        if path.suffix == ".js":
            text = path.read_text(encoding="utf-8")
            if path.relative_to(out).as_posix() in GLSL_FILES:
                text = minify_glsl(text)
            path.write_text(rjsmin.jsmin(text), encoding="utf-8")
        elif path.suffix == ".css":
            path.write_text(rcssmin.cssmin(path.read_text(encoding="utf-8")), encoding="utf-8")


# ---------------------------------------------------------------- writing


def main() -> int:
    parser = argparse.ArgumentParser(description="Build the website into site/.")
    parser.add_argument("--drafts", action="store_true", help="also build the projects (and the CV) marked draft = true (preview only)")
    args = parser.parse_args()

    try:
        site = load_toml(CONTENT / "site.toml")
        languages = site["languages"]
        default = languages[0]
        strings = load_strings(languages)
        families, categories = load_categories()
        projects = load_projects(families, categories, languages, list(strings[default]["docs"]), args.drafts)
        check_slugs(projects, languages)
        latest = find_latest(site, projects)
        cv = load_cv(projects, args.drafts)
        redirects = load_toml(CONTENT / "redirects.toml")
        pages = make_pages(site, languages, strings, projects, redirects, cv)
        check_paths(pages)
    except BuildError as e:
        print(f"build failed: {e}", file=sys.stderr)
        return 1

    def prefix(lang: str) -> str:
        return "" if lang == default else f"/{lang}"

    env = jinja2.Environment(
        loader=jinja2.FileSystemLoader(TEMPLATES),
        autoescape=True,  # text is escaped, so a "<" in content can't break the HTML
        undefined=jinja2.StrictUndefined,  # an unknown {{ name }} is an error, not blank
        trim_blocks=True,
        lstrip_blocks=True,
    )
    env.filters["md"] = markdown_inline
    webp_made: set[str] = set()  # the URLs of the WebP copies (make_webp)

    def webp(url: str) -> str:
        """The URL of the small WebP copy of an image (STATIC_WEBP, the projects' logos)."""
        small = url.rsplit(".", 1)[0] + ".webp"
        if small not in webp_made:
            raise BuildError(f"{url}: no WebP copy is made of it (STATIC_WEBP in build.py)")
        return small

    env.filters["webp"] = webp
    env.globals.update(
        site=site,
        languages=languages,
        default_lang=default,
        nav=make_nav(projects, families, categories, cv, strings),
        latest=latest,  # the "New: ..." link of the header, or None
        projects=projects,
        year=datetime.date.today().year,
        starfield=False,  # the animated background, on the pages that ask for it
        tabs=None,  # the tabs above a project's pages, if it has legal documents
        wide=False,  # a wider page (the home page)
    )

    # The site is written into a new folder (.site.tmp/), then swapped with
    # site/ at the end: a removed page doesn't linger, and a preview or a
    # check running meanwhile always sees a complete site, never half of one.
    out = OUT.with_name(f".{OUT.name}.tmp")
    if out.exists():
        shutil.rmtree(out)
    shutil.copytree(STATIC, out)
    copy_files(projects, out)
    join_css(out)
    minify_assets(out)
    for url, width in STATIC_WEBP.items():
        small = url.rsplit(".", 1)[0] + ".webp"
        make_webp(STATIC / url.lstrip("/"), out / small.lstrip("/"), width, small, webp_made)
    for project in projects:
        if "logo" in project.data:
            logo = project.data["logo"]
            small = logo.rsplit(".", 1)[0] + ".webp"
            make_webp(project.folder / logo, out / project.slug / small, LOGO_WEBP, project.base + small, webp_made)

    def render(template: str, page: Page, **context) -> str:
        t = strings[page.lang]

        def tr(key: str) -> str:
            """A string by its "section.key" name, e.g. tr("nav.home")."""
            value = t
            for part in key.split("."):
                value = value[part]
            return value

        def url(path: str, lang: str = page.lang) -> str:
            """A site path in a language: url("/contact/") -> "/fr/contact/"."""
            return prefix(lang) + path

        def home_families():
            """The families with their projects (by_family), texts in the
            page's language, for the home page's blocks of cards."""
            def loc(value, where):
                return localize(value, page.lang, languages, where)

            return [
                {"key": key, "title": loc(family["title"], key), "cards": family["cards"], "groups": [
                    {"key": name, "name": loc(category["name"], name), "members": [(p, loc(p.data, p.slug)) for p in members]}
                    for name, category, members in groups
                ]}
                for key, family, groups in by_family(projects, families, categories)
            ]

        def text(value):
            """A { en, fr } table in the page's language; a plain text as is."""
            return localize(value, page.lang, languages, "text")

        return env.get_template(template).render(
            page=page, lang=page.lang, t=t, tr=tr, url=url, text=text,
            home_families=home_families, **context
        )

    try:
        for page in pages:
            html = render(page.template, page, **page.context)
            target = out / (prefix(page.lang) + page.path).lstrip("/") / "index.html"
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(html, encoding="utf-8")
        # the page GitHub Pages shows for any unknown address: one file for
        # every language, so it carries both
        not_found = Page("/404.html", default, "404.html", "404")
        (out / "404.html").write_text(render("404.html", not_found, all_strings=strings), encoding="utf-8")
        # for search engines: the list of pages, and where to find it
        (out / "sitemap.xml").write_text(make_sitemap(site, languages, pages), encoding="utf-8")
        (out / "robots.txt").write_text(
            f"# Every page may be indexed; the list of pages:\nUser-agent: *\nAllow: /\n\nSitemap: {site['url']}/sitemap.xml\n",
            encoding="utf-8",
        )
    except BuildError as e:
        print(f"build failed: {e}", file=sys.stderr)
        shutil.rmtree(out)
        return 1

    old = OUT.with_name(f".{OUT.name}.old")
    if OUT.exists():
        OUT.rename(old)
    out.rename(OUT)
    if old.exists():
        shutil.rmtree(old)

    count = len(pages) // len(languages)
    print(f"built {len(pages) + 1} pages ({count} in each of {', '.join(languages)}, and 404.html) into {OUT.name}/")
    return 0


if __name__ == "__main__":
    sys.exit(main())
