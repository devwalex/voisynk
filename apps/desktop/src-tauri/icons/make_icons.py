"""Draws Voisynk's two icons without any image library: icons/tray.png (a menu-bar template "V") and
icons/icon.png (the app icon). Run: python3 icons/make_icons.py"""
import math, struct, zlib
from pathlib import Path

HERE = Path(__file__).parent

def png(path, size, pixel):
    rows = b"".join(b"\0" + b"".join(bytes(pixel(x, y)) for x in range(size)) for y in range(size))
    chunk = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    header = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b""))

def segment_distance(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))

def v_coverage(x, y, size, thickness):
    """How much of pixel (x, y) the "V" covers, 0..1 (4x4 samples)."""
    left, right, bottom, top = (0.22 * size, 0.18 * size), (0.78 * size, 0.18 * size), (0.5 * size, 0.82 * size), None
    hits = 0
    for sx in range(4):
        for sy in range(4):
            px, py = x + (sx + 0.5) / 4, y + (sy + 0.5) / 4
            d = min(segment_distance(px, py, *left, *bottom), segment_distance(px, py, *right, *bottom))
            hits += d <= thickness / 2
    return hits / 16

png(HERE / "tray.png", 44, lambda x, y: (0, 0, 0, round(255 * v_coverage(x, y, 44, 6.5))))

def app_icon(x, y, size=512):
    inside = 48 <= x < size - 48 and 48 <= y < size - 48
    corner = min(abs(x - 48), abs(x - (size - 49))), min(abs(y - 48), abs(y - (size - 49)))
    if inside and (x < 48 + 90 or x > size - 49 - 90) and (y < 48 + 90 or y > size - 49 - 90):
        cx = 48 + 90 if x < size / 2 else size - 49 - 90
        cy = 48 + 90 if y < size / 2 else size - 49 - 90
        inside = math.hypot(x - cx, y - cy) <= 90
    if not inside:
        return (0, 0, 0, 0)
    c = v_coverage(x, y, size, 58)
    blue = (59, 91, 219)
    return tuple(round(b + (255 - b) * c) for b in blue) + (255,)

png(HERE / "icon.png", 512, app_icon)
