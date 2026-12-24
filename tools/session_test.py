#!/usr/bin/env python3
"""Drives the desktop body with real programs and no screen. Most of it runs on a fake kernel
(session_test.c), which writes down what the body tells it and does what a note orders."""
import atexit, json, os, re, shutil, signal, socket, stat, subprocess, sys, tempfile, time, traceback
from PIL import Image
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT = f"{ROOT}/out/session"; SHOTS = f"{OUT}/shots"
bad = 0
def check(name, passed, seen=""):
    global bad
    print(("ok   " if passed else "FAIL ") + name, flush=True)
    if not passed: bad += 1; print("     " + str(seen() if callable(seen) else seen)[-3000:], flush=True)
    return passed

KEYS = {c: 2 + i for i, c in enumerate("1234567890-=")} | {c: 16 + i for i, c in enumerate("qwertyuiop[]")} | {c: 30 + i for i, c in enumerate("asdfghjkl;'`")} | {c: 44 + i for i, c in enumerate("zxcvbnm,./")} | \
    {" ": 57, "\n": 28, "\t": 15, "tab": 15, "\\": 43, "ctrl": 29, "shift": 42, "alt": 56, "super": 125, "esc": 1, "back": 14, "left": 105, "right": 106, "up": 103, "down": 108, "insert": 110, "f9": 67}
UPPER = dict(zip('!@#$%^&*()_+{}:"~|<>?', "1234567890-=[];'`\\,./"))
LEFT, RIGHT, MIDDLE = 272, 273, 274

class Session:
    n = 0
    def __init__(s, *args, kernel="fake", programs={}, env={}, w=1280, h=720, scale=1.0, cages="", keep=None):
        Session.n += 1; s.d = keep or tempfile.mkdtemp(prefix=f"heme{Session.n}-", dir="/tmp"); s.kernel = kernel
        s.home, s.run_dir, s.ledger = f"{s.d}/home", f"{s.d}/run", f"{s.d}/ledger"
        for p in (f"{s.home}/.local/share/applications", f"{s.home}/.config/heme", s.run_dir): os.makedirs(p, exist_ok=True)
        os.chmod(s.run_dir, 0o700)
        for name, text in programs.items():
            with open(f"{s.home}/.local/share/applications/{name}.desktop", "w") as f: f.write("[Desktop Entry]\n" + ("" if "Type=" in text else "Type=Application\n") + (text if "Name=" in text else f"Name={name}\n" + text) + "\n")
        if cages:
            with open(f"{s.home}/.config/heme/cages", "w") as f: f.write(cages)
        s.env = {"PATH": "/usr/local/bin:/usr/bin:/bin", "LANG": "C.UTF-8", "HOME": s.home, "XDG_RUNTIME_DIR": s.run_dir, "XDG_DATA_DIRS": "/usr/share", "WLR_BACKENDS": "headless", "WLR_RENDERER": "pixman", "WLR_LIBINPUT_NO_DEVICES": "1",
                 "HEME_PROBE": f"{s.d}/probe", "GSK_RENDERER": "cairo", "GTK_A11Y": "none", "NO_AT_BRIDGE": "1", "HEME_SECRET": "circle-secret", "SOME_API_KEY": "model-secret", **env}
        s.errors = open(f"{s.d}/log", "ab"); s.children = []
        s.p = subprocess.Popen([f"{OUT}/heme-session-{kernel}", "--ledger", s.ledger, *args], env=s.env, stdin=subprocess.DEVNULL, stdout=s.errors, stderr=s.errors)
        atexit.register(s.kill); s.door = socket.socket(socket.AF_UNIX, socket.SOCK_SEQPACKET); s.door.settimeout(20)
        if not s.until(lambda: "ready on" in s.said(), 10): raise RuntimeError("did not start: " + s.said())
        s.display = re.findall(r"ready on (\S+)", s.said())[-1]; s.door.connect(f"{s.d}/probe")
        if (w, h, scale) != (1280, 720, 1.0): s.cmd(f"screen {w} {h} {scale}")
    def said(s): return open(f"{s.d}/log", errors="replace").read()
    def cmd(s, text):
        try: s.door.send(text.encode()); return s.door.recv(1 << 14).decode()
        except (ConnectionResetError, BrokenPipeError): return "" # it ended
    def until(s, f, t=8):
        end = time.time() + t
        while not (r := f()) and time.time() < end and s.p.poll() is None: time.sleep(0.03)
        return r or f()
    def log(s):
        try: return open(s.ledger, "rb").read().decode("utf-8", "replace")
        except FileNotFoundError: return ""
    def saw(s, pattern, times=1, t=8): return s.until(lambda: len(re.findall(pattern, s.log(), re.M)) >= times and re.findall(pattern, s.log(), re.M), t)
    def order(s, text): return s.cmd("tell !" + text)
    def list(s):
        """id: (shown, x, y, focused, line)"""
        r = {}
        for l in s.cmd("list").split("\n")[1:]:
            if m := re.match(r"(\d+) (shown|hidden) (\d+) (\d+) (\* )?(.*)", l): r[int(m[1])] = (m[2] == "shown", int(m[3]), int(m[4]), bool(m[5]), m[6])
        return r
    def key(s, *names):
        for n in names: s.cmd(f"key {KEYS[n]} 1")
        for n in reversed(names): s.cmd(f"key {KEYS[n]} 0")
    def type(s, text):
        for c in text:
            if c.isupper(): s.key("shift", c.lower())
            elif c in UPPER: s.key("shift", UPPER[c])
            else: s.key(c)
    def click(s, x, y, button=LEFT): s.cmd(f"move {x} {y}"); s.cmd(f"button {button} 1"); s.cmd(f"button {button} 0")
    def shot(s, name, wait=0.4):
        time.sleep(wait); os.makedirs(SHOTS, exist_ok=True); path = f"{SHOTS}/{name}.png"; r = s.cmd(f"shot {path}")
        if r != "ok": raise RuntimeError(r)
        return Image.open(path).convert("RGB")
    def client(s, *argv, env={}, **kw):
        p = subprocess.Popen(argv, env={**s.env, "WAYLAND_DISPLAY": s.display, **env}, stdin=kw.pop("stdin", subprocess.DEVNULL), stdout=kw.pop("stdout", s.errors), stderr=kw.pop("stderr", s.errors), start_new_session=True, **kw)
        s.children.append(p); return p
    def guests(s, n, t=15): return s.until(lambda: len(s.list()) == n, t) and s.list()
    def job(s, kind, record=""):
        had = len(re.findall(r"^job ", s.log(), re.M)); s.order(f"job {kind} {record if isinstance(record, str) else json.dumps(record)}")
        r = s.saw(r"^job (\d+) (\d+) \d+ (.*)$", had + 1, 15); return (int(r[-1][1]), r[-1][2]) if r else (0, "no answer")
    def do(s, name, **args): return s.job("do", {"id": "t1", "name": name, "args": args})
    def alive(s): return s.p.poll() is None
    def end(s, t=6):
        s.order("off"); 
        try: s.p.wait(t)
        except subprocess.TimeoutExpired: return None
        return s.p.returncode
    def kill(s):
        for p in s.children:
            if p.poll() is None:
                try: os.killpg(p.pid, signal.SIGKILL)
                except ProcessLookupError: pass
        if s.alive(): s.p.kill()
    def __enter__(s): return s
    def __exit__(s, *a):
        if a[0]: print(s.said()[-3000:]); print(s.log()[-2000:])
        s.kill(); s.p.wait()

