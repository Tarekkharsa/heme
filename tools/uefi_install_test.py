#!/usr/bin/env python3
"""Tests the setup screen on made-up disks: uefi_install_test.py [ARCH...]
x64 runs here, aa64 and rv64 in the build container. Only files under out/install-ARCH are written."""
import hashlib, itertools, os, random, re, shutil, struct, subprocess, sys, threading, uuid, zlib
here = os.path.dirname(os.path.abspath(__file__)); root = os.path.dirname(here)
archs = sys.argv[1:] or ["x64", "aa64", "rv64"]
if len(archs) > 1:
    # The host may have no FAT tools, so every disk is made and inspected in the container (see `tool`).
    runs = [(a, subprocess.Popen(([] if a == "x64" else [f"{root}/in.sh"]) + ["python3", "tools/uefi_install_test.py", a], cwd=root, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)) for a in archs]
    for a, p in runs: print(p.communicate()[0], end="")
    sys.exit(any(p.returncode for _, p in runs))
arch = archs[0]; out = f"{root}/out/install-{arch}"
shutil.rmtree(out, ignore_errors=True); os.makedirs(out)
boot = {"x64": "BOOTX64", "aa64": "BOOTAA64", "rv64": "BOOTRISCV64"}[arch] + ".EFI"
inside = "ide-hd" if arch == "x64" else "nvme"
MB = 1 << 20; ESP, MSR, DATA = "C12A7328-F81F-11D2-BA4B-00A0C93EC93B", "E3C9E316-0B5C-4DB8-817D-F92DF00215AE", "EBD0A0A2-B9E5-4433-87C0-68B6B72699C7"
failed = False
def check(what, ok, more=""):
    global failed
    failed = failed or not ok
    print(f"{arch}: {'ok  ' if ok else 'FAIL'} {what}{'' if ok else ' ' + str(more)}", flush=True); return ok
def tool(*cmd, ok=True):
    r = subprocess.run(([] if shutil.which(cmd[0]) else [f"{root}/in.sh"]) + list(cmd), capture_output=True, cwd=root)
    if ok and r.returncode: sys.exit(f"{cmd}: {r.stderr.decode()}")
    return r
def disk(name, parts, size):
    """A GPT disk: parts are (type, name, first MB, MB, contents)."""
    path = f"{out}/{name}.img"; last = size * MB // 512 - 1; rnd = random.Random(name)
    def uid(): return uuid.UUID(int=rnd.getrandbits(128), version=4).bytes_le
    ents = b"".join(struct.pack("<16s16sQQQ72s", uuid.UUID(t).bytes_le, uid(), at * 2048, (at + n) * 2048 - 1, 0, label.encode("utf-16le")) for t, label, at, n, _ in parts).ljust(16384, b"\0")
    me = uid()
    def head(at, other, table):
        h = lambda c: struct.pack("<8sIIIIQQQQ16sQIII", b"EFI PART", 0x10000, 92, c, 0, at, other, 34, last - 33, me, table, 128, 128, zlib.crc32(ents))
        return h(zlib.crc32(h(0))).ljust(512, b"\0")
    with open(path, "wb") as f:
        f.truncate(size * MB)
        f.write((bytes(446) + struct.pack("<B3sB3sII", 0, b"\0\2\0", 0xEE, b"\xff\xff\xff", 1, last)).ljust(510, b"\0") + b"\x55\xaa" + head(1, last, 2) + ents)
        f.seek((last - 32) * 512); f.write(ents + head(last, 1, last - 32))
        for _, _, at, n, data in parts:
            if data: f.seek(at * MB); f.write(data)
    return path
