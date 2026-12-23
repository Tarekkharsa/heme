#!/usr/bin/env python3
"""Writes the list of packages in the images into linux/NOTICE.md, from the package databases:
notice.py NOTICE TREE..."""
import re, sys
# In the trees because something depends on them, but not copied into an image.
AWAY = """alpine-baselayout alpine-baselayout-data alpine-keys alpine-release apk-tools libapk scanelf lddtree mkinitfs
mdev-conf kmod kmod-libs ssl_client busybox-binsh raspberrypi-bootloader-doc cryptsetup-libs device-mapper-libs json-c""".split()
notice, trees, rows = sys.argv[1], sys.argv[2:], {}
for tree in trees:
    for block in open(f"{tree}/lib/apk/db/installed", encoding="utf-8").read().split("\n\n"):
        f = {l[0]: l[2:] for l in block.splitlines() if l[1:2] == ":"}
        if f.get("P") and f["P"] not in AWAY: rows[f["P"]] = f"| {f['P']} | {f['V']} | {f['L']} | {f['U']} | {f['o']} at `{f['c'][:12]}` |"
table = "\n".join(["| Package | Version | Licence | Home | Folder and commit in aports |", "| --- | --- | --- | --- | --- |", *(rows[p] for p in sorted(rows))])
text = open(notice, encoding="utf-8").read()
new = re.sub(r"(<!-- packages -->\n).*(<!-- end -->)", lambda m: m[1] + table + "\n" + m[2], text, flags=re.S)
if new != text: open(notice, "w", encoding="utf-8").write(new)
