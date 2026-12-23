#!/usr/bin/env python3
"""Takes the plain characters and four arrows out of core/font.blood, for the parts of the picture
that the body draws itself: font.py core/font.blood OUT.h"""
import ast, re, sys
text = open(sys.argv[1], encoding="utf-8").read()
extra = [int(n) for n in re.search(r"EXTRA:[^=]*= \[([^]]*)\]", text)[1].split(",")]
pick = [*range(95), *(95 + extra.index(c) for c in (8594, 8592, 8593, 8595))]  # right, left, up, down
with open(sys.argv[2], "w") as out:
    out.write(f"enum {{ FONT_GLYPHS = {len(pick)} }};\n")
    for name, size in (("FONT1", 100), ("FONT2", 400)):
        data = ast.literal_eval(re.search(name + r": \[[^]]*\] = (b\"(?:[^\"\\]|\\.)*\")", text)[1])
        assert len(data) == size * (95 + len(extra)), name
        body = b"".join(data[g * size:g * size + size] for g in pick)
        out.write(f"static const uint8_t {name.lower()}[] = {{{','.join(map(str, body))}}};\n")
