#!/usr/bin/env python3
"""Wraps a FAT image in a GPT disk as its EFI system partition: gpt.py fat.img disk.img"""
import struct, sys, uuid, zlib
fat = open(sys.argv[1], "rb").read(); first = 2048; n = len(fat) // 512; total = first + n + 2048
esp = uuid.UUID("C12A7328-F81F-11D2-BA4B-00A0C93EC93B").bytes_le
disk, part = (uuid.uuid5(uuid.NAMESPACE_DNS, x).bytes_le for x in ("heme-disk", "heme-esp"))
ents = (esp + part + struct.pack("<QQQ", first, first + n - 1, 0) + "Heme".encode("utf-16le").ljust(72, b"\0")).ljust(128 * 128, b"\0")
def head(me, other, at):
    def h(c): return struct.pack("<8sIIIIQQQQ16sQIII", b"EFI PART", 0x10000, 92, c, 0, me, other, 34, total - 34, disk, at, 128, 128, zlib.crc32(ents))
    return h(zlib.crc32(h(0))).ljust(512, b"\0")
mbr = bytes(446) + struct.pack("<B3sB3sII", 0, b"\0\2\0", 0xEE, b"\xff\xff\xff", 1, total - 1) + bytes(48) + b"\x55\xaa"
with open(sys.argv[2], "wb") as f:
    f.write(mbr + head(1, total - 1, 2) + ents); f.seek(first * 512); f.write(fat)
    f.seek((total - 33) * 512); f.write(ents + head(total - 1, 1, total - 33))
print(sys.argv[2], total * 512 // 1048576, "MB")