# A small GTK program: a list that opens downwards from the bottom edge, a dialog, an entry.
GTK = f"{tempfile.gettempdir()}/heme-gtk.py"
with open(GTK, "w") as f: f.write('''
import sys, gi, os
gi.require_version("Gtk", "4.0"); from gi.repository import Gtk, Gdk, GLib
how = sys.argv[1]
def go(app):
    if how == "many":
        def more(): w = Gtk.ApplicationWindow(application=app, title="more"); w.present(); return True
        w = Gtk.ApplicationWindow(application=app, title="first"); w.present(); GLib.timeout_add(20, more); return
    w = Gtk.ApplicationWindow(application=app, title="Budget \\u00e4\\n\\x1b[31m", default_width=420, default_height=260)
    b = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8); w.set_child(b)
    e = Gtk.Entry(); b.append(e); e.connect("changed", lambda e: open(sys.argv[2], "w").write(e.get_text()))
    if how == "dialog":
        def ask(*a):
            d = Gtk.Window(transient_for=w, modal=True, title="Sure?", default_width=300, default_height=120, resizable=False)
            ok = Gtk.Button(label="Yes"); ok.connect("clicked", lambda *a: d.destroy()); d.set_child(ok); d.present()
        GLib.timeout_add(600, ask)
    if how == "full": GLib.timeout_add(700, lambda: w.fullscreen() and False)
    if how == "title":
        n = [0]
        def next(): n[0] += 1; w.set_title("t%d" % n[0]); return True
        GLib.timeout_add(1, next)
    if how == "awake": GLib.timeout_add(300, lambda: app.inhibit(w, Gtk.ApplicationInhibitFlags.IDLE, "film") and False)
    s = Gtk.Box(vexpand=True); b.append(s)
    d = Gtk.DropDown.new_from_strings(["row %d" % i for i in range(12)]); b.append(d); w.present()
app = Gtk.Application(application_id="org.heme.test"); app.connect("activate", go); app.run([])
''')
def near(c, want, by=40): return all(abs(a - b) <= by for a, b in zip(c, want))
def differ(a, b, box=None):
    from PIL import ImageChops
    d = ImageChops.difference(a.crop(box) if box else a, b.crop(box) if box else b); return d.getbbox()
def read(path):
    try: return open(path).read()
    except FileNotFoundError: return ""
def script(path, text):
    with open(path, "w") as f: f.write("#!/bin/sh\n" + text + "\n")
    os.chmod(path, 0o755)
def running(pattern): return [int(p) for p in os.listdir("/proc") if p.isdigit() and pattern in read(f"/proc/{p}/cmdline").replace("\0", " ") and " Z " not in read(f"/proc/{p}/stat")]

def places():
    with Session(programs={"term": "Name=Terminal\nExec=foot", "two": "Exec=foot"}) as s:
        check("the kernel hears of programs", s.saw(r"\|term~Terminal\|"), s.log)
        check("it is told that guests and hands are possible", s.saw(r"^boot \d+ \d+ 232[0-3]"), s.log)
        s.order("start term"); s.guests(1); g = s.saw(r"^guest 1  1 (\d+) (\d+) term\|foot")
        check("a guest comes with its wanted size, program and title", g and g[0] == ("700", "500"), s.log)
        s.order("manual"); s.order("place 1 10 5 40 12"); time.sleep(0.6); s.type(f"stty size > {s.d}/size\n"); s.until(lambda: read(f"{s.d}/size"))
        im = s.shot("place")
        check("it fills exactly the cells it was given", near(im.getpixel((101, 101)), (36, 36, 36), 12) and near(im.getpixel((498, 338)), (36, 36, 36), 12) and not near(im.getpixel((97, 200)), (36, 36, 36), 12) and not near(im.getpixel((503, 200)), (36, 36, 36), 12), [im.getpixel(p) for p in ((101, 101), (498, 338), (97, 200), (503, 200))])
        rows, cols = map(int, read(f"{s.d}/size").split() or (0, 0)); check("and knows the size", 60 <= cols <= 66 and 16 <= rows <= 19, (rows, cols))
        s.order("place 1 60 5 40 12"); time.sleep(0.05); a = s.shot("moving", 0); time.sleep(0.4); b = s.shot("moved", 0)
        check("it glides to a new place", differ(a, b) and near(b.getpixel((601, 101)), (36, 36, 36), 12), "")
        s.order("hide 1"); im = s.shot("hidden"); check("hide takes it off the glass", not near(im.getpixel((700, 200)), (36, 36, 36), 8) and not s.list()[1][0], s.list)
        s.order("place 1 0 0 9999 9999"); check("a place larger than the glass is cut", s.until(lambda: s.list()[1][0]) and s.list()[1][1] == 64, s.list)
        s.order("lines place 77 1 1 5 5|focus 999|close 88|hide x|place 1|nonsense|place 1 1 1 0 0"); check("odd orders are survived", s.alive() and s.cmd("list"))
        s.order("place 1 2 2 50 20"); s.order("start nothere"); check("an unknown program is explained", s.saw(r"^note There is no program nothere"), s.log)

