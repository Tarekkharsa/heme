#!/bin/sh
# Builds the desktop body into out/heme-session, for the kind of computer this runs on. Needs
# docker, and out/heme.wasm from tools/build-core.sh. `test` also builds what tools/session_test.sh
# needs: the same body with a socket for a test to steer it, on the real kernel and on a fake one.
set -e
cd "$(dirname "$0")/.."
if [ "$1" != inside ]; then
  [ -e out/heme.wasm ] || { echo "out/heme.wasm is missing: ./in.sh tools/build-core.sh" >&2; exit 1; }
  image=${HEME_SESSION_IMAGE:-heme-session-build}
  docker build -q --target build -t "$image" body/session >/dev/null
  exec docker run --rm -u "$(id -u):$(id -g)" -v "$PWD:$PWD" -w "$PWD" "$image" tools/build-session.sh inside "$1"
fi
O=out/session
rm -rf $O && mkdir -p $O/real/c $O/fake/c $O/proto $O/body $O/test
P=$(pkg-config --variable=pkgdatadir wayland-protocols)
for x in stable/xdg-shell/xdg-shell unstable/pointer-constraints/pointer-constraints-unstable-v1 staging/cursor-shape/cursor-shape-v1 stable/tablet/tablet-v2 \
  staging/content-type/content-type-v1 staging/tearing-control/tearing-control-v1 staging/xdg-dialog/xdg-dialog-v1; do
  wayland-scanner server-header $P/$x.xml $O/proto/$(basename $x)-protocol.h
done
cp $O/proto/tablet-v2-protocol.h $O/proto/tablet-unstable-v2-protocol.h

L="wlroots-0.19 wayland-server xkbcommon pixman-1 libdrm xcb xcb-icccm zlib"
W="-O2 -g -std=gnu11 -Wall -Wextra -Wno-unused-parameter -Wno-misleading-indentation -Wno-format-nonliteral -D_GNU_SOURCE -DWLR_USE_UNSTABLE -fstack-protector-strong -D_FORTIFY_SOURCE=2 -fPIE -I$O/proto -Ibody/rt $(pkg-config --cflags $L)"
# The kernel brings its own memcpy and friends. They get names of their own, or every library in this program would use them.
N="-Dmemcpy=heme_memcpy -Dmemmove=heme_memmove -Dmemset=heme_memset -Dmemcmp=heme_memcmp"
K="-O2 -std=gnu11 -ffreestanding -fno-math-errno -fPIE -Ibody/rt/inc -Ibody/rt -Wno-everything $N"
cc() { tools/cc "$@" || touch $O/failed; }

wasm2c out/heme.wasm -n heme --disable-simd --num-outputs=8 -o $O/real/c/heme.c
if [ "$2" = test ]; then
  clang --target=wasm32-unknown-unknown -mno-simd128 -mno-bulk-memory -O1 -ffreestanding -fno-builtin -nostdlib -Wno-everything -Wl,--no-entry -Wl,--export=__wasm_call_ctors -o $O/fake.wasm tools/session_test.c
  wasm2c $O/fake.wasm -n heme --disable-simd -o $O/fake/c/heme.c
fi
for k in real fake; do
  [ -e $O/$k/c/heme.h ] || continue
  for s in $O/$k/c/*.c body/rt/kernel.c; do cc $K -I$O/$k/c -c $s -o $O/$k/$(basename $s .c).o & done
done
for s in body/session/*.c; do
  [ $s = body/session/probe.c ] || cc $W -c $s -o $O/body/$(basename $s .c).o &
  [ "$2" = test ] && cc $W -DHEME_TEST -c $s -o $O/test/$(basename $s .c).o &
done
# The connection to the hub is the terminal body's, as it is.
cc $W -Wno-everything -include body/session/tie.h -c body/tty/link.c -o $O/body/link.o &
wait
[ ! -e $O/failed ]
link() { clang -fuse-ld=lld -pie -Wl,-z,relro,-z,now "$@" $(pkg-config --libs $L) -lm; }
link -Wl,-s -o out/heme-session $O/real/*.o $O/body/*.o
if [ "$2" = test ]; then
  link -rdynamic -o $O/heme-session-real $O/real/*.o $O/test/*.o $O/body/link.o
  link -rdynamic -o $O/heme-session-fake $O/fake/*.o $O/test/*.o $O/body/link.o
fi
ls -la out/heme-session
