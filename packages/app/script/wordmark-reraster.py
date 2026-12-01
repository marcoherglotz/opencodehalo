"""Re-rasterize the OpenCodeHalo wordmark onto the strict 118x14 grid.

Grid rule (Marco, 2026-12-01): every glyph box is exactly 8 raster points wide and every gap
between glyph boxes exactly 2 raster points -> 12*8 + 11*2 = 118 columns, 14 rows.
At 8 px per raster point that is the 944x112 PNG. In the app's viewBox it is a 354x42 box
(3 units per raster point), so glyph box i spans x 30i..30i+24 and cx becomes 12 + 30i.
The glyph shapes themselves are untouched (no smoothing): they are only slid onto the grid.

    python3 reraster.py            # prints the new LETTERS + GRID and writes the 944x112 PNG
"""

import re
import struct
import zlib

REPO = "/home/marcoherglotz/dev/OpenCodeHalo"
WORDMARK = f"{REPO}/packages/app/src/new-session/wordmark.tsx"
OUT = "/home/marcoherglotz/.cache/opencodehalo/tmp/opencode"
CELL = 3  # viewBox units per raster point (354 / 118)
COLS = 118
ROWS = 14
PX = 8  # px per raster point in the exported PNG -> 944x112

GREY_INK = (0x5A, 0x58, 0x58)
SHADOW = (0x28, 0x28, 0x28)
FIRE_STOPS = [(0.0, (0xFF, 0x54, 0x00)), (0.45, (0xD9, 0x04, 0x29)), (1.0, (0x66, 0x07, 0x08))]
TOKEN = re.compile(r"([MmHhVvLlZz])|(-?\d+(?:\.\d+)?)")


def subpaths(d):
    """Absolute outline points per subpath: M opens a subpath, L/H/V extend it, Z closes it."""
    tokens = [(m.group(1), m.group(2)) for m in TOKEN.finditer(d)]
    subs = []
    cur = None
    x = y = 0.0
    i = 0
    while i < len(tokens):
        letter, _ = tokens[i]
        if letter is None:
            i += 1
            continue
        cmd = letter.upper()
        rel = letter != cmd
        if cmd == "Z":
            i += 1
            continue
        if cmd == "M" or cur is None:
            cur = []
            subs.append(cur)
        i += 1
        if cmd in ("M", "L"):
            while i + 1 < len(tokens) and tokens[i][0] is None and tokens[i + 1][0] is None:
                nx, ny = float(tokens[i][1]), float(tokens[i + 1][1])
                x, y = (x + nx, y + ny) if rel else (nx, ny)
                cur.append((x, y))
                i += 2
        elif cmd == "H":
            while i < len(tokens) and tokens[i][0] is None:
                nx = float(tokens[i][1])
                x = x + nx if rel else nx
                cur.append((x, y))
                i += 1
        elif cmd == "V":
            while i < len(tokens) and tokens[i][0] is None:
                ny = float(tokens[i][1])
                y = y + ny if rel else ny
                cur.append((x, y))
                i += 1
    return subs


def rebuild(path, dx, dy):
    """Slides a path by (dx, dy) while keeping its command rhythm (M18 30H6V30H18V12Z style)."""
    tokens = [(m.group(1), m.group(2)) for m in TOKEN.finditer(path)]
    out = ""
    i = 0
    while i < len(tokens):
        letter, _ = tokens[i]
        if letter is None:
            i += 1
            continue
        cmd = letter.upper()
        out += letter
        i += 1
        if cmd == "Z":
            continue
        args = []
        if cmd in ("M", "L"):
            while i + 1 < len(tokens) and tokens[i][0] is None and tokens[i + 1][0] is None:
                args += [float(tokens[i][1]) + dx, float(tokens[i + 1][1]) + dy]
                i += 2
        elif cmd == "H":
            while i < len(tokens) and tokens[i][0] is None:
                args.append(float(tokens[i][1]) + dx)
                i += 1
        elif cmd == "V":
            while i < len(tokens) and tokens[i][0] is None:
                args.append(float(tokens[i][1]) + dy)
                i += 1
        out += " ".join(str(round(v)) for v in args)
    return out


def inked(path, px, py):
    """SVG fill of the whole path: even-odd over all subpaths together (rings keep their holes)."""
    subs = [s for s in subpaths(path) if len(s) >= 3]
    if not subs:
        return False
    hit = False
    for pts in subs:
        xs = [p[0] for p in pts]
        ys = [p[1] for p in pts]
        if not (min(xs) <= px <= max(xs) and min(ys) <= py <= max(ys)):
            continue
        n = len(pts)
        for i in range(n):
            ax, ay = pts[i]
            bx, by = pts[(i + 1) % n]
            if (ay > py) != (by > py) and px < (bx - ax) * (py - ay) / (by - ay) + ax:
                hit = not hit
    return hit


