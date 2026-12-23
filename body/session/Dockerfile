# Builds the desktop body, and with the second stage tests it. tools/build-session.sh and
# tools/session_test.sh make these images themselves.
FROM ubuntu:26.04 AS build
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
  clang-21 lld-21 wabt pkgconf libc6-dev zlib1g-dev libwlroots-0.19-dev libwayland-dev libwayland-bin wayland-protocols \
  libxkbcommon-dev libpixman-1-dev libdrm-dev libxcb1-dev libxcb-icccm4-dev libxcb-ewmh-dev \
  && for t in clang ld.lld wasm-ld; do ln -sf /usr/bin/$t-21 /usr/bin/$t; done

FROM build AS test
RUN DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
  python3 python3-pil xwayland xkb-data bubblewrap dbus-daemon fonts-dejavu-core gdb \
  foot weston xterm x11-apps x11-utils wl-clipboard wtype grim wayland-utils libgtk-4-bin gtk-4-examples python3-gi gir1.2-gtk-4.0 zenity curl
