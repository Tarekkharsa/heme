#!/usr/bin/env python3
"""A phone uses the browser of a computer: two real Hemes, the real hub, the real helper and a real Chrome
with an empty profile of its own. The pages are served here, and only they are allowed by name. The model
is a stand-in that says the lines it was given."""
import http.server, os, re, shutil, socket, subprocess, sys, tempfile, threading, time
from term import Term, unseal
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
HEME, WEB = f"{ROOT}/out/heme-linux-x64", f"{ROOT}/browse/heme-web"
d = tempfile.mkdtemp(prefix="heme-lent-"); bad = 0; asked = []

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

PAGES = {"/": """<title>Tea house</title><body style="background:#f4ecd8;color:#3b2f20"><h1 style="background:#7a3b1d;color:#ffe">Tea house</h1><p>Welcome. We have <b>green</b> and <b>black</b> tea.</p>
<p><a href="/hours">Opening hours</a></p><form action="/order" method="post"><input name="tea" placeholder="Which tea"> <button>Send wish</button></form>
""", "/live": "<title>Kettle</title><p id=a>quiet</p><script>setTimeout(() => a.textContent = 'the kettle sings', 4000)</script>",
  "/hours": "<title>Hours</title><p>Open from nine to five.</p><a href='/'>back to tea</a>", "/order": "<title>Thanks</title><p>Your wish arrived.</p>"}
class Site(http.server.BaseHTTPRequestHandler):
    def do_GET(s):
        body = s.rfile.read(int(s.headers.get("content-length") or 0)).decode(); asked.append(f"{s.command} {s.path} {body}")
        s.send_response(200); s.send_header("content-type", "text/html; charset=utf-8"); s.end_headers(); s.wfile.write(PAGES.get(s.path, "none").encode())
    do_POST = do_GET
    def log_message(s, *a): pass
site = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Site); threading.Thread(target=site.serve_forever, daemon=True).start()
at = f"http://127.0.0.1:{site.server_port}"
env = {"XDG_RUNTIME_DIR": f"{d}/run", "XDG_CONFIG_HOME": f"{d}/config"}; os.mkdir(f"{d}/run", 0o700)
subprocess.run([WEB, "allow", f"127.0.0.1:{site.server_port}"], env={**os.environ, **env}, check=True, stdout=subprocess.DEVNULL)
# Says one line of the plan after the other, and keeps what it was asked.
model = put("model", f"#!/bin/sh\ncat > {d}/prompt; echo x >> {d}/turns\nhead -n 1 {d}/plan; sed -i 1d {d}/plan\n", 0o755)

