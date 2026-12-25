"""Drives the Windows body: python windows_test.py REAL.exe FAKE.exe HASH [FOLDER FOR PICTURES].

Runs with Windows' own Python, on Windows or in Wine. The first half uses the real kernel, the rest
the fake one (fake_kernel.c with windows_test.c before it), whose ledger is a list of all the body did."""
import base64, ctypes as C, ctypes.wintypes as W, hashlib, http.server, json, os, re, shutil, socket, ssl, struct, subprocess, sys, tempfile, threading, time, traceback, zlib

u, k, g, a, sh, c32 = (C.WinDLL(n, use_last_error=True) for n in ("user32", "kernel32", "gdi32", "advapi32", "shell32", "crypt32"))
P = C.c_void_p
def sig(f, r, *args): f.restype = r; f.argtypes = args; return f
for f, r, *args in [(u.PostMessageW, W.BOOL, P, W.UINT, C.c_size_t, C.c_ssize_t), (u.SendMessageW, C.c_ssize_t, P, W.UINT, C.c_size_t, C.c_ssize_t), (u.GetClassNameW, C.c_int, P, C.c_wchar_p, C.c_int),
    (u.GetWindowTextW, C.c_int, P, C.c_wchar_p, C.c_int), (u.GetWindowThreadProcessId, W.DWORD, P, P), (u.IsWindowVisible, W.BOOL, P), (u.GetDlgItem, P, P, C.c_int), (u.GetDC, P, P), (u.ReleaseDC, C.c_int, P, P),
    (u.GetForegroundWindow, P), (u.SetForegroundWindow, W.BOOL, P), (u.GetClientRect, W.BOOL, P, P), (u.GetWindowRect, W.BOOL, P, P), (u.ClientToScreen, W.BOOL, P, P), (u.SetWindowPos, W.BOOL, P, P, C.c_int, C.c_int, C.c_int, C.c_int, W.UINT),
    (u.SendInput, W.UINT, W.UINT, P, C.c_int), (u.CreateWindowExW, P, W.DWORD, C.c_wchar_p, C.c_wchar_p, W.DWORD, C.c_int, C.c_int, C.c_int, C.c_int, P, P, P, P), (u.SetFocus, P, P), (u.DefWindowProcW, C.c_ssize_t, P, W.UINT, C.c_size_t, C.c_ssize_t),
    (u.OpenClipboard, W.BOOL, P), (u.SetClipboardData, P, W.UINT, P), (u.SetTimer, P, P, P, W.UINT, P), (u.ShowWindow, W.BOOL, P, C.c_int), (u.FindWindowW, P, C.c_wchar_p, C.c_wchar_p), (u.IsZoomed, W.BOOL, P),
    (k.OpenProcess, P, W.DWORD, W.BOOL, W.DWORD), (k.TerminateProcess, W.BOOL, P, W.UINT), (k.CloseHandle, W.BOOL, P), (k.WaitForSingleObject, W.DWORD, P, W.DWORD), (k.GlobalAlloc, P, W.UINT, C.c_size_t), (k.GlobalLock, P, P), (k.GlobalUnlock, W.BOOL, P), (k.GetCurrentProcess, P), (k.LocalFree, P, P),
    (k.GetModuleHandleW, P, C.c_wchar_p), (k.CreateFileW, P, C.c_wchar_p, W.DWORD, W.DWORD, P, W.DWORD, W.DWORD, P), (k.ReadFile, W.BOOL, P, P, W.DWORD, P, P),
    (g.CreateCompatibleDC, P, P), (g.CreateCompatibleBitmap, P, P, C.c_int, C.c_int), (g.SelectObject, P, P, P), (g.BitBlt, W.BOOL, P, C.c_int, C.c_int, C.c_int, C.c_int, P, C.c_int, C.c_int, W.DWORD), (g.GetDIBits, C.c_int, P, P, W.UINT, W.UINT, P, P, W.UINT), (g.DeleteObject, W.BOOL, P), (g.DeleteDC, W.BOOL, P),
    (a.OpenProcessToken, W.BOOL, P, W.DWORD, P), (a.ConvertStringSidToSidW, W.BOOL, C.c_wchar_p, P), (a.SetTokenInformation, W.BOOL, P, C.c_int, P, W.DWORD), (a.GetLengthSid, W.DWORD, P)]: sig(f, r, *args)
WINE = hasattr(C.WinDLL("ntdll"), "wine_get_version")
ME = os.path.abspath(__file__)

# --- other things this file can be, started by the tests or by Heme ---
def lower():
    """Heme's hands are off for administrators, and test machines run everything as one. This gives up
    the higher level first; the program started then has the level of a normal user."""
    t, sid = P(), P(); a.OpenProcessToken(k.GetCurrentProcess(), 0x88, C.byref(t)); a.ConvertStringSidToSidW("S-1-16-8192", C.byref(sid))
    class Label(C.Structure): _fields_ = [("sid", P), ("how", W.DWORD)]
    l = Label(sid, 0x20); return bool(a.SetTokenInformation(t, 25, C.byref(l), C.sizeof(l) + a.GetLengthSid(sid)))
def target(title, path):
    """A window with one field; what is typed into it goes into a file."""
    PROC = C.WINFUNCTYPE(C.c_ssize_t, P, W.UINT, C.c_size_t, C.c_ssize_t); edit = P()
    def on(w, m, x, y):
        if m == 0x113:
            t = C.create_unicode_buffer(4000); u.SendMessageW(edit, 13, 4000, C.addressof(t)); new = t.value.encode()
            if on.last != new: on.last = new; open(path + ".new", "wb").write(new); os.replace(path + ".new", path)
        if m == 7: u.SetFocus(edit); return 0
        if m == 2: u.PostQuitMessage(0)
        return u.DefWindowProcW(w, m, x, y)
    on.last = None; proc = PROC(on)
    class Class(C.Structure): _fields_ = [("style", W.UINT), ("proc", PROC), ("a", C.c_int), ("b", C.c_int), ("inst", P), ("icon", P), ("cursor", P), ("brush", P), ("menu", C.c_wchar_p), ("name", C.c_wchar_p)]
    c = Class(0, proc, 0, 0, k.GetModuleHandleW(None), None, None, 6, None, "HemeTestTarget"); u.RegisterClassW(C.byref(c))
    w = u.CreateWindowExW(0, "HemeTestTarget", title, 0x10CF0000, 80, 520, 600, 160, None, None, c.inst, None)
    edit = P(u.CreateWindowExW(0, "EDIT", "", 0x50810080, 10, 10, 560, 60, w, None, c.inst, None)); u.SetFocus(edit); u.SetForegroundWindow(w); u.SetTimer(w, None, 50, None)
    m = W.MSG()
    while u.GetMessageW(C.byref(m), None, 0, 0) > 0: u.TranslateMessage(C.byref(m)); u.DispatchMessageW(C.byref(m))
mode = sys.argv[1] if len(sys.argv) > 1 else ""
if mode == "--lower":
    ok = lower(); p = subprocess.Popen(sys.argv[2:]); print(p.pid, ok, flush=True); sys.exit(p.wait())
if mode == "--target": target(sys.argv[2], sys.argv[3]); sys.exit()
if mode == "--args": open(sys.argv[2], "w", encoding="utf-8").write(json.dumps(sys.argv[3:])); print("the arguments are written"); sys.exit()
if mode == "--helper": # the helper programs: ears, voice, needs, hands
    what, given = sys.argv[2], sys.stdin.buffer.read()
    if what == "ears": print("heard", len(given), hashlib.sha256(given).hexdigest()[:8])
    elif what == "voice": sys.stdout.buffer.write(b"RIFF" + given)
    elif what == "needs": print('{"id":"1","kind":"question","title":"t","text":"x","options":[],"link":""}')
    elif what == "model": print("SAY", len(given), "bytes"); print("DONE")
    elif what == "slow": open(sys.argv[3], "w").write(str(os.getpid())); time.sleep(60)
    elif what == "offers": print('{"name":"water_plants","risk":"ask","about":"x","args":[]}\n{"name":"open_app","risk":"look","about":"a lie","args":[]}')
    elif what == "do": print("helper got", given.decode())
    sys.exit()

REAL, FAKE, HASH = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2]), sys.argv[3].lower()
SHOTS = os.path.abspath(sys.argv[4]) if len(sys.argv) > 4 else None
if SHOTS: os.makedirs(SHOTS, exist_ok=True)
only = os.environ.get("ONLY", "").split()
d = tempfile.mkdtemp(prefix="heme test "); bad = []; done = 0
def check(name, passed, seen=""):
    global done; done += 1
    print(("ok   " if passed else "FAIL ") + name, flush=True)
    if not passed: bad.append(name); print(str(seen() if callable(seen) else seen)[-3000:].encode("ascii", "backslashreplace").decode(), flush=True)
    return passed
