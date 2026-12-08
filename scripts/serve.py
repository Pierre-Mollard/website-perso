#!/usr/bin/env python3
"""Preview the site locally, rebuilt and checked on every change.

    python3 scripts/serve.py              # then open http://localhost:8000
    python3 scripts/serve.py --port 8080
    python3 scripts/serve.py --host 0.0.0.0   # reachable from other devices

What it does:
1. The first time, it creates .venv/ (a Python environment private to this
   project) and installs scripts/requirements.txt in it; again whenever
   that file changes. Then it runs itself inside .venv/, so it works
   with any python3, no "activate" needed.
2. It builds the site with the drafts (scripts/build.py --drafts), runs the
   checks (scripts/check.py)
   and serves site/ the way GitHub Pages does: /contact is redirected to
   /contact/, a missing page answers 404.
3. It watches content/, templates/, static/, scripts/ and pyproject.toml:
   a saved change rebuilds and rechecks the site. Refresh the browser to see
   it. A failed build or check is printed here; the server keeps running.

Stop with Ctrl+C.
"""

from __future__ import annotations

import argparse
import functools
import http.server
import os
import subprocess
import sys
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VENV = ROOT / ".venv"
VENV_PYTHON = VENV / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
REQUIREMENTS = ROOT / "scripts" / "requirements.txt"
# a copy of scripts/requirements.txt as last installed: a difference means reinstall
INSTALLED = VENV / "installed-requirements.txt"
SITE = ROOT / "site"
WATCHED = ["content", "templates", "static", "scripts", "pyproject.toml"]


# ---------------------------------------------------------------- 1. environment


def ensure_venv() -> None:
    """Create or update .venv/, then rerun this script inside it."""
    if Path(sys.prefix).resolve() == VENV.resolve():
        return  # already running inside .venv/
    if not VENV_PYTHON.exists():
        print("creating .venv/ ...")
        subprocess.run([sys.executable, "-m", "venv", str(VENV)], check=True)
    wanted = REQUIREMENTS.read_text(encoding="utf-8")
    if not INSTALLED.exists() or INSTALLED.read_text(encoding="utf-8") != wanted:
        print("installing scripts/requirements.txt into .venv/ ...")
        subprocess.run(
            [str(VENV_PYTHON), "-m", "pip", "install", "--quiet", "-r", str(REQUIREMENTS)],
            check=True,
        )
        INSTALLED.write_text(wanted, encoding="utf-8")
    # replace this process by the same script run with .venv's python
    # (-u: print messages at once, even when the output goes to a file)
    os.execv(str(VENV_PYTHON), [str(VENV_PYTHON), "-u", __file__, *sys.argv[1:]])


# ---------------------------------------------------------------- 2. build + serve


def build_and_check() -> None:
    """Run build.py then check.py, as CI does, and print the outcome."""
    print(f"\n--- {time.strftime('%H:%M:%S')} build")
    # --drafts: the projects marked draft = true show here, never online
    built = subprocess.run([sys.executable, str(ROOT / "scripts" / "build.py"), "--drafts"], cwd=ROOT)
    if built.returncode != 0:
        print("--- build FAILED (see above): fix it and save, it rebuilds")
        return
    checked = subprocess.run([sys.executable, str(ROOT / "scripts" / "check.py")], cwd=ROOT)
    print("--- checks passed" if checked.returncode == 0 else "--- checks FAILED (see above): CI would refuse this")


class Handler(http.server.SimpleHTTPRequestHandler):
    """Serves site/ like GitHub Pages: a folder answers with its index.html,
    a missing file answers 404 with site/404.html if there is one."""

    def send_error(self, code, message=None, explain=None):
        page = SITE / "404.html"
        if code == 404 and page.exists():
            body = page.read_bytes()
            self.send_response(404)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)
            return
        super().send_error(code, message, explain)

    def end_headers(self):
        # never cache: a refresh always shows the latest build
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, format, *args):
        # only the errors, not every request
        if len(args) > 1 and str(args[1]).startswith(("4", "5")):
            super().log_message(format, *args)


# ---------------------------------------------------------------- 3. watch


def snapshot() -> dict[Path, float]:
    """Modification time of every watched file."""
    times = {}
    for name in WATCHED:
        path = ROOT / name
        files = path.rglob("*") if path.is_dir() else [path]
        for f in files:
            if f.is_file() and "__pycache__" not in f.parts:
                times[f] = f.stat().st_mtime
    return times


def watch(interval: float = 0.5) -> None:
    before = snapshot()
    while True:
        time.sleep(interval)
        now = snapshot()
        if now != before:
            changed = sorted({f for f in now.keys() | before.keys() if now.get(f) != before.get(f)})
            names = ", ".join(str(f.relative_to(ROOT)) for f in changed[:3])
            more = f" and {len(changed) - 3} more" if len(changed) > 3 else ""
            print(f"\nchanged: {names}{more}")
            time.sleep(0.2)  # let an editor finish writing several files
            build_and_check()
            before = snapshot()


def main() -> int:
    parser = argparse.ArgumentParser(description="Preview the site locally.")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument(
        "--host",
        default="127.0.0.1",
        help="127.0.0.1 (default): this computer only; 0.0.0.0: also other devices of the network",
    )
    args = parser.parse_args()

    ensure_venv()
    build_and_check()

    handler = functools.partial(Handler, directory=str(SITE))
    try:
        server = http.server.ThreadingHTTPServer((args.host, args.port), handler)
    except OSError as e:
        print(f"can't listen on {args.host}:{args.port} ({e.strerror}): try --port {args.port + 1}")
        return 1
    threading.Thread(target=server.serve_forever, daemon=True).start()
    print(f"\nserving site/ on http://localhost:{args.port}/  (Ctrl+C to stop)")

    try:
        watch()
    except KeyboardInterrupt:
        print("\nstopped")
        server.shutdown()
    return 0


if __name__ == "__main__":
    sys.exit(main())
