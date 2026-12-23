#!/usr/bin/env python3
"""Tests the bare-metal body's wire to the hub and its pointer: uefi_link_test.py [ARCH...]
Needs `./in.sh tools/build-uefi.sh linktest` first. x64 runs here; aa64 and rv64 run in the build container."""
import os, queue, select, socket, struct, subprocess, sys, threading, time
here = os.path.dirname(os.path.abspath(__file__)); root = os.path.dirname(here)
archs = sys.argv[1:] or ["x64", "aa64", "rv64"]
if len(archs) > 1:
    runs = [(a, subprocess.Popen(([] if a == "x64" else [f"{root}/in.sh"]) + ["python3", f"tools/uefi_link_test.py", a], cwd=root, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)) for a in archs]
    for a, p in runs: print(p.communicate()[0], end="")
    sys.exit(any(p.returncode for _, p in runs))
arch = archs[0]; out = f"{root}/out/linktest-{arch}"; img = f"{root}/out/heme-linktest.img"
os.makedirs(out, exist_ok=True)
patience = 25 if arch == "x64" else 70
failed = False
def check(what, ok):
    global failed
    failed = failed or not ok
    print(f"{arch}: {'ok  ' if ok else 'FAIL'} {what}", flush=True); return ok

class Hub:
    """Echoes frames that start with D and keeps those that start with P."""
    def __init__(self, port=0):
        self.s = socket.socket(); self.s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.s.bind(("127.0.0.1", port)); self.port = self.s.getsockname()[1]
        self.c, self.got, self.stop, self.ended = None, queue.Queue(), False, threading.Event()
    def open(self): self.s.listen(); threading.Thread(target=self.serve, daemon=True).start(); return self
    def serve(self):
        while True:
            try: c, _ = self.s.accept()
            except OSError: return
            self.c = c; self.ended.clear()
            try: self.talk(c)
            except (OSError, EOFError): pass
            c.close(); self.ended.set()
    def talk(self, c):
        def take(n):
            b = b""
            while len(b) < n:
                if self.stop: raise EOFError
                if not select.select([c], [], [], 0.1)[0]: continue
                got = c.recv(n - len(b))
                if not got: raise EOFError
                b += got
            return b
        if take(6) != b"HEME1\n": self.got.put("bad magic"); return
        c.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        first, held, k = True, b"", 0
        while True:
            n, = struct.unpack("<I", take(4)); b = take(n)
            if first: self.got.put("hello" if b == b"HEME1" + b"Z" * 32 else "bad hello"); first = False
            elif b[:1] == b"D":
                # Every way a stream can be cut: a header in two halves, many frames in one piece, slow drips.
                held += struct.pack("<I", n) + b; k += 1
                if k % 8 == 0:
                    for cut in (2, 1, 5, 3000, 70000): c.sendall(held[:cut]); held = held[cut:]; time.sleep(0.02)
                    c.sendall(held); held = b""
            else: self.got.put(b.decode())
    def say(self, *texts): self.c.sendall(b"".join(struct.pack("<I", len(t)) + t.encode() for t in texts))
    def wait(self, want, limit=patience):
        end = time.time() + limit
        while time.time() < end:
            try:
                g = self.got.get(timeout=max(0.01, end - time.time()))
                if g == want or g.startswith("bad"): return g == want
            except queue.Empty: pass
        return False
    def cut(self, reset=False):
        if reset: self.c.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack("ii", 1, 0))
        self.s.close(); self.stop = True; self.ended.wait(5)

class Machine:
    def __init__(self, name, *args):
        self.log = f"{out}/{name}/{arch}.log"; os.makedirs(f"{out}/{name}", exist_ok=True)
        if os.path.exists(self.log): os.remove(self.log)
        opts = [a for a in args if a.startswith("--")]; steps = [a for a in args if not a.startswith("--")]
        self.p = subprocess.Popen([sys.executable, f"{here}/vm.py", *opts, arch, f"{out}/{name}", *steps], env=dict(os.environ, HEME_IMG=img),
                                  stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    def text(self): return open(self.log, errors="replace").read() if os.path.exists(self.log) else ""
    def wait(self, t, limit=patience):
        end = time.time() + limit
        while time.time() < end:
            if t in self.text(): return True
            time.sleep(0.1)
        return False
    def end(self): o = self.p.communicate(timeout=150)[0]; open(self.log + ".vm", "w").write(o); return self.p.returncode == 0

UP = "serial=HEME desktop up"
if arch == "rv64":
    # This firmware has no TCP, so what is left to test is that it says so, and the pointer.
    m = Machine("none", "--net", "--pointer", "--join=10.0.2.2:9", UP, "serial=HEME link: no TCP", "click=30,10", "wait=1", "shot=pointer", "key=alt-ret", "wait=1",
            "type=larger text\\n", "serial=HEME letters: size 1", "wait=1", "shot=larger", "type=normal text\\n", "serial=HEME letters: size 0", "type=off\\n", "off")
    check("no TCP in the firmware: says so; desktop, larger letters and power off work", m.end())
    sys.exit(failed)

# No server yet: 10.0.2.77 answers nothing at all, the second address refuses.
hub = Hub(); port = hub.port
m = Machine("link", "--patience=110", "--net", "--pointer", f"--join=10.0.2.77:7 10.0.2.2:{port}", UP, "serial=HEME linktest: pass 5", "click=30,10", "wait=1", "shot=pointer", "key=alt-ret", "wait=1", "type=off\\n", "off")
check("desktop up with no server", m.wait("HEME desktop up", 90))
check("a silent address is left for the next one, which refuses", m.wait(f"link to 10.0.2.2:{port} refused"))
hub.open()
check("links when the server appears", hub.wait("hello"))
check("24 frames both ways, up to 64 KB, cut in odd places", hub.wait("Ppass 1"))
hub.cut()
check("notices the server going away", m.wait("closed, again in"))
hub = Hub(port).open()
check("links again after a server restart", hub.wait("hello") and hub.wait("Ppass 2"))
hub.cut(reset=True); hub = Hub(port).open()
check("links again after a reset", hub.wait("hello") and hub.wait("Ppass 3"))
other = Hub().open()
hub.say(f"!dial 10.0.2.2:{other.port}")
check("a new address: hangs up the old link and dials", other.wait("hello") and hub.ended.wait(patience) and other.wait("Ppass 4"))
other.say("!abs 600 600 0", "!abs 600 600 1")
check("absolute pointer protocol: down in the middle", other.wait("Pptr 0 64 20"))
other.say("!abs 1100 100 1"); check("dragged to the corner", other.wait("Pptr 1 127 0"))
other.say("!abs 1100 100 0"); check("up", other.wait("Pptr 2 127 0"))
other.say("!rel -100 80 1"); check("relative pointer protocol: down", other.wait("Pptr 0 122 2"))
other.say("!rel 0 0 0"); check("up", other.wait("Pptr 2 122 2"))
other.say("!trap")
check("a kernel crash drops the link and dials again", other.wait("hello") and other.wait("Ppass 5"))
check("USB tablet: a click arrives", other.wait("Pptr 0 30 10") and other.wait("Pptr 2 30 10"))
check("powers off while linked", m.end())
check("and hangs up first", other.ended.wait(5))
check("nothing went wrong on the way", "BAD" not in m.text())
sys.exit(failed)
