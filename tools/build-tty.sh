#!/bin/sh
# Builds static Linux programs for three CPUs, and one with the fake kernel for tty_test.py.
# Run inside the build container, after build-uefi.sh.
set -e
cd "$(dirname "$0")/.."
F="-O2 -std=gnu11 -ffreestanding -nostdlibinc -fno-stack-protector -fno-math-errno -fno-pic -Ibody/rt/inc -Ibody/rt -Wno-everything"
one() { # name, folder of the translated kernel, output, flags
  mkdir -p out/t/$1
  for s in $2/*.c body/rt/kernel.c body/tty/*.c; do (tools/cc $4 $F -I$2 -c $s -o out/t/$1/$(basename $s .c).o || touch out/t/failed) & done; wait
  [ ! -e out/t/failed ] && ld.lld -static -z separate-code -s -o $3 out/t/$1/*.o || touch out/t/failed
}
fake() {
  rm -rf out/fake && mkdir -p out/fake/c
  clang --target=wasm32-unknown-unknown -mno-simd128 -mno-bulk-memory -O1 -ffreestanding -fno-builtin -nostdlib -Wno-everything -Wl,--no-entry -Wl,--export=__wasm_call_ctors -o out/fake/heme.wasm tools/fake_kernel.c \
    && wasm2c out/fake/heme.wasm -n heme --disable-simd -o out/fake/c/heme.c || { touch out/t/failed; return; }
  one fake out/fake/c out/fake/heme-linux-x64 "-target x86_64-unknown-linux-gnu"
}
rm -rf out/t && mkdir -p out/t
one x64 out/c out/heme-linux-x64 "-target x86_64-unknown-linux-gnu" & one arm64 out/c out/heme-linux-arm64 "-target aarch64-unknown-linux-gnu" & one riscv64 out/c out/heme-linux-riscv64 "-target riscv64-unknown-linux-gnu -march=rv64gc -mabi=lp64d" & fake &
wait
[ ! -e out/t/failed ]
ls -la out/heme-linux-*
