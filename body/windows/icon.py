"""Draws the program's icon, a red blood cell, and the one that says somebody is using this computer,
which has a bright dot in its corner. Writes heme.ico and busy.ico into the folder it is given."""
import struct, sys, zlib

def picture(size, busy):
    rings = [(0.46, (0xff, 0x4d, 0x5e)), (0.30, (0xc9, 0x2b, 0x40)), (0.19, (0x8f, 0x1a, 0x2c))]
    rows = bytearray()
    for y in range(size):
        rows.append(0)
        for x in range(size):
            cover = lambda cx, cy, at: min(1, max(0, at * size - ((x + 0.5 - cx * size) ** 2 + (y + 0.5 - cy * size) ** 2) ** 0.5 + 0.5))
            alpha = cover(0.5, 0.5, rings[0][0]); c = rings[0][1]
            for at, colour in rings[1:]:
                part = cover(0.5, 0.5, at); c = tuple(a + (b - a) * part for a, b in zip(c, colour))
            if busy:
                hole, dot = cover(0.74, 0.74, 0.27), cover(0.74, 0.74, 0.21)
                alpha = max(alpha * (1 - hole), dot)
                if dot: c = (0x5c, 0xe0, 0x8a)
            rows += bytes(round(v) for v in c) + bytes([round(alpha * 255)])
    chunk = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(bytes(rows), 9)) + chunk(b"IEND", b"")

for name, busy, sizes in (("heme", False, (16, 20, 24, 32, 48, 64, 256)), ("busy", True, (16, 20, 24, 32))):
    pictures = [picture(s, busy) for s in sizes]; at = 6 + 16 * len(sizes)
    head = struct.pack("<HHH", 0, 1, len(sizes))
    for s, p in zip(sizes, pictures): head += struct.pack("<BBBBHHII", s & 255, s & 255, 0, 0, 1, 32, len(p), at); at += len(p)
    open(f"{sys.argv[1]}/{name}.ico", "wb").write(head + b"".join(pictures))
