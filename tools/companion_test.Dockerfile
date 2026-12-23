# A throwaway desktop for tools/companion_test.sh: X11 and Wayland without a screen, sound without a speaker.
FROM node:24 AS node
FROM ubuntu:26.04
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
  ca-certificates libatomic1 libgomp1 libasound2t64 procps \
  xvfb xauth openbox xterm xdotool wmctrl x11-utils sway wtype foot grim scrot \
  dbus dbus-x11 python3-dbus python3-gi libglib2.0-bin desktop-file-utils xdg-utils pulseaudio pulseaudio-utils espeak-ng
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm && useradd -m -u 1001 tester && useradd -m -u 1002 other