def keys():
    with Session(programs={"a": "Exec=foot", "b": "Exec=foot"}) as s:
        s.key("a"); check("without a guest the kernel gets the keys", s.saw(r"^key 97 0"), s.log)
        s.key("shift", "1"); s.key("ctrl", "s"); s.key("shift", "tab"); check("with their meaning", s.saw(r"^key 33 0") and s.saw(r"^key 115 2") and s.saw(r"^key 9 1"), s.log)
        s.cmd(f"key {KEYS['b']} 1"); time.sleep(0.7); s.cmd(f"key {KEYS['b']} 0"); n = len(re.findall(r"^key 98 0", s.log(), re.M)); time.sleep(0.3)
        check("a held key repeats, and stops", 4 <= n <= 12 and len(re.findall(r"^key 98 0", s.log(), re.M)) <= n + 1, n)
        s.order("start a"); s.guests(1); s.order("start b"); s.guests(2); time.sleep(0.5); had = s.log().count("\nkey ")
        s.type(f"echo b > {s.d}/b\n"); check("the focused guest gets the keys", s.until(lambda: read(f"{s.d}/b") == "b\n"), s.log)
        check("and the kernel none of them", s.log().count("\nkey ") == had, s.log)
        s.click(200, 200); check("a click on another guest is told to the kernel, which gives the focus", s.until(lambda: s.list()[1][3]), s.list)
        s.type(f"echo a > {s.d}/a\n"); check("then that one gets the keys", s.until(lambda: read(f"{s.d}/a") == "a\n"), s.log)
        s.key("super", "k"); check("Super with a key is always the kernel's", s.saw(r"^key 107 8"), s.log)
        s.key("super"); check("a short tap on Super opens the prompt", s.saw(r"^key 32 8"), s.log)
        n = len(re.findall(r"^key 32 8", s.log(), re.M)); s.cmd("key 125 1"); time.sleep(0.6); s.cmd("key 125 0"); s.cmd("key 125 1"); s.cmd("button 272 1"); s.cmd("button 272 0"); s.cmd("key 125 0"); time.sleep(0.2)
        check("a long one or one with a click does not", len(re.findall(r"^key 32 8", s.log(), re.M)) == n, s.log)
        s.click(640, 10); check("a click on the glass goes to the kernel", s.saw(r"^pointer 0 64 0") and s.saw(r"^pointer 2 64 0") and s.until(lambda: "keys 0" in s.cmd("list")), s.log)
        s.click(640, 10, 273); check("the right button asks for the menu", s.saw(r"^pointer 4 64 0"), s.log)
        s.cmd("move 300 5"); s.cmd("button 272 1"); s.cmd("move 420 5"); s.cmd("move 5000 5000"); s.cmd("button 272 0"); check("a drag stays with the kernel, and inside the glass", s.saw(r"^pointer 1 42 0") and s.saw(r"^pointer 2 127 35"), s.log)
        s.cmd("move 640 10"); s.cmd("wheel 1"); s.cmd("wheel -1"); check("the wheel turns pages", s.saw(r"^key 65544 0") and s.saw(r"^key 65543 0"), s.log)
        s.cmd("touch 0 5 100 10"); s.cmd("touch 1 5 210 30"); s.cmd("touch 2 5 0 0"); check("a finger is a pointer", s.saw(r"^pointer 0 10 0") and s.saw(r"^pointer 1 21 1") and s.saw(r"^pointer 2 21 1"), s.log)
        s.cmd("touch 0 6 900 300"); s.cmd("touch 2 6 0 0"); check("and gives a guest the focus", s.until(lambda: s.list()[2][3]), s.list)

def talking():
    heard = "/tmp/heme-heard"; script("/tmp/heme-mic", f"echo on >> {heard}; exec cat /dev/zero")
    with Session("--mic", "/tmp/heme-mic", programs={"t": "Exec=foot"}) as s:
        check("a microphone is told", s.saw(r"^boot \d+ \d+ 235[2-5]"), s.log)
        s.cmd("key 67 1"); time.sleep(0.8); down = len(re.findall(r"^key 65577 0", s.log(), re.M)); early = "key 65609" in s.log(); s.cmd("key 67 0")
        check("F9 goes down once however long it is held, and up", down == 1 and not early and s.saw(r"^key 65609 0"), s.log)
        s.order("start t"); s.guests(1); s.until(lambda: s.list()[1][3]); had = s.log().count("\nkey "); s.key("f9"); time.sleep(0.2); check("a window in focus gets a plain F9", s.log().count("\nkey ") == had, s.log)
        s.key("super", "f9"); check("Super with F9 talks also then", s.saw(r"^key 65577 8") and s.saw(r"^key 65609 0", 2), s.log)
    script("/tmp/heme-any", "exit 0"); os.makedirs("/tmp/heme-bin", exist_ok=True); script("/tmp/heme-bin/arecord", "exit 0"); script("/tmp/heme-bin/aplay", "exit 0")
    with Session("--companion", "/tmp/heme-any", env={"PATH": "/tmp/heme-bin:/usr/bin:/bin"}) as s: check("with a companion the usual sound programs are used", s.saw(r"^boot \d+ \d+ 24(2[89]|3[01])"), s.log)

def windows():
    with Session(programs={"g": f"Exec=python3 {GTK} popup /tmp/heme-entry"}) as s:
        s.order("start g"); s.guests(1, 20); time.sleep(1); check("a title is one clean line", s.saw(r"^guest 1  1 \d+ \d+ g\|Budget ä \[31m$"), s.log)
        s.order("manual"); s.order("place 1 80 18 46 16"); time.sleep(0.6); before = s.shot("popup-before"); s.click(900, 660); im = s.shot("popup", 0.8)
        box = differ(before, im); check("a menu near the edge opens upwards and stays on the screen", box and box[1] < 560 and box[3] <= 720 and box[2] <= 1280, box)
        s.click(100, 100); after = s.shot("popup-gone", 0.6); left = differ(before, after, (0, 0, 1280, 340)); check("a click elsewhere closes it", not left, left)
        s.order("focus 1"); s.click(900, 660); time.sleep(0.6); s.order("focus 0"); im = s.shot("popup-focus", 0.6); check("and so does losing the focus", not differ(before, im, (0, 0, 1280, 340)), "")
        s.order("close 1"); check("close closes it", s.guests(0) == {} and s.saw(r"^guest 1  0 0 0"), s.log)
    with Session(programs={"g": f"Exec=python3 {GTK} dialog {tempfile.gettempdir()}/heme-entry"}) as s:
        s.order("start g"); s.guests(1, 20); s.order("manual"); s.order("place 1 20 4 60 24"); before = s.shot("dialog-before", 0.2); time.sleep(1.5); im = s.shot("dialog")
        box = differ(before, im); check("a dialog stands in the middle of its window", box and len(s.list()) == 1 and abs((im.getpixel((500, 320))[0] + 0)) > 150, (box, s.list()))
        check("and the kernel has one guest", len(set(re.findall(r"^guest (\d+)", s.log(), re.M))) == 1, s.log)
        s.key("\n"); time.sleep(0.6); im = s.shot("dialog-gone"); check("its keys go to the dialog, and back when it ends", "keys 1" in s.cmd("list"), s.list)
        s.type("Hi"); check("the window has them again", s.until(lambda: read(f"{tempfile.gettempdir()}/heme-entry") == "Hi"), "")

    with Session(programs={"g": f"Exec=python3 {GTK} full {tempfile.gettempdir()}/heme-entry"}) as s:
        s.order("start g"); s.guests(1, 20); check("a window that wants the whole glass says so, and the kernel decides", s.saw(r"^guest 1  17 "), s.log)

def clipboard():
    entry = "/tmp/heme-clip"; read(entry) and os.unlink(entry)
    with Session(programs={"g": f"Exec=python3 {GTK} plain {entry}", "t": "Exec=foot"}) as s:
        s.order("start g"); s.guests(1, 20); time.sleep(1); s.type("copied words"); s.until(lambda: read(entry) == "copied words"); s.key("ctrl", "a"); s.key("ctrl", "c")
        s.order("start t"); s.guests(2); time.sleep(0.6); s.type(f"cat > {s.d}/pasted\n"); s.cmd("key 29 1"); s.cmd("key 42 1"); s.cmd("key 47 1"); s.cmd("key 47 0"); s.cmd("key 42 0"); s.cmd("key 29 0"); time.sleep(0.3); s.type("\n"); s.key("ctrl", "d")
        check("the clipboard passes between guests", s.until(lambda: read(f"{s.d}/pasted") == "copied words\n"), lambda: read(f"{s.d}/pasted"))
        s.type(f"cat > {s.d}/primary\n"); s.cmd("move 900 200"); s.cmd("button 274 1"); s.cmd("button 274 0"); time.sleep(0.3); s.type("\n"); s.key("ctrl", "d")
        check("and so does what is only selected", s.until(lambda: read(f"{s.d}/primary") == "copied words\n"), lambda: read(f"{s.d}/primary"))
        check("Heme has seen none of it", "copied" not in s.log() and "key 99 0" not in s.log(), s.log)
        s.order("focus 0"); s.until(lambda: "keys 0" in s.cmd("list")); s.key("ctrl", "v"); check("until the person pastes", s.saw(r"^key 99 0  ?0?.*\nkey 111 0", 1) or s.saw(r"^key 119 0"), s.log)

