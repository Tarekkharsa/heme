#!/usr/bin/env python3
"""Puts the kernel inside the page: one file that works offline, from a disk or a server."""
import base64, os
here = os.path.dirname(os.path.abspath(__file__))
page = open(f"{here}/../body/web/index.html").read()
wasm = base64.b64encode(open(f"{here}/../out/heme.wasm", "rb").read()).decode()
open(f"{here}/../out/heme.html", "w").write(page.replace("@WASM@", wasm))
print("out/heme.html", os.path.getsize(f"{here}/../out/heme.html") // 1024, "KB")
