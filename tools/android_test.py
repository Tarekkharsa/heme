#!/usr/bin/env python3
"""Tests out/heme-debug.apk on an emulator of its own: python3 tools/android_test.py [--keep] [--shots DIR]

It makes a new virtual device in a temporary directory in out/ from the newest x86_64 system image, runs it
without a window on a free port, and removes it at the end. Your own devices and your adb server are
left alone. Needs the Android SDK, KVM, node and Pillow. What is on the screen is never read as
words, since those change: the ledger, the log and pictures say what happened."""
import argparse, glob, hashlib, http.server, os, re, shutil, socket, struct, subprocess, sys, tempfile, threading, time
from PIL import Image, ImageChops

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SDK = os.environ.get("ANDROID_HOME") or os.path.expanduser("~/Android/Sdk")
ap = argparse.ArgumentParser(); ap.add_argument("--keep", action="store_true", help="leave the emulator running"); ap.add_argument("--serial", help="use this running emulator, started by --keep"); ap.add_argument("--shots", default=f"{ROOT}/out/android/shots")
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
    adb("logcat", "-c"); ask()
    m = until(lambda: re.search(rx, adb("logcat", "-d", "-v", "raw", "-s", "Heme")), t)
    return m
def state(): return dict(re.findall(r"(\w+)=(\S+)", logged(r"HEME state (.*)", lambda: start("--ez state true")).group(1)))
def ledger(): return adb("exec-out", f"run-as {APP} cat files/ledger", check=False, raw=True)
def holds(s, t=6): return bool(until(lambda: s.encode() in ledger(), t))
def key(*k): sh("input keyevent " + " ".join(k))
def text(s): sh("input text " + q(s.replace(" ", "%s")))
def pid(): return sh(f"pidof {APP}", check=False).strip()
def keyboard(): return "mInputShown=true" in sh("dumpsys input_method")
def focus(): return sh("dumpsys window | grep mCurrentFocus")
def run(line):
    """A command at the prompt. If the prompt isn't in front, F3 brings it."""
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

