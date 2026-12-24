#!/bin/sh
# The Apple body: Heme for iPhone, iPad, Apple Watch and Mac.
#   tools/build-apple.sh code              translates the kernel to C, into out/apple (docker, node)
#   tools/build-apple.sh build [NAME...]   on a Mac: iphone (with the watch app inside), watch, mac; not signed
#   tools/build-apple.sh test NAME...      on a Mac: mac, iphone, ipad, watch, standin; pictures go to out/apple/shots
set -e
cd "$(dirname "$0")/.."
at=out/apple
project=body/apple/Heme.xcodeproj

code() {
  [ -e out/heme.wasm ] || { mkdir -p out && ./in.sh tools/build-core.sh; }
  rm -rf $at/c $at/fake && mkdir -p $at/c $at/fake/c
  # The project names eight files, whatever is in them.
  ./in.sh sh -ec "
    wasm2c out/heme.wasm -n heme --disable-simd --num-outputs=8 -o $at/c/heme.c
    clang --target=wasm32-unknown-unknown -mno-simd128 -mno-bulk-memory -O1 -ffreestanding -fno-builtin -nostdlib -Wno-everything -Wl,--no-entry -Wl,--export=__wasm_call_ctors -o $at/fake/heme.wasm tools/fake_kernel.c
    wasm2c $at/fake/heme.wasm -n heme --disable-simd --num-outputs=8 -o $at/fake/c/heme.c"
  node tools/probe.mjs | sed -n 's/^selftest \([0-9a-f]*\) .*/\1/p' > $at/selftest.txt
  [ -s $at/selftest.txt ] && [ -e $at/c/heme_7.c ] && [ -e $at/fake/c/heme_7.c ]
  echo "$at: the kernel in C. Its self-test in Node: $(cat $at/selftest.txt)"
}

# The whole log is kept; what matters of it is shown.
run() {
  name=$1; shift
  mkdir -p $at/logs
  echo "== $name"
  if "$@" > $at/logs/$name.log 2>&1; then grep -E "HEME |Test Case .*(passed|skipped)|Executed|\*\* " $at/logs/$name.log | sort -u; return 0; fi
  grep -E "error:|HEME |Test Case .*(failed|passed|skipped)|\*\* |Testing failed|waited" $at/logs/$name.log | sort -u | head -80
  tail -25 $at/logs/$name.log
  return 1
}

build() {
  case $1 in
    iphone) set -- "$1" Heme generic/platform=iOS ;;
    watch) set -- "$1" HemeWatch generic/platform=watchOS ;;
    mac) set -- "$1" Heme generic/platform=macOS ;;
    *) echo "build what? iphone, watch or mac" >&2; exit 2 ;;
  esac
  run "build-$1" xcodebuild build -project $project -scheme "$2" -destination "$3" -configuration Release -derivedDataPath $at/release CODE_SIGNING_ALLOWED=NO
  find $at/release/Build/Products -type f \( -name Heme -o -name HemeWatch \) -path '*.app/*' | while read -r f; do echo "$f: $(lipo -archs "$f"), $(($(wc -c < "$f") / 1024)) KB"; done
}

