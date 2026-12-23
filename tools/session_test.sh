#!/bin/sh
# Tests the desktop body with real programs, without a screen, in a container of its own:
#   tools/build-session.sh test && tools/session_test.sh [NAME...]
# Pictures land in out/session/shots. bubblewrap needs to make namespaces, which docker forbids
# unless told; nothing of this machine is given to the container but this folder.
set -e
cd "$(dirname "$0")/.."
image=${HEME_SESSION_TEST_IMAGE:-heme-session-test}
docker build -q --target test -t "$image" body/session >/dev/null
# The X server only lets in a person whose name it can look up.
mkdir -p out/session; echo "tester:x:$(id -u):$(id -g)::/tmp/home:/bin/sh" > out/session/passwd
exec docker run --rm --init -u "$(id -u):$(id -g)" --security-opt seccomp=unconfined --security-opt apparmor=unconfined --security-opt systempaths=unconfined \
  -v "$PWD/out/session/passwd:/etc/passwd:ro" -e HOME=/tmp/home -v "$PWD:$PWD" -w "$PWD" "$image" python3 ${HEME_PY:-tools/session_test.py} "$@"
