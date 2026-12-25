#!/usr/bin/env python3
"""Tests out/heme-debug.apk on an emulator of its own: python3 tools/android_test.py [--keep] [--shots DIR] [--part NAME]

It makes a new virtual device in a temporary directory in out/ from the newest x86_64 system image, runs it
without a window on a free port, and removes it at the end. Your own devices and your adb server are
left alone. Needs the Android SDK, KVM, node and Pillow, and out/heme-hub and out/heme-linux-x64 for the
circle. In the part "alone" the ledger, the log and pictures say what happened, since words change;
"circle" reads the words, as a person would. The microphone is a file, and the emulator has no sound."""
import argparse, glob, hashlib, http.server, math, os, re, shutil, socket, struct, subprocess, sys, tempfile, threading, time, wave, zipfile
from PIL import Image, ImageChops
from term import Term

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SDK = os.environ.get("ANDROID_HOME") or os.path.expanduser("~/Android/Sdk")
ap = argparse.ArgumentParser(); ap.add_argument("--keep", action="store_true", help="leave the emulator running"); ap.add_argument("--serial", help="use this running emulator, started by --keep"); ap.add_argument("--shots", default=f"{ROOT}/out/android/shots")
ap.add_argument("--part", choices=("alone", "leaves", "rings", "circle", "speech", "media", "meaning", "plain", "letters")); ap.add_argument("--join", metavar="LINK", help="test nothing: be a phone called android in this circle, until the input ends")
opt = ap.parse_args()
APP, MAIN = "os.heme", "os.heme/.Heme"
os.makedirs(opt.shots, exist_ok=True)
work = tempfile.mkdtemp(prefix="emulator-", dir=f"{ROOT}/out") # the device needs a few GB, more than some /tmp have

def free(first, step=1):
    for p in range(first, first + 200, step):
        if all(socket.socket().connect_ex(("127.0.0.1", q)) for q in (p, p + 1)): return p
    sys.exit("no free port")
env = dict(os.environ, ANDROID_AVD_HOME=f"{work}/avd", ANDROID_USER_HOME=f"{work}/user", ANDROID_SDK_ROOT=SDK, ANDROID_HOME=SDK)
env.setdefault("ANDROID_ADB_SERVER_PORT", "5097")
serial, emulator = opt.serial, None

def adb(*a, check=True, raw=False, timeout=90):
    r = subprocess.run([f"{SDK}/platform-tools/adb", "-s", serial, *a], env=env, capture_output=True, timeout=timeout)
    if check and r.returncode: raise RuntimeError(f"adb {a}: {r.stderr.decode()}{r.stdout.decode()}")
    return r.stdout if raw else r.stdout.decode("utf-8", "replace")
def sh(c, **k): return adb("shell", c, **k)
def begin():
    global serial, emulator
    image = sorted(glob.glob(f"{SDK}/system-images/*/*/x86_64"))[-1]
    os.makedirs(f"{work}/avd/heme.avd"); os.makedirs(f"{work}/user")
    open(f"{work}/avd/heme.ini", "w").write(f"avd.ini.encoding=UTF-8\npath={work}/avd/heme.avd\ntarget={image.split('/')[-3]}\n")
    open(f"{work}/avd/heme.avd/config.ini", "w").write(f"""AvdId=heme
abi.type=x86_64
hw.cpu.arch=x86_64
hw.cpu.ncore=4
hw.ramSize=2048
hw.keyboard=yes
hw.mainKeys=no
hw.lcd.width=1080
hw.lcd.height=2400
hw.lcd.density=420
image.sysdir.1={os.path.relpath(image, SDK)}/
tag.id={image.split('/')[-2]}
disk.dataPartition.size=2G
""")
    port = free(5640, 2); serial = f"emulator-{port}"
    emulator = subprocess.Popen([f"{SDK}/emulator/emulator", "-avd", "heme", "-port", str(port), "-no-window", "-no-audio", "-no-snapshot", "-no-boot-anim", "-gpu", "swiftshader_indirect"], env=env, stdout=open(f"{work}/emulator.log", "w"), stderr=subprocess.STDOUT)
    end = time.time() + 240
    while sh("getprop sys.boot_completed", check=False).strip() != "1":
        if time.time() > end or emulator.poll() is not None: sys.exit("the emulator didn't start:\n" + open(f"{work}/emulator.log").read()[-2000:])
        time.sleep(1)

bad = 0
def check(name, ok, more=""):
    global bad
    print(("ok   " if ok else "FAIL ") + name + (f"  ({more})" if more != "" and not ok else ""), flush=True)
    bad += not ok
def until(f, t=10):
    end = time.time() + t
    while True:
        v = f()
        if v or time.time() > end: return v
        time.sleep(0.2)
def q(s): return "'" + s.replace("'", "'\\''") + "'"
def start(extra="", action=""): return sh(f"am start -W -n {MAIN} {action} {extra}")
def logged(rx, ask, t=20):
    """Asks through a debug hook, and waits for the line that answers."""
    adb("logcat", "-b", "main", "-c"); ask()
    m = until(lambda: re.search(rx, adb("logcat", "-d", "-v", "raw", "-s", "Heme")), t)
    return m
def state(): return dict(re.findall(r"(\w+)=(\S+)", logged(r"HEME state (.*)", lambda: start("--ez state true")).group(1)))
def sealed_ledger(): return adb("exec-out", f"run-as {APP} cat files/ledger", check=False, raw=True)
def ledger():
    """What the ledger holds. It is sealed with a key in the Keystore, so the app opens it for the test."""
    if not logged(r"HEME opened (-?\d+)", lambda: start("--ez opened true"), 5): return b""
    return adb("exec-out", f"run-as {APP} cat files/ledger.opened", check=False, raw=True)
def crashes():
    """How Heme stopped, if it did. Other apps of the emulator crash too, such as its home screen, and that says nothing about Heme."""
    all_ = re.split(r"(?=^.*FATAL EXCEPTION)", adb("logcat", "-d", "-b", "crash"), flags=re.M)
    ours = [c for c in all_ if re.search(rf"Process: {re.escape(APP)}\b|>>> {re.escape(APP)} <<<", c)]
    # While the test puts a new Heme over the old one, Android may start it with its files just taken away, and stops before any line of Heme ran.
    return "".join(c for c in ours if "handleBindApplication" not in c or f"at {APP}." in c)
def holds(s, t=6): return bool(until(lambda: s.encode() in ledger(), t))
def key(*k): sh("input keyevent " + " ".join(k))
def text(s): sh("input text " + q(s.replace(" ", "%s")))
def pid(): return sh(f"pidof {APP}", check=False).strip()
def keyboard(): return "mInputShown=true" in sh("dumpsys input_method")
def focus(): return sh("dumpsys window | grep mCurrentFocus", check=False) # asked many times in a row, and adb fails now and then
def run(line):
    """A command in the terminal, which F3 brings to the front."""
    key("KEYCODE_F3"); time.sleep(0.2); text(line); key("KEYCODE_ENTER"); time.sleep(0.3)
def shot(name=None):
    p = f"{opt.shots}/{name}.png" if name else f"{work}/shot.png"
    open(p, "wb").write(adb("exec-out", "screencap -p", raw=True)); return Image.open(p).convert("RGB")
def differ(a, b, top=0.05):
    """The share of pixels that differ, without the top of the screen, where the time is."""
    if a.size != b.size: return 1.0
    y = int(a.height * top); d = ImageChops.difference(a, b).crop((0, y, a.width, a.height)).convert("L").point(lambda v: 255 if v > 24 else 0)
    return d.histogram()[255] / (d.width * d.height)
def tap_text(rx):
    """Taps a native button, found in the tree of native views."""
    def find():
        sh("uiautomator dump /sdcard/ui.xml", check=False); m = re.search(rf'text="{rx}"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', sh("cat /sdcard/ui.xml", check=False), re.I)
        return m and [int(v) for v in m.groups()]
    b = until(find, 15)
    if b: sh(f"input tap {(b[0] + b[2]) // 2} {(b[1] + b[3]) // 2}"); time.sleep(0.5)
    return bool(b)
def size(w, h, dpi):
    # The launcher and the settings start again for a new size and may come to the front.
    sh(f"wm size {w}x{h}"); sh(f"wm density {dpi}"); time.sleep(3); sh("am force-stop com.android.settings"); key("KEYCODE_HOME"); time.sleep(1)

class Raw:
    """A server that speaks the raw framing: keeps what comes, and sends frames."""
    def __init__(s):
        s.l = socket.create_server(("0.0.0.0", 0)); s.port = s.l.getsockname()[1]; s.met = 0; s.frames = []; s.c = None
        threading.Thread(target=s.serve, daemon=True).start()
    def serve(s):
        while True:
            c, _ = s.l.accept(); f = c.makefile("rb")
            if f.read(6) != b"HEME1\n": c.close(); continue
            s.c = c; s.met += 1; s.frames = []
            threading.Thread(target=s.read, args=(f,), daemon=True).start()
    def read(s, f):
        mine = s.frames
        while True:
            try: n = f.read(4); b = f.read(struct.unpack("<I", n)[0]) if len(n) == 4 else None
            except OSError: b = None
            if b is None: mine.append(None); return
            mine.append(b)
    def send(s, b): s.c.sendall(struct.pack("<I", len(b)) + b)

class Pages(http.server.BaseHTTPRequestHandler):
    seen = []
    def do_GET(s):
        Pages.seen.append((s.path, dict(s.headers)))
        if s.path == "/slow": time.sleep(40); return
        if s.path == "/moved": s.send_response(302); s.send_header("Location", "/plain"); s.send_header("Content-Length", "0"); s.end_headers(); return
        body = b"x" * 700_000 if s.path == "/big" else b"hello from the web"
        try: s.send_response(404 if s.path == "/none" else 200); s.send_header("Set-Cookie", "a=b"); s.send_header("Content-Length", str(len(body))); s.end_headers(); s.wfile.write(body)
        except OSError: pass
    def log_message(s, *a): pass

def switches():
    """How often the kernel's thread went to sleep and woke."""
    out = sh(f"run-as {APP} sh -c 'for t in /proc/{pid()}/task/*; do read n < $t/comm; case $n in kernel) grep ^volu $t/status;; esac; done; true'")
    return int(re.search(r"(\d+)", out).group(1))

def invitation(secret):
    """The code in an invitation: the secret and three check bytes, five bits to a letter."""
    n = int.from_bytes(secret + hashlib.sha256(b"heme invitation " + secret).digest()[:3], "big")
    return "".join("0123456789ABCDEFGHJKMNPQRSTVWXYZ"[n >> 5 * (55 - i) & 31] for i in range(56))

def want_hash():
    out = subprocess.run(["node", f"{ROOT}/tools/probe.mjs"], capture_output=True, text=True).stdout
    return re.search(r"selftest (\w+)", out).group(1)