def windows(name, esp=100, room=True):
    """What a PC with Windows looks like to us."""
    rnd = random.Random(name); fat = f"{out}/{name}.fat"
    with open(fat, "wb") as f: f.truncate(esp * MB)
    tool("mkfs.fat", "-F", "32", "-s", "1", "-n", "SYSTEM", fat)
    files = {"/EFI/Microsoft/Boot/bootmgfw.efi": rnd.randbytes(1500000), "/EFI/Microsoft/Boot/BCD": rnd.randbytes(30000), "/EFI/BOOT/" + boot: rnd.randbytes(1500000), "/EFI/Dell/logs/a.txt": b"vendor"}
    if not room: files["/EFI/Microsoft/fill.bin"] = rnd.randbytes((esp - 12) * MB)
    tool("mmd", "-i", fat, "::/EFI", "::/EFI/Microsoft", "::/EFI/Microsoft/Boot", "::/EFI/BOOT", "::/EFI/Dell", "::/EFI/Dell/logs")
    for k, v in files.items():
        with open(f"{fat}.one", "wb") as f: f.write(v)
        tool("mcopy", "-i", fat, f"{fat}.one", "::" + k)
    d = disk(name, [(ESP, "EFI system partition", 1, esp, open(fat, "rb").read()), (MSR, "Microsoft reserved partition", 1 + esp, 16, rnd.randbytes(MB)),
                    (DATA, "Basic data partition", 17 + esp, 300, b"\xebR\x90NTFS    " + rnd.randbytes(40 * MB))], 600)
    os.remove(fat); os.remove(f"{fat}.one"); return d
def files(path):
    """Every file on the disk's first partition, by content."""
    got = f"{path}.files"; shutil.rmtree(got, ignore_errors=True); os.makedirs(got)
    tool("mcopy", "-s", "-n", "-i", f"{path}@@1M", "::/", got, ok=False)
    return {os.path.relpath(os.path.join(d, f), got): hashlib.sha256(open(os.path.join(d, f), "rb").read()).hexdigest() for d, _, fs in os.walk(got) for f in fs}
def folders(path): return tool("mdir", "-b", "-i", f"{path}@@1M", "::/EFI").stdout.decode().split()
def outside(path, esp=100):
    """The hash of everything that is not the EFI partition: tables, the other partitions, the gaps."""
    h = hashlib.sha256()
    with open(path, "rb") as f: h.update(f.read(MB)); f.seek((1 + esp) * MB); h.update(f.read())
    return h.hexdigest()
def whole(path): return hashlib.sha256(open(path, "rb").read()).hexdigest()
runs = itertools.count(1)
def vm(steps, *opts, image="heme-install.img"):
    """Drives the machine and answers with all it said, without the terminal's colour codes."""
    to = f"{out}/run{next(runs)}-{threading.current_thread().name}"
    r = subprocess.run([sys.executable, f"{here}/vm.py", "--patience=60", *opts, arch, to, *steps], env=dict(os.environ, HEME_IMG=f"{out}/{image}"), capture_output=True, text=True)
    text = re.sub(r"\x1b\[[0-9;]*[A-Za-z]", "", open(f"{to}/{arch}.log", errors="replace").read()).replace("\r", "")
    open(f"{to}/said.txt", "w").write(text + "\n====\n" + r.stdout + r.stderr)
    return r.returncode == 0, text
def order(vars_):
    """The start list as the firmware's own store holds it: only the newest copy of each entry counts."""
    raw = open(vars_, "rb").read(); found = {}
    for m in re.finditer(rb"\xaa\x55(.)\x00", raw, re.S):   # EDK2's record: state 0x3f is a live one
        at = m.start()
        if m[1] != b"\x3f": continue
        name_n, data_n = struct.unpack_from("<II", raw, at + 36)
        if not 2 <= name_n < 512 or data_n > 65536: continue
        name = raw[at + 60:at + 60 + name_n].decode("utf-16le", "replace").rstrip("\0")
        if raw[at + 44:at + 60] == uuid.UUID("8be4df61-93ca-11d2-aa0d-00e098032b8c").bytes_le: found[name] = raw[at + 60 + name_n:at + 60 + name_n + data_n]
    o = found.get("BootOrder", b"")
    return [found.get("Boot%04X" % n, b"")[6:].decode("utf-16le", "replace").split("\0")[0] for n in struct.unpack(f"<{len(o) // 2}H", o)]

