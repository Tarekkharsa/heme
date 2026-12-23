#!/bin/sh
# Runs a command in the build container: ./in.sh blood --version
# The checkout is mounted at its own path, and the current directory is kept.
root=$(cd "$(dirname "$0")" && pwd)
image=${HEME_IMAGE:-heme-build}
docker image inspect "$image" >/dev/null 2>&1 || docker build -t "$image" "$root" >&2 || exit 1
case "$PWD/" in "$root"/*) at=$PWD ;; *) at=$root ;; esac
exec docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp/h -v "$root:$root" -w "$at" "$image" "$@"
