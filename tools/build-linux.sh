#!/bin/sh
# Builds out/heme-init-x64, out/heme-init-arm64, out/heme-linux-pc.img and out/heme-linux-arm64.img.
# Needs docker; run it on the host after tools/build-core.sh has made out/heme.wasm.
# tools/build-linux.sh [pc|arm64|init]: one image, or only the programs.
set -eu
cd "$(dirname "$0")/.."
image=${HEME_LINUX_IMAGE:-heme-linux-build}
[ -e out/heme.wasm ] || ./in.sh tools/build-core.sh
docker build -q -t "$image" linux >/dev/null
mkdir -p out/linux/c
./in.sh wasm2c out/heme.wasm -n heme --disable-simd --num-outputs=8 -o out/linux/c/heme.c
# The images are made without a network: everything came with the container.
run() { docker run --rm --network none -u "$(id -u):$(id -g)" -v "$PWD:$PWD" -w "$PWD" "$image" "$@"; }
run linux/compile.sh x64
run linux/compile.sh arm64
# A release: the maintainer's public key and the version go into the programs before they go into the images.
if [ -n "${HEME_UPDATE_KEY:-}" ]; then python3 tools/sign.py stamp out/heme-init-x64 out/heme-init-arm64 --public "$HEME_UPDATE_KEY" --version "${HEME_VERSION:?HEME_VERSION is needed with HEME_UPDATE_KEY}"; fi
for what in ${1:-pc arm64}; do case $what in init) ;; *) run linux/image.sh $what ;; esac; done
