#!/usr/bin/env python3
"""Signed updates of the terminal body, with the real kernel, keys made here and a server on this computer.

  python3 tools/update_test.py [out/heme-linux-x64]

Nothing leaves the computer: the server listens on 127.0.0.1, and every file is in a fresh folder."""
import hashlib, http.server, os, shutil, subprocess, sys, tempfile, threading, time
sys.path.insert(0, os.path.dirname(__file__))
from term import Term
import sign

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
BUILT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else f"{ROOT}/out/heme-linux-x64")
d = tempfile.mkdtemp(prefix="heme-update-")
site, bin_ = f"{d}/site", f"{d}/bin"
os.makedirs(site); os.makedirs(bin_)
EXE, LED = f"{bin_}/heme", f"{d}/ledger"
bad = 0


def check(name, passed, seen=""):
    global bad
    print(("ok   " if passed else "FAIL ") + name, flush=True)
    if not passed: bad += 1; print(seen() if callable(seen) else seen, flush=True)


asked = []
class Site(http.server.SimpleHTTPRequestHandler):
    def __init__(s, *a, **k): super().__init__(*a, directory=site, **k)
    def do_GET(s): asked.append((s.path, dict(s.headers))); super().do_GET()
    def log_message(s, *a): pass
server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Site)
threading.Thread(target=server.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{server.server_port}"

KEY, OTHER = f"{d}/key", f"{d}/other"
def make_key(path):
    r = subprocess.run([sys.executable, f"{ROOT}/tools/sign.py", "keygen", path], capture_output=True, text=True, check=True)
    return r.stdout.strip()
PUB = make_key(KEY); make_key(OTHER)


def program(version, to):
    shutil.copy(BUILT, to)
    sign.stamp(to, PUB, version)
    return to


def offer(version, path, key=KEY, change=None):
    """Puts a release on the server: the file and its signed manifest."""
    name = "heme-linux-x64"
    shutil.copy(path, f"{site}/{name}")
    text = sign.manifest(key, version, "heme-linux-x64", [f"{site}/{name}"])
    if change: change(f"{site}/{name}")
    open(f"{site}/{name}.manifest", "w").write(text)


def version(path=EXE): return subprocess.run([path, "--version"], capture_output=True, text=True).stdout.strip()
def digest(path): return hashlib.sha256(open(path, "rb").read()).hexdigest() if os.path.exists(path) else None
def a_day_ago():
    p = f"{LED}.updates-seen"
    if os.path.exists(p):
        words = open(p).read().split()
        open(p, "w").write(f"{int(time.time()) - 90000} {words[1] if len(words) > 1 else '-'}\n")


def run(*args, answer=None, starts=True, env={}):
    """Heme in a terminal: answers the question if it is asked, then leaves the kernel's screen."""
    t = Term(*args, "--ledger", LED, "--no-net", exe=EXE, env={"HEME_TRIAL_SECONDS": "20", **env})
    if answer is not None:
        t.until(lambda: b"[y/N]" in t.raw, 20)
        if b"[y/N]" in t.raw: t.send(answer + "\r")
    started = t.until(lambda: "Nothing here yet" in t.text(), 30) if starts else None
    if started:
        for k in ["\x1b\r", "off\r"]: t.send(k, 0.1)
    code = t.wait(10); t.close()
    return t.raw.decode("utf-8", "replace"), code, bool(started)


program("0.2", EXE)

out, code, started = run()
check("without permission, no request at all", started and not asked, (out, asked))

out, code, started = run("--updates", URL)
check("--updates says where and how often", "once a day, and asks you" in out, out)
check("a server without an update: said, and Heme starts", "No update could be fetched" in out and started, out)
check("allowed in a file of its own", open(f"{LED}.updates").read().strip() == URL)
n = len(asked)
out, code, started = run()
check("at most once a day", len(asked) == n and started, asked)

offer("0.3", program("0.3", f"{d}/new"))
out, code, started = run("--update", answer="n")
check("a newer version is offered, with a question", "Heme 0.3 is here; you have 0.2" in out, out)
check("no is no", version() == "Heme 0.2" and started and "Not now" in out, out)
path, headers = asked[-1]
check("the request says nothing of who asks", path == "/heme-linux-x64.manifest" and "User-Agent" not in headers and not any(k.lower().startswith("x-") or k.lower() == "cookie" for k in headers), (path, headers))
a_day_ago(); n = len(asked)
out, code, started = run()
check("a version said no to is not asked about again by itself", len(asked) == n + 1 and "[y/N]" not in out and started, out)

before = digest(LED)
out, code, started = run("--update", answer="y")
check("yes: fetched, put in place, started", "Fetching Heme 0.3" in out and started and code == 0, (out, code))
check("the new one is in place", version() == "Heme 0.3", version())
check("the old one is kept beside it", version(f"{EXE}.old") == "Heme 0.2", version(f"{EXE}.old"))
check("the copy of the ledger is gone after a good start", not os.path.exists(f"{LED}.before-update"))
out, code, started = run()
check("the ledger opens with the new one", started and "damaged" not in out, out)

offer("0.4", program("0.4", f"{d}/other-key"), key=OTHER)
out, code, started = run("--update")
check("signed by another key: refused, nothing asked", "isn't signed by Heme's key" in out and "[y/N]" not in out and version() == "Heme 0.3", out)

def flip(p):
    b = bytearray(open(p, "rb").read()); b[-1] ^= 1; open(p, "wb").write(b)
offer("0.4", program("0.4", f"{d}/changed"), change=flip)
out, code, started = run("--update", answer="y")
check("a file that isn't what was signed: refused", "not what was signed" in out and version() == "Heme 0.3" and not os.path.exists(f"{EXE}.new"), out)

offer("0.1", program("0.1", f"{d}/older"))
out, code, started = run("--update")
check("an older version is not taken", "This is the newest Heme (0.3)" in out and "[y/N]" not in out and version() == "Heme 0.3", out)

# It spoils the ledger before it gives up, as a new version with a new format might.
broken = f"{d}/broken"; open(broken, "w").write('#!/bin/sh\nwhile [ $# -gt 0 ]; do [ "$1" = --ledger ] && printf spoiled > "$2"; shift; done\nexit 1\n'); os.chmod(broken, 0o755)
offer("0.4", broken)
out, code, started = run("--update", answer="y")
check("a new one that ends at once: the old one comes back by itself", "Heme 0.4 didn't start well, so Heme 0.3 is back" in out and version() == "Heme 0.3", out)
check("and this one goes on", started, out)
check("with the ledger as it was before", "damaged" not in out and "can't be opened" not in out and not os.path.exists(f"{LED}.before-update") and not [f for f in os.listdir(d) if ".damaged-" in f], (out, os.listdir(d)))

os.chmod(LED, 0)
out, code, started = run("--update", answer="y", starts=False)
check("a ledger that can't be copied: no update is tried, and the ledger stays", "could not be copied" in out and version() == "Heme 0.3" and os.path.exists(LED), out)
os.chmod(LED, 0o600)

stuck = f"{d}/stuck"; open(stuck, "w").write("#!/bin/sh\nexec sleep 60\n"); os.chmod(stuck, 0o755)
offer("0.5", stuck)
out, code, started = run("--update", answer="y", env={"HEME_TRIAL_SECONDS": "2"})
check("a new one that never starts well: the old one comes back", "Heme 0.5 didn't start well" in out and version() == "Heme 0.3" and started, out)
a_day_ago()
out, code, started = run()
check("a version that went back is not offered again by itself", "[y/N]" not in out and started, out)

# The window is closed while a new one is being tried: whoever waits must still undo it.
t = Term("--update", "--ledger", LED, "--no-net", exe=EXE, env={"HEME_TRIAL_SECONDS": "30"})
t.until(lambda: b"[y/N]" in t.raw, 20)
r = subprocess.run([EXE, "--quiet", "--ledger", LED, "--no-net"], capture_output=True, text=True, stdin=subprocess.DEVNULL, timeout=20)
check("while the question waits no other Heme can take the ledger", r.returncode == 4, (r.returncode, r.stdout))
t.send("y\r"); t.until(lambda: digest(EXE) == digest(stuck), 20); time.sleep(0.5); tried = digest(EXE) == digest(stuck)
os.kill(int(subprocess.run(["pgrep", "-P", str(t.p.pid)], capture_output=True, text=True).stdout), 1); t.p.send_signal(1) # what a terminal sends to all in it
t.close(); end = time.time() + 15
while time.time() < end and digest(EXE) == digest(stuck): time.sleep(0.2)
time.sleep(0.5)
check("a window closed during the try: the old one is put back all the same", tried and version() == "Heme 0.3" and not os.path.exists(f"{EXE}.before-update") and not os.path.exists(f"{LED}.before-update"), (tried, version(), os.listdir(bin_), os.listdir(d)))

out, code, started = run()
check("and the ledger opens", started and "can't be opened" not in out and "already running" not in out, out)

# The power goes during the try: nobody is left who waits, and the next start finds what was put aside.
shutil.copy(LED, f"{LED}.before-update"); shutil.copy(EXE, f"{EXE}.before-update"); os.unlink(EXE); program("0.6", EXE); open(LED, "w").write("spoiled")
out, code, started = run()
check("a power cut during the try: the next start puts the old one back, ledger and all", "Heme 0.6 was being tried" in out and version() == "Heme 0.3" and started and "can't be opened" not in out and sorted(os.listdir(bin_)) == ["heme", "heme.old"], (out, os.listdir(bin_)))
check("and that version is not offered again by itself", open(f"{LED}.updates-seen").read().split()[1] == "0.6")

r = subprocess.run([EXE, "--go-back", "--ledger", LED], capture_output=True, text=True, stdin=subprocess.DEVNULL)
check("--go-back puts the one from before back", version() == "Heme 0.2" and version(f"{EXE}.old") == "Heme 0.3", r.stdout)
r = subprocess.run([EXE, "--go-back", "--ledger", LED], capture_output=True, text=True, stdin=subprocess.DEVNULL)
check("and again forward", version() == "Heme 0.3", r.stdout)

shutil.copy(BUILT, EXE)
out, code, started = run("--updates", URL)
check("a program without a key takes no updates", "built without a key" in out, out)
program("0.3", EXE)
out, code, started = run("--updates", "off")
check("--updates off ends it", not os.path.exists(f"{LED}.updates") and "won't look" in out, out)
n = len(asked)
open(f"{LED}.updates", "w").write(URL + "\n"); a_day_ago()
p = subprocess.Popen([EXE, "--quiet", "--ledger", LED, "--no-net"], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
time.sleep(1.5); p.terminate(); p.wait(5)
check("--quiet never looks: nobody is there to say yes", len(asked) == n, asked[n:])

server.shutdown(); shutil.rmtree(d)
print(f"failed: {bad}")
sys.exit(1 if bad else 0)
