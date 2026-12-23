#!/bin/sh
# Runs windows_test.py in Wine, in a container without a network: tools/windows_test.sh [FOLDER FOR PICTURES]
# Wine is not Windows: what it lacks is skipped there and tried by .github/workflows/windows.yml.
set -e
cd "$(dirname "$0")/.."
root=$PWD shots=${1:-out/w/shots}
docker image inspect heme-wine >/dev/null 2>&1 || docker build -q -t heme-wine - < tools/windows_test.Dockerfile >&2
hash=$(node -e 'WebAssembly.instantiate(require("fs").readFileSync("out/heme.wasm"),{}).then(m=>{m.instance.exports.__wasm_call_ctors?.();console.log(BigInt.asUintN(64,m.instance.exports.heme_selftest()).toString(16).padStart(16,"0"))})')
mkdir -p "$shots"
exec docker run --rm --init --network none -e ONLY="$ONLY" -v "$root:/heme" -w /heme heme-wine sh -c '
  (Xvfb :9 -screen 0 1600x1000x24 >/dev/null 2>&1 &) ; export DISPLAY=:9; sleep 1; (openbox >/dev/null 2>&1 &)
  wineboot -i >/dev/null 2>&1; sleep 2
  timeout 900 wine 2>/dev/null /opt/py/python.exe tools/windows_test.py out/heme-windows-x64.exe out/w/fake-windows-x64.exe '"$hash $shots"'; r=$?
  chown -R '"$(id -u):$(id -g)"' '"$shots"'; exit $r'
