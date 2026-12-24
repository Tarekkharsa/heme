#!/usr/bin/env python3
"""Drives the terminal body in a pty.

The first half runs the real kernel. The second runs a fake one (fake_kernel.c) that writes down
what the body does, against a fake hub and a small web, so it doesn't depend on any screen."""
import fcntl, json, os, pty, re, select, shutil, signal, struct, subprocess, sys, tempfile, termios, threading, time, traceback, unicodedata
from term import Term as Screen, unseal
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
HEME = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else f"{ROOT}/out/heme-linux-x64")
FAKE = f"{ROOT}/out/fake/heme-linux-x64"

# What the kernel shows. Change this table when its screens change.
SCREEN = {
    "start": "Nothing here yet",              # on the first screen
    "shell": "\r",                             # what opens a shell on it
    "leave": ["\x1b\r", "off\r"],              # switches it off from anywhere
    "crashed": "Heme started again",
    "verified": "entries match",
    "damaged": "damaged",
    "agent": "ask ",                           # typed in the shell
    "proposed": ["new notes/short.txt", "+ three ideas"],
    "held": "May it take away your note",
    "apply": "y",
    "applied": "as you said yes",
    "no model": "didn't answer",
}

d = tempfile.mkdtemp(prefix="heme-tty-"); lock = threading.Lock(); bad = 0
# Heme speaks the language of the terminal's settings, and these tests read English.
os.environ["LANG"] = "C.UTF-8"
for k in ("LANGUAGE", "LC_ALL", "LC_MESSAGES"): os.environ.pop(k, None)
def check(name, passed, seen=""):
    global bad
    with lock:
        print(("ok   " if passed else "FAIL ") + name, flush=True)
        if not passed: bad += 1; print(seen() if callable(seen) else seen, flush=True)

class Term(Screen):
    def __init__(s, *args, exe=HEME, **kw): super().__init__(*args, exe=exe, **kw)
    # The real kernel.
    def ready(s): s.shows(SCREEN["start"]); return s
    def shell(s): s.ready().send(SCREEN["shell"], 0.15); return s
    def end(s):
        for k in SCREEN["leave"]: s.send(k, 0.1)
        return s.wait()

class Fake(Term):
    n = 0
    def __init__(s, *args, ledger=None, **kw):
        with lock: Fake.n += 1; s.path = ledger or f"{d}/fake{Fake.n}"
        super().__init__("--ledger", s.path, *args, exe=FAKE, **kw)
        s.log(r"^load ")
    def lines(s):
        try: return open(s.path, "rb").read().decode("latin1")
        except FileNotFoundError: return ""
    def log(s, pattern, times=1, t=5):
        """The matches, once there are that many."""
        find = lambda: re.findall(pattern, s.lines(), re.M)
        s.until(lambda: len(find()) >= times, t); return find()
    def order(s, line): s.send(line + "\r"); return s
    def end(s): s.order("off"); s.clean = s.wait() == 0 and s.restored(); s.close(); return s.clean
    def seen(s): return lambda: s.lines()[-3000:]

