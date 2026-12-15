#!/usr/bin/env python3
"""Compare the legal pages of the built site with the live site.

    python scripts/build.py && python scripts/compare_live.py

Rule 2: the legal text (privacy policies, terms, delete-account) must never
change by accident. For every legal page, this fetches the version online
(www.pierremollard.com) and compares it with the one in site/:
- the text, word for word (spaces and line breaks don't count, everything
  else does: letters, punctuation, quotes);
- the structure: headings, list items, table cells, in the same order;
- the links: same targets in the same places.

Prints "same" or the differences for each page, and exits with 1 if any
page differs. Run it before a release: a difference must be a change you
made on purpose. It reads the live site, so it needs internet.

    --base URL   compare with another copy of the site (default: live site)
"""

from __future__ import annotations

import argparse
import difflib
import re
import sys
import tomllib
import urllib.error
import urllib.request
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
CONTENT = ROOT / "content"

# tags that start a new block: each one is a marker in the comparison
STRUCTURE = {"h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "table", "tr", "th", "td", "blockquote", "hr", "pre"}
# tags that separate words without being compared (a paragraph inside a list
# item or not is the same text)
BREAKS = {"p", "br", "div"}
# tags without an end tag
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}


class ContentExtractor(HTMLParser):
    """The legal content of a page, as a list of comparable lines.

    Only what is inside the first element whose class contains `css_class`
    is read: the old site wrapped the markdown in <div class="prose ...">,
    the new one in <article class="doc">.
    """

    def __init__(self, css_class: str) -> None:
        super().__init__(convert_charrefs=True)  # &rsquo; -> ’ before comparing
        self.css_class = css_class
        self.depth = 0  # > 0 while inside the content element
        self.done = False
        self.lines: list[str] = []
        self.text: list[str] = []

    def flush(self) -> None:
        text = re.sub(r"\s+", " ", "".join(self.text)).strip()
        if text:
            self.lines.append(text)
        self.text = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if self.done:
            return
        if self.depth == 0:
            if self.css_class in (attrs.get("class") or "").split():
                self.depth = 1
            return
        if tag not in VOID:
            self.depth += 1
        if tag in STRUCTURE:
            self.flush()
            self.lines.append(f"<{tag}>")
        elif tag in BREAKS:
            self.text.append(" ")
        elif tag == "a":
            self.flush()
            self.lines.append(f"<a href={attrs.get('href')}>")
        elif tag == "img":
            self.lines.append(f"<img src={attrs.get('src')} alt={attrs.get('alt')}>")

    def handle_endtag(self, tag):
        if self.depth == 0 or self.done:
            return
        if tag not in VOID:
            self.depth -= 1
        if tag in STRUCTURE or tag == "a":
            self.flush()
            self.lines.append(f"</{tag}>")
        elif tag in BREAKS:
            self.text.append(" ")
        if self.depth == 0:
            self.flush()
            self.done = True

    def handle_data(self, data):
        if self.depth > 0 and not self.done:
            self.text.append(data)


def extract(html: str, css_class: str) -> list[str]:
    parser = ContentExtractor(css_class)
    parser.feed(html)
    parser.flush()
    return parser.lines


def legal_paths() -> list[str]:
    """Every legal page, in every language: /<project>/<document>/ and /fr/..."""
    with (CONTENT / "site.toml").open("rb") as f:
        languages = tomllib.load(f)["languages"]
    docs = sorted({(md.parent.name, md.name.split(".")[0]) for md in (CONTENT / "projects").glob("*/*.md")})
    paths = []
    for lang in languages:
        prefix = "" if lang == languages[0] else f"/{lang}"
        paths += [f"{prefix}/{project}/{doc}/" for project, doc in docs]
    return paths


def fetch(url: str) -> str:
    request = urllib.request.Request(url, headers={"User-Agent": "website-perso compare_live.py"})
    with urllib.request.urlopen(request, timeout=20) as response:
        return response.read().decode("utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description="Compare the legal pages with the live site.")
    parser.add_argument("--base", default="https://www.pierremollard.com")
    args = parser.parse_args()

    if not SITE.is_dir():
        print("no site/ folder: run python scripts/build.py first", file=sys.stderr)
        return 1

    different = 0
    for path in legal_paths():
        new_file = SITE / path.lstrip("/") / "index.html"
        if not new_file.exists():
            print(f"MISSING {path}: not in site/")
            different += 1
            continue
        new = extract(new_file.read_text(encoding="utf-8"), "doc")
        try:
            html = fetch(args.base + path)
        except urllib.error.URLError as e:
            print(f"ERROR   {path}: can't fetch {args.base + path} ({e})")
            different += 1
            continue
        # the new site online (class "doc"), or else the old Astro one ("prose")
        live = extract(html, "doc") or extract(html, "prose")
        if not live:
            print(f"ERROR   {path}: no legal content found online")
            different += 1
            continue
        if new == live:
            words = sum(len(line.split()) for line in new if not line.startswith("<"))
            print(f"same    {path} ({words} words)")
            continue
        different += 1
        print(f"DIFFERS {path}")
        for line in difflib.unified_diff(live, new, "online", "new", n=1, lineterm=""):
            print(f"    {line}")

    if different:
        print(f"\n{different} page(s) differ from {args.base}")
        return 1
    print(f"\nall legal pages identical to {args.base}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
