#!/usr/bin/env python3
"""Puts partitions into a disk image with an old-style table, which every BIOS, UEFI and Pi reads:
mbr.py OUT TYPE:FILE..., where the first one is the one to start from."""
import os, shutil, struct, sys
out, parts = sys.argv[1], [p.split(":", 1) for p in sys.argv[2:]]
at, table = 2048, b""
with open(out, "wb") as disk:
    for i, (kind, path) in enumerate(parts):
        sectors = (os.path.getsize(path) + 511) // 512
        table += struct.pack("<B3sB3sII", 0x80 if i == 0 else 0, b"\xfe\xff\xff", int(kind, 16), b"\xfe\xff\xff", at, sectors)
        disk.seek(at * 512)
        with open(path, "rb") as f: shutil.copyfileobj(f, disk, 1 << 20)
        at = (at + sectors + 2047) // 2048 * 2048
    disk.truncate(at * 512)
    disk.seek(440); disk.write(b"HEME\0\0" + table.ljust(64, b"\0") + b"\x55\xaa")