def box(path):
    pts = [p for sub in subpaths(path) for p in sub]
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    return min(xs), min(ys), max(xs), max(ys)


def fire_color(y):
    """The brand fire gradient (userSpaceOnUse y 0..36) sampled at y."""
    t = max(0.0, min(1.0, y / 36.0))
    for i in range(1, len(FIRE_STOPS)):
        t0, c0 = FIRE_STOPS[i - 1]
        t1, c1 = FIRE_STOPS[i]
        if t <= t1:
            k = 0.0 if t1 == t0 else (t - t0) / (t1 - t0)
            return tuple(round(c0[j] + (c1[j] - c0[j]) * k) for j in range(3))
    return FIRE_STOPS[-1][1]


def parse_letters():
    """Reads the LETTERS array (cx, weak, stem, fill) out of wordmark.tsx."""
    src = open(WORDMARK).read()
    body = re.search(r"const LETTERS = \[(.*?)\n\] as const", src, re.S).group(1)
    found = re.findall(r"cx:\s*([\d.]+),\s*weak:\s*\"([^\"]+)\",\s*fill:\s*([^,]+),\s*stem:\s*\"([^\"]+)\",", body, re.S)
    return [(float(cx), weak, fill.strip(), stem) for cx, weak, fill, stem in found]


def build():
    letters = parse_letters()
    assert len(letters) == 12, f"expected 12 glyphs, got {len(letters)}"

    grid = [["."] * COLS for _ in range(ROWS)]
    rebuilt = []

    for i, (cx, weak, fill, stem) in enumerate(letters):
        x0, y0, x1, y1 = box(stem)
        dx = (CELL * 4 + CELL * 10 * i) - (x0 + x1) / 2  # centre the glyph in its 8-column slot
        dy = round(y0 / CELL) * CELL - y0  # snap the box onto the row grid
        rebuilt.append((CELL * 4 + CELL * 10 * i, rebuild(weak, dx, dy), fill, rebuild(stem, dx, dy)))
        _, new_weak, _, new_stem = rebuilt[-1]  # rasterize the snapped path, not the original

        level = "2" if i < 4 else "3" if i < 8 else "4"
        for c in range(10 * i, 10 * i + 8):
            for r in range(ROWS):
                px, py = CELL * c + CELL / 2, CELL * r + CELL / 2
                if inked(new_stem, px, py):
                    grid[r][c] = level
                elif inked(new_weak, px, py):
                    grid[r][c] = "1"

    return letters, rebuilt, grid


def write_png(path, grid):
    w, h = COLS * PX, ROWS * PX
    body = b""
    for r in range(ROWS):
        line = bytearray()
        for c in range(COLS):
            ch = grid[r][c]
            rgba = (0, 0, 0, 0) if ch == "." else (*SHADOW, 255) if ch == "1" else (
                (*GREY_INK, 255) if ch in "23" else (*fire_color(CELL * r + CELL / 2), 255))
            line += bytes(rgba) * PX  # horizontal upscale: one raster point -> PX px wide
        body += (b"\x00" + bytes(line)) * PX  # vertical upscale: repeat the scanline PX times

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    open(path, "wb").write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(body, 9)) + chunk(b"IEND", b""))


def letters_block(rebuilt):
    lines = ["const LETTERS = ["]
    for cx, weak, fill, stem in rebuilt:
        lines += ["  {", f"    cx: {int(cx)},", f'    weak: "{weak}",', f"    fill: {fill},", f'    stem: "{stem}",', "  },"]
    lines.append("] as const")
    return "\n".join(lines)


if __name__ == "__main__":
    letters, rebuilt, grid = build()
    print("== cx: current -> new ==")
    for (cx, _, _, _), (ncx, _, _, _) in zip(letters, rebuilt):
        print(f"  {cx:8.2f} -> {ncx:6d}")
    print("\n== new GRID (118x14) ==")
    for row in grid:
        print("  '" + "".join(row) + "'")
    write_png(f"{OUT}/opencode-halo-wordmark-944x112.png", grid)
    open(f"{OUT}/letters.ts", "w").write(letters_block(rebuilt) + "\n")
    print(f"\nwrote {OUT}/opencode-halo-wordmark-944x112.png and {OUT}/letters.ts")
