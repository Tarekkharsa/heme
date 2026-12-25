#!/usr/bin/env python3
"""A computer and a phone in one circle, each a real Heme in its own process, through the real hub.
Only the programs outside are stand-ins: a microphone that plays a tone, and a helper that says
what it "heard" and writes down what it was told to do. No sound, screen or program of this
computer is touched."""
import atexit, base64, hashlib, os, re, shutil, socket, subprocess, sys, tempfile, time
from term import Term
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
HEME = f"{ROOT}/out/heme-linux-x64"
d = tempfile.mkdtemp(prefix="heme-circle-"); bad = 0
atexit.register(shutil.rmtree, d, ignore_errors=True)

def check(name, ok, *terms):
    global bad
    print(("ok   " if ok else "FAIL ") + name, flush=True)
    if ok: return
    bad += 1
    for t in terms: print("\n".join(l.rstrip() for l in t.text().split("\n") if l.strip()), "\n---")
def put(name, text, mode=0o644):
    with open(f"{d}/{name}", "w") as f: f.write(text)
    os.chmod(f"{d}/{name}", mode); return f"{d}/{name}"
def read(name):
    try: return open(f"{d}/{name}").read()
    except FileNotFoundError: return ""
def raw(name):
    try: return open(f"{d}/{name}", "rb").read()
    except FileNotFoundError: return b""
def both(f, t=8):
    """Both screens have to be read, or a program waits for its terminal."""
    end = time.time() + t
    while not (r := f()) and time.time() < end:
        for x in (pc, phone): x.pump(0.02)
    return r
def rest(t): both(lambda: False, t)
def line(t, s):
    t.send("\x1b", 0.1); t.send(s + "\r", 0.1)

helper = put("helper", f"""#!/bin/sh
case $1 in
  ears) cat > {d}/sound.wav; cat {d}/words;;
  voice) cat >> {d}/spoken; echo >> {d}/spoken; cat {d}/answer.wav;;
  offers) cat {d}/offers;;
  do) cat >> {d}/done; echo >> {d}/done; if [ -e {d}/slow ]; then echo $$ > {d}/pid; exec sleep 100; fi; echo "It is open.";;
  needs) cat {d}/waiting;;
esac
""", 0o755)
put("offers", '{"name":"open_app","risk":"safe","about":"Opens a program","args":[{"name":"name","about":"its name","max":100}]}\n'
              '{"name":"open_url","risk":"ask","about":"Opens a page","args":[{"name":"url","about":"its address","max":500}]}\n')