def x11():
    with Session(programs={"clock": "Exec=xclock", "xt": "Exec=xterm"}) as s:
        s.order("start clock"); g = s.guests(1, 20); check("an old X11 program is a guest", g and g[1][4].startswith("clock - "), g)
        s.order("manual"); s.order("place 1 4 3 40 14"); im = s.shot("x11", 1); check("and is resized", near(im.getpixel((45, 65)), (255, 255, 255)) and near(im.getpixel((435, 335)), (255, 255, 255)), [im.getpixel(p) for p in ((45, 65), (435, 335))])
        s.order("start xt"); s.guests(2); s.order("place 2 50 3 70 30"); time.sleep(0.8); s.type(f"echo X > {s.d}/x; stty size > {s.d}/xs\n"); check("typing reaches it", s.until(lambda: read(f"{s.d}/x") == "X\n"), s.log)
        before = s.shot("x11-before"); s.cmd("move 700 200"); s.cmd("key 29 1"); s.cmd("button 272 1"); im = s.shot("x11-menu", 0.6); box = differ(before, im); s.cmd("button 272 0"); s.cmd("key 29 0"); check("its menus open at the pointer", box and abs((box[0] + box[2]) / 2 - 700) < 20 and 180 <= box[1] <= 215, box)
        s.order("close 1"); check("close works", s.guests(1) and 2 in s.list(), s.list)
        s.order("trap"); check("an X11 guest lives through a crash of the kernel", s.saw(r"^guest 2  1", 2) and s.alive(), s.log)
    with Session("--no-x11", programs={"t": "Exec=foot"}) as s: s.order("start t"); s.guests(1); check("X11 can be left out", "DISPLAY=:" not in read(f"/proc/{running('foot')[0]}/environ").replace("WAYLAND_DISPLAY", ""), "")

def bad_guests():
    with Session(programs={"t": "Exec=foot", "many": f"Exec=python3 {GTK} many", "title": f"Exec=python3 {GTK} title /tmp/x", "false": "Exec=sh -c \"exit 3\""}) as s:
        s.order("start t"); s.guests(1); pid = running("foot")[0]; os.kill(pid, signal.SIGSTOP)
        for i in range(400): s.cmd(f"move {300 + i % 50} 300")
        check("a guest that hangs is marked", s.saw(r"^guest 1  3 \d+ \d+ t\|foot$", t=15), s.log)
        s.key("super", "k"); check("while Heme goes on", s.saw(r"^key 107 8"), s.log)
        s.order("close 1"); check("and closing it ends it", s.guests(0, 12) == {} and not running("foot"), s.list)
        s.order("start title"); s.guests(1, 20); time.sleep(3); n = len(re.findall(r"^guest 2  1", s.log(), re.M)); check("a title that never rests is told calmly", 3 < n < 40, n); s.order("close 2"); s.guests(0)
        s.order("start many"); check("a guest that opens window after window is sent away", s.until(lambda: "too many windows" in s.said(), 25) and s.guests(0) == {}, s.said)
        s.order("start t"); check("and the next one is fine", len(s.guests(1)) == 1, s.list)
        s.order("start false"); check("a program that ends at once is explained", s.saw(r"^note false stopped right after"), s.log)

def crash():
    with Session(programs={"t": "Exec=foot"}) as s:
        s.order("start t"); s.guests(1); time.sleep(0.5); s.type("X=still"); s.order("trap")
        check("the kernel starts again from its ledger", s.saw(r"^load \d+ 1"), s.log); check("and hears of the same guest and the programs", s.saw(r"^guest 1  1", 2) and s.saw(r"^programs", 2), s.log)
        s.until(lambda: s.list()[1][3]); s.type(f"\necho $X > {s.d}/x\n"); check("which never noticed", s.until(lambda: read(f"{s.d}/x") == "still\n"), lambda: read(f"{s.d}/x"))
        s.order("hang")
        check("a kernel that is stuck is ended too", s.saw(r"^load \d+ 1", 2) and s.alive(), s.said); s.until(lambda: s.list()[1][3]); s.type(f"echo 2 > {s.d}/y\n"); check("and the guest still works", s.until(lambda: read(f"{s.d}/y") == "2\n"), s.log)
        for i in range(8):
            if not s.alive(): break
            try: s.order("trap")
            except OSError: break
            time.sleep(0.15)
        s.until(lambda: not s.alive(), 5) ; check("one that never recovers ends the session", s.p.poll() == 3 and s.until(lambda: not running("foot")) , (s.p.poll(), s.said()))

def leaving():
    with Session(programs={"t": "Exec=foot"}) as s:
        s.order("start t"); s.guests(1); s.key("ctrl", "alt", "back"); s.until(lambda: not s.alive(), 6); check("Ctrl+Alt+Backspace leaves, also from a guest", s.p.poll() == 0 and not running("foot"), (s.p.poll(), s.said()))
        check("the ledger was written", "guest 1  1" in s.log())
    with Session(programs={"t": "Exec=foot"}) as s:
        s.order("start t"); s.guests(1); s.cmd("crash"); s.until(lambda: not s.alive(), 6); time.sleep(0.5); check("a crash of the desktop ends it and its guests", s.p.poll() == -11 and not running("foot"), (s.p.poll(), running("foot")))
    with Session() as s: s.p.send_signal(signal.SIGTERM); s.until(lambda: not s.alive()); check("SIGTERM ends it well", s.p.poll() == 0, s.said)
    with Session() as s:
        r = subprocess.run([f"{OUT}/heme-session-fake", "--ledger", s.ledger], env=s.env, capture_output=True, text=True); check("two at once can't share a ledger", r.returncode == 4, r)

def sealed():
    """Sealed at rest (docs/DESIGN.md). The fake kernel seals in plain view, so its lines can still be read."""
    d = tempfile.mkdtemp(prefix="heme-sealed-", dir="/tmp"); led = f"{d}/ledger"
    open(led, "w").write("zone 1500\nnote an old ledger\n")
    with Session("--ledger", led) as s:
        s.ledger = led; check("an older, unsealed ledger opens", s.saw(r"^note an old ledger")); check("and leaves well", s.end() == 0, s.said)
    raw = open(led, "rb").read(); key = os.stat(led + ".key")
    check("and is sealed at the next save, with a key for this user alone", raw[:8] == b"HEMESEAL" and b"an old ledger" in raw and key.st_size == 32 and key.st_mode & 0o777 == 0o600, (raw[:12], oct(key.st_mode)))
    open(led + ".key", "wb").write(os.urandom(32))
    with Session("--ledger", led) as s:
        check("with another key it still starts, and says why nothing is kept", s.until(lambda: "can't be opened" in s.said()), s.said); time.sleep(1.5); s.end()
    check("and the ledger is untouched", open(led, "rb").read() == raw)
    with Session("--ledger", led, "--start-over") as s:
        check("starting over sets it aside", s.until(lambda: "set aside as" in s.said()), s.said); s.end()
    aside = [f for f in os.listdir(d) if f.startswith("ledger.locked-") and not f.endswith(".key")]
    check("and keeps it whole", len(aside) == 1 and open(f"{d}/{aside[0]}", "rb").read() == raw, os.listdir(d))
    check("the new one is sealed with a new key", open(led, "rb").read()[:8] == b"HEMESEAL" and open(led + ".key", "rb").read() != open(f"{d}/{aside[0]}.key", "rb").read())

