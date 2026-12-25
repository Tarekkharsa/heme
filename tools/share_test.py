#!/usr/bin/env python3
"""Two people, each with a circle of two devices, and one shopping list shared between them. Each
device is a real Heme in its own process, and all of them meet at the real hub. Nothing of this
computer is touched but a folder of its own."""
import atexit, os, re, shutil, socket, subprocess, sys, tempfile, time
from term import Term
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
HEME = f"{ROOT}/out/heme-linux-x64"
d = tempfile.mkdtemp(prefix="heme-share-"); bad = 0
atexit.register(shutil.rmtree, d, ignore_errors=True)

def check(name, ok, *terms):
    global bad
    print(("ok   " if ok else "FAIL ") + name, flush=True)
    if ok: return
    bad += 1
    for t in terms: print("\n".join(l.rstrip() for l in t.text().split("\n") if l.strip()), "\n---")
def all_(f, t=8):
    """Every screen has to be read, or a program waits for its terminal."""
    end = time.time() + t
    while not (r := f()) and time.time() < end:
        for x in every: x.pump(0.02)
    return r
def rest(t): all_(lambda: False, t)
def line(t, s):
    t.send("\x1b", 0.1); t.send(s + "\r", 0.1)
def link_on(t, what):
    """A link on a card. A long one goes on in the rows below, from the same column."""
    rows = t.text().split("\n")
    for i, r in enumerate(rows):
        m = re.search(r"http://127\.0\.0\.1:\d+/#" + what + r"[0-9A-Za-z-]*", r)
        if not m: continue
        s = m[0]
        for more in rows[i + 1:]:
            n = re.match(r"([0-9A-Z-]+)(\s|$)", more[m.start():])
            if not n: break
            s += n[1]
        return s
    return ""
def tap(t, words):
    """A press and a release of the mouse on these words."""
    for y, l in enumerate(t.text().split("\n")):
        x = l.find(words)
        if x >= 0:
            t.send(f"\x1b[<0;{x + 2};{y + 1}M\x1b[<0;{x + 2};{y + 1}m", 0.2); return True
    return False
def add(t, item):
    """Writes into the list's field and sends it."""
    ok = tap(t, "Add something"); t.send(item + "\r", 0.2); return ok
def circle(first, second):
    line(first, "circle new"); link = all_(lambda: link_on(first, "(?!share-)"))
    line(second, f"circle join {link}"); all_(lambda: "join this circle?" in second.text()); second.send("y")
    # A person at the device that is inside says yes to the one at the door.
    asked = all_(lambda: "let this device in?" in first.text()); rest(1); first.send("y")
    return bool(link) and bool(asked) and all_(lambda: "joined" in first.text() or "joined" in second.text())

