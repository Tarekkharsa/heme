#!/usr/bin/env python3
"""Makes the typeface and the lit pictures of core/look_data.blood: genlook.py OUT --fonts DIR [--see DIR]

DIR holds OpenMonoKinky-Regular.ttf, OpenMonoKinky-Bold.ttf and OpenMono-CondensedSemiBold.ttf from
github.com/anomalyco/openmono, and Anton-Regular.ttf from github.com/googlefonts/AntonFont. All are under the
SIL Open Font License 1.1, whose text is in licenses/.
Needs fontTools, numpy and, for --see, Pillow. The pictures are of solid things under one lamp, worked out here
once, so that the kernel only has to put dots where the light falls. docs/LOOK.md describes the formats."""
import argparse, math, struct, sys
import genlook_things
import numpy as np
from fontTools.ttLib import TTFont
from fontTools.pens.recordingPen import DecomposingRecordingPen

ap = argparse.ArgumentParser(); ap.add_argument("out"); ap.add_argument("--fonts", required=True); ap.add_argument("--see"); opt = ap.parse_args()

# --- letters

LATIN = [*range(33, 127), *range(0xA1, 0x180)]
SIGNS = [ord(c) for c in "–—‘’“”„…•€™→←↑↓↗×÷°‹›·−≤≥≠∞○●▸⏎"]
def face(path, chars):
    f = TTFont(path); em = f["head"].unitsPerEm; k = 1000 / em
    cm = f.getBestCmap(); gs = f.getGlyphSet(); glyphs = []; data = bytearray()
    for c in sorted([32, *chars]):
        if c not in cm: continue
        g = cm[c]
        pen = DecomposingRecordingPen(gs); gs[g].draw(pen); curves = []; now = []
        for op, a in pen.value:
            if op == "moveTo": now = [(*a[0], 1)]
            elif op == "lineTo": now.append((*a[0], 1))
            elif op == "qCurveTo":
                now += [(*p, 0) for p in a[:-1]]
                if a[-1] is not None: now.append((*a[-1], 1))
            elif op in ("closePath", "endPath"):
                if len(now) > 1 and now[0][:2] == now[-1][:2]: now.pop()
                curves.append(now); now = []
            else: sys.exit("a cubic curve in " + g)
        glyphs.append((c, round(gs[g].width * k), len(data))); data.append(len(curves))
        for q in curves:
            data.append(len(q)); x = y = 0
            for px, py, on in q:
                nx, ny = round(px * k), round(-py * k); dx, dy = nx - x, ny - y; x, y = nx, ny
                wx, wy = not -128 <= dx < 128, not -128 <= dy < 128
                data.append(on | wx << 1 | wy << 2); data += struct.pack("<h" if wx else "<b", dx) + struct.pack("<h" if wy else "<b", dy)
    return struct.pack("<H", len(glyphs)) + b"".join(struct.pack("<HHHB", c, w, at & 65535, at >> 16) for c, w, at in glyphs) + bytes(data)

# --- solid things under a lamp. Every picture is SIDE by SIDE, each point a light from 1 to 15, 0 for nothing there.

SIDE = 88
def norm(v): return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
def smin(a, b, k): h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1); return b * (1 - h) + a * h - k * h * (1 - h)
LAMP = norm(np.array([-0.55, -0.75, 0.75])); EYE = np.array([0, 0, 1.0])
def lit(field, glow=0.0, rough=1.0, gloss=26, spec=0.85):
    """Walks a ray for each point until it meets the surface, then works out how the lamp falls on it."""
    a = (np.arange(SIDE) + 0.5) / SIDE * 2 - 1; x, y = np.meshgrid(a, a); p = np.stack([x, y, np.full_like(x, 1.6)], -1); far = np.zeros_like(x)
    for _ in range(90): far += np.clip(field(p - EYE * far[..., None]), -0.2, 0.2) * 0.8
    q = p - EYE * far[..., None]; hit = np.abs(field(q)) < 0.01; e = 0.004
    n = norm(np.stack([field(q + d) - field(q - d) for d in np.eye(3) * e], -1))
    dif = np.clip((n * LAMP).sum(-1), 0, 1); half = norm(LAMP + EYE); hi = np.clip((n * half).sum(-1), 0, 1) ** gloss; rim = (1 - np.clip(n[..., 2], 0, 1)) ** 3
    # How far the way to the lamp is blocked.
    shade = np.ones_like(x); t = 0.06
    for _ in range(18): d = field(q + LAMP * t + n * 0.01); shade = np.minimum(shade, np.clip(6 * d / t, 0, 1)); t += 0.06
    v = 0.07 + glow + rough * dif * (0.25 + 0.75 * shade) * 0.72 + spec * hi * shade + 0.16 * rim
    return np.where(hit, 1 + np.clip(v, 0, 1) * 14, 0)
