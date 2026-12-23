#!/usr/bin/env python3
"""The whole way of a sentence with the real small AI: typed in Heme, understood by llama.cpp through the companion,
and made by Heme. Slow and large, so no other suite starts it.

  python3 tools/ai_test.py ENGINE_FOLDER MODEL.gguf     both as `heme-companion setup ai` downloads them"""
import json, os, shutil, subprocess, sys, tempfile, time
from term import Term
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
os.umask(0o077); engine, model = (os.path.abspath(p) for p in sys.argv[1:3]); bad = 0
d = tempfile.mkdtemp(prefix="heme-ai-"); data = f"{d}/data/heme-companion"; os.makedirs(f"{data}/ai"); os.makedirs(f"{d}/config/heme", mode=0o700); os.makedirs(f"{d}/run", mode=0o700)
os.symlink(engine, f"{data}/ai/{os.path.basename(engine)}"); os.symlink(model, f"{data}/ai/{os.path.basename(model)}"); open(f"{data}/thinks", "w").close()
with open(f"{d}/config/heme/companion.json", "w") as f: json.dump({"think": {"kind": "own", "model": os.path.basename(model)}}, f)
env = {"HOME": d, "XDG_DATA_HOME": f"{d}/data", "XDG_CONFIG_HOME": f"{d}/config", "XDG_RUNTIME_DIR": f"{d}/run", "DISPLAY": "", "WAYLAND_DISPLAY": "", "DBUS_SESSION_BUS_ADDRESS": "unix:path=/nowhere"}

def server(): # only ours: its socket is in our folder
    return [int(p) for p in os.listdir("/proc") if p.isdigit() and command(p)[:1] == [f"{data}/ai/{os.path.basename(engine)}/llama-server"]]
def command(pid):
    try: return open(f"/proc/{pid}/cmdline").read().split("\0")
    except OSError: return []
def check(name, passed, seen=""):
    global bad
    print(("ok   " if passed else "FAIL ") + name, flush=True)
    if not passed: bad += 1; print(seen() if callable(seen) else seen, flush=True)
try:
    for n, (said, shown) in enumerate([
        ("wie heißt die Hauptstadt von Peru?", ["Lima"]),
        ("bana makarna için 12 dakikalık bir sayaç kur", ["12:00", "12 minutes"]),
        ("necesito comprar huevos y arroz", ["uevos"]),
        ("les lettres sont trop petites", ["yet. For example"]),
        ("quanto falta para o natal", ["December", "Christmas"]),
        ("ich hätte gerne ein aquarium mit fischen", ["can't", "try", "Try"]),
    ]):
        t = Term("--no-net", "--ledger", f"{d}/ledger{n}", "--companion", f"{ROOT}/companion/heme-companion", exe=f"{ROOT}/out/heme-linux-x64", env=env)
        t.shows("Nothing here yet"); began = time.time(); t.send(said + "\r")
        found = t.until(lambda: "hinking" not in t.text() and "what that means" not in t.text() and any(w in t.text() for w in shown), 90)
        check(f"{said} ({time.time() - began:.1f} s)", found, t.text)
        if "-v" in sys.argv: print(t.text())
        if n == 0:
            pids = server(); check("the AI listens on no network", pids and not any(f"pid={p}," in subprocess.run(["ss", "-ltnup"], capture_output=True, text=True).stdout for p in pids), pids)
        t.send("\x1b\r", 0.1).send("off\r", 0.1); t.wait(); t.close()
finally:
    for p in server(): os.kill(int(open(f"/proc/{p}/stat").read().rsplit(")", 1)[1].split()[1]), 15) # the companion ends what it started
    time.sleep(0.5); shutil.rmtree(d, ignore_errors=True)
print("failed:", bad); sys.exit(bad > 0)
