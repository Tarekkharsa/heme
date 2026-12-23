#!/bin/sh
# Tests companion/ in a throwaway container with its own X11, Wayland, D-Bus and sound, so nothing touches a real desktop.
#   tools/companion_test.sh            everything with stand-ins, without a network
#   tools/companion_test.sh --speech   downloads the real models through `setup`, speaks, and listens to that (about 1.5 GB)
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
docker image inspect heme-companion-test >/dev/null 2>&1 || docker build -t heme-companion-test - <"$root/tools/companion_test.Dockerfile"
if [ "${1:-}" = "--speech" ]; then
  # The volume keeps the downloads for the next time: docker volume rm heme-companion-speech
  exec docker run --rm --init -e SPEECH=1 -v "$root:$root:ro" -v heme-companion-speech:/speech -w "$root" heme-companion-test node --test --test-name-pattern="real speech" tools/companion_test.mjs
fi
exec docker run --rm --init --network none -v "$root:$root:ro" -w "$root" heme-companion-test node --test "$@" tools/companion_test.mjs
