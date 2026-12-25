#!/usr/bin/env python3
"""Boots the Linux images in QEMU and uses them as a person would.
linux_vm_test.py NAME [OUTDIR]    NAME: bios, uefi, simple, phone, turned, guest, locked, update, wifi, power, stick, install, strange, sound, arm64 or pi
arm64 and pi start themselves again in the build container, which has QEMU for ARM; the others use KVM.
Every machine works on a copy of the image, so the image stays as it was made. guest is heme-init on an ordinary
Alpine, started by linux/openrc/heme; `linux/guest-root.sh` makes that system. What the screens say
is not checked, since that changes; the pictures land in OUTDIR to be looked at."""
import base64, hashlib, json, os, re, shutil, socket, ssl, struct, subprocess, sys, tempfile, threading, time, zlib
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
KEYS = {" ": "spc", "\n": "ret", ".": "dot", "/": "slash", "-": "minus", ",": "comma"}

class Hub:
    """A small hub with raw framing: it reads the hello, keeps every frame and sends each later one back."""
    def __init__(s):
        s.frames = []; s.hello = b""; s.sock = socket.create_server(("127.0.0.1", 0)); s.port = s.sock.getsockname()[1]
        threading.Thread(target=s.serve, daemon=True).start()
    def serve(s):
        while True:
            c, _ = s.sock.accept(); threading.Thread(target=s.talk, args=(c,), daemon=True).start()
    def talk(s, c):
        f = c.makefile("rb"); s.hello = f.read(6)
        while len(head := f.read(4)) == 4:
            body = f.read(struct.unpack("<I", head)[0]); s.frames.append(body)
            if len(s.frames) > 1: c.sendall(struct.pack("<I", len(body) + 5) + b"echo " + body)

