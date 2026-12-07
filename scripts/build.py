#!/usr/bin/env python3
"""Build the website: content/ + templates/ + static/ -> site/.

    python3 scripts/serve.py     # build, check and preview (see that script)
    python scripts/build.py      # only build into site/ (what CI runs)

How it works, for someone new to websites:
- A website on GitHub Pages is just a folder of files. A URL like
  /check-it/privacy-policy/ is served from the file
  site/check-it/privacy-policy/index.html.
- This script writes that folder. It reads the content (markdown and .toml
  data files in content/), fills the HTML skeletons in templates/ with it
  (Jinja2: {{ value }} inserts a value, {% for %} / {% if %} repeat or hide
  parts), and copies static/ (CSS, JavaScript, images, CNAME...) unchanged.
- Each page is written once per language: the first language of
  content/site.toml at the root (/...), the others under /<lang>/... .

Translations in the .toml files: a text that differs by language is written
{ en = "...", fr = "..." } where it is used; a text without that form is the
same in every language. A missing language stops the build.

The build stops with an error rather than producing a half-right site: a
translation missing, a legal document missing in one language, an unknown
template variable.
"""

from __future__ import annotations

import datetime
import re
import shutil
import sys
import tomllib
from dataclasses import dataclass, field
from pathlib import Path

import jinja2
import markdown
from markupsafe import Markup

ROOT = Path(__file__).resolve().parent.parent
CONTENT = ROOT / "content"
TEMPLATES = ROOT / "templates"
STATIC = ROOT / "static"
OUT = ROOT / "site"

# files of content/apps/<app>/ and content/projects/<project>/ that are data,
# not files to publish (images and others are copied next to the page)
DATA_SUFFIXES = {".toml", ".md"}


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
class Entry:
    """An app (content/apps/<slug>/) or a project (content/projects/<slug>/)."""

    slug: str
    folder: Path
    base: str  # URL folder of its pages and files: "/check-it/", "/others/braille-snake/"
    data: dict  # its .toml file, translations not yet picked
    # legal documents (apps only): name ("privacy-policy") -> language -> file
    docs: dict[str, dict[str, Path]] = field(default_factory=dict)

    @property
    def name(self) -> str:
        return self.data["name"]

    def file_url(self, name: str) -> str:
        """URL of a file of the folder (an image...), the same in every language."""
        if not (self.folder / name).is_file():
            raise BuildError(f"{self.folder.relative_to(ROOT)}: no file {name}")
        return self.base + name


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


def load_apps(languages: list[str], doc_names: list[str]) -> list[Entry]:
    """content/apps/<slug>/: app.toml, <document>.<lang>.md files, images."""
    apps = []
    for folder in sorted((CONTENT / "apps").glob("*/")):
        rel = folder.relative_to(ROOT)
        data = load_toml(folder / "app.toml")
        require(data, ["name", "order", "logo", "category", "store_url", "subtitle", "description", "summary"], f"{rel}/app.toml")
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
        # documents in the order of [docs] in strings.toml (privacy, terms, delete)
        docs = {doc: docs[doc] for doc in doc_names if doc in docs}
        apps.append(Entry(folder.name, folder, f"/{folder.name}/", data, docs))
    return sorted(apps, key=lambda app: app.data["order"])


def load_projects() -> list[Entry]:
    """content/projects/<slug>/: project.toml and its images."""
    projects = []
    for folder in sorted((CONTENT / "projects").glob("*/")):
        rel = folder.relative_to(ROOT)
        data = load_toml(folder / "project.toml")
        require(data, ["name", "title", "order", "language", "github", "accent", "subtitle"], f"{rel}/project.toml")
        projects.append(Entry(folder.name, folder, f"/others/{folder.name}/", data))
    return sorted(projects, key=lambda project: project.data["order"])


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


# ---------------------------------------------------------------- pages