def tests():
    for s in ("secure immersive_mode_confirmations confirmed", "system accelerometer_rotation 0", "system user_rotation 0", "global auto_time 0", "global auto_time_zone 0", "secure show_ime_with_hard_keyboard 1"): sh("settings put " + s)
    sh(f"am force-stop {APP}", check=False); adb("uninstall", APP, check=False); sh("wm size reset; wm density reset"); key("KEYCODE_HOME")
    want = want_hash()
    adb("install", "-g", f"{ROOT}/out/heme-debug.apk"); start(); time.sleep(2)
    check("starts", APP in focus(), focus())
    m = logged(r"HEME selftest (\w+) in (\d+) ms (\S+)", lambda: start("--ez selftest true"), 60)
    check(f"computes what the others do: {want}", m and m.group(1) == want, m and m.group(1))
    s = state(); check(f"40 to 60 columns on a phone: {s['cols']}x{s['rows']}", 40 <= int(s["cols"]) <= 60 and s["running"] == "true", s)
    shot("phone")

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

    time.sleep(3); a = switches(); time.sleep(10); calm = (switches() - a) / 10
    check(f"a still picture wakes it a few times a second: {calm}", calm <= 6)
    key("KEYCODE_HOME"); time.sleep(2); a = switches(); time.sleep(8); b = switches(); check("hidden, it never wakes", b == a, b - a)
    key("KEYCODE_BACK"); start(); time.sleep(1); check("and it comes back", APP in focus())

    life = int(state()["life"]); sh("cmd alarm set-timezone Asia/Tokyo"); time.sleep(2); a = state(); check("a new time zone arrives", a["zone"] == "540" and int(a["life"]) > life, a); sh("cmd alarm set-timezone UTC"); time.sleep(1)
    life = int(state()["life"]); sh("su 0 date @$(($(date +%s) + 7200))"); time.sleep(2); a = state(); check("a new time arrives", int(a["life"]) > life and a["running"] == "true", a); sh("su 0 date @$(($(date +%s) - 7200))"); time.sleep(1)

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

    met = hub.met; code = invitation(bytes(range(32))); link = f"heme://10.0.2.2:{hub.port}/#{code}"; a = shot()
    sh(f"am start -W -a android.intent.action.VIEW -d {q(link)}"); time.sleep(1); shot("phone-invitation")
    check("an invitation asks first", tap_text("not now")); time.sleep(1); b = shot(); check("and no means no", differ(a, b) < 0.02, differ(a, b))
    sh(f"am start -W -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT {q('Come in: http://10.0.2.2:%d/#%s :)' % (hub.port, code))} -n {MAIN}"); check("shared text can hold one too", tap_text("join")); time.sleep(0.5)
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

    sh(f"am force-stop {APP}"); size(450, 450, 320); start("--ez round true"); time.sleep(1.5); s = state(); check(f"a round watch: {s['cols']}x{s['rows']}", s["round"] == "true" and int(s["cols"]) >= 18, s); shot("watch")
    if keyboard(): key("KEYCODE_BACK")
    run("help"); time.sleep(0.6)
    if keyboard(): key("KEYCODE_BACK"); time.sleep(1.5)
    until(lambda: differ(shot(), shot(), 0.25) < 0.001); a = shot("watch-text"); b = shot(); sh("input rotaryencoder scroll --axis SCROLL,1"); time.sleep(0.6); c = shot("watch-scrolled"); check("the crown scrolls", APP in focus() and differ(a, b, 0.25) < 0.001 < differ(b, c, 0.25), (differ(a, b, 0.25), differ(b, c, 0.25), focus()))
    sh(f"am force-stop {APP}"); size(720, 1280, 320); start(); time.sleep(1.5); s = state(); check(f"an old phone: {s['cols']}x{s['rows']}", 30 <= int(s["cols"]) <= 60, s); shot("old-phone")
    sh(f"am force-stop {APP}"); size(1920, 1080, 320); key("KEYCODE_HOME"); check("a television lists it", APP in sh("cmd package query-activities -a android.intent.action.MAIN -c android.intent.category.LEANBACK_LAUNCHER")); start(); time.sleep(1.5); s = state(); a = shot("tv")
    key("KEYCODE_MENU"); time.sleep(0.5); b = shot("tv-menu"); key("KEYCODE_DPAD_DOWN"); time.sleep(0.5); c = shot(); key("KEYCODE_DPAD_CENTER"); time.sleep(0.7); d = shot("tv-opened"); check(f"a television with a remote: {s['cols']}x{s['rows']}", min(differ(a, b), differ(b, c), differ(c, d)) > 0.0005, (differ(a, b), differ(b, c), differ(c, d)))
    sh("input keyevent --longpress KEYCODE_DPAD_CENTER"); time.sleep(2); check("holding the middle button brings a keyboard", keyboard()); key("KEYCODE_BACK")
    sh("wm size reset; wm density reset")

    adb("uninstall", APP)
    if "arm64" in sh("getprop ro.product.cpu.abilist"):
        adb("install", "--abi", "arm64-v8a", f"{ROOT}/out/heme-debug.apk"); m = logged(r"HEME selftest (\w+) in (\d+) ms (\S+)", lambda: start("--ez selftest true"), 120)
        check("the arm64 library computes the same, translated", m and m.group(1) == want and "arm64" in sh(f"dumpsys package {APP} | grep primaryCpuAbi"), m and m.group(0)); adb("uninstall", APP)
    adb("install", f"{ROOT}/out/heme.apk"); adb("logcat", "-c"); start("--ez selftest true --ez state true"); time.sleep(3)
    check("the plain build has no hooks and keeps its files", "HEME" not in adb("logcat", "-d", "-v", "raw", "-s", "Heme") and "not debuggable" in sh(f"run-as {APP} ls 2>&1", check=False) and APP in focus())
    check("nothing crashed on the way", "FATAL EXCEPTION" not in adb("logcat", "-d", "-b", "crash"), adb("logcat", "-d", "-b", "crash")[-1500:])

try:
    if not serial: begin()
    tests()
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