def picture(path):
    """Width, height and rows of RGB from a PNG as QEMU writes it."""
    raw = open(path, "rb").read(); at, data = 8, b""
    while at < len(raw):
        n, kind = struct.unpack(">I4s", raw[at:at + 8]); body = raw[at + 8:at + 8 + n]; at += n + 12
        if kind == b"IHDR": w, h, depth, color = struct.unpack(">IIBB", body[:10])
        elif kind == b"IDAT": data += body
    assert depth == 8 and color in (2, 6); b = 3 if color == 2 else 4
    data = zlib.decompress(data); rows, last = [], bytearray(w * b)
    for y in range(h):
        kind = data[y * (w * b + 1)]; row = bytearray(data[y * (w * b + 1) + 1:(y + 1) * (w * b + 1)])
        if kind == 1:
            for i in range(b, len(row)): row[i] = (row[i] + row[i - b]) & 255
        elif kind == 2:
            for i in range(len(row)): row[i] = (row[i] + last[i]) & 255
        elif kind == 3:
            for i in range(len(row)): row[i] = (row[i] + ((row[i - b] if i >= b else 0) + last[i]) // 2) & 255
        elif kind == 4:
            for i in range(len(row)):
                l, u, c = row[i - b] if i >= b else 0, last[i], last[i - b] if i >= b else 0; p = l + u - c
                pa, pb, pc = abs(p - l), abs(p - u), abs(p - c)
                row[i] = (row[i] + (l if pa <= pb and pa <= pc else u if pb <= pc else c)) & 255
        rows.append(row); last = row
    return w, h, b, rows
def without_node(path, name):
    """Blanks a node of a device tree. On a Pi the first serial port belongs to Bluetooth until then."""
    d = bytearray(open(path, "rb").read()); at = d.index(b"\0\0\0\1" + name + b"\0", struct.unpack(">I", d[8:12])[0]); deep, end = 0, at
    while True:
        token = struct.unpack(">I", d[end:end + 4])[0]; end += 4
        if token == 1: deep += 1; end = d.index(b"\0", end) + 4 & ~3
        elif token == 2: deep -= 1
        elif token == 3: end += 8 + struct.unpack(">I", d[end:end + 4])[0] + 3 & ~3
        if deep == 0: break
    d[at:end] = b"\0\0\0\4" * ((end - at) // 4); open(path, "wb").write(d)
def colors(p, y0=0.0, y1=1.0):
    w, h, b, rows = p; return len({bytes(r[x * b:x * b + 3]) for r in rows[int(h * y0):int(h * y1)] for x in range(0, w)})
def changed(p, q, y0=0.0, y1=1.0):
    """How much of a band of the picture is different."""
    w, h, b, rows = p
    if (w, h) != q[:2]: return 1.0
    a, z = int(h * y0), int(h * y1); n = sum(1 for y in range(a, z, 2) for x in range(0, w, 2) if rows[y][x * b:x * b + 3] != q[3][y][x * b:x * b + 3])
    return n / max(1, len(range(a, z, 2)) * len(range(0, w, 2)))

def own(path):
    """A disk for a virtual machine: only an image file under out/, never a device of this computer."""
    real = os.path.realpath(path)
    if not real.startswith(os.path.join(os.path.realpath(ROOT), "out") + os.sep) or not os.path.isfile(real) or real.startswith("/dev"):
        raise SystemExit(f"refused: {path} is not an image file under out/")
    return real

class Machine:
    def __init__(s, name, out, extra="", size=(1280, 800), touch=True, disk=None, usb=True):
        s.usb = usb; s.name, s.out, s.size, s.slow = name, out, size, name in ("arm64", "pi"); s.tmp = tempfile.mkdtemp(prefix="vm-", dir=out); s.seen = 0; s.p = None; s.reason = "?"
        s.drives = None  # [(file, how)] in place of the one disk: how is "virtio", "usb" (a stick) or "sata MODEL", with " late" when not started from
        s.arm = s.slow; image = disk or os.path.join(ROOT, "out", "heme-linux-arm64.img" if s.arm else "heme-linux-pc.img")
        s.disk = f"{s.tmp}/disk.img"; subprocess.run(["cp", "--sparse=always", image, s.disk], check=True)
        if name == "pi": os.truncate(s.disk, 256 << 20)  # an SD card's size is a power of two here
        s.log = f"{out}/{name}.log"; open(s.log, "w").close(); s.touch = touch; s.extra = extra; s.more = []  # more for QEMU
        if extra and name != "pi": s.options(extra)
    def fat(s, *args): return subprocess.run([args[0], "-i", s.disk + "@@1M", *args[1:]], check=True, capture_output=True).stdout
    def options(s, extra):
        conf = s.fat("mtype", "::/limine.conf").decode(); conf = re.sub(r"(cmdline: .*)", lambda m: f"{m[1]} {extra}", conf)
        open(f"{s.tmp}/limine.conf", "w").write(conf); s.fat("mcopy", "-o", f"{s.tmp}/limine.conf", "::/limine.conf")
    def setting(s, name, text): open(f"{s.tmp}/setting", "w").write(text); s.fat("mcopy", "-o", f"{s.tmp}/setting", f"::/heme/{name}")
    def start(s):
        w, h = s.size; q = os.path.relpath(f"{s.tmp}/qmp"); begun = os.path.exists(f"{s.tmp}/vars")
        net = ["-netdev", "user,id=n", "-device", "virtio-net-pci,netdev=n,romfile="]
        def flash(code, vars_):
            if not begun: shutil.copy(vars_, f"{s.tmp}/vars")
            return ["-drive", f"if=pflash,format=raw,readonly=on,file={code}", "-drive", f"if=pflash,format=raw,file={s.tmp}/vars"]
        block = ["-drive", f"if=none,id=d,format=raw,file={own(s.disk)}", "-device", "virtio-blk-pci,drive=d"]
        if s.drives is not None:
            block = []
            for i, (f, how, *more) in enumerate(s.drives):
                block += ["-drive", f"if=none,id=d{i},format=raw,file={own(f)}" + "".join("," + x for x in more)]
                late = how.endswith(" late"); order = "" if late else f",bootindex={i + 1}"  # " late": the firmware doesn't start from it
                if how.startswith("usb"): block += ["-device", f"usb-storage,drive=d{i},id=dev{i},removable=on{order}"]
                elif how.startswith("sata"): block += ["-device", f"ide-hd,drive=d{i},id=dev{i},bus=ide.{i}{order},model={how[5:] or 'QEMU HARDDISK'},serial=T{i}"]
                elif late: block += ["-device", f"pcie-root-port,id=port{i},chassis={i + 1}", "-device", f"virtio-blk-pci,drive=d{i},id=dev{i},bus=port{i}"]  # one that can be pulled out
                else: block += ["-device", f"virtio-blk-pci,drive=d{i},id=dev{i}{order}"]
            if any(d[1].startswith("usb") for d in s.drives) and not s.usb: block = ["-device", "qemu-xhci"] + block
        if s.name == "pi":
            boot = f"{s.tmp}/pi"; os.makedirs(boot, exist_ok=True); s.fat("mcopy", "-n", "-o", "::/pi/vmlinuz", "::/pi/initramfs", "::/pi/bcm2710-rpi-3-b.dtb", boot)
            without_node(f"{boot}/bcm2710-rpi-3-b.dtb", b"bluetooth")
            cmd = ["qemu-system-aarch64", "-M", "raspi3b", "-kernel", f"{boot}/vmlinuz", "-initrd", f"{boot}/initramfs", "-dtb", f"{boot}/bcm2710-rpi-3-b.dtb",
                   "-append", f"console=tty1 loglevel=3 vt.global_cursor_default=0 {s.extra}", "-drive", f"if=sd,format=raw,file={s.disk}", "-device", "usb-kbd", "-device", "usb-tablet"]
            net = ["-netdev", "user,id=n", "-device", "usb-net,netdev=n"]
        elif s.arm:
            cmd = ["qemu-system-aarch64", "-M", "virt", "-cpu", "cortex-a72", "-smp", "4", "-accel", "tcg,thread=multi", "-m", "1024", "-device", f"virtio-gpu-pci,id=gpu,xres={w},yres={h}", "-device", "virtio-keyboard-pci", "-device", "virtio-tablet-pci"]
            cmd += flash("/usr/share/AAVMF/AAVMF_CODE.no-secboot.fd", "/usr/share/AAVMF/AAVMF_VARS.fd") + block
        else:
            cmd = ["qemu-system-x86_64", "-M", "q35", "-enable-kvm", "-cpu", "host", "-smp", "2", "-m", "512"]
            cmd += ["-device", f"virtio-vga,id=gpu,edid=off,xres={w},yres={h}"] if s.name in ("phone", "turned") else ["-vga", "std"]
            cmd += ["-device", "qemu-xhci", "-device", "usb-tablet"] if s.usb and s.name not in ("phone", "turned") else []
            if s.name == "guest": cmd += ["-kernel", f"{ROOT}/out/linux/pc-image/fat/heme/vmlinuz", "-initrd", f"{ROOT}/out/linux/guest.zst", "-append", "console=tty0 console=ttyS0 quiet"]
            elif s.name != "bios": cmd += flash("/usr/share/OVMF/OVMF_CODE_4M.fd", "/usr/share/OVMF/OVMF_VARS_4M.fd")
            cmd += block
        if s.touch: cmd += ["-device", "virtio-multitouch-pci,id=touch"]
        cmd += s.more
        s.begun = time.time()
        s.p = subprocess.Popen(cmd + net + ["-display", "none", "-serial", f"file:{s.log}", "-qmp", f"unix:{q},server,wait=off", "-no-reboot"], stderr=open(f"{s.out}/{s.name}.err", "w"))
        for _ in range(200):
            try: c = socket.socket(socket.AF_UNIX); c.connect(q); break
            except OSError: time.sleep(0.05)
        s.f = c.makefile("rw"); s.f.readline(); s.ask("qmp_capabilities"); s.seen = 0
    def ask(s, what, **a):
        s.f.write(json.dumps({"execute": what, "arguments": a}) + "\n"); s.f.flush()
        while True:
            r = json.loads(s.f.readline())
            if r.get("event") == "SHUTDOWN": s.reason = r["data"].get("reason", "?")
            if "return" in r or "error" in r: return r
    def text(s): return open(s.log, errors="replace").read()
    def wait(s, what, limit=60):
        """Waits for a line that the body writes to the serial port, after the last one waited for."""
        end = time.time() + limit * (4 if s.slow else 1)
        while time.time() < end:
            m = re.compile(what).search(s.text(), s.seen)
            if m: s.seen = m.end(); return m
            if s.p.poll() is not None: break
            time.sleep(0.05)
        return re.compile(what).search(s.text(), s.seen)
    def press(s, *keys):
        s.ask("send-key", keys=[{"type": "qcode", "data": k} for k in keys], **{"hold-time": 30 if s.slow else 12}); time.sleep(0.12 if s.slow else 0.035)
    def type(s, line):
        for c in line: s.press(KEYS.get(c, c))
    def at(s, x, y): return [{"type": "abs", "data": {"axis": a, "value": int(v * 32767)}} for a, v in (("x", x), ("y", y))]
    def click(s, x, y):
        s.ask("input-send-event", events=s.at(x, y)); time.sleep(0.1)
        for down in (True, False): s.ask("input-send-event", events=[{"type": "btn", "data": {"button": "left", "down": down}}]); time.sleep(0.1)
    def finger(s, kind, x=0, y=0):
        """One finger on the virtio touchscreen, whose driver speaks protocol B."""
        def one(t, axis=None, v=0): return {"type": "mtt", "data": {"type": t, "slot": 0, "tracking-id": 0 if t != "end" else -1, "axis": axis or "x", "value": int(v * 32767)}}
        e = [one("end")] if kind == "up" else [one("begin" if kind == "down" else "update"), one("data", "x", x), one("data", "y", y)]
        r = s.ask("input-send-event", events=e); assert "return" in r, r
    def tap(s, x, y): s.finger("down", x, y); time.sleep(0.1 if not s.slow else 0.3); s.finger("up"); time.sleep(0.15 if not s.slow else 0.6)
    def shot(s, name):
        path = f"{s.out}/{s.name}-{name}.png"; s.ask("screendump", filename=os.path.abspath(path), format="png"); return picture(path)
    def settle(s, name, tries=20):
        """The picture once it has stopped changing."""
        old = s.shot(name)
        for _ in range(tries):
            time.sleep(0.4 if not s.slow else 1.5); new = s.shot(name)
            if changed(old, new) < 0.002: return new
            old = new
        return old
    def ended(s, limit=30):
        """Why the machine went off: "guest-shutdown" when it switched itself off."""
        try: s.p.wait(limit * (4 if s.slow else 1))
        except subprocess.TimeoutExpired: return "still on"
        for line in s.f:
            r = json.loads(line)
            if r.get("event") == "SHUTDOWN": s.reason = r["data"].get("reason", "?")
        return s.reason
    def files(s, name="ledger"):
        """A file from the data partition, and whether the file system was left clean."""
        table = open(s.disk, "rb").read(512)[446:510]; first, count = struct.unpack("<II", table[24:32]); part = f"{s.tmp}/part"
        with open(s.disk, "rb") as d, open(part, "wb") as o: d.seek(first * 512); o.write(d.read(count * 512))
        clean = subprocess.run(["e2fsck", "-f", "-n", part], capture_output=True).returncode == 0
        return subprocess.run(["debugfs", "-R", f"cat /{name}", part], capture_output=True).stdout, clean
    def stop(s):
        if s.p and s.p.poll() is None: s.p.kill(); s.p.wait()
        shutil.rmtree(s.tmp, ignore_errors=True)

bad = 0
def check(what, ok, more=""):
    global bad; print(("ok   " if ok else "FAIL ") + what + (f": {more}" if more else ""), flush=True); bad += not ok
    return ok

def tls_server(folder):
    """A web server whose certificate nobody vouches for: it has to be refused."""
    subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=10.0.2.2", "-days", "2", "-keyout", f"{folder}/key", "-out", f"{folder}/cert"], check=True, capture_output=True)
    c = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); c.load_cert_chain(f"{folder}/cert", f"{folder}/key"); s = socket.create_server(("127.0.0.1", 0))
    def serve():
        while True:
            a, _ = s.accept()
            try: c.wrap_socket(a, server_side=True).close()
            except (OSError, ssl.SSLError): pass
    threading.Thread(target=serve, daemon=True).start(); return s.getsockname()[1]

def whole(name, out):
    """Everything on one machine, across two starts."""
    hub, folder = Hub(), tempfile.mkdtemp(prefix="heme-", dir=out); web = tls_server(folder)
    pi = name == "pi"; serial = "console=ttyAMA1,115200" if pi else "console=ttyAMA0" if name == "arm64" else "console=ttyS0"
    m = Machine(name, out, f"{serial} heme.probe=link:10.0.2.2:{hub.port},https://example.com/,https://10.0.2.2:{web}/", touch=not pi)
    try:
        m.start()
        up = m.wait(r"picture up: (\S+) cells, scale (\d+), (\d+) ms", 60)
        if not check("starts to a picture", up, up and f"{up[1]} cells, {up[3]} ms after Linux started, {time.time() - m.begun:.1f} s after power on"): print(m.text()[-3000:]); return
        first = m.settle("1-start"); check("the picture is not empty", colors(first) > 8, f"{colors(first)} colours")
        for _ in range(60 if m.slow else 20):
            if len(re.findall(r"probe link frame", m.text())) >= 2 and len(re.findall(r"probe web", m.text())) >= 2: break
            time.sleep(1)
        t = m.text()
        check("the link sends and gets frames", hub.hello == b"HEME1\n" and [len(f) for f in hub.frames[:3]] == [37, 9, 9] and "echo probe two" in t, f"{len(hub.frames)} at the hub")
        web_ = dict(re.findall(r"probe web (\d): (status \d+[^\r\n]*)", t))
        check("https to example.com works", web_.get("0", "").startswith("status 200"), web_.get("0"))
        check("https with a certificate nobody vouches for is refused", "status 0" in web_.get("1", ""), web_.get("1"))
        time.sleep(1 if not m.slow else 4); first = m.settle("1-start")

        m.press("ret"); m.type("write notes/keep.txt remember me\n"); typed = m.settle("2-typed"); check("typing works", changed(first, typed) > 0.003, f"{changed(first, typed):.1%} of the picture changed")
        m.press("ret"); m.type("larger text\n"); large = m.wait(r"HEME letters: size [12], (\d+)x(\d+) cells", 20); check("letters get larger when somebody asks", large and int(large[1]) < int(up[1].split("x")[0]), large and large[0]); m.settle("2-larger")
        m.press("ret"); m.type("normal text\n"); check("and as they were", m.wait(r"HEME letters: size 0, " + up[1], 20)); m.settle("2-usual")
        m.press("f2"); a = m.settle("3-launcher"); m.click(0.02, 0.5); b = m.settle("4-clicked"); check("a click from an absolute pointer arrives", changed(a, b) > 0.003, f"{changed(a, b):.1%}")
        if m.touch:
            m.press("f2"); a = m.settle("3-launcher"); m.tap(0.02, 0.5); b = m.settle("5-tapped"); check("a finger on the touchscreen arrives", changed(a, b) > 0.003, f"{changed(a, b):.1%}")
            m.tap(0.5, 0.99); c = m.settle("6-board"); check("tapping the bottom opens the keyboard", changed(b, c, 0.75, 1) > 0.3, f"{changed(b, c, 0.75, 1):.1%} of the lower quarter")
            top, row = 0.7, 0.05  # six rows of two cells at 1280x800
            w = [("h", 0.55, 2), ("e", 0.25, 1), ("l", 0.85, 2), ("p", 0.95, 1), ("enter", 0.9, 4)]
            for _, x, y in w: m.tap(x, top + row * (y + 0.5))
            d = m.settle("7-board-typed"); check("its keys type", changed(c, d, 0, top) > 0.003, f"{changed(c, d, 0, top):.1%} above it")
            m.tap(0.9, top + row * 5.5); e = m.settle("8-board-closed"); check("a key closes it", changed(d, e, 0.75, 1) > 0.3)
        m.press("ret"); m.type("crash\n"); check("a crashed kernel starts again from the ledger", m.wait("kernel trapped", 15)); time.sleep(1); check("and draws", colors(m.settle("9-after-crash")) > 8)
        m.press("alt", "sysrq", "i"); check("killing every process but init brings Heme back", m.wait("ended with signal 9, starting it again", 15) and m.wait("picture up", 40)); check("and draws", colors(m.settle("10-after-kill")) > 8)
        time.sleep(1.5); m.press("ret"); m.type("off\n"); why = m.ended()
        check("off switches the machine off", why == "guest-shutdown" and "HEME off" in m.text() and "still in use" not in m.text(), why)
        ledger, clean = m.files(); check("the file system was left clean", clean); check("what was typed is on the disk", b"remember me" in ledger, f"{len(ledger)} bytes")
        shutil.copy(m.log, m.log.replace(".log", "-first.log"))

        m.start(); r = m.wait(r"ledger (\w+), (\d+) bytes", 60); check("the files are there after a restart", r and r[1] == "restored" and int(r[2]) >= len(ledger), r and r[0])
        m.wait("picture up", 60); time.sleep(2 if not m.slow else 8); m.press("ret"); m.type("cat notes/keep.txt\n"); m.settle("11-restarted")
        if not pi:
            m.ask("system_powerdown"); why = m.ended(); check("the power button saves and switches off", why == "guest-shutdown" and "power button" in m.text() and "everything is kept" in m.text(), why)
            check("the file system was left clean again", m.files()[1])
    finally: m.stop(); shutil.rmtree(folder)

def invitation(port):
    """An invitation as docs/CIRCLE.md describes it."""
    secret = os.urandom(32); code = base64.b32encode(secret + hashlib.sha256(b"heme invitation " + secret).digest()[:3]).decode()
    return f"http://10.0.2.2:{port}/#" + code.translate(str.maketrans("ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", "0123456789ABCDEFGHJKMNPQRSTVWXYZ"))

def simple(name, out):
    hub = Hub()
    m = Machine(name, out, "console=ttyS0", touch=False)
    conf = m.fat("mtype", "::/limine.conf").decode().replace("default_entry: 1", "default_entry: 2"); open(f"{m.tmp}/limine.conf", "w").write(conf); m.fat("mcopy", "-o", f"{m.tmp}/limine.conf", "::/limine.conf")
    with open(m.disk, "r+b") as d: d.seek(446 + 24); d.seek(struct.unpack("<I", d.read(4))[0] * 512 + 1144); d.write(b"OTHER".ljust(16, b"\0"))
    m.setting("circle", invitation(hub.port) + "\n")
    try:
        m.start(); check("simple graphics start to a picture without a data partition", m.wait("picture up", 60)); check("the picture is not empty", colors(m.settle("1-nothing-kept")) > 8); check("without a graphics driver", "card1" not in m.text())
        end = time.time() + 20
        while time.time() < end and len(hub.frames) < 2: time.sleep(0.5)
        check("the kernel's own circle reaches the hub", hub.hello == b"HEME1\n" and len(hub.frames) > 1 and len(hub.frames[0]) == 37 and hub.frames[0][:5] == b"HEME1", [len(f) for f in hub.frames[:4]])
        for _ in range(5): m.press("alt", "sysrq", "i"); m.wait("ended with signal 9", 10); time.sleep(1)
        check("after stopping five times it says so in words", m.wait("HEME says: \\s*Heme stopped", 10)); time.sleep(1); check("and they can be read", colors(m.shot("2-message")) > 1)
        check("and half a minute later it is back", m.wait("picture up", 45)); m.settle("3-back")
        m.press("ctrl", "alt", "delete"); check("while Heme runs, Ctrl Alt Del does nothing", m.ended(4) == "still on")
    finally: m.stop()

def phone(name, out):
    """A narrow screen with nothing but a finger; `turned` has a panel that was built in sideways."""
    m = Machine(name, out, "console=ttyS0" + (" video=Virtual-1:panel_orientation=right_side_up" if name == "turned" else ""), size=(1080, 2160) if name == "phone" else (2160, 1080))
    m.setting("layout", "de\r\n"); m.setting("zone", "+4\n"); turned = name == "turned"
    # Where a point as the person sees it lies on the panel.
    def at(x, y): return (1 - y, x) if turned else (x, y)
    try:
        m.start(); up = m.wait(r"picture up: (\d+)x(\d+) cells, scale (\d+)", 60); check("starts to a tall picture with letters for a finger", up and int(up[1]) * 10 * int(up[3]) <= 1080 < int(up[2]) * 20 * int(up[3]) and int(up[3]) == 3, up and up[0]); check("the panel was turned" if turned else "nothing was turned", f"turn {270 if turned else 0}" in m.text())
        time.sleep(3); a = m.settle("1-start"); m.tap(*at(0.5, 0.5)); b = m.settle("2-tapped"); check("a finger arrives", changed(a, b) > 0.003, f"{changed(a, b):.1%}")
        m.tap(*at(0.5, 0.05)); m.tap(*at(0.5, 0.995)); c = m.settle("3-board"); check("tapping the bottom opens the keyboard", changed(b, c) > 0.05, f"{changed(b, c):.1%}")
        m.tap(*at(0.25, 0.7 + 0.05 * 1.5)); d = m.settle("4-typed"); check("its keys type", 0.0001 < changed(c, d) < 0.5, f"{changed(c, d):.2%}")
    finally: m.stop()

def locked(name, out):
    """Sealed at rest on a machine that is only Heme: the file lock asks for a password."""
    m = Machine("bios", out, "console=ttyS0", touch=False); m.setting("lock", "password\n")
    try:
        m.start(); check("it asks for a new password", m.wait("HEME asks: Choose a password", 60)); m.settle("1-choose")
        m.type("pear tree\n"); check("and for the same once more", m.wait("HEME asks: Type the same password", 10)); m.type("pear tree\n")
        r = m.wait(r"ledger (\w+), (\d+) bytes, sealed", 60); check("then Heme starts", r and m.wait("picture up", 60), r and r[0])
        time.sleep(2); m.press("ret"); m.type("write notes/keep.txt remember me\n"); m.settle("2-typed"); m.press("ret"); m.type("off\n"); m.ended()
        ledger, clean = m.files(); check("the ledger on the disk is sealed with the password", ledger[:8] == b"HEMESEAL" and ledger[9] == 2 and b"remember me" not in ledger, ledger[:12])
        check("and no key lies beside it", m.files("ledger.key")[0] == b"")
        m.start(); check("the next start asks for it", m.wait("HEME asks: This Heme is locked", 60)); m.type("apple tree\n")
        check("a wrong one is refused", m.wait("HEME asks: That is not the password", 30)); m.settle("3-wrong"); m.type("pear tree\n")
        r = m.wait(r"ledger (\w+), (\d+) bytes", 60); check("the right one opens it", r and r[1] == "restored", r and r[0])
        m.wait("picture up", 60); time.sleep(2); m.ask("system_powerdown"); m.ended(); check("and it is written sealed again", m.files()[0][:8] == b"HEMESEAL")
        m.start(); m.wait("HEME asks: This Heme is locked", 60); m.press("esc")
        r = m.wait(r"set aside as (\S+)", 30); check("Esc sets it aside, and it asks for a new password for a new start", r and m.wait("HEME asks: Choose a password", 30), r and r[0])
        m.ask("system_powerdown"); why = m.ended(20); check("switched off while it asks", why == "guest-shutdown", why) # and only then is the disk complete
        check("what was set aside is whole", r and m.files(os.path.basename(r[1]))[0][:8] == b"HEMESEAL")
    finally: m.stop()

def newc(data):
    """The entries of a cpio archive as the initramfs has them: (name, header, body)."""
    at, out = 0, []
    while at < len(data):
        h = data[at:at + 110]; f = [int(h[6 + 8 * i:14 + 8 * i], 16) for i in range(13)]
        name = data[at + 110:at + 110 + f[11] - 1].decode(); at = at + 110 + f[11] + 3 & ~3
        body = data[at:at + f[6]]; at = at + f[6] + 3 & ~3
        out.append((name, f, body))
        if name == "TRAILER!!!": break
    return out
def with_init(packed, init):
    """The same first image with another heme-init in it."""
    data = subprocess.run(["zstd", "-d", "-c"], input=packed, capture_output=True, check=True).stdout; out = b""
    for name, f, body in newc(data):
        if name in ("init", "./init"): body = init; f[6] = len(body)
        n = name.encode() + b"\0"; f[11] = len(n)
        out += (b"070701" + b"".join(b"%08X" % v for v in f) + n).ljust(110 + len(n) + 3 & ~3, b"\0") + body.ljust(len(body) + 3 & ~3, b"\0")
    return subprocess.run(["zstd", "-q", "-19", "-T0", "-c"], input=out, capture_output=True, check=True).stdout

def with_files(packed, files):
    """The same first image with more in it: {name: (mode, bytes)}, folders first."""
    data = subprocess.run(["zstd", "-d", "-c"], input=packed, capture_output=True, check=True).stdout; out, lead = b"", ""
    def entry(name, f, body):
        n = name.encode() + b"\0"; f[11] = len(n); f[6] = len(body)
        return (b"070701" + b"".join(b"%08X" % v for v in f) + n).ljust(110 + len(n) + 3 & ~3, b"\0") + body.ljust(len(body) + 3 & ~3, b"\0")
    for name, f, body in newc(data):
        if name.startswith("./"): lead = "./"
        if name == "TRAILER!!!":
            for i, (more, (mode, text)) in enumerate(files.items()): out += entry(lead + more, [900000 + i, mode, 0, 0, 2 if mode & 0o40000 else 1, 0, 0, 0, 0, 0, 0, 0, 0], text)
        out += entry(name, f, body)
    return subprocess.run(["zstd", "-q", "-19", "-T0", "-c"], input=out, capture_output=True, check=True).stdout

HOME, HOME_WORD = "Home", "helphelp"  # a password the keyboard on the screen can be made to type: see `whole`
STAGE = f"""#!/bin/busybox sh
# A pretended radio with two cards: Heme gets wlan0, and on wlan1 wpa_supplicant plays the box at home.
/sbin/modprobe mac80211_hwsim
i=0; while [ ! -e /sys/class/net/wlan1 ] && [ $i -lt 100 ]; do /bin/busybox sleep 0.1; i=$((i+1)); done
echo "STAGE radios: $(/bin/busybox ls /sys/class/net | /bin/busybox tr '\\n' ' ')"
exec /usr/sbin/wpa_supplicant -i wlan1 -D nl80211 -c /stage/home.conf
"""
STAGE_HOME = f'network={{\n ssid="{HOME}"\n mode=2\n frequency=2437\n key_mgmt=WPA-PSK\n proto=RSN\n pairwise=CCMP\n group=CCMP\n psk="{HOME_WORD}"\n}}\n'

def wifi(name, out):
    """Choosing a network on a machine that is only Heme. The radio is pretended (mac80211_hwsim), and so is
    the network at home; the cable of the virtual machine is pulled out, so that Wi-Fi is all there is.
    No address is handed out there (the image has nothing that could), so "joined" is the radio's word."""
    def machine(lock=False):
        m = Machine("bios", out, "console=ttyS0 heme.stage=/stage/run heme.leave=wlan1")
        files = {"stage": (0o40755, b""), "stage/run": (0o100755, STAGE.encode()), "stage/home.conf": (0o100600, STAGE_HOME.encode())}
        open(f"{m.tmp}/f", "wb").write(with_files(m.fat("mtype", "::/heme/initramfs"), files)); m.fat("mcopy", "-o", f"{m.tmp}/f", "::/heme/initramfs")
        if lock: m.setting("lock", "password\n")
        return m
    def start(m): m.start(); m.ask("set_link", name="n", up=False)
    def kept(m):
        table = open(m.disk, "rb").read(512)[446:510]; first, count = struct.unpack("<II", table[24:32]); part = f"{m.tmp}/part"
        with open(m.disk, "rb") as d, open(part, "wb") as o: d.seek(first * 512); o.write(d.read(count * 512))
        return subprocess.run(["debugfs", "-R", "stat /wifi.kept", part], capture_output=True, text=True).stdout
    home, word = HOME.encode().hex(), HOME_WORD.encode().hex()
    m = machine()
    try:
        start(m); check("starts to a picture", m.wait("picture up", 60))
        check("the pretended radio is found, with no network remembered", m.wait("HEME wifi: a radio is here", 60) and "HEME wifi: on a network" not in m.text())
        time.sleep(8); a = m.settle("wifi-1-first-screen")
        m.press("ret"); m.type("wifi\n"); check("wifi looks and finds the network at home", m.wait("HEME wifi: 1 near", 30))
        b = m.settle("wifi-2-list"); check("and opens the list", changed(a, b) > 0.05, f"{changed(a, b):.1%}")
        m.press("ret"); c = m.settle("wifi-3-password"); check("choosing one asks for its password", changed(b, c) > 0.01, f"{changed(b, c):.1%}")
        m.type("helpless\n"); check("a wrong password is tried", m.wait("HEME wifi: joining a network", 10))
        check("and said not to fit", m.wait("HEME wifi: the password didn't fit", 40)); m.settle("wifi-4-wrong")
        m.type(HOME_WORD + "\n"); check("the right one joins", m.wait("HEME wifi: joining a network", 10) and m.wait("HEME wifi: joined", 40)); time.sleep(1); m.settle("wifi-5-joined")
        m.press("esc"); m.press("ret"); m.type("off\n"); m.ended()
        text, clean = m.files("wifi.kept"); ledger = m.files()[0]
        check("the network is remembered beside the ledger", text.decode(errors="replace").strip() == f"{home} {word}" and clean, text[:80])
        check("in a file only Heme reads", "Mode:  0600" in kept(m) and "User:     0" in kept(m), kept(m)[:120])
        secret = lambda blob: any(w in blob for w in (HOME_WORD.encode(), word.encode(), b"helpless"))
        check("the password is not in the ledger", ledger and not secret(ledger), f"{len(ledger)} bytes")
        check("nor in what the machine wrote to its log", not secret(m.text().encode()) and HOME not in m.text().replace("STAGE", ""))

        start(m); check("after a restart it joins by itself", m.wait("HEME wifi: on a network", 90)); m.wait("picture up", 60); time.sleep(3)
        m.press("ret"); m.type("wifi\n"); m.settle("wifi-6-remembered"); m.press("esc")
        m.press("ret"); m.type("forget this network\n"); check("forget this network leaves it", m.wait("HEME wifi: forgotten", 10) and m.wait("HEME wifi: on none", 20)); m.settle("wifi-7-forgotten")
        # By a finger alone: the list, the network, the keyboard on the screen, the password on it.
        m.press("ret"); m.type("wifi\n"); d = m.settle("wifi-8-list-again"); m.tap(0.5, 0.14); e = m.settle("wifi-9-board")
        check("a finger on a network brings the keyboard on the screen", changed(d, e, 0.75, 1) > 0.3, f"{changed(d, e, 0.75, 1):.1%} of the lower quarter")
        top, row = 0.7, 0.05; keys = {"h": (0.55, 2), "e": (0.25, 1), "l": (0.85, 2), "p": (0.95, 1), "enter": (0.9, 4)}
        for k in [*HOME_WORD, "enter"]: m.tap(keys[k][0], top + row * (keys[k][1] + 0.5))
        check("and the password typed on it joins", m.wait("HEME wifi: joined", 40)); time.sleep(1); m.settle("wifi-10-joined-by-finger")
        m.ask("system_powerdown"); m.ended()
        check("and it is remembered again", m.files("wifi.kept")[0].decode(errors="replace").strip() == f"{home} {word}")
        shutil.copy(m.log, m.log.replace(".log", "-open.log"))
    finally: m.stop()
    # With a password on the ledger, what is remembered is sealed with it.
    m = machine(lock=True)
    try:
        start(m); m.wait("HEME asks: Choose a password", 60); m.type("pear tree\n"); m.wait("HEME asks: Type the same password", 10); m.type("pear tree\n")
        check("locked: Heme starts and finds the radio", m.wait("picture up", 120) and m.wait("HEME wifi: a radio is here", 120)); time.sleep(8)
        m.press("ret"); m.type("wifi\n"); m.wait("HEME wifi: 1 near", 30); m.settle("wifi-11-locked-list"); m.press("ret"); m.type(HOME_WORD + "\n")
        check("locked: it joins", m.wait("HEME wifi: joined", 40)); time.sleep(1); m.press("esc"); m.press("ret"); m.type("off\n"); m.ended()
        text = m.files("wifi.kept")[0]
        check("locked: what is remembered is sealed with the password", text[:8] == b"HEMESEAL" and text[9] == 2 and home.encode() not in text and word.encode() not in text, text[:12])
        start(m); m.wait("HEME asks: This Heme is locked", 60); time.sleep(3)
        check("locked: nothing is joined before the password", "HEME wifi: on a network" not in m.text()); m.type("pear tree\n")
        check("locked: and with it, it joins by itself", m.wait("HEME wifi: on a network", 90))
        m.wait("picture up", 60); time.sleep(2); m.ask("system_powerdown"); m.ended()
    finally: m.stop()

def power(name, out):
    """Sleep, by words and by the key for it, and waking up. A virtual machine has no light to change, so that is only said.
    The machine has no USB and the plain graphics card: with QEMU's USB controller Linux itself never comes back from
    sleep (it stops while waking its devices), and its virtio graphics card stays dark after it. No program can help either."""
    m = Machine("bios", out, "console=ttyS0", touch=False, usb=False)
    def asleep():
        for _ in range(100):
            if m.ask("query-status")["return"]["status"] == "suspended": return True
            time.sleep(0.1)
        return False
    try:
        m.start(); check("starts to a picture", m.wait("picture up", 60)); time.sleep(3); r = re.search(r"HEME power: ([^\r\n]*)", m.text())
        check("it says what the machine has", r and "no light to change, can sleep" in r[1], r and r[1])
        m.press("ret"); m.type("write notes/keep.txt before sleep\n"); m.press("esc"); m.press("ret"); m.type("brighter\n"); m.settle("power-1-no-light")
        m.press("ret"); m.type("sleep\n"); check("sleep sends the machine to sleep", m.wait("HEME sleep: going to sleep", 20) and asleep()); a = m.shot("power-2-asleep")
        ledger, clean = m.files(); check("with everything on the disk first", b"before sleep" in ledger, f"{len(ledger)} bytes")
        time.sleep(3); m.ask("system_wakeup"); check("a wake-up brings it back", m.wait("HEME sleep: awake again", 30)); time.sleep(2); b = m.settle("power-3-awake")
        check("and it draws", colors(b) > 8, f"{colors(b)} colours")
        m.press("ret"); m.type("cat notes/keep.txt\n"); c = m.settle("power-4-typed"); check("and takes keys again", changed(b, c) > 0.003, f"{changed(b, c):.1%}")
        # Letting the key go wakes this machine at once, so only the words in the log say that it slept.
        m.press("esc"); time.sleep(0.5); m.ask("send-key", keys=[{"type": "qcode", "data": "sleep"}]); slept = m.wait("HEME sleep: going to sleep", 20)
        if slept and asleep(): time.sleep(1); m.ask("system_wakeup")
        check("the key for sleep does the same, and it wakes again", slept and m.wait("HEME sleep: awake again", 30)); time.sleep(2)
        # After a sleep QEMU ignores Linux asking for the power to go off, so the machine itself stays on here.
        m.press("ret"); m.type("turn off\n"); check("turn off saves and asks Linux to switch off", m.wait("HEME program: leaving, everything is kept", 20) and m.wait("HEME off", 20)); time.sleep(1)
        check("the file system was left clean", m.files()[1])
    finally: m.stop()

STICK_STAGE = """#!/bin/busybox sh
# Says how the stick was mounted, once it is.
while ! /bin/busybox grep -q /run/heme/stick /proc/mounts; do /bin/busybox sleep 0.5; done
echo "STAGE stick: $(/bin/busybox grep /run/heme/stick /proc/mounts)"
"""

def stick(name, out):
    """A USB stick on a machine that is only Heme: put in while it runs, looked at, a text opened and kept,
    let go and pulled out. The stick is a second disk image with one FAT partition, as sticks are sold."""
    m = Machine("bios", out, "console=ttyS0 heme.stage=/stage/run", touch=False)
    files = {"stage": (0o40755, b""), "stage/run": (0o100755, STICK_STAGE.encode())}
    open(f"{m.tmp}/f", "wb").write(with_files(m.fat("mtype", "::/heme/initramfs"), files)); m.fat("mcopy", "-o", f"{m.tmp}/f", "::/heme/initramfs")
    img, part = f"{m.tmp}/stick.img", f"{m.tmp}/stick.part"; sectors = 30720
    subprocess.run(["mformat", "-C", "-i", part, "-T", str(sectors), "-v", "HOLIDAY", "::"], check=True)
    def put(path, data): open(f"{m.tmp}/f", "wb").write(data); subprocess.run(["mcopy", "-i", part, "-o", f"{m.tmp}/f", f"::/{path}"], check=True)
    subprocess.run(["mmd", "-i", part, "::/Photos"], check=True)
    put("letter.txt", b"Dear Heme,\nhello from the stick.\n"); put("run.sh", b"#!/bin/sh\necho this must never run\n"); put("Photos/sea.png", open(os.path.join(ROOT, "body/web/icon-192.png"), "rb").read() if os.path.exists(os.path.join(ROOT, "body/web/icon-192.png")) else b"\x89PNG")
    table = bytearray(512); table[446:462] = struct.pack("<B3sB3sII", 0, b"\0\0\0", 0x0E, b"\0\0\0", 2048, sectors); table[510:512] = b"\x55\xaa"
    with open(img, "wb") as o: o.write(table); o.seek(2048 * 512); o.write(open(part, "rb").read())
    def plug(): m.ask("device_add", driver="usb-storage", drive="stick", id="stickdev", removable=True)
    try:
        m.start(); check("starts to a picture", m.wait("picture up", 60)); time.sleep(6); m.settle("stick-0-before")
        m.ask("blockdev-add", **{"driver": "raw", "node-name": "stick", "file": {"driver": "file", "filename": img}})
        plug(); check("the stick is found when it is put in", m.wait("HEME stick: in", 40))
        m.wait("STAGE stick: ", 15); how = re.search(r"STAGE stick: (.*)", m.text()); how = how[1] if how else ""
        check("it is mounted to be read, and nothing on it can run", all(f in re.split("[ ,]", how) for f in ("ro", "nosuid", "nodev", "noexec")), how)
        a = m.settle("stick-1-in")
        m.type("show the stick\n"); b = m.settle("stick-2-list"); check("its files are shown", changed(a, b) > 0.05, f"{changed(a, b):.1%}")
        m.press("down"); m.press("ret"); c = m.settle("stick-3-letter"); check("a text on it opens", changed(b, c) > 0.01, f"{changed(b, c):.1%}")
        m.press("k"); time.sleep(1); m.settle("stick-4-kept")
        m.press("esc"); m.press("down"); m.press("down"); m.press("ret"); time.sleep(1); m.settle("stick-5-program")
        m.press("esc"); m.press("esc"); time.sleep(0.5)
        m.type("take the stick out\n"); check("it is let go when asked", m.wait("HEME stick: let go", 20)); d = m.settle("stick-6-safe")
        m.ask("device_del", id="stickdev"); time.sleep(4)
        plug(); check("put in again, it is found again", m.wait("HEME stick: in", 40)); time.sleep(2)
        m.ask("device_del", id="stickdev"); check("pulled out without asking, Heme notices", m.wait("HEME stick: out", 30)); time.sleep(1); m.settle("stick-7-pulled")
        m.type("turn off\n"); why = m.ended(); check("it switches off", why == "guest-shutdown", why)
        ledger, clean = m.files(); check("the text was kept among Heme's own files", b"kept/letter.txt" in ledger and b"hello from the stick" in ledger)
        check("the program on the stick never ran", "this must never run" not in m.text()); check("the file system was left clean", clean)
    finally: m.stop()

def windows_disk(path, size=6 << 30):
    """A disk as a PC with Windows has it: a GPT with the EFI part, Microsoft's reserved part, NTFS and recovery."""
    import uuid
    def guid(text): return uuid.UUID(text).bytes_le
    parts = [("C12A7328-F81F-11D2-BA4B-00A0C93EC93B", 2048, 206847, b"EFI system partition"), ("E3C9E316-0B5C-4DB8-817D-F92DF00215AE", 206848, 239615, b"Microsoft reserved partition"),
             ("EBD0A0A2-B9E5-4433-87C0-68B6B72699C7", 239616, size // 512 - 2 * 1024 * 1024 // 512 - 1, b"Basic data partition"), ("DE94BBA4-06D1-4D40-A16A-BFD50179D6AC", size // 512 - 2 * 1024 * 1024 // 512, size // 512 - 34, b"Recovery")]
    entries = b"".join(guid(t) + os.urandom(16) + struct.pack("<QQQ", a, b, 0) + name.decode().encode("utf-16-le").ljust(72, b"\0") for t, a, b, name in parts).ljust(128 * 128, b"\0")
    last = size // 512 - 1
    def header(me, other, table):
        h = bytearray(struct.pack("<8sIIIIQQQQ16sQIII", b"EFI PART", 0x10000, 92, 0, 0, me, other, 34, last - 33, os.urandom(16), table, 128, 128, zlib.crc32(entries)))
        h[16:20] = struct.pack("<I", zlib.crc32(bytes(h))); return bytes(h).ljust(512, b"\0")
    mbr = bytearray(512); mbr[446:462] = struct.pack("<B3sB3sII", 0, b"\0\2\0", 0xEE, b"\xff\xff\xff", 1, min(last, 0xFFFFFFFF)); mbr[510:512] = b"\x55\xaa"
    with open(path, "wb") as d:
        d.truncate(size); d.write(mbr); d.write(header(1, last, 2)); d.write(entries)
        d.seek((last - 32) * 512); d.write(entries); d.write(header(last, 1, last - 32))
        d.seek(239616 * 512); d.write(b"\xebR\x90NTFS    " + b"\0" * 500)  # what Windows' own part starts with
    subprocess.run(["mformat", "-i", f"{path}@@{2048 * 512}", "-T", str(206847 - 2048 + 1), "-v", "SYSTEM", "-F", "::"], check=True)
    subprocess.run(["mmd", "-i", f"{path}@@{2048 * 512}", "::/EFI", "::/EFI/Microsoft", "::/EFI/Microsoft/Boot"], check=True)

def table_of(path):
    """The signature and the parts of an old-style table, or None when the disk has none."""
    s = open(path, "rb").read(512)
    if s[510:512] != b"\x55\xaa": return None
    return s[440:444].hex(), [struct.unpack("<BxxxBxxxII", s[446 + 16 * i:462 + 16 * i]) for i in range(4)]

def part_file(path, n, tmp):
    """Part n (from 1) of a disk image, copied out to be looked at."""
    _, parts = table_of(path); _, _, first, count = parts[n - 1]; out = f"{tmp}/part{n}"
    with open(path, "rb") as d, open(out, "wb") as o: d.seek(first * 512); o.write(d.read(count * 512))
    return out

def install(name, out):
    """Installing from the stick onto the computer's own disk, as a person with nothing beside it would: an empty
    disk, and one with Windows. Then the stick is taken away and the disk starts by UEFI and by BIOS, with what
    was made before, takes an update, and a cut of power in the middle of a second install harms nothing."""
    m = Machine("uefi", out, "console=ttyS0", touch=True); stick = m.disk
    disk, win = f"{m.tmp}/disk.raw", f"{m.tmp}/windows.raw"; open(disk, "wb").truncate(4 << 30); windows_disk(win)
    m.setting("wifi", "Home\nsecret-of-home\n")
    def put_fat(img, path, data): open(f"{m.tmp}/f", "wb").write(data); subprocess.run(["mcopy", "-i", f"{img}@@1M", "-o", f"{m.tmp}/f", path], check=True, capture_output=True)
    r = Releases(m.fat("mtype", "::/heme/initramfs")); put_fat(stick, "::/heme/initramfs", r.initramfs("0.2"))
    boots = [0]
    def boot(drives, firmware="uefi"):
        if boots[0]: shutil.copy(m.log, f"{out}/install-{boots[0]}.log")  # each start empties the serial log
        boots[0] += 1; m.drives = drives; m.name = firmware; m.start()
        up = m.wait(r"picture up", 90); time.sleep(4); return up
    def choose_and_write(shots, yeses):
        m.press("esc"); m.type("install heme\n"); listed = m.wait(r"HEME install: disk", 20); time.sleep(1.5); m.settle(f"{shots}-1-list")
        m.press("ret"); time.sleep(0.5); m.settle(f"{shots}-2-sure")
        for i in range(yeses):
            time.sleep(1); m.press("down"); m.press("ret"); time.sleep(0.5)
            if i + 1 < yeses: m.settle(f"{shots}-3-surer")
        return listed and m.wait(r"HEME install: writing", 10)
    try:
        check("starts from the stick", boot([(stick, "usb"), (disk, "virtio")]))
        m.press("ret"); m.type("write notes/keep.txt remember me\n"); time.sleep(1)
        check("one yes for an empty disk, and it writes", choose_and_write("install-a", 1))
        for n in range(1, 6): m.wait(rf"HEME install: step {n}", 120); m.shot(f"install-a-4-step{n}")
        done = m.wait(r"HEME install: (done|failed.*)", 300); time.sleep(1); m.settle("install-a-5-done")
        check("Heme is written and checked", done and done[1] == "done", done and done[0])
        t = table_of(disk); check("the disk has a table of its own, with a mark of its own", t and t[0] not in ("48454d45", "00000000") and t[1][0][1] == 0x0C and t[1][1][1] == 0x83, t)
        conf = subprocess.run(["mtype", "-i", f"{disk}@@1M", "::/limine.conf"], capture_output=True, text=True).stdout
        check("every start on it names that mark", t and conf.count(f"heme.disk={t[0]}") == conf.count("cmdline:") > 0, conf[-300:])
        check("the Wi-Fi came along", subprocess.run(["mtype", "-i", f"{disk}@@1M", "::/heme/wifi"], capture_output=True).stdout == b"Home\nsecret-of-home\n")
        check("both places of the system are there as on the stick", all(subprocess.run(["mdir", "-i", f"{disk}@@1M", f"::/heme/{f}"], capture_output=True).returncode == 0 for f in ("vmlinuz", "initramfs", "extra-pc.sqfs")) and subprocess.run(["mdir", "-i", f"{disk}@@1M", "::/EFI/BOOT/BOOTX64.EFI"], capture_output=True).returncode == 0)
        m.press("ret"); why = m.ended(60); check("turn off on the last screen switches off", why == "guest-shutdown", why)
        data = part_file(disk, 2, m.tmp)
        check("what was made is on the disk, which is clean", b"remember me" in subprocess.run(["debugfs", "-R", "cat /ledger", data], capture_output=True).stdout and subprocess.run(["e2fsck", "-f", "-n", data], capture_output=True).returncode == 0)

        check("the stick taken away, the disk starts by UEFI", boot([(disk, "virtio")]))
        r1 = re.search(r"ledger (\w+), (\d+) bytes", m.text()); check("with what was made before", r1 and r1[1] == "restored", r1 and r1[0])
        check("and its own data part", re.search(r"HEME storage HEME-DATA: ext4 on /dev/vda2", m.text()))
        m.press("ret"); m.type("cat notes/keep.txt\n"); m.settle("install-b-uefi"); m.ask("system_powerdown"); m.ended()
        # Beside it a disk whose content no table names, as LVM, btrfs and encrypted disks have it: that is never "empty".
        odd, bare = f"{out}/install-odd.img", f"{out}/install-bare.img"
        for name, at in ((odd, 3 << 30), (bare, None)):
            with open(name, "wb") as f:
                f.truncate(4 << 30)
                if at: f.seek(at - (at % 4096)); f.write(os.urandom(1 << 20) * 80)
        check("by BIOS too, and with the stick put back in it still uses its own disk", boot([(disk, "virtio"), (stick, "usb"), (odd, "virtio"), (bare, "virtio")], "bios") and re.search(r"HEME storage HEME-DATA: ext4 on /dev/vda2", m.text()) and re.search(r"ledger restored", m.text()))
        m.press("ret"); m.type("cat notes/keep.txt\n"); m.settle("install-c-bios")
        m.press("esc"); m.type("install heme\n"); m.wait(r"HEME install: disk vdc", 30)
        check("a disk with things on it and no table is not called empty", re.search(r"disk vdb, 4294 MB, sectors of 512, \S+, unknown", m.text()), re.findall(r"HEME install: disk .*", m.text()))
        check("and one with nothing at all is", re.search(r"disk vdc, 4294 MB, sectors of 512, \S+, empty", m.text()), re.findall(r"HEME install: disk .*", m.text())); m.settle("install-c-odd")
        m.ask("system_powerdown"); m.ended()

        # One update, as an installed PC takes it: looked for, asked, fetched into the second place, started well.
        r.offer("0.3", lambda *a: subprocess.run([a[0], "-i", f"{disk}@@1M", *a[1:]], check=True, capture_output=True).stdout, r.initramfs("0.3")); put_fat(disk, "::/heme/updates", f"http://10.0.2.2:{r.port}\n".encode())
        boot([(disk, "virtio")]); check("the installed disk looks for an update", m.wait(r"HEME update: looked, found version 0\.3", 120)); time.sleep(1); m.ask("system_powerdown"); m.ended()
        m.drives = [(disk, "virtio")]; m.start(); check("and asks", m.wait(r"HEME asks: Heme 0\.3 is here", 90)); m.press("ret")
        check("takes it, and it starts well", m.wait(r"HEME update: version 0\.3 started well, and starts from now on", 300))
        conf = subprocess.run(["mtype", "-i", f"{disk}@@1M", "::/limine.conf"], capture_output=True, text=True).stdout
        check("its bootloader still names the disk's own mark", t and conf.count(f"heme.disk={t[0]}") == conf.count("cmdline:") > 0, conf[-400:])
        time.sleep(2); m.ask("system_powerdown"); m.ended()

        # A disk with Windows on it, and the power cut while it is written.
        check("the stick starts again", boot([(stick, "usb"), (win, "sata TOSHIBA MQ01ABD050", "throttling.bps-write=8000000")]))
        m.press("ret"); m.press("esc"); m.type("install heme\n"); m.wait(r"HEME install: disk", 20); time.sleep(1.5)
        check("Windows is seen on its disk", re.search(r"HEME install: disk sd\w+, 6442 MB, sectors of 512, -, windows, TOSHIBA MQ01ABD0, judged 0", m.text()), re.findall(r"HEME install: disk .*", m.text()))
        check("the stick it runs from is never offered", re.search(r"HEME install: disk sd\w+, \d+ MB, sectors of 512, sum, heme, .*judged 2", m.text()))
        m.settle("install-d-1-windows"); m.press("ret"); time.sleep(0.5); m.settle("install-d-2-sure"); time.sleep(1); m.press("down"); m.press("ret"); time.sleep(0.5); m.settle("install-d-3-surer")
        check("a disk that holds something asks twice", "HEME install: writing" not in m.text())
        time.sleep(1); m.press("down"); m.press("ret"); check("and writes after the second yes", m.wait(r"HEME install: writing", 10))
        m.wait(r"HEME install: step 2", 60); time.sleep(3); m.p.kill(); m.p.wait(); shutil.copy(m.log, f"{out}/install-cut.log")
        check("cut in the middle: the disk holds nothing that starts or looks like anything", table_of(win) is None)
        check("the stick still starts, with what was made", boot([(stick, "usb"), (win, "sata TOSHIBA MQ01ABD050", "throttling.bps-write=8000000")]) and re.search(r"ledger restored", m.text()))
        m.press("ret"); m.press("esc"); m.type("install heme\n"); m.wait(r"HEME install: disk", 20); time.sleep(1.5)
        check("the half-written disk is not called empty, and fits to install again", re.search(r"HEME install: disk sd\w+, 6442 MB, sectors of 512, -, unknown, TOSHIBA MQ01ABD0, judged 0", m.text()), re.findall(r"HEME install: disk .*", m.text()))
        m.press("ret")
        for _ in range(2): time.sleep(1.5); m.press("down"); m.press("ret")
        check("installed again", m.wait(r"HEME install: writing", 10) and m.wait(r"HEME install: done", 300)); m.settle("install-e-done"); m.press("ret"); m.ended(60)
        check("and it starts by itself", boot([(win, "sata TOSHIBA MQ01ABD050", "throttling.bps-write=8000000")]) and re.search(r"ledger restored", m.text())); m.settle("install-f-started"); m.ask("system_powerdown"); m.ended()
    finally: m.stop(); r.stop()

def strange(name, out):
    """A stranger's disk with Heme's names on it, in the computer when it starts and found by Linux before Heme's own
    stick (a virtual disk comes up before a USB one):
    neither its drivers nor its files are taken. Copies of the stick image share their mark, so then Heme takes neither
    disk and asks for one to be taken out; an installed disk has a mark of its own, and the stranger is passed over.
    Drivers that are not the ones this Heme was built with are refused, and the signed ones still load."""
    m = Machine("uefi", out, "console=ttyS0", touch=False); mine = m.disk; stranger = f"{m.tmp}/stranger.img"
    subprocess.run(["cp", "--sparse=always", mine, stranger], check=True)
    def get_fat(img, path): return subprocess.run(["mtype", "-i", f"{img}@@1M", path], check=True, capture_output=True).stdout
    def put_fat(img, path, data): open(f"{m.tmp}/f", "wb").write(data); subprocess.run(["mcopy", "-i", f"{img}@@1M", "-o", f"{m.tmp}/f", path], check=True, capture_output=True)
    def spoil(img):  # one byte of its own in the drivers: a file system that still mounts, with other contents
        extra = bytearray(get_fat(img, "::/heme/extra-pc.sqfs")); extra[len(extra) // 2] ^= 0x55; put_fat(img, "::/heme/extra-pc.sqfs", bytes(extra))
    spoil(stranger)
    took = lambda: re.findall(r"HEME storage HEME-(?:BOOT|DATA): \w+ on (/dev/\w+)", m.text())
    refused = lambda: re.findall(r"HEME driver \S+: (?:Key was rejected|Required key not available|Operation not permitted|Bad message).*", m.text())
    try:
        m.drives = [(mine, "usb"), (stranger, "virtio late")]; m.start()
        seen = m.wait(r"HEME storage: (two disks have Heme on them|using the disk|.*HEME-BOOT: vfat on)", 60); time.sleep(3); m.settle("strange-1-two")
        check("with two copies of one stick in, neither is taken", seen and "two disks" in seen[0] and not took(), took() or (seen and seen[0]))
        m.ask("device_del", id="dev1"); check("the stranger taken out, its own disk is used", m.wait(r"HEME storage: only one disk has Heme now", 30) and m.wait(r"picture up", 60))
        time.sleep(4); m.settle("strange-2-own")
        check("both its parts, and nothing from the stranger", sorted(set(took())) == ["/dev/sda1", "/dev/sda2"], took())
        check("its own drivers are taken, and Linux loads them signed", "not the one this Heme was built with" not in m.text() and not refused(), refused())
        m.ask("system_powerdown"); m.ended()

        # As an installed disk is: a mark of its own on the table and on every start.
        shutil.copy(m.log, f"{out}/strange-1.log"); t = bytearray(open(mine, "rb").read(512)); t[440:444] = bytes.fromhex("5eed1e55")
        with open(mine, "r+b") as d: d.write(t)
        put_fat(mine, "::/limine.conf", get_fat(mine, "::/limine.conf").replace(b"heme.disk=48454d45", b"heme.disk=5eed1e55"))
        m.drives = [(mine, "usb"), (stranger, "virtio late")]; m.start()
        check("with a mark of its own it starts beside the stranger without asking", m.wait(r"picture up", 60) and "two disks" not in m.text())
        check("and takes nothing of the stranger's", sorted(set(took())) == ["/dev/sda1", "/dev/sda2"], took()); time.sleep(3); m.settle("strange-3-marked")
        m.ask("system_powerdown"); m.ended()

        shutil.copy(m.log, f"{out}/strange-2.log"); spoil(mine); m.drives = [(mine, "usb")]; m.start()
        check("its own drivers changed on the disk are refused", m.wait(r"is not the one this Heme was built with", 60))
        check("and it still starts, without them", m.wait(r"picture up", 60)); time.sleep(3); m.settle("strange-4-spoiled")
        m.ask("system_powerdown"); m.ended(); shutil.copy(m.log, f"{out}/strange-3.log")
    finally: m.stop()

def wav_samples(path):
    """The sound QEMU wrote, as (rate, mono samples): its header may say 0 bytes when QEMU didn't close it."""
    data = open(path, "rb").read()
    channels, rate, bits = struct.unpack("<H", data[22:24])[0], struct.unpack("<I", data[24:28])[0], struct.unpack("<H", data[34:36])[0]
    at = data.find(b"data") + 8; raw = data[at:]; raw = raw[:len(raw) // (2 * channels) * 2 * channels]
    if bits != 16: return rate, []
    both = struct.unpack(f"<{len(raw) // 2}h", raw)
    return rate, [sum(both[i:i + channels]) // channels for i in range(0, len(both), channels)]

def tones(rate, samples, piece=0.05):
    """The loud moments of a recording: (second, loudness, pitch by zero crossings) for each 50 ms that isn't quiet."""
    n, out = int(rate * piece), []
    for i in range(0, len(samples) - n, n):
        w = samples[i:i + n]; loud = (sum(x * x for x in w) / n) ** 0.5
        if loud > 300: out.append((i / rate, int(loud), int(sum(1 for a, b in zip(w, w[1:]) if (a < 0) != (b < 0)) / 2 / piece)))
    return out

def sound(name, out):
    """Sound on a PC that is only Heme, through QEMU's Intel HDA into a file, never a real speaker: a reminder rings
    in it, the volume changes by words and keys and is kept, off is off, and the microphone of a second codec is
    opened and heard (QEMU gives it silence)."""
    m = Machine("uefi", out, "console=ttyS0 heme.hear-test", touch=False); wav = f"{m.tmp}/heard.wav"
    m.more = ["-audiodev", f"wav,id=snd,path={wav}", "-audiodev", "none,id=mic", "-device", "intel-hda,id=hda",
              "-device", "hda-output,audiodev=snd,bus=hda.0", "-device", "hda-micro,audiodev=mic,bus=hda.0"]
    try:
        m.start(); found = m.wait(r"HEME sound: plays on ([^;]*); (.*)", 60); check("the sound card is found, and a microphone", found and "microphone on" in found[2], found and found[0])
        check("starts to a picture", re.search("picture up", m.text()) or m.wait("picture up", 60))
        check("the microphone is opened and heard", m.wait(r"HEME sound: heard (\d+) bytes from the microphone", 30) and int(re.search(r"heard (\d+) bytes", m.text())[1]) > 16000, re.findall(r"HEME sound: (?:listening|heard).*", m.text()))
        time.sleep(3); m.press("ret")
        m.type("louder\n"); check("louder in words", m.wait(r"HEME sound: volume 70\b", 10)); m.settle("sound-1-louder")
        m.press("esc"); m.type("remind me to water the plants in 1 minute\n"); time.sleep(1.5); m.settle("sound-2-draft"); m.press("y"); time.sleep(1)
        rang = m.wait(r"HEME sound: playing on", 90); time.sleep(8); m.settle("sound-3-ringing")
        check("the reminder rings through the card", rang, re.findall(r"HEME sound: .*", m.text())[-3:])
        m.press("ret"); time.sleep(3)  # done: it stops
        m.type("mute\n"); check("mute in words, and it says so", m.wait(r"HEME sound: volume 70, muted", 10)); m.settle("sound-4-muted")
        m.type("sound on\n"); time.sleep(2); check("and on again, as loud as before", len(re.findall(r"HEME sound: volume 70\r?\n", m.text())) == 2)
        m.ask("system_powerdown"); m.ended(60)
        rate, samples = wav_samples(wav); heard = tones(rate, samples)
        pitches = sorted(p for _, _, p in heard); middle = pitches[len(pitches) // 2] if pitches else 0
        check("the file holds a bell: loud moments with a steady pitch", len(heard) >= 4 and 300 < middle < 4000, f"{len(heard)} loud pieces of 50 ms in {len(samples) / max(rate, 1):.0f} s, pitch about {middle} Hz, at {[round(t, 1) for t, _, _ in heard[:6]]}")
        # Started again, the volume it had is kept.
        m.start(); check("the volume is kept across a start", m.wait(r"HEME sound: volume 70, as it was kept", 60))
        m.ask("system_powerdown"); m.ended(60)
    finally: m.stop()

class Releases:
    """Where updates come from, on this computer: keys made here, files signed here, every request kept."""
    def __init__(s, base_initramfs):
        sys.path.insert(0, HERE); import sign; s.sign = sign
        s.keys = tempfile.mkdtemp(prefix="heme-keys-"); s.site = tempfile.mkdtemp(prefix="heme-site-"); s.base = base_initramfs; s.asked = []
        s.key, s.other = f"{s.keys}/key", f"{s.keys}/other"
        s.public = subprocess.run([sys.executable, f"{HERE}/sign.py", "keygen", s.key], capture_output=True, text=True, check=True).stdout.strip()
        subprocess.run([sys.executable, f"{HERE}/sign.py", "keygen", s.other], capture_output=True, check=True)
        import http.server; site, asked = s.site, s.asked
        class Site(http.server.SimpleHTTPRequestHandler):
            def __init__(h, *a, **k): super().__init__(*a, directory=site, **k)
            def do_GET(h): asked.append((h.path, dict(h.headers))); super().do_GET()
            def log_message(h, *a): pass
        s.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Site); s.port = s.server.server_port
        threading.Thread(target=s.server.serve_forever, daemon=True).start()
    def init(s, version):
        path = f"{s.keys}/init-{version}"; shutil.copy(f"{ROOT}/out/heme-init-x64", path); s.sign.stamp(path, s.public, version); return open(path, "rb").read()
    def initramfs(s, version, init=None): return with_init(s.base, init or s.init(version))
    def offer(s, version, fat, initramfs, key=None, spoil=False):
        """Puts a release on the server, and gives its manifest."""
        names = []
        # Read once, from the new image: a later try may have emptied that place.
        s.rest = getattr(s, "rest", None) or [fat("mtype", f"::/heme/{f}") for f in ("vmlinuz", "extra-pc.sqfs")]
        for name, data in (("vmlinuz", s.rest[0]), ("initramfs", initramfs), ("extra-pc.sqfs", s.rest[1])):
            open(f"{s.site}/{name}", "wb").write(data); names.append(f"{s.site}/{name}")
        text = s.sign.manifest(key or s.key, version, "heme-image-pc", names)
        if spoil: b = bytearray(open(names[1], "rb").read()); b[-1] ^= 1; open(names[1], "wb").write(b)
        open(f"{s.site}/heme-image-pc.manifest", "w").write(text); return text.encode()
    def stop(s): s.server.shutdown(); shutil.rmtree(s.keys, ignore_errors=True); shutil.rmtree(s.site, ignore_errors=True)

def update(name, out):
    """Signed updates of an installed PC: asked, fetched into the second place, tried, kept or undone by themselves."""
    m = Machine("bios", out, "console=ttyS0", touch=False)
    def put(name, data):
        """A file on the data partition, as an earlier start would have left it."""
        table = open(m.disk, "rb").read(512)[446:510]; first, count = struct.unpack("<II", table[24:32]); part = f"{m.tmp}/part"
        with open(m.disk, "rb") as d, open(part, "wb") as o: d.seek(first * 512); o.write(d.read(count * 512))
        open(f"{m.tmp}/put", "wb").write(data); open(f"{m.tmp}/cmds", "w").write(f"rm /{name}\nwrite {m.tmp}/put /{name}\n")
        subprocess.run(["debugfs", "-w", "-f", f"{m.tmp}/cmds", part], capture_output=True, check=True)
        with open(m.disk, "r+b") as d: d.seek(first * 512); d.write(open(part, "rb").read())
    def put_fat(path, data): open(f"{m.tmp}/f", "wb").write(data); m.fat("mcopy", "-o", f"{m.tmp}/f", path)
    r = Releases(m.fat("mtype", "::/heme/initramfs"))
    try:
        put_fat("::/heme/initramfs", r.initramfs("0.2"))
        m.start(); check("a stamped image says its version and place", m.wait(r"HEME version 0\.2, place a", 90))
        m.wait("picture up", 60); time.sleep(5); m.ask("system_powerdown"); m.ended()
        check("without the setting updates, no request at all", not r.asked, r.asked)

        r.offer("0.3", m.fat, r.initramfs("0.3")); m.setting("updates", f"http://10.0.2.2:{r.port}\n")
        m.start(); check("allowed: it looks once, and finds 0.3", m.wait(r"HEME update: looked, found version 0\.3", 120))
        path, headers = r.asked[0] if r.asked else ("", {})
        check("the request tells nothing of who asks", path == "/heme-image-pc.manifest" and "User-Agent" not in headers, (path, headers))
        time.sleep(1); m.press("ret"); m.type("write notes/keep.txt remember me\n"); m.settle("update-1-typed"); m.ask("system_powerdown"); m.ended()
        n = len(r.asked)

        m.start(); check("the next start asks, before Heme starts", m.wait(r"HEME asks: Heme 0\.3 is here; you have 0\.2", 90)); m.settle("update-2-asked")
        m.press("ret")
        check("yes: fetched into the second place and started directly", m.wait(r"HEME update: starting version 0\.3 from place b", 180))
        check("the new one runs on trial", m.wait(r"HEME version 0\.3, place b, on trial", 120))
        check("it started well, and starts from now on", m.wait(r"HEME update: version 0\.3 started well, and starts from now on", 120))
        conf = m.fat("mtype", "::/limine.conf").decode()
        check("the bootloader starts the second place, with the first in the menu", "path: boot():/heme/b/vmlinuz" in conf.split("/Heme from before")[0] and "heme.slot=a" in conf and "console=ttyS0" in conf, conf)
        time.sleep(2); m.ask("system_powerdown"); m.ended()
        check("the copy of the ledger is gone", m.files("ledger.before-update")[0] == b"" and m.files("update.trial")[0] == b"")
        check("only the files were fetched", [p for p, _ in r.asked[n:]] == ["/vmlinuz", "/initramfs", "/extra-pc.sqfs"], r.asked[n:])
        m.start(); r1 = m.wait(r"HEME version (\S+), place (\w)", 90); r2 = m.wait(r"ledger (\w+), (\d+) bytes", 60)
        check("it starts again as 0.3 from place b, ledger and all", r1 and r1[1] == "0.3" and r1[2] == "b" and r2 and r2[1] == "restored", (r1 and r1[0], r2 and r2[0]))
        m.wait("picture up", 60); time.sleep(2); m.ask("system_powerdown"); m.ended()

        # The power went right after the bootloader was told, and before the copy of the ledger was cleared away.
        put("update.trial", b"0.3 b\n"); put("ledger.before-update", b"old")
        m.start(); check("a power cut after a good start undoes nothing", m.wait(r"HEME update: version 0\.3 had started well before the power went", 90))
        r3 = m.wait(r"ledger (\w+), (\d+) bytes", 60); check("and the ledger is the one from now", r3 and r3[1] == "restored" and int(r3[2]) >= int(r2[2]), r3 and r3[0])
        m.wait("picture up", 60); time.sleep(2); m.ask("system_powerdown"); m.ended()

        # A version whose first image has no program that starts: Linux gives up, and the machine starts again.
        broken = r.offer("0.4", m.fat, r.initramfs("0.4", init=b"#!/bin/sh\nexit 1\n")); put("update.offer", broken)
        m.start(); m.wait(r"HEME asks: Heme 0\.4 is here", 90); m.press("ret")
        check("a broken one is tried", m.wait(r"HEME update: starting version 0\.4 from place a", 180))
        why = m.ended(120); check("and the machine starts again by itself", why in ("guest-reset", "host-qmp-system-reset", "guest-panic") or why != "still on", why)
        m.start(); check("the version from before is back by itself", m.wait(r"HEME update: version 0\.4 didn't start well, the one from before is back", 90))
        check("it still starts from place b", m.wait(r"HEME version 0\.3, place b", 5) or "place b" in m.text())
        m.wait("picture up", 60); time.sleep(2); m.press("ret"); m.type("cat notes/keep.txt\n"); m.settle("update-3-back"); m.ask("system_powerdown"); m.ended()
        ledger, clean = m.files(); check("with the ledger as it was", b"remember me" in ledger and clean)
        check("the bootloader was never told about the broken one", "path: boot():/heme/b/vmlinuz" in m.fat("mtype", "::/limine.conf").decode().split("/Heme from before")[0])

        put("update.offer", r.offer("0.5", m.fat, r.initramfs("0.5"), spoil=True))
        m.start(); m.wait(r"HEME asks: Heme 0\.5 is here", 90); m.press("ret")
        check("a file that isn't what was signed: nothing changes", m.wait(r"HEME update: The new Heme could not be fetched whole, or wasn't what was signed", 180))
        m.wait("picture up", 60); time.sleep(2); m.ask("system_powerdown"); m.ended()

        put("update.offer", r.offer("0.6", m.fat, r.initramfs("0.6"), key=r.other))
        m.start(); m.wait(r"HEME version", 90); m.wait("picture up", 60)
        check("signed by another key: not even asked", "Heme 0.6 is here" not in m.text())
        time.sleep(2); m.ask("system_powerdown"); m.ended()

        put("update.offer", r.offer("0.1", m.fat, r.initramfs("0.1")))
        m.start(); m.wait("picture up", 90)
        check("an older one: not asked", "Heme 0.1 is here" not in m.text())
        time.sleep(2); m.ask("system_powerdown"); m.ended()
    finally: m.stop(); r.stop()

def guest(name, out):
    m = Machine(name, out)
    try:
        m.start(); end = time.time() + 60; p = None
        while time.time() < end and (p is None or p[0] < 1000 or colors(p) < 20): time.sleep(1); p = m.shot("1-start")
        time.sleep(3); a = m.settle("1-start"); check("the service shows Heme on a console of its own", colors(a) > 20, f"{colors(a)} colours")
        m.press("ret"); m.type("write notes/keep.txt remember me\n"); b = m.settle("2-typed"); check("typing works", changed(a, b) > 0.003, f"{changed(a, b):.1%}")
        m.press("alt", "f2"); time.sleep(1); check("the consoles leave its keys alone", colors(m.settle("3-alt-f2")) > 8)
        m.press("esc"); m.press("ret"); m.type("off\n"); why = m.ended(60); check("off switches the machine off through its own service", why == "guest-shutdown", why)
    finally: m.stop()

if __name__ == "__main__":
    name, out = sys.argv[1], os.path.abspath(sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, "out", "linux-shots"))
    os.makedirs(out, exist_ok=True)
    if name in ("arm64", "pi") and not shutil.which("qemu-system-aarch64"):
        sys.exit(subprocess.run([os.path.join(ROOT, "in.sh"), "python3", os.path.abspath(__file__), name, out], cwd=ROOT).returncode)
    print(f"== {name}", flush=True); {"simple": simple, "phone": phone, "turned": phone, "guest": guest, "locked": locked, "update": update, "wifi": wifi, "power": power, "stick": stick, "install": install, "strange": strange, "sound": sound}.get(name, whole)(name, out)
    print(f"== {name}: {bad} failed"); sys.exit(bad > 0)
