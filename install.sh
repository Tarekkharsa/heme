#!/bin/sh
# Puts Heme on a Linux computer, for the person who runs it and nobody else: no administrator, nothing outside the home.
#   curl -fsSL https://tarekkharsa.github.io/heme/install.sh | sh
# Again, it puts the newest one in its place. With --remove it takes Heme away and leaves what you made:
#   curl -fsSL https://tarekkharsa.github.io/heme/install.sh | sh -s -- --remove
# HEME_FROM names another place to fetch from, a folder of tools/bundle.sh behind a web server.
set -eu

say() { printf '%s\n' "$*"; }
stop() { say "$*" >&2; exit 1; }

# Everything stands in functions, so that a download that breaks off runs nothing.
place() {
  data=${XDG_DATA_HOME:-$HOME/.local/share}
  dir=$data/heme-os bin=$HOME/.local/bin entry=$data/applications/heme.desktop
}

# Only a link that this script made is ever replaced or removed.
ours() { [ -L "$bin/heme" ] && [ "$(readlink "$bin/heme")" = "$dir/heme" ]; }

remove() {
  if ours; then rm -f "$bin/heme"; fi
  rm -f "$entry"
  if [ -f "$dir/heme-os" ]; then rm -rf "$dir"; fi
  say "Heme is gone from this computer. What you made is still in $HOME/.heme; delete that folder too if you don't want it."
}

fetch() {
  if command -v curl >/dev/null; then curl -fL --proto-redir '=https' --progress-bar -o "$2" "$1"
  elif command -v wget >/dev/null; then wget -q -O "$2" "$1"
  else stop "This needs curl or wget, and neither is here."; fi || stop "The download didn't work: $1
Is there a connection? Nothing was changed."
}

add() {
  case $(uname -s)-$(uname -m) in
    Linux-x86_64 | Linux-amd64) cpu=x64;;
    Linux-aarch64 | Linux-arm64) cpu=arm64;;
    *) stop "This is for Linux computers. https://tarekkharsa.github.io/heme/#setup says how Heme comes to others.";;
  esac
  from=${HEME_FROM:-https://github.com/Tarekkharsa/heme/releases/download/@RELEASE@}
  if [ -e "$bin/heme" ] || [ -L "$bin/heme" ]; then ours || stop "There is another program called heme at $bin/heme. Nothing was changed."; fi
  if [ -e "$dir" ]; then [ -f "$dir/heme-os" ] || stop "$dir is there already and isn't Heme. Nothing was changed."; fi
  mkdir -p "$data" "$bin" "$data/applications"
  new=$(mktemp -d "$data/heme-os.XXXXXX")
  trap 'rm -rf "$new"' EXIT; trap 'exit 130' INT TERM HUP
  file=heme-linux-$cpu.tar.gz
  say "Fetching Heme"
  fetch "$from/$file" "$new/$file"
  fetch "$from/SHA256SUMS" "$new/SHA256SUMS"
  want=$(sed -n "s/^\([0-9a-f]\{64\}\)  $file\$/\1/p" "$new/SHA256SUMS")
  got=$(sha256sum "$new/$file" | cut -d' ' -f1)
  [ -n "$want" ] && [ "$want" = "$got" ] || stop "What arrived isn't what was sent, so it was thrown away. Try again later."
  tar -xzf "$new/$file" -C "$new"
  "$new/heme-os/heme" --help >/dev/null || stop "Heme doesn't start on this computer. Nothing was changed."
  # The old one goes only when the new one is ready to stand in its place.
  if [ -e "$dir" ]; then mv "$dir" "$new/before"; fi
  mv "$new/heme-os" "$dir"
  ln -sfn "$dir/heme" "$bin/heme"
  printf '[Desktop Entry]\nType=Application\nName=Heme\nComment=Say what you want\nExec="%s"\nIcon=%s\nTerminal=true\nCategories=Utility;\n' "$dir/heme" "$dir/icon.png" >"$entry"
  say "" "Heme is here."
  case ":$PATH:" in
    *":$bin:"*) say "Type  heme  and press Enter, or open Heme from your programs.";;
    *) say "Open Heme from your programs, or type  $bin/heme  and press Enter.";;
  esac
  if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 24 ]; then
    say "It works as it is. For a voice, an AI on this computer and your old files it also wants Node.js 24 or later: https://nodejs.org"
  fi
}

main() {
  [ -n "${HOME:-}" ] || stop "There is no home folder here."
  place
  case ${1:-} in
    "") add;;
    --remove) remove;;
    *) stop "This knows only --remove.";;
  esac
}
main "$@"