def make_pages(site, languages, strings, apps, projects, redirects) -> list[Page]:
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

        # who the site is about, for search engines; the apps and projects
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
            Page("/", lang, "home.html", home["name"], {"home": home, "starfield": True},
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
        for app in apps:
            data = loc(app.data, f"content/apps/{app.slug}/app.toml")
            path = f"{app.base}{app.slug}/"
            logo = app.file_url(data["logo"])
            pages.append(
                Page(path, lang, "app.html", app.name, {"app": app, "data": data},
                     description=f"{data['subtitle']}. {data['summary']}",
                     image=logo,
                     structured={
                         "@context": "https://schema.org",
                         "@type": "MobileApplication",
                         "name": app.name,
                         "description": data["description"],
                         "url": address(path, lang),
                         "image": site["url"] + logo,
                         "operatingSystem": "Android",
                         "applicationCategory": data["category"],
                         "downloadUrl": data["store_url"],
                         "offers": {"@type": "Offer", "price": "0", "priceCurrency": "EUR"},
                         "author": author,
                     })
            )
            for doc, files in app.docs.items():
                html = render_markdown(files[lang].read_text(encoding="utf-8"))
                pages.append(
                    Page(
                        f"{app.base}{doc}/",
                        lang,
                        "doc.html",
                        f"{t['docs'][doc]} · {app.name}",
                        {"app": app, "doc": doc, "html": html},
                        description=t["doc_description"].format(doc=t["docs"][doc], app=app.name),
                        image=logo,
                    )
                )
        for project in projects:
            data = loc(project.data, f"content/projects/{project.slug}/project.toml")
            pages.append(
                Page(project.base, lang, "project.html", project.name,
                     {"project": project, "data": data, "starfield": True},
                     description=data["subtitle"],
                     structured={
                         "@context": "https://schema.org",
                         "@type": "SoftwareSourceCode",
                         "name": project.name,
                         "description": data["subtitle"],
                         "url": address(project.base, lang),
                         "codeRepository": data["github"],
                         "programmingLanguage": data["language"],
                         "author": author,
                     })
            )
        for old, new in redirects.items():
            pages.append(Page(old, lang, "redirect.html", new, {"target": new}))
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


def make_nav(apps: list[Entry], projects: list[Entry]) -> list[dict]:
    """The main menu: the apps, then "Others" for the projects.

    Labels are either names (the same in every language) or string keys
    ("nav.others"), translated by the template, so the menu is written once.
    `section`: the URL folder that marks the entry as current.
    `children`: the app's own menu (presentation and legal documents).
    """
    nav = []
    for app in apps:
        children = [{"key": "nav.presentation", "path": f"{app.base}{app.slug}/"}]
        children += [{"key": f"docs.{doc}", "path": f"{app.base}{doc}/"} for doc in app.docs]
        nav.append({"label": app.name, "path": f"{app.base}{app.slug}/", "section": app.base, "children": children})
    if projects:
        nav.append(
            {
                "key": "nav.others",
                "path": projects[0].base,
                "section": "/others/",
                "children": [{"label": p.name, "path": p.base} for p in projects],
            }
        )
    return nav


def check_paths(pages: list[Page]) -> None:
    seen = set()
    for page in pages:
        if not (page.path.startswith("/") and page.path.endswith("/")):
            raise BuildError(f"page path {page.path!r} must start and end with /")
        if (page.lang, page.path) in seen:
            raise BuildError(f"two pages for {page.path} in {page.lang}")
        seen.add((page.lang, page.path))


def copy_files(entries: list[Entry], out: Path) -> None:
    """The images (and any other non-data file) of each app and project, next
    to its pages: content/apps/check-it/logo.png -> site/check-it/logo.png."""
    for entry in entries:
        for f in entry.folder.iterdir():
            if f.is_file() and f.suffix not in DATA_SUFFIXES:
                target = out / entry.base.strip("/") / f.name
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(f, target)


# ---------------------------------------------------------------- writing


def main() -> int:
    try:
        site = load_toml(CONTENT / "site.toml")
        languages = site["languages"]
        default = languages[0]
        strings = load_strings(languages)
        apps = load_apps(languages, list(strings[default]["docs"]))
        projects = load_projects()
        redirects = load_toml(CONTENT / "redirects.toml")
        pages = make_pages(site, languages, strings, apps, projects, redirects)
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
    env.globals.update(
        site=site,
        languages=languages,
        default_lang=default,
        nav=make_nav(apps, projects),
        apps=apps,
        projects=projects,
        year=datetime.date.today().year,
        starfield=False,  # the animated background, on the pages that ask for it
    )

    # The site is written into a new folder (.site.tmp/), then swapped with
    # site/ at the end: a removed page doesn't linger, and a preview or a
    # check running meanwhile always sees a complete site, never half of one.
    out = OUT.with_name(f".{OUT.name}.tmp")
    if out.exists():
        shutil.rmtree(out)
    shutil.copytree(STATIC, out)
    copy_files(apps + projects, out)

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

        def localized_apps():
            """The apps with their texts in the page's language (home cards)."""
            return [(app, localize(app.data, page.lang, languages, app.slug)) for app in apps]

        return env.get_template(template).render(
            page=page, lang=page.lang, t=t, tr=tr, url=url, localized_apps=localized_apps, **context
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
