#!/bin/sh
# Builds everything into out/. Needs docker, python3 and node; the first run builds the tool image.
set -e
cd "$(dirname "$0")/.."
IN=./in.sh
mkdir -p out
python3 tools/gencatalogue.py core/catalogue.blood
python3 tools/genprograms.py core/programs.blood
$IN sh -c 'for a in life snake rogue check; do (./tools/build-app.sh $a >out/$a.log 2>&1 || { cat out/$a.log; touch out/app-failed; }) & done; wait; [ ! -e out/app-failed ] || { rm out/app-failed; exit 1; }'
python3 tools/genapps.py core/apps.blood life=out/life.wasm snake=out/snake.wasm rogue=out/rogue.wasm
python3 tools/genapps.py core/check_app_tests.blood check=out/check.wasm
node tools/want.mjs out/check.wasm > core/want_tests.blood
$IN tools/build-core.sh
$IN sh -c 'tools/build-uefi.sh && tools/build-tty.sh'
$IN tools/build-hub.sh
python3 tools/build-web.py