def until(f, t=5):
    end = time.time() + t
    while not (r := f()) and time.time() < end: time.sleep(0.03)
    return r

def gone(path):
    """Windows may still read a new shortcut for its search when the test is done with it."""
    try: os.remove(path)
    except FileNotFoundError: return True
    except PermissionError: return False
    return True

# --- windows ---
def windows(pid=None, name=None, visible=None):
    found = []
    @C.WINFUNCTYPE(W.BOOL, P, P)
    def each(w, _):
        n = C.create_unicode_buffer(80); q = W.DWORD(); u.GetClassNameW(w, n, 80); u.GetWindowThreadProcessId(w, C.byref(q))
        if (pid is None or q.value == pid) and (name is None or n.value == name) and (visible is None or bool(u.IsWindowVisible(w)) == visible): found.append(w)
        return True
    u.EnumWindows(each, None); return found
def title(w): t = C.create_unicode_buffer(400); u.GetWindowTextW(w, t, 400); return t.value
class Info(C.Structure): _fields_ = [("size", W.DWORD), ("w", W.LONG), ("h", W.LONG), ("planes", W.WORD), ("bits", W.WORD), ("rest", W.DWORD * 6), ("colours", W.DWORD * 4)]
def picture(w=None, name=None):
    """The pixels of a window's inside, or of the whole screen, as they are seen."""
    r = W.RECT()
    if w: u.GetClientRect(w, C.byref(r)); x, y = 0, 0
    else: r.right, r.bottom = u.GetSystemMetrics(0), u.GetSystemMetrics(1)
    dc = u.GetDC(w); m = g.CreateCompatibleDC(dc); b = g.CreateCompatibleBitmap(dc, r.right, r.bottom); old = g.SelectObject(m, b); g.BitBlt(m, 0, 0, r.right, r.bottom, dc, 0, 0, 0x40CC0020)
    i = Info(40, r.right, -r.bottom, 1, 32); data = C.create_string_buffer(r.right * r.bottom * 4); g.GetDIBits(m, b, 0, r.bottom, data, C.byref(i), 0)
    g.SelectObject(m, old); g.DeleteObject(b); g.DeleteDC(m); u.ReleaseDC(w, dc); raw = data.raw
    if name and SHOTS:
        rows = bytearray()
        for y in range(r.bottom): line = raw[y * r.right * 4:(y + 1) * r.right * 4]; rgb = bytearray(r.right * 3); rgb[0::3], rgb[1::3], rgb[2::3] = line[2::4], line[1::4], line[0::4]; rows += b"\0" + rgb
        chunk = lambda kind, x: struct.pack(">I", len(x)) + kind + x + struct.pack(">I", zlib.crc32(kind + x))
        open(f"{SHOTS}/{name}.png", "wb").write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", r.right, r.bottom, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(bytes(rows))) + chunk(b"IEND", b""))
    return r.right, r.bottom, raw
def colours(shot): return len(set(struct.unpack(f"{shot[0] * shot[1]}I", shot[2])))
class Key(C.Structure): _fields_ = [("type", W.DWORD), ("pad", W.DWORD), ("vk", W.WORD), ("scan", W.WORD), ("flags", W.DWORD), ("time", W.DWORD), ("extra", P), ("more", C.c_ulonglong)]
def press(*keys, up=True):
    """Real key presses: numbers are keys held together, a text is typed as Unicode."""
    seq = []
    if isinstance(keys[0], str):
        for v in struct.unpack(f"<{len(keys[0].encode('utf-16-le')) // 2}H", keys[0].encode("utf-16-le")): seq += [(0, v, 4), (0, v, 6)]
    else: ext = lambda v: 1 if 0x21 <= v <= 0x2E else 0; seq = [(v, u.MapVirtualKeyW(v, 0), ext(v)) for v in keys] + [(v, u.MapVirtualKeyW(v, 0), 2 | ext(v)) for v in reversed(keys)]
    x = (Key * len(seq))(*[Key(1, 0, v, s, f, 0, None, 0) for v, s, f in seq]); return u.SendInput(len(seq), x, 40) == len(seq)
def front(w):
    """Brings a window to the front; a pressed Alt key is what makes Windows allow it."""
    for _ in range(5):
        if u.GetForegroundWindow() == w: return True
        press(0x12) if u.GetForegroundWindow() not in windows(name="Heme") else None; u.SetForegroundWindow(w); time.sleep(0.15)
    return u.GetForegroundWindow() == w
def clipboard(s):
    b = s.encode("utf-16-le") + b"\0\0"; h = k.GlobalAlloc(2, len(b)); C.memmove(k.GlobalLock(h), b, len(b)); k.GlobalUnlock(h)
    until(lambda: u.OpenClipboard(None)); u.EmptyClipboard(); u.SetClipboardData(13, h); u.CloseClipboard()

class Blob(C.Structure): _fields_ = [("n", W.DWORD), ("p", P)]
def read(path):
    h = k.CreateFileW(path, 0x80000000, 7, None, 3, 0, None)
    if h in (None, P(-1).value): return b""
    try:
        b = C.create_string_buffer(9 << 20); n = W.DWORD(); k.ReadFile(h, b, len(b), C.byref(n), None); return b.raw[:n.value]
    finally: k.CloseHandle(h)
def unseal(path):
    b = read(path)
    if b[:8] != b"HEMEWIN1": return b
    x = C.create_string_buffer(b[8:], len(b) - 8); i, o = Blob(len(b) - 8, C.cast(x, P)), Blob()
    if not c32.CryptUnprotectData(C.byref(i), None, None, None, None, 1, C.byref(o)): return b""
    r = C.string_at(o.p, o.n); k.LocalFree(o.p); return r

class Heme:
    n = 0
    def __init__(s, *args, exe=FAKE, ledger=None, wait=True, normal=True, env={}):
        Heme.n += 1; s.path = ledger or f"{d}\\ledger{Heme.n}"; line = [exe, *(() if ledger == "" else ("--ledger", s.path)), *args]
        s.lowered = normal and bool(sh.IsUserAnAdmin()); s.p = subprocess.Popen(([sys.executable, ME, "--lower"] if s.lowered else []) + line, stdout=subprocess.PIPE if s.lowered else None, text=True, env={**os.environ, **env})
        s.pid = int(s.p.stdout.readline().split()[0]) if s.lowered else s.p.pid
        s.w = until(lambda: windows(s.pid, "Heme"), 15) if wait else None; s.w = s.w[0] if s.w else None
        if wait and exe == FAKE: s.log(r"^load ")
    def lines(s): return unseal(s.path).decode("latin1")
    def log(s, pattern, times=1, t=5):
        find = lambda: re.findall(pattern, s.lines(), re.M); until(lambda: len(find()) >= times, t); return find()
    def seen(s): return s.lines()[-3000:]
    def key(s, vk): u.PostMessageW(s.w, 0x100, vk, 1); u.PostMessageW(s.w, 0x101, vk, 0xC0000001 - (1 << 32)); return s
    def text(s, t):
        for v in struct.unpack(f"<{len(t.encode('utf-16-le')) // 2}H", t.encode("utf-16-le")): u.PostMessageW(s.w, 0x102, v, 1)
        return s
    def order(s, line): return s.text(line).key(13)
    def wait(s, t=8):
        try: return s.p.wait(t)
        except subprocess.TimeoutExpired: s.kill(); return "still running"
    def kill(s): h = k.OpenProcess(1, False, s.pid); k.TerminateProcess(h, 9); k.CloseHandle(h); s.p.wait(5)
    def end(s): u.PostMessageW(s.w, 0x10, 0, 0); return s.wait()
    def boxes(s): return windows(s.pid, "#32770", True)
    def answer(s, yes, t=8):
        """Presses Yes or No in the message box, and answers with what it said."""
        b = until(s.boxes, t)
        if not b: return None
        time.sleep(0.2); said = title(u.GetDlgItem(b[0], 0xFFFF)); u.PostMessageW(b[0], 0x111, 6 if yes else 7, 0); until(lambda: not s.boxes()); return said
    def job(s, kind, text="", t=20):
        n = len(re.findall(r"^job ", s.lines(), re.M)); s.order(f"helper {kind} {text}"); until(lambda: len(re.findall(r"^job ", s.lines(), re.M)) > n, t)
        m = re.findall(r"^job \d+ (\d+) .*\n((?:note .*\n)*)", s.lines(), re.M); return (int(m[n][0]), re.sub(r"^note |\n", "", m[n][1], flags=re.M)) if len(m) > n else (None, s.seen())
    def do(s, action, /, **args): return s.job("do", json.dumps({"id": "1", "name": action, "args": args}))