MENU, UP = "serial=Press a number.", "serial=HEME desktop up"
LISTED, GONE, TAKEN = "serial=It is in the start list.", "serial=Heme is gone from that disk.", "serial=Take the stick out"
# The stick with the marker, so that setup opens by itself.
shutil.copy(f"{root}/out/heme.img", f"{out}/heme-install.img")
open(f"{out}/one", "w").write("setup"); tool("mcopy", "-i", f"{out}/heme-install.img@@1M", f"{out}/one", "::/heme-install")
stick = whole(f"{out}/heme-install.img")

def beside():
    win = windows("windows"); vars_ = f"{out}/vars"; at = f"--disk={win},{inside}", f"--vars={vars_}"
    before, before_out, before_all = files(win), outside(win), whole(win)
    check("the made-up Windows disk is as meant", len(before) == 4 and folders(win))

    ok, said = vm([MENU, "type=1", "serial=change nothing: ", "key=esc", "serial=Nothing was changed", "key=ret", MENU, "type=3", "serial=Type ERASE", "shot=erase", "type=erase\\n", "serial=Nothing was changed", "key=ret",
                   MENU, "type=3", "serial=Type ERASE", "type=ERASE\\n", "serial=disk to erase: ", "type=2\\n", "serial=Nothing was changed", "key=ret",
                   MENU, "type=3", "serial=Type ERASE", "type=ERASE\\n", "serial=disk to erase: ", "type=\\n", "serial=Nothing was changed", "key=ret",
                   MENU, "type=2", "serial=was not put beside", "key=ret", MENU, "type=4", UP], *at)
    check("turning back everywhere, and Heme then starts", ok)
    check("a wrong word, a wrong number or none changes nothing at all", whole(win) == before_all)
    offers = said.split("Use a whole disk\n")[1].split("Type ERASE")[0]
    check("the one disk inside is offered, with its size and partitions", "  1   629 MB" in offers and all(x in offers for x in ("EFI system", "Microsoft reserved", "Windows data", "Basic data partition")), offers)
    check("the disk Heme started from is not", "  2   " not in offers and '"Heme"' not in offers, offers)

    ok, _ = vm([MENU, "type=1", "serial=change nothing: ", "type=2\\n", LISTED, "shot=beside", "key=ret"], *at)
    after = files(win); mine = {k for k in after if k not in before}
    check("beside: done", ok); check("beside: only its own folder is new", mine == {"EFI/heme/heme.efi", "EFI/heme/beside.txt"}, mine)
    check("beside: every other file is the same", {k: v for k, v in after.items() if k in before} == before)
    check("beside: every other partition and the tables are the same", outside(win) == before_out)
    check("beside: the start list has Heme last, as chosen", order(vars_)[-1:] == ["Heme"], order(vars_))
    ok, _ = vm([MENU, "type=1", "serial=change nothing: ", "type=1\\n", LISTED, "key=ret"], *at)
    check("beside again, first this time: Heme is there once, first", ok and order(vars_)[:1] == ["Heme"] and order(vars_).count("Heme") == 1, order(vars_))
    ok, said = vm([UP, "wait=2", "key=alt-ret", "wait=1", "type=write kept.txt yes\\n", "wait=3", "type=off\\n", "off"], "--no-stick", *at)
    check("beside: starts from the disk without the stick", ok, said)
    ok, said = vm([UP, "key=alt-ret", "wait=1", "type=off\\n", "off"], "--no-stick", *at)
    check("beside: finds its ledger again, in its own folder", ok and "ledger restored" in said and any("ledger" in k for k in files(win)) and folders(win) and not any(k.startswith("heme-") for k in files(win)))

    # Heme is first in the list, so the one on the disk starts and removes itself. After that the
    # firmware is back to the disk's own loader, which is made up here and so fails to load.
    ok, _ = vm([UP, "key=f12", MENU, "type=2", "serial=to go on: ", "type=remove\\n", "serial=Nothing was changed", "key=ret", MENU, "type=2", "serial=to go on: ", "type=REMOVE\\n", GONE, "key=ret", "serial=failed to load"], *at)
    check("remove: done, and the computer starts without it", ok); check("remove: the files are what they were", files(win) == before and not any("heme" in x.lower() for x in folders(win)), folders(win))
    check("remove: every other partition and the tables are the same", outside(win) == before_out)
    check("remove: Heme is off the start list", "Heme" not in order(vars_), order(vars_))

