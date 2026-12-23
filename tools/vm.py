#!/usr/bin/env python3
"""Boots the disk image in QEMU and drives it: vm.py ARCH OUTDIR STEP...
Steps: wait=SECONDS  serial=TEXT (wait for it)  type=TEXT  key=alt-ret  shot=NAME  reboot  off"""
import json, os, shutil, socket, subprocess, sys, time
arch, out, steps = sys.argv[1], sys.argv[2], sys.argv[3:]
img = os.environ.get("HEME_IMG", os.path.join(os.path.dirname(__file__), "../out/heme.img"))
os.makedirs(out, exist_ok=True)
tmp = f"/tmp/heme-{arch}-{os.getpid()}"; os.makedirs(tmp)
disk, log, qmp = f"{tmp}/disk.img", f"{out}/{arch}.log", f"{tmp}/qmp"
shutil.copy(img, disk)
usb = ["-device", "qemu-xhci", "-device", "usb-kbd", "-drive", f"if=none,id=d,format=raw,file={disk}", "-device", "usb-storage,drive=d"]
# x64: this OVMF sometimes hangs on USB storage under KVM before it loads anything (a blank disk does it too).
if arch == "x64": usb[-1] = "virtio-blk-pci,drive=d"
def flash(code, vars_): shutil.copy(vars_, f"{tmp}/vars"); return ["-drive", f"if=pflash,format=raw,readonly=on,file={code}", "-drive", f"if=pflash,format=raw,file={tmp}/vars"]
if arch == "x64":
    cmd = ["qemu-system-x86_64", "-machine", "q35", "-m", "512", "-vga", "std"] + flash("/usr/share/OVMF/OVMF_CODE_4M.fd", "/usr/share/OVMF/OVMF_VARS_4M.fd")
    cmd += ["-enable-kvm", "-cpu", "host"] if os.access("/dev/kvm", os.W_OK) else ["-cpu", "max"]
elif arch == "aa64":
    cmd = ["qemu-system-aarch64", "-machine", "virt", "-cpu", "cortex-a72", "-m", "512", "-device", "virtio-gpu-pci"] + flash("/usr/share/AAVMF/AAVMF_CODE.no-secboot.fd", "/usr/share/AAVMF/AAVMF_VARS.fd")
else:
    cmd = ["qemu-system-riscv64", "-machine", "virt", "-m", "512", "-device", "virtio-gpu-pci"] + flash("/usr/share/qemu-efi-riscv64/RISCV_VIRT_CODE.fd", "/usr/share/qemu-efi-riscv64/RISCV_VIRT_VARS.fd")
cmd += usb + ["-display", "none", "-net", "none", "-serial", f"file:{log}", "-qmp", f"unix:{qmp},server,wait=off"]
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
def text(): return open(log, errors="replace").read()
ok, seen = True, 0
def wait_for(t, limit=20 if arch == "x64" else 60):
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
    elif k == "reboot": ask("system_reset")
    elif k == "off":
        try: p.wait(30); print(arch, "powered itself off")
        except subprocess.TimeoutExpired: print(arch, "did not power off"); ok = False
    if not ok: break
if p.poll() is None: p.kill()
shutil.rmtree(tmp)
print(f"== {arch} serial"); print("\n".join(l for l in text().splitlines() if "HEME" in l))
sys.exit(0 if ok else 1)
