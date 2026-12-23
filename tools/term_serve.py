#!/usr/bin/env python3
"""A terminal program for tests in other languages: `{"send": keys}` or `{"wait": words}` in, the screen out, a line each."""
import json, select, sys
from term import Term
cols, rows, exe, *args = sys.argv[1:]
t = Term(*args, exe=exe, cols=int(cols), rows=int(rows))
while True:
    t.pump(0.03)
    if not select.select([sys.stdin], [], [], 0)[0]: continue
    line = sys.stdin.readline()
    if not line: break
    o = json.loads(line)
    for k in o.get("send", []): t.send(k, 0.06)
    if "wait" in o: t.shows(*o["wait"], t=o.get("limit", 10))
    print(json.dumps(t.text()), flush=True)
t.p.kill()
