#!/usr/bin/env python3
"""Turn an animated image (GIF, animated WebP) into a video for a project page.

    .venv/bin/python scripts/make_video.py content/projects/maxicom/mcp-demo.gif

writes, next to it:
    mcp-demo.mp4          the video (H.264: plays in every browser)
    mcp-demo-poster.webp  its first frame, shown until the video plays

then use them in project.toml:
    { file = "mcp-demo.mp4", poster = "mcp-demo-poster.webp", alt = "...", ... }
and delete the animated image (it stays in git's history).

Why: a GIF of a screen recording is 2 to 6 times heavier than the same
video, and the browser loads it whole. The video loads only when on screen
(static/js/video.js), and not at all for visitors who ask for less motion.

Needs ffmpeg (apt install ffmpeg) and Pillow (in .venv/ via
scripts/requirements.txt). Pillow reads the frames, with how long each one
is shown, so a pause in the recording stays a pause; ffmpeg encodes them.
"""

from __future__ import annotations

import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image

QUALITY = 24  # x264 CRF: lower is sharper and heavier; 24 keeps terminal text crisp


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__, file=sys.stderr)
        return 1
    source = Path(sys.argv[1])
    video = source.with_suffix(".mp4")
    poster = source.with_name(source.stem + "-poster.webp")

    with Image.open(source) as image, tempfile.TemporaryDirectory() as tmp:
        # every frame as a PNG, and a list for ffmpeg: which file, how long
        lines = []
        for i in range(image.n_frames):
            image.seek(i)
            frame = image.convert("RGB")  # loads the frame (and its duration)
            if i == 0:
                frame.save(poster, quality=80, method=6)
            frame.save(Path(tmp) / f"{i:05d}.png")
            seconds = image.info.get("duration", 100) / 1000
            lines += [f"file '{i:05d}.png'", f"duration {seconds}"]
        # ffmpeg ignores the duration of the last entry: the last frame is
        # listed once more, so the pause on it is kept
        lines.append(f"file '{image.n_frames - 1:05d}.png'")
        (Path(tmp) / "frames.txt").write_text("\n".join(lines) + "\n")

        # Note: `ffprobe` may then print a shorter duration than the real
        # one; browsers read the file's own length, which is right.
        subprocess.run(
            ["ffmpeg", "-loglevel", "error", "-y",
             "-f", "concat", "-i", "frames.txt",
             "-fps_mode", "vfr",                  # each frame its own duration: a pause costs nothing
             "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2",  # H.264 wants even sizes
             "-c:v", "libx264", "-preset", "slow", "-tune", "animation", "-crf", str(QUALITY),
             "-pix_fmt", "yuv420p",               # the colour format every browser plays
             "-movflags", "+faststart",           # can start playing before it is all loaded
             str(video.resolve())],
            cwd=tmp, check=True,
        )

    for f in (source, video, poster):
        print(f"{f.stat().st_size // 1024:6d} KB  {f}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