def small():
    d = windows("small", 40, room=False); was = whole(d)
    ok, _ = vm([MENU, "type=1", "serial=Not enough room", "key=ret"], f"--disk={d},{inside}")
    check("no room on the EFI partition: says so, changes nothing", ok and whole(d) == was)

def whole_disk():
    win = windows("first"); at = f"--disk={win},{inside}", f"--vars={out}/vars-whole"
    other = f"{out}/other.img"; shutil.copy(win, other); was = whole(other)
    usb = f"{out}/usb.img"; shutil.copy(win, usb); usb_was = whole(usb)
    ok, said = vm([MENU, "type=3", "serial=Type ERASE", "type=ERASE\\n", "serial=disk to erase: ", "type=1\\n", TAKEN, "key=ret", "wait=1"], *at, f"--disk={other},nvme",
                  f"--qemu=-drive if=none,id=u,format=raw,file={usb} -device usb-storage,drive=u")
    offers = said.split("Use a whole disk\n")[1].split("Type ERASE")[0]
    check("whole disk: done", ok); check("whole disk: two disks offered, the USB one not", "  2   " in offers and "  3   " not in offers and "unknown" not in offers and "?" not in offers, offers)
    one = [x for x in (win, other) if "heme.efi" in " ".join(files(x))]
    check("whole disk: exactly the chosen one was taken", len(one) == 1 and whole(usb) == usb_was)
    new = one[0] if one else win; rest = other if new == win else win
    check("whole disk: the other disk is byte for byte the same", whole(rest) == was)
    check("whole disk: holds Heme and nothing else", {k for k in files(new)} == {f"EFI/BOOT/{boot}", "EFI/heme/heme.efi"}, files(new))
    with open(new, "rb") as f: f.seek(MB); fat = f.read((os.path.getsize(new) // MB - 3) * MB)
    open(f"{out}/new.fat", "wb").write(fat); r = tool("fsck.fat", "-n", f"{out}/new.fat", ok=False)
    check("whole disk: the file system passes fsck", r.returncode == 0, r.stdout.decode())
    ok, said = vm([UP, "key=alt-ret", "wait=2", "type=off\\n", "off"], "--no-stick", f"--disk={new},{inside}")
    check("whole disk: starts on a computer that has no start list for it", ok, said)
    ok, said = vm([UP, "key=alt-ret", "wait=1", "type=off\\n", "off"], "--no-stick", f"--disk={new},{inside}")
    check("whole disk: and keeps its ledger", ok and "ledger restored" in said)

def keys():
    plain = f"{out}/plain.img"; shutil.copy(f"{root}/out/heme.img", plain)
    ok, said = vm([UP, "key=f12", MENU, "type=4", "wait=1", "shot=back", "key=alt-ret", "wait=1", "type=crash\\n", "serial=HEME restarted"], image="plain.img")
    check("F12 right after the start opens setup, and the desktop comes back", ok, said)
    ok, said = vm([UP, "wait=3", "key=f12", "wait=1"], image="plain.img")
    check("F12 later does not, and nothing opens by itself", ok and "Heme setup" not in said)

jobs = [threading.Thread(target=f, name=f.__name__) for f in (beside, small, whole_disk, keys)]
def broke(e): check(f"the test itself, in {e.thread.name}", False, f"{e.exc_type.__name__}: {e.exc_value}")
threading.excepthook = broke
for j in jobs: j.start()
for j in jobs: j.join()
check("the stick itself was never written", whole(f"{out}/heme-install.img") == stick)
for f in os.listdir(out):
    if f.endswith((".img", ".fat")): os.remove(os.path.join(out, f))
sys.exit(failed)
