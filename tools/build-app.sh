#!/bin/sh
# Builds apps/NAME into out/NAME.wasm. Run inside the build container.
set -e
cd "$(dirname "$0")/../apps/$1"
export BLOOD_CPU=-mno-simd128
blood build $1.main --release --opt s --emit cdylib --target wasm32-unknown -o ../../out/$1.raw.wasm
wasm-strip ../../out/$1.raw.wasm -o ../../out/$1.wasm