class Hub:
    def __init__(s):
        s.p = subprocess.Popen(["node", f"{ROOT}/tools/fake_hub.mjs"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, bufsize=1)
        s.events = []; s.port = json.loads(s.p.stdout.readline())["port"]; s.at = f"127.0.0.1:{s.port}"
        threading.Thread(target=lambda: [s.events.append(json.loads(l)) for l in s.p.stdout], daemon=True).start()
    def order(s, line): s.p.stdin.write(line + "\n")
    def count(s, f, times=1, t=5, term=None):
        end = time.time() + t
        while (n := sum(1 for e in list(s.events) if f(e))) < times and time.time() < end: term.pump() if term else time.sleep(0.02)
        return n
    def close(s): s.p.stdin.close(); s.p.wait(5)

def checksum(b):
    h = 2166136261
    for v in b: h = (h ^ v) * 16777619 & 0xFFFFFFFF
    return h
pattern = lambda size, k=0: bytes((k * 7 + i * 31 + (i >> 8)) & 255 for i in range(size))
def alive(pid):
    try: return open(f"/proc/{pid}/stat").read().rsplit(")", 1)[1].split()[0] != "Z"
    except (FileNotFoundError, ProcessLookupError): return False
def gone(pid, t=3):
    end = time.time() + t
    while alive(pid) and time.time() < end: time.sleep(0.02)
    return not alive(pid)
def script(name, text):
    path = f"{d}/{name}"
    with open(path, "w") as f: f.write("#!/bin/sh\n" + text)
    os.chmod(path, 0o755); return path

# --- the real kernel ---
def real_ledger():
    led = f"{d}/ledger"; t = Term("--ledger", led)
    check("starts with its first screen", t.shows(SCREEN["start"]), t.text)
    t.shell().send("write notes/keep.txt remember me\r").send("cat notes/keep.txt\r"); check("runs commands", t.shows("remember me", times=2), t.text)
    t.send("cat 日本語🙂x\r"); check("wide letters take their two columns", t.shows("cat 日本語🙂x") and "no file" in t.text() and all(sum(2 if unicodedata.east_asian_width(c) in "WF" else 1 for c in l) == t.cols for l in t.text().split("\n")), t.text)
    t.send("cat سلام\r"); check("Arabic comes joined and in the order it is read", t.shows("ﻡﻼﺳ") and b"\x1b[8l" in t.raw, t.text)
    t.send("crash\r"); check("survives a kernel crash", t.shows(SCREEN["crashed"]), t.text)
    t.shell().send("cat notes/keep.txt\r"); check("lost nothing in the crash", t.shows("remember me"), t.text)
    t.send("verify\r"); check("the ledger still verifies", t.shows(SCREEN["verified"]), t.text)
    check("leaves cleanly", t.end() == 0 and t.restored(), t.text)
    t = Term("--ledger", led); t.shell().send("cat notes/keep.txt\r"); check("remembers after a restart", t.shows("remember me"), t.text); t.end()
    # Without its key: where one is, a ledger that isn't sealed is refused before anybody looks at what it says.
    plain = unseal(led); os.remove(led + ".key"); raw = bytearray(plain); raw[len(raw) // 2] ^= 1; open(led, "wb").write(raw)
    t = Term("--ledger", led); check("notices an altered ledger", t.shows(SCREEN["damaged"]), t.text); t.end()
    check("and keeps it beside the new one", any(f.startswith("ledger.damaged-") and open(f"{d}/{f}", "rb").read() == raw for f in os.listdir(d)), os.listdir(d))
# --- sealed at rest: docs/DESIGN.md ---
def real_sealed():
    led = f"{d}/sealed"; t = Term("--ledger", led); t.shell().send("write notes/keep.txt a green pear\r").send("cat notes/keep.txt\r"); t.shows("a green pear", times=2); t.end()
    raw = open(led, "rb").read(); key = os.stat(led + ".key")
    check("the ledger on the disk is sealed", raw[:8] == b"HEMESEAL" and b"green pear" not in raw and b"HEME" not in raw[42:], raw[:60])
    check("its key is beside it, for this user alone", key.st_size == 32 and key.st_mode & 0o777 == 0o600, oct(key.st_mode))
    check("and it holds what was typed", b"a green pear" in unseal(led))
    # A ledger from before sealing opens, and is sealed when it is next written.
    old = f"{d}/old"; open(old, "wb").write(unseal(led))
    t = Term("--ledger", old); t.shell().send("cat notes/keep.txt\r"); check("an older, unsealed ledger still opens", t.shows("a green pear"), t.text)
    t.send("write notes/more.txt and a plum\r").send("cat notes/more.txt\r"); t.shows("and a plum", times=2); t.end()
    check("and is sealed at the next save", open(old, "rb").read()[:8] == b"HEMESEAL" and b"and a plum" in unseal(old))
    # Without its key, or with another one, nothing is written over it.
    before = open(led, "rb").read(); kept = open(led + ".key", "rb").read()
    open(led + ".key", "wb").write(os.urandom(32)); os.chmod(led + ".key", 0o600)
    t = Term("--ledger", led); code = t.wait(); said = t.raw.decode("utf-8", "replace")
    check("another key: a clear sentence, and it stops", code == 5 and "can't be opened" in said and "join your circle" in said and "--start-over" in said, said)
    check("and the ledger is untouched", open(led, "rb").read() == before)
    os.remove(led + ".key"); t = Term("--ledger", led); code = t.wait(); said = t.raw.decode("utf-8", "replace")
    check("a lost key: a clear sentence, and it stops", code == 5 and "key that opens them is gone" in said and "another of your devices" in said, said)
    check("and the ledger is untouched, and no new key is made", open(led, "rb").read() == before and not os.path.exists(led + ".key"))
    bent = bytearray(before); bent[len(bent) // 2] ^= 1; open(led, "wb").write(bent); open(led + ".key", "wb").write(kept)
    t = Term("--ledger", led); code = t.wait(); check("one changed bit: the same, and untouched", code == 5 and open(led, "rb").read() == bent, t.raw)
    open(led, "wb").write(before)
    t = Term("--ledger", led); t.shell().send("cat notes/keep.txt\r"); check("with its own key back it opens again", t.shows("a green pear"), t.text); t.end()
    # The way back: set aside, never deleted, and a new ledger with a new key.
    os.remove(led + ".key"); before = open(led, "rb").read()
    t = Term("--ledger", led, "--start-over"); check("starting over begins anew", t.shows(SCREEN["start"]), t.text); t.end()
    aside = [f for f in os.listdir(d) if f.startswith("sealed.locked-") and not f.endswith(".key")]
    check("and keeps the locked one beside it", len(aside) == 1 and open(f"{d}/{aside[0]}", "rb").read() == before, os.listdir(d))
    check("the new one is sealed with a new key", open(led, "rb").read()[:8] == b"HEMESEAL" and open(led + ".key", "rb").read() != kept and unseal(led))
    t = Term("--ledger", f"{d}/fine", "--start-over"); t.ready(); check("when it opens, nothing is set aside", "nothing was set aside" in t.raw.decode("utf-8", "replace")); t.end()
def real_model():
    m = script("model.sh", """p=$(cat)
case "$p" in *"Contents you asked for"*) echo 'WRITE notes/short.txt | three ideas'; echo 'REMOVE notes/ideas.txt'; echo DONE;; *) echo 'Sure, let me look.'; echo 'READ notes/ideas.txt';; esac
""")
    t = Term("--ledger", f"{d}/two", "--model", m); t.shell().send(SCREEN["agent"] + "shorten my ideas\r")
    check("a model reads, then proposes", t.shows(*SCREEN["proposed"]), t.text)
    check("what it may not do is held", t.shows(SCREEN["held"]), t.text)
    t.send(SCREEN["apply"]); check("the person applies it", t.shows(SCREEN["applied"]), t.text); t.end()
def real_broken_model():
    t = Term("--ledger", f"{d}/three", "--model", "exit 1"); t.shell().send(SCREEN["agent"] + "anything\r"); check("a broken model is reported", t.shows(SCREEN["no model"]), t.text); t.end()
def real_log():
    """What came of each wish is written down, and nothing of what was said in it."""
    log = f"{d}/log.jsonl"; m = script("odd.sh", "cat > /dev/null; echo 'READ notes/zebra.txt'; echo DONE\n")
    t = Term("--ledger", f"{d}/four", "--model", m, "--log", log); t.shell().send(SCREEN["agent"] + "find my zebra\r")
    lines = lambda: [json.loads(l) for l in open(log).read().splitlines()]
    check("the log says what came of a wish", t.until(lambda: any("model" in json.dumps(l) for l in lines()), 8), lambda: open(log).read())
    t.end(); check("and none of its words", len(lines()) > 1 and "zebra" not in open(log).read(), lambda: open(log).read())
    check("nobody else may read it", os.stat(log).st_mode & 0o077 == 0, oct(os.stat(log).st_mode))
    r = subprocess.run([HEME, "--ledger", f"{d}/five", "--quiet", "--log", f"{d}/none/x"], capture_output=True, text=True, stdin=subprocess.DEVNULL); check("a log that can't be written is said at once", r.returncode == 2 and "can't write" in r.stdout + r.stderr, r)
def real_strain():
    """A computer that waits for its processor says so, and its helpers give way."""
    root = f"{d}/busy"; os.makedirs(f"{root}/proc/pressure"); zone = f"{root}/sys/class/thermal/thermal_zone0"; os.makedirs(zone)
    for path, text in ((f"{root}/proc/pressure/cpu", "some avg10=83.20 avg60=9.00 avg300=1.00 total=5\n"), (f"{root}/proc/pressure/memory", "some avg10=2.00 avg60=0.00 avg300=0.00 total=5\n"),
                       (f"{root}/proc/meminfo", "MemTotal:       16000000 kB\nMemFree:  9 kB\nMemAvailable:    8000000 kB\n"), (f"{zone}/temp", "45000\n")):
        with open(path, "w") as f: f.write(text)
    t = Term("--ledger", f"{d}/six", env={"HEME_STRAIN": root}); t.shell().send("work\r"); check("tells how strained it is", t.shows("83% busy", "put off"), t.text); t.end()
    out = f"{d}/gives"; m = script("gives.sh", f"cat > /dev/null; cat /proc/self/oom_score_adj > {out}; echo DONE\n")
    t = Term("--ledger", f"{d}/seven", "--model", m); t.shell().send(SCREEN["agent"] + "anything\r")
    check("without memory a helper goes first, not Heme", t.until(lambda: os.path.exists(out) and open(out).read().strip() == "500", 8) and open(f"/proc/{t.p.pid}/oom_score_adj").read().strip() != "500"); t.end()

def real_reminder():
    """A reminder a minute away: the card, the sound of a device with a speaker, and an answer by keys."""
    s = script("bell", f"exec cat > {d}/rung"); t = Term("--ledger", f"{d}/eight", "--no-net", "--speaker", s); t.ready().send("remind me to water the plants in 1 minute\r")
    check("a reminder is repeated back, and kept at once", t.shows("Reminds you in 1 minute", "Water the plants", "It is kept"), t.text); t.pump(3); quiet = not os.path.exists(f"{d}/rung")
    check("it rings when it is due", t.shows("done", "in 10 minutes", t=75), t.text); t.pump(1.5); n = os.path.getsize(f"{d}/rung") if os.path.exists(f"{d}/rung") else 0
    check("aloud, and not before", quiet and n > 20000 and any(open(f"{d}/rung", "rb").read()), (quiet, n))
    t.send("\t"); t.send("\r"); check("a press on done ends it", t.until(lambda: "in 10 minutes" not in t.text(), 5), t.text); t.end()

# --- the body alone ---
def start():
    t = Fake("--hub", "192.0.2.7:4000", env={"HEME_UTC_OFFSET": "-12600", "HEME_JOIN": "http://h:1/#fromenv"})
    out = t.lines(); order = re.findall(r"^(boot|seed|zone|hub|load|join)\b", out, re.M)
    check("the kernel gets its seed, zone, hub and invitation, in order", order == ["boot", "seed", "zone", "hub", "load", "join"], out)
    check("the zone is minutes, the hub as given", "\nzone 1230\n" in out and "\nhub 192.0.2.7:4000\n" in out, out)
    check("the invitation arrives", "\njoin http://h:1/#fromenv\n" in out, out)
    check("curl makes it a device with the net", " powers=2 " in out, out)
    check("the secret can't be read from outside", b"fromenv" not in open(f"/proc/{t.p.pid}/environ", "rb").read(), out)
    t.order("trap"); t.log(r"^load ", 2); seeds = t.log(r"^seed size=32 sum=(\d+)", 2)
    check("a restarted kernel gets a new seed", len(seeds) == 2 and seeds[0] != seeds[1], t.seen())
    check("switching off puts the terminal back", t.end(), lambda: t.raw[-300:])
    t = Fake("--no-net", "--join", "http://h:1/#fromargs", env={"HEME_UTC_OFFSET": "0"}); out = t.lines()
    check("--join and --no-net", "\njoin http://h:1/#fromargs\n" in out and " powers=0 " in out and "zone 1440" in out, out)
    check("--join is wiped from the process list", b"fromargs" not in open(f"/proc/{t.p.pid}/cmdline", "rb").read())
    t.order("get http://127.0.0.1:1/"); check("without the net a request is answered at once", t.log(r"^net 1 0 .*no way to the web"), t.seen()); t.end()
    t = Fake(env={"PATH": d}); check("no curl, no net", " powers=0 " in t.lines(), t.seen()); t.end()
    # Without HEME_UTC_OFFSET the clock is the computer's own: a reminder at 8 must ring at 8 here, not in London.
    from zoneinfo import ZoneInfo; from datetime import datetime
    east = lambda z: int(datetime.now(ZoneInfo(z)).utcoffset().total_seconds()) // 60
    for tz, want in [("Europe/Berlin", east("Europe/Berlin")), ("America/New_York", east("America/New_York")), ("Australia/Sydney", east("Australia/Sydney")),
                     (":Asia/Kathmandu", east("Asia/Kathmandu")), ("CET-1CEST,M3.5.0,M10.5.0/3", east("Europe/Berlin")), ("AEST-10AEDT,M10.1.0,M4.1.0/3", east("Australia/Sydney")),
                     ("<-03>3", -180), ("", 0), ("Nowhere/Atlantis", 0), ("../../etc/passwd", 0)]:
        t = Fake("--no-net", env={"TZ": tz}, keep=("HEME_UTC_OFFSET",)); out = t.lines()
        check(f"the time zone of TZ={tz!r} is {want} minutes", f"\nzone {want + 1440}\n" in out, out); t.end()
    for env, want in [({"LANG": "de_DE.UTF-8"}, "de_DE.UTF-8"), ({"LANG": "de_DE.UTF-8", "LC_ALL": "ar_EG.UTF-8"}, "ar_EG.UTF-8"), ({"LANGUAGE": "fr:en", "LANG": "es_ES.UTF-8"}, "fr")]:
        t = Fake("--no-net", env=env); out = t.lines()
        check(f"the kernel hears the terminal's language: {want}", f"\nnote @language {want}\n" in out, out); t.end()
    t = Fake("--no-net", keep=("HEME_UTC_OFFSET", "TZ")); out = t.lines()
    check("without TZ, /etc/localtime", not os.path.exists("/etc/localtime") or f"\nzone {east(os.path.realpath('/etc/localtime').split('zoneinfo/')[-1]) + 1440}\n" in out, out); t.end()
    r = subprocess.run([HEME, "--net", "no-such-program"], capture_output=True, text=True); check("a missing --net program is an error", r.returncode == 2 and "no-such-program" in r.stdout, r)
    r = subprocess.run([HEME, "--help"], capture_output=True, text=True); check("--help prefers the variable", r.returncode == 0 and "HEME_JOIN" in r.stdout, r)

def keys():
    t = Fake("--no-net"); had = len(t.lines())
    def after(data, last, gap=0):
        nonlocal had
        for part in data if isinstance(data, list) else [data]: t.send(part, gap or 0.005)
        t.until(lambda: re.search(last, t.lines()[had:], re.M)); out = t.lines()[had:]; had = len(t.lines()); return re.findall(r"^(?:key|pointer) .*$", out, re.M)
    got = after("\x1b[<0;5;7M\x1b[<32;6;7M\x1b[<32;8;9M\x1b[<0;8;9m", r"^pointer 2"); check("a drag is down, moves, up", got == ["pointer 0 4 6", "pointer 1 5 6", "pointer 1 7 8", "pointer 2 7 8"], got)
    got = after("\x1b[<64;5;7M\x1b[<65;5;7M\x1b[<2;5;7M\x1b[<2;5;7mz", r"^key 122"); check("the wheel turns pages, the right button asks for the menu", got == ["key 65543 0", "key 65544 0", "pointer 4 4 6", "key 122 0"], got)
    got = after(["\x1b[<0;12", ";3", "M", "\x1b", "[<0;12;3m"], r"^pointer 2"); check("a sequence may come in pieces", got == ["pointer 0 11 2", "pointer 2 11 2"], got)
    got = after("\x1b[200~a\x1b[31mb\r\nc\td\x03é\n\x1b[201~q", r"^key 113"); want = [f"key {ord(c)} 0" for c in "a[31mb\rc  déq"]
    check("pasted text is only text", got == want, got)
    got = after("\x1b[200~日🙂𐁁\x1b[201~𐁁q", r"^key 113"); check("a character with the number of a key is no key", got == [f"key {c} 0" for c in (0x65E5, 0x1F642, 0x210041, 0x210041, 113)], got)
    got = after([b"\xe2", b"\x82\xac"], r"^key 8364"); check("a letter may come in pieces", got == ["key 8364 0"], got)
    got = after(["\x1b"], r"^key 27", 0.1); check("Esc alone", got == ["key 27 0"], got)
    got = after("\x1bOP\x1b[15~\x1b[1;5C\x1bx\x1bX\x01\x1b[Z\x7f", r"^key 8 "); check("function keys and modifiers", got == ["key 65569 0", "key 65573 0", "key 65540 2", "key 120 4", "key 120 5", "key 97 2", "key 9 1", "key 8 0"], got)
    turns = lambda: int(re.search(r"\nvoluntary_ctxt_switches:\s+(\d+)", open(f"/proc/{t.p.pid}/status").read())[1])
    t.pump(1); n = turns(); time.sleep(3); n = turns() - n; check("sleeps while nothing happens", n <= 2, n)
    fcntl.ioctl(t.tty, termios.TIOCSWINSZ, struct.pack("HHHH", 20, 70, 0, 0)); check("follows the window's size", t.log(r"^resize cols=70 rows=20"), t.seen())
    check("time never goes back", "WENT BACK" not in t.lines()); t.end()

def ends():
    for sig in (signal.SIGTERM, signal.SIGHUP, signal.SIGINT, signal.SIGSEGV):
        t = Fake("--no-net"); t.p.send_signal(sig); check(f"{sig.name} puts the terminal back", t.wait() == 128 + sig and t.restored(), lambda: (t.p.returncode, t.raw[-300:])); t.close()
    t = Fake("--no-net")
    for i in range(6): t.order("trap"); t.log(r"^load ", i + 2, 1)
    check("a kernel that keeps crashing ends with a message", t.wait() == 3 and t.restored() and b"keeps crashing" in t.raw, lambda: t.raw[-300:]); t.close()

def link():
    hub = Hub(); t = Fake("--no-net"); t.order(f"dial localhost:{hub.port}")
    check("dials the hub over the raw pipe", t.log(r"^linked 1") and hub.count(lambda e: e.get("kind") == "raw") == 1, t.seen())
    check("the first frame is the kernel's", hub.count(lambda e: e.get("text") == "HEME1" + "r" * 32, term=t), hub.events)
    t.order("send hello hub"); check("frames go out", hub.count(lambda e: e.get("text") == "hello hub", term=t), hub.events)
    hub.order("send hello body"); check("frames come in", t.log(r"^in size=10 .* hello body$"), t.seen())
    hub.order("split in single bytes"); check("a frame in single bytes", t.log(r"^in size=15 .* in single bytes$"), t.seen())
    hub.order("big 65536"); check("the largest frame comes in whole", t.log(r"^in size=65536 sum=(\d+)") == [str(checksum(pattern(65536)))], t.seen())
    t.order("burst 100 65536"); n = hub.count(lambda e: e.get("size") == 65536, 100, term=t)
    sums = [e["sum"] for e in hub.events if e.get("size") == 65536]; check("6 MB go out whole and in order", n == 100 and sums[0] == checksum(pattern(65536)) and sums[99] == checksum(pattern(65536, 99)) and len(set(sums)) > 90, (n, sums[:3]))
    u = Fake("--no-net", "--ledger", f"{d}/peer", ledger=f"{d}/peer"); u.order(f"dial {hub.at}"); u.log(r"^linked 1"); hub.count(lambda e: e.get("size") == 37, 2, term=u)
    t.order("send to my peer"); check("two terminals in one room", u.log(r"^in .* to my peer$"), u.seen()); u.end()
    hub.order("cut"); check("a cut is noticed and mended", t.log(r"^linked ([01])", 3) == ["1", "0", "1"], t.seen())
    t.order("trap"); check("a restarted kernel is connected again", t.log(r"^load .*crashed=1\n(?:.*\n)*?linked (1)"), t.seen())
    t.order("send after the crash"); check("and can speak", hub.count(lambda e: e.get("text") == "after the crash", term=t), t.seen())
    n = len(t.log(r"^linked 0")); hub.order("bogus"); check("a frame that is too long ends the connection", len(t.log(r"^linked 0", n + 1)) == n + 1 and "\nin size=2147483647" not in t.lines(), t.seen())
    t.until(lambda: t.lines().rfind("linked 1") > t.lines().rfind("linked 0"))
    n = len(t.log(r"^linked 0")); t.order("dial "); check("an empty address hangs up", len(t.log(r"^linked 0", n + 1)) == n + 1, t.seen())
    opened = hub.count(lambda e: "open" in e); time.sleep(0.8); check("and stays so", hub.count(lambda e: "open" in e) == opened)
    hub.order("refuse"); time.sleep(0.1); t.order(f"dial {hub.at}"); t.pump(0.4); hub.order("accept"); check("keeps trying a hub that is not there yet", hub.count(lambda e: "open" in e, opened + 1, term=t) > opened, t.seen())
    check("leaves cleanly while connected", t.end()); hub.close()
def names():
    t = Fake("--no-net"); t.order("dial [::1]:80"); check("says it can't do IPv6", t.log(r"^note .*no IPv6"), t.seen())
    t.order("dial nonsense"); check("says what is not an address", t.log(r"^note .*not HOST:PORT"), t.seen())
    t.order("dial no-such-host.invalid:80"); check("says that a name is not known", t.log(r"^note .*no-such-host.*(knows that name|name server)", t=8), t.seen()); t.end()

def net():
    hub = Hub(); t = Fake(); web = f"http://{hub.at}"
    t.order(f"get {web}/hello"); check("curl reads a page", t.log(r"^net 1 200 size=18 (.*)") == ['{"hello": "world"}'], t.seen())
    t.order(f"get {web}/teapot"); check("other answers keep their status and lines", t.log(r"^net 2 418 size=15 short~and stout"), t.seen())
    t.order(f"get {web}/moved"); check("a redirect is refused", t.log(r"^net 3 0 .*not followed") and not any("after-redirect" in e.get("http", "") for e in hub.events), t.seen())
    t.order(f"get {web}/big"); check("a big answer is refused", t.log(r"^net 4 0 .*larger than 256 KB"), t.seen())
    t.order(f"get {web}/full"); check("256 KB is allowed", t.log(r"^net 5 200 size=262144 x"), t.seen())
    t.order("get http://127.0.0.1:1/"); check("a failure says why", t.log(r"^net 6 0 size=\d+ .*connect"), t.seen())
    t.order("get file:///etc/passwd"); t.order("get http://a/ -o x"); check("only web addresses", len(t.log(r"^net [78] 0 .*not a web address", 2)) == 2, t.seen())
    t.order(f"get {web}/{{a,b}}[1-3]"); check("no patterns in addresses", t.log(r"^net 9 404") and hub.count(lambda e: e.get("http", "").endswith("[1-3]")) == 1, hub.events)
    sent = [e["headers"] for e in hub.events if "http" in e]; check("no cookies, no referrer", not any("cookie" in h or "referer" in h for h in sent), sent)
    t.end(); hub.close()
def net_stub():
    s = script("stub", f"""for a; do echo "$a" >> {d}/args.$$; done; mv {d}/args.$$ {d}/args
for a; do u=$a; done
case $u in
  */sleep) echo $$ >> {d}/pids; sleep 0.5; printf 'late\\n200';;
  */hang) echo $$ >> {d}/hangs; sleep 60 & echo $! >> {d}/hangs; wait;;
  */flood) yes flood;;
  */bad) echo 'curl: (6) Could not resolve host: x' >&2; exit 6;;
  *) printf 'stub says hi\\n203';;
esac
""")
    os.makedirs(f"{d}/home"); open(f"{d}/home/.curlrc", "w").write("silent\n")
    t = Fake("--net", s, env={"HOME": f"{d}/home"}); url = "http://x/;touch$IFS$(id)`id`'\"&"; t.order(f"get {url}")
    check("--net runs another program", t.log(r"^net 1 203 size=12 stub says hi"), t.seen())
    args = open(f"{d}/args").read().split("\n")
    check("the address is one argument, after --", args[-3:] == ["--", url, ""], args)
    check("curl's own settings are off, limits on", args[0] == "-q" and all(a in args for a in ("--max-time", "--max-filesize", "=http,https", "--max-redirs")), args)
    t.order("get http://x/bad"); check("its error is passed on", t.log(r"^net 2 0 size=\d+ Could not resolve host: x$"), t.seen())
    t.order("get http://x/flood"); check("a flood is stopped", t.log(r"^net 3 0 .*larger than 256 KB"), t.seen())
    for _ in range(6): os.write(t.fd, b"get http://x/sleep\r")
    a = time.time(); t.send("z"); check("keys work while requests run", t.log(r"^key 122 0") and "late" not in t.lines(), t.seen())
    t.until(lambda: os.path.exists(f"{d}/pids") and len(open(f"{d}/pids").readlines()) >= 4); t.pump(0.1); n = len(open(f"{d}/pids").readlines())
    check("four at once, the rest wait", n == 4 and len(t.log(r"^net \d+ 200 .*late", 6)) == 6, (n, t.lines()[-1500:]))
    t.send("\r"); hangs = f"{d}/hangs"
    def hang():
        if os.path.exists(hangs): os.remove(hangs)
        t.order("get http://x/hang"); t.until(lambda: os.path.exists(hangs) and len(open(hangs).readlines()) == 2); return [int(p) for p in open(hangs)]
    pids = hang(); t.order("trap"); t.log(r"^load .*crashed=1"); check("a crash ends its requests", all(gone(p) for p in pids), pids); check("nothing of them reaches the new kernel", not t.log(r"^net 10 ", t=0.3), t.seen())
    pids = hang(); t.end(); check("leaving ends them too", all(gone(p) for p in pids), pids)
def net_slow():
    s = script("slow", f"echo $$ > {d}/slow.pid; exec sleep 60\n"); t = Fake("--net", s); a = time.time(); t.order("get http://x/")
    check("gives up after 15 seconds", t.log(r"^net 1 0 .*within 15 seconds", t=20) and 14 < time.time() - a < 18, t.seen()); check("and ends the program", gone(int(open(f"{d}/slow.pid").read()))); t.end()
def model():
    t = Fake("--no-net", "--model", f"echo $$ > {d}/model.pid; exec 0<&-; sleep 0.2; echo fine; trap '' TERM; exec >&-; while :; do sleep 0.1; done"); t.order("ask " + "long " * 50)
    check("a model that doesn't read its prompt is no harm", t.log(r"^reply fine"), t.seen())
    t.send("z"); check("a model that won't end doesn't stop the screen", t.log(r"^key 122 0", t=1), t.seen()); check("and is ended", gone(int(open(f"{d}/model.pid").read()), 4)); t.end()

# --- helper programs and sound ---
def pids(path, n): 
    end = time.time() + 5
    while time.time() < end:
        try:
            if len(got := [int(p) for p in open(path).read().split()]) >= n: return got
        except FileNotFoundError: pass
        time.sleep(0.02)
    return []
def tone(hz, seconds, rate): # a triangle in whole numbers
    n = int(rate * seconds); return b"".join(struct.pack("<h", int((abs((i * hz / rate) % 1 - 0.5) * 4 - 1) * 8000)) for i in range(n))
def helpers():
    path = script("my companion", f"""case $1 in
  ears) wc -c; env | grep -c HEME_JOIN; echo "$# args";;
  voice) cat;;
  offers) echo '{{"name":"open"}}';;
  needs) echo $$ >> {d}/needs; sleep 0.4; echo late;;
  do) r=$(cat); case $r in
    early) ;;
    leave) sleep 20 >/dev/null 2>&1 & echo $! > {d}/left; echo opened;;
    flood) yes 'more and more';;
    *) echo "did $r";;
  esac;;
esac
""")
    t = Fake("--no-net", "--companion", path, env={"HEME_JOIN": "http://h:1/#s"})
    check("a companion gives ears, voice and hands", " powers=28 " in t.lines(), t.seen())
    t.order("bigjob ears 3000000"); check("ears get all bytes, no secrets and one word", t.log(r"^job 1 200 .* 3000000~0~1 args~$"), t.seen())
    t.order("bigjob voice 3000000"); check("bytes pass both ways unchanged", t.log(r"^job 2 200 size=3000000 sum=(\d+)", t=15) == [str(checksum(bytes((k * 31 + (k >> 8)) & 255 for k in range(3000000))))], lambda: t.lines()[-300:])
    t.order("job offers"); check("offers", t.log(r'^job 3 200 .* {"name":"open"}~$'), t.seen())
    t.order("job do turn it off"); check("do gets the record", t.log(r"^job 4 200 .* did turn it off~$"), t.seen())
    t.order("job sing la"); check("an unknown kind is refused", t.log(r"^job 5 0 .*no helper program"), t.seen())
    t.order("job do leave"); t.log(r"^job 6 200 .* opened~$"); left = pids(f"{d}/left", 1); check("what a helper opened stays open", left and alive(left[0]), left); left and os.kill(left[0], 9)
    t.order("job do flood"); check("a flooding helper is stopped", t.log(r"^job 7 0 .*more than 20 MB", t=15), t.seen())
    for _ in range(5): os.write(t.fd, b"job needs\r")
    t.until(lambda: os.path.exists(f"{d}/needs") and len(open(f"{d}/needs").readlines()) >= 4); t.pump(0.1); n = len(open(f"{d}/needs").readlines())
    check("four at once, the rest wait", n == 4 and len(t.log(r"^job \d+ 200 .* late~", 5)) == 5, (n, t.lines()[-600:])); t.end()
    # It is a model too once `setup ai` left its mark, and not before.
    thinker = script("my thinker", """case $1 in think) read -r q; case $q in *write*) echo 'This needs a larger AI than the one on this computer.'; exit 1;; *) echo "SAY you said $q";; esac;; esac\n""")
    os.makedirs(f"{d}/data/heme-companion"); mark = f"{d}/data/heme-companion/thinks"
    t = Fake("--no-net", "--companion", thinker, env={"XDG_DATA_HOME": f"{d}/data"}); check("a companion without an AI is no model", " powers=28 " in t.lines(), t.seen()); t.end()
    open(mark, "w").close()
    t = Fake("--no-net", "--companion", thinker, env={"XDG_DATA_HOME": f"{d}/data"}); check("a companion with an AI is a model", " powers=29 " in t.lines(), t.seen())
    t.order("ask hello"); check("it answers", t.log(r"^reply SAY you said"), t.seen()); t.end()
    t = Fake("--no-net", "--companion", thinker, env={"XDG_DATA_HOME": f"{d}/data"})
    t.order("ask write"); check("and says why it can't", t.log(r"^reply FAIL .*larger AI"), t.seen()); t.end()
    t = Fake("--no-net", "--companion", thinker, "--model", "echo mine", env={"XDG_DATA_HOME": f"{d}/data"}); t.order("ask hello"); check("a model that was named goes first", t.log(r"^reply mine"), t.seen()); t.end()
def helper_words():
    s = script("words", 'cat >/dev/null; for a; do printf "[%s]" "$a"; done')
    t = Fake("--no-net", "--ears", f"{s} one 'two  words' \"it's\" $HOME *  a'b c'd ; id", "--hands", f"'{s}' x", env={"PATH": "/usr/bin:/bin"}); check("single helpers", " powers=20 " in t.lines(), t.seen())
    t.order("job ears"); check("words are split without a shell", t.log(r"^job 1 200 .*") and "[one][two  words][it's][$HOME][*][ab cd][;][id]" in t.lines(), t.seen())
    t.order("job do"); check("hands get the kind last", t.log(r"^job 2 200 .* \[x\]\[do\]$"), t.seen()); t.end()
    fails = script("fails", f"exec 0<&-; [ $1 = do ] && {{ echo 'no such window' >&2; echo more >&2; exit 3; }}; exit 7")
    t = Fake("--no-net", "--hands", fails); t.order("bigjob do 3000000"); check("one that ends early says why", t.log(r"^job 1 0 size=\d+ sum=\d+ no such window$"), t.seen())
    t.order("job offers"); check("or how", t.log(r"^job 2 0 .*ended with code 7"), t.seen()); t.end()
    r = subprocess.run([HEME, "--ears", "no-such-helper x"], capture_output=True, text=True); check("a missing helper is an error", r.returncode == 2 and "no-such-helper" in r.stdout, r)
def old_system():
    s = script("bring here", f"""case $1 in finds) echo "$# finds";; bring) cat; echo; echo gone >&2; exit 1;; shelf) q=$(cat); echo '{{"why":"no"}}'; echo complaint >&2; [ "$q" = fine ];; esac""")
    t = Fake("--no-net", "--bring", s); check("looking at an old system is a power", " powers=512 " in t.lines(), t.seen())
    t.order("job finds"); check("finds", t.log(r"^job 1 200 .* 1 finds~$"), t.seen()); t.order("job bring x"); check("a find that can't be brought says why", t.log(r"^job 2 0 .* gone$"), t.seen())
    t.order("job shelf fine"); check("a shelf answers", t.log(r'^job 3 200 .* {"why":"no"}~$'), t.seen()); t.order("job shelf bad"); check("a refusal is its answer, not its complaint", t.log(r'^job 4 0 .* {"why":"no"}~$'), t.seen()); t.end()
def helper_hangs():
    s = script("stubborn", f"trap '' TERM; echo $$ >> {d}/$1.pid; (trap '' TERM; echo $(exec sh -c 'echo $PPID') >> {d}/$1.pid; while :; do sleep 1; done) & while :; do sleep 1; done")
    t = Fake("--no-net", "--hands", s); a = time.time(); t.order("job offers"); t.order("job offers")
    got = pids(f"{d}/offers.pid", 2); check("a helper that hangs ends after 30 seconds", t.log(r"^job 1 0 .*within 30 seconds", t=35) and 29 < time.time() - a < 33, t.seen()); check("with all it started, whatever it ignores", got and all(gone(p) for p in got), got)
    t.order("job needs"); got = pids(f"{d}/needs.pid", 2); t.order("trap"); t.log(r"crashed=1"); check("a crash ends helpers", got and all(gone(p) for p in got), (got, t.lines()[-900:]))
    t.end()
def microphone():
    open(f"{d}/tone", "wb").write(tone(440, 1, 16000))
    s = script("mic", f"echo $$ >> {d}/mic.pid; dd if={d}/tone bs=333 2>/dev/null; trap '' TERM; while :; do sleep 0.1; done"); t = Fake("--no-net", "--mic", s)
    check("a microphone is a power", " powers=32 " in t.lines(), t.seen()); t.pump(0.2); check("and is off until asked for", not os.path.exists(f"{d}/mic.pid"))
    t.order("listen on"); t.pump(1.5); t.order("listen off"); got = t.log(r"^heard size=(\d+) most=(\d+) rises=(\d+) peak=(\d+) jump=(\d+)"); size, most, rises, peak, jump = map(int, got[0] if got else [0] * 5)
    check("a tone arrives whole", size == 32000 and most <= 8192 and 438 <= rises <= 441 and 7900 < peak <= 8000 and jump < 1000 and "BAD SOUND" not in t.lines(), got)
    check("the microphone ends when it is no longer wanted", all(gone(p, 4) for p in pids(f"{d}/mic.pid", 1)))
    t.end()
    t = Fake("--no-net", "--mic", "yes"); t.order("listen on"); t.pump(0.6); t.send("z"); check("a flooding one doesn't drown the rest", t.log(r"^key 122", t=1)); t.send("\r"); t.order("listen off"); got = t.log(r"^heard size=(\d+)"); check("and is slowed down", got and 20000 < int(got[0]) < 200000, got); t.end()
    s = script("nomic", f"echo x >> {d}/tries; echo 'no such device' >&2; exit 1"); t = Fake("--no-net", "--mic", s); t.order("listen on"); check("a broken one says why", t.log(r"^note .*microphone program stopped: no such device"), t.seen()); t.pump(0.4)
    check("once, until it is asked for again", len(open(f"{d}/tries").readlines()) == 1); t.order("listen off"); t.order("listen on"); t.log(r"^note ", 2); check("and then it is tried again", len(open(f"{d}/tries").readlines()) == 2); t.end()
    t = Fake("--no-net"); t.order("listen on"); check("without one it says what to do", t.log(r"^note .*--mic"), t.seen()); t.end()
def speaker():
    want = b"".join(struct.pack("<h", (k - 10 if (k := i % 40) < 20 else 30 - k) * 800) for i in range(24000))
    s = script("speaker", f"echo $$ > {d}/speaker.pid; exec cat > {d}/said"); t = Fake("--no-net", "--speaker", s)
    check("a speaker is a power", " powers=64 " in t.lines(), t.seen()); a = time.time(); t.order("play 10 4800"); t.pump(0.4); half = os.path.getsize(f"{d}/said")
    check("sound is given in time, not at once", 9600 <= half <= 35000, half); who = pids(f"{d}/speaker.pid", 1); check("the speaker ends after the last sound", gone(who[0], 4) and time.time() - a > 1); check("every sample arrives", open(f"{d}/said", "rb").read() == want)
    t.order("play 100 4800"); t.pump(0.5); t.order("hush"); t.pump(0.3); n = os.path.getsize(f"{d}/said"); t.pump(0.3); check("falls silent when the kernel does", n == os.path.getsize(f"{d}/said") and n < 60000, n); t.end()
    t = Fake("--no-net", "--speaker", script("nospeaker", "echo 'no card' >&2; exit 1")); t.order("play 200 4800"); check("a broken speaker says why", t.log(r"^note .*speaker program stopped: no card"), t.seen()); t.pump(0.3); t.order("job x"); check("and the kernel isn't kept waiting", t.log(r"^job 1 0") and len(t.log("^note (?!@language)")) == 1, t.seen()); t.end()
    t = Fake("--no-net"); t.order("unlock"); check("a terminal proves nothing", t.log(r"^unlocked 0$"), t.seen()); t.end()

def bell():
    t = Fake("--no-net"); n = t.raw.count(b"\a"); t.order("ringing on"); t.pump(4.5); many = t.raw.count(b"\a") - n; t.order("ringing off"); t.pump(0.5); n = t.raw.count(b"\a"); t.pump(2.5)
    check("without a speaker the terminal's own bell rings, until it is answered", 2 <= many <= 3 and t.raw.count(b"\a") == n, many); t.end()
    t = Fake("--no-net", "--speaker", script("still", "exec cat > /dev/null")); t.order("ringing on"); t.pump(1); check("with one it doesn't", b"\a" not in t.raw); t.end()

def quiet():
    hub = Hub(); led = f"{d}/quiet"; open(led, "w").write(f"cmd dial {hub.at}\n"); s = script("lend", "echo lent")
    run = lambda *a, exe=FAKE: subprocess.Popen([exe, "--quiet", "--no-net", "--ledger", led, *a], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True)
    p = run("--ears", s); check("without a terminal it connects", hub.count(lambda e: e.get("size") == 37) == 1, hub.events)
    text = lambda: open(led, encoding="latin1").read()
    def log(pattern, t=5):
        end = time.time() + t
        while not re.search(pattern, text(), re.M) and time.time() < end: time.sleep(0.02)
        return re.search(pattern, text(), re.M)
    check("on a grid of 120 by 40", "boot cols=120 rows=40" in text(), text)
    hub.order("send run job ears"); check("lends its helpers", log(r"^job 1 200 .* lent~"), text)
    q = run(); out, err = q.communicate(timeout=5); check("one at a time for each ledger", q.returncode == 4 and b"already running" in err, (q.returncode, err))
    t = Term("--ledger", led, exe=FAKE); check("in a terminal too", t.wait() == 4 and b"already running" in t.raw, t.raw); t.close()
    q = run("--ledger", f"{d}/other"); time.sleep(0.3); check("another ledger is no problem", q.poll() is None); q.send_signal(signal.SIGINT); check("Ctrl C ends it cleanly", q.wait(5) == 0)
    hub.order("send run trap"); hub.count(lambda e: e.get("size") == 37, 2); hub.order("cut"); time.sleep(1.2); p.send_signal(signal.SIGTERM); out, err = p.communicate(timeout=5); err = err.decode()
    check("SIGTERM ends it cleanly", p.returncode == 0, (p.returncode, err)); check("nothing on stdout, a line for each event on stderr", out == b"" and all(l.startswith("heme: ") for l in err.splitlines()) and all(w in err for w in ("started", "connected to", "helper started: ears", "helper done", "crashed", "connection lost", "stopped")), (out[:80], err))
    p = run(); time.sleep(0.3); check("then the ledger is free again", p.poll() is None); p.terminate(); p.wait(5); hub.close()

def guarded(f):
    try: f()
    except Exception: check(f.__name__, False, traceback.format_exc())
threads = [threading.Thread(target=guarded, args=(f,)) for f in (real_ledger, real_sealed, real_model, real_broken_model, real_log, real_strain, real_reminder, start, keys, ends, link, names, net, net_stub, net_slow, model, helpers, helper_words, old_system, helper_hangs, microphone, speaker, bell, quiet)]
for t in threads: t.start()
for t in threads: t.join()
shutil.rmtree(d, ignore_errors=True); print("failed:", bad); sys.exit(bad > 0)
