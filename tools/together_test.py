#!/usr/bin/env python3
"""Every body this computer can hold, at once, in one circle: together_test.py [NAME...]
A terminal on three processors, a phone's page, the Android app, a Windows program, the Linux desktop, the Linux stick
and bare metal, the last two on two processors. All run the real kernel and meet through the real hub.
Each is named on its own keyboard. Then the desk's keyboard types on every one of them: each writes a
file that has to come to all the others, and asks a question that only the desk can answer.

Needs what build-all, build-session, build-windows, build-linux and build-android make, and the Android SDK. Not one key, sound or window
of the computer itself is touched. `--member KIND` is this file inside a container."""
import atexit, json, os, re, shutil, signal, socket, subprocess, sys, tempfile, threading, time
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE); sys.path.insert(0, HERE)
from term import Term
OUT = f"{ROOT}/out/together"
PLATFORM = {"arm": ("aarch64", "arm64"), "risc": ("riscv64", "riscv64")}

# --- inside a container ---
def relay(port):
    """This computer's hub, as if it were in here, so that a machine in a machine reaches it too."""
    door = socket.create_server(("127.0.0.1", port))
    def pour(a, b):
        try:
            while data := a.recv(1 << 16): b.sendall(data)
        except OSError: pass
        for s in (a, b):
            try: s.shutdown(socket.SHUT_RDWR)
            except OSError: pass
    def serve():
        while True:
            a, _ = door.accept()
            try: b = socket.create_connection(("host.docker.internal", port), 10)
            except OSError: a.close(); continue
            for x, y in ((a, b), (b, a)): threading.Thread(target=pour, args=(x, y), daemon=True).start()
    threading.Thread(target=serve, daemon=True).start()