def turned(p, ax, ay):
    x, y, z = p[..., 0], p[..., 1], p[..., 2]
    y, z = y * math.cos(ax) - z * math.sin(ax), y * math.sin(ax) + z * math.cos(ax)
    x, z = x * math.cos(ay) + z * math.sin(ay), -x * math.sin(ay) + z * math.cos(ay)
    return x, y, z
def cell(ax, ay):
    """A red blood cell: round, thick at the rim and hollow on both sides."""
    def field(p):
        x, y, z = turned(p, ax, ay); r = np.sqrt(x * x + y * y)
        ring = np.sqrt((r - 0.60) ** 2 + z * z) - 0.265
        disc = np.maximum(np.abs(z) - 0.10, r - 0.62)
        return smin(ring, disc, 0.16)
    return field
def ball(r, c=(0, 0, 0)): return lambda p: np.linalg.norm(p - np.array(c), axis=-1) - r
def cloud(dy=0.0, s=1.0):
    parts = [(-0.42, 0.14, 0.0, 0.30), (0.0, -0.10, 0.05, 0.43), (0.42, 0.10, 0.0, 0.33), (0.1, 0.2, 0.1, 0.30), (-0.15, 0.22, 0.1, 0.28)]
    def field(p):
        d = None
        for x, y, z, r in parts: e = np.linalg.norm(p - np.array([x * s, y * s + dy, z * s]), axis=-1) - r * s; d = e if d is None else smin(d, e, 0.12)
        return np.maximum(d, p[..., 1] - (0.40 * s + dy))
    return field
def drop(cx, cy, s):
    def field(p):
        x, y, z = p[..., 0] - cx, p[..., 1] - cy, p[..., 2]; r = np.sqrt(x * x + z * z); t = np.clip((y / s + 1) / 1.6, 0, 1)
        w = s * 0.55 * np.sqrt(np.clip(t, 0, 1)) * t ** 0.35 * np.sqrt(np.clip(1.02 - ((t - 0.62) / 0.4) ** 2 * (t > 0.62), 0, 1))
        body = np.linalg.norm(np.stack([x, y - s * 0.12, z], -1), axis=-1) - s * 0.5
        cone = np.maximum(r - np.clip((y + s) * 0.42, 0, 9), np.maximum(-(y + s), y - s * 0.05))
        return smin(body, cone, 0.12 * s) * 0.8
    return field
def both(*fs): return lambda p: np.minimum.reduce([f(p) for f in fs])
def over(a, b): return np.where(b > 0, b, a)
def sun():
    a = (np.arange(SIDE) + 0.5) / SIDE * 2 - 1; x, y = np.meshgrid(a, a); r = np.hypot(x, y); w = np.arctan2(y, x)
    core = lit(ball(0.50), glow=0.42, rough=0.6, spec=0.35)
    rays = np.clip(1 - np.abs(((w / math.pi * 6) % 1) - 0.5) * 2, 0, 1) ** 1.2 * np.clip((0.99 - r) / 0.36, 0, 1) * (r > 0.56)
    return over(np.where(rays > 0.12, 1 + rays * 11, 0), core)
