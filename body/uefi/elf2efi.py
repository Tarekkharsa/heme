#!/usr/bin/env python3
"""Turns a static-pie RISC-V ELF into a PE32+ EFI application: LLVM can't link one itself."""
import struct, sys
src, dst = sys.argv[1:]
b = open(src, "rb").read()
u = struct.unpack_from
entry, phoff = u("<QQ", b, 24); phsz, phn = u("<HH", b, 54)
load, dyn = [], None
for i in range(phn):
    t, fl, off, va, _, fsz, msz, _ = u("<IIQQQQQQ", b, phoff + i * phsz)
    if t == 1: load.append((fl, off, va, fsz, msz))
    if t == 2: dyn = (off, fsz)
top = max(va + m for _, _, va, _, m in load); img = bytearray((top + 4095) & ~4095)
for _, off, va, fsz, _ in load: img[va:va + fsz] = b[off:off + fsz]
tags = {}
for o in range(dyn[0], dyn[0] + dyn[1], 16):
    t, v = u("<QQ", b, o); tags.setdefault(t, v)
fix = []
for o in range(tags.get(7, 0), tags.get(7, 0) + tags.get(8, 0), 24):
    at, info, add = u("<QQq", img, o)
    if info & 0xffffffff != 3: sys.exit("unexpected relocation %d" % (info & 0xffffffff))
    struct.pack_into("<Q", img, at, add); fix.append(at)
BASE = 0x1000   # the ELF's address 0 sits here in the image
pg = {}
for a in fix:
    struct.pack_into("<Q", img, a, u("<Q", img, a)[0] + BASE); pg.setdefault((a + BASE) & ~4095, []).append((a + BASE) & 4095)
rel = b""
for p in sorted(pg):
    e = [0xA000 | x for x in sorted(pg[p])] + ([0] if len(pg[p]) % 2 else [])
    rel += struct.pack("<II", p, 8 + 2 * len(e)) + struct.pack("<%dH" % len(e), *e)
if not rel: rel = struct.pack("<II", BASE, 8)
al = lambda n, a: (n + a - 1) // a * a
rva = BASE + len(img); rs = al(len(rel), 512); total = rva + al(len(rel), 4096)
# One section per loaded segment, so firmware that enforces write-xor-execute can.
secs, at = [], 1024
for i, (fl, _, va, fsz, msz) in enumerate(load):
    if va & 4095: sys.exit("segments must start on their own page")
    ch = 0x60000020 if fl & 1 else 0xC0000040 if fl & 2 else 0x40000040
    raw = bytes(img[va:va + fsz]).ljust(al(fsz, 512), b"\0")
    secs.append((b".text" if fl & 1 else b".data" if fl & 2 else b".rdata", msz, BASE + va, raw, at, ch)); at += len(raw)
secs.append((b".reloc", len(rel), rva, rel.ljust(rs, b"\0"), at, 0x42000040))
h = b"MZ" + bytes(58) + struct.pack("<I", 64) + b"PE\0\0"
h += struct.pack("<HHIIIHH", 0x5064, len(secs), 0, 0, 0, 240, 0x222)
h += struct.pack("<HBBIIIII", 0x20B, 0, 0, len(img), rs, 0, BASE + entry, BASE)
h += struct.pack("<QIIHHHHHHIIIIHHQQQQII", 0, 4096, 512, 0, 0, 0, 0, 0, 0, 0, total, 1024, 0, 10, 0x100, 0, 0, 0, 0, 0, 16)
h += bytes(5 * 8) + struct.pack("<II", rva, len(rel)) + bytes(10 * 8)
for n, vs, va, raw, off, ch in secs: h += struct.pack("<8sIIIIIIHHI", n, vs, va, len(raw), off, 0, 0, 0, 0, ch)
assert len(h) <= 1024
open(dst, "wb").write(h.ljust(1024, b"\0") + b"".join(x[3] for x in secs))
