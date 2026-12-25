#!/bin/sh
# Builds the three EFI programs and one disk image that starts on all of them.
# Run inside the build container, after build-core.sh.
# `build-uefi.sh linktest` then makes out/heme-linktest.img from the same objects, for uefi_link_test.py.
set -e
cd "$(dirname "$0")/.."
T=${1:-}; ESP=out/esp; NAME=heme
if [ "$T" = linktest ]; then ESP=out/esp-linktest; NAME=heme-linktest
else
rm -rf out/c out/o && mkdir -p out/c
wasm2c out/heme.wasm -n heme --disable-simd --num-outputs=8 -o out/c/heme.c
fi
F="-O2 -std=gnu11 -ffreestanding -nostdlibinc -fshort-wchar -fno-stack-protector -fno-math-errno -Ibody/rt/inc -Ibody/rt -Iout/c -Wno-unused -Wno-everything"
B="body/uefi/main.c body/uefi/link.c body/uefi/pointer.c body/uefi/install.c"
S="$(ls out/c/*.c | tr "\n" " ") body/rt/kernel.c $B"
[ -z "$T" ] || { S="$B body/uefi/link_test.c"; F="$F -DHEME_LINK_TEST"; }
mkdir -p out/o $ESP/EFI/BOOT; rm -f $ESP/EFI/BOOT/*.EFI out/o/failed
one() { # arch, flags
  mkdir -p out/o/$1$T
  for s in $S; do (tools/cc $2 $F -c $s -o out/o/$1$T/$(basename $s .c).o || touch out/o/failed) & done; wait
  [ ! -e out/o/failed ]
}
objs() { # the test takes everything but the body from the real build
  echo out/o/$1$T/*.o; [ -z "$T" ] || ls out/o/$1/*.o | grep -v '/main.o\|/link.o\|/pointer.o\|/install.o'
}
(one x64 "-target x86_64-unknown-windows -mno-red-zone -mno-stack-arg-probe"
 lld-link -subsystem:efi_application -entry:efi_main -nodefaultlib -out:$ESP/EFI/BOOT/BOOTX64.EFI $(objs x64)) &
(one aa64 "-target aarch64-unknown-windows -mno-stack-arg-probe -mstrict-align"
 lld-link -subsystem:efi_application -entry:efi_main -nodefaultlib -out:$ESP/EFI/BOOT/BOOTAA64.EFI $(objs aa64)) &
(one rv64 "-target riscv64-unknown-elf -march=rv64imac_zicsr_zicntr -mabi=lp64 -fpic -fvisibility=hidden -mcmodel=medany -mno-relax"
 ld.lld -static -pie --no-dynamic-linker -z max-page-size=4096 -z separate-loadable-segments -z norelro -e efi_main -o out/o/rv64$T.elf $(objs rv64)
 python3 body/uefi/elf2efi.py out/o/rv64$T.elf $ESP/EFI/BOOT/BOOTRISCV64.EFI) &
wait
[ ! -e out/o/failed ]
ls -la $ESP/EFI/BOOT
# A GPT disk with one FAT system partition: write it to a USB stick, or give it to a VM.
rm -f out/$NAME.img out/fat$T.img
# As large as its three programs and a tenth more, in whole megabytes. A fixed size was full one day.
MB=$(( $(cat $ESP/EFI/BOOT/*.EFI | wc -c) * 11 / 10 / 1048576 + 8 ))
truncate -s ${MB}M out/fat$T.img && mkfs.fat -F 32 -s 1 -n HEME out/fat$T.img >/dev/null
mmd -i out/fat$T.img ::/EFI ::/EFI/BOOT && mcopy -i out/fat$T.img $ESP/EFI/BOOT/*.EFI ::/EFI/BOOT/
python3 tools/gpt.py out/fat$T.img out/$NAME.img
[ -z "$T" ] || exit 0
# The same disk with a marker that makes the kernel test itself while starting.
echo test > out/o/marker && mcopy -i out/fat$T.img out/o/marker ::/heme-selftest && python3 tools/gpt.py out/fat$T.img out/heme-test.img
