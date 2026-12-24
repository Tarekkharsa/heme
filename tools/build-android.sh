#!/bin/sh
# Builds the Android app for every CPU: out/heme.apk, and out/heme-debug.apk, the same app with
# the hooks from body/android/debug that tools/android_test.py needs. Runs on the host, with docker for the kernel, the Android
# SDK and a JDK (17 or later). It installs nothing. ANDROID_HOME and JAVA_HOME say where those are.
set -e
cd "$(dirname "$0")/.."
SDK=${ANDROID_HOME:-$HOME/Android/Sdk}
newest() { ls -d "$1"/* 2>/dev/null | sort -V | tail -1; }
TOOLS=${ANDROID_BUILD_TOOLS:-$(newest "$SDK/build-tools")}
JAR=$(newest "$SDK/platforms")/android.jar
NDK=$(newest "$SDK/ndk")/toolchains/llvm/prebuilt/linux-x86_64/bin
[ -n "$JAVA_HOME" ] || ! command -v mise >/dev/null || JAVA_HOME=$(mise where java@temurin-17 2>/dev/null || true)
[ -z "$JAVA_HOME" ] || { export JAVA_HOME; PATH="$JAVA_HOME/bin:$PATH"; }
for f in "$TOOLS/aapt2" "$TOOLS/d8" "$JAR" "$NDK/clang"; do [ -e "$f" ] || { echo "missing: $f" >&2; exit 1; }; done
command -v javac >/dev/null || { echo "no JDK: set JAVA_HOME" >&2; exit 1; }

O=out/android
mkdir -p $O; rm -rf $O/c $O/o $O/lib $O/gen $O/classes $O/dex $O/debug $O/*.apk $O/res.zip $O/failed
[ -e out/heme.wasm ] || ./in.sh tools/build-core.sh
mkdir -p $O/c && ./in.sh wasm2c out/heme.wasm -n heme --disable-simd --num-outputs=8 -o $O/c/heme.c
HAS=
for f in shape text; do ! grep -q "w2c_heme_heme_$f(" $O/c/heme.h || HAS="$HAS -DHEME_HAS_$(echo $f | tr a-z A-Z)"; done
# kernel.c may already know exports this kernel doesn't have yet. Nothing here calls those, so they do nothing.
for f in $(grep -o 'w2c_heme_heme_[a-z_]*' body/rt/kernel.c | sort -u); do grep -q "$f(" $O/c/heme.h || echo "#define $f(...) 0"; done > $O/c/later.h

# The kernel, once for each CPU, as a library for the app and as a small program for qemu-user.
# Pages are 16 KB on some new devices, so the library is laid out for that.
F="-O2 -std=gnu11 -fPIC -fvisibility=hidden -ffunction-sections -fno-math-errno -fno-stack-protector -fno-unwind-tables -fno-asynchronous-unwind-tables $HAS -Ibody/rt -Wno-everything"
one() { # ABI, target
  mkdir -p $O/o/$1 $O/lib/$1
  for s in $O/c/*.c body/rt/kernel.c; do ("$NDK/clang" --target=$2 $F -Ibody/rt/inc -I$O/c -include $O/c/later.h -c $s -o $O/o/$1/$(basename $s .c).o || touch $O/failed) & done; wait
  "$NDK/clang" --target=$2 $F -Wall -Wno-unused-parameter -c body/android/jni.c -o $O/o/jni-$1.o
  "$NDK/clang" --target=$2 $F -DHOOKS -c body/android/jni.c -o $O/o/hooks-$1.o
  "$NDK/clang" --target=$2 $F -fno-emulated-tls -c body/android/cpu_test.c -o $O/o/cpu_test-$1.o
  [ ! -e $O/failed ]
  for d in lib/$1:jni debug/lib/$1:hooks; do
    mkdir -p $O/${d%:*}
    "$NDK/clang" --target=$2 -shared -Wl,-soname,libheme.so -Wl,-z,max-page-size=16384 -Wl,--gc-sections -Wl,--no-undefined -Wl,-s -o $O/${d%:*}/libheme.so $O/o/$1/*.o $O/o/${d#*:}-$1.o -landroid
  done
  # The C library has its own memcpy and friends; the first ones, ours, are used.
  "$NDK/clang" --target=$2 -static -Wl,-s,-z,muldefs -o $O/cpu_test-$1 $O/o/$1/*.o $O/o/cpu_test-$1.o
}
one arm64-v8a aarch64-linux-android21
one armeabi-v7a armv7a-linux-androideabi21
one x86_64 x86_64-linux-android21
one x86 i686-linux-android21

mkdir -p $O/gen
"$TOOLS/aapt2" compile --dir body/android/res -o $O/res.zip
CODE=$(git rev-list --count HEAD 2>/dev/null || echo 1)
link() { "$TOOLS/aapt2" link -I "$JAR" --manifest body/android/AndroidManifest.xml --min-sdk-version 21 --target-sdk-version 36 --version-code "$CODE" --version-name 0.2 "$@" $O/res.zip; }
link --java $O/gen -o $O/plain.apk
link --debug-mode -o $O/debug.apk
java() { # folder with Hooks.java, folder for classes.dex
  mkdir -p $O/classes/$1 "$2"
  javac -encoding UTF-8 -Xlint:all,-options,-serial -source 8 -target 8 -bootclasspath "$JAR:$TOOLS/core-lambda-stubs.jar" -d $O/classes/$1 $O/gen/os/heme/R.java body/android/src/os/heme/*.java body/android/$1/os/heme/*.java
  "$TOOLS/d8" --release --min-api 21 --lib "$JAR" --output "$2" $(find $O/classes/$1 -name '*.class')
}
java release $O/dex; java debug $O/debug/dex

# Made once and kept in out/, never committed. An app signed with another key counts as another
# app, so without this file an update means removing Heme and its ledger first.
KEY=out/android-debug.keystore
[ -e $KEY ] || keytool -genkeypair -keystore $KEY -storepass android -keypass android -alias heme -dname "CN=Heme debug" -keyalg RSA -keysize 2048 -validity 10000 2>/dev/null
pack() { # in, out, folder with dex and lib
  python3 - "$1" "$1.zip" "$3" <<'PY'
import os, shutil, sys, zipfile
src, out, root = sys.argv[1:]
shutil.copy(src, out)
with zipfile.ZipFile(out, "a", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    names = ["dex/classes.dex"] + [f"lib/{a}/libheme.so" for a in sorted(os.listdir(f"{root}/lib"))]
    for n in names:
        info = zipfile.ZipInfo(n.removeprefix("dex/"), (2008, 1, 1, 0, 0, 0)); info.compress_type = zipfile.ZIP_DEFLATED; info.external_attr = 0o644 << 16
        with open(f"{root}/{n}", "rb") as f: z.writestr(info, f.read(), compresslevel=9)
    # The meaning of a sentence: the same file as in a browser, run by Meaning.java in a WebView.
    info = zipfile.ZipInfo("assets/meaning.js", (2008, 1, 1, 0, 0, 0)); info.compress_type = zipfile.ZIP_DEFLATED; info.external_attr = 0o644 << 16
    with open("body/web/meaning.js", "rb") as f: z.writestr(info, f.read(), compresslevel=9)
PY
  "$TOOLS/zipalign" -f -p 4 "$1.zip" "$1.aligned"
  "$TOOLS/apksigner" sign --ks $KEY --ks-pass pass:android --min-sdk-version 21 --out "$2" "$1.aligned"
  rm -f "$2.idsig"
}
pack $O/plain.apk out/heme.apk $O; pack $O/debug.apk out/heme-debug.apk $O/debug
"$TOOLS/apksigner" verify --min-sdk-version 21 out/heme.apk
ls -la out/heme.apk out/heme-debug.apk $O/lib/*/libheme.so