def hub_start():
    return subprocess.Popen([f"{ROOT}/out/heme-hub", "--port", str(port), "--letters", "none"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
with socket.socket() as s: s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]
hub = hub_start()
def device(name, cols=110, rows=34):
    return Term("--ledger", f"{d}/{name}", "--hub", f"127.0.0.1:{port}", "--no-net", exe=HEME, cols=cols, rows=rows)
tom, tom2, anna, anna2 = device("tom"), device("tom2", 60, 40), device("anna"), device("anna2", 60, 40)
every = [tom, tom2, anna, anna2]

try:
    check("four devices start empty", all_(lambda: all("Nothing here yet" in x.text() for x in every)), *every)
    check("Tom's two devices are a circle", circle(tom, tom2), tom, tom2)
    check("and Anna's two are another", circle(anna, anna2), anna, anna2)
    rest(1)
    # The list stays short enough to be seen whole: the screens are what is checked.
    line(tom, "a shopping list with milk"); all_(lambda: "It is kept" in tom.text()); rest(2)
    check("Tom has a shopping list", "○ Milk" in tom.text(), tom)

    line(tom, "share my shopping list with Anna"); all_(lambda: "What is your name?" in tom.text()); tom.send("Tom\r")
    check("sharing asks first, in plain words", all_(lambda: "share Shopping with Anna?" in tom.text() and "Nothing else of yours" in tom.text()), tom)
    tom.send("y"); link = all_(lambda: link_on(tom, "share-"))
    check("and gives a link with its picture", link and "the link for Anna" in tom.text() and "▀" * 20 in tom.text(), tom)
    tom.send("y"); rest(0.5)
    check("the widget shows the quiet sign", "∞" in tom.text(), tom)

    line(anna, link)
    check("Anna sees who shares what before anything is hers", all_(lambda: "take shopping?" in anna.text() and "shares it with you" in anna.text(), 10), anna, tom)
    check("and that it can't see or use anything else", "can't see or change anything else" in anna.text() and "Nothing else of yours" in anna.text(), anna)
    anna.send("y")
    check("a yes puts it on her page", all_(lambda: "○ Milk" in anna.text() and "∞" in anna.text(), 10), anna)

    # In its first second a device still asks the others what they have, and its own change waits for that.
    rest(2)
    began = time.time(); ok = add(anna, "bread")
    got = all_(lambda: "bread" in tom.text(), 5); took = time.time() - began
    check(f"what Anna adds is on Tom's screen ({took:.1f} s)", ok and got and took < 2.5, tom, anna)
    began = time.time(); add(tom, "tea")
    got = all_(lambda: "tea" in anna.text() and "bread" in anna.text(), 5); took = time.time() - began
    check(f"and what Tom adds is on hers ({took:.1f} s)", got and took < 2.5, tom, anna)

    line(tom2, "where is my shopping list")
    check("Tom's other device has it, with what both added", all_(lambda: "bread" in tom2.text() and "tea" in tom2.text() and "∞" in tom2.text(), 10), tom2)
    line(anna2, "where is my shopping list")
    check("and so has Anna's other device", all_(lambda: "bread" in anna2.text() and "tea" in anna2.text(), 10), anna2)
    add(anna2, "rice")
    check("which takes part by itself", all_(lambda: "rice" in tom.text() and "rice" in anna.text(), 6), tom, anna2)

    line(tom, "who sees my shopping list")
    check("who sees this: Anna, and which of her devices came", all_(lambda: "You share it with Anna." in tom.text() and "on now" in tom.text()), tom)
    tom.send("n"); rest(0.3)

    # The hub is gone for a while: nobody reaches anybody, and each goes on alone.
    hub.terminate(); hub.wait(); rest(1.5)
    add(tom, "salt"); add(anna, "soap"); rest(1)
    check("apart, each has only what they added", "salt" in tom.text() and "soap" not in tom.text() and "soap" in anna.text() and "salt" not in anna.text(), tom, anna)
    hub = hub_start()
    got = all_(lambda: all(w in x.text() for w in ("salt", "soap", "rice", "tea", "bread", "Milk") for x in (tom, anna)), 40)
    check("together again, both have everything and nothing is lost", got, tom, anna)
    check("on the other devices too", all_(lambda: all(w in x.text() for w in ("salt", "soap") for x in (tom2, anna2)), 20), tom2, anna2)

    line(tom, "stop sharing the shopping list")
    check("stopping says what it can't undo", all_(lambda: "stop sharing Shopping?" in tom.text() and "stays there" in tom.text()), tom)
    tom.send("y")
    check("and ends it on both sides", all_(lambda: "no longer shared" in anna.text() and "∞" not in tom.text() and "∞" not in anna.text(), 10), tom, anna)
    rest(1); tap(anna, "○ Milk"); rest(3)
    check("from then on nothing goes across, and each keeps the list", "○ Milk" not in anna.text() and "○ Milk" in tom.text() and "soap" in tom.text() and "salt" in anna.text(), tom, anna)
    line(tom, "who sees my shopping list")
    check("and Tom is told that only he sees it now", all_(lambda: "Only you see Shopping now" in tom.text()), tom)
finally:
    for t in every:
        try: t.send("\x1b\r", 0.1); t.send("/off\r", 0.3); t.p.kill()
        except OSError: pass
    hub.terminate()
print("failed:", bad); sys.exit(bad > 0)