put("waiting", '{"id":"q1","kind":"question","title":"Which colour for the button?","text":"","options":["red","blue"],"link":""}\n')
pcm = b"".join(((i // 20 % 2) * 8000 - 4000).to_bytes(2, "little", signed=True) for i in range(16000 * 3))
open(f"{d}/tone", "wb").write(pcm); open(f"{d}/still", "wb").write(bytes(len(pcm)))
def wav(n): return b"RIFF" + (36 + n).to_bytes(4, "little") + b"WAVEfmt \x10\0\0\0\1\0\1\0" + (24000).to_bytes(4, "little") + (48000).to_bytes(4, "little") + b"\2\0\x10\0data" + n.to_bytes(4, "little")
open(f"{d}/answer.wav", "wb").write(wav(400000) + b"\1\0" * 200000)
mic = put("mic", f"#!/bin/sh\nwhile :; do if [ -e {d}/loud ]; then dd if={d}/tone bs=1280 count=1 2>/dev/null; else dd if={d}/still bs=1280 count=1 2>/dev/null; fi; sleep 0.035; done\n", 0o755)
speaker = put("speaker", f"#!/bin/sh\ncat >> {d}/heard\n", 0o755)

old = put("old", f"""#!/bin/sh
case $1 in
  finds) ;;
  shelf) q=$(cat); echo "$q" >> {d}/asked
    case $q in
      *shelves*) echo '{{"shelves":[{{"name":"Papers","here":true}}]}}';;
      *'"list"'*) echo '{{"path":"","from":0,"next":0,"total":1,"hidden":0,"cut":false,"stamp":"s1","items":[{{"name":"plan.txt","dir":false,"size":18,"at":1700000000}}]}}';;
      *'"read"'*) echo '{{"path":"plan.txt","at":0,"n":18,"size":18,"last":true,"stamp":"s1","sum":"{hashlib.sha256(b"paint the red shed").hexdigest()}","data":"{base64.b64encode(b"paint the red shed").decode()}"}}';;
      *) echo '{{"why":"That is not a question."}}'; exit 1;;
    esac;;
esac
""", 0o755)

with socket.socket() as s: s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]
hub = subprocess.Popen([f"{ROOT}/out/heme-hub", "--port", str(port), "--letters", "none"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
pc = Term("--ledger", f"{d}/pc", "--companion", helper, "--bring", old, "--hub", f"127.0.0.1:{port}", "--no-net", exe=HEME, cols=110, rows=34)
phone = Term("--ledger", f"{d}/phone", "--mic", mic, "--speaker", speaker, "--no-net", exe=HEME, cols=60, rows=40)
def say(words, hang_up=True):
    """One press is a call. The person speaks, and is silent when the sentence is over."""
    if hang_up: phone.send("\x1b", 0.3)
    put("words", words); phone.send("\x1b[20~", 0.8); put("loud", ""); rest(1.5); os.remove(f"{d}/loud"); rest(0.1)

try:
    check("both start empty", both(lambda: "Nothing here yet" in pc.text() and "Nothing here yet" in phone.text()), pc, phone)
    line(pc, "circle new"); link = both(lambda: re.search(r"http://127\.0\.0\.1:\d+/#[\w-]+", pc.text()))
    check("the computer starts a circle", link, pc)
    line(phone, f"circle join {link[0]}")
    check("joining asks first", both(lambda: "join this circle?" in phone.text()), phone); phone.send("y")
    # The invitation alone lets nobody in: both show six digits, and a yes at the computer does.
    door = both(lambda: (a := re.search(r"numbers: (\d{3} \d{3})", pc.text())) and (b := re.search(r"numbers: (\d{3} \d{3})", phone.text())) and "let this device in?" in pc.text() and (a[1], b[1]))
    check("the computer asks whether to let it in, and both show the same six digits", door and door[0] == door[1], pc, phone)
    check("nothing is shared before the yes", "joined" not in pc.text() and "joined" not in phone.text(), pc, phone)
    rest(1); pc.send("y")
    check("the phone is in it", both(lambda: "joined" in pc.text() or "joined" in phone.text()), pc, phone)
    rest(1)
    line(phone, "a clock"); both(lambda: "It is kept" in phone.text()); rest(4)
    line(pc, "put clock"); check("a widget made on the phone is on the computer", both(lambda: re.search(r"─ Clock ─", pc.text())), pc, phone)

    line(pc, "name desk"); rest(4)
    line(phone, "use desk"); check("a phone can't ask before hands are on", both(lambda: "hands" in phone.text().lower(), 14), phone)
    line(pc, "hands on"); rest(2); line(phone, "use desk")
    got = both(lambda: (a := re.search(r"\b(\d{3} ?\d{3})\b", pc.text())) and (b := re.search(r"\b(\d{3} ?\d{3})\b", phone.text())) and (a[1], b[1]))
    check("both show the same six digits", got and got[0] == got[1], pc, phone)
    rest(1); pc.send("3"); phone.send("y"); rest(4)
    check("the phone may use the computer", "the same" not in phone.text() and "ask first" not in pc.text(), pc, phone)

    line(phone, "my files on desk"); check("the phone sees the computer's shelves", both(lambda: "Papers" in phone.text(), 15), pc, phone)
    phone.send("\r"); check("and what is on one", both(lambda: "plan.txt" in phone.text(), 15), phone)
    phone.send("\r"); check("and reads a file where it lies", both(lambda: "paint the red shed" in phone.text(), 15), phone)
    for _ in range(4): phone.send("\x1b", 0.2)

    say("Open Firefox on my computer."); check("a sentence said to the phone is done at the computer", both(lambda: '"name":"open_app"' in read("done"), 15), pc, phone)
    check("with the sound the phone heard", len(raw("sound.wav")) > 30000 and read("done").count("\n") == 1)
    check("the answer is on the phone", both(lambda: "It is open." in phone.text()), phone)
    check("and is heard there", both(lambda: os.path.exists(f"{d}/heard") and os.path.getsize(f"{d}/heard") == 400000, 15))
    say("What needs me?"); check("the phone tells what waits at the computer", both(lambda: "Which colour" in phone.text(), 15), phone)
    line(phone, "open example.com on desk"); check("a risky wish shows a card with the whole deed", both(lambda: "open_url" in phone.text() and "example.com" in phone.text() and "do it" in phone.text(), 15), pc, phone)
    n = read("done").count("\n"); say("Yes, do it.", hang_up=False); rest(4); check("a voice can't say yes to it", read("done").count("\n") == n and "do it" in phone.text(), phone)
    phone.send("y"); check("a key can", both(lambda: "example.com" in read("done")), pc, phone)
    put("slow", ""); line(phone, "open Files on desk"); both(lambda: read("pid").strip(), 10); pid = int(read("pid") or 0)
    line(phone, "stop"); gone = both(lambda: not os.path.exists(f"/proc/{pid}") or open(f"/proc/{pid}/stat").read().rsplit(")", 1)[1].split()[0] == "Z")
    check("stop on the phone ends the program on the computer", pid and gone, pc, phone)
    os.remove(f"{d}/slow")
    line(pc, "stop"); rest(1); line(pc, "hands"); check("stop at the computer turns its hands off", both(lambda: "hands are off" in pc.text()), pc)
    n = read("asked").count("\n"); line(phone, "my files on desk"); rest(5); check("and nothing looks into its folders any more", read("asked").count("\n") == n, phone)
finally:
    for t in (pc, phone):
        try: t.send("\x1b\r", 0.1); t.send("/off\r", 0.3); t.p.kill()
        except OSError: pass
    hub.terminate()
# The one command that starts it all, in a home of its own. The real node, because a version manager would fetch one there.
with socket.socket() as s: s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]
node = os.path.dirname(subprocess.run(["node", "-p", "process.execPath"], capture_output=True, text=True).stdout.strip())
one = Term(exe=f"{ROOT}/heme", env={"HOME": f"{d}/home", "HEME_PORT": str(port), "PATH": f"{node}:{os.environ['PATH']}", "LANG": "en_US.UTF-8"}, cols=100, rows=30, keep=("DISPLAY", "WAYLAND_DISPLAY"))
check("./heme asks once which AI it should have", one.until(lambda: b"Which one?" in one.raw, 10), one); one.send("\r")
check("./heme starts", one.shows("What do you want", t=10), one)
line(one, "clock"); check("after the first thing kept it asks its first question, and not for the language it was told", one.shows("another device", t=18) and "Which language" not in one.text(), one)
one.send("\t"); one.send("2"); check("and one answer later there is a circle to scan", one.shows("▀" * 30, t=8) and "on another device" in one.text(), one)
one.p.terminate(); one.wait(5); end = time.time() + 5
def hub_there():
    with socket.socket() as s: return s.connect_ex(("127.0.0.1", port)) == 0
while hub_there() and time.time() < end: time.sleep(0.1)
check("its hub ends with it, and the terminal is as before", not hub_there() and one.restored(), one)
print("failed:", bad); sys.exit(bad > 0)