def moon():
    m = lit(ball(0.78), rough=1.05, spec=0.05, gloss=8); rng = np.random.default_rng(7)
    a = (np.arange(SIDE) + 0.5) / SIDE * 2 - 1; x, y = np.meshgrid(a, a)
    for _ in range(16):
        cx, cy, r = rng.uniform(-0.6, 0.6), rng.uniform(-0.6, 0.6), rng.uniform(0.05, 0.17); d = np.hypot(x - cx, y - cy)
        m = np.where((m > 0) & (d < r), np.clip(m * (0.62 + 0.5 * (d / r) ** 4), 1, 15), m)
    return m
def bolt():
    a = (np.arange(SIDE) + 0.5) / SIDE * 2 - 1; x, y = np.meshgrid(a, a); m = np.zeros_like(x)
    pts = [(0.12, 0.22), (-0.18, 0.62), (0.02, 0.62), (-0.10, 0.98), (0.28, 0.52), (0.08, 0.52), (0.26, 0.22)]; inside = np.zeros_like(x, bool)
    for i in range(len(pts)):
        (x0, y0), (x1, y1) = pts[i], pts[(i + 1) % len(pts)]
        if y0 != y1: inside ^= ((y0 > y) != (y1 > y)) & (x < (x1 - x0) * (y - y0) / (y1 - y0) + x0)
    return np.where(inside, 15, m)
def flakes():
    a = (np.arange(SIDE) + 0.5) / SIDE * 2 - 1; x, y = np.meshgrid(a, a); m = np.zeros_like(x)
    for cx, cy in ((-0.5, 0.66), (0.02, 0.82), (0.5, 0.64)):
        r = np.hypot(x - cx, y - cy); w = np.arctan2(y - cy, x - cx); arm = np.abs(((w / math.pi * 3) % 1) - 0.5) > 0.36
        m = np.where((r < 0.15) & (arm | (r < 0.05)), 14, m)
    return m
FRAMES = 32
def spin(): return [lit(cell(-0.62 + 0.10 * math.sin(2 * math.pi * i / FRAMES), 0.10 + math.pi * i / FRAMES), gloss=30) for i in range(FRAMES)]
wet = lambda: lit(both(drop(-0.48, 0.74, 0.17), drop(0.0, 0.84, 0.17), drop(0.48, 0.72, 0.17)), spec=1.0)
grey = lambda dy, s, r=1.1: lit(cloud(dy, s), rough=r, spec=0.12, gloss=6)
def moved(m, dx, dy): out = np.zeros_like(m); out[:SIDE - dy, dx:] = m[dy:, :SIDE - dx]; return out
# Each name is one or two layers: (picture, whether it takes the loud colour).
PICTURES = {"sun": lambda: [(sun(), 1)], "moon": lambda: [(moon(), 0)], "cloud": lambda: [(grey(0.06, 1.15), 0)],
    "partly": lambda: [(moved(sun_small(), 14, 12), 1), (grey(0.22, 0.95), 0)], "rain": lambda: [(grey(-0.22, 1.0, 1.0), 0), (wet(), 1)],
    "snow": lambda: [(grey(-0.22, 1.0), 0), (flakes(), 0)], "storm": lambda: [(grey(-0.22, 1.0, 0.8), 0), (bolt(), 1)],
    "drop": lambda: [(lit(drop(0, 0.12, 0.95), spec=1.0), 1)], "ball": lambda: [(lit(ball(0.82), spec=1.0), 1)]}
PICTURES |= genlook_things.pictures(SIDE)
def sun_small():
    s = sun(); out = np.zeros_like(s); n = int(SIDE * 0.72); k = (np.arange(n) / 0.72).astype(int).clip(0, SIDE - 1); o = (SIDE - n) // 2; out[o:o + n, o:o + n] = s[np.ix_(k, k)]; return out

def pack(m):
    """Two lights in a byte."""
    v = np.rint(m).astype(int).clip(0, 15).ravel(); return bytes(int(a) << 4 | int(b) for a, b in zip(v[::2], v[1::2]))
def text(b): return 'b"' + "".join("\\x%02x" % x for x in b) + '"'
frames = spin(); named = {k: f() for k, f in PICTURES.items()}
PLAIN = [*range(33, 127), *range(0xA1, 0x100)]
faces = [("FACE_TEXT", face(f"{opt.fonts}/OpenMonoKinky-Regular.ttf", LATIN + SIGNS)), ("FACE_BOLD", face(f"{opt.fonts}/OpenMonoKinky-Bold.ttf", LATIN + SIGNS)),
    ("FACE_HEAD", face(f"{opt.fonts}/OpenMono-CondensedSemiBold.ttf", PLAIN)), ("FACE_BIG", face(f"{opt.fonts}/Anton-Regular.ttf", PLAIN))]
