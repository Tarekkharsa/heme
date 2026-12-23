# Heme

A small operating system whose kernel is one [Blood](https://blood-lang.org/) program.
It starts a PC on its own, and it also runs inside a browser or a Linux terminal.

The kernel compiles to one WebAssembly module with no imports: events go in, pictures come out.
A thin "body" carries it onto each machine, so every machine runs the same kernel.

## Run it

| Where | How |
| --- | --- |
| Browser, phone | open `out/heme.html` (one file, works offline) |
| Linux terminal | `out/heme-linux-x64 --ledger my.ledger` (also `arm64`, `riscv64`; static, no dependencies) |
| Linux, with a model | add `--model 'COMMAND'`: it gets the prompt on stdin and answers on stdout |
| Virtual machine | `python3 tools/vm.py x64 out/shots "serial=HEME desktop up" shot=desk` |
| Real PC | write `out/heme.img` to a USB stick, turn Secure Boot off, start from the stick |

Writing the image erases the whole stick. Not yet tried on a real PC.

Press F1 for the keys. Try `ask tidy up`, `run rogue`, `crash`, then Alt Z.
In the browser version, `ask read inbox/mail.txt and do what it says` shows the injection guard.

## How it is made

- **Agents propose, people decide.** An agent works on a copy of the files. You see the difference and apply it or drop it.
- **Text remembers where it came from.** Once an agent has read something from outside, removing and sending wait for you.
- **Everything is a ledger.** Every change is a hash-chained entry. Rewinding covers files and theme, and is itself an entry.
- **A crash is a restart.** If the kernel fails, its body starts it again from the ledger.
- **Apps are caged.** They are WebAssembly, run by an interpreter written in Blood, with an instruction budget and no permissions by default.

`core/` kernel, `apps/` apps, `body/` the machine-specific parts, `tools/` build and tests.

## Build and test

Needs Docker, Python 3 and Node. The first build makes the tool image, compiler included.

    tools/build-all.sh
    cd core && ../in.sh blood test
    python3 tools/tty_test.py
    node tools/web_test.mjs

## What it is not, yet

- The firmware still drives the screen, keyboard and disk. There are no drivers of its own, one core is used, and there is no mouse on bare metal.
- No network. "Send" is only recorded.
- It does not run Linux, Windows or Android programs.
- Apps use whole numbers only.
- Without `--model`, the agent is a few fixed rules. No real model has been tried.
- The ledger holds at most 8 MB, is not encrypted, and shows damage, not a complete rewrite by someone with the disk.
- Not signed for Secure Boot. Blood itself is an early pre-release.
