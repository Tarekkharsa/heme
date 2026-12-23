#!/bin/sh
# Compiles heme-init for one CPU, inside the image's own container: compile.sh x64|arm64
# A static musl program: getaddrinfo, getifaddrs and the kernel's headers for DRM and evdev are
# worth more here than the few kilobytes that a program without a C library would save.
set -e
cd "$(dirname "$0")/.."
case "$1" in x64) cpu=x86_64 ;; arm64) cpu=aarch64 ;; *) exit 2 ;; esac
root=/opt/$cpu/sysroot out=out/linux/$1
CC="clang-22 --target=$cpu-alpine-linux-musl --sysroot=$root --gcc-toolchain=$root/usr"
mkdir -p $out; rm -f $out/*.o $out/failed
python3 body/linux/font.py core/font.blood out/linux/font.h
for s in out/linux/c/*.c body/rt/kernel.c; do
  ($CC -O2 -std=gnu11 -ffreestanding -fno-math-errno -Ibody/rt/inc -Ibody/rt -Iout/linux/c -nostdlibinc -Wno-everything -c $s -o $out/$(basename $s .c).o || touch $out/failed) &
done
for s in body/linux/*.c; do
  ($CC -O2 -std=gnu2x -DBUILT=$(date +%s) -Wall -Wextra -Werror -Ibody/rt -Iout/linux -c $s -o $out/body-$(basename $s .c).o || touch $out/failed) &
done
wait
[ ! -e $out/failed ]
$CC -static -fuse-ld=lld -s $out/*.o -o out/heme-init-$1
ls -la out/heme-init-$1