def protocols():
    with Session(programs={"t": "Exec=foot"}) as s:
        info = s.client("wayland-info", stdout=subprocess.PIPE, stderr=subprocess.STDOUT); offered = sorted(set(re.findall(r"interface: '(\w+)'", info.communicate(timeout=10)[0].decode())))
        never = re.compile("screencopy|image_copy|image_capture|virtual_(keyboard|pointer)|data_control|foreign_toplevel|dmabuf_export|export_dmabuf|input_method|session_lock|layer_shell|output_management|output_manager_v1$|output_power|gamma|transient_seat|security_context|workspace|drm_lease")
        found = [o for o in offered if never.search(o) and o != "zxdg_output_manager_v1"]; check("guests are offered nothing privileged", offered and not found, found); print("     offered:", " ".join(offered))
        r = s.client("grim", f"{s.d}/stolen.png"); check("a screenshot tool gets nothing", r.wait(10) != 0 and not os.path.exists(f"{s.d}/stolen.png"))
        r = s.client("wtype", "rm"); check("a typing tool gets nothing", r.wait(10) != 0)

def execs():
    evil = "x; touch /tmp/pwned `id` $(id) --flag\\s%u"
    p = {"plain": "Name=P\nExec=printf  one   two", "quoted": 'Name=Q\nExec=printf "a b" "c\\\\"d" "\\\\$HOME" "\\\\`id\\\\`" "100%%"', "files": "Name=F\nExec=printf %f %F --open=%u %U end", "name": f"Name={evil}\nExec=printf %c --t=%c",
         "icon": "Name=I\nIcon=my icon\nExec=printf %i", "old": "Name=O\nExec=printf %d %D %n %N %v %m x", "key": "Name=K\nExec=printf %k", "bad": "Name=B\nExec=printf %z", "open": 'Name=N\nExec=printf "abc', "shell": "Name=S\nExec=printf a;b|c&d>e $HOME ~",
         "assign": "Name=A\nExec=LD_PRELOAD=/x printf", "way": "Name=W\nExec=../../bin/sh", "hide": "Name=H\nNoDisplay=true\nExec=printf", "link": "Name=L\nType=Link\nExec=printf", "try": "Name=T\nTryExec=nothere\nExec=printf", "only": "Name=Y\nOnlyShowIn=GNOME;\nExec=printf",
         "org.gtk.Demo4": "Name=Mine\nHidden=true\nExec=printf", "utf": "Name=U\nName[de]=Ü\nExec=printf %c", "term": "Name=Te\nTerminal=true\nExec=top -d 1", "empty": 'Name=E\nExec=printf "" x'}
    with Session(programs=p) as s:
        def words(id, env={}):
            r = subprocess.run([f"{OUT}/heme-session-fake", "--programs", id], env={**s.env, **env}, capture_output=True, text=True); return re.findall(r"^\[(.*)\]$", r.stdout, re.M) if r.returncode == 0 else r.stderr.strip()
        for id, want in {"plain": ["printf", "one", "two"], "quoted": ["printf", "a b", 'c"d', "$HOME", "`id`", "100%"], "files": ["printf", "--open=", "end"], "icon": ["printf", "--icon", "my icon"], "old": ["printf", "x"],
                         "key": ["printf", f"{s.home}/.local/share/applications/key.desktop"], "shell": ["printf", "a;b|c&d>e", "$HOME", "~"], "utf": ["printf", "U"], "term": ["/usr/bin/foot", "top", "-d", "1"], "empty": ["printf", "", "x"]}.items(): check(f"Exec: {id}", words(id) == want, words(id))
        name = evil.replace("\\s", " "); check("Exec: a hostile name stays one word", words("name") == ["printf", name, "--t=" + name], words("name"))
        check("the name in the person's language", words("utf", {"LANG": "de_AT.UTF-8"}) == ["printf", "Ü"], words("utf", {"LANG": "de_AT.UTF-8"}))
        for id in ("bad", "open", "assign", "way", "hide", "link", "try", "only", "org.gtk.Demo4"): check(f"Exec: {id} is refused", isinstance(words(id), str), words(id))

def environment():
    look = "/tmp/heme-look"; script(look, "env > /tmp/heme-env; ls -l /proc/self/fd > /tmp/heme-fd; cat /proc/$$/stat > /tmp/heme-stat; sleep 30")
    with Session(programs={"env": f"Exec={look}"}, env={"HEME_JOIN": "http://hub:1/#secret-code"}) as s:
        check("an invitation is used", s.saw(r"^join http://hub:1/#secret-code"), s.log); check("and wiped from the environment", b"secret-code" not in open(f"/proc/{s.p.pid}/environ", "rb").read())
        s.order("start env"); s.until(lambda: read("/tmp/heme-stat")); text = read("/tmp/heme-env")
        check("a guest's environment has nothing of Heme's", text and "secret" not in text and "HEME_" not in text and "WAYLAND_DISPLAY=" + s.display in text and "XDG_CURRENT_DESKTOP=Heme" in text, text)
        fds = re.findall(r" (\d+) -> (\S+)", read("/tmp/heme-fd")); check("no open files of ours", len(fds) >= 3 and all(int(n) < 3 or "/proc/" in to for n, to in fds), fds)
        st = read("/tmp/heme-stat").rsplit(")", 1)[1].split(); check("a process group of its own", int(st[2]) != os.getpgid(s.p.pid), st[:5])

