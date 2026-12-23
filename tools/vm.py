#!/usr/bin/env python3
"""Boots the disk image in QEMU and drives it: vm.py [OPTION...] ARCH OUTDIR STEP...
Steps: wait=SECONDS  serial=TEXT (wait for it)  type=TEXT  key=alt-ret  shot=NAME  reboot  off
       point=COL,ROW (move the pointer to that cell)  down  up  click=COL,ROW   (these need --pointer)
Options: --net[=virtio|e1000|...]  a network card; the guest reaches this machine at 10.0.2.2
         --pointer                 a USB tablet
         --rng                     a random device; without one ARM64 and RISC-V have no seed, so no circle; --net brings it too
         --join=TEXT               puts TEXT on the disk as \\heme-join
         --patience=SECONDS        how long serial= waits, 20 on x64 and 60 on the others
         --qemu=ARGS               more QEMU arguments"""
import json, os, shlex, shutil, socket, subprocess, sys, time
opts = dict(a[2:].partition("=")[::2] for a in sys.argv[1:] if a.startswith("--"))
if set(opts) - {"net", "pointer", "rng", "join", "patience", "qemu"}: sys.exit(__doc__)
arch, out, *steps = [a for a in sys.argv[1:] if not a.startswith("--")]
img = os.environ.get("HEME_IMG", os.path.join(os.path.dirname(__file__), "../out/heme.img"))
os.makedirs(out, exist_ok=True)
tmp = f"/tmp/heme-{arch}-{os.getpid()}"; os.makedirs(tmp)
disk, log, qmp = f"{tmp}/disk.img", f"{out}/{arch}.log", f"{tmp}/qmp"
shutil.copy(img, disk)
if "join" in opts:
    with open(f"{tmp}/join", "w") as j: j.write(opts["join"])
    mcopy = ["mcopy", "-o", "-i", f"{disk}@@1M", f"{tmp}/join", "::/heme-join"]   # gpt.py puts the partition at 1 MB
    if not shutil.which("mcopy"): mcopy = ["docker", "run", "--rm", "-u", f"{os.getuid()}:{os.getgid()}", "-v", f"{tmp}:{tmp}", os.environ.get("HEME_IMAGE", "heme-build")] + mcopy
    subprocess.run(mcopy, check=True)
usb = ["-device", "qemu-xhci", "-device", "usb-kbd", "-drive", f"if=none,id=d,format=raw,file={disk}", "-device", "usb-storage,drive=d,id=disk"]
# x64: this OVMF sometimes hangs on USB storage under KVM before it loads anything (a blank disk does it too).
if arch == "x64": usb[-1] = "virtio-blk-pci,drive=d,id=disk"
def flash(code, vars_): shutil.copy(vars_, f"{tmp}/vars"); return ["-drive", f"if=pflash,format=raw,readonly=on,file={code}", "-drive", f"if=pflash,format=raw,file={tmp}/vars"]
if arch == "x64":
    cmd = ["qemu-system-x86_64", "-machine", "q35", "-m", "512", "-vga", "std"] + flash("/usr/share/OVMF/OVMF_CODE_4M.fd", "/usr/share/OVMF/OVMF_VARS_4M.fd")
    cmd += ["-enable-kvm", "-cpu", "host"] if os.access("/dev/kvm", os.W_OK) else ["-cpu", "max"]
elif arch == "aa64":
    cmd = ["qemu-system-aarch64", "-machine", "virt", "-cpu", "cortex-a72", "-m", "512", "-device", "virtio-gpu-pci"] + flash("/usr/share/AAVMF/AAVMF_CODE.no-secboot.fd", "/usr/share/AAVMF/AAVMF_VARS.fd")
else:
    cmd = ["qemu-system-riscv64", "-machine", "virt", "-m", "512", "-device", "virtio-gpu-pci"] + flash("/usr/share/qemu-efi-riscv64/RISCV_VIRT_CODE.fd", "/usr/share/qemu-efi-riscv64/RISCV_VIRT_VARS.fd")
