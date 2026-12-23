#!/bin/sh
# Builds the hub into out/heme-hub, a static program for any x86-64 Linux.
# Run inside the build container.
set -e
cd "$(dirname "$0")/../hub"
mkdir -p ../out
# Blood aims at x86-64-v3 (AVX2) unless told otherwise.
export BLOOD_CPU=generic
# A package may not ask for a static link itself, so the compiler it calls adds that.
cc=$(mktemp)
trap 'rm -f "$cc"' EXIT
printf '#!/bin/sh\nexec clang -static -Wno-unused-command-line-argument "$@"\n' > "$cc"
chmod +x "$cc"
BLOOD_CC=$cc blood build hub.main --release -o ../out/heme-hub
llvm-objcopy --strip-all ../out/heme-hub
ls -la ../out/heme-hub