def alone():
    sh(f"am force-stop {APP}", check=False); adb("uninstall", APP, check=False); sh("wm size reset; wm density reset"); key("KEYCODE_HOME")
    want = want_hash()
    adb("install", "-g", f"{ROOT}/out/heme-debug.apk"); start(); time.sleep(2)
    check("starts", APP in focus(), focus())
    m = logged(r"HEME selftest (\w+) in (\d+) ms (\S+)", lambda: start("--ez selftest true"), 60)
    check(f"computes what the others do: {want}", m and m.group(1) == want, m and m.group(1))
    s = state(); check(f"40 to 60 columns on a phone: {s['cols']}x{s['rows']}", 40 <= int(s["cols"]) <= 60 and s["running"] == "true", s)
    a = shot("phone"); s = state(); end = int(s["top"]) + int(s["rows"]) * 2 * int(s["cell"]); foot = a.crop((0, end, a.width, a.height))
    check("below the last row there is nothing", end >= a.height or len(foot.getcolors(1 << 20)) == 1, (end, a.height))

    run("write notes/keep.txt remember-me"); check("typed text reaches the kernel and the ledger", holds("remember-me")); shot("phone-typed")
    # A keyboard that changes its mind: write notes/i.txt cafe é
    key("KEYCODE_F3"); start("--es edit " + q("cwri|cwrote|cwrite|twrite |tnotes/i.txtt|d1|t |ccaff|ccafé-ok|tcafé-okx|d1|e")); check("composing, correcting and deleting on a soft keyboard", holds("notes/i.txt") and holds("café-ok") and b"okx" not in ledger())
    # Some keyboards open by themselves when keys arrive; this one must open for the tap.
    if keyboard(): key("KEYCODE_BACK"); time.sleep(1.5)
    w, h = shot().size; check("the keyboard is closed", not keyboard())
    sh(f"input tap {w // 2} {h - 150}"); time.sleep(2)
    a = state(); check("a tap near the prompt opens the keyboard, and the picture makes room", keyboard() and int(a["rows"]) < int(s["rows"]), a); shot("phone-keyboard")
    key("KEYCODE_BACK"); time.sleep(1.5); a = state(); check("Back closes the keyboard first", a["rows"] == s["rows"], a)
    key("KEYCODE_ESCAPE"); a = shot(); sh(f"input tap {30 + int(s['left'])} {int(s['top']) + 20}"); time.sleep(0.6); b = shot(); check("a tap reaches the kernel", differ(a, b, 0) > 0.001, differ(a, b, 0)); key("KEYCODE_ESCAPE")

    run("larger text"); until(lambda: int(state()["cell"]) > int(s["cell"]), 10); a = state(); shot("phone-larger"); check(f"letters get larger when somebody asks: {a['cols']}x{a['rows']}", 30 <= int(a["cols"]) < int(s["cols"]), a)
    run("normal text"); check("and as they were", until(lambda: state()["cell"] == s["cell"], 10), state)
    n = int(state()["restarts"]); old = pid(); run("crash"); time.sleep(0.5); a = state()
    check("a trap restarts the kernel, not the app", int(a["restarts"]) == n + 1 and pid() == old and a["running"] == "true", a); check("and loses nothing", holds("remember-me"))
    run("write notes/after.txt still-here"); check("and it goes on", holds("still-here")); 
    a = shot(); one = state()
    sh("cmd window user-rotation lock 1"); until(lambda: int(state()["cols"]) > int(one["cols"]), 20); t = state(); shot("phone-turned")
    sh("cmd window user-rotation lock 0"); until(lambda: state()["cols"] == one["cols"], 20); time.sleep(1); b = shot(); two = state()
    check("turning changes the shape and nothing else", int(t["cols"]) > int(one["cols"]) and two["cols"] == one["cols"] and two["life"] == one["life"] and differ(a, b) < 0.02, (t, two, differ(a, b)))
    tall = "com.android.internal.display.cutout.emulation.tall"
    if tall in sh("cmd overlay list"):
        sh(f"cmd overlay enable {tall}"); time.sleep(4); t = state(); shot("phone-cutout"); sh(f"cmd overlay disable {tall}"); time.sleep(4); check("a camera hole covers nothing", int(t["top"]) > 60 and int(t["rows"]) < int(two["rows"]) and t["life"] == two["life"], t)
    sh(f"am force-stop {APP}"); size0 = len(ledger()); start(); time.sleep(1.5)
    check("the ledger outlives a force-stop", holds("still-here") and holds("remember-me") and len(ledger()) >= size0)

    time.sleep(17); a = switches(); time.sleep(10); calm = (switches() - a) / 10
    check(f"a still picture hardly wakes it: {calm} times a second", calm <= 2)
    key("KEYCODE_HOME"); time.sleep(2); a = switches(); time.sleep(8); b = switches(); check("hidden, it never wakes", b == a, b - a)
    key("KEYCODE_BACK"); start(); time.sleep(1); check("and it comes back", APP in focus())

    life = int(state()["life"]); sh("cmd alarm set-timezone Asia/Tokyo"); time.sleep(2); a = state(); check("a new time zone arrives", a["zone"] == "540" and int(a["life"]) > life, a); sh("cmd alarm set-timezone UTC"); time.sleep(1)
    life = int(state()["life"]); sh("su 0 date @$(($(date +%s) + 7200))"); time.sleep(2); a = state(); check("a new time arrives", int(a["life"]) > life and a["running"] == "true", a); sh("su 0 date @$(($(date +%s) - 7200))"); time.sleep(1)

    sh("dumpsys battery unplug; dumpsys battery set level 42; cmd thermalservice override-status 3"); sh(f"am force-stop {APP}"); start(); time.sleep(1.5); a = state(); check("the kernel hears of the battery and the heat", a["battery"] == "42/1" and a["strain"].endswith("/90"), a); sh("dumpsys battery reset; cmd thermalservice reset")

    # The circle's pipe. The kernel's own frames are its business; here a test sends back what comes.
    hub = Raw(); start(f"--es echo 10.0.2.2:{hub.port}")
    check("links with the raw framing", until(lambda: hub.frames) and hub.frames[0] == b"HEME1" + bytes(32), hub.frames[:1])
    sent = [bytes([i]) * n for i, n in enumerate((1, 5, 1460, 65535, 65536, 3))]
    for f in sent: hub.send(f)
    check("frames of every size come back whole", until(lambda: len(hub.frames) == 7) and hub.frames[1:] == sent, [f and len(f) for f in hub.frames])
    n = hub.met; hub.c.shutdown(2); check("a lost link is made again", until(lambda: hub.met > n, 15))
    n = hub.met; sh("cmd connectivity airplane-mode enable"); check("no network, no link", until(lambda: state()["linked"] == "false", 15))
    sh("cmd connectivity airplane-mode disable"); check("it is made again when the network returns", until(lambda: hub.met > n, 60))
    n = hub.met; until(lambda: hub.frames, 5); hub.send(b""); hub.c.sendall(struct.pack("<I", 65537) + bytes(9)); check("a frame that is too long ends the link, not the app", until(lambda: hub.met > n, 15) and pid())
    f = hub.frames; key("KEYCODE_HOME"); check("hidden, it hangs up", until(lambda: f and f[-1] is None, 8)); start()

    web = http.server.ThreadingHTTPServer(("0.0.0.0", 0), Pages); threading.Thread(target=web.serve_forever, daemon=True).start()
    def fetch(url, t=20): m = logged(r"HEME web status=(\d+) bytes=(\d+) ?(.*)", lambda: start("--es fetch " + q(url)), t); return m and (int(m.group(1)), int(m.group(2)), m.group(3))
    at = f"http://10.0.2.2:{web.server_port}"
    r = fetch(at + "/plain"); check("a web request is answered", r and r[0] == 200 and "hello from the web" in r[2], r)
    r = fetch(at + "/moved"); check("a redirect is not followed", r and r[0] == 302 and [p for p, _ in Pages.seen][-1] == "/moved", r)
    r = fetch(at + "/none"); check("an error has its status and body", r and r[0] == 404 and r[1] == 18, r)
    r = fetch(at + "/big"); check("a reply stops at 256 KB", r and r[:2] == (200, 256 << 10), r)
    check("no cookies, and no name of the device", all("Cookie" not in h and h.get("User-Agent") == "Heme" for _, h in Pages.seen), Pages.seen)
    r = fetch(at + "/slow", 25); check("it gives up after 15 seconds", r and r[0] == 0, r)
    r = fetch("file:///etc/hosts"); check("only web addresses", r and r[0] == 0, r)

    met = hub.met; code = invitation(bytes(range(32))); link = f"heme://10.0.2.2:{hub.port}/#{code}"
    # The kernel asks, once and in the person's language.
    start("--ez words true"); screen = lambda: adb("exec-out", f"run-as {APP} cat files/screen.txt", check=False); asks = lambda: until(lambda: "join this circle?" in screen(), 8)
    sh(f"am start -W -a android.intent.action.VIEW -d {q(link)}"); check("an invitation asks first, and says that another app sent it", asks() and "Another app sent" in screen(), screen()[:900]); shot("phone-invitation")
    time.sleep(1); key("KEYCODE_N"); time.sleep(1); check("and no means no", until(lambda: "join this circle?" not in screen(), 5) and hub.met == met, screen()[:900])
    sh(f"am start -W -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT {q('Come in: http://10.0.2.2:%d/#%s :)' % (hub.port, code))} -n {MAIN}"); check("shared text can hold one too", asks(), screen()[:900]); time.sleep(1); key("KEYCODE_Y")
    check("and the kernel dials that hub and greets the room", until(lambda: hub.met > met and hub.frames, 15) and hub.frames[0][:5] == b"HEME1" and len(hub.frames[0]) == 37, hub.frames[:1])
    n = hub.met; key("KEYCODE_HOME"); f = hub.frames; until(lambda: f and f[-1] is None, 8); start(); check("after hiding, it links again", until(lambda: hub.met > n and hub.frames, 15))
    n = hub.met; run("crash"); check("after a crash too", until(lambda: hub.met > n and hub.frames, 15) and state()["running"] == "true")
    n = hub.met; sh(f"am force-stop {APP}"); start(); check("and after the app was stopped", until(lambda: hub.met > n and hub.frames, 15))
    r = sh("cmd package query-activities -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d http://example.com/"); check("ordinary links are left alone", APP not in r, r)

    had = re.search(r"([\w.]+)", sh("cmd role get-role-holders android.app.role.HOME"))
    sh(f"cmd role add-role-holder android.app.role.HOME {APP}"); sh("am start -a android.settings.SETTINGS", check=False); time.sleep(2); key("KEYCODE_HOME"); time.sleep(2)
    check("as the home screen, Home comes here", APP in focus(), focus()); key("KEYCODE_BACK"); key("KEYCODE_BACK"); time.sleep(1); check("and Back stays here", APP in focus(), focus())
    run("off"); time.sleep(2); check("off, on a home screen, starts it fresh", APP in focus() and state()["running"] == "true", focus())
    sh("am force-stop com.android.settings", check=False)
    if had: sh(f"cmd role add-role-holder android.app.role.HOME {had.group(1)}")

    sh(f"am force-stop {APP}"); sh(f"run-as {APP} sh -c 'echo rubbish > files/ledger'"); start(); time.sleep(2); check("a damaged ledger is kept beside the new one", "ledger.damaged" in sh(f"run-as {APP} ls files") and state()["running"] == "true"); 

    # Sealed at rest, with a key in the Keystore: docs/ANDROID.md.
    run("write notes/seal.txt a green pear"); check("what is typed is kept", holds("a green pear"))
    raw = sealed_ledger(); check("the ledger on the disk is sealed with a key from the Keystore", raw[:8] == b"HEMEAKS1" and b"green pear" not in raw, raw[:16])
    sh(f"am force-stop {APP}"); sh(f"run-as {APP} sh -c 'cp files/ledger.opened files/ledger'"); check("(an unsealed ledger, as before)", not sealed_ledger().startswith(b"HEMEAKS1"))
    start(); time.sleep(1.5); check("an older, unsealed ledger opens", holds("a green pear")); run("write notes/more.txt and a plum")
    check("and is sealed at the next save", until(lambda: sealed_ledger()[:8] == b"HEMEAKS1" and b"and a plum" in ledger(), 10))
    logged(r"HEME forgot the key", lambda: start("--ez forget true")); sh(f"am force-stop {APP}"); before = sealed_ledger(); start(); time.sleep(2); shot("sealed-no-key")
    sh("uiautomator dump /sdcard/w.xml", check=False); tree = sh("cat /sdcard/w.xml", check=False)
    check("without its key: a clear sentence", "Your things here are locked" in tree and "another of your devices" in tree, tree[-800:])
    run("write notes/new.txt nothing"); time.sleep(2); check("and nothing is written over it", sealed_ledger() == before)
    key("KEYCODE_HOME"); time.sleep(1); start(); time.sleep(2); shot("sealed-again") # that typing closed the question, and it comes again each time Heme does
    check("starting over", tap_text("start over here")); time.sleep(2)
    files = sh(f"run-as {APP} ls files"); aside = re.search(r"ledger\.locked-\d+", files)
    check("keeps it aside, whole", aside and adb("exec-out", f"run-as {APP} cat files/{aside.group(0)}", raw=True) == before, files)
    run("write notes/again.txt a new start"); check("and the new one is sealed with a new key", until(lambda: sealed_ledger()[:8] == b"HEMEAKS1" and b"a new start" in ledger(), 10))

    sh(f"am force-stop {APP}"); size(450, 450, 320); start("--ez round true"); time.sleep(1.5); s = state(); check(f"a round watch: {s['cols']}x{s['rows']}", s["round"] == "true" and int(s["cols"]) >= 18, s); shot("watch")
    if keyboard(): key("KEYCODE_BACK")
    run("/help"); time.sleep(0.6)
    if keyboard(): key("KEYCODE_BACK"); time.sleep(1.5)
    two = [shot("watch-text"), shot()]
    def still(): two.append(shot("watch-text")); two.pop(0); return differ(*two, 0.25) < 0.001
    until(still, 10); a, b = two; sh("input rotaryencoder scroll --axis SCROLL,1"); time.sleep(0.6); c = shot("watch-scrolled"); check("the crown scrolls", APP in focus() and differ(a, b, 0.25) < 0.001 < differ(b, c, 0.25), (differ(a, b, 0.25), differ(b, c, 0.25), focus()))
    sh(f"am force-stop {APP}"); size(720, 1280, 320); start(); time.sleep(1.5); s = state(); check(f"an old phone, with the size between: {s['cols']}x{s['rows']}", s["cell"] == "16" and 30 <= int(s["cols"]) <= 60, s); shot("old-phone")
    sh(f"am force-stop {APP}"); size(1920, 1080, 320); key("KEYCODE_HOME"); check("a television lists it", APP in sh("cmd package query-activities -a android.intent.action.MAIN -c android.intent.category.LEANBACK_LAUNCHER")); start(); time.sleep(1.5); s = state(); a = shot("tv")
    key("KEYCODE_MENU"); time.sleep(0.5); b = shot("tv-menu"); key("KEYCODE_DPAD_DOWN"); time.sleep(0.5); c = shot(); key("KEYCODE_DPAD_CENTER"); time.sleep(0.7); d = shot("tv-opened"); check(f"a television with a remote: {s['cols']}x{s['rows']}", min(differ(a, b), differ(b, c), differ(c, d)) > 0.0005, (differ(a, b), differ(b, c), differ(c, d)))
    sh("input keyevent --longpress KEYCODE_DPAD_CENTER"); time.sleep(2); check("holding the middle button brings a keyboard", keyboard()); key("KEYCODE_BACK")
    sh("wm size reset; wm density reset")

    adb("uninstall", APP)

