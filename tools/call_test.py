#!/usr/bin/env python3
"""A whole call: a phone without a key pressed, and the computer that hears, thinks, speaks and does
for it. Both are the real Heme in processes of their own, through the real hub. The programs outside
are stand-ins: a microphone that gives a room, a made-up voice and what the phone's own speaker plays,
a speaker that writes down when it got what, and a helper that says what it "heard". No sound,
screen or program of this computer is touched. It also measures how long the person waits."""
import array, atexit, os, random, re, shutil, socket, subprocess, sys, tempfile, time
from term import Term
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
HEME = f"{ROOT}/out/heme-linux-x64"
d = tempfile.mkdtemp(prefix="heme-call-"); bad = 0
atexit.register(shutil.rmtree, d, ignore_errors=True)

def check(name, ok, *terms):
    global bad
    print(("ok   " if ok else "FAIL ") + name, flush=True)
    if ok: return
    bad += 1
    for t in terms: print("\n".join(l.rstrip() for l in t.text().split("\n") if l.strip()), "\n---")
def put(name, text, mode=0o644):
    # In one step, because the helpers read these at any moment.
    with open(f"{d}/{name}.new", "wb") as f: f.write(text if isinstance(text, bytes) else text.encode())
    os.chmod(f"{d}/{name}.new", mode); os.rename(f"{d}/{name}.new", f"{d}/{name}"); return f"{d}/{name}"
def read(name):
    try: return open(f"{d}/{name}").read()
    except FileNotFoundError: return ""
def lines(name): return read(name).splitlines()
def both(f, t=8):
    end = time.time() + t
    while not (r := f()) and time.time() < end:
        for x in (pc, phone): x.pump(0.01)
    return r
def rest(t): both(lambda: False, t)
def line(t, s): t.send("\x1b", 0.1); t.send(s + "\r", 0.1)

