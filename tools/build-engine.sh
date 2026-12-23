#!/bin/sh
# Builds a Blood package into an engine: tools/build-engine.sh DIR [OUT_DIR]
# Writes OUT_DIR/NAME.engine (out/ when left out), NAME being the folder's name: base64 text to
# keep in Heme as plugins/NAME.engine. DIR has to be inside this checkout.
set -e
root=$(cd "$(dirname "$0")/.." && pwd)
[ -f "$1/package.blood" ] || { echo "usage: tools/build-engine.sh DIR [OUT_DIR], with a package.blood in DIR" >&2; exit 2; }
dir=$(cd "$1" && pwd)
mkdir -p "${2:-$root/out}"
out=$(cd "${2:-$root/out}" && pwd)
command -v blood >/dev/null && command -v wasm-strip >/dev/null || exec "$root/in.sh" "$root/tools/build-engine.sh" "$dir" "$out"

name=$(basename "$dir")
case "$name" in *[!a-z0-9-]* | "") echo "$name: an engine's name is lower-case letters, digits and -" >&2; exit 2 ;; esac
entry=$(sed -n 's/^ *entry: *"\([^"]*\)".*/\1/p' "$dir/package.blood")
[ -n "$entry" ] || { echo "$dir/package.blood names no entry" >&2; exit 2; }
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$dir"
# The kernel's interpreter knows whole numbers only: no SIMD.
export BLOOD_CPU=-mno-simd128
blood build "$entry" --release --opt s --emit cdylib --target wasm32-unknown -o "$tmp/raw.wasm"
wasm-strip "$tmp/raw.wasm" -o "$tmp/engine.wasm"
size=$(wc -c < "$tmp/engine.wasm")
# MAX_ENGINE in core/engine.blood.
[ "$size" -le 262144 ] || { echo "$name is $size bytes, and an engine may be 262144" >&2; exit 1; }
base64 -w 76 "$tmp/engine.wasm" > "$out/$name.engine"
echo "$out/$name.engine: $size bytes of WebAssembly, $(wc -c < "$out/$name.engine") as text"