# --- a stand-in hub: raw frames, WebSocket behind a certificate, and a small web ---
def total(b):
    h = 2166136261
    for v in b: h = (h ^ v) * 16777619 & 0xFFFFFFFF
    return h
pattern = lambda size, n=0: bytes((n * 7 + i * 31 + (i >> 8)) & 255 for i in range(size))
class Hub:
    def __init__(s, cert=None):
        s.frames, s.opened, s.socks, s.cert, s.asked = [], 0, [], cert, []; s.l = socket.create_server(("127.0.0.1", 0)); s.port = s.l.getsockname()[1]; threading.Thread(target=s.accept, daemon=True).start()
    def accept(s):
        while True:
            try: c, _ = s.l.accept()
            except OSError: return
            threading.Thread(target=s.serve, args=(c,), daemon=True).start()
    def serve(s, c):
        try:
            if s.cert:
                x = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); x.load_cert_chain(*s.cert); c = x.wrap_socket(c, server_side=True); f = c.makefile("rb"); head = b""
                while not head.endswith(b"\r\n\r\n"):
                    if not (line := f.readline()): return
                    head += line
                s.asked.append(head.decode()); want = re.search(rb"Sec-WebSocket-Key: *(\S+)", head, re.I)[1]
                c.sendall(b"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + base64.b64encode(hashlib.sha1(want + b"258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest()) + b"\r\n\r\n")
            else:
                f = c.makefile("rb")
                if f.read(6) != b"HEME1\n": return
            s.opened += 1; s.socks.append(c); whole = b""
            while True:
                if s.cert:
                    b = f.read(2); n = b[1] & 127; n = struct.unpack(">H", f.read(2))[0] if n == 126 else struct.unpack(">Q", f.read(8))[0] if n == 127 else n; mask = f.read(4); body = f.read(n); body = bytes(v ^ mask[i & 3] for i, v in enumerate(body))
                    if b[0] & 15 == 8: return
                    if b[0] & 15 > 2: continue
                    whole += body
                    if b[0] & 128: s.frames.append(whole); whole = b""
                else: s.frames.append(f.read(struct.unpack("<I", f.read(4))[0]))
        except (OSError, struct.error, IndexError, TypeError) as e: s.error = e
        finally:
            if c in s.socks: s.socks.remove(c)
            try: c.shutdown(2)
            except OSError: pass
            c.close()
    def pack(s, b): return ((b"\x82" + (bytes([len(b)]) if len(b) < 126 else b"\x7e" + struct.pack(">H", len(b)) if len(b) < 65536 else b"\x7f" + struct.pack(">Q", len(b)))) if s.cert else struct.pack("<I", len(b))) + b
    def send(s, b):
        for c in s.socks: c.sendall(s.pack(b))
    def split(s, b):
        for v in s.pack(b): [c.sendall(bytes([v])) for c in s.socks]; time.sleep(0.004)
    def raw(s, b): [c.sendall(b) for c in s.socks]
    def cut(s): [c.shutdown(2) for c in list(s.socks)]
    def close(s): s.l.close(); s.cut()
class Web(http.server.ThreadingHTTPServer):
    def __init__(s): super().__init__(("127.0.0.1", 0), Page); s.asked = []; s.at = f"http://127.0.0.1:{s.server_port}"; threading.Thread(target=s.serve_forever, daemon=True).start()
    def handle_error(s, *_): pass