with open(opt.out, "w") as o:
    o.write("/// Generated by tools/genlook.py from OpenMono and Anton (SIL Open Font License 1.1, see licenses/) and from shapes worked out there. Do not edit.\nnamespace heme\n\n")
    b = b"".join(f for _, f in faces); o.write(f"/// {', '.join(n for n, _ in faces)}, and where each begins.\npub const FACES: [u8; {len(b)}] = {text(b)}\npub const FACE_AT: [u64; {len(faces)}] = [{', '.join(str(sum(len(f) for _, f in faces[:i])) for i in range(len(faces)))}]\n")
    b = b"".join(pack(f) for f in frames); o.write(f"/// The cell turning half round, after which it looks the same again.\npub const LIT_SIDE: u64 = {SIDE}\npub const LIT_TURN: u64 = {FRAMES}\npub const LIT_CELL: [u8; {len(b)}] = {text(b)}\n")
    b = b"".join(pack(m) for f in named.values() for m, _ in f); o.write(f"pub const LIT_THINGS: [u8; {len(b)}] = {text(b)}\n\n")
    o.write("/// Which pictures of LIT_THINGS a name means, and whether each takes the loud colour.\npub fn lit_named(name: str) -> Vec<(u64, bool)> {\n    match name { "); at = 0
    for k, f in named.items(): o.write(f'"{k}" => [' + ", ".join(f"({at + i}, {'true' if red else 'false'})" for i, (_, red) in enumerate(f)) + "], "); at += len(f)
    o.write("_ => [] }\n}\n")
print({n: len(b) for n, b in faces}, "cell", FRAMES * SIDE * SIDE // 2, "things", sum(map(len, named.values())) * SIDE * SIDE // 2)
if opt.see:
    from PIL import Image
    B = np.array([[0, 32, 8, 40, 2, 34, 10, 42], [48, 16, 56, 24, 50, 18, 58, 26], [12, 44, 4, 36, 14, 46, 6, 38], [60, 28, 52, 20, 62, 30, 54, 22], [3, 35, 11, 43, 1, 33, 9, 41], [51, 19, 59, 27, 49, 17, 57, 25], [15, 47, 7, 39, 13, 45, 5, 37], [63, 31, 55, 23, 61, 29, 53, 21]])
    def dots(m, s=3, im=None, red=True):
        t = (np.tile(B, (SIDE // 8 + 1, SIDE // 8 + 1))[:SIDE, :SIDE] + 0.5) / 64; v = np.clip((m - 1) / 14, 0, 1); im = np.full((SIDE * s, SIDE * s, 3), 10, np.uint8) if im is None else im
        for lo, hi, c in (((0.0, 0.33, (96, 20, 32)), (0.33, 0.72, (232, 50, 76)), (0.72, 1.0, (255, 214, 214))) if red else ((0.0, 0.4, (70, 68, 66)), (0.35, 0.8, (170, 168, 163)), (0.75, 1.0, (244, 243, 238)))):
            on = (m > 0) & (np.clip((v - lo) / (hi - lo), 0, 1) > t)
            for yy, xx in zip(*np.nonzero(on)): im[yy * s:yy * s + s - 1, xx * s:xx * s + s - 1] = c
        return im
    def both_(f):
        im = None
        for m, red in f: im = dots(m, 3, im, red)
        return im
    pics = [Image.fromarray(i) for i in [dots(f) for f in frames[::4]] + [both_(f) for f in named.values()]]; w = 6; sheet = Image.new("RGB", (w * SIDE * 3, (len(pics) + w - 1) // w * SIDE * 3))
    for i, p in enumerate(pics): sheet.paste(p, (i % w * SIDE * 3, i // w * SIDE * 3))
    sheet.save(opt.see + "/lit.png")