WINDOWS = r'''
import ctypes as C, subprocess, sys, time
u = C.WinDLL("user32"); u.PostMessageW.argtypes = (C.c_void_p, C.c_uint, C.c_size_t, C.c_ssize_t)
p = subprocess.Popen(["out\\heme-windows-x64.exe", "--ledger", "C:\\heme-ledger", "--no-net", "--no-hands", "--join", sys.argv[1]])
def window(name):
    found = []
    @C.WINFUNCTYPE(C.c_int, C.c_void_p, C.c_void_p)
    def each(w, _):
        q = C.c_ulong(); n = C.create_unicode_buffer(80); u.GetClassNameW(C.c_void_p(w), n, 80); u.GetWindowThreadProcessId(C.c_void_p(w), C.byref(q))
        if q.value == p.pid and n.value == name and u.IsWindowVisible(C.c_void_p(w)): found.append(w)
        return 1
    u.EnumWindows(each, None); return found[0] if found else None
def wait(name):
    for _ in range(600):
        if w := window(name): return w
        time.sleep(0.1)
    sys.exit("there is no " + name)
u.PostMessageW(wait("#32770"), 0x111, 6, 0); time.sleep(1.5); w = wait("Heme")
for c in "name windows": u.PostMessageW(w, 0x102, ord(c), 1)
u.PostMessageW(w, 0x100, 13, 1); u.PostMessageW(w, 0x101, 13, 0); p.wait()
'''
def member(kind, link):
    """Stays until its input ends."""
    port = int(re.search(r":(\d+)/", link)[1]); relay(port); running = lambda: True
    if kind in PLATFORM:
        t = Term("out/heme-linux-" + PLATFORM[kind][1], "--ledger", "/tmp/ledger", "--no-net", "--join", link, exe="qemu-" + PLATFORM[kind][0])
        t.until(lambda: t.text().strip(), 60); t.pump(2); t.send("name " + kind).send("\r")
        running = lambda: t.pump(0.2) and t.p.poll() is None
    elif kind == "desktop":
        import session_test
        s = session_test.Session(kernel="real", env={"HEME_JOIN": link}); time.sleep(2); s.type("name desktop\n"); running = lambda: s.p.poll() is None
        atexit.register(s.shot, "together")
    elif kind == "windows":
        with open("/tmp/member.py", "w") as f: f.write(WINDOWS)
        subprocess.Popen(["Xvfb", ":9", "-screen", "0", "1280x800x24"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); os.environ["DISPLAY"] = ":9"; time.sleep(1)
        subprocess.run(["wineboot", "-i"], stderr=subprocess.DEVNULL); p = subprocess.Popen(["wine", "/opt/py/python.exe", "/tmp/member.py", link]); running = lambda: p.poll() is None
    elif kind == "stick-arm": running = stick(kind, link)
    elif kind == "metal-arm": running = metal(kind, link)
    print("up", flush=True); ended = threading.Event(); threading.Thread(target=lambda: (sys.stdin.read(), ended.set()), daemon=True).start()
    while not ended.is_set() and running(): time.sleep(0.05)
    if not ended.is_set(): sys.exit(f"{kind} ended by itself")

# --- machines, here or in a container ---
def inside(link): return link.replace("127.0.0.1", "10.0.2.2")
def stick(kind, link):
    import linux_vm_test
    m = linux_vm_test.Machine("arm64" if "arm" in kind else "bios", OUT); m.setting("circle", inside(link) + "\n"); m.setting("name", kind + "\n"); m.start(); atexit.register(m.stop)
    return lambda: m.p.poll() is None
def metal(kind, link):
    arch, wait = ("aa64", 25) if "arm" in kind else ("x64", 6)
    p = subprocess.Popen(["python3", f"{HERE}/vm.py", "--net", "--patience=150", f"--join={inside(link)}", arch, f"{OUT}/{kind}", "serial=HEME desktop up", f"wait={wait}", f"type=name {kind}\n", "wait=900"], stdout=open(f"{OUT}/{kind}.log", "w"), stderr=subprocess.STDOUT)
    atexit.register(p.terminate); return lambda: p.poll() is None

if sys.argv[1:2] == ["--member"]: os.chdir(ROOT); member(sys.argv[2], sys.argv[3]); os._exit(0) if sys.argv[2] == "windows" else sys.exit()

# --- on this computer ---
ALL = ["phone", "android", "arm", "risc", "windows", "desktop", "stick", "stick-arm", "metal", "metal-arm"]
IMAGE = {"arm": "heme-build", "risc": "heme-build", "windows": "heme-wine", "desktop": "heme-session-test", "stick-arm": "heme-build", "metal-arm": "heme-build"}
wanted = sys.argv[1:] or ALL; bad = 0; begun = time.time()
def check(name, ok, seen=""):
    global bad
    print(f"{'ok  ' if ok else 'FAIL'} {name}", flush=True)
    if not ok: bad += 1; print(str(seen() if callable(seen) else seen)[-3500:], flush=True)
    return ok
signal.signal(signal.SIGTERM, lambda *_: sys.exit(1))
# Docker Desktop goes on showing a folder that was removed and made again as it was, so this one stays and is emptied.
os.makedirs(OUT, exist_ok=True)
for n in os.listdir(OUT): shutil.rmtree(f"{OUT}/{n}") if os.path.isdir(f"{OUT}/{n}") else os.remove(f"{OUT}/{n}")
d = tempfile.mkdtemp(prefix="heme-together-"); atexit.register(shutil.rmtree, d, True)
with open(f"{d}/model", "w") as f: f.write(f"""#!/bin/sh
f=$(mktemp {d}/asked.XXXXXX); cat > $f
if grep -q 'Contents you asked for' $f; then echo "SAY thank you"; echo DONE; else {" ".join(f"echo 'READ notes/from-{k}.txt';" for k in wanted)} fi
""")
os.chmod(f"{d}/model", 0o755)
asked = lambda k: [t for n in os.listdir(d) if n.startswith("asked.") for t in [open(f"{d}/{n}", errors="replace").read()] if re.search(rf"greetings from {k}(?![\w-])", t)]
with socket.socket() as s: s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]
hub = subprocess.Popen([f"{ROOT}/out/heme-hub", "--port", str(port), "--page", f"{ROOT}/out/heme.html", "--letters", "none"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); atexit.register(hub.kill)
desk = Term("--ledger", f"{d}/desk", "--no-net", "--model", f"{d}/model", "--hub", f"127.0.0.1:{port}", exe=f"{ROOT}/out/heme-linux-x64", cols=150, rows=60); atexit.register(desk.p.kill)
def line(text, t=0.4): desk.send("\x1b", 0.1); desk.send(text); return desk.send("\r", t)
desk.shows("Nothing here yet"); line("name desk"); line("circle new"); desk.until(lambda: re.search(r"http://127\.0\.0\.1:\d+/#[\w-]+", desk.text()))
link = re.search(r"http://127\.0\.0\.1:\d+/#[\w-]+", desk.text())[0]

def join(kind):
    log = open(f"{OUT}/{kind}.out", "w")
    if kind == "phone":
        p = subprocess.Popen(["google-chrome", "--headless=new", "--password-store=basic", "--no-first-run", "--window-size=412,892", "--remote-debugging-port=0", f"--user-data-dir={d}/chrome", link], stdout=log, stderr=log); atexit.register(p.kill)
    elif kind == "android":
        p = subprocess.Popen([sys.executable, f"{HERE}/android_test.py", "--shots", OUT, "--join", link], stdin=subprocess.PIPE, stdout=log, stderr=log); atexit.register(p.wait); atexit.register(p.stdin.close)
    elif kind == "stick": stick(kind, link)
    elif kind == "metal": metal(kind, link)
    else:
        name = f"heme-together-{kind}-{port}"
        user = [] if kind == "windows" else ["-u", f"{os.getuid()}:{os.getgid()}"]
        more = ["--security-opt", "seccomp=unconfined", "--security-opt", "apparmor=unconfined", "--security-opt", "systempaths=unconfined"] if kind == "desktop" else []
        p = subprocess.Popen(["docker", "run", "--rm", "-i", "--init", "--name", name, "--memory", "2g", *user, *more, "-e", "HOME=/tmp/h" if kind != "windows" else "HOME=/tmp", "-v", f"{ROOT}:{ROOT}", "-w", ROOT, IMAGE[kind], "python3", "tools/together_test.py", "--member", kind, link], stdin=subprocess.PIPE, stdout=log, stderr=log)
        def end():
            p.stdin.close()
            try: p.wait(8)
            except subprocess.TimeoutExpired: subprocess.run(["docker", "kill", name], capture_output=True)
        atexit.register(end)
starts = [threading.Thread(target=join, args=(k,)) for k in wanted]
for t in starts: t.start()
for t in starts: t.join()

# Everybody is there, under the name typed on its own keyboard. The page's is the one it chose itself.
others = [k for k in wanted if k != "phone"]; names = {}
def here():
    # The invitation alone lets nobody in: the person at the desk says yes to each device that asks. Esc would be a no.
    desk.pump(0.5)
    if "let this device in?" in desk.text(): time.sleep(0.8); desk.send("y", 0.6); return False
    line("circle", 0.6); text = desk.text(); part = text[text.rfind("circle"):] if "circle" in text else text
    for k in others:
        if re.search(rf"(?<![\w-]){k}(?![\w-])", part): names[k] = k
    if "phone" in wanted and (m := re.search(r"\b(?!desk\b)browser-[a-z]+\b", part)): names["phone"] = m[0]
    return len(names) == len(wanted)
end = time.time() + int(os.environ.get("HEME_PATIENCE", 240))
while not here() and time.time() < end: desk.pump(2)
for k in wanted: check(f"{k} is in the circle, named on its own keyboard" if k != "phone" else "a phone is in the circle from the link and a yes at the desk", k in names, lambda: desk.text() + "\n" + open(f"{OUT}/{k}.out").read())
print(f"     after {time.time() - begun:.0f} s", flush=True)

def on(name, *lines):
    line(f"steer {name}")
    for l in lines: desk.send("\x1b", 0.15); desk.send(l, 0.3); desk.send("\r", 0.5)
    desk.send("\x1b", 0.1); desk.send("\x1b", 0.3)
for k, n in names.items(): on(n, f"write notes/from-{k}.txt this is {k}")
desk.pump(4)
for k in names: line(f"cat notes/from-{k}.txt"); check(f"the desk's keyboard types on {k}, and what it writes comes back", desk.shows(f"this is {k}", t=8), desk.text)
# Each asks the desk's model something. The model wants to read what everybody wrote, and each device answers from its own copies.
for k, n in names.items(): on(n, f"ask greetings from {k}")
for k in names:
    full = lambda: any("Contents you asked for" in t and all(f"this is {x}\n" in t + "\n" for x in names) for t in asked(k))
    check(f"{k} asks the desk's model, and has the file of every other device", desk.until(full, 25), lambda: (len(asked(k)), asked(k)[-1][-2500:] if asked(k) else ""))
line("ls notes"); print(desk.text() if os.environ.get("SHOW") else "", end="")
print(f"     after {time.time() - begun:.0f} s\nfailed: {bad}", flush=True); sys.exit(bad > 0)