def cages():
    os.makedirs("/tmp/heme-chosen", exist_ok=True); open("/tmp/heme-chosen/given", "w").close()
    import http.server, threading
    web = http.server.ThreadingHTTPServer(("127.0.0.1", 0), http.server.SimpleHTTPRequestHandler); threading.Thread(target=web.serve_forever, daemon=True).start()
    line = "Exec=sh -c \". /tmp/heme-chosen/look\""
    script("/tmp/heme-chosen/look", f"{{ ls -A $HOME; echo --; cat $HOME/../home/secret; ls /tmp/heme-chosen; echo --; curl -sS -m 3 http://127.0.0.1:{web.server_port}/; echo --; ls /proc | grep -c '^[0-9]'; env; }} > $HOME/report 2>&1; exec foot")
    with Session(programs={"shut": line, "wide": line, "flat": "Exec=flatpak run x", "free": "Exec=foot"}, cages="shut folder /tmp/heme-chosen\nwide net folder /tmp/heme-chosen\nfree open\n* net\n", env={"DBUS_SESSION_BUS_ADDRESS": "unix:path=/tmp/nobus"}) as s:
        open(f"{s.home}/secret", "w").write("private\n"); ours = f"{s.home}/.local/share/heme/cages"
        s.order("start shut"); g = s.guests(1, 12); check("a program in a cage is a guest", g and g[1][4].startswith("shut - "), (g, s.said())); r = read(f"{ours}/shut/report"); print("     " + r.replace("\n", "\n     ")[:600])
        check("it sees neither the home folder", r and "secret" not in r.split("--")[0] and "private" not in r, r); check("nor the network", "curl:" in r.split("--")[2], r); check("but the chosen folder", "given" in r, r); check("and few processes, no bus", int(r.split("--")[3].split()[0]) < 8 and "nobus" not in r, r)
        s.type(f"echo 1 > /tmp/heme-chosen/w\n"); check("typing into it works", s.until(lambda: read("/tmp/heme-chosen/w") == "1\n"), s.log)
        s.order("start wide"); s.guests(2, 12); r = read(f"{ours}/wide/report"); check("the network can be allowed", "<!DOCTYPE" in r or "html" in r, r)
        s.order("start free"); check("a program can stay outside", len(s.guests(3) or ()) == 3 and "started: free" in s.said(), s.said)
        r = subprocess.run([f"{OUT}/heme-session-fake", "--programs", "free"], env={**s.env, "PATH": "/nowhere"}, capture_output=True, text=True); s2 = subprocess.run([f"{OUT}/heme-session-fake", "--programs", "shut"], env={**s.env, "PATH": "/tmp/bin"}, capture_output=True, text=True)
        os.makedirs("/tmp/bin", exist_ok=True); os.path.exists("/tmp/bin/sh") or os.symlink("/usr/bin/sh", "/tmp/bin/sh"); s2 = subprocess.run([f"{OUT}/heme-session-fake", "--programs", "shut"], env={**s.env, "PATH": "/tmp/bin"}, capture_output=True, text=True)
        check("without bubblewrap it does not start uncaged", s2.returncode == 1 and "bubblewrap" in s2.stderr, s2)
    web.shutdown()

