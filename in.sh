#!/bin/sh
# Runs a command in the build container: ./in.sh blood --version
# The checkout is mounted at its own path, and the current directory is kept.
root=$(cd "$(dirname "$0")" && pwd)
image=${HEME_IMAGE:-heme-build}
docker image inspect "$image" >/dev/null 2>&1 || docker build -t "$image" "$root" >&2 || exit 1
case "$PWD/" in "$root"/*) at=$PWD ;; *) at=$root ;; esac
# What Blood has compiled already. It refuses a place inside the checkout.
cache=${XDG_CACHE_HOME:-$HOME/.cache}/heme-blood
mkdir -p "$cache" && chmod go-w "$cache"
exec docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp/h -e BLOOD_CACHE_DIR=/blood-cache -v "$cache:/blood-cache" -v "$root:$root" -w "$at" "$image" "$@"
