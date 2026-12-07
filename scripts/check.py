#!/usr/bin/env python3
"""Check the built site (site/) before it goes live.

    python scripts/build.py && python scripts/check.py

Run by CI on every push and before every publish. Exits with 1 and lists
every problem if a check fails:

- frozen URLs: every line of scripts/frozen-urls.txt exists in site/ (rule 1: app
  stores and other sites link to these, they must never break);
- internal links: every link, image, script and redirect between pages of the
  site points to a file that exists (links to other websites are not fetched);
- languages: every page exists in every language, and declares the right one
  (<html lang="...">) so browsers and screen readers read it correctly;
- titles: every page has a <title> (the browser tab, search results).
"""

from __future__ import annotations

import sys
import tomllib
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urljoin, urlsplit

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"

# links that are not files of the site
SKIPPED_SCHEMES = ("mailto:", "tel:", "data:", "javascript:")


class PageParser(HTMLParser):
    """Collects what the checks need from one HTML page."""

    def __init__(self) -> None:
        super().__init__()
        self.links: list[str] = []
        self.lang: str | None = None
        self.title = ""
        self._in_title = False

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "html":
            self.lang = attrs.get("lang")
        if tag == "title":
            self._in_title = True
        for name in ("href", "src"):
            if attrs.get(name):
                self.links.append(attrs[name])
        # <meta http-equiv="refresh" content="0; url=/new/">: a redirect
        if tag == "meta" and (attrs.get("http-equiv") or "").lower() == "refresh":
            _, _, target = (attrs.get("content") or "").partition("url=")
            if target:
                self.links.append(target.strip())

    def handle_endtag(self, tag):
        if tag == "title":
            self._in_title = False

    def handle_data(self, data):
        if self._in_title:
            self.title += data


def page_url(file: Path) -> str:
    """site/fr/contact/index.html -> /fr/contact/"""
    url = "/" + file.relative_to(SITE).as_posix()
    return url.removesuffix("index.html")


def exists(url: str, files: set[str]) -> bool:
    """Whether GitHub Pages would serve this path from the site's files."""
    if url.endswith("/"):
        return url + "index.html" in files
    # /contact (no final /) is redirected by GitHub Pages to /contact/
    return url in files or url + "/index.html" in files


def main() -> int:
    if not SITE.is_dir():
        print("no site/ folder: run python scripts/build.py first", file=sys.stderr)
        return 1

    with (ROOT / "content" / "site.toml").open("rb") as f:
        config = tomllib.load(f)
    languages = config["languages"]
    default = languages[0]
    # links written with the full address (https://www.pierremollard.com/...)
    # are checked like the others
    own_host = urlsplit(config["url"]).netloc

    files = {"/" + p.relative_to(SITE).as_posix() for p in SITE.rglob("*") if p.is_file()}
    pages = sorted(p for p in SITE.rglob("*.html"))
    errors: dict[str, list[str]] = {
        "frozen URLs": [],
        "internal links": [],
        "languages": [],
        "titles": [],
    }

    # frozen URLs
    frozen = [
        line.strip()
        for line in (ROOT / "scripts" / "frozen-urls.txt").read_text(encoding="utf-8").splitlines()
        if line.strip() and not line.startswith("#")
    ]
    for url in frozen:
        if not exists(url, files):
            errors["frozen URLs"].append(f"{url} is missing")

    for file in pages:
        url = page_url(file)
        parser = PageParser()
        parser.feed(file.read_text(encoding="utf-8"))

        # internal links (each broken link reported once per page)
        for link in dict.fromkeys(parser.links):
            if link.startswith("#") or link.startswith(SKIPPED_SCHEMES):
                continue
            target = urlsplit(urljoin(url, link))
            if target.netloc and target.netloc != own_host:
                continue  # another website: not checked
            if not exists(unquote(target.path), files):
                errors["internal links"].append(f"{url} links to {link}, which doesn't exist")

        # languages: /fr/... is French, the rest is the default language
        first = url.split("/")[1]
        lang = first if first in languages[1:] else default
        if parser.lang != lang:
            errors["languages"].append(f"{url} says lang={parser.lang!r}, expected {lang!r}")
        path = url.removeprefix(f"/{lang}") if lang != default else url
        # a page (.../index.html) exists in every language; a single file
        # like 404.html (one for the whole site) doesn't
        others = languages if url.endswith("/") else []
        for other in others:
            if other == lang:
                continue
            other_url = path if other == default else f"/{other}{path}"
            if not exists(other_url, files):
                errors["languages"].append(f"{url} has no {other} version ({other_url})")

        # titles
        if not parser.title.strip():
            errors["titles"].append(f"{url} has no <title>")

    failed = False
    for check, problems in errors.items():
        if problems:
            failed = True
            print(f"FAIL {check}: {len(problems)} problem(s)")
            for problem in problems:
                print(f"  - {problem}")
        else:
            print(f"ok   {check}")
    print(f"checked {len(pages)} pages, {len(files)} files, {len(frozen)} frozen URLs")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
