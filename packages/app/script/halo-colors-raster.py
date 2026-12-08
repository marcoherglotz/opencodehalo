"""Raster post-processing for gen-halo-colors.ts (Pillow).

Reads the rsvg-convert renders `<work>/<color>-*.png` and writes the five delivered files to
`<work>/<color>/`: the manifest PNGs and the apple-touch icon as RGB (like the shipped sources), the
transparent master-512.png, and favicon.ico with PNG entries at 16/24/32/48/64/256 — the small sizes
BOX-downscaled from the 256 render, which reproduces the shipped icon.ico pixel for pixel.

    python3 halo-colors-raster.py <work-dir> <color-id>
"""

import io
import struct
import sys
from pathlib import Path

from PIL import Image

ICO_SIZES = [16, 24, 32, 48, 64, 256]


def save_png(image, path):
    image.save(path, format="PNG")


def build_ico(base, path):
    entries = []
    for size in ICO_SIZES:
        image = base if size == 256 else base.resize((size, size), Image.Resampling.BOX)
        buffer = io.BytesIO()
        image.save(buffer, format="PNG")
        entries.append((size, buffer.getvalue()))
    directory = b""
    blob = b""
    offset = 6 + 16 * len(entries)
    for size, png in entries:
        edge = 0 if size == 256 else size
        directory += struct.pack("<BBBBHHII", edge, edge, 0, 0, 1, 32, len(png), offset + len(blob))
        blob += png
    Path(path).write_bytes(struct.pack("<HHH", 0, 1, len(entries)) + directory + blob)


def main():
    work, color = Path(sys.argv[1]), sys.argv[2]
    out = work / color
    out.mkdir(parents=True, exist_ok=True)
    save_png(Image.open(work / f"{color}-512.png").convert("RGB"), out / "web-app-manifest-512x512.png")
    save_png(Image.open(work / f"{color}-180.png").convert("RGB"), out / "apple-touch-icon.png")
    save_png(Image.open(work / f"{color}-192.png").convert("RGB"), out / "web-app-manifest-192x192.png")
    save_png(Image.open(work / f"{color}-512-transparent.png"), out / "master-512.png")
    build_ico(Image.open(work / f"{color}-256.png").convert("RGB"), out / "favicon.ico")


main()
