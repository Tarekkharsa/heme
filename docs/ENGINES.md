# Writing an engine

An engine is a WebAssembly module that draws inside a widget: a game, a simulation, a moving
picture. It has a budget and no rights. A widget shows one with a single line, `runs NAME`.

## Start

```
cp -r engines/plasma engines/mine            # then rename plasma to mine in both files
tools/build-engine.sh engines/mine           # writes out/mine.engine
```

Put the text of `out/mine.engine` in Heme as the file `plugins/mine.engine`, and keep this widget:

```
widget mine
about My first engine
size 40 14
runs mine
```

`engines/plasma/main.blood` is the template: about a hundred lines. The script takes
any Blood package inside this checkout. Its folder's name becomes the engine's name (lower-case letters, digits,
`-`), and the file is base64 text, so it can be read, sent and kept like any other file.
`life`, `snake` and `rogue` are built in, and a plugin can't take their names.

## What you export

| Export | Called |
| --- | --- |
| `app_new(seed: u32) -> u64` | once. What it answers is handed back with every frame |
| `app_frame(state: u64, key: u32)` | for every picture. `key` is the key pressed since the last one, or 0 |
| `__wasm_call_ctors()` | once, before `app_new`. Blood's compiler adds it by itself |

A picture is shown when `app_frame` returns, so nobody sees half of one. State lives in the engine's memory and
is gone when the widget closes.

## What you can call

Import these from any module name. All numbers are 32 bits.

| Call | Meaning |
| --- | --- |
| `heme_cell(x, y, ch, fg, bg)` | puts one character. `ch` is a Unicode code point, colours are `0xRRGGBB`. Cells outside the widget are ignored |
| `heme_size() -> u32` | the room there is: `columns << 16 \| rows`. Ask every frame, as it changes |
| `heme_read(path, path_len, out, cap) -> u32` | copies at most `cap` bytes of a file, and answers how many |
| `heme_write(path, path_len, text, text_len) -> u32` | replaces a file and answers 0. At most 4096 bytes |

`heme_read` and `heme_write` need a right to that path, and an engine has none of its own. Without it they answer
`0xFFFFFFFF`, the ledger notes the attempt and the person is told. So does a call Heme doesn't know, without the note.
There is no clock, network or sound. Count frames for time, and make chance out of `seed`.

With the half block `▀` (`0x2580`) a cell holds two dots, `fg` above and `bg` below. They are about square.

## The budget

All engines on the screen share 1,500,000 instructions per picture. A device that finishes them in time gives up to four times as many,
and one that is late or strained down to a quarter. One that needs more isn't stopped: it goes on
where it was in the next picture, and so is slower. After 30 pictures without an end, what it has drawn so far is shown.
Plasma takes about 160 instructions a cell, 300,000 for 80 by 24.

One WebAssembly instruction costs one, and so does a host call. `memory.copy` and `memory.fill` also cost one for
every 8 bytes, and a call one for every 16 locals.

## The limits

- The module is at most 256 KB, and its memory at most 4 MB (64 pages).
- Whole numbers only. Floats, SIMD, threads, references and a start function are refused when it loads. Use tables and
  fixed point, which also makes every machine draw the same picture.
- A function has at most 2,000 locals and gives back at most one value. Calls nest at most 512 deep.
- Touching memory outside its own, dividing by zero or running out of stack ends the engine with a message in its
  widget. Nothing else notices.

A refused engine says why: `plugins/mine.engine is not base64 text`, `unknown instruction 67` (a float), `plugins/mine.engine has no app_new(seed)`.

## Other languages

Anything that makes a plain WebAssembly 1.0 module without floats will do, when it exports the three functions above:
`base64 -w 76 mine.wasm > mine.engine`.
