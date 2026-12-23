#!/bin/sh
# Builds out/heme-windows-x64.exe and out/heme-windows-arm64.exe, and the same programs with the fake
# kernel for windows_test.py. Needs out/heme.wasm (build-core.sh). It runs itself in the build
# container with Windows' headers added; that image is made on the first run.
set -e
cd "$(dirname "$0")/.."
if [ "$1" != inside ]; then
  image=heme-build-windows
  docker image inspect $image >/dev/null 2>&1 || { ./in.sh true && docker build -q -t $image body/windows >&2; }
  HEME_IMAGE=$image exec ./in.sh tools/build-windows.sh inside
fi
W=out/w; rm -rf $W && mkdir -p $W/c $W/fake/c $W/res
wasm2c out/heme.wasm -n heme --disable-simd --num-outputs=8 -o $W/c/heme.c
clang --target=wasm32-unknown-unknown -mno-simd128 -mno-bulk-memory -O1 -ffreestanding -fno-builtin -nostdlib -Wno-everything -Wl,--no-entry -Wl,--export=__wasm_call_ctors -o $W/fake/heme.wasm tools/fake_kernel.c
wasm2c $W/fake/heme.wasm -n heme --disable-simd -o $W/fake/c/heme.c
python3 body/windows/icon.py $W/res
cp body/windows/heme.rc body/windows/heme.manifest $W/res/
F="-O2 -std=gnu11 -ffreestanding -nostdlibinc -fshort-wchar -fno-stack-protector -fasynchronous-unwind-tables -fno-math-errno -ffunction-sections -fdata-sections -Ibody/rt"
B="$F -fstack-protector-strong -DUNICODE -D_UNICODE -D_WIN32_WINNT=0x0A00 -DWINVER=0x0A00 -isystem /usr/share/mingw-w64/include -Wall -Wextra -Werror -Wno-missing-field-initializers -Wno-misleading-indentation -Wno-cast-function-type"
# The fake kernel asks for nothing but what fake_kernel.c knows; windows_test.c stands before it and adds the rest.
T="-Dw2c_heme_heme_boot=test_boot -Dw2c_heme_heme_key=test_key -Dw2c_heme_heme_tick=test_tick -Dw2c_heme_heme_job_out=test_job_out -Dw2c_heme_heme_job_in=test_job_in -Dw2c_heme_heme_play_out=test_play_out"
cc() { clang "$@" || touch $W/failed; }
one() { # name, clang's name, dlltool's name, lld-link's name
  o=$W/$1; mkdir -p $o/fake $o/lib; t="-target $2-w64-windows-gnu"
  for d in $(grep -v '^#' body/windows/imports.txt | cut -d' ' -f1 | sort -u); do
    { echo "LIBRARY $d.dll"; echo EXPORTS; grep "^$d " body/windows/imports.txt | cut -d' ' -f2- | tr ' ' '\n'; } > $o/lib/$d.def
    llvm-dlltool-21 -m $3 -d $o/lib/$d.def -l $o/lib/$d.lib
  done
  llvm-rc-21 -no-preprocess -fo $o/heme.res $W/res/heme.rc >/dev/null || touch $W/failed
  for s in $W/c/*.c body/rt/kernel.c; do cc $t $F -Ibody/rt/inc -I$W/c -Wno-everything -c $s -o $o/$(basename $s .c).o & done
  for s in body/windows/*.c; do cc $t $B -c $s -o $o/w-$(basename $s .c).o & done
  cc $t $F -Ibody/rt/inc -I$W/fake/c -Wno-everything -c $W/fake/c/heme.c -o $o/fake/heme.o &
  cc $t $F $T -Ibody/rt/inc -I$W/fake/c -Wno-everything -c body/rt/kernel.c -o $o/fake/kernel.o &
  cc $t $F -Ibody/rt/inc -I$W/fake/c -Wno-everything -c tools/windows_test.c -o $o/fake/test.o &
  wait; [ ! -e $W/failed ] || return 1
  # Libraries come from Windows' own folder only, and the stack has room for the kernel's depth.
  L="-machine:$4 -subsystem:windows,10.0 -entry:start -nodefaultlib -dynamicbase -highentropyva -nxcompat -dependentloadflag:0x800 -stack:0x1000000 -opt:ref -opt:icf -Brepro"
  lld-link $L -out:out/heme-windows-$1.exe $o/*.o $o/heme.res $o/lib/*.lib
  lld-link $L -out:$W/fake-windows-$1.exe $o/fake/*.o $o/w-*.o $o/heme.res $o/lib/*.lib
}
one x64 x86_64 i386:x86-64 x64 & a=$!; one arm64 aarch64 arm64 arm64 & b=$!
wait $a; wait $b
ls -la out/heme-windows-*.exe
