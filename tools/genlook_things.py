"""The things of everyday life that genlook.py adds to its pictures: a die, a cup, a globe. Each is made of
parts, solid shapes that say how far a point lies outside them. The parts stand under one lamp together, so
they hide and shade each other, and then come apart into what takes the loud colour and what does not."""
import math
import numpy as np

def norm(v): return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
LAMP = norm(np.array([-0.55, -0.75, 0.75])); EYE = np.array([0, 0, 1.0])
smooth = lambda a, b, k: (lambda h: b * (1 - h) + a * h - k * h * (1 - h))(np.clip(0.5 + 0.5 * (b - a) / k, 0, 1))
V = lambda *a: np.array(a, float)

def scene(parts, side, holes=None, inks=None):
    """parts: (shape, loud, settings). `holes` are left out of the picture, `inks` made darker. Answers at most two layers."""
    a = (np.arange(side) + 0.5) / side * 2 - 1; x, y = np.meshgrid(a, a); p = np.stack([x, y, np.full_like(x, 1.9)], -1); far = np.zeros_like(x)
    all_ = lambda q: np.minimum.reduce([f(q) for f, _, _ in parts])
    for _ in range(130): far += np.clip(all_(p - EYE * far[..., None]), -0.2, 0.2) * 0.7
    q = p - EYE * far[..., None]; hit = (np.abs(all_(q)) < 0.012) & (far < 3.8); e = 0.004
    n = norm(np.stack([all_(q + d) - all_(q - d) for d in np.eye(3) * e], -1))
    shade = np.ones_like(x); t = 0.06
    for _ in range(20): d = all_(q + LAMP * t + n * 0.012); shade = np.minimum(shade, np.clip(7 * d / t, 0, 1)); t += 0.055
    dif = np.clip((n * LAMP).sum(-1), 0, 1); hi = np.clip((n * norm(LAMP + EYE)).sum(-1), 0, 1); rim = (1 - np.clip(n[..., 2], 0, 1)) ** 3
    near = np.argmin(np.stack([f(q) for f, _, _ in parts]), 0); layers = {}
    for i, (_, loud, how) in enumerate(parts):
        v = 0.07 + how.get("glow", 0) + how.get("rough", 1.0) * dif * (0.28 + 0.72 * shade) * 0.74 + how.get("spec", 0.7) * hi ** how.get("gloss", 26) * shade + 0.16 * rim
        m = np.where(hit & (near == i), 1 + np.clip(v, 0, 1) * 14, 0)
        if inks is not None: m = np.where((m > 0) & inks(q, i), np.clip(m * 0.3, 1, 15), m)
        if holes is not None: m = np.where(holes(q, i), 0, m)
        layers[loud] = np.maximum(layers.get(loud, 0), m)
    return [(layers[k], k) for k in sorted(layers)]

# --- shapes

def tilt(f, ax, ay, az=0.0):
    ca, sa, cb, sb, cc, sc = math.cos(ax), math.sin(ax), math.cos(ay), math.sin(ay), math.cos(az), math.sin(az)
    m = np.array([[1, 0, 0], [0, ca, -sa], [0, sa, ca]]).T @ np.array([[cb, 0, sb], [0, 1, 0], [-sb, 0, cb]]).T @ np.array([[cc, -sc, 0], [sc, cc, 0], [0, 0, 1]]).T
    g = lambda p: f(p @ m); g.m = m; return g
def at(f, *c): c = V(*c); return lambda p: f(p - c)
def ball(r, *c): c = V(*(c or (0, 0, 0))); return lambda p: np.linalg.norm(p - c, axis=-1) - r
def box(w, h, d, r=0.05):
    b = V(w, h, d) - r
    def f(p): q = np.abs(p) - b; return np.linalg.norm(np.maximum(q, 0), axis=-1) + np.minimum(q.max(-1), 0) - r
    return f