def leaves():
    """Calls, messages, pages, maps and the camera, in the apps that are there already."""
    words = lambda: " ".join(adb("exec-out", f"run-as {APP} cat files/screen.txt", check=False).split())
    sh(f"am force-stop {APP}", check=False); adb("uninstall", APP, check=False); sh("wm size reset; wm density reset; input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard"); adb("install", "-g", f"{ROOT}/out/heme-debug.apk"); start("--ez words true"); time.sleep(2.5)
    sh("uiautomator dump /sdcard/w.xml", check=False); tree = sh("cat /sdcard/w.xml", check=False); check("a screen reader finds the ideas as buttons", re.search(r'text="a clock"[^>]*class="android.widget.Button"', tree), tree[-1500:])
    m = logged(r"HEME pressed (.*)", lambda: start("--es press " + q("a clock"))); check("and can go to one and press it", m and m.group(1) == "android.widget.Button true true" and until(lambda: "It is kept" in words()), (m and m.group(1), words())); sh("uiautomator dump /sdcard/w.xml", check=False); logged(r"HEME pressed", lambda: start("--es press undo")); check("and take it back again", until(lambda: "It is kept" not in words()), words()); time.sleep(1)
    powers = int(state()["powers"]); print("     telephone", bool(powers & 16384), "browser", bool(powers & 8192), "camera", bool(powers & 32768))
    def goes(line, name, bit, held=None):
        if not powers & bit: return
        text(line); key("KEYCODE_ENTER"); ok = until(lambda: "mCurrentFocus=Window" in focus() and APP not in focus(), 12); time.sleep(3); shot("leaves-" + name); check(f"{name}: another app is in front", ok, (focus(), words()))
        if held:
            # The other app is there before its fields are.
            def seen(): sh("uiautomator dump /sdcard/w.xml", check=False); return re.sub(r"[^\w ]", "", sh("cat /sdcard/w.xml", check=False))
            check(f"{name}: filled in", until(lambda: held in seen(), 15), seen()[-1500:])
        sh("input keyevent KEYCODE_HOME"); time.sleep(1); start("--ez words true"); time.sleep(1.5); check(f"{name}: Heme is as it was", APP in focus() and state()["running"] == "true", focus())
    text("Anna's number is 050 123 4567"); key("KEYCODE_ENTER"); check("a number is kept", until(lambda: "0501234567" in words(), 6), words())
    goes("call Anna", "call", 16384); goes("text Anna saying on my way", "message", 16384, "on my way")
    goes("open wikipedia.org", "page", 8192); goes("directions to Dubai Mall", "map", 16384); goes("take a photo", "camera", 32768); goes("my photos", "photos", 32768)
    start("--es out " + q("share:Open%20this%3A%20https%3A%2F%2Fa.example%2F%23b")); time.sleep(1)
    def sheet(): sh("uiautomator dump /sdcard/w.xml", check=False); return sh("cat /sdcard/w.xml", check=False)
    check("a link goes to the phone's own list of apps, as it was meant", powers & 65536 and until(lambda: "https://a.example/#b" in sheet(), 15), (powers, sheet()[-1500:])); shot("leaves-share"); key("KEYCODE_BACK")
    time.sleep(1); start("--ez words true"); time.sleep(1); text("make a shopping list with milk and bread"); key("KEYCODE_ENTER"); time.sleep(2); text("print my shopping list"); key("KEYCODE_ENTER")
    check("a list goes to Android's own print window", powers & 8388608 and until(lambda: "printspooler" in focus(), 20), (powers, focus(), words())); time.sleep(6); shot("leaves-print"); key("KEYCODE_BACK"); time.sleep(1)
    adb("uninstall", APP)

def set_(): return "os.heme.RING" in sh("dumpsys alarm").split("Past-due")[0] # Android has an alarm of ours

