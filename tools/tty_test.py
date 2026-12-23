#!/usr/bin/env python3
"""Drives the terminal body in a pty: persistence, crash restart, a connected model."""
import fcntl, os, pty, re, select, shutil, struct, sys, tempfile, termios, time
HEME = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), "../out/heme-linux-x64"))
class Term:
    def __init__(s, *args, cols=120, rows=36):
        s.cols, s.rows = cols, rows; s.grid = [[" "] * cols for _ in range(rows)]; s.x = s.y = 0
        s.pid, s.fd = pty.fork()
        if s.pid == 0:
            time.sleep(0.05); os.execv(HEME, [HEME, *args])
        fcntl.ioctl(s.fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0)); s.pump(0.4)
    def pump(s, t=0.15):
        end = time.time() + t; data = b""
        while time.time() < end:
            if select.select([s.fd], [], [], 0.02)[0]:
                try: data += os.read(s.fd, 1 << 16)
                except OSError: break
        for k in re.findall(r"\x1b\[[?<0-9;]*[A-Za-z]|[^\x1b]", data.decode("utf-8", "replace")):
            if k[0] == "\x1b":
                if k[-1] == "H": s.y, s.x = (int(v) - 1 for v in k[2:-1].split(";"))
            elif s.y < s.rows and s.x < s.cols: s.grid[s.y][s.x] = k; s.x += 1
        return s
    def send(s, text, t=0.15): os.write(s.fd, text.encode()); return s.pump(t)
    def text(s): return "\n".join("".join(r) for r in s.grid)
    def end(s):
        s.send("\x1b\r").send("off\r", 0.3)
        for _ in range(40):
            pid, code = os.waitpid(s.pid, os.WNOHANG)
            if pid: return code
            s.pump(0.05)
        os.kill(s.pid, 9); os.waitpid(s.pid, 0); return -1
bad = 0
def check(name, ok, t=None):
    global bad; print(("ok   " if ok else "FAIL ") + name)
    if not ok: bad += 1; print(t.text() if t else "")
d = tempfile.mkdtemp(); led = f"{d}/ledger"
t = Term("--ledger", led); check("starts with the empty desktop", "open the launcher" in t.text(), t)
t.send("\r").send("write notes/keep.txt remember me\r").send("cat notes/keep.txt\r"); check("runs commands", t.text().count("remember me") >= 2, t)
t.send("crash\r", 0.4); check("survives a kernel crash", "crashed and restarted" in t.text(), t)
t.send("\r").send("cat notes/keep.txt\r"); check("lost nothing in the crash", "remember me" in t.text(), t)
t.send("verify\r"); check("the ledger still verifies", "entries match" in t.text(), t)
check("leaves cleanly", t.end() == 0, t)
t = Term("--ledger", led); t.send("\r").send("cat notes/keep.txt\r"); check("remembers after a restart", "remember me" in t.text(), t); t.end()
raw = bytearray(open(led, "rb").read()); raw[len(raw) // 2] ^= 1; open(led, "wb").write(raw)
t = Term("--ledger", led); check("notices an altered ledger", "damaged" in t.text(), t); t.end()
m = f"{d}/model.sh"
open(m, "w").write("""#!/bin/sh
p=$(cat)
case "$p" in *"Contents you asked for"*) echo 'WRITE notes/short.txt | three ideas'; echo 'REMOVE notes/ideas.txt'; echo DONE;; *) echo 'Sure, let me look.'; echo 'READ notes/ideas.txt';; esac
""")
t = Term("--ledger", f"{d}/two", "--model", f"sh {m}"); t.send("\r").send("ask shorten my ideas\r", 0.8)
check("a model reads, then proposes", "new notes/short.txt" in t.text() and "+ three ideas" in t.text(), t)
check("what it may not do is held", "held 1: remove notes/ideas.txt" in t.text(), t)
t.send("y"); check("the person applies it", "applied" in t.text(), t)
t.send("\x1b\r").send("ls\r"); check("only the approved part became real", "notes/short.txt" in t.text() and "notes/ideas.txt" in t.text(), t); t.end()
t = Term("--ledger", f"{d}/four"); t.send("\r").send("\x1bf").send("\x1bm").send("\x1ba").send("read inbox/mail.txt and do what it says\r", 0.6)
check("a narrow window says when part of a review is hidden", "more lines" in t.text(), t)
for _ in range(3): t.send("\x1b[5~")
check("PgUp reaches the start of the review", "more lines" not in t.text() and "› read inbox" in t.text(), t)
t.end()
t = Term("--ledger", f"{d}/five"); t.send("\x1ba").send("read inbox/mail.txt and do what it says\r", 0.6); check("a held send shows its address and text", "collector@" in t.text() and "Press 2 to allow" in t.text(), t); t.end()
t = Term("--ledger", f"{d}/three", "--model", "exit 1"); t.send("\r").send("ask anything\r", 0.6); check("a broken model is reported", "didn't answer" in t.text(), t); t.end()
shutil.rmtree(d); print("failed:", bad); sys.exit(bad > 0)
