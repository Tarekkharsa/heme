#!/usr/bin/env python3
"""Puts the kernel and the icon inside the page: one file that works offline, from a disk or a server.
The same page with the fake kernel, if build-tty.sh made one, is for web_test.mjs."""
import base64, os, struct, zlib
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../out")

def icon(size=512):
    """A red blood cell: a disc with a hollow. PNG, because iPhones take no SVG for the home screen;
    no transparency and a wide edge, because every system cuts its own shape out of it."""
    rings = [(0.36, (0xff, 0x4d, 0x5e)), (0.235, (0xc9, 0x2b, 0x40)), (0.15, (0x8f, 0x1a, 0x2c))]
    rows = bytearray()
    for y in range(size):
        rows.append(0)
        for x in range(size):
            r = ((x + 0.5 - size / 2) ** 2 + (y + 0.5 - size / 2) ** 2) ** 0.5; c = (0x12, 0x0a, 0x0d)
            for at, colour in rings:
                part = min(1, max(0, at * size - r + 0.5))
                if part: c = tuple(round(a + (b - a) * part) for a, b in zip(c, colour))
            rows += bytes(c)
    chunk = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(bytes(rows), 9)) + chunk(b"IEND", b"")

b64 = lambda b: base64.b64encode(b).decode()
page = open(f"{out}/../body/web/index.html").read().replace("@ICON@", b64(icon()))
# The workers that find the meaning of a sentence (body/web/meaning.js) and write down speech (body/web/ears.js) go
# inside too, as text the page starts them from.
page = page.replace("@MEANING@", open(f"{out}/../body/web/meaning.js").read().replace("</", "<\\/"))
page = page.replace("@EARS@", open(f"{out}/../body/web/ears.js").read().replace("</", "<\\/"))
# And the person's own key with its live call (body/web/own.js).
page = page.replace("@OWN@", open(f"{out}/../body/web/own.js").read().replace("</", "<\\/"))
# The worker with the small language model (body/web/brain.js), the same way.
page = page.replace("@BRAIN@", open(f"{out}/../body/web/brain.js").read().replace("</", "<\\/"))
for name in ["heme", "fake/heme"]:
    if not os.path.exists(f"{out}/{name}.wasm"): continue
    open(f"{out}/{name}.html", "w").write(page.replace("@WASM@", b64(open(f"{out}/{name}.wasm", "rb").read())))
    print(f"out/{name}.html", os.path.getsize(f"{out}/{name}.html") // 1024, "KB")