# The id of a simulator, on the newest system there is. A machine that just started needs a while to
# find any.
simulator() {
  for _ in 1 2 3 4 5 6 7 8 9 10 11 12; do
    id=$(xcrun simctl list devices available -j | python3 -c '
import json, re, sys
found = [([int(n) for n in re.findall("[0-9]+", system)], d["udid"]) for system, all in json.load(sys.stdin)["devices"].items() for d in all if d["name"] == sys.argv[1]]
print(max(found)[1] if found else "")' "$1") && [ -n "$id" ] && { echo "$id"; return 0; }
    sleep 10
  done
  echo "there is no simulator called $1" >&2; xcrun simctl list devices >&2; return 1
}

check() {
  scheme=Heme; more=; sim=
  case $1 in
    mac) to="platform=macOS" ;;
    standin) to="platform=macOS"; more="HEME_C=$PWD/$at/fake/c -only-testing:HemeTests/StandInTests" ;;
    iphone) sim=$(simulator "${DEVICE:-iPhone 17 Pro}"); to="platform=iOS Simulator,id=$sim" ;;
    ipad) sim=$(simulator "${DEVICE:-iPad Pro 11-inch (M5)}"); to="platform=iOS Simulator,id=$sim" ;;
    watch) sim=$(simulator "${DEVICE:-Apple Watch Series 11 (46mm)}"); to="platform=watchOS Simulator,id=$sim"; scheme=HemeWatch ;;
    *) echo "test what? mac, standin, iphone, ipad or watch" >&2; exit 2 ;;
  esac
  # A hub and a small web, for as long as the test takes.
  : > $at/hub.log # there before the first look at it, however slow the machine is
  sleep 5400 | HUB_TIMES=1 node tools/fake_hub.mjs > $at/hub.log & hub=$!
  trap 'kill $hub 2>/dev/null || true' EXIT
  for _ in 1 2 3 4 5 6 7 8 9 10; do port=$(sed -n 's/^{"port":\([0-9]*\)}.*/\1/p' $at/hub.log); [ -n "$port" ] && break; sleep 1; done
  unset TEST_RUNNER_HEME_FAKE TEST_RUNNER_HEME_SELFTEST
  if [ "$1" = standin ]; then export TEST_RUNNER_HEME_FAKE=1; else TEST_RUNNER_HEME_SELFTEST=$(cat $at/selftest.txt); export TEST_RUNNER_HEME_SELFTEST; fi
  export TEST_RUNNER_HEME_HUB="127.0.0.1:$port"
  rm -rf $at/results/$1.xcresult $at/shots/$1 && mkdir -p $at/results $at/shots/$1
  worked=0
  # Signed for this Mac only ("-"), which needs no account.
  xcode() { does=$1; shift; xcodebuild "$does" -project $project -scheme $scheme -destination "$to" -derivedDataPath $at/debug CODE_SIGN_IDENTITY=- CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM= $more "$@"; }
  try() { rm -rf $at/results/$what.xcresult; run "test-$what" xcode $how -resultBundlePath $at/results/$what.xcresult "$@"; }
  what=$1; how=test
  # A slow machine can't build and wake a simulator at once: the helper that touches the screen then comes too
  # late. So first the one, then the other, and the tests when both are done.
  if [ -n "$sim" ]; then
    how=test-without-building
    run "make-$what" xcode build-for-testing || return 1
    run "wake-$what" xcrun simctl bootstatus "$sim" -b || true
  fi
  # On a busy machine the simulator's own helper may not wake in time. That says nothing about Heme, so what
  # needs the helper gets a second try. The other tests have run by then.
  try || { grep -q "failed to initialize for UI testing" $at/logs/test-$what.log && ! grep -qE "^Test Case .* failed" $at/logs/test-$what.log && try -only-testing:HemeUITests; } || worked=1
  xcrun xcresulttool export attachments --path $at/results/$1.xcresult --output-path $at/shots/$1 >/dev/null || true
  python3 - $at/shots/$1 <<'P'
import json, os, sys
d = sys.argv[1]
for t in json.load(open(f"{d}/manifest.json")) if os.path.exists(f"{d}/manifest.json") else []:
    for a in t["attachments"]:
        name = a["suggestedHumanReadableName"].split("_0_")[0]
        test = t["testIdentifier"].split("/")[-1].strip("()")
        if a["exportedFileName"].endswith(".png"): os.replace(f"{d}/{a['exportedFileName']}", f"{d}/{test} {name.removesuffix('.png')}.png")
P
  kill $hub 2>/dev/null || true
  # What crashed meanwhile, of ours or of the system, says why a test waited in vain.
  [ $worked = 0 ] || { mkdir -p $at/logs/crashes; cp ~/Library/Logs/DiagnosticReports/*.ips $at/logs/crashes/ 2>/dev/null || true; }
  return $worked
}

what=$1; [ $# -gt 0 ] && shift
case $what in
  code) code ;;
  build) [ $# -gt 0 ] || set -- iphone watch mac; for n in "$@"; do build "$n"; done ;;
  test) [ $# -gt 0 ] || set -- mac iphone watch standin; for n in "$@"; do check "$n"; done ;;
  *) sed -n '2,6p' "$0"; exit 2 ;;
esac
