#!/usr/bin/env python3
"""Picks modules and their firmware for the image: pick.py KERNEL_TREE RELEASE LIST BASE EXTRA
BASE gets lib/modules/RELEASE and lib/firmware; EXTRA gets modules and firmware. Which firmware is
needed is what the modules themselves name."""
import fnmatch, glob, gzip, lzma, os, re, shutil, subprocess, sys
tree, release, listing, base, extra = sys.argv[1:]
src = f"{tree}/lib/modules/{release}"
parts, part = {"base": ([], []), "extra": ([], [])}, None
for line in open(listing):
    line = line.strip()
    if line.startswith("["): part = parts[line[1:-1]]
    elif line and line[0] != "#": part[line[0] == "-"].append("kernel/" + line.lstrip("-"))
def plain(path): return re.sub(r"\.(gz|xz|zst)$", "", path)
needs, real = {}, {}
for line in open(f"{src}/modules.dep"):
    name, _, rest = line.partition(":")
    real[plain(name)] = name
    needs[plain(name)] = [plain(d) for d in rest.split()]
def fits(path, patterns): return any(fnmatch.fnmatch(path, p) or fnmatch.fnmatch(path, p + "/*") for p in patterns)
def chosen(which):
    want, avoid = parts[which]
    first = {p for p in needs if fits(p, want) and not fits(p, avoid)}
    return first | {d for p in first for d in needs[p]}
in_base = chosen("base")
in_extra = chosen("extra") - in_base
to_base = f"{base}/lib/modules/{release}"
os.makedirs(to_base, exist_ok=True); os.makedirs(f"{extra}/modules", exist_ok=True)
def unpack(path, to):
    os.makedirs(os.path.dirname(to), exist_ok=True)
    raw = open(f"{src}/{real[path]}", "rb").read()
    raw = gzip.decompress(raw) if real[path].endswith("gz") else lzma.decompress(raw) if real[path].endswith("xz") else raw
    open(to, "wb").write(raw)
# The lists cover both parts, and modules in [extra] are found through one link.
for p in in_base: unpack(p, f"{to_base}/{p}")
for p in in_extra: unpack(p, f"{to_base}/extra/{p}")
for f in ("modules.order", "modules.builtin", "modules.builtin.modinfo"): shutil.copy(f"{src}/{f}", to_base)
subprocess.run(["depmod", "-b", base, release], check=True)
shutil.copytree(f"{to_base}/extra", f"{extra}/modules", dirs_exist_ok=True); shutil.rmtree(f"{to_base}/extra")
os.symlink("/extra/modules", f"{to_base}/extra")
for f in os.listdir(to_base):
    if f.startswith("modules.") and f not in ("modules.dep", "modules.alias", "modules.softdep"): os.remove(f"{to_base}/{f}")

store = f"{tree}/lib/firmware"
def firmware(paths, root, to):
    count = 0; missing = []
    for p in sorted(paths):
        out = subprocess.run(["modinfo", "-F", "firmware", f"{root}/{p}"], capture_output=True, text=True, check=True).stdout
        for want in out.split():
            m = re.fullmatch(r"(iwlwifi-.*-)(\d+)\.ucode", want)
            if m:  # the driver takes the newest it knows; the package may only have older ones
                have = [(int(n[1]), f) for d in ("", "intel/iwlwifi/") for f in glob.glob(f"{store}/{d}{glob.escape(m[1])}*.ucode*") if (n := re.search(r"-(\d+)\.ucode", f)) and int(n[1]) <= int(m[2])]
                found = [f for _, f in sorted(have)[-1:]]
            else: found = glob.glob(f"{store}/{want}") + glob.glob(f"{store}/{want}.zst")
            if not found: missing.append(want)
            for f in found:
                if os.path.isdir(f): continue
                name = os.path.relpath(f, store); goal = f"{to}/{name}"
                # iwlwifi is asked for without the folder the package may keep it in
                if m: goal = f"{to}/{os.path.basename(f)}"
                if not os.path.exists(goal): os.makedirs(os.path.dirname(goal), exist_ok=True); shutil.copy(os.path.realpath(f) if os.path.islink(f) else f, goal); count += 1
    return count, missing
a = firmware(in_base, to_base, f"{base}/lib/firmware")
b = firmware(in_extra, f"{extra}/modules", f"{extra}/firmware")
for f in glob.glob(f"{store}/regulatory.db*"): os.makedirs(f"{extra}/firmware", exist_ok=True); shutil.copy(f, f"{extra}/firmware")
print(f"{release}: {len(in_base)} modules and {a[0]} firmware files in the first image, {len(in_extra)} and {b[0]} in the second")
with open(f"{extra}/firmware-not-included.txt", "w") as out: out.write("\n".join(sorted(set(a[1] + b[1]))) + "\n")