def hands():
    helper = "/tmp/heme-helper"
    with open(helper, "w") as f: f.write('#!/bin/sh\ncase $1 in offers) echo \'{"name":"type_text","risk":"ask","about":"theirs","args":[]}\'; echo \'{"name":"volume","risk":"safe","about":"x","args":[]}\';; do) echo "companion got $(cat)";; needs) echo \'{"id":"1"}\';; voice) trap "echo ended > /tmp/heme-ended; exit" TERM; echo $$ > /tmp/heme-slow; sleep 60 & wait;; ears) trap "" TERM; echo $$ > /tmp/heme-deaf; while :; do sleep 1; done;; esac\n')
    os.chmod(helper, 0o755)
    with Session("--companion", helper, programs={"t": "Exec=foot", "u": "Name=U\nExec=foot -T Budget", "u2": "Name=U\nExec=false"}) as s:
        ok, text = s.job("offers"); names = re.findall(r'"name":"(\w+)","risk"', text); check("offers: ours and the companion's, each once", ok == 200 and names == ["list_windows", "open_app", "focus_window", "type_text", "press_keys", "close_window", "picture_of_window", "volume"], text)
        [json.loads(l) for l in text.rstrip("|").split("|")]
        check("nothing is typed when no window is in front", s.do("type_text", text="hello")[0] == 0 and "key 104" not in s.log(), s.log)
        s.order("start t"); s.guests(1); s.order("start u"); s.guests(2); time.sleep(0.6)
        check("list_windows", s.do("list_windows") == (200, "t - foot|u - Budget|"), s.do("list_windows"))
        r = s.do("focus_window", title="t - foot"); check("focus_window", r[0] == 200 and s.list()[1][3], r); check("a title that fits nothing", s.do("focus_window", title="zzz") == (0, "No window has that title."))
        s.type(f"cat > {s.d}/typed\n"); time.sleep(0.3); words = "Grüße, 世界! ß€ ~/\\|\"' {}[] ĀăĄ привет 🙂 " + "x" * 200; r = s.do("type_text", text=words); time.sleep(0.3); s.type("\n"); s.key("ctrl", "d")
        check("type_text types any text", r[0] == 200 and s.until(lambda: read(f"{s.d}/typed") == words + "\n"), lambda: (r, read(f"{s.d}/typed")))
        s.type(f"echo after > {s.d}/after\n"); check("and the real keyboard works after it", s.until(lambda: read(f"{s.d}/after") == "after\n"), lambda: read(f"{s.d}/after"))
        check("it never presses Enter", s.do("type_text", text="a\nb")[0] == 0); check("harmless keys only", s.do("press_keys", keys="ctrl+c")[0] == 0 and s.do("press_other_keys", keys="ctrl+c")[0] != 200 or "companion" in s.do("press_other_keys", keys="ctrl+c")[1], s.do("press_keys", keys="ctrl+c"))
        s.key("ctrl", "u"); s.type(f"echo ac > {s.d}/k"); r = s.do("press_keys", keys="Home"); s.type("#"); s.key("\n"); s.type(f"echo ok > {s.d}/k2\n"); s.until(lambda: read(f"{s.d}/k2")); check("press_keys", r == (200, "Pressed Home.") and not os.path.exists(f"{s.d}/k"), r)
        r = s.do("picture_of_window", title="Budget"); path = r[1].split(" as ")[-1]; im = Image.open(path) if r[0] == 200 else None; check("picture_of_window", im and im.width > 500 and near(im.convert("RGB").getpixel((im.width // 2, im.height - 5)), (36, 36, 36), 12), r); im and shutil.copy(path, f"{SHOTS}/one-window.png")
        for what in ('{"name":"type_text"', '{"name":"type_text","args":{"text":"a","more":"b"}}', '{"name":"type_text","args":{"text":["a"]}}', '{"name":"type_text","args":{"text":"\\ud800"}}', '{"name":"type_text","args":{}}'): check(f"refused: {what}", s.job("do", what)[0] == 0)
        check("the rest goes to the companion", s.do("volume", change="up")[1].startswith("companion got"), s.do("volume")); check("needs", s.job("needs") == (200, '{"id":"1"}|'))
        r = s.do("close_window", title="Budget"); check("close_window", r[0] == 200 and s.guests(1), r)
        r = s.job("do", {"name": "open_app", "args": {"name": "U"}}); g = s.guests(2); check("open_app starts a program, the first of two with one name", r == (200, "Opening U.") and g and "Budget" in str(g), (r, g))
        r = s.job("do", {"name": "open_app", "args": {"name": "T"}}); check("one that is open comes to the front", r == (200, "In front: t - foot") and len(s.list()) == 2 and s.list()[1][3], (r, s.list()))
        r = s.job("do", {"name": "open_app", "args": {"name": "Foot"}}); check("but no terminal, which could run anything", r[0] == 0 and "terminal" in r[1], r); check("nor something unknown", s.job("do", {"name": "open_app", "args": {"name": "rm -rf /"}})[0] == 0)
        ids = []
        for kind, file in (("voice", "/tmp/heme-slow"), ("ears", "/tmp/heme-deaf")):
            read(file) and os.unlink(file); s.order(f"job {kind} x"); s.until(lambda: read(file).strip()); ids.append(int(read(file)))
        n = int(re.findall(r"^job (\d+)", s.log(), re.M)[-1]); s.order(f"stop {n + 1}"); check("a stop ends a helper, which may tidy up first", s.until(lambda: read("/tmp/heme-ended") == "ended\n") and s.until(lambda: not os.path.exists(f"/proc/{ids[0]}")), s.said)
        s.order(f"stop {n + 2}"); time.sleep(0.5); check("one that doesn't listen", os.path.exists(f"/proc/{ids[1]}")); check("is made to", s.until(lambda: not os.path.exists(f"/proc/{ids[1]}"), 5), s.said); check("and neither answers", not re.search(rf"^job ({n + 1}|{n + 2}) ", s.log(), re.M), s.log)
    with Session("--all-keys", programs={"t": "Exec=foot"}) as s:
        s.order("start t"); s.guests(1); time.sleep(0.5); s.type(f"echo e > {s.d}/e"); r = s.do("press_other_keys", keys="Enter"); check("press_other_keys, when turned on", r[0] == 200 and s.until(lambda: read(f"{s.d}/e") == "e\n"), r); check("never Super", s.do("press_other_keys", keys="super+a")[0] == 0)
        check("without a companion it says so", s.do("volume", change="up")[0] == 0 and s.job("needs") == (200, ""), "")
        check("nor does it look at an old system by itself", s.job("finds")[0] == 0, "")
    old = "/tmp/heme-old"
    with open(old, "w") as f: f.write('#!/bin/sh\ncase $1 in finds) echo "old things";; shelf) echo "closed: no"; exit 1;; *) echo why >&2; exit 1;; esac\n')
    os.chmod(old, 0o755)
    with Session("--bring", old) as s:
        r = s.job("finds"); check("--bring looks at the old system", r[0] == 200 and "old things" in r[1], r)
        r = s.job("shelf"); check("a refused shelf says what it said", r[0] == 0 and "closed: no" in r[1], r)

def screens():
    with Session(programs={"g": f"Exec=python3 {GTK} popup /tmp/x", "t": "Exec=foot"}, env={"WLR_HEADLESS_OUTPUTS": "2"}) as s:
        check("a second screen stays black", "black, because" in s.said(), s.said); s.order("start t"); s.guests(1); first = s.cmd("list").split()[1]; s.cmd("unplug"); check("and takes over when the first goes", s.until(lambda: (now := s.cmd("list").split()[1]) not in ("-", first)) and s.alive(), s.said); im = s.shot("second"); check("with the guests", near(im.getpixel((300, 300)), (36, 36, 36), 12), im.getpixel((300, 300)))
        s.cmd("unplug"); time.sleep(0.3); check("no screen at all is survived", s.alive() and s.cmd("list"))
    with Session(programs={"t": "Exec=foot"}) as s:
        s.order("start t"); s.guests(1); s.order("letters 2"); check("larger letters when asked", s.until(lambda: "cells 85 24" in s.cmd("list")), s.cmd("list")); s.shot("letters", 1)
        s.order("letters 0"); check("and as they were", s.until(lambda: "cells 128 36" in s.cmd("list")) and s.alive(), s.cmd("list"))
    with Session(programs={"g": f"Exec=python3 {GTK} popup /tmp/x", "t": "Exec=foot", "x": "Exec=xterm"}, w=1920, h=1200, scale=1.5) as s:
        check("a scale between 1 and 2", "scale 1.50 cells 96 30" in s.cmd("list"), s.cmd("list")); s.order("start g"); s.order("start t"); s.order("start x"); s.guests(3, 20); time.sleep(1.5); im = s.shot("scale-1.5"); check("draws at full size", im.size == (1920, 1200))
        s.cmd("screen 2560 1440 2"); check("and at 2", s.until(lambda: "cells 128 36" in s.cmd("list")), s.cmd("list")); s.shot("scale-2", 1.5); s.cmd("screen 300 200 1"); time.sleep(0.5); s.cmd("screen 5000 3000 1"); check("very small and very large", s.until(lambda: "cells 250 75" in s.cmd("list")) and s.alive(), s.cmd("list")); s.shot("large", 1)
        check("the kernel always has pixels enough", "PIXELS" not in s.log() and "load" in s.log() and not re.search(r"^load \d+ 1", s.log(), re.M), s.log)

def rest():
    import http.server, threading
    class H(http.server.BaseHTTPRequestHandler):
        def do_GET(h): h.send_response(302 if "go" in h.path else 200); h.send_header("Location", "/"); h.end_headers(); h.wfile.write(b"x" * 300000 if "big" in h.path else b"hello web")
        def log_message(h, *a): pass
    web = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H); threading.Thread(target=web.serve_forever, daemon=True).start(); at = f"http://127.0.0.1:{web.server_port}"
    with Session("--blank", "0.03", programs={"g": f"Exec=python3 {GTK} awake /tmp/x"}) as s:
        s.order(f"net {at}/"); check("a web request", s.saw(r"^net 1 200 9 hello web"), s.log); s.order(f"net {at}/go"); check("is not sent on", s.saw(r"^net 1 0 .*sends readers on"), s.log); s.order(f"net {at}/big"); check("nor too large", s.saw(r"^net 1 0 .*larger than 256"), s.log); s.order("net file:///etc/passwd"); check("nor to a file", s.saw(r"^net 1 0 .*not a web address"), s.log)
        s.cmd("move 5 5"); check("the screen goes dark", s.until(lambda: "dark 1" in s.cmd("list"), 5), s.cmd("list")); s.cmd("move 9 9"); check("and wakes", s.until(lambda: "dark 0" in s.cmd("list"), 2), s.cmd("list"))
        s.until(lambda: "dark 1" in s.cmd("list"), 5); s.order("ringing 1"); check("a reminder wakes it too", s.until(lambda: "dark 0" in s.cmd("list"), 3), s.cmd("list")); s.order("ringing 0")
        s.order("start g"); s.guests(1, 20); s.until(lambda: "inhibit 1" in s.cmd("list")); s.cmd("move 5 5"); time.sleep(3.5); check("but not while a guest shows a film", "inhibit 1 dark 0" in s.cmd("list"), s.cmd("list"))
    web.shutdown()
    with Session(programs={"heme": f"Exec={OUT}/heme-session-real --ledger /tmp/heme-inner --mod alt", "t": "Exec=foot"}, env={"WLR_X11_OUTPUTS": "1"}) as s: # inside itself: Wayland in Wayland
        env = {"WLR_BACKENDS": "wayland", "XDG_RUNTIME_DIR": s.run_dir, "HEME_PROBE": f"{s.d}/inner"}; p = s.client(f"{OUT}/heme-session-real", "--ledger", f"{s.d}/inner-ledger", "--mod", "alt", env=env)
        g = s.guests(1, 15); check("it runs as a window in another Wayland desktop", g and p.poll() is None, s.said); time.sleep(1); s.order("manual"); s.order("place 1 4 3 110 30"); time.sleep(0.8); s.key("alt"); im = s.shot("nested", 0.8); inside = (60, 70, 1120, 640); check("and draws its launcher at the size of its place", len(im.crop(inside).getcolors(1 << 20)) > 20 and near(im.getpixel((60, 640)), (10, 10, 10), 3) and near(im.getpixel((1120, 640)), (10, 10, 10), 3), im.crop(inside).getcolors(1 << 20)[:5])
        s.order("close 1"); s.until(lambda: p.poll() is not None); check("closing the window ends it", p.poll() == 0, p.poll())
    with Session(programs={"clock": "Exec=xclock"}) as s:
        s.order("start clock"); s.guests(1, 15); d = re.findall(r"DISPLAY=(:\d+)", read(f"/proc/{running('xclock')[0]}/environ").replace("\0", "\n"))[-1]
        p = s.client(f"{OUT}/heme-session-real", "--ledger", f"{s.d}/inner-ledger", env={"WLR_BACKENDS": "x11", "DISPLAY": d, "HEME_PROBE": f"{s.d}/inner"}); check("and in an X11 one", s.guests(2, 15) and p.poll() is None, s.said); im = s.shot("nested-x11", 1.5); check("which draws there", near(im.getpixel((1200, 600)), (10, 10, 10), 3) and near(im.getpixel((660, 600)), (10, 10, 10), 3), [im.getpixel(p) for p in ((1200, 600), (660, 600))])

def real():
    with Session(kernel="real") as s:
        time.sleep(1); a = s.shot("real"); check("the real kernel draws", differ(a, Image.new("RGB", a.size))); s.key("super"); b = s.shot("real-super", 0.8); check("Super opens its launcher", differ(a, b)); s.key("esc"); s.type("weather in Dubai"); s.shot("real-typed", 0.6)
        s.cmd("screen 1920 1080 2"); s.shot("real-2x", 0.8); check("and follows the screen", s.alive()); r = subprocess.run([f"{ROOT}/out/heme-session", "--selftest"], env=s.env, capture_output=True, text=True); check("selftest", r.returncode == 0 and "HEME selftest" in r.stdout, r); print("     " + r.stdout.strip())

def invitation():
    """A valid one, to a circle nobody has."""
    import hashlib
    secret = bytes(range(32)); n = int.from_bytes(secret + hashlib.sha256(b"heme invitation " + secret).digest()[:3], "big")
    return "10.9.9.9:7000/#" + "".join("0123456789ABCDEFGHJKMNPQRSTVWXYZ"[n >> 5 * (55 - i) & 31] for i in range(56))

def glass():
    """Guests on the glass of the real kernel."""
    entry = "/tmp/heme-letter"; read(entry) and os.unlink(entry)
    with Session(kernel="real", w=1600, h=900, programs={"notes": "Name=Notes\nExec=foot", "org.heme.Letter": f"Name=Letter Writer\nExec=python3 {GTK} plain {entry}", "film": f"Name=Film\nExec=python3 {GTK} full /tmp/x"}) as s:
        def shown(n): g = s.list().get(n); return g and g[0]
        def front(n): g = s.list().get(n); return g and g[3] and "keys 1" in s.cmd("list")
        def keys_home(): return "keys 0" in s.cmd("list")
        time.sleep(1); s.type("a clock\n"); time.sleep(0.6); empty = s.shot("glass-widget")
        s.type("open letter writer\n"); g = s.guests(1, 20); check("a program asked for at the prompt starts, and its window has the keys", g and s.until(lambda: front(1)), (g, s.said()))
        time.sleep(1); s.type("Dear Ada"); check("typing reaches it", s.until(lambda: read(entry) == "Dear Ada"), lambda: read(entry))
        both = s.shot("glass-side-by-side"); _, x, y, _, _ = s.list()[1]
        # The clock was as large as the screen: it makes room, and is whole on the other side.
        clock = both.crop((0, 60, x * 10 - 30, 760)).point(lambda v: 255 if v > 200 else 0).getbbox()
        check("it lies beside the widget, not on it", near(both.getpixel((x * 10, y * 20)), (246, 245, 244), 12) and differ(empty, both) and clock and clock[2] - clock[0] > 300, (x, y, clock))
        s.key("super", "esc"); check("Super with Esc gives the keys to the prompt", s.until(keys_home), s.list); s.click(x * 10, y * 20); check("a tap on the window takes them back", s.until(lambda: front(1)), s.list)
        s.key("super", "esc"); s.until(keys_home); s.type(invitation() + "\n"); check("while Heme asks for a yes no window is seen and none has the keys", s.until(lambda: not shown(1)) and keys_home(), s.list); card = s.shot("glass-card")
        s.client("foot"); s.guests(2); time.sleep(0.6); after = s.shot("glass-card-2"); check("a new window can't get above the question", not differ(card, after, (505, 345, 1095, 555)) and not any(g[0] for g in s.list().values()) and keys_home(), (differ(card, after), s.list()))
        s.click(x * 10, y * 20); s.key("super", "tab"); s.key("super"); time.sleep(0.4); check("nor by a tap or a key", not any(g[0] for g in s.list().values()) and keys_home(), s.list)
        s.type("n"); check("after the answer they are back", s.until(lambda: shown(1)), s.list)
        s.key("super"); check("the launcher hides them too", s.until(lambda: not shown(1)) and keys_home(), s.list); s.type("notes"); s.shot("glass-launcher"); s.type("\n"); g = s.guests(3); check("and starts a program", g and "started: notes" in s.said(), s.said); check("which comes to the front", s.until(lambda: front(3)), s.list)
        was = s.list()[3]; s.key("super", "left"); check("Super with an arrow moves it", s.until(lambda: s.list()[3][1:3] != was[1:3]) or s.key("super", "down") or s.until(lambda: s.list()[3][1:3] != was[1:3]), s.list)
        s.key("super", "w"); check("Super with W closes it", s.guests(2) and 3 not in s.list(), s.list)
        s.key("super", "esc"); s.type("open film\n"); s.guests(3, 20); check("a film gets the whole glass", s.until(lambda: s.list().get(4, (0, 0))[1] == 80, 5), s.list); s.shot("glass-full"); s.key("super", "esc"); check("and leaves it with the focus", s.until(lambda: s.list()[4][1] != 80), s.list); s.shot("glass-many")
        ledger = open(s.ledger, "rb").read(); check("nothing about windows is in the ledger, which is sealed", b"guest:" not in ledger and b"Dear Ada" not in ledger and ledger[:8] == b"HEMESEAL")

if __name__ == "__main__":
    tests = [places, keys, talking, windows, clipboard, x11, bad_guests, crash, leaving, sealed, protocols, execs, environment, cages, hands, screens, rest, real, glass]
    for t in tests:
        if sys.argv[1:] and t.__name__ not in sys.argv[1:]: continue
        print(f"-- {t.__name__}", flush=True)
        try: t()
        except Exception: bad += 1; traceback.print_exc()
    print("all good" if not bad else f"{bad} failed"); sys.exit(bad > 0)
