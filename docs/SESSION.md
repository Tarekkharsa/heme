# Heme as the desktop on Linux

`out/heme-session` is a body like the one in the terminal, but it owns the screen: a Wayland
compositor (wlroots 0.19) whose window manager is the kernel. Heme's picture lies at the bottom;
windows of programs made for Linux are guests on top of it, exactly where the kernel puts them
(contract: "Guests" in [DESIGN.md](DESIGN.md)).

## Building

    ./in.sh tools/build-core.sh       # out/heme.wasm, if it isn't there
    tools/build-session.sh            # out/heme-session, for this kind of computer

It is built in Ubuntu 26.04 and runs there; another Linux needs the same wlroots, 0.19.

    tools/build-session.sh test && tools/session_test.sh [NAME...]

tests it in a container without a screen; pictures land in `out/session/shots`.

## Trying it, safely

Inside the desktop you have, it is a window and nothing else changes:

    sudo apt install libwlroots-0.19 libxcb-icccm4 xwayland
    dbus-run-session out/heme-session --ledger /tmp/try.ledger --mod alt

- `--ledger /tmp/try.ledger` leaves your real one alone. Without it, it uses `~/.heme/ledger`, and
  ends with exit code 4 when the terminal version is already running with it. The ledger is sealed with a key file beside it
  (`ledger.key`), which stops a copy of the ledger alone, not your account ([sealed at rest](DESIGN.md#sealed-at-rest)). If the
  key is lost the session still starts, keeps nothing and says so; a line `start-over` in `~/.config/heme/session` sets the
  locked one aside.
- `--mod alt` makes Alt work as Super, because the desktop around it keeps Super for itself.
- `dbus-run-session` matters: many programs that are already open outside would otherwise open
  their new window out there.
- Close the window or press Ctrl+Alt+Backspace to end it.

## Installing it by hand

It becomes one more choice on the login screen; the desktop you have stays.

    sudo install -m 755 out/heme-session /usr/local/bin/heme-session
    sudo install -D -m 644 body/session/heme.desktop /usr/share/wayland-sessions/heme.desktop

Log out, choose Heme at the login screen (GDM: the wheel at the bottom, after picking your name).
From a console: log in and run `heme-session`; it needs logind (every desktop Linux has it) or seatd.
To remove it, delete those two files.

## Options

`heme-session --help` lists them. A login screen gives none, so they can also stand in
`~/.config/heme/session`, one on a line, without the dashes:

    companion /home/me/heme/companion/heme-companion
    bring /home/me/heme/bring/heme-bring
    blank 10
    scale 1.5

The keyboard comes from the usual variables: `XKB_DEFAULT_LAYOUT=de`, `XKB_DEFAULT_VARIANT`,
`XKB_DEFAULT_OPTIONS`. For a login screen they belong in `/etc/environment`.
`HEME_LOG=1` makes wlroots talk about everything it does.

## Keys and ways out

- A short tap on Super opens the launcher: widgets, open windows and programs. "open firefox" at the prompt works too.
- Super with another key always goes to Heme, never to a guest: Tab for the next window, arrows to move, with Shift
  to size, W to close, Esc to the prompt. Escaping a film on the whole glass is Super with Esc too.
- F9 held down talks to Heme when there is a microphone; in a window it is Super with F9.
- Everything else goes to the window in front, or to Heme when none has the focus.
- Ctrl+Alt+Backspace ends the session, whatever the kernel or a guest does. Ctrl+Alt+F1…F12 goes to a console.
- A guest that stops answering says so on its frame. Closing it then ends its process.
- When the kernel crashes, or is stuck for about seven seconds, it starts again from its ledger; guests don't notice. When it keeps
  crashing, the session ends (exit code 3) and the login screen comes back. The ledger is left as it was.
- When the session program itself crashes, its guests are told to end and the login screen comes back.

## Programs

Heme offers what the `.desktop` files offer. `heme-session --programs` lists them; `--programs ID`
shows what starting one would run, word by word. No shell is involved, so a name or a path can't
turn into a command. Programs get a short list of environment variables that are known to be
needed, and nothing of Heme's: no invitation, no keys, no ledger path.

## Cages

A program that isn't caged can do whatever you can: read your home folder, Heme's ledger too. That
is how Linux programs are. With `bubblewrap` installed, `~/.config/heme/cages` gives them less:

    # ID [net] [sound] [home] [folder /PATH]      `*` is every program without a line of its own
    org.gnome.TextEditor folder /home/me/Letters
    org.gnome.Epiphany net sound folder /home/me/Downloads
    foot open
    *

Nothing after the ID means no network, no sound, and a home folder of its own (kept in
`~/.local/share/heme/cages/ID`) instead of yours. `open` means no cage. If a program should have a
cage and can't get one, it doesn't start.

What a cage is worth:

- It keeps an honest or careless program, and most hostile ones, away from your files and the network.
- It uses the same Linux kernel as everything else and doesn't filter system calls, so a hole there is a way out.
- The whole of `/etc` and `/usr` can be read, and the graphics card can be used.
- X11 programs can watch and steer each other. A caged program with `net` can reach the X server
  too; use `--no-x11` if that matters.
- `sound` includes the microphone.
- There is no bus in the cage, so such a program has no file chooser of the system and no notifications.
- Flatpak programs are started as they are. They bring a cage of their own.
- Snap programs bring their own too, but can't start inside this one: give them a line with `open`.

No guest is offered a way to capture the screen, to type or click by itself, to read the clipboard
in the background, or to list other windows. This holds for Wayland programs, caged or not.

## Hands

The body answers the `offers` and `do` jobs of the kernel itself for `list_windows`,
`open_app` (never a terminal, since one can run anything), `focus_window`, `type_text`, `press_keys`, `close_window` and `picture_of_window`, plus
`press_other_keys` with `--all-keys`. Anything else goes to the companion program. There is no
socket or bus for it: only the kernel can ask, after its own rules about asking the person.

`--companion PATH` also gives ears and a voice. The microphone and the speaker are then `arecord` and
`aplay` (package `alsa-utils`), else `pw-record` and `pw-play`, unless `--mic` and `--speaker` name others.
The speaker is used without a companion too, for reminders. One that rings also wakes a dark screen.
The microphone program runs only while you hold the talk button. A `stop` of the kernel ends a helper
with SIGTERM, and two seconds later for good.

## What it can't do yet

- One glass. The first screen has it, others stay black; it moves on when that screen is unplugged.
- No lock screen: the kernel's wish to unlock is always refused, since nothing here can prove who sits there.
- No input methods (Chinese, Japanese, on-screen keyboards), no drawing tablets, no locked pointer
  as 3D games want it, no panels or docks of other desktops (layer-shell).
- No notifications and no file-chooser portal of its own; programs use their own.

## For the Linux image

The program itself links these (Ubuntu 26.04 names):

    libwlroots-0.19 libwayland-server0 libxkbcommon0 libpixman-1-0 libdrm2 libxcb1 libxcb-icccm4 zlib1g libc6

wlroots brings the rest: libegl1 libgles2 libgbm1 libvulkan1 libinput10 libseat1 libudev1
libdisplay-info3 libliftoff0 liblcms2-2 libwayland-client0 and libxcb-{composite0,dri3-0,errors0,
ewmh2,present0,render0,render-util0,res0,shm0,xfixes0,xinput0}.

Needed next to them, though nothing links them: `xkb-data` (keyboards), Mesa's drivers
(`libegl-mesa0 libgl1-mesa-dri`), logind or `seatd`, `dbus`.
Good to have: `xwayland`, `bubblewrap`, `curl` (Heme's web requests), a cursor theme
(`adwaita-icon-theme`), `fonts-dejavu-core` or better, a terminal (`foot`).