def voice(seed, ms, rate, pitch, loud):
    """Syllables of a buzz with an overtone, and gaps between them. It ends in the middle of one."""
    dice, out, n = random.Random(seed), [], ms * rate // 1000
    while len(out) < n:
        long, top = dice.randint(110, 240) * rate // 1000, loud * dice.uniform(0.6, 1)
        for i in range(long):
            ramp = min(1, i * 8 / long, (long - i) * 8 / long)
            out.append(int(top * ramp * ((0.6 if i * pitch * 2 // rate % 2 else -0.6) + (0.4 if i * pitch * 10 // rate % 2 else -0.4))))
        out += [0] * (dice.randint(20, 100) * rate // 1000)
    return array.array("h", out[:n]).tobytes()
def wav(pcm): return b"RIFF" + (36 + len(pcm)).to_bytes(4, "little") + b"WAVEfmt \x10\0\0\0\1\0\1\0" + (24000).to_bytes(4, "little") + (48000).to_bytes(4, "little") + b"\2\0\x10\0data" + len(pcm).to_bytes(4, "little") + pcm

put("answer.wav", wav(voice(1, 900, 24000, 190, 9000)))
helper = put("helper", f"""#!/bin/sh
case $1 in
  # While somebody still speaks, whole seconds come to be written down early. Those are not sentences.
  ears) cat > {d}/sound.wav; n=$(wc -c < {d}/sound.wav); [ $(((n - 44) % 32000)) = 0 ] || echo $n >> {d}/ears; cat {d}/words;;
  voice) cat >> {d}/spoken; echo >> {d}/spoken; cat {d}/answer.wav;;
  offers) cat {d}/offers;;
  do) cat >> {d}/done; echo >> {d}/done; echo "It is open.";;
  needs) ;;
  model) cat > {d}/prompt; n=$(cat {d}/turn); echo $((n + 1)) > {d}/turn; cat {d}/prompt >> {d}/prompts; cat {d}/reply$n 2>/dev/null || echo "SAY All right.";;
esac
""", 0o755)
put("turn", "1")
put("offers", '{"name":"open_app","risk":"safe","about":"Opens a program","args":[{"name":"name","about":"its name","max":100}]}\n'
              '{"name":"open_url","risk":"ask","about":"Opens a page","args":[{"name":"url","about":"its address","max":500}]}\n')
# 20 ms at a time by the clock. What the speaker got is heard 120 ms later at 40 percent.
mic = put("mic", f"""#!{sys.executable}
import array, os, random, sys, time
d = {d!r}; open(d + "/mic.on", "w").write(str(os.getpid()))
dice = random.Random(5); say = b""; back = [array.array("h", [0] * 320)] * 6; at = os.path.getsize(d + "/heard") if os.path.exists(d + "/heard") else 0
t = time.time(); speaking = False
while True:
    if not say and os.path.exists(d + "/say"):
        say = open(d + "/say", "rb").read(); os.remove(d + "/say"); speaking = True
    mine, say = say[:640], say[640:]
    piece = b""
    if os.path.exists(d + "/heard"):
        with open(d + "/heard", "rb") as f: f.seek(at); piece = f.read(960)
    at += len(piece); p = array.array("h", piece + bytes(960 - len(piece)))
    back.append(array.array("h", (p[i * 3 // 2] * 2 // 5 for i in range(320))))
    echo = back.pop(0); own = array.array("h", mine + bytes(640 - len(mine)))
    out = array.array("h", (max(-32768, min(32767, own[i] + echo[i] + dice.randint(-60, 60))) for i in range(320)))
    t += 0.02; time.sleep(max(0, t - time.time()))
    sys.stdout.buffer.write(out.tobytes()); sys.stdout.buffer.flush()
    if speaking and not say: speaking = False; open(d + "/ended", "a").write(f"{{time.time()}}\\n")
""", 0o755)
speaker = put("speaker", f"""#!{sys.executable}
import os, sys, time
d = {d!r}; last = 0
while True:
    b = os.read(0, 4096)
    if not b: break
    now = time.time()
    with open(d + "/heard", "ab") as f: f.write(b)
    with open(d + "/sounds", "a") as f: f.write(f"{{now}} {{int(now - last > 0.3)}}\\n")
    last = now
""", 0o755)
def says(words, seed=7, ms=1200):
    """The person says it. Answers when they ended."""
    n = len(lines("ended")); put("words", words); put("say", voice(seed, ms, 16000, 125, 14000))
    both(lambda: len(lines("ended")) > n, ms / 1000 + 3)
    return float(lines("ended")[-1])
def first_sound(after):
    """When the speaker got something after a silence, from then on."""
    get = lambda: next((float(l.split()[0]) for l in lines("sounds") if l.endswith("1") and float(l.split()[0]) > after), 0)
    return both(get, 10) or 0
def still(t=0.6): both(lambda: lines("sounds") and time.time() - float(lines("sounds")[-1].split()[0]) > t, 15)

with socket.socket() as s: s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]
hub = subprocess.Popen([f"{ROOT}/out/heme-hub", "--port", str(port), "--letters", "none"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
pc = Term("--ledger", f"{d}/pc", "--companion", helper, "--model", f"{helper} model", "--hub", f"127.0.0.1:{port}", "--no-net", exe=HEME, cols=110, rows=34)
phone = Term("--ledger", f"{d}/phone", "--mic", mic, "--speaker", speaker, "--no-net", exe=HEME, cols=60, rows=40)
try:
    both(lambda: "Nothing here yet" in pc.text() and "Nothing here yet" in phone.text())
    line(pc, "circle new"); link = both(lambda: re.search(r"http://127\.0\.0\.1:\d+/#[\w-]+", pc.text()))
    line(phone, f"circle join {link[0]}"); both(lambda: "join this circle?" in phone.text()); phone.send("y"); both(lambda: "let this device in?" in pc.text()); rest(1); pc.send("y"); both(lambda: "joined" in pc.text() or "joined" in phone.text()); rest(1)
    line(pc, "name desk"); rest(4); line(pc, "hands on"); rest(2); line(phone, "use desk")
    both(lambda: re.search(r"\b\d{3} ?\d{3}\b", pc.text()) and re.search(r"\b\d{3} ?\d{3}\b", phone.text())); rest(1); pc.send("3"); phone.send("y"); rest(4)

    line(phone, "call"); check("a call begins with a word, and the red row says who listens", both(lambda: "hang up" in phone.text() and "0:0" in phone.text() and "desk" in phone.text().split("\n")[0], 5), phone)
    check("the microphone is on", both(lambda: read("mic.on"), 3)); mic_pid = int(read("mic.on") or 0)
    rest(4); check("nobody spoke, so nothing was sent to the ears", not lines("ears"))

    end = says("Open Firefox on my computer."); check("a sentence without a key is done at the computer", both(lambda: '"name":"open_app"' in read("done")), pc, phone)
    waits = [first_sound(end) - end]; still()
    check("the ears got the sentence and little else", 1200 < (int(lines("ears")[0]) - 44) / 32 < 2300)
    for i in range(3): end = says("Open Firefox on my computer.", 20 + i); waits.append(first_sound(end) - end); still()
    check("and the next ones, one after the other", read("done").count("\n") == 4 and len(lines("ears")) == 4, phone)

    put("reply1", 'SAY I open the budget.\nDO 1 open_app {"name":"Budget"}\n'); put("reply2", "SAY I opened the budget. Shall I send it to Anna?\n"); put("reply3", 'DO 1 open_url {"url":"https://example.org/send"}\n'); put("reply4", "SAY It is sent.\n")
    n = len(lines("spoken")); end = says("Get the budget ready and ask me about sending it.", 31)
    check("a wish of several steps is done step by step", both(lambda: '"Budget"' in read("done") and read("turn").strip() == "3", 12), pc, phone)
    model = first_sound(end) - end
    check("it says what it did, and asks", both(lambda: "Shall I send it to Anna?" in read("spoken"), 12) and "Shall I send it" in phone.text(), phone)
    check("the model knew how the first step went", "result: open_app on desk" in read("prompt") and "person: Get the budget ready" in read("prompt")); still()
    done = read("done").count("\n"); says("Yes, send it.", 32)
    check("a risky step shows a card", both(lambda: "example.org/send" in phone.text() and "do it" in phone.text(), 12), phone); still()
    says("Yes, do it.", 33); rest(3); check("which no voice can answer", read("done").count("\n") == done and "do it" in phone.text() and "touch" in read("spoken"), phone); still()
    phone.send("y"); check("a key can, and the call goes on", both(lambda: "example.org/send" in read("done")) and both(lambda: "It is sent." in read("spoken")) and "hang up" in phone.text(), phone); still()

    ears = len(lines("ears")); put("answer.wav", wav(voice(3, 9000, 24000, 190, 9000)))
    end = says("Tell me a long story.", 41); began = first_sound(end); rest(3.5)
    check("Heme's own voice in the microphone is not taken for a person", len(lines("ears")) == ears + 1 and time.time() - float(lines("sounds")[-1].split()[0]) < 0.3, phone)
    put("answer.wav", wav(voice(1, 900, 24000, 190, 9000)))
    put("words", "Open Firefox on my computer."); started = time.time(); put("say", voice(42, 1500, 16000, 125, 14000)); rest(1.3)
    last = float(lines("sounds")[-1].split()[0]); check("it is silent as soon as the person speaks over it", 0 < last - started < 0.9 and began, phone)
    done = read("done").count("\n"); check("and does what was said", both(lambda: read("done").count("\n") == done + 1), phone); first_sound(last + 0.5); still()

    gone = lambda: not os.path.exists(f"/proc/{mic_pid}") or open(f"/proc/{mic_pid}/stat").read().rsplit(")", 1)[1].split()[0] == "Z"
    phone.send("\x1b[20~", 0.1); check("F9 mutes, and the microphone program ends", both(gone) and both(lambda: "unmute" in phone.text()), phone); rest(1)
    phone.send("\x1b[20~", 0.1); check("and once more opens it again", both(lambda: "unmute" not in phone.text() and int(read("mic.on")) != mic_pid), phone); mic_pid = int(read("mic.on")); rest(1)
    says("Goodbye, Heme.", 51, 900); check("goodbye ends the call and closes the microphone", both(lambda: "hang up" not in phone.text()) and both(gone), phone)
    rest(1); phone.send("\x1b", 0.1); phone.send("\x1b[20~", 0.25); phone.send("\x1b[20~", 0.1); check("two presses of F9 begin another", both(lambda: "hang up" in phone.text(), 3), phone); rest(1); mic_pid = int(read("mic.on"))
    phone.send("\x1b", 0.1); check("and Escape ends it", both(lambda: "hang up" not in phone.text()) and both(gone), phone)
    waits.sort(); print(f"from the end of speech to the first sound: {waits[0]:.2f} to {waits[-1]:.2f} s, middle {waits[1]:.2f} s; with a model {model:.2f} s; silent {last - started:.2f} s after the person began")
    check("the person waits less than two seconds when the helpers take no time", waits[1] < 2)
finally:
    for t in (pc, phone):
        try: t.send("\x1b\r", 0.1); t.send("/off\r", 0.3); t.p.kill()
        except OSError: pass
    hub.terminate()
print("failed:", bad); sys.exit(bad > 0)
