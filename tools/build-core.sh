#!/bin/sh
# Builds the kernel into out/heme.wasm. Run inside the build container.
set -e
cd "$(dirname "$0")/../core"
export BLOOD_CPU=-mno-simd128
blood build heme.main --release --opt 2 --emit cdylib --target wasm32-unknown -o ../out/heme.raw.wasm
wasm-strip ../out/heme.raw.wasm -o ../out/heme.wasm
ls -la ../out/heme.wasm
