#!/bin/sh
# Puts what a release hands out into out/release/, with its checksums: the Linux bundles that install.sh fetches, and
# the Windows programs and the Android app when they are built. Whoever gets a copy gets the notices with it (THIRD-PARTY.md).
# The images for a whole computer stay out: the Linux ones hold GPL parts, whose source has to go with them.
set -eu
cd "$(dirname "$0")/.."
to=out/release
rm -rf "$to"; mkdir -p "$to"
for cpu in x64 arm64; do
  at=$to/bundle/$cpu/heme-os
  mkdir -p "$at/out"
  cp heme LICENSE THIRD-PARTY.md SECURITY.md "$at/"; cp -r licenses "$at/"
  git ls-files companion bring browse | while read -r f; do mkdir -p "$at/$(dirname "$f")"; cp -p "$f" "$at/$f"; done
  cp "out/heme-linux-$cpu" out/heme.html "$at/out/"
  # The hub is made for x86-64 alone so far. Without it Heme starts by itself.
  if [ $cpu = x64 ]; then cp out/heme-hub "$at/out/"; fi
  python3 - "$at/icon.png" <<'P'
import base64, re, sys
open(sys.argv[1], "wb").write(base64.b64decode(re.search(r'id="icon"[^>]*base64,([^"]+)', open("out/heme.html").read(200000))[1]))
P
  git describe --always --dirty >"$at/heme-os"
  tar -C "$to/bundle/$cpu" --sort=name --owner=0 --group=0 --numeric-owner --mtime="@$(git log -1 --format=%ct)" -cf - heme-os | gzip -9n >"$to/heme-linux-$cpu.tar.gz"
done
rm -r "$to/bundle"
for f in heme-windows-x64.exe heme-windows-arm64.exe heme.apk; do if [ -e "out/$f" ]; then cp "out/$f" "$to/"; fi; done
tar --sort=name --owner=0 --group=0 --mtime="@$(git log -1 --format=%ct)" -cf - LICENSE THIRD-PARTY.md licenses | gzip -9n >"$to/licences.tar.gz"
(cd "$to" && sha256sum -- * >SHA256SUMS)
ls -l "$to"