with socket.socket() as s: s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]
hub = subprocess.Popen([f"{ROOT}/out/heme-hub", "--port", str(port), "--letters", "none"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
pc = Term("--ledger", f"{d}/pc", "--web", WEB, "--model", model, "--hub", f"127.0.0.1:{port}", "--no-net", exe=HEME, env=env, cols=110, rows=34)
phone = Term("--ledger", f"{d}/phone", "--no-net", exe=HEME, cols=44, rows=40)
def both(f, t=10):
    end = time.time() + t
    while not (r := f()) and time.time() < end:
        for x in (pc, phone): x.pump(0.02)
    return r
def rest(t): both(lambda: False, t)
def line(t, s): t.send("\x1b", 0.1); t.send(s + "\r", 0.1)
def tap(t, word, nth=0):
    """A finger on a word, as a terminal reports it."""
    rows = t.text().split("\n"); y, x = [(y, r.find(word)) for y, r in enumerate(rows) if word in r][nth]
    t.send(f"\x1b[<0;{x + 2};{y + 1}M", 0.1); t.send(f"\x1b[<0;{x + 2};{y + 1}m", 0.1)
def shot(t, name):
    if len(sys.argv) > 1: open(f"{sys.argv[1]}/{name}.raw", "wb").write(f"{t.cols} {t.rows}\n".encode() + t.raw)

try:
    both(lambda: "Nothing here yet" in pc.text() and "Nothing here yet" in phone.text())
    line(phone, f"open 127.0.0.1:{site.server_port} here"); check("a device alone has no browser, and says where one could be", both(lambda: "lends its browser yet" in " ".join(phone.text().split())), phone)

    # At the computer itself.
    line(pc, f"open 127.0.0.1:{site.server_port} here")
    check("a page is text in a pane", both(lambda: "We have green and black tea." in pc.text() and "You have control" in pc.text(), 20), pc)
    tap(pc, "Which tea"); both(lambda: len(asked) and "Loading" not in pc.text()); pc.send("oolong")
    check("a person types into it", both(lambda: "oolong" in pc.text()), pc); shot(pc, "web-pc")
    turns = lambda: read("turns").count("x")
    put("plan", "CLICK 1\nDONE It is open from nine to five.\n"); pc.send("\x07", 0.2); pc.send("when is it open?\r", 0.1)
    check("an agent finds something out in small steps", both(lambda: "It is open from nine to five." in pc.text(), 20) and turns() == 2, pc)
    check("and saw the page the person sees", "Open from nine to five." in read("prompt") and "when is it open?" in read("prompt")); shot(pc, "web-pc-agent")
    pc.send("\x1b", 0.2); tap(pc, "back to tea"); both(lambda: "Which tea" in pc.text())
    put("plan", "TYPE 2 green tea\nCLICK 3\nDONE Your wish is sent.\n"); n = len(asked); pc.send("\x07", 0.2); pc.send("order green tea\r", 0.1)
    check("sending a form waits for the person", both(lambda: "This sends a form" in pc.text(), 20) and "Send wish" in pc.text() and not any(a.startswith("POST") for a in asked), pc); shot(pc, "web-pc-card")
    rest(1); pc.send("y"); check("and is sent after a yes, once", both(lambda: "Your wish is sent." in pc.text(), 20) and sum(a.startswith("POST") for a in asked) == 1 and any(a == "POST /order tea=green+tea" for a in asked), pc)
    put("plan", "CLICK 1\n"); os.rename(f"{d}/model", f"{d}/model.quick"); put("model", f"#!/bin/sh\nsleep 3; exec {d}/model.quick\n", 0o755)
    pc.send("\x1b", 0.2); line(pc, f"web 127.0.0.1:{site.server_port}"); both(lambda: "Which tea" in pc.text(), 15)
    pc.send("\x07", 0.2); pc.send("look around\r", 0.1); check("who has control is always seen", both(lambda: "The agent has control" in pc.text() and "take control" in pc.text()), pc); shot(pc, "web-pc-drive")
    pc.send("\x1b", 0.1); n = len(asked); rest(4); check("one key takes it back, and nothing is done after that", "You have control" in pc.text() and len(asked) == n, pc)
    pc.send("\x0c", 0.2); pc.send(f"{at}/live\r"); check("a change on the page arrives by itself", both(lambda: "the kettle sings" in pc.text(), 15), pc)
    rest(1); was = len(pc.raw); rest(5); check("while nothing changes nearly nothing is drawn", len(pc.raw) - was < 3000, pc)
    pc.send("\x1b", 0.2)

    # Through the circle.
    line(pc, "circle new"); link = both(lambda: re.search(r"http://127\.0\.0\.1:\d+/#[\w-]+", pc.text()))
    line(phone, f"circle join {link[0]}"); both(lambda: "join this circle?" in phone.text()); phone.send("y"); both(lambda: "let this device in?" in pc.text()); rest(1); pc.send("y"); rest(3)
    line(pc, "name desk"); rest(3)
    line(phone, "web"); check("a device of the circle isn't let in by that alone", both(lambda: "has a browser to lend" in phone.text()), phone)
    line(pc, "hands on"); rest(2); line(phone, "use desk")
    got = both(lambda: (a := re.search(r"\b(\d{3} ?\d{3})\b", pc.text())) and (b := re.search(r"\b(\d{3} ?\d{3})\b", phone.text())) and a[1] == b[1]); rest(1); pc.send("2"); phone.send("y"); rest(4)
    line(phone, f"open 127.0.0.1:{site.server_port} here")
    check("the phone shows a page with the computer's browser", got and both(lambda: "green and black tea." in re.sub(r"\s+", " ", phone.text()) and "You have control" in phone.text(), 25), pc, phone); shot(phone, "web-phone")
    tap(phone, "Opening hours"); check("a finger follows a link", both(lambda: "Open from nine to five." in phone.text(), 15), phone)
    tap(phone, "‹"); check("and goes back", both(lambda: "Opening hours" in phone.text(), 15), phone)
    tap(phone, "Which tea"); rest(2); phone.send("mint"); check("typing goes through", both(lambda: "mint" in phone.text(), 15), phone); shot(phone, "web-phone-typed")
    put("plan", "CLICK 1\nDONE Nine to five.\n"); phone.send("\x07", 0.2); phone.send("when is it open?\r"); check("the phone's agent uses it with the computer's model", both(lambda: "Nine to five." in phone.text(), 30), phone); shot(phone, "web-phone-agent")
    phone.send("\x1b", 0.3); line(phone, "web 192.168.1.1"); check("the way into the home stays closed for it too", both(lambda: "inside the home" in re.sub(r"\s+", " ", phone.text()), 15), phone)
    check("the computer wrote down what was opened", b"in the browser here" in unseal(f"{d}/pc"))
    line(phone, f"open 127.0.0.1:{site.server_port} here"); both(lambda: "Opening hours" in phone.text(), 15)
    pc.send("\x1b", 0.2); line(pc, "hands off"); rest(2); n = len(asked); tap(phone, "Opening hours"); rest(3)
    check("hands off closes it at once", len(asked) == n and "Open from nine" not in phone.text(), pc, phone)
finally:
    for t in (pc, phone):
        try: t.send("\x1b\r", 0.1); t.send("/off\r", 0.3); t.p.kill()
        except OSError: pass
    hub.terminate(); site.shutdown()
    subprocess.run([WEB, "stop"], env={**os.environ, **env}, stdout=subprocess.DEVNULL); time.sleep(0.8)
    left = subprocess.run(["pgrep", "-f", f"{d}/run"], capture_output=True, text=True).stdout.split()
    check("no browser is left behind", not left); shutil.rmtree(d, ignore_errors=True)
print("failed:", bad); sys.exit(bad > 0)