def rings():
    """Reminders. The clock is set forward instead of waiting; the emulator has no sound, so what Android was asked for is read."""
    words = lambda: adb("exec-out", f"run-as {APP} cat files/screen.txt", check=False)
    flat = lambda: " ".join(words().split()) # a sentence goes on in the next row
    shows = lambda rx, t=8: until(lambda: re.search(rx, flat()), t)
    clock = lambda: int(sh("date +%s"))
    def ahead(s): sh(f"su 0 date @{clock() + s} > /dev/null")
    def note():
        """What Android shows of Heme's notifications, one text for each."""
        out = sh("dumpsys notification --noredact"); out = out.split("Notification List:")[1].split("\n  mArchive")[0] if "Notification List:" in out else ""
        return [r for r in re.split(r"(?=NotificationRecord\()", out) if f"pkg={APP} " in r]
    alarm = lambda: [int(v) // 1000 for v in re.findall(r"tag=\*walarm\*:os\.heme\.RING\n(?:.*\n){1,4}?.*?triggerTime=(\d+)", sh("dumpsys alarm"))]
    def remind(what):
        # Just installed, Heme is some seconds behind the typing: wait for the whole sentence to come back.
        text(f"remind me to {what}"); key("KEYCODE_ENTER"); until(lambda: "Reminds you " + what[what.index("in "):] in flat() and "remind me to" not in flat()); time.sleep(0.8); seen = flat(); time.sleep(0.8); return seen
    def fresh():
        sh(f"am force-stop {APP}", check=False); adb("uninstall", APP, check=False); adb("install", f"{ROOT}/out/heme-debug.apk"); start("--ez words true"); time.sleep(2.5)
    asleep = lambda: "mWakefulness=Awake" not in sh("dumpsys power")
    def close():
        """Closed as Android closes it: out of sight, and then its process is ended."""
        key("KEYCODE_HOME"); time.sleep(2); sh(f"am kill {APP}"); return until(lambda: not pid(), 6)
    def wake(): sh("input keyevent KEYCODE_WAKEUP"); sh("wm dismiss-keyguard"); time.sleep(1)
    sh("wm size reset; wm density reset"); wake()

    fresh(); check("nobody is asked about notifications at the start", APP in focus() and "ermission" not in focus(), focus())
    seen = remind("water the plants in 2 minutes"); check("a reminder is repeated back, and rings when closed", "Reminds you in 2 minutes" in seen and "while Heme is open" not in seen, seen)
    check("the first one says why", shows("also rings when Heme is closed", 4), words()); check("and then Android asks", until(lambda: "ermission" in focus(), 8), focus()); shot("rings-asks")
    check("a no is explained", tap_text("don.t allow") and shows("Without notifications"), words()); shot("rings-refused")
    seen = remind("feed the cat in 3 minutes"); check("from then on it says so", "while Heme is open" in seen, seen); time.sleep(4); check("and doesn't ask again", APP in focus() and "ermission" not in focus(), focus())

    fresh(); remind("water the plants in 2 minutes"); until(lambda: "ermission" in focus(), 8); check("a yes", tap_text("allow")); time.sleep(1); check("Android has the alarm", set_())
    ahead(116); check("in sight Heme rings itself", shows("Now, ", 12) and shows("in 10 minutes"), words()); time.sleep(1.2); shot("rings-open"); check("and Android doesn't", not note(), note())
    check("aloud", int(state()["played"]) > 20000, state()); key("KEYCODE_TAB"); time.sleep(0.4); key("KEYCODE_ENTER"); check("done ends it", until(lambda: "in 10 minutes" not in words()), words())

    remind("take the pills in 2 minutes"); check("it closes", close(), pid()); check("the alarm stays", set_()); key("KEYCODE_SLEEP"); time.sleep(1.5); check("the screen is off", asleep())
    ahead(116); check("closed, with the screen off, it rings", until(lambda: any("take the pills" in n.lower() for n in note()), 15), note()); n = "".join(note())
    check("with the sound of alarms, over and over, for somebody at home to hear", "INSISTENT" in n and "USAGE_ALARM" in n, n[:3000]); check("it lights the screen and shows its card", until(lambda: not asleep() and "os.heme.Card" in focus(), 8), focus()); time.sleep(1.5); shot("rings-card")
    was = clock(); check("in 10 minutes, on the card", tap_text("in 10 minutes") and until(lambda: not note() and "Card" not in focus(), 8), (note(), focus())); time.sleep(8); wake(); key("KEYCODE_HOME"); close()
    ahead(590 - (clock() - was)); check("it comes again ten minutes later", until(note, 25), (clock() - was, note())); time.sleep(1); shot("rings-again")
    sh("cmd statusbar expand-notifications"); time.sleep(1.5); shot("rings-shade"); check("done, on the notification", tap_text("done") and until(lambda: not note(), 8), note()); sh("cmd statusbar collapse"); time.sleep(8)
    start("--ez words true"); time.sleep(2.5); check("and Heme knows", "in 10 minutes" not in words() and not re.search("pills.*now", words(), re.I), words())

    remind("call the doctor in 2 minutes"); close(); ahead(116); until(note, 15); ahead(70); check("after a minute it is silent and still there", until(lambda: note() and "INSISTENT" not in "".join(note()), 20), "".join(note())[:1500])
    start("--ez words true"); check("opened later, it is shown as missed", shows("You missed this", 8), words()); shot("rings-missed"); check("and not twice", not note(), note()); time.sleep(1.2); key("KEYCODE_TAB"); time.sleep(0.4); key("KEYCODE_ENTER"); time.sleep(1)

    remind("lock the door in 4 minutes"); close(); at = clock(); adb("reboot"); time.sleep(8)
    adb("wait-for-device", timeout=180); until(lambda: sh("getprop sys.boot_completed", check=False).strip() == "1", 180); check("after a restart of the phone Android has it again, unopened", until(set_, 60)); sh("settings put global auto_time 0")
    wake(); left = at + 238 - clock(); ahead(left) if left > 0 else None; check("and it rings", until(lambda: any("lock the door" in n.lower() for n in note()), 30), (left, note())); shot("rings-restarted")
    sh(f"su 0 date @{int(time.time())} > /dev/null"); adb("uninstall", APP)

def circle():
    """A computer in a terminal, the hub and this phone. Only the helper with ears and hands is played."""
    read = lambda n: open(f"{work}/{n}").read() if os.path.exists(f"{work}/{n}") else ""
    def put(n, t): open(f"{work}/{n}", "w").write(t); return f"{work}/{n}"
    helper = put("helper", f"""#!/bin/sh
case $1 in
  ears) cat > {work}/sound.wav; cat {work}/words;;
  voice) cat > /dev/null; cat {work}/answer.wav;;
  offers) cat {work}/offers;;
  do) cat >> {work}/done; echo >> {work}/done; echo "It is open.";;
esac
"""); os.chmod(helper, 0o755)
    put("offers", '{"name":"open_app","risk":"safe","about":"Opens a program","args":[{"name":"name","about":"its name","max":100}]}\n{"name":"open_url","risk":"ask","about":"Opens a page","args":[{"name":"url","about":"its address","max":500}]}\n')
    with wave.open(f"{work}/answer.wav", "wb") as f: f.setparams((1, 2, 24000, 0, "NONE", "")); f.writeframes(b"".join(struct.pack("<h", int(9000 * math.sin(i * 0.1))) for i in range(48000)))
    # Loud and soft like a voice, 30 seconds.
    put("page.html", "<title>a page</title>"); open(f"{work}/talk.pcm", "wb").write(b"".join(struct.pack("<h", int(16000 * math.sin(i / 16000 * 2 * math.pi * 220) * (0.4 + 0.6 * abs(math.sin(i / 16000 * 9))))) for i in range(480000)))
    port = free(18800); hub = subprocess.Popen([f"{ROOT}/out/heme-hub", "--port", str(port), "--page", f"{work}/page.html", "--letters", "none"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    pc = Term("--ledger", f"{work}/pc", "--companion", helper, "--hub", f"127.0.0.1:{port}", "--no-net", exe=f"{ROOT}/out/heme-linux-x64", cols=110, rows=34)
    # Esc and a letter that arrive together are Alt and that letter in every terminal, so Esc gets time of its own.
    pc_line = lambda s: [pc.send(k, 0.5 if k == "\x1b" else 0.06) for k in ("\x1b", *s, "\r")]
    pc_shows = lambda rx, t=8: pc.until(lambda: re.search(rx, pc.text()), t)
    def waits(f, t=8): return pc.until(f, t) # the terminal is read meanwhile, or it would stop
    words = lambda: adb("exec-out", f"run-as {APP} cat files/screen.txt", check=False)
    shows = lambda rx, t=8: waits(lambda: re.search(rx, words()), t)
    log = lambda: adb("logcat", "-d", "-v", "raw", "-s", "Heme")
    def spot(rx):
        """The middle of the first match, in pixels."""
        for y, line in enumerate(words().split("\n")):
            if m := re.search(rx, line): return int(s["left"]) + (m.start() + m.end()) * int(s["cell"]) // 2, int(s["top"]) + (y * 2 + 1) * int(s["cell"])
    TALK = r"\btalk\b\W*$"  # the button is at the right edge, whatever comes before the word
    def finger(what, at): sh(f"input motionevent {what} {at[0]} {at[1]}")
    def tap(rx):
        at = waits(lambda: spot(rx)); sh(f"input tap {at[0]} {at[1]}") if at else None; return at
    def say(sentence, ms=2500):
        put("words", sentence); at = spot(TALK)
        if at: sh(f"input swipe {at[0]} {at[1]} {at[0]} {at[1]} {ms}")
        return at
    def ready(t=40):
        """Puts an answer away and waits for the button in the corner."""
        key("KEYCODE_ESCAPE"); time.sleep(0.8); return waits(lambda: spot(TALK), t)
    def typed(line): text(line); key("KEYCODE_ENTER")
    def hook():
        """The real microphone is never opened after this, and the screen is there as text."""
        nonlocal s
        time.sleep(1); start("--es mic talk.pcm --ez words true --ez speech false"); s = state(); time.sleep(0.6)
    granted = lambda: "RECORD_AUDIO: granted=true" in sh(f"dumpsys package {APP}")
    s = {}
    try:
        sh(f"am force-stop {APP}", check=False); adb("uninstall", APP, check=False); sh("wm size reset; wm density reset")
        adb("install", f"{ROOT}/out/heme-debug.apk"); adb("push", f"{work}/talk.pcm", "/data/local/tmp/talk.pcm"); start(); time.sleep(2)
        sh(f"run-as {APP} cp /data/local/tmp/talk.pcm files/talk.pcm"); hook(); adb("reverse", f"tcp:{port}", f"tcp:{port}")
        check("the microphone isn't asked for at the start", APP in focus() and not granted(), focus()); check("it says it has a microphone and a speaker, and no lock", int(s["powers"]) & 224 == 96, s)
        # Android's own ears are turned off here: this phone hears only through the computer.
        check("with nothing that writes speech down, there is no talk button", shows("What do you") and not spot(TALK), words())
        key("KEYCODE_F9"); check("and the talk key says so, and that typing works", shows("write down what you say"), words()); check("and opens no keyboard", not keyboard()); key("KEYCODE_ESCAPE")

        pc.shows("Nothing here yet"); pc_line("name desk"); pc_line("circle new"); m = pc_shows(r"http://127\.0\.0\.1:\d+/#[\w-]+"); check("the computer starts a circle", m, pc.text())
        sh(f"am start -W -a android.intent.action.VIEW -d {q(m.group().replace('http', 'heme', 1))}"); check("the phone asks", shows("join this circle")); time.sleep(1); key("KEYCODE_Y"); check("the computer asks whether to let the phone in", pc_shows("let this device in"), pc.text()); time.sleep(1); pc.send("y"); pc.pump(1); check("the phone joins from the invitation", pc_shows("joined|● "), pc.text())
        # Whoever once saw the invitation can write it with an address of their own.
        sh(f"am start -W -a android.intent.action.VIEW -d {q(re.sub('127.0.0.1:[0-9]+', '203.0.113.9:7000', m.group()).replace('http', 'heme', 1))}"); check("the circle's own link with another address asks, and names both", shows("use another address") and shows("203.0.113.9") and "127.0.0.1" in words(), words()); shot("circle-elsewhere")
        time.sleep(1); key("KEYCODE_N"); check("a no leaves the phone where it was", waits(lambda: "use another address" not in words()), words()); pc.pump(3); check("and still linked", state()["linked"] == "true", state())
        # Put away in the middle of a sentence: the phone stays in the circle just long enough for the computer to have it.
        text("buy milk and"); check("half a sentence stands at the bottom", shows("buy milk and"), words()); key("KEYCODE_HOME"); pc.pump(3)
        pc_line("carry on here"); check("what was half typed on it goes on at the computer", pc_shows("buy milk and"), pc.text()); pc.send("\x1b", 0.5); pc.send("\x1b", 0.5)
        hook(); check("and is not on the phone too", waits(lambda: state()["linked"] == "true") and waits(lambda: "buy milk and" not in words()), words())
        pc_line("hands on"); time.sleep(1.5); typed("use desk"); a, b = shows(r"\b\d{3} ?\d{3}\b"), pc_shows(r"\b\d{3} ?\d{3}\b"); check("the same six digits on both", a and b and a.group() == b.group(), words() + pc.text()); shot("circle-digits")
        time.sleep(1); tap("y the same  "); pc.send("3"); check("both say yes, and the phone can talk", waits(lambda: "y the same" not in words() and spot(TALK)), words())
        if keyboard(): key("KEYCODE_BACK"); time.sleep(1)
        s = state(); time.sleep(0.6)

        adb("logcat", "-b", "main", "-c"); say("[BLANK_AUDIO]"); check("first Heme says why, then Android asks", shows("keeps no recording", 4) and waits(lambda: "ermission" in focus()), focus()); shot("circle-asks"); time.sleep(24); check("a late no is explained", tap_text("don.t allow") and shows("microphone"), words()); shot("circle-refused"); check("and nothing was recorded", "mic open" not in log() and state()["heard"] == "0")
        ready(); say("[BLANK_AUDIO]"); check("a yes the next time", tap_text("while using the app") and waits(granted)); check("and it listens at once", waits(lambda: "mic open" in log()), log()); check("in a call, since the question took the finger away", shows("hang up"), words()); time.sleep(1); tap("hang up"); check("until a tap hangs up", waits(lambda: "mic closed" in log(), 2), log()); ready(); say("[BLANK_AUDIO]"); check("noise is not a wish", shows("heard nothing"), words())
        ready(); adb("logcat", "-b", "main", "-c")

        # It was open when Android asked, and Android brings it back after that.
        if keyboard(): key("KEYCODE_BACK"); waits(lambda: not keyboard()); time.sleep(1)
        at = spot(TALK); put("words", "Open Firefox on my computer."); finger("DOWN", at); check("a held finger opens the microphone", waits(lambda: "mic open" in log()), log()); pc.pump(2); shot("circle-listening")
        check("and it stays open", "mic closed" not in log()); finger("UP", at); check("letting go closes it", waits(lambda: "mic closed" in log(), 2), log()); check("no keyboard for that", not keyboard())
        check("a sentence said to the phone opens a program on the computer", waits(lambda: '"open_app"' in read("done"), 15), words() + pc.text()); check("the computer got the sound", os.path.exists(f"{work}/sound.wav") and os.path.getsize(f"{work}/sound.wav") > 30000)
        check("the answer is on the phone", shows("It is open"), words()); shot("circle-answer"); check("and is spoken", waits(lambda: int(state()["played"]) >= 90000, 6), state())

        time.sleep(2.5); ready(); adb("logcat", "-b", "main", "-c"); finger("DOWN", spot(TALK)); check("a held finger listens", waits(lambda: "mic open" in log())); key("KEYCODE_HOME")
        check("leaving Heme closes the microphone", waits(lambda: "mic closed" in log(), 3), log()); adb("logcat", "-b", "main", "-c"); start(); time.sleep(2); check("and coming back doesn't open it", "mic open" not in log(), log())
        # The held finger goes up at last: Android takes no second one of these while the first is down.
        finger("UP", (540, 1200)); at = ready(); adb("logcat", "-b", "main", "-c"); finger("DOWN", at); check("a finger opens it again", waits(lambda: "mic open" in log()), (at, words(), state(), log())); time.sleep(0.5); finger("CANCEL", at); check("a cancelled touch lets go", waits(lambda: "mic closed" in log(), 2), log())
        ready()

        adb("logcat", "-b", "main", "-c"); start("--es edit " + q("t\U00010029")); pc.pump(1.5); check("a pasted character with the number of F9 is only a letter", "mic open" not in log() and re.search("\U00010029|10029", words()), log() + words()); start("--es edit d1"); ready()
        key("KEYCODE_F9"); check("the key F9 begins a call", waits(lambda: "mic open" in log()) and shows("hang up"), log()); time.sleep(1); key("KEYCODE_F9"); check("and F9 again mutes it", waits(lambda: "mic closed" in log(), 3), log()); ready()

        # A call: it records and speaks at the same time. One sentence, then a quiet room.
        voice = lambda i: int(9000 * ((0.6 if i * 380 // 16000 % 2 else -0.6) + (0.4 if i * 1900 // 16000 % 2 else -0.4)) * min(1, (i % 3200) / 400, max(0, 2600 - i % 3200) / 400)) if 24000 <= i < 56000 else i * 7919 % 41 - 20
        open(f"{work}/call.pcm", "wb").write(b"".join(struct.pack("<h", voice(i)) for i in range(16000 * 60))); adb("push", f"{work}/call.pcm", "/data/local/tmp/call.pcm"); sh(f"run-as {APP} cp /data/local/tmp/call.pcm files/call.pcm")
        put("words", "Open Firefox on my computer."); put("done", ""); start("--es mic call.pcm --ez log true"); n = int(state()["played"]); ready(); adb("logcat", "-b", "main", "-c"); tap(TALK); check("a tap starts a call", waits(lambda: "mic open" in log()) and shows("hang up"), log() + words()); check("what is said in it is done", waits(lambda: "open_app" in read("done"), 20), words() + pc.text()); pc.pump(1); shot("circle-call"); at = spot("Open Firefox"); sh(f"input tap {at[0]} {at[1]}") if at else None; pc.pump(1); check("a tap on what was said opens no keyboard", at and not keyboard(), words())
        pc.pump(3); a = log(); now = int(state()["played"]); check("and answered aloud, with the microphone open", now > n + 40000 and "mic closed" not in a, (n, now, a)); check("the log says what happened, and never the words", '"' in a and "Firefox" not in a, a)
        adb("logcat", "-b", "main", "-c"); key("KEYCODE_HOME"); pc.pump(15); a = log(); check("a call outlives a look at another app", "mic closed" not in a and "link" not in a, a); check("but not 30 seconds", waits(lambda: "mic closed" in log() and "link: " in log() and "ended" in log(), 30), log()); adb("logcat", "-b", "main", "-c"); start(); pc.pump(2); check("and coming back doesn't open the microphone", "mic open" not in log() and "hang up" not in words(), log() + words())
        waits(lambda: state()["linked"] == "true"); ready(); adb("logcat", "-b", "main", "-c"); tap(TALK); waits(lambda: "mic open" in log()); time.sleep(1); sh("input keyevent KEYCODE_SLEEP"); check("turning the screen off hangs up", waits(lambda: "mic closed" in log(), 4), log()); sh("input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard"); time.sleep(1.5); start("--ez log false --es mic talk.pcm"); waits(lambda: state()["linked"] == "true"); ready()

        def card(site):
            ready(); typed(f"open {site} on desk"); ok = shows("y do it") and site in words(); time.sleep(1)
            if keyboard(): key("KEYCODE_BACK"); time.sleep(1)
            return ok
        global_state = lambda: (words(), pc.text(), read("done"))
        check("a risky wish is a card", card("example.com"), words()); shot("circle-card"); check("and nothing happened yet", "example.com" not in read("done"))
        at = spot("y do it"); finger("DOWN", at); finger("CANCEL", at); pc.pump(2); check("a cancelled touch on yes says nothing", "example.com" not in read("done") and spot("y do it"), global_state())
        tap("y do it"); check("a touch on yes does it", waits(lambda: "example.com" in read("done")), global_state()); check("and opens no keyboard", not keyboard())

        # A reminder rings on both, and an answer on one is enough. In real time, since the computer's clock stays as it is.
        def rung(what):
            pc_line(f"remind me to {what} in 1 minute"); pc_shows("Reminds you in 1 minute"); ok = waits(set_, 15)
            if waits(lambda: "ermission" in focus(), 5): tap_text("allow")
            key("KEYCODE_HOME"); time.sleep(1); key("KEYCODE_SLEEP"); return ok and waits(lambda: "os.heme.Card" in focus(), 80) and pc_shows("in 10 minutes", 10)
        check("a reminder rings on the computer and on the sleeping phone", rung("feed the cat"), (focus(), set_(), words(), pc.text())); pc.pump(2); pc.send("\t"); pc.send("\r"); check("done on the computer ends it on the phone", waits(lambda: "Card" not in focus(), 10), focus())
        sh("input keyevent KEYCODE_WAKEUP"); sh("wm dismiss-keyguard"); start(); waits(lambda: state()["linked"] == "true")
        check("and once more", rung("walk the dog"), (focus(), pc.text())); pc.pump(2); check("done can be pressed on the closed phone", tap_text("done") and waits(lambda: "Card" not in focus(), 8), (focus(), log())); check("and ends it on the computer", pc.until(lambda: "in 10 minutes" not in pc.text(), 12), (log(), pc.text()))
        sh("input keyevent KEYCODE_WAKEUP"); sh("wm dismiss-keyguard"); start(); time.sleep(1)

        # With a screen lock.
        sh("locksettings set-pin 1234"); key("KEYCODE_HOME"); time.sleep(1); start(); hook(); check("a new screen lock is noticed", int(s["powers"]) & 128, s); waits(lambda: state()["linked"] == "true"); pc.pump(32) # a kernel that starts asks what the computer can do before it is linked, and again after 30 seconds
        check("another card", card("example.org"), words()); tap("y do it"); check("now Android asks who it is", waits(lambda: APP not in focus()), focus()); time.sleep(1); shot("circle-lock"); key("KEYCODE_BACK"); waits(lambda: APP in focus()); pc.pump(2)
        check("a cancelled question is a no", APP in focus() and "example.org" not in read("done"), focus()); shot("circle-lock-no"); check("and the phone doesn't wait for more", spot("y do it") or "example.org" not in words(), words())
        check("a third card", card("example.net"), words()); tap("y do it"); check("Android asks again", waits(lambda: APP not in focus()), focus()); time.sleep(1.5); text("1234"); key("KEYCODE_ENTER"); check("the right PIN is a yes", waits(lambda: "example.net" in read("done"), 12), global_state()); check("and it stayed in the circle", state()["linked"] == "true")

        key("KEYCODE_ESCAPE"); time.sleep(1); sh("uiautomator dump /sdcard/ui.xml", check=False); m = re.search(r'text="([^"]*What do you want[^"]*)"[^>]*class="android.widget.\w+"', sh("cat /sdcard/ui.xml", check=False)); check("a screen reader finds the words, without the lines", m and not re.search("[\u2500-\u25ff]", m.group(1)), m or sh("cat /sdcard/ui.xml", check=False)[:1500])

        # The class that really records. The emulator has no sound at all, so what it hears is silence.
        sh(f"am force-stop {APP}"); start(); time.sleep(3); n = int(state()["heard"]); at = [int(v) for v in at] if at else None; at = (int(s["left"]) + (int(s["cols"]) - 8) * int(s["cell"]), int(s["top"]) + (int(s["rows"]) * 2 - 3) * int(s["cell"]))
        finger("DOWN", at); time.sleep(2); using = f"pack:{APP}" in sh("dumpsys audio"); finger("UP", at); time.sleep(1); n = int(state()["heard"]) - n; check(f"Android's recorder gives sound: {n} bytes", n > 32000 and using, using)
    finally:
        sh("locksettings clear --old 1234", check=False); hub.kill(); pc.p.kill()
        adb("uninstall", APP, check=False)

def letters():
    """Messages with somebody else, who has Heme on a computer: Tom in a terminal, at the same hub. While Heme is closed a
    message comes as a quiet notification, through the one connection Keep holds on the charger or when asked; and after a
    restart a reminder rings before the first unlock, without its words."""
    words = lambda: adb("exec-out", f"run-as {APP} cat files/screen.txt", check=False)
    flat = lambda: " ".join(re.sub("[│╭╮╰╯─]", " ", words()).split()) # a sentence goes on after the edge of its card
    def note():
        out = sh("dumpsys notification --noredact"); out = out.split("Notification List:")[1].split("\n  mArchive")[0] if "Notification List:" in out else ""
        return [r for r in re.split(r"(?=NotificationRecord\()", out) if f"pkg={APP} " in r]
    keeps = lambda: "isForeground=true" in sh(f"dumpsys activity services {APP}/.Keep", check=False)
    port = free(18900); hub = subprocess.Popen([f"{ROOT}/out/heme-hub", "--port", str(port), "--page", f"{ROOT}/out/heme.html", "--letters", "none"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    pc = Term("--ledger", f"{work}/tom", "--hub", f"127.0.0.1:{port}", "--no-net", exe=f"{ROOT}/out/heme-linux-x64", cols=110, rows=34)
    pc_type = lambda s: [pc.send(k, 0.06) for k in (*s, "\r")]
    pc_line = lambda s: [pc.send(k, 0.5 if k == "\x1b" else 0.06) for k in ("\x1b", *s, "\r")]
    pc_shows = lambda rx, t=8: pc.until(lambda: re.search(rx, " ".join(pc.text().split())), t)
    shows = lambda rx, t=8: pc.until(lambda: re.search(rx, flat()), t)
    typed = lambda line: (text(line), key("KEYCODE_ENTER"), time.sleep(0.5))
    def home(): key("KEYCODE_HOME"); pc.pump(2)
    def link():
        """The whole link: beside its picture it takes two lines."""
        rows = [re.split("[▀▄█]", r.strip(" │"))[0].strip() for r in pc.text().split("\n")]
        at = next((i for i, r in enumerate(rows) if "/#share-" in r), None)
        if at is None: return None
        return rows[at] + (rows[at + 1] if re.fullmatch(r"[0-9A-Z-]+", rows[at + 1]) else "")
    try:
        sh(f"am force-stop {APP}", check=False); adb("uninstall", APP, check=False); sh("wm size reset; wm density reset")
        adb("install", f"{ROOT}/out/heme-debug.apk"); adb("reverse", f"tcp:{port}", f"tcp:{port}"); sh(f"pm grant {APP} android.permission.POST_NOTIFICATIONS", check=False)
        sh("dumpsys battery set ac 1"); start("--ez words true"); pc.pump(3)
        pc.shows("Nothing here yet"); pc_line("circle new"); pc.pump(2); pc_line("write to Anna: are you there?")
        if pc_shows("What", 4): pc_type("Tom")
        pc_shows("Write to Anna with Heme"); pc.send("y"); m = pc.until(link, 10); check("Tom gets a link to give to Anna", m, pc.text()); pc.send("y")
        typed(m or "no link"); check("the phone is asked, plainly, and says Heme does nothing a message says", shows("Tom wants to write with you", 15) and "never does" in flat(), words()); text("y")
        check("the conversation opens with his words", shows("are you there", 15), words()); time.sleep(1); shot("letters-phone")
        typed("yes, on my way"); pc_line("open the conversation with Anna"); check("Tom has her answer", pc_shows("yes, on my way", 15), pc.text()); check("and that it was read", pc_shows("read", 15), pc.text())

        # On the charger: Heme closed, one quiet connection, and a message is a notification, once, and no alarm.
        key("KEYCODE_ESCAPE"); home(); check("closed on the charger, it waits for messages", pc.until(keeps, 10), sh(f"dumpsys activity services {APP}", check=False)[:1500])
        pc_line("write to Anna: dinner is at 8"); check("a message rings while Heme is closed", pc.until(lambda: any("dinner is at 8" in n for n in note()), 30), note())
        n = "".join(r for r in note() if "dinner is at 8" in r); check("quietly, as a message: not insistent, no alarm sound", n and "INSISTENT" not in n and "USAGE_ALARM" not in n, n[:2000])
        sh("cmd statusbar expand-notifications"); time.sleep(1.5); shot("letters-shade"); check("read, on the notification", tap_text("read") and pc.until(lambda: not any("dinner is at 8" in r for r in note()), 10), note()); sh("cmd statusbar collapse")
        pc_line("open the conversation with Anna"); check("and Tom sees it was read", pc_shows(r"dinner is at 8.{0,80}read", 20), pc.text())
        sh("dumpsys battery set ac 0; dumpsys battery unplug"); check("off the charger it stops waiting", pc.until(lambda: not keeps(), 10))

        # When the person says so, always, with the cost said; and back.
        start("--ez words true"); pc.pump(2); typed("always wait for messages"); check("always, with what it costs", shows("more battery", 8), words()); shot("letters-always")
        home(); check("then it waits on battery too", pc.until(keeps, 10)); start("--ez words true"); pc.pump(2); check("not while Heme is in sight", pc.until(lambda: not keeps(), 6))
        typed("stop waiting for messages"); check("and never, when said", shows("no longer waits", 8), words()); home(); pc.pump(3); check("then nothing waits", not keeps())

        # A restart: before the first unlock a reminder rings with its title only, since the words are behind the lock.
        start("--ez words true"); pc.pump(2); typed("remind me to lock the door in 4 minutes"); pc.pump(2); text("y"); pc.pump(2); sh("locksettings set-pin 1234"); home(); at = int(sh("date +%s"))
        adb("reboot"); time.sleep(8); adb("wait-for-device", timeout=180); until(lambda: sh("getprop sys.boot_completed", check=False).strip() == "1", 180); sh("settings put global auto_time 0")
        left = at + 240 - int(sh("date +%s")); sh(f"su 0 date @{int(sh('date +%s')) + max(left, 0)} > /dev/null") if left > 0 else None
        check("locked after a restart, it rings", until(lambda: note(), 40), note()); n = "".join(note()); check("without its words", "lock the door" not in n, n[:2000]); shot("letters-locked")
        sh("input keyevent KEYCODE_WAKEUP"); sh("wm dismiss-keyguard"); time.sleep(1); text("1234"); key("KEYCODE_ENTER"); time.sleep(3)
        check("nothing crashed on the way", "FATAL EXCEPTION" not in adb("logcat", "-d", "-b", "crash"), adb("logcat", "-d", "-b", "crash")[-1500:])
    finally:
        sh("dumpsys battery reset", check=False); sh("locksettings clear --old 1234", check=False); sh("input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard", check=False); sh(f"su 0 date @{int(time.time())} > /dev/null", check=False)
        hub.kill(); pc.p.kill(); adb("uninstall", APP, check=False)

def speech():
    """Android's own ears and voice, with no computer beside it: docs/VOICE.md, "On a device alone". The microphone
    is a file. Where this computer has espeak-ng, the file says real words, so Android's ears have something to
    write down; otherwise only the way there is checked. The emulator has no sound, so what the voice said is read
    from the log, which never holds the words."""
    words = lambda: adb("exec-out", f"run-as {APP} cat files/screen.txt", check=False)
    shows = lambda rx, t=8: until(lambda: re.search(rx, words()), t)
    log = lambda: adb("logcat", "-d", "-v", "raw", "-s", "Heme")
    TALK = r"\btalk\b\W*$"
    def spot(rx):
        for y, line in enumerate(words().split("\n")):
            if m := re.search(rx, line): return int(s["left"]) + (m.start() + m.end()) * int(s["cell"]) // 2, int(s["top"]) + (y * 2 + 1) * int(s["cell"])
    def tap(rx):
        at = until(lambda: spot(rx)); sh(f"input tap {at[0]} {at[1]}") if at else None; return at
    def fetch(t):
        """A new phone hasn't fetched its ears yet: Android asks whether it may."""
        if not until(lambda: "DownloadActivity" in focus(), t): return
        time.sleep(1); shot("speech-fetching"); check("a phone that must first fetch what it needs to understand asks for that, and gets a yes", tap_text("download"), focus()); time.sleep(15)
    def hold(ms=4500 if shutil.which("espeak-ng") else 2500):
        # Where it stands still: the keyboard slides away and takes the button along.
        def rests(): a = spot(TALK); time.sleep(0.6); return a if a and a == spot(TALK) else None
        at = until(rests)
        if at: sh(f"input swipe {at[0]} {at[1]} {at[0]} {at[1]} {ms}")
        return at
    def typed(line): text(line); key("KEYCODE_ENTER")
    sentence, real = "a shopping list with milk and bread", bool(shutil.which("espeak-ng"))
    silence = bytes(16000)  # half a second
    if real:
        subprocess.run(["espeak-ng", "-v", "en-us", "-s", "140", "-w", f"{work}/said.wav", sentence], check=True)
        with wave.open(f"{work}/said.wav") as f: rate, raw = f.getframerate(), f.readframes(f.getnframes())
        got = struct.unpack(f"<{len(raw) // 2}h", raw); n = len(got) * 16000 // rate
        pcm = b"".join(struct.pack("<h", got[min(len(got) - 1, i * rate // 16000)]) for i in range(n))
    else:
        pcm = b"".join(struct.pack("<h", int(16000 * math.sin(i / 16000 * 2 * math.pi * 220) * (0.4 + 0.6 * abs(math.sin(i / 16000 * 9))))) for i in range(48000))
    open(f"{work}/speech.pcm", "wb").write(silence + pcm + silence * 12)
    s = {}
    sh(f"am force-stop {APP}", check=False); adb("uninstall", APP, check=False); sh("wm size reset; wm density reset; input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard")
    adb("install", f"{ROOT}/out/heme-debug.apk"); adb("push", f"{work}/speech.pcm", "/data/local/tmp/speech.pcm"); start(); time.sleep(2)
    sh(f"run-as {APP} cp /data/local/tmp/speech.pcm files/speech.pcm"); start("--es mic speech.pcm --ez words true --ez log true"); s = state(); time.sleep(0.6)
    powers = int(s["powers"]); ears, voice, away = powers & 4, powers & 8, powers & 524288
    print("     ears", bool(ears), "(they may send the sound away)" if away else "(on the device)" if ears else "", "voice", bool(voice), "real words", real)
    check("Android's own speech is told as the system's", not (ears or voice) or powers & 262144, powers)
    check("its voice speaks by itself", not voice or powers & 1048576, powers)
    check("talk is offered exactly where something hears", bool(shows("What do you") and spot(TALK)) == bool(ears), words())
    check("nobody is told to join a computer first", not re.search("circle first|Join your computer", words()), words())
    if voice:
        typed(sentence); time.sleep(1.5); adb("logcat", "-b", "main", "-c"); typed("read the screen")
        check("typed 'read the screen' is said by Android's voice, and the log has no words", until(lambda: re.search(r"speech: voice \d+ said", log()), 60) and "milk" not in log().lower(), (log(), words()))
        typed("slower"); check("'slower' is kept", holds("system/speed"), words())
        adb("logcat", "-b", "main", "-c"); typed("stop reading"); check("'stop reading' is quiet at once", "speech: voice" not in log() or "stopped" in log(), log())
        typed("drop"); key("KEYCODE_ESCAPE")
    if ears:
        adb("logcat", "-b", "main", "-c"); at = hold()
        check("the first press: Heme says why, then Android asks for the microphone", until(lambda: "ermission" in focus()) and shows("keeps no\\W+recording", 4), (at, s, words(), focus()))
        check("allowed", tap_text("while using the app")); fetch(4); key("KEYCODE_ESCAPE"); time.sleep(0.8)
        if away:
            adb("logcat", "-b", "main", "-c"); hold()
            check("before any sound goes to the system's ears, Heme asks by touch", shows("Where your voice goes") and "speech: ears" not in log(), (words(), log()))
            tap("not now"); time.sleep(1); check("and 'not now' sends nothing", "speech: ears" not in log(), log())
            hold(); shows("Where your voice goes"); tap("use it"); time.sleep(0.8); key("KEYCODE_ESCAPE"); time.sleep(0.8)
        adb("logcat", "-b", "main", "-c"); hold()
        check("Android writes it down" + (" with its own recogniser" if away else ", on the device"), until(lambda: re.search(r"speech: ears \d+ " + ("system" if away else "here"), log()), 10), log())
        check("and answers", until(lambda: re.search(r"speech: ears \d+ (wrote|heard nothing|failed)", log()), 30), log())
        if "error 13" in log(): # a new phone hasn't fetched its ears yet
            def again(): fetch(6); adb("logcat", "-b", "main", "-c"); hold(); return until(lambda: re.search(r"speech: ears \d+ (wrote|heard nothing)", log()), 20)
            check("and hears a little later", until(again, 150), log())
        if "failed" in log(): print("     it said:", " ".join(words().split())[-400:], "\n    ", " | ".join(re.findall(r"speech: .*", log())))
        # Where the same was typed before, for the voice to read, the answer to the spoken one is that it is there. A made-up voice
        # is misheard now and then, "red" for "bread": then it is a list of its own.
        if real: check("what was said makes the list", shows(r"You have that[\s│]+already|It is[\s│]+kept" if voice else r"It is[\s│]+kept", 20) and shows("○ Milk"), words()); shot("speech-list")
        else: check("a tone is no wish", shows("heard nothing", 20), words())
        check("no recording is kept", not re.search(r"\.(wav|pcm|3gp|amr)\b", sh(f"run-as {APP} ls -R files", check=False).replace("speech.pcm", "")), sh(f"run-as {APP} ls -R files", check=False))
    # Without Android's ears: no button, and the key says so.
    found = re.findall(r"^\s+packageName=(\S+)", sh("cmd package query-services -a android.speech.RecognitionService", check=False), re.M)
    for p in found: sh(f"pm disable-user --user 0 {p}", check=False)
    sh(f"am force-stop {APP}"); start("--es mic speech.pcm --ez words true"); time.sleep(2); s = state()
    check("a phone without speech recognition shows no talk button", not int(s["powers"]) & 4 and shows("What do you") and not spot(TALK), (s, words()))
    key("KEYCODE_F9"); check("and the talk key says it can't write down speech", shows("write down what you say"), words()); shot("speech-none")
    sh(f"am force-stop {APP}"); size(450, 450, 320); start("--ez round true --es mic speech.pcm --ez words true"); time.sleep(2); s = state()
    check("nor does a watch without it become one large button", not spot(TALK), words()); shot("speech-watch")
    for p in found: sh(f"pm enable --user 0 {p}", check=False)
    sh("wm size reset; wm density reset"); adb("uninstall", APP)

def media():
    """Photos and sound of the person's own: chosen in Android's chooser, kept sealed and without hidden data, shown as they are, and played with Android's own buttons while the screen is off."""
    import io
    words = lambda: " ".join(adb("exec-out", f"run-as {APP} cat files/screen.txt", check=False).split())
    def tune():
        m = logged(r"HEME tune (.*)", lambda: start("--ez tune true"), 8); return dict(re.findall(r"(\w+)=(\S*)", m.group(1))) if m else {}
    def session(): return sh("dumpsys media_session", check=False)
    def vivid(im):
        """The share of dots that are pure magenta or green: the real photo has many, its small picture is a grey blur."""
        b = im.resize((im.width // 4, im.height // 4), Image.NEAREST).tobytes(); return sum(1 for i in range(0, len(b), 3) if b[i] > 180 and b[i + 2] > 180 and b[i + 1] < 90 or b[i + 1] > 180 and b[i] < 90 and b[i + 2] < 90) * 3 / len(b)
    # A sentence goes to the line where everybody writes; F3 is the window for commands.
    def tell(line): text(line); key("KEYCODE_ENTER"); time.sleep(0.5)
    def choose(names): return logged(r"HEME chooses (\d+)", lambda: start("--es choose " + q(names)), 8)
    sh(f"am force-stop {APP}", check=False); adb("uninstall", APP, check=False); sh("wm size reset; wm density reset; input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard"); adb("install", "-g", f"{ROOT}/out/heme-debug.apk"); start("--ez words true"); time.sleep(2.5)
    powers = int(state()["powers"]); check("this phone keeps photos and sound inside Heme", powers & 16777216, powers); print("     takes photos into Heme", bool(powers & 33554432))
    asks = sh(f"dumpsys package {APP}"); check("no permission for files or the camera is asked for", not re.search(r"android\.permission\.(READ_MEDIA|READ_EXTERNAL|WRITE_EXTERNAL|CAMERA|MANAGE_EXTERNAL)", asks))

    # A photo of small squares, taken with the phone on its side, that says where it was taken, with what, and a note.
    im = Image.new("RGB", (400, 300)); im.putdata([(255, 0, 255) if (x // 10 + y // 10) % 2 else (0, 255, 0) for y in range(300) for x in range(400)])
    ex = Image.Exif(); ex[0x010F] = "HemeCam"; ex[0x0112] = 6; ex[0x8825] = {1: "N", 2: (25.0, 12.0, 0.0), 3: "E", 4: (55.0, 16.0, 0.0)}
    out = io.BytesIO(); im.save(out, "JPEG", quality=92, subsampling=0, exif=ex.tobytes()); raw = out.getvalue(); raw = raw[:2] + b"\xff\xfe" + struct.pack(">H", 13) + b"secret note" + raw[2:]
    check("the test photo carries a place, a camera and a note", b"HemeCam" in raw and b"secret note" in raw and len(Image.open(io.BytesIO(raw)).getexif().get_ifd(0x8825)) == 4 and Image.open(io.BytesIO(raw)).size == (400, 300))
    files = {"lake.jpg": raw, "nothing.jpg": b"this is no picture, only words\n" * 40, "nothing.mp3": b"this is no sound, only words\n" * 400}
    for name, secs in (("Morning.wav", 40), ("Evening.wav", 6)):
        w = io.BytesIO()
        with wave.open(w, "wb") as f: f.setparams((1, 2, 8000, 0, "NONE", "")); f.writeframes(b"".join(struct.pack("<h", int(6000 * math.sin(i * (0.2 if secs > 10 else 0.3)))) for i in range(8000 * secs)))
        files[name] = w.getvalue()
    for name, b in files.items():
        open(f"{work}/{name}", "wb").write(b); adb("push", f"{work}/{name}", f"/data/local/tmp/{name}"); sh(f"run-as {APP} cp /data/local/tmp/{name} files/{name}")

    tell("add a picture")
    check("Android's own chooser opens for pictures", until(lambda: APP not in focus() and re.search(r"documentsui|photopicker|providers\.media", focus()), 12), focus()); shot("media-chooser")
    key("KEYCODE_BACK"); time.sleep(1); key("KEYCODE_BACK") if APP not in focus() else None; time.sleep(1); start("--ez words true"); time.sleep(1)
    check("choosing nothing keeps nothing", APP in focus() and b"media/p-" not in ledger(), focus())

    choose("nothing.jpg"); tell("add a picture")
    check("a file that is no picture is not kept, and Heme says so", until(lambda: "can't read that file" in words(), 8) and b"media/p-" not in ledger(), words())
    choose("lake.jpg"); tell("add a picture")
    m = until(lambda: re.search(rb"media/p-([0-9a-f]{12})", ledger()), 12); pid_ = m.group(1).decode() if m else "none"
    check("the photo is a line in the ledger, and Heme asks who or what it is", m and until(lambda: "Who or what is it" in words(), 6), words())
    logged(r"HEME media (-?\d+) sealed=(\d+)", lambda: start(f"--es show {pid_}"), 8); kept = adb("exec-out", f"run-as {APP} cat files/media.opened", check=False, raw=True)
    check("what is kept is a picture again", kept[:3] == b"\xff\xd8\xff", kept[:8])
    check("the place, the camera and the note are gone from it", kept[:2] == b"\xff\xd8" and not any(t in kept for t in (b"HemeCam", b"secret note", b"Exif")) and len(Image.open(io.BytesIO(kept)).getexif()) == 0, [t for t in (b"HemeCam", b"secret note", b"Exif") if t in kept])
    check("and it stands upright, as it was held", kept[:2] == b"\xff\xd8" and Image.open(io.BytesIO(kept)).size == (300, 400), kept[:2] == b"\xff\xd8" and Image.open(io.BytesIO(kept)).size)
    sealed = adb("exec-out", f"run-as {APP} cat files/media/{pid_}", check=False, raw=True)
    check("at rest it is sealed: no picture can be read from the file", sealed[:8] == b"HEMEMED1" and b"JFIF" not in sealed and b"\xff\xd8\xff" not in sealed[:64], sealed[:16])
    time.sleep(1.5); a = shot("media-viewer"); check("the real photo is on the screen, not only its small picture", vivid(a) > 0.1, vivid(a))
    text("Lina at the lake"); key("KEYCODE_ENTER"); check("a name written under it is kept", holds("name Lina at the lake"))
    sh("uiautomator dump /sdcard/w.xml", check=False); tree = sh("cat /sdcard/w.xml", check=False); check("a screen reader hears its name", "Lina at the lake" in tree, tree[-1500:])
    key("KEYCODE_ESCAPE"); time.sleep(0.5)

    tell("a picture frame"); until(lambda: "not kept yet" in words(), 8); time.sleep(1); text("y"); time.sleep(2)
    a = shot("media-frame"); check("a frame on the glass shows it", vivid(a) > 0.02, vivid(a))
    tell("show the photo of lina"); check("it is found by its name", until(lambda: "on a page" in words(), 6), words())
    text("delete this photo"); key("KEYCODE_ENTER"); check("it can be deleted, and its bytes wait for undo", until(lambda: "For 7 days" in words(), 6) and pid_ in sh(f"run-as {APP} ls files/media"), words())
    tell("undo"); time.sleep(1); check("undo brings it back", holds("name Lina at the lake"))

    choose("nothing.mp3"); tell("add music")
    check("a file that is no sound is not kept", until(lambda: "can't read that file" in words(), 10) and len(sh(f"run-as {APP} ls files/media").split()) == 2, (words(), sh(f"run-as {APP} ls files/media")))
    choose("Morning.wav,Evening.wav"); tell("add music"); check("two songs are in Heme, called by their names", holds("\tMorning\t", 15) and holds("\tEvening\t"))
    tell("a music player"); until(lambda: "not kept yet" in words(), 8); time.sleep(1); text("y"); time.sleep(1.5)
    tell("play my music"); t = until(lambda: (lambda t: t if t.get("sounds") == "true" else None)(tune()), 15) or {}
    check("it plays", t.get("at") == "0" and t.get("title") == "Morning", t); shot("media-player")
    check("Android is told what plays, and a service keeps it going", t.get("session") == "true" and t.get("service") == "true" and "Morning" in session() and "isForeground=true" in sh(f"dumpsys activity services {APP}"), (t, session()[-800:]))
    key("KEYCODE_MEDIA_PAUSE"); t = until(lambda: (lambda t: t if t.get("sounds") == "false" else None)(tune()), 8) or {}; check("the pause button of a headset or the lock screen pauses it", t.get("playing") == "false", t)
    key("KEYCODE_MEDIA_PLAY"); t = until(lambda: (lambda t: t if t.get("sounds") == "true" else None)(tune()), 8) or {}; check("and its play button goes on", t.get("playing") == "true", t)
    tell("louder"); t = tune(); check("louder is louder", t.get("loud") == "85", t)
    before = int(tune().get("ms", 0)); key("KEYCODE_SLEEP"); time.sleep(5); dark = session(); in_front = sh(f"dumpsys activity services {APP}")
    sh("input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard"); time.sleep(1); start("--ez words true"); time.sleep(1.5); t = tune()
    check("it goes on while the screen is off", t.get("sounds") == "true" and int(t.get("ms", 0)) >= before + 3500 and "isForeground=true" in in_front and "Morning" in dark, (before, t))
    key("KEYCODE_MEDIA_NEXT"); t = until(lambda: (lambda t: t if t.get("at") == "1" and t.get("sounds") == "true" else None)(tune()), 8) or {}
    check("the next button plays the next one, and Heme shows it", t.get("title") == "Evening" and until(lambda: "Evening" in words(), 5), (t, words()))
    t = until(lambda: (lambda t: t if t.get("at") == "-1" else None)(tune()), 15) or {}
    check("the list ends by itself, and then nothing runs", t.get("service") == "false" and t.get("session") == "false" and "Player" not in sh(f"dumpsys activity services {APP}"), (t, sh(f"dumpsys activity services {APP}")[-600:]))

    tell("play my music"); until(lambda: tune().get("sounds") == "true", 10); sh(f"am force-stop {APP}"); size(450, 450, 320); start("--ez round true --ez words true"); time.sleep(2.5)
    tell("a music player"); time.sleep(1.5); shot("media-watch"); w = words(); check("on a watch the player is play, pause and next", "play" in w and "louder" not in w and "Add music" not in w, w)
    sh("wm size reset; wm density reset"); time.sleep(2)
    check("nothing crashed on the way", not crashes(), crashes()[:1500])
    adb("uninstall", APP)

def meaning():
    """The `meaning` job: body/web/meaning.js in a WebView nobody sees, with e5-small from a server of this test instead of
    the internet (out/ai/meaning, see tools/meaning_e5.mjs). Nothing is fetched before the yes; then a sentence the tables
    alone don't do becomes a deed. Skipped where the WebView is older than 91 or the device too small (Meaning.can)."""
    files = f"{ROOT}/out/ai/meaning"
    if not os.path.exists(f"{files}/model.onnx"): print("skip meaning: no out/ai/meaning"); return
    asked = []
    class Shelf(http.server.BaseHTTPRequestHandler):
        def do_GET(s):
            asked.append(s.path); n = s.path.rsplit("/", 1)[-1]
            if n not in ("ort.mjs", "ort.wasm", "tokenizer.json", "model.onnx"): s.send_response(404); s.end_headers(); return
            b = open(f"{files}/{n}", "rb").read()
            try: s.send_response(200); s.send_header("Access-Control-Allow-Origin", "*"); s.send_header("Content-Length", str(len(b))); s.end_headers(); s.wfile.write(b)
            except OSError: pass
        def log_message(s, *a): pass
    web = http.server.ThreadingHTTPServer(("0.0.0.0", 0), Shelf); threading.Thread(target=web.serve_forever, daemon=True).start()
    words = lambda: adb("exec-out", f"run-as {APP} cat files/screen.txt", check=False)
    def tell(line): text(line); key("KEYCODE_ENTER"); time.sleep(0.5)
    sh(f"am force-stop {APP}", check=False); adb("uninstall", APP, check=False); sh("wm size reset; wm density reset; input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard")
    adb("install", "-g", f"{ROOT}/out/heme-debug.apk"); start(f"--ez words true --es meaningfrom http://10.0.2.2:{web.server_port}/"); time.sleep(2.5)
    if not int(state().get("powers", "0")) & 134217728: print("skip meaning: this device has no power for it"); adb("uninstall", APP); return
    tell("zorp the blarg"); check("a sentence nobody knows offers the helper, with its size", until(lambda: "Understand you better?" in words() and "150 MB" in words(), 8), words())
    check("nothing is fetched before the yes", not asked, asked); shot("meaning-card")
    text("y"); check("after the yes the four files come, each once", until(lambda: len(asked) == 4, 180), asked)
    check("and Heme says the helper is here", until(lambda: "The helper is here" in " ".join(words().split()), 120), words())
    tell("1 minit timer pls"); check("a sentence the tables alone don't do becomes a deed", until(lambda: "I read that as" in " ".join(words().split()), 15), words()); shot("meaning-deed")
    check("nothing crashed on the way", not crashes(), crashes()[:1500])
    web.shutdown(); adb("uninstall", APP)

def plain():
    want = want_hash()
    if "arm64" in sh("getprop ro.product.cpu.abilist"):
        adb("install", "--abi", "arm64-v8a", f"{ROOT}/out/heme-debug.apk"); m = logged(r"HEME selftest (\w+) in (\d+) ms (\S+)", lambda: start("--ez selftest true"), 120)
        check("the arm64 library computes the same, translated", m and m.group(1) == want and "arm64" in sh(f"dumpsys package {APP} | grep primaryCpuAbi"), m and m.group(0)); adb("uninstall", APP)
    def inside(apk): z = zipfile.ZipFile(f"{ROOT}/out/{apk}"); return b"".join(z.read(n) for n in z.namelist() if n.endswith((".dex", ".so")))
    a, b = inside("heme.apk"), inside("heme-debug.apk"); hooks = (b"HEME mic", b"screen.txt", b"HEME selftest", b"Hooks_selftest", b"Tape;"); check("no hook is in the plain build, and all are in the other", all(h in b and h not in a for h in hooks), [(h, h in a, h in b) for h in hooks])
    adb("install", f"{ROOT}/out/heme.apk"); adb("logcat", "-b", "main", "-c"); start("--ez selftest true --ez state true"); time.sleep(3)
    check("the plain build has no hooks and keeps its files", "HEME" not in adb("logcat", "-d", "-v", "raw", "-s", "Heme") and "not debuggable" in sh(f"run-as {APP} ls 2>&1", check=False) and APP in focus())
    check("nothing crashed on the way", not crashes(), crashes()[:1500])

def member(link):
    """The plain app, as a person has it: opened by the invitation, named on its own keyboard."""
    port = re.search(r":(\d+)/", link)[1]; adb("install", f"{ROOT}/out/heme.apk"); adb("reverse", f"tcp:{port}", f"tcp:{port}")
    start(); time.sleep(3); sh(f"am start -W -a android.intent.action.VIEW -d {q(link.replace('http', 'heme', 1))}"); time.sleep(2.5); key("KEYCODE_Y"); time.sleep(2)
    text("name android"); key("KEYCODE_ENTER"); time.sleep(1); shot("android"); print("up", flush=True); sys.stdin.read(); shot("android-end")

try:
    if not serial: begin()
    for s in ("secure immersive_mode_confirmations confirmed", "system accelerometer_rotation 0", "system user_rotation 0", "global auto_time 0", "global auto_time_zone 0", "secure show_ime_with_hard_keyboard 1"): sh("settings put " + s)
    if opt.join: member(opt.join)
    for part in () if opt.join else (alone, leaves, rings, circle, speech, media, meaning, plain, letters):
        if opt.part in (None, part.__name__):
            # The part before may have left it locked. An open pad for a PIN that is gone only goes with the screen.
            sh("input keyevent KEYCODE_SLEEP"); time.sleep(1.5); sh("input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard"); time.sleep(1.5)
            check("the phone is awake and unlocked", "isKeyguardShowing=false" in sh("dumpsys window"))
            part()
    print("failed:", bad)
finally:
    if emulator and opt.keep: print(f"still running: --serial {serial}")
    elif emulator:
        try: adb("emu", "kill", check=False)
        except Exception: pass
        try: emulator.wait(30)
        except subprocess.TimeoutExpired: emulator.kill()
        subprocess.run([f"{SDK}/platform-tools/adb", "kill-server"], env=env, capture_output=True)
    if not opt.keep: shutil.rmtree(work, ignore_errors=True)
sys.exit(bad > 0)