def tube(r, h, k=0.03):
    """A cylinder that stands up, `h` to each side."""
    def f(p): a, b = np.hypot(p[..., 0], p[..., 2]) - r + k, np.abs(p[..., 1]) - h + k; return np.hypot(np.maximum(a, 0), np.maximum(b, 0)) + np.minimum(np.maximum(a, b), 0) - k
    return f
def round_(outline):
    """What a turning lathe leaves: `outline(y)` is how far it reaches at that height."""
    return lambda p: (np.hypot(p[..., 0], p[..., 2]) - outline(p[..., 1])) * 0.7
def ring(R, r, flat=1.0):
    """Lies in the plane of the picture."""
    return lambda p: np.hypot(np.hypot(p[..., 0], p[..., 1] / flat) - R, p[..., 2]) - r
def rod(a, b, r, r2=None):
    a, b = V(*a), V(*b); r2 = r if r2 is None else r2
    def f(p): k = np.clip(((p - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1); return np.linalg.norm(p - a - k[..., None] * (b - a), axis=-1) - (r + (r2 - r) * k)
    return f
def flat(poly, d, r=0.03):
    """A plate as thick as `d` to each side, cut out along a closed line."""
    pts = [V(*q) for q in poly]
    def f(p):
        xy = p[..., :2]; dist = np.full(xy.shape[:-1], 9.0); inside = np.zeros(xy.shape[:-1], bool)
        for i in range(len(pts)):
            a, b = pts[i], pts[(i + 1) % len(pts)]; k = np.clip(((xy - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1); dist = np.minimum(dist, np.linalg.norm(xy - a - k[..., None] * (b - a), axis=-1))
            if a[1] != b[1]: inside ^= ((a[1] > xy[..., 1]) != (b[1] > xy[..., 1])) & (xy[..., 0] < (b[0] - a[0]) * (xy[..., 1] - a[1]) / (b[1] - a[1]) + a[0])
        s = np.where(inside, -dist, dist) + r; z = np.abs(p[..., 2]) - d + r; return np.hypot(np.maximum(s, 0), np.maximum(z, 0)) + np.minimum(np.maximum(s, z), 0) - r
    return f
def pillow(poly, d):
    """The same, but swelling towards its middle."""
    g = flat(poly, 9, 0.0)
    return lambda p: (lambda s: np.maximum(s, np.abs(p[..., 2]) - d * np.sqrt(np.clip(-s * 2.6, 0, 1)) ) * 0.55)(g(p * V(1, 1, 0)))
both = lambda *f: lambda p: np.minimum.reduce([g(p) for g in f])
less = lambda f, g: lambda p: np.maximum(f(p), -g(p))
only = lambda f, g: lambda p: np.maximum(f(p), g(p))
shell = lambda f, d: lambda p: np.abs(f(p)) - d
above = lambda y: lambda p: p[..., 1] - y
below = lambda y: lambda p: y - p[..., 1]

# --- the things

PIPS = {1: [(0, 0)], 2: [(-1, -1), (1, 1)], 3: [(-1, -1), (0, 0), (1, 1)], 4: [(-1, -1), (1, -1), (-1, 1), (1, 1)], 5: [(-1, -1), (1, -1), (0, 0), (-1, 1), (1, 1)], 6: [(-1, -1), (1, -1), (-1, 0), (1, 0), (-1, 1), (1, 1)]}
def die(n, side):
    s = 0.60; f = tilt(box(s, s, s, 0.15), 0.42, 0.38, 0.0); m = f.m
    top = {1: 2, 2: 3, 3: 5, 4: 1, 5: 4, 6: 4}[n]; right = {1: 3, 2: 1, 3: 1, 4: 5, 5: 1, 6: 5}[n]
    faces = [(2, 1, n, 0, 1), (1, -1, top, 0, 2), (0, 1, right, 2, 1), (0, -1, 7 - right, 2, 1)]
    def holes(q, _):
        p = q @ m; out = np.zeros(p.shape[:-1], bool)
        for ax, sg, k, u, v in faces:
            on = p[..., ax] * sg > s - 0.035
            for a, b in PIPS[k]: out |= on & (np.hypot(p[..., u] - a * 0.30, p[..., v] - b * 0.30) < (0.17 if k == 1 else 0.125))
        return out
    return scene([(f, 1, {"spec": 0.5, "gloss": 12})], side, holes)
def face(n, side):
    """How somebody feels, from 1 to 5."""
    curve = {1: -0.24, 2: -0.12, 3: 0.0, 4: 0.13, 5: 0.24}[n]
    def holes(q, _):
        x, y = q[..., 0], q[..., 1]; wide = 0.40; mouth = 0.34 + curve * 0.55 - curve * (x / wide) ** 2 * 1.35
        lips = np.abs(y - mouth) < 0.055
        if n == 5: lips = (y > 0.20) & (y < 0.20 + 0.36 * np.sqrt(np.clip(1 - (x / wide) ** 2, 0, 1)))
        eye = (np.hypot((np.abs(x) - 0.27) / 0.085, (y + 0.20) / 0.14) < 1)
        if n == 1: eye |= np.abs(y + 0.44 - (np.abs(x) - 0.27) * 0.45) < 0.035 * (np.abs(np.abs(x) - 0.27) < 0.16)
        return (lips & (np.abs(x) < wide)) | eye
    return scene([(ball(0.84), 1, {"spec": 0.55, "gloss": 18})], side, holes)
def cup(side):
    wall = lambda y: 0.50 + 0.03 * np.clip(-y, -1, 1) - 0.16 * np.clip((y - 0.42) / 0.3, 0, 1) ** 2
    body = only(only(round_(wall), above(0.72)), below(-0.18)); inner = only(round_(lambda y: wall(y) - 0.07), above(0.55))
    f = tilt(at(both(less(body, inner), at(ring(0.23, 0.065, 1.15), 0.60, 0.20, 0)), -0.10, 0.10, 0), 0.42, 0.0); coffee = tilt(at(tube(0.44, 0.05), -0.10, 0.02, 0), 0.42, 0.0)
    wave = lambda cx, y0, y1: (lambda p: (np.hypot(p[..., 0] - cx - 0.055 * np.sin(p[..., 1] * 9), p[..., 2]) - 0.045 * np.clip((p[..., 1] - y0) / 0.2, 0.25, 1)) * 0.75)
    steam = [only(only(wave(cx, a, b), above(b)), below(a)) for cx, a, b in ((-0.32, -0.80, -0.42), (-0.08, -0.95, -0.42), (0.16, -0.80, -0.42))]
    return scene([(f, 0, {"spec": 0.5}), (coffee, 1, {"rough": 0.7, "spec": 0.2}), (both(*steam), 1, {"glow": 0.25, "spec": 0.2})], side)
def glass(side):
    wall = lambda y: 0.44 - 0.10 * (y + 0.0); f = less(only(only(round_(wall), above(0.84)), below(-0.78)), only(round_(lambda y: wall(y) - 0.05), above(0.72)))
    front = lambda p: 0.10 - p[..., 2]
    # The front of the glass is cut away, so that the water shows.
    water = only(only(round_(lambda y: wall(y) - 0.06 + 0 * y), above(0.72)), lambda p: (-0.30 + 0.03 * np.sin(p[..., 0] * 9)) - p[..., 1])
    return scene([(tilt(less(f, only(front, lambda p: np.abs(p[..., 0]) - wall(p[..., 1]) + 0.05)), 0.24, 0), 0, {}), (tilt(water, 0.24, 0), 1, {"spec": 1.0})], side)
def basket(side):
    wall = lambda y: 0.66 - 0.30 * (y - 0.05); weave = lambda p: 0.022 * np.sign(np.sin(np.arctan2(p[..., 0], p[..., 2]) * 14) * np.sin(p[..., 1] * 26))
    f = lambda p: (np.hypot(p[..., 0], p[..., 2]) - wall(p[..., 1]) - weave(p)) * 0.6; body = only(only(f, above(0.78)), below(0.05)); body = less(body, only(round_(lambda y: wall(y) - 0.09), above(0.7)))
    brim = lambda p: np.hypot(np.hypot(p[..., 0], p[..., 2]) - 0.67, p[..., 1] - 0.05) - 0.065; handle = only(at(ring(0.60, 0.05, 1.18), 0, 0.05, 0), above(0.05))
    fruit = both(ball(0.24, -0.26, -0.06, 0.12), ball(0.26, 0.20, -0.08, 0.16), ball(0.22, 0.02, -0.16, -0.2))
    k = 0.34; return scene([(tilt(both(body, brim, handle), k, 0.5), 0, {"spec": 0.25, "gloss": 10}), (tilt(fruit, k, 0), 1, {"spec": 0.9})], side)
def hourglass(side):
    out = lambda y: 0.07 + 0.39 * np.sqrt(np.clip(1 - ((np.abs(y) - 0.40) / 0.42) ** 2, 0, 1)) * np.clip(np.abs(y) * 3.2, 0, 1) ** 0.8
    plates = both(at(tube(0.56, 0.075), 0, 0.80, 0), at(tube(0.56, 0.075), 0, -0.80, 0)); posts = both(*[rod((x, -0.8, z), (x, 0.8, z), 0.045) for x, z in ((-0.47, 0.05), (0.47, 0.05), (0.0, -0.47))])
    sand = both(only(only(round_(out), above(-0.02)), below(-0.42)), only(round_(out), lambda p: 0.66 - 0.62 * np.clip(0.42 - np.hypot(p[..., 0], p[..., 2]), 0, 1) - p[..., 1]), rod((0, -0.1, 0), (0, 0.7, 0), 0.03))
    return scene([(tilt(both(plates, posts), 0.16, 0), 0, {}), (tilt(only(sand, above(0.74)), 0.16, 0), 1, {"spec": 0.4})], side)
def heart(side):
    t = np.linspace(0, 2 * math.pi, 60, endpoint=False); pts = [(0.054 * 16 * math.sin(a) ** 3, -0.054 * (13 * math.cos(a) - 5 * math.cos(2 * a) - 2 * math.cos(3 * a) - math.cos(4 * a)) - 0.08) for a in t]
    return scene([(tilt(pillow(pts, 0.42), 0.05, -0.25), 1, {"spec": 1.0})], side)
def bell(side):
    out = lambda y: np.where(y < -0.1, 0.40 * np.sqrt(np.clip(1 - ((y + 0.1) / 0.5) ** 2, 0, 1)), 0.40 + 0.30 * np.clip((y + 0.1) / 0.6, 0, 1) ** 2.4)
    body = only(round_(out), above(0.50)); lip = lambda p: np.hypot(np.hypot(p[..., 0], p[..., 2]) - 0.68, p[..., 1] - 0.50) - 0.07
    f = tilt(both(body, lip, at(ring(0.12, 0.045), 0, -0.70, 0)), -0.12, 0, 0.16); clap = tilt(ball(0.17, 0.0, 0.66, 0.1), -0.12, 0, 0.16)
    return scene([(f, 0, {"spec": 0.8}), (clap, 1, {})], side)
def coin(side):
    f = tilt(lambda p: np.maximum(np.hypot(p[..., 0], p[..., 1]) - 0.78, np.abs(p[..., 2]) - 0.10), -0.18, 0.42); edge = tilt(ring(0.76, 0.10), -0.18, 0.42)
    pts = [(0, -0.50)] + [(0.30 * math.sin(a), 0.14 - 0.30 * math.cos(a)) for a in np.linspace(0.75, 2 * math.pi - 0.75, 24)]; mark = tilt(at(flat(pts, 0.07, 0.03), 0, 0, 0.10), -0.18, 0.42)
    return scene([(both(f, edge, mark), 1, {"spec": 0.32, "gloss": 40, "rough": 0.72})], side)
LAND = [[(-168, 66), (-140, 70), (-95, 72), (-80, 62), (-56, 53), (-70, 44), (-81, 30), (-97, 26), (-88, 16), (-80, 9), (-105, 20), (-124, 40), (-135, 58), (-165, 60)], [(-80, 8), (-60, 10), (-50, 0), (-35, -7), (-40, -22), (-55, -34), (-66, -54), (-74, -50), (-70, -18), (-81, -5)], [(-50, 60), (-22, 70), (-20, 81), (-60, 81)],
    [(-9, 37), (-9, 43), (-1, 47), (-4, 57), (8, 57), (5, 61), (15, 69), (30, 70), (40, 66), (60, 69), (70, 73), (100, 77), (140, 73), (178, 68), (160, 60), (140, 55), (135, 44), (127, 38), (121, 30), (108, 20), (105, 9), (98, 15), (90, 22), (80, 14), (77, 8), (72, 20), (62, 25), (56, 26), (58, 20), (45, 13), (35, 28), (35, 36), (27, 37), (22, 38), (18, 41), (12, 43), (4, 43), (0, 39)],
    [(-16, 15), (-10, 31), (0, 36), (11, 37), (20, 32), (32, 31), (43, 12), (51, 11), (40, -5), (40, -16), (32, -28), (19, -34), (12, -17), (9, 4), (-8, 5)], [(114, -22), (130, -12), (142, -11), (153, -27), (147, -38), (130, -32), (115, -34)], [(96, 4), (106, -6), (120, -9), (118, 6), (108, 2)]]
def globe(side):
    f = ball(0.84); ay = math.radians(-35); ax = math.radians(-18)
    def land(q):
        x, y, z = q[..., 0], -q[..., 1], q[..., 2]; y, z = y * math.cos(ax) - z * math.sin(ax), y * math.sin(ax) + z * math.cos(ax)
        lat = np.degrees(np.arcsin(np.clip(y / 0.84, -1, 1))); lon = np.degrees(np.arctan2(x, z) - ay); lon = (lon + 180) % 360 - 180; m = np.zeros(lat.shape, bool)
        for pts in LAND:
            for i in range(len(pts)):
                (x0, y0), (x1, y1) = pts[i], pts[(i + 1) % len(pts)]
                if y0 != y1: m ^= ((y0 > lat) != (y1 > lat)) & (lon < (x1 - x0) * (lat - y0) / (y1 - y0) + x0)
        return m
    ground = scene([(f, 1, {"spec": 0.35, "glow": 0.16})], side, lambda q, _: ~land(q)); sea = scene([(f, 0, {"rough": 0.42, "spec": 0.5})], side, lambda q, _: land(q)); return sea + ground
def book(side):
    leaf = lambda s: tilt(at(box(0.44, 0.58, 0.07, 0.03), s * 0.44, 0, 0.0), 0, s * 0.42); cover = lambda s: tilt(at(box(0.49, 0.65, 0.03, 0.02), s * 0.47, 0, -0.12), 0, s * 0.42)
    k = lambda f: tilt(f, 0.42, 0.0, -0.10)
    lines = lambda q, i: (i == 0) & (np.abs(((q @ k(leaf(1)).m)[..., 1] * 8 + 0.5) % 1 - 0.5) < 0.16) & (np.abs(np.abs((q @ k(leaf(1)).m)[..., 0]) - 0.42) < 0.28) & (np.abs((q @ k(leaf(1)).m)[..., 1]) < 0.45)
    return scene([(k(both(leaf(-1), leaf(1))), 0, {"rough": 1.15, "spec": 0.1}), (k(both(cover(-1), cover(1))), 1, {}), (k(rod((0.12, -0.66, 0.05), (0.12, 0.80, 0.10), 0.035)), 1, {})], side, None, lines)
def flame(side):
    # Tongues lean on each other: each is round at its foot and runs out into a bent tip.
    def tongue(cx, top, foot, wide, bend):
        def f(p):
            t = np.clip((p[..., 1] - top) / (foot - top), 0, 1); mid = cx + bend * np.sin((1 - t) * 3.6) * (1 - t); r = wide * 1.32 * t ** 0.85 * np.sqrt(np.clip(1 - t ** 3.4, 0, 1))
            return np.maximum((np.hypot(p[..., 0] - mid, p[..., 2]) - r) * 0.42, np.maximum(top - p[..., 1], p[..., 1] - foot))
        return f
    main, left, right = tongue(0.02, -0.95, 0.86, 0.50, 0.22), tongue(-0.36, -0.30, 0.70, 0.24, -0.14), tongue(0.42, -0.42, 0.74, 0.24, 0.14)
    m = scene([(lambda p: smooth(smooth(main(p), left(p), 0.05), right(p), 0.05), 1, {"glow": 0.10, "spec": 0.25, "gloss": 10})], side)[0][0]
    a = (np.arange(side) + 0.5) / side * 2 - 1; x, y = np.meshgrid(a, a); warm = np.clip(1.25 - np.hypot(x / (0.30 * np.clip((y + 0.35) / 0.7, 0.05, 1)), (y - 0.45) / 0.62), 0, 1); return [(np.where(m > 0, np.clip(m + warm * 11, 1, 15), 0), 1)]
def note(side):
    k = lambda f: tilt(f, 0.30, -0.22, 0.12); sheet = k(at(box(0.52, 0.70, 0.035, 0.03), -0.10, 0.04, -0.1)); m = sheet.m
    def lines(q, i): p = q @ m; return (i == 0) & (np.abs((p[..., 1] * 5.4 + 0.2) % 1 - 0.5) < 0.17) & (np.abs(p[..., 1] - 0.0) < 0.52) & (p[..., 0] > -0.50) & (p[..., 0] < np.where(np.floor(p[..., 1] * 5.4 + 0.2) % 3 == 0, 0.05, 0.30))
    pen = both(rod((0.74, -0.62, 0.42), (0.20, 0.24, 0.16), 0.095), rod((0.20, 0.24, 0.16), (0.09, 0.42, 0.10), 0.09, 0.01)); return scene([(sheet, 0, {"rough": 1.1, "spec": 0.1}), (pen, 1, {})], side, None, lines)
def target(side):
    k = lambda f: tilt(f, 0.10, 0.42); plate = lambda r0, r1, z: k(lambda p: np.maximum(np.maximum(np.hypot(p[..., 0], p[..., 1]) - r1, r0 - np.hypot(p[..., 0], p[..., 1])), np.abs(p[..., 2] - z) - 0.05))
    dart = both(rod((0.0, 0.0, 0.05), (0.62, -0.62, 0.55), 0.04), k(at(box(0.012, 0.13, 0.16, 0.01), 0.36, -0.60, 0.72)))
    return scene([(both(plate(0.0, 0.18, 0.03), plate(0.38, 0.58, 0.02), plate(0.78, 0.86, 0.0)), 1, {"spec": 0.4}), (both(plate(0.18, 0.38, 0), plate(0.58, 0.78, 0)), 0, {"spec": 0.3}), (dart, 0, {"glow": 0.3})], side)
def star(side):
    pts = [((0.92 if i % 2 == 0 else 0.42) * math.sin(i * math.pi / 5), -(0.92 if i % 2 == 0 else 0.42) * math.cos(i * math.pi / 5) + 0.06) for i in range(10)]; g = flat(pts, 9, 0.0)
    f = lambda p: np.maximum(g(p * V(1, 1, 0)), np.abs(p[..., 2]) - 0.34 * np.clip(1 - np.hypot(p[..., 0], p[..., 1]) / 0.95, 0.05, 1)) * 0.6
    # Every arm has a ridge, as if it were folded.
    def folded(p): a = np.arctan2(p[..., 0], -(p[..., 1] - 0.06)); w = np.abs(((a / (2 * math.pi / 5)) + 0.5) % 1 - 0.5) * 2; r = np.hypot(p[..., 0], p[..., 1] - 0.06); return np.maximum(g(p * V(1, 1, 0)), np.abs(p[..., 2]) - 0.36 * np.clip(1 - r / 0.95 - w * r * 0.9, 0.02, 1)) * 0.45
    return scene([(tilt(folded, 0.0, -0.12), 1, {"spec": 0.5, "gloss": 14})], side)
def gift(side):
    k = lambda f: tilt(f, 0.40, 0.55); base = at(box(0.48, 0.36, 0.48, 0.04), 0, 0.38, 0); lid = at(box(0.55, 0.12, 0.55, 0.04), 0, -0.06, 0)
    band = both(at(box(0.11, 0.375, 0.495, 0.02), 0, 0.38, 0), at(box(0.495, 0.375, 0.11, 0.02), 0, 0.38, 0), at(box(0.11, 0.135, 0.565, 0.02), 0, -0.06, 0), at(box(0.565, 0.135, 0.11, 0.02), 0, -0.06, 0))
    bow = both(at(tilt(ring(0.19, 0.06, 0.72), 0, 0.0, 0.45), -0.21, -0.36, 0), at(tilt(ring(0.19, 0.06, 0.72), 0, 0.0, -0.45), 0.21, -0.36, 0), ball(0.10, 0, -0.27, 0.0)); turn = lambda f: tilt(at(f, 0, 0.0, 0.08), 0.40, 0.0)
    return scene([(k(both(base, lid)), 0, {"rough": 0.95, "spec": 0.2}), (both(k(band), turn(bow)), 1, {})], side)

def pill(side):
    k = lambda f: tilt(at(f, 0, 0.0, 0), 0.0, 0.30, 0.72); half = lambda s: only(rod((0, -0.46, 0), (0, 0.46, 0), 0.36), lambda p: 0.012 - s * p[..., 1])
    return scene([(k(half(-1)), 0, {"spec": 0.9}), (k(half(1)), 1, {"spec": 0.9})], side)
def plate(side):
    k = lambda f: tilt(f, -0.30, 0.0); dish = lambda p: np.maximum(np.hypot(p[..., 0], p[..., 1]) - 0.50, np.abs(p[..., 2] - 0.10 * np.clip((np.hypot(p[..., 0], p[..., 1]) - 0.30) / 0.10, 0, 1)) - 0.035) * 0.7
    edge = at(ring(0.50, 0.045), 0, 0, 0.10); fork = both(rod((-0.76, 0.0, 0), (-0.76, 0.62, 0), 0.045, 0.06), rod((-0.88, -0.12, 0), (-0.64, -0.12, 0), 0.05), *[rod((x, -0.55, 0), (x, -0.12, 0), 0.032) for x in (-0.88, -0.76, -0.64)], rod((-0.76, -0.12, 0), (-0.76, 0.05, 0), 0.06))
    knife = both(rod((0.76, 0.05, 0), (0.76, 0.62, 0), 0.05, 0.06), flat([(0.70, 0.08), (0.70, -0.58), (0.80, -0.50), (0.86, -0.25), (0.84, 0.08)], 0.04, 0.02)); return scene([(k(both(dish, edge, fork, knife)), 0, {"spec": 0.5})], side)

# A child's day (catalogue/kids-routine.cell): what is cleaned, put on, packed and slept in.
def brush(side):
    k = lambda f: tilt(f, 0.10, -0.20, 0.78); handle = both(rod((0.06, 0.96, 0), (0.06, -0.10, 0), 0.17, 0.14), at(box(0.20, 0.40, 0.10, 0.08), 0.06, -0.56, 0))
    hairs = at(box(0.17, 0.36, 0.09, 0.04), -0.30, -0.56, 0); tufts = lambda q, i: (i == 1) & (np.abs(((q @ k(hairs).m)[..., 1] * 7.0) % 1 - 0.5) > 0.38)
    return scene([(k(handle), 0, {"spec": 0.8, "glow": 0.12}), (k(hairs), 1, {"rough": 1.0, "spec": 0.3, "glow": 0.12})], side, None, tufts)
def shirt(side):
    pts = [(-0.20, -0.66), (0.0, -0.50), (0.20, -0.66), (0.52, -0.56), (0.90, -0.16), (0.66, 0.08), (0.46, -0.08), (0.46, 0.74), (-0.46, 0.74), (-0.46, -0.08), (-0.66, 0.08), (-0.90, -0.16), (-0.52, -0.56)]
    neck = at(ring(0.21, 0.045, 0.62), 0, -0.63, 0.06); return scene([(tilt(flat(pts, 0.10, 0.05), 0.08, -0.22), 1, {"rough": 1.0, "spec": 0.25, "gloss": 10}), (tilt(only(neck, below(-0.62)), 0.08, -0.22), 0, {})], side)
def shoe(side):
    k = lambda f: tilt(f, 0.22, -0.50); sole = at(box(0.80, 0.085, 0.28, 0.07), 0.02, 0.52, 0)
    upper = flat([(-0.74, 0.44), (-0.76, -0.22), (-0.34, -0.34), (-0.22, -0.06), (0.34, 0.08), (0.74, 0.22), (0.80, 0.44)], 0.24, 0.10)
    laces = both(*[rod((x, y, 0.27), (x + 0.10, y + 0.16, 0.27), 0.035) for x, y in ((-0.14, -0.12), (0.04, -0.07), (0.22, -0.02))])
    return scene([(k(upper), 1, {"spec": 0.5}), (k(both(sole, laces)), 0, {"spec": 0.4})], side)
def bag(side):
    k = lambda f: tilt(f, 0.16, -0.48); body = at(box(0.50, 0.56, 0.30, 0.20), 0, 0.16, 0); pocket = at(box(0.34, 0.22, 0.10, 0.09), 0, 0.42, 0.30)
    handle = only(at(ring(0.17, 0.05), 0, -0.42, 0), above(-0.40)); straps = both(rod((-0.52, -0.20, -0.20), (-0.60, 0.62, -0.20), 0.06), rod((0.52, -0.20, -0.20), (0.60, 0.62, -0.20), 0.06))
    return scene([(k(body), 1, {"rough": 0.95, "spec": 0.3}), (k(both(pocket, handle, straps)), 0, {"spec": 0.4})], side)
def bed(side):
    k = lambda f: tilt(f, 0.30, -0.50); frame = both(at(box(0.84, 0.10, 0.44, 0.05), 0, 0.36, 0), at(box(0.07, 0.36, 0.46, 0.05), -0.86, 0.10, 0), at(box(0.06, 0.22, 0.46, 0.05), 0.86, 0.26, 0),
        *[rod((x, 0.42, z), (x, 0.76, z), 0.055) for x in (-0.82, 0.82) for z in (-0.36, 0.36)])
    pillow_ = at(box(0.21, 0.10, 0.34, 0.09), -0.52, 0.15, 0); cover = at(box(0.50, 0.13, 0.47, 0.10), 0.30, 0.18, 0)
    return scene([(k(frame), 0, {"rough": 1.0, "spec": 0.3}), (k(pillow_), 0, {"glow": 0.30, "spec": 0.2}), (k(cover), 1, {"rough": 1.0, "spec": 0.25})], side)

def pictures(side):
    """Name: what makes its one or two layers."""
    out = {f"die{n}": (lambda n=n: die(n, side)) for n in range(1, 7)}; out |= {f"mood{n}": (lambda n=n: face(n, side)) for n in range(1, 6)}
    for f in (cup, glass, basket, hourglass, heart, bell, coin, globe, book, flame, note, target, star, gift, pill, plate, brush, shirt, shoe, bag, bed): out[f.__name__] = lambda f=f: f(side)
    return out
