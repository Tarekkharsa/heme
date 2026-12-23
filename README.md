# Heme

An operating system that starts empty. You say what you want, an agent makes it, you see it running, and you keep it or
drop it. Its kernel is one [Blood](https://blood-lang.org/) program that runs the same on every device, and your
devices act as one.

**This is an early version.** Nobody independent has checked how safe it is, and most of it has only run in virtual
machines, emulators and headless browsers. Keep nothing important in it. [What is tested](#what-is-tested-and-what-isnt) says exactly what.

## Ideas

- **No apps.** There are *widgets*, small programs in Heme's own language that you ask for in words, and *plugins*, which teach
  the system new words and data. A widget says what it may touch, and you see that before you keep it.
- **Your devices are a circle.** One link or QR code joins a device. What you make is on all of them. Everything between them
  is sealed, so the hub that passes it on can't read it. No account.
- **One device lends to another.** A browser without a model uses your computer's. A phone without the net borrows it.
- **Your voice, their hands.** Hold a button on the phone and say "open Firefox on my computer". You allow each device once, at the
  computer, by comparing six digits. A risky action shows a card with exactly what will be done, and only a touch says yes. A voice never does.
- **Agents propose, people decide.** Text from outside is marked, and an agent that read some can't act on it alone.
- **Nothing is lost.** Every change is an entry in a ledger. Rewind to any moment. A crash is a restart from it.
- **You don't have to move.** Start with one widget in a browser, and go on only as far as you like.

[Why Heme exists](docs/WHY.md) has the longer story.

## Run it

First build it (below), then:

| Where | How |
| --- | --- |
| Browser, phone | open `out/heme.html`, or start `out/heme-hub --lan --page out/heme.html` and open the address it shows |
| Linux terminal | `out/heme-linux-x64 --ledger my.ledger` (also `arm64`, `riscv64`; static) |
| with a model | add `--model 'COMMAND'`: it gets the prompt on stdin and answers on stdout |
| with ears, a voice and hands | add `--companion companion/heme-companion` ([setup](docs/COMPANION.md)) |
| A PC without any other system | write `out/heme.img` to a USB stick and start from it, or [install it](docs/INSTALL-PC.md) |
| A PC with Linux's drivers underneath | `tools/build-linux.sh`, then write `out/heme-linux-pc.img` ([more](docs/INSTALL-LINUX.md)) |
| As the desktop of a Linux computer, with your old programs in it | `tools/build-session.sh` ([more](docs/SESSION.md)) |
| Virtual machine | `python3 tools/vm.py x64 out/shots "serial=HEME desktop up" shot=desk` |

Writing an image erases the whole stick.

### Your first circle

1. On the computer: `out/heme-hub --lan --page out/heme.html`
2. In another terminal: `out/heme-linux-x64 --ledger my.ledger --hub HOST:7777 --companion companion/heme-companion`, then type `circle new`
3. On the phone, open the link it shows, or scan the code (Alt C).
4. To use the computer from the phone, type `hands on` at the computer, `use NAME` on the phone, and compare the digits.

A browser gives a page the microphone only over https. [Anywhere](docs/ANYWHERE.md) says how to get that.

## Read more

[Widgets](docs/WIDGETS.md) · [Circle](docs/CIRCLE.md) · [Voice](docs/VOICE.md) · [Hands](docs/HANDS.md) · [Moving in](docs/MOVING.md) ·
[Bringing your files](docs/BRING.md) · [Writing](docs/WRITING.md) · [Engines](docs/ENGINES.md) · [Design](docs/DESIGN.md)

`core/` is the kernel, `body/` the part for each machine, `hub/` and `hub-cloud/` pass messages, `companion/` and `bring/` help on a
computer with another system, `linux/` makes a full system on Linux's drivers, `tools/` builds and tests.

## Build and test

Needs Docker, Python 3 and Node. The first build makes the tool image, compiler included.

    tools/build-all.sh
    (cd core && ../in.sh blood test)
    python3 tools/tty_test.py
    node tools/web_test.mjs
    node tools/hub_test.mjs
    python3 tools/circle_test.py

## What is tested, and what isn't

- **Tested by programs:** the kernel; the Linux terminal; Chrome without a window; bare metal in QEMU on x86-64, ARM64 and RISC-V; the Linux image
  in QEMU; the desktop session without a screen; a phone and a computer as two processes in one circle, from a spoken sentence to
  the deed and back.
- **Not tried yet:** any real phone, watch, PC, graphics card, Wi-Fi or microphone; Firefox and Safari; an installation on a real disk.
- **Not reviewed:** the protocols and Blood's cryptography. A hub can't read your circle, but it can hold messages back.
- **Not finished:** the guided move and the file shelves are built but not on the screen yet. Letters of Devanagari aren't joined.
- The ledger isn't encrypted on the disk. The images aren't signed for Secure Boot. Blood itself is an early pre-release.
