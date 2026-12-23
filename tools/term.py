"""A terminal with Heme in it, for tests: what a program draws, as text."""
import fcntl, os, pty, re, select, struct, subprocess, termios, time, unicodedata

class Term:
    def __init__(s, *args, exe, env={}, cols=120, rows=36, keep=()):
        s.cols, s.rows = cols, rows; s.grid = [[" "] * cols for _ in range(rows)]; s.x = s.y = 0; s.raw = b""; s.rest = b""
        s.fd, tty = pty.openpty(); fcntl.ioctl(tty, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))
        s.before = termios.tcgetattr(tty); s.tty = tty; s.args = args
        s.p = subprocess.Popen([exe, *args], stdin=tty, stdout=tty, stderr=tty, start_new_session=True, preexec_fn=lambda: fcntl.ioctl(0, termios.TIOCSCTTY, 0), env={**{k: v for k, v in os.environ.items() if k not in keep}, **env})
    def pump(s, t=0.05):
        end = time.time() + t
        while (left := end - time.time()) > 0:
            if not select.select([s.fd], [], [], left)[0]: break
            try: data = os.read(s.fd, 1 << 16)
            except OSError: break
            s.raw += data; s.draw(s.rest + data)
        return s
    def draw(s, data):
        cut = data.rfind(b"\x1b"); s.rest = b""
        if cut >= 0 and not re.match(rb"\x1b\[[?<0-9;]*[A-Za-z]", data[cut:]): data, s.rest = data[:cut], data[cut:]
        for k in re.findall(r"\x1b\[[?<0-9;]*[A-Za-z]|[^\x1b]", data.decode("utf-8", "replace")):
            if k[0] == "\x1b":
                if k[-1] == "H" and ";" in k: s.y, s.x = (int(v) - 1 for v in k[2:-1].split(";"))
            elif s.y >= s.rows or s.x >= s.cols: pass
            elif unicodedata.combining(k): s.grid[s.y][max(0, s.x - 1)] += k
            else:
                s.grid[s.y][s.x] = k; s.x += 1
                if unicodedata.east_asian_width(k) in "WF" and s.x < s.cols: s.grid[s.y][s.x] = ""; s.x += 1
    def until(s, f, t=5):
        end = time.time() + t
        while not (r := f()) and time.time() < end and s.p.poll() is None: s.pump()
        return r or f()
    def send(s, text, t=0.05): os.write(s.fd, text if isinstance(text, bytes) else text.encode()); return s.pump(t)
    def text(s): return "\n".join("".join(r) for r in s.grid)
    def shows(s, *what, times=1, t=5): return s.until(lambda: all(s.text().count(w) >= times for w in what), t)
    def wait(s, t=3):
        s.until(lambda: s.p.poll() is not None, t); code = s.p.poll()
        if code is None: s.p.kill(); s.p.wait()
        return s.pump(0.05) and code
    def close(s): os.close(s.fd); os.close(s.tty)
    def restored(s):
        off = s.raw[s.raw.rfind(b"\x1b[?1049h"):]
        return termios.tcgetattr(s.tty) == s.before and all(m in off for m in (b"\x1b[?1049l", b"\x1b[?25h", b"\x1b[?1002l", b"\x1b[?1006l", b"\x1b[?2004l", b"\x1b[8h"))

def unseal(path, key=None):
    """What a sealed ledger holds, opened the way core/border_seal.blood does it."""
    import hmac, hashlib
    from cryptography.hazmat.primitives.ciphers.aead import ChaCha20Poly1305
    raw = open(path, "rb").read(); key = key or open(path + ".key", "rb").read()
    assert raw[:8] == b"HEMESEAL" and raw[8] == 1, raw[:10]
    lock = hmac.new(b"heme ledger 1", key + raw[:42], hashlib.sha256).digest()
    return ChaCha20Poly1305(lock).decrypt(bytes(12), raw[42:], raw[:42])