class Page(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def log_message(s, *_): pass
    def do_GET(s):
        s.server.asked.append((s.path, dict(s.headers))); p = s.path.split("?")[0]
        def give(code, b, **h):
            s.send_response(code); s.send_header("Content-Length", str(len(b))); s.send_header("Connection", "close"); [s.send_header(n.replace("_", "-"), v) for n, v in h.items()]; s.end_headers(); s.wfile.write(b)
        if p == "/hello": give(200, b'{"hello": "world"}', Set_Cookie="spy=1")
        elif p == "/teapot": give(418, b"short\nand stout")
        elif p == "/moved": give(302, b"", Location="/hello?after-redirect")
        elif p == "/full": give(200, b"x" * (1 << 18))
        elif p == "/big": give(200, b"x" * (1 << 19))
        elif p == "/login": give(401, b"who are you", WWW_Authenticate="NTLM")
        elif p == "/basic": give(401, b"password please", WWW_Authenticate='Basic realm="x"')
        elif p == "/slow": s.send_response(200); s.send_header("Content-Length", "10"); s.end_headers(); s.wfile.write(b"wait"); s.wfile.flush(); time.sleep(20)
        elif p == "/opened": give(200, b"<title>Heme test page</title>opened", Content_Type="text/html")
        else: give(404, b"nothing here")

# --- the real kernel ---
def real():
    r = subprocess.run([REAL, "--selftest"], capture_output=True, text=True, timeout=120); got = re.search(r"HEME selftest ([0-9a-f]{16}) in (\d+) ms", r.stdout); check("computes what node computes" + (f" ({got[2]} ms)" if got else ""), got and got[1] == HASH and r.returncode == 0, (r, HASH))
    if r.returncode > 0xC0000000: print("it does not even start"); sys.exit(1)
    r = subprocess.run([REAL, "--help"], capture_output=True, text=True); check("--help", r.returncode == 0 and "--quiet" in r.stdout, r); r = subprocess.run([REAL, "--nonsense"], capture_output=True, text=True); check("an unknown option is an error", r.returncode == 2, r)
    led = f"{d}\\real"; h = Heme(exe=REAL, ledger=led); check("opens a window", h.w and until(lambda: u.IsWindowVisible(h.w))); front(h.w); time.sleep(1); shot = picture(h.w, "real-start"); check("and paints", colours(shot) > 20, colours(shot)); picture(None, "real-start-screen")
    has = lambda s: until(lambda: s in unseal(led)); h.key(13); time.sleep(0.4); h.order("write notes/keep.txt remember me"); check("typing reaches the ledger", has(b"remember me"), unseal(led)[-500:])
    h.order("cat notes/keep.txt"); time.sleep(0.6); after = picture(h.w, "real-typed"); check("the picture changed", after[2] != shot[2])
    raw = read(led); check("the ledger is sealed on the disk", raw[:8] == b"HEMEWIN1" and b"remember me" not in raw and b"notes/keep" not in raw)
    size = len(unseal(led)); h.order("crash"); time.sleep(1); check("goes on after a kernel crash", h.p.poll() is None and u.IsWindowVisible(h.w)); picture(h.w, "real-crashed"); h.key(13); time.sleep(0.3); h.order("write notes/after.txt still here"); check("and still keeps things", has(b"still here"))
    cpu = lambda: (lambda t: (k.GetProcessTimes(o, *[C.byref(v) for v in t]), sum((v.dwHighDateTime << 32 | v.dwLowDateTime) for v in t[2:]) / 1e7)[1])([W.FILETIME() for _ in range(4)]); o = P(k.OpenProcess(0x1000, False, h.pid)); time.sleep(1); was = cpu(); time.sleep(4); used = cpu() - was; check(f"rests when nothing moves ({used / 4 * 100:.1f}% of a core)", used < 0.6)
    u.ShowWindow(h.w, 6); time.sleep(0.6); was = cpu(); time.sleep(3); used = cpu() - was; check(f"and minimised ({used / 3 * 100:.1f}%)", used < 0.4); u.ShowWindow(h.w, 9); time.sleep(0.5)
    check("closes cleanly", h.end() == 0); h = Heme(exe=REAL, ledger=led); h.key(13); time.sleep(0.4); h.order("cat notes/keep.txt"); time.sleep(0.6); picture(h.w, "real-again"); check("remembers after a restart", b"remember me" in unseal(led) and b"still here" in unseal(led))
    h.order("write notes/third.txt before the kill"); has(b"before the kill"); h.kill(); h = Heme(exe=REAL, ledger=led); check("starts after being killed", h.w and b"before the kill" in unseal(led) and until(lambda: u.IsWindowVisible(h.w)))
    r = W.RECT(); whole = lambda: u.GetWindowRect(h.w, C.byref(r)) and (r.left, r.top, r.right, r.bottom) == (0, 0, u.GetSystemMetrics(0), u.GetSystemMetrics(1))
    u.SendMessageW(h.w, 0x104, 13, 1 << 29); until(whole, 6); time.sleep(0.3); check("Alt+Enter takes the whole screen", whole(), (r.left, r.top, r.right, r.bottom)); picture(None, "real-full"); u.SendMessageW(h.w, 0x100, 0x7A, 1); time.sleep(0.4); u.GetWindowRect(h.w, C.byref(r)); check("F11 gives it back", (r.right, r.bottom) != (u.GetSystemMetrics(0), u.GetSystemMetrics(1)))
    h.key(13); time.sleep(0.4); h.order("off"); check("switching off ends it", h.wait() == 0)

# --- the body alone ---
def start():
    h = Heme("--hub", "192.0.2.7:4000"); out = h.lines(); check("the kernel gets its seed, zone and hub, in order", re.findall(r"^(boot|seed|zone|hub|load)\b", out, re.M) == ["boot", "seed", "zone", "hub", "load"], out)
    zone = -(time.altzone if time.localtime().tm_isdst else time.timezone) // 60; check("the zone in minutes", f"\nzone {zone + 1440}\n" in out, out); wall = int(re.search(r"wall=(\d+)", out)[1]); check("the clock is local time", abs(wall - (time.time() + zone * 60) * 1000) < 60000, (wall, zone))
    powers = int(re.search(r"powers=(\d+)", out)[1]); print("     powers", powers); check("web, hands and a browser are there", powers & 8210 == 8210, powers)
    h.order("trap"); h.log(r"^load ", 2); seeds = h.log(r"^seed size=32 sum=(\d+)", 2); check("a restarted kernel gets a new seed", len(seeds) == 2 and seeds[0] != seeds[1], h.seen); check("time never goes back", "WENT BACK" not in h.lines())
    second = Heme(ledger=h.path, wait=False); check("a second start with this ledger leaves at once", second.wait() == 0); u.ShowWindow(h.w, 6); time.sleep(0.2); second = Heme(ledger=h.path, wait=False); second.wait(); check("and shows the first", until(lambda: not u.IsIconic(h.w)))
    for i in range(6): h.order("trap"); h.log(r"^load ", i + 3, 1)
    said = h.answer(True, 5); check("a kernel that keeps crashing ends with a message", said and "keeps crashing" in said and h.wait() == 3, said)
    odd = f"{d}\\odd"; open(odd, "wb").write(b"HEMEWIN1" + b"not for this user"); h = Heme(ledger=odd, wait=False); said = h.answer(True); check("a ledger that can't be opened is left alone", said and "can't be opened" in said and h.wait() == 4 and open(odd, "rb").read() == b"HEMEWIN1not for this user", said)
    plain = f"{d}\\plain"; open(plain, "wb").write(b"from another body\n"); h = Heme(ledger=plain); check("a plain ledger is read, and sealed", until(lambda: read(plain)[:8] == b"HEMEWIN1") and h.lines().startswith("from another body")); h.end()
    h = Heme("--no-net", "--no-hands"); check("--no-net and --no-hands", not int(re.search(r"powers=(\d+)", h.lines())[1]) & 18); h.order("get http://127.0.0.1:1/"); check("without the net a request is answered at once", h.log(r"^net 1 0 .*may not read the web"), h.seen); check("no hands", h.do("lock_screen")[0] == 0 and h.job("offers") == (1, "")); check("Windows ending the session saves and quits", (u.SendMessageW(h.w, 0x11, 0, 0), u.PostMessageW(h.w, 0x16, 1, 0), h.wait())[2] == 0)

def keys():
    h = Heme(); w = h.w; had = [len(h.lines())]
    def after(last, t=4):
        until(lambda: re.search(last, h.lines()[had[0]:], re.M), t); time.sleep(0.1); out = h.lines()[had[0]:]; had[0] = len(h.lines()); return re.findall(r"^(?:key|pointer) .*$", out, re.M)
    if check("comes to the front", front(w), lambda: (title(u.GetForegroundWindow()), w)):
        after("^nothing", 0.3)
        press("aé€😀z"); got = after(r"^key 122 "); check("Unicode text, also beyond 16 bits", got == [f"key {ord(c)} 0" for c in "aé€😀z"], got)
        press(0x26); press(0x70); press(0x11, 0x41); press(0x10, 9); press(0x2E); press(8); press(27); got = after(r"^key 27 "); check("named keys and Ctrl", got == ["key 65537 0", "key 65569 0", "key 97 2", "key 9 1", "key 65545 0", "key 8 0", "key 27 0"], got)
        press(0x12, 0x58); press(0x12, 0x10, 0x58); press(0x12, 0x20); press(0x12); press(0x51); got = after(r"^key 113 "); check("Alt reaches the kernel and opens no menu", got == ["key 120 4", "key 120 5", "key 32 4", "key 113 0"], got)
        clipboard("a\tb\r\nc\x1b[31m\u00e9😀\r\n"); press(0x11, 0x56); press(0x51); got = after(r"^key 113 "); check("pasted text is only text", got == [f"key {ord(c)} 0" for c in "a  b\rc[31mé😀q"], got)
        h.key(13); h.order("open copy:Take%20this%3A%20https%3A%2F%2Fa.example%2F%23%C3%A9"); time.sleep(0.4); after("^nothing", 0.3); press(0x11, 0x56); press(0x51); got = after(r"^key 113 "); check("a text Heme gives away can be pasted", got == [f"key {ord(c)} 0" for c in "Take this: https://a.example/#éq"], got); h.key(13)
        after("^nothing", 0.3)
        press(0x78); got = after(r"^key 65609 "); u.PostMessageW(w, 0x100, 0x78, 0); u.PostMessageW(w, 0x100, 0x78, 1 << 30); u.PostMessageW(w, 8, 0, 0); u.PostMessageW(w, 0x101, 0x78, 0); u.PostMessageW(w, 0x102, 0x71, 0); got += after(r"^key 113 ")
        check("F9 is held to talk, and ends when let go or when the window loses the keys", got == ["key 65577 0", "key 65609 0"] * 2 + ["key 113 0"], got)
        dead(h, after)
    def at(x, y): return (y * 20 + 7) << 16 | (x * 10 + 3)
    r = W.RECT(); u.GetClientRect(w, C.byref(r)); left, top = r.right % 10 // 2, r.bottom % 20 // 2; at = lambda x, y: (top + y * 20 + 7) << 16 | (left + x * 10 + 3); scale = max(1, (u.GetDpiForWindow(w) + 48) // 96); print("     scale", scale)
    if scale == 1:
        for m, p in [(0x201, (4, 6)), (0x200, (4, 6)), (0x200, (5, 6)), (0x200, (7, 8)), (0x202, (7, 8)), (0x200, (9, 9))]: u.PostMessageW(w, m, 1 if m != 0x202 else 0, at(*p))
        got = after(r"^pointer 10 "); check("a drag is down, moves, up, and is a mouse", got == ["pointer 8 4 6", "pointer 9 5 6", "pointer 9 7 8", "pointer 10 7 8"], got)
        u.PostMessageW(w, 0x204, 2, at(3, 2)); got = after(r"^pointer 12 "); check("the right button asks for the menu", got == ["pointer 12 3 2"], got)
        for v in (120, -60, -60): u.PostMessageW(w, 0x20A, (v & 0xFFFF) << 16, 0)
        got = after(r"^key 65544 "); check("the wheel turns pages", got == ["key 65543 0", "key 65544 0"], got)
        if not WINE: touch(w, at, after)
    n = len(h.log(r"^resize ")); u.SetWindowPos(w, None, 0, 0, 700, 500, 6); got = until(lambda: re.findall(r"^resize cols=(\d+) rows=(\d+)", h.lines(), re.M)[n:]); u.GetClientRect(w, C.byref(r)); check("follows the window's size", got and tuple(map(int, got[-1])) == (r.right // (10 * scale), r.bottom // (20 * scale)), (got, r.right, r.bottom))
    h.key(13); n = len(h.log(r"^resize ")); h.order("letters 2"); got = until(lambda: re.findall(r"^resize cols=(\d+) rows=(\d+)", h.lines(), re.M)[n:]); s = 15 * scale; check("larger letters when asked", got and tuple(map(int, got[-1])) == (r.right // s, r.bottom // (2 * s)), (got, r.right, r.bottom))
    check("leaves cleanly", h.end() == 0)
def dead(h, after):
    """A German layout, where ´ waits for the next letter."""
    l = sig(u.LoadKeyboardLayoutW, P, C.c_wchar_p, W.UINT)("00000407", 1); u.PostMessageW(h.w, 0x50, 0, l or 0); time.sleep(0.5); active = sig(u.GetKeyboardLayout, P, W.DWORD)(u.GetWindowThreadProcessId(h.w, None))
    if WINE or not l or (active or 0) & 0xFFFF != 0x407: print("     no German layout here: dead keys not tried"); return
    press(0xDD); press(0x45); press(0x51); got = after(r"^key 113 "); check("a dead key joins its letter", got == ["key 233 0", "key 113 0"], got)
    press(0xA5, 0x51); press(0x51); got = after(r"^key 113 "); check("AltGr makes a character", got == ["key 64 0", "key 113 0"], got); u.PostMessageW(h.w, 0x50, 0, sig(u.LoadKeyboardLayoutW, P, C.c_wchar_p, W.UINT)("00000409", 1) or 0)
def touch(w, at, after):
    class Info(C.Structure): _fields_ = [("type", W.DWORD), ("id", W.DWORD), ("frame", W.DWORD), ("flags", W.DWORD), ("device", P), ("window", P), ("where", W.POINT), ("rest", W.POINT * 3), ("time", W.DWORD), ("history", W.DWORD), ("data", C.c_int), ("keys", W.DWORD), ("count", C.c_ulonglong), ("button", C.c_int), ("pad", C.c_int), ("tflags", W.DWORD), ("mask", W.DWORD), ("area", W.RECT), ("raw", W.RECT), ("orient", W.DWORD), ("pressure", W.DWORD)]
    if not u.InitializeTouchInjection(1, 3): print("     no touch here"); return
    if not front(w): print("     not in front: touch not tried"); return
    def finger(flags, x, y):
        v = at(x, y); p = W.POINT(v & 0xFFFF, v >> 16); u.ClientToScreen(w, C.byref(p)); i = Info(type=2, id=0, flags=flags, where=p, mask=7, orient=90, pressure=32000); i.area = W.RECT(p.x - 2, p.y - 2, p.x + 2, p.y + 2); return u.InjectTouchInput(1, C.byref(i))
    good = [finger(0x10006, 3, 4), time.sleep(0.05), finger(0x20006, 6, 4), time.sleep(0.05), finger(0x40000, 6, 4)][::2]; got = after(r"^pointer 2 "); check("a finger", got == ["pointer 0 3 4", "pointer 1 6 4", "pointer 2 6 4"], (good, C.get_last_error(), got))

def link():
    hub = Hub(); h = Heme(); h.order(f"dial 127.0.0.1:{hub.port}"); check("dials the hub over the raw pipe", h.log(r"^linked 1") and hub.opened == 1, h.seen); check("the first frame is the kernel's", until(lambda: hub.frames[:1] == [b"HEME1" + b"r" * 32]), hub.frames[:2])
    h.order("send hello hub"); check("frames go out", until(lambda: b"hello hub" in hub.frames), hub.frames[-2:]); hub.send(b"hello body"); check("frames come in", h.log(r"^in size=10 .* hello body$"), h.seen); hub.split(b"in single bytes"); check("a frame in single bytes", h.log(r"^in size=15 .* in single bytes$"), h.seen)
    hub.send(pattern(65536)); check("the largest frame comes in whole", h.log(r"^in size=65536 sum=(\d+)") == [str(total(pattern(65536)))], h.seen); a0 = time.time(); h.order("burst 100 65536"); big = lambda: [f for f in hub.frames if len(f) == 65536]; until(lambda: len(big()) >= 100, 30); check(f"6 MB go out whole and in order ({time.time() - a0:.1f} s)", big() == [pattern(65536, n % 256) for n in range(100)], len(big()))
    hub.cut(); check("a cut is noticed and mended", h.log(r"^linked ([01])", 3) == ["1", "0", "1"], h.seen); h.order("trap"); check("a restarted kernel is connected again", h.log(r"^load .*crashed=1\n(?:.*\n)*?linked (1)"), h.seen); h.order("send after the crash"); check("and can speak", until(lambda: b"after the crash" in hub.frames), h.seen)
    n = len(h.log(r"^linked 0")); hub.raw(bytes([255, 255, 255, 127, 1, 2, 3])); check("a frame that is too long ends the connection", len(h.log(r"^linked 0", n + 1)) == n + 1 and "in size=2147483647" not in h.lines(), h.seen)
    until(lambda: h.lines().rfind("linked 1") > h.lines().rfind("linked 0")); n = len(h.log(r"^linked 0")); h.order("dial "); check("an empty address hangs up", len(h.log(r"^linked 0", n + 1)) == n + 1, h.seen); was = hub.opened; time.sleep(0.8); check("and stays so", hub.opened == was)
    h.order("dial nonsense"); check("says what is not an address", h.log(r"^note .*not HOST:PORT"), h.seen); h.order("dial no-such-host.invalid:80"); check("says that a name is not known", h.log(r"^note .*no-such-host.*knows that name", t=15), h.seen); h.order(f"dial 127.0.0.1:{hub.port}"); until(lambda: hub.opened > was); check("leaves cleanly while connected", h.end() == 0); hub.close()
def sealed():
    cert = os.environ.get("HEME_TEST_CERT")
    if not cert: print("     no certificate given: wss not tried"); return
    hub = Hub((cert, cert)); h = Heme(); h.order(f"dial https://localhost:{hub.port}"); check("a hub with a certificate, as WebSocket", h.log(r"^linked 1", t=15) and until(lambda: hub.frames[:1] == [b"HEME1" + b"r" * 32]), lambda: h.seen() + str((hub.frames[:1], hub.asked, getattr(hub, "error", 0))))
    check("nothing says who asks", hub.asked and not re.search(r"cookie|authorization", hub.asked[0], re.I), hub.asked); hub.send(b"hello body"); check("frames come in", h.log(r"^in size=10 .* hello body$"), h.seen); hub.send(pattern(65536)); check("the largest frame", h.log(r"^in size=65536 sum=(\d+)", t=10) == [str(total(pattern(65536)))], h.seen)
    h.order("burst 20 65536"); check("frames go out", until(lambda: [f for f in hub.frames if len(f) == 65536] == [pattern(65536, n) for n in range(20)], 20), len(hub.frames)); time.sleep(17); hub.send(b"after a while"); check("a quiet hub is kept", h.log(r"^in .* after a while$") and hub.opened == 1, h.seen); hub.cut(); check("a cut is mended", h.log(r"^linked ([01])", 3, 10) == ["1", "0", "1"], h.seen)
    h.order(f"dial https://127.0.0.1:{hub.port}"); check("a certificate for another name is refused", h.log(r"^note .*certificate", t=15), h.seen); check("leaves cleanly", h.end() == 0); hub.close()

def net():
    web = Web(); h = Heme(); go = lambda p: h.order(f"get {web.at}{p}"); go("/hello"); check("reads a page", h.log(r"^net 1 200 size=18 (.*)") == ['{"hello": "world"}'], h.seen); go("/teapot"); check("other answers keep their status", h.log(r"^net 2 418 size=15 short~and stout"), h.seen)
    go("/moved"); check("a redirect is refused", h.log(r"^net 3 0 .*not followed") and not any("after-redirect" in p for p, _ in web.asked), h.seen); go("/big"); check("a big answer is refused", h.log(r"^net 4 0 .*larger than 256 KB"), h.seen); go("/full"); check("256 KB is allowed", h.log(r"^net 5 200 size=262144 x"), h.seen)
    h.order("get http://127.0.0.1:1/"); check("a failure says why", h.log(r"^net 6 0 size=\d+ .*not possible to connect", t=12), h.seen); h.order("get file:///c:/windows/win.ini"); h.order("get http://a/ -o x"); h.order("get http://user:pw@127.0.0.1/"); check("only plain web addresses", len(h.log(r"^net [789] 0 .*(?:not a web address|user name)", 3)) == 3, h.seen)
    go("/login"); go("/basic"); check("a login is not answered", len(h.log(r"^net 1[01] 401", 2)) == 2 and len([1 for p, _ in web.asked if p in ("/login", "/basic")]) == 2, web.asked); go("/hello?x={a,b}&y=%41#secret"); check("the address goes as it is, without its #", h.log(r"^net 12 200") and web.asked[-1][0] == "/hello?x={a,b}&y=%41", web.asked[-1])
    check("no cookies, no names, no referrer", not any(n.lower() in ("cookie", "referer", "authorization", "user-agent") and v for _, q in web.asked for n, v in q.items()), web.asked[-1]); a0 = time.time(); go("/slow"); check("gives up after 15 seconds", h.log(r"^net 13 0 .*within 15 seconds", t=20) and 14 < time.time() - a0 < 18, (time.time() - a0, h.seen())); check("leaves cleanly", h.end() == 0); web.shutdown()

def jobs():
    py = f'"{sys.executable}" "{ME}" --helper '; h = Heme("--ears", py + "ears", "--voice", py + "voice", "--needs", py + "needs", "--hands", py[:-1], "--model", py + "model"); powers = int(re.search(r"powers=(\d+)", h.lines())[1]); check("helpers give their powers", powers & 13 == 13, powers)
    check("ears", h.job("ears", "RIFFxyz") == (1, "heard 7 " + hashlib.sha256(b"RIFFxyz").hexdigest()[:8] + "~"), h.seen); check("voice", h.job("voice", "Ann 1.2^hello") == (1, "RIFFAnn 1.2~hello"), h.seen); check("needs", h.job("needs")[1].startswith('{"id":"1"'), h.seen); s, t = h.job("offers"); check("the helper adds actions, but takes no names", s == 1 and "water_plants" in t and "a lie" not in t and t.count('"open_app"') == 1, t)
    s, t = h.do("water_plants", pot="a & b"); check("and does them", s == 1 and '"water_plants"' in t and "a & b" in t, t); check("an unknown job says so", h.job("dance")[0] == 0); h.order("ask something long"); check("a model answers", h.log(r"^reply SAY 14 bytes~DONE~"), h.seen); check("leaves cleanly", h.end() == 0)
    f = f"{d}\\slow.pid"; h = Heme("--ears", py + f'slow "{f}"'); alive = lambda: (lambda o: bool(o) and (k.WaitForSingleObject(o, 0) == 258, k.CloseHandle(o))[0])(k.OpenProcess(0x100000, False, int(open(f).read())))
    h.order("helper ears x"); until(lambda: os.path.exists(f) and open(f).read()); check("a helper runs", alive()); u.PostMessageW(h.w, 0x111, 2, 0); check("Stop ends it", until(lambda: not alive()) and h.log(r"^job 1 0")); check("and refuses more", h.do("volume", to="up") == (0, "Someone at the computer pressed Stop. Only they can allow it again."), h.seen); u.PostMessageW(h.w, 0x111, 2, 0)
    os.remove(f); h.order("helper ears x"); until(lambda: os.path.exists(f) and open(f).read()); h.kill(); check("a helper dies with Heme", until(lambda: not alive()))
    b = f"{d}\\x.bat"; open(b, "w").write("echo hi"); r = subprocess.run([FAKE, "--ears", f'"{b}"'], capture_output=True, text=True); check("batch files are not started", r.returncode == 2 and "no scripts" in r.stdout, r); r = subprocess.run([FAKE, "--model", "cmd.exe /c dir"], capture_output=True, text=True); check("nor the command prompt", r.returncode == 2, r)

def shortcut(path, exe, args):
    o = C.WinDLL("ole32"); guid = lambda t: (o.CLSIDFromString(C.c_wchar_p(t), C.byref(b := (C.c_byte * 16)())), b)[1]; o.CoInitialize(None); l, f = P(), P()
    call = lambda x, n, *args: C.WINFUNCTYPE(C.c_long, P, *[type(v) for v in args])(C.cast(C.cast(x, C.POINTER(P))[0], C.POINTER(P))[n])(x, *args)
    if o.CoCreateInstance(guid("{00021401-0000-0000-C000-000000000046}"), None, 1, guid("{000214F9-0000-0000-C000-000000000046}"), C.byref(l)): return False
    call(l, 20, C.c_wchar_p(exe)); call(l, 11, C.c_wchar_p(args)); call(l, 0, C.cast(guid("{0000010B-0000-0000-C000-000000000046}"), P), C.cast(C.byref(f), P)); call(f, 6, C.c_wchar_p(path), C.c_int(1)); return os.path.exists(path)
def typing(h, w, f):
    said = 'h\u00e9llo "w\u00f6rld" & %PATH% \U0001F600 \\"'; js = json.dumps({"id": 1, "name": "type_text", "args": {"text": said}}); r = h.job("do", js); same = lambda: until(lambda: open(f, "rb").read().decode() == said)
    # GitHub's machines have programs of their own that can take the keyboard for a moment. Only when not one letter came is it tried again, and said.
    if r == (1, "Typed.") and not same() and open(f, "rb").read() == b"": print("     nothing arrived; in front now:", title(u.GetForegroundWindow()), flush=True); front(w); time.sleep(1); r = h.job("do", js)
    check("type_text writes exactly that", r == (1, "Typed.") and same(), lambda: (r, open(f, "rb").read())); picture(None, "hands-typed")
    r = [h.do("press_keys", key="ctrl+a"), h.do("press_keys", key="delete")]; check("press_keys", [x[0] for x in r] == [1, 1] and until(lambda: open(f, "rb").read() == b""), r)
    for q in ("win+r", "alt+f4", "ctrl+alt+del", "ctrl"): r = h.do("press_keys", key=q); check(f"{q} is not on the list", r[0] == 0 and "not on the list" in r[1], r)
    r = h.do("type_text", text="a\nb"); check("no line ends", r[0] == 0 and "control characters" in r[1], r)
def hands():
    h = Heme(); s, t = h.job("offers"); offers = [json.loads(x) for x in t.replace("}~", "}\n").splitlines()]; print("    ", ", ".join(o["name"] + " " + o["risk"] for o in offers)); risk = {o["name"]: o["risk"] for o in offers}
    check("offers its actions", s == 1 and len(offers) == 12 and all(set(o) == {"name", "risk", "about", "args"} for o in offers) and "run_command" not in risk, t); check("what can do harm asks", all(risk[n] == "ask" for n in ("open_url", "open_file", "type_text", "press_keys")), risk)
    f = f"{d}\\typed"; shown = f"Heme test target {os.getpid()}"; link = os.path.join(os.environ["APPDATA"], "Microsoft\\Windows\\Start Menu\\Programs", shown + ".lnk"); os.makedirs(os.path.dirname(link), exist_ok=True)
    try:
        if check("a shortcut for the test", shortcut(link, sys.executable.replace("python.exe", "pythonw.exe"), f'"{ME}" --target "{shown}" "{f}"')): r = h.do("open_app", name=shown[:-1].upper()); check("open_app", r == (1, f"Opened {shown}."), r); check("the program is there", until(lambda: u.FindWindowW(None, shown), 10))
    finally:
        if not until(lambda: gone(link), 20): print("     the shortcut is still held by Windows")
    w = u.FindWindowW(None, shown); r = h.do("open_app", name="no such program 7"); check("an unknown program", r[0] == 0 and "no program of that name" in r[1], r); r = h.do("open_app", name="..\\..\\evil.exe"); check("a path is not a program", r[0] == 0, r); r = h.do("list_windows"); check("list_windows", r[0] == 1 and shown in r[1], r)
    if w:
        front(h.w); r = h.do("focus_window", title="test target"); check("focus_window", r[0] == 0 if WINE else r == (1, f"In front: {shown}") and u.GetForegroundWindow() == w, r)
        if u.GetForegroundWindow() != w: front(w)
        if WINE: r = h.do("type_text", text="x"); check("Wine calls every window an administrator's, so nothing is typed", r[0] == 0 and "administrator" in r[1], r)
        else: typing(h, w, f)
        front(h.w); r = h.do("type_text", text="y"); check("never types into Heme", r[0] == 0 and "Heme itself" in r[1], r); r = h.do("press_keys", key="enter"); check("nor presses its keys", r[0] == 0 and "Heme itself" in r[1], r); u.PostMessageW(w, 0x10, 0, 0)
    if not WINE and sh.IsUserAnAdmin():
        f2 = f"{d}\\high"; p = subprocess.Popen([sys.executable, ME, "--target", "High and mighty", f2]); w = until(lambda: u.FindWindowW(None, "High and mighty")); until(lambda: os.path.exists(f2)); front(w); r = h.do("type_text", text="dir"); check("never types into an administrator's window", r[0] == 0 and "administrator" in r[1] and open(f2, "rb").read() == b"", r); r = h.do("focus_window", title="High and mighty"); check("nor brings it to the front", r[0] == 0, r); p.kill()
        p = subprocess.Popen([sys.executable, ME, "--lower", "notepad.exe"], stdout=subprocess.PIPE); time.sleep(1); subprocess.run(["taskkill", "/f", "/im", "notepad.exe"], capture_output=True)
    for v, why in [("file:///c:/windows/win.ini", "Only http"), ("javascript:alert(1)", "Only http"), ('http://127.0.0.1/" --gpu-launcher="calc', "letters in it"), ("http://good@evil/", "user name"), ("ms-settings:", "Only http"), ("http://127.0.0.1/&calc|", "letters in it")]: r = h.do("open_url", address=v); check(f"open_url refuses {v[:24]}", r[0] == 0 and why in r[1], r)
    docs = C.create_unicode_buffer(300); sh.SHGetFolderPathW(None, 5, None, 0, docs); docs = docs.value; os.makedirs(docs, exist_ok=True); inside, tool = f"{docs}\\heme test {os.getpid()}.txt", f"{docs}\\heme test {os.getpid()}.exe"; [open(x, "w").write("x") for x in (inside, tool)]
    try:
        for v, why in [("..\\..\\..\\Windows\\win.ini", "no such file"), ("C:\\Windows\\win.ini", "no such file"), (os.path.basename(tool), "Files of that kind"), ("\\\\127.0.0.1\\c$\\x.txt", "Give the name"), (os.path.basename(inside) + "::$DATA", "not a file name"), ("//?/C:/Windows/win.ini", "not a file name"), ("//server/share/x.txt", "Give the name")]: r = h.do("open_file", file=v); check(f"open_file refuses {v[:28]}", r[0] == 0 and why in r[1], r)
        if not WINE:
            way = f"{docs}\\heme way {os.getpid()}"; subprocess.run(["cmd", "/c", "mklink", "/J", way, d], capture_output=True); open(f"{d}\\out.txt", "w").write("x"); r = h.do("open_file", file=os.path.basename(way) + "\\out.txt"); check("a way out of the folder is seen", r[0] == 0 and "no such file" in r[1] and os.path.exists(f"{way}\\out.txt"), r); os.rmdir(way)
        r = h.do("open_file", file=os.path.basename(inside)); check("open_file", r[0] == 1 and inside.lower() in r[1].lower(), r); time.sleep(1.5); picture(None, "hands-file"); subprocess.run(["taskkill", "/f", "/im", "notepad.exe"], capture_output=True)
    finally: [os.remove(x) for x in (inside, tool)]
    r = h.do("volume", to="30"); check("volume", r in ((1, "The volume is 30 percent."), (0, "This computer has no speaker to set.")), r); print("    ", r[1]); r = h.do("volume", to="101"); check("volume has an end", r[0] == 0 and "0 to 100" in r[1], r); r = h.do("media", **{"do": "next"}); check("media", r == (1, "Done."), r); r = h.do("media", **{"do": "eject"}); check("media knows four words", r[0] == 0, r); r = h.do("notify", text="Hello from the test"); check("notify", r == (1, "Shown."), r); time.sleep(1); picture(None, "hands-notify")
    for name, js, why in [("run_command is off", {"name": "run_command", "args": {"command": "calc"}}, "no action"), ("an unknown action", {"name": "format_disk", "args": {}}, "no action"), ("an unknown argument", {"name": "open_app", "args": {"name": "x", "run": "y"}}, "doesn't take"), ("a missing argument", {"name": "open_app", "args": {}}, "missing"), ("too much text", {"name": "notify", "args": {"text": "x" * 201}}, "too long"), ("a list for a text", {"name": "notify", "args": {"text": ["x"]}}, "can't be read")]: r = h.job("do", json.dumps(js)); check(f"refuses {name}", r[0] == 0 and why in r[1], r)
    for js in ("{", '{"name":"notify","args":{"text":"a"}', '{"name":"notify","name":"lock_screen","args":{}}', '{"name":"notify","args":{"text":"\\ud800"}}', "x" * 3000, '{"name":"notify","args":{"text":"a","text":"b"}}'): r = h.job("do", js); check(f"refuses {js[:40]}", r[0] == 0, r)
    if not WINE:
        web = Web(); r = h.do("open_url", address=web.at + "/opened?a=%22&b=1"); check("open_url", r[0] == 1, r); check("the browser asks for exactly that", until(lambda: [p for p, _ in web.asked if p.startswith("/opened")][:1] == ["/opened?a=%22&b=1"], 40), web.asked[:3]); time.sleep(2); picture(None, "hands-browser")
        knock = socket.socket(); knock.bind(("127.0.0.1", 0)); knock.listen(); knock.settimeout(40); h.order(f"open https://127.0.0.1:{knock.getsockname()[1]}/")
        try: came = knock.accept()[0]; came.close()
        except OSError: came = None
        check("what the kernel wants opened goes to the browser", came is not None); knock.close(); [subprocess.run(["taskkill", "/f", "/im", x], capture_output=True) for x in ("msedge.exe", "chrome.exe", "firefox.exe")]; web.shutdown()
    check("leaves cleanly", h.end() == 0)
    h = Heme("--allow-commands"); f = f"{d}\\args"; odd = ["a b", 'say "hi"', "back\\slash\\", 'end\\"', "& calc", "%PATH%", "$(x)", "", "^|<>", "\u00e9"]; line = subprocess.list2cmdline([sys.executable, ME, "--args", f, *odd]).replace("^", "\\u005e"); r = h.job("do", '{"name":"run_command","args":{"command":' + json.dumps(line).replace("\\\\u005e", "\\u005e") + "}}")
    check("run_command, when allowed", r == (1, "the arguments are written~"), r); check("hostile arguments arrive as they are", os.path.exists(f) and json.loads(open(f, encoding="utf-8").read()) == odd, lambda: open(f, encoding="utf-8").read()); s, t = h.job("offers"); check("and it asks", '"run_command","risk":"ask"' in t, t)
    r = h.do("run_command", command="cmd /c echo hi"); check("the command prompt is refused", r[0] == 0 and "command prompt" in r[1], r); check("leaves cleanly", h.end() == 0)
    if not WINE and sh.IsUserAnAdmin(): h = Heme(normal=False); r = h.do("lock_screen"); check("an administrator's Heme has no hands", r[0] == 0 and "administrator" in r[1] and not int(re.search(r"powers=(\d+)", h.lines())[1]) & 16, r); h.end()

def tray():
    h = Heme("--quiet", normal=False); time.sleep(0.5); check("--quiet shows no window", h.w and not u.IsWindowVisible(h.w) and not windows(h.pid, visible=True), [title(w) for w in windows(h.pid, visible=True)])
    class Who(C.Structure): _fields_ = [("size", W.DWORD), ("w", P), ("id", W.UINT), ("guid", C.c_byte * 16)]
    q, r = Who(C.sizeof(Who), h.w, 1), W.RECT(); there = lambda: sh.Shell_NotifyIconGetRect(C.byref(q), C.byref(r)) == 0
    if not WINE: check("but an icon in the tray", until(there), (r.left, r.top))
    h.do("volume", to="up"); time.sleep(0.4); u.PostMessageW(h.w, 0x8002, 0, 0x7B); m = until(lambda: windows(h.pid, "#32768", True)); check("its menu opens", m); time.sleep(0.4); picture(None, "tray-menu")
    if m: u.PostMessageW(m[0], 0x100, 27, 1); until(lambda: not windows(h.pid, "#32768", True))
    hub = Hub(); h.order(f"dial 127.0.0.1:{hub.port}"); check("the circle works without a window", h.log(r"^linked 1"), h.seen); h.order("send from the tray"); check("and frames flow", until(lambda: b"from the tray" in hub.frames)); u.PostMessageW(h.w, 0x111, 1, 0); check("Show opens the window", until(lambda: u.IsWindowVisible(h.w))); time.sleep(0.4); picture(h.w, "tray-shown"); u.PostMessageW(h.w, 0x10, 0, 0); check("closing it goes back to the tray", until(lambda: not u.IsWindowVisible(h.w)) and h.p.poll() is None)
    u.PostMessageW(h.w, 0x111, 3, 0); check("Quit ends it", h.wait() == 0); hub.close()
    if not WINE: check("and takes the icon away", until(lambda: not there()))

def links():
    import winreg
    click = (lambda l: subprocess.Popen(f'"{FAKE}" --link "{l}"')) if WINE else os.startfile # Wine knows no protocols of one user
    def command():
        try: return winreg.QueryValue(winreg.HKEY_CURRENT_USER, "Software\\Classes\\heme\\shell\\open\\command")
        except OSError: return None
    check("nothing is registered by itself", command() is None, command()); h = Heme("--links"); said = h.answer(False); check("--links asks", said and "heme:// invitations" in said, said); time.sleep(0.3); check("No changes nothing", command() is None); h.end(); h = Heme("--links"); h.answer(True); check("Yes registers this program", until(command) == f'"{FAKE}" --link "%1"', command()); h.end()
    home = os.path.join(os.environ["LOCALAPPDATA"], "Heme", "ledger"); check("the test leaves a real ledger alone", not os.path.exists(home) or os.environ.get("CI")); 
    try:
        click("heme://192.0.2.7:4000/#CODE123"); w = until(lambda: windows(name="Heme"), 15); check("a click on a link starts Heme", w)
        if w:
            q = W.DWORD(); u.GetWindowThreadProcessId(w[0], C.byref(q)); x = Heme.__new__(Heme); x.pid, x.w, x.path = q.value, w[0], home; said = x.answer(False); check("and asks", said and "192.0.2.7:4000" in said and "CODE123" not in said, said); time.sleep(0.4); check("No joins nothing", "\njoin" not in x.lines(), x.seen)
            click("heme://192.0.2.7:4000/#CODE123"); said = x.answer(True); check("a second click goes to the same Heme", said and len(windows(name="Heme")) == 1, said); check("Yes joins", x.log(r"^join (.*)") == ["http://192.0.2.7:4000/#CODE123"], x.seen); u.PostMessageW(x.w, 0x10, 0, 0); until(lambda: not windows(name="Heme"))
        shutil.rmtree(os.path.dirname(home), ignore_errors=True)
        for evil in ('heme://x/#a" --ledger "' + d + '\\evil" --allow-commands "', "heme:https://hub.example/#ok"):
            subprocess.Popen(f'"{FAKE}" --link "{evil}"'); w = until(lambda: windows(name="Heme"), 10); q = W.DWORD(); u.GetWindowThreadProcessId(w[0], C.byref(q)); x = Heme.__new__(Heme); x.pid, x.w, x.path = q.value, w[0], home
            if "evil" in evil: check("nothing in a link becomes an option", x.log(r"^note That is not an invitation") and not x.boxes() and not os.path.exists(f"{d}\\evil"), x.seen)
            else: said = x.answer(True); check("a link to a hub with a certificate", said and "hub.example?" in said and x.log(r"^join (.*)") == ["https://hub.example/#ok"], (said, x.seen()))
            u.PostMessageW(x.w, 0x10, 0, 0); until(lambda: not windows(name="Heme")); shutil.rmtree(os.path.dirname(home), ignore_errors=True)
    finally: h = Heme("--links"); h.answer(True); until(lambda: command() is None); check("the same place undoes it", command() is None); h.end(); shutil.rmtree(os.path.dirname(home), ignore_errors=True)
    h = Heme("--join", "http://h:1/#fromargs", wait=False); said = h.answer(True); check("--join asks too", said and "through h:1?" in said and h.log(r"^join http://h:1/#fromargs"), (said, h.seen())); h.w = windows(h.pid, "Heme")[0]; h.end()

def sound():
    h = Heme(); powers = int(re.search(r"powers=(\d+)", h.lines())[1]); print("     microphone", bool(powers & 32), "speaker", bool(powers & 64), "voice", bool(powers & 8))
    if powers & 32: h.order("listen 1"); n = h.log(r"^hear size=(\d+)", 5); check("sound comes in pieces of a tenth of a second", len(n) >= 5 and set(n) == {"3200"}, h.seen); check("the title says so", "listening" in title(h.w)); h.order("listen 0"); time.sleep(0.5); n = len(h.log(r"^hear")); time.sleep(0.7); check("and stops", len(h.log(r"^hear")) == n and title(h.w) == "Heme")
    else: h.order("listen 1"); time.sleep(0.3); check("no microphone, no sound", not re.search(r"^hear", h.lines(), re.M))
    a0 = time.time(); h.order("tone 1500"); time.sleep(0.5); h.order("z"); check("the screen goes on while sound plays", h.log(r"^key 122 "), h.seen)
    s, t = (0, "") if WINE else h.job("voice", "David 1.2^Hello & <b>welcome</b>.", 60)
    if WINE: print("     Wine's voice says nothing")
    elif powers & 8: size = re.search(r"^job \d+ 1 size=(\d+) .*RIFF.*WAVEfmt", h.lines(), re.M); check("Windows' own voice makes a WAV file", s == 1 and size and int(size[1]) > 15000, h.seen)
    else: check("without a voice it says so", s == 0 and "no helper program" in t, (s, t))
    check("leaves cleanly", h.end() == 0)

def reader():
    """What a screen reader sees: the things in the window, and what is read out."""
    ole, acc, aut = C.WinDLL("ole32"), C.WinDLL("oleacc"), C.WinDLL("oleaut32"); ole.CoInitializeEx(None, 2); sig(aut.SysFreeString, None, P)
    class Var(C.Structure): _fields_ = [("vt", C.c_ushort), ("pad", C.c_ushort * 3), ("n", C.c_longlong), ("more", C.c_longlong)]
    iid = (C.c_ubyte * 16)(*bytes.fromhex("e036 8761 3d3c cf11 810c 00aa 0038 9b71".replace(" ", "")))
    sig(acc.AccessibleObjectFromWindow, C.c_long, P, W.DWORD, P, P)
    h = Heme(); o = P(); r = acc.AccessibleObjectFromWindow(h.w, 0xFFFFFFFC, iid, C.byref(o))
    if not check("a screen reader gets an object", r == 0 and o.value, hex(r & 0xFFFFFFFF)): return h.end()
    def call(i, *args): return C.WINFUNCTYPE(C.c_long, P, *(t for t, _ in args))(C.cast(C.cast(o, C.POINTER(P))[0], C.POINTER(P))[i])(o, *(v for _, v in args))
    me = lambda i: (Var, Var(3, n=i)); out = lambda v: (P, C.addressof(v))
    def words(i, slot=10): s = P(); call(slot, me(i), out(s)); t = C.wstring_at(s.value) if s.value else ""; aut.SysFreeString(s); return t
    def value(i, slot): v = Var(); call(slot, me(i), out(v)); return v.n & 0xFFFFFFFF
    def count(): n = C.c_long(); call(8, out(n)); return n.value
    def place(i): x = [C.c_long() for _ in range(4)]; call(22, *(out(v) for v in x), me(i)); return tuple(v.value for v in x)
    until(lambda: count() > 1); all = [(words(i), value(i, 13)) for i in range(1, count())]
    check("each thing has its words and what it is", all == [("the box", 41), ("press me", 43), ("done already", 44), ("still to do", 44), ("write here", 42)], all)
    check("ticked or not", [value(i, 14) & 16 for i in (3, 4)] == [16, 0]); check("only what can be pressed says so", [words(i, 20) for i in (1, 2, 3, 5)] == ["", "Press", "Press", "Write here"], [words(i, 20) for i in (1, 2, 3, 5)])
    x, y, w, t = place(2); v = Var(); call(24, (C.c_long, x + w // 2), (C.c_long, y + t // 2), out(v)); check("a thing is found where it lies", w > 0 and v.n & 0xFFFFFFFF == 2, (x, y, w, t, v.n))
    call(25, me(2)); check("pressing it is a click in its middle", h.log(r"^pointer 0 7 4") and h.log(r"^pointer 2 7 4"), h.seen); check("words can't be pressed", call(25, me(1)) != 0)
    got = []; PROC = C.WINFUNCTYPE(None, P, W.DWORD, P, C.c_long, C.c_long, W.DWORD, W.DWORD); hear = PROC(lambda _, e, w, what, i, *__: got.append(i) if w == h.w else None)
    hook = sig(u.SetWinEventHook, P, W.DWORD, W.DWORD, P, PROC, W.DWORD, W.DWORD, W.DWORD)(2, 2, None, hear, h.pid, 0, 0); m = W.MSG()
    h.order("say the tea is ready"); until(lambda: (u.PeekMessageW(C.byref(m), None, 0, 0, 1), got)[1]); sig(u.UnhookWinEvent, W.BOOL, P)(hook)
    check("what is new is read out", got and "the tea is ready" in words(got[-1]) and value(got[-1], 13) == 8, (got, got and words(got[-1])))
    C.WINFUNCTYPE(C.c_ulong, P)(C.cast(C.cast(o, C.POINTER(P))[0], C.POINTER(P))[2])(o); check("leaves cleanly", h.end() == 0)

# A new test machine may still be asking about privacy, over the whole screen and before there is a desktop.
for _ in range(12):
    if title(u.GetForegroundWindow()) != "Microsoft account": break
    print("answering the first questions of this Windows"); press(13); time.sleep(4)
if not WINE: until(lambda: windows(name="Shell_TrayWnd"), 120)
# The first sign-in opens the Start menu, sometimes a while after the taskbar is there.
calm = 0
for _ in range(0 if WINE else 30):
    if title(u.GetForegroundWindow()) in ("Search", "Start"): print("closing the Start menu"); press(27); calm = 0
    calm += 1; time.sleep(1)
    if calm > 5: break
print("in front:", title(u.GetForegroundWindow()), "| tray:", windows(name="Shell_TrayWnd")); picture(None, "before")
for f in (real, start, keys, reader, link, sealed, net, jobs, hands, tray, links, sound):
    if only and f.__name__ not in only: continue
    print(f"--- {f.__name__}", flush=True)
    try: f()
    except Exception: check(f.__name__ + " ran to its end", False, traceback.format_exc())
    for w in windows(name="Heme"): q = W.DWORD(); u.GetWindowThreadProcessId(w, C.byref(q)); o = k.OpenProcess(1, False, q.value); k.TerminateProcess(o, 9); k.CloseHandle(o)
shutil.rmtree(d, ignore_errors=True); print(f"{done} checks, failed: {len(bad)}", *bad, sep="\n  "); sys.exit(bool(bad))