net = ["-net", "none"]
if "net" in opts:
    card = opts["net"] or "virtio"
    # An empty ROM leaves the virtio card to the firmware's own driver. The others only work with their ROM.
    net = ["-netdev", "user,id=n", "-device", "virtio-net-pci,netdev=n,romfile=" if card == "virtio" else f"{card},netdev=n"]
if "net" in opts or "rng" in opts: net += ["-device", "virtio-rng-pci"]
if "pointer" in opts: usb += ["-device", "usb-tablet"]
cmd += usb + net + shlex.split(opts.get("qemu", "")) + ["-display", "none", "-serial", f"file:{log}", "-qmp", f"unix:{qmp},server,wait=off"]
p = subprocess.Popen(cmd, stderr=open(f"{out}/{arch}.err", "w"))
for _ in range(100):
    try: s = socket.socket(socket.AF_UNIX); s.connect(qmp); break
    except OSError: time.sleep(0.05)
f = s.makefile("rw"); f.readline()
def ask(c, **a):
    f.write(json.dumps({"execute": c, "arguments": a}) + "\n"); f.flush()
    while True:
        r = json.loads(f.readline())
        if "return" in r or "error" in r: return r
ask("qmp_capabilities")
NAMES = {" ": "spc", "\n": "ret", ".": "dot", "/": "slash", "-": "minus", ",": "comma", "'": "apostrophe", ";": "semicolon", "=": "equal"}
UP = {"?": "slash", "!": "1", "@": "2", ":": "semicolon", "_": "minus", '"': "apostrophe", "|": "backslash"}
gap = 0.012 if arch == "x64" else 0.05
def press(keys):
    ask("send-key", keys=[{"type": "qcode", "data": k} for k in keys], **{"hold-time": 12 if arch == "x64" else 40}); time.sleep(gap + (0.02 if arch == "x64" else 0.05))
def send(*events): ask("input-send-event", events=list(events)); time.sleep(gap + 0.05)
def button(down): send({"type": "btn", "data": {"down": down, "button": "left"}})
def point(v):
    w, h = map(int, text().split("HEME desktop up ")[-1].split(",")[0].split("x"))
    cell = 20 if w >= 2400 else 10
    at = [(int(c) + 0.5) * size * 32768 / whole for c, size, whole in zip(v.split(","), (cell, 2 * cell), (w, h))]
    send(*({"type": "abs", "data": {"axis": a, "value": int(p)}} for a, p in zip("xy", at)))
def text(): return open(log, errors="replace").read()
ok, seen = True, 0
def wait_for(t, limit=float(opts.get("patience", 20 if arch == "x64" else 60))):
    global seen
    end = time.time() + limit
    while time.time() < end and p.poll() is None:
        at = text().find(t, seen)
        if at >= 0: seen = at + len(t); return True
        time.sleep(0.05)
    if text().find(t, seen) >= 0: return True   # it was the machine's last word
    print(f"{arch}: never saw {t!r}"); return False
for st in steps:
    k, _, v = st.partition("=")
    if k == "wait": time.sleep(float(v))
    elif k == "serial": ok = wait_for(v) and ok
    elif k == "type":
        for c in v.replace("\\n", "\n"):
            press([NAMES[c]] if c in NAMES else ["shift", UP[c]] if c in UP else ["shift", c.lower()] if c.isupper() else [c])
    elif k == "key": press(v.split("-"))
    elif k == "shot": print(arch, v, ask("screendump", filename=os.path.abspath(f"{out}/{arch}-{v}.png"), format="png"))
    elif k == "point": point(v)
    elif k == "down": button(True)
    elif k == "up": button(False)
    elif k == "click": point(v); button(True); button(False)
    elif k == "reboot": ask("system_reset")
    elif k == "off":
        try: p.wait(30); print(arch, "powered itself off")
        except subprocess.TimeoutExpired: print(arch, "did not power off"); ok = False
    if not ok: break
if p.poll() is None: p.kill()
shutil.rmtree(tmp)
print(f"== {arch} serial"); print("\n".join(l for l in text().splitlines() if "HEME" in l))
sys.exit(0 if ok else 1)
