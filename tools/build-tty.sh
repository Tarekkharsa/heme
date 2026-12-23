#!/bin/sh
# Builds static Linux programs for three CPUs. Run inside the build container, after build-uefi.sh.
set -e
cd "$(dirname "$0")/.."
F="-O2 -std=gnu11 -ffreestanding -nostdlibinc -fno-stack-protector -fno-math-errno -fno-pic -Ibody/rt/inc -Ibody/rt -Iout/c -Wno-everything"
one() { # name, flags
  mkdir -p out/t/$1
  for s in out/c/*.c body/rt/kernel.c body/tty/main.c; do (clang $2 $F -c $s -o out/t/$1/$(basename $s .c).o || touch out/t/failed) & done; wait
  [ ! -e out/t/failed ] && ld.lld -static -z separate-code -s -o out/heme-linux-$1 out/t/$1/*.o
}
rm -rf out/t
one x64 "-target x86_64-unknown-linux-gnu" & one arm64 "-target aarch64-unknown-linux-gnu" & one riscv64 "-target riscv64-unknown-linux-gnu -march=rv64gc -mabi=lp64d" &
wait
[ ! -e out/t/failed ]
ls -la out/heme-linux-*
