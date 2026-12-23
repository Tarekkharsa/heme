# The world's writing

Heme's screen is a grid of cells. This is how text in any script gets into it, and what it costs.

| | |
| --- | --- |
| In the kernel | Latin with every accent (Vietnamese too), Greek, Cyrillic, Armenian, Georgian, Arabic (also Persian and Urdu), Hebrew with points, Thai, Lao, phonetics, signs, arrows, mathematics, lines, about 280 emoji: 4,365 characters, 266 KB |
| In font packs | Japanese (3,482: kana and 3,000 kanji, 583 KB as text), Chinese (simplified, 668 KB), Korean (249 KB), Devanagari (10 KB, see *Not yet*) |
| Anything else | a box with its code in it. Nothing is ever blank |

## Outlines instead of pictures

The commonest 121 signs are still pictures at 10x20 and 20x40, and look exactly as before. Everything else is an outline:
closed curves in sixteenths of a pixel, taken from the font after it was fitted to the pixels of a 10x20 cell. An outline
takes about 60 bytes where pictures in three sizes would take 400, an accented letter is a reference to its letter and its
accent, and one outline serves **every size**. The kernel fills it with whole numbers only, so every machine draws the same.

`paint(…, scale, …)`: below 10, `scale` counts steps of 10x20 as before; from 10 on it is the width of a cell.

| `scale` | cell |
| --- | --- |
| 1, 2, 3 | 10x20, 20x40, 30x60 |
| 15 | 15x30: the size in between, for eyes that need it |
| 10 to 64 | any width, twice as high (25 is 25x50) |

`heme_paint` takes the same numbers. The web page asks for 10, for 15 where the screen has 1.25 to 2 pixels to a point, and for 20 from 2 up. The other bodies
paint in steps of 10x20. A body gets the cell width from `scale < 10 ? 10 * scale : scale`.

A drawn letter is kept in `Fonts`, at most 1.5 MB, and then begun again. The desk keeps one (`Desk.fonts`) for `paint_with`, and only that one
knows the packs; `paint` uses a `Fonts` that lives for one frame. In a browser on a PC a full repaint of 128x40 cells takes 1 ms at
10x20 and 3 ms at 20x40, in any script.

## Font packs

`fonts/NAME.pack` is base64 text, at most 1 MB. `python3 tools/genfont.py pack japanese fonts/japanese.pack` makes one, and
`genfont.py list` shows all. The desk looks for packs in the store's own `fonts/` folder and adds them when they change (`Desk.sync_fonts`).
`Fonts.add(text)` answers what is wrong with one, or `""`.

A pack may come from anybody, so:

- Every length is checked, and numbers read past the end are zeros. A pack made to do harm draws nonsense, and nothing worse.
- It only adds. The kernel's own letters always win, so no pack can make "delete" look like "keep".

The format, all numbers little-endian: `HF1\n`; FNV-1a sum (u32) of the rest; name (u8 length, bytes); number of characters `n` (u16);
number of codes (u8); how many Huffman codes there are of each length 1 to 16 (16 bytes); the codes' symbols; `n` times
character (u24) and place of its outline (u24), sorted. An outline is a string of bits, highest first:

| Bits | |
| --- | --- |
| 2, 8 | how many parts, how many curves |
| 14, 11, 11 | each part: number of another character here, moved by x and y (the middle of the range is 0) |
| 9, 11, 11 | each curve: how many points, the first one's place |
| … | each further point: symbol `on * 121 + size of x * 11 + size of y`, then sign and lower digits of x and of y |

Points that aren't `on` bend the line, as in TrueType. x goes right, y down from the top of the cell; letters stand on y = 240.

## Cells

`Cell` is unchanged. The upper 11 bits of `ch` say more about it: 1 and 2 are the left and right half of a wide
character, 3 and up which one or two marks sit on the letter (`cell_char`, `cell_marks`). `Grid.put` with a plain character works as
always; writing over half of a wide character leaves a space for the other half.

`Grid.text` does the rest by itself:

- **Width.** Chinese, Japanese, Korean and emoji take two cells. Marks join their letter; those that exist as one character with it
  become that character. Characters without a width take none. `columns` counts the same way.
- **Arabic.** Letters take the form their neighbours ask for, lam and alef become one, vowel signs are laid over (two on one letter
  at most: a third is dropped, and `plain_line` says so).
- **Order.** The Unicode bidirectional algorithm (UAX #9), with numbers, brackets and isolates. All 861,948 of
  Unicode's test cases pass (`BidiTest.txt` and `BidiCharacterTest.txt`, 16.0); 62 of them are in the tests.
- **Overrides** (U+202D, U+202E) are shown as a box, never obeyed. Nobody writes them; tricksters do.
- **Control characters** are a box with their code; tab and line end are a space.

| For | Use |
| --- | --- |
| text in a field, Arabic at its right | `Grid.text_aligned(x, y, w, s, side, fg, bg)` |
| an input with a cursor and taps | `let l = line_order(s, .Auto)`, then `Grid.line`, `l.caret(byte, w)`, `l.tap(column, w)`. All three share one rule for where the line begins. A line from the right needs one column more than its letters, for the cursor at its end |
| cursor keys | `next_stop(s, at)`, `prev_stop(s, at)`: never between a letter and its marks |
| a long line in a narrow place | `fold_line(s, w)`, `fit_head(s, w)`, `fit_tail(s, w)` |
| which way a text goes | `base_direction(s)` |
| **words a person says yes to** | `plain_line(s)` |

**`plain_line`** is for cards. Whatever turns text around, takes no room, only looks like a space or can't be drawn is named:
`open [U+202E]cod.exe`. When Latin and Arabic or Hebrew are mixed, plain bidi lets a name from the right pull the numbers beside it to its other side;
`plain_line` pins each stretch where it stands. It does not catch letters that look alike (a Cyrillic `а` in `pаypal`). It returns text to show, not to store: it holds
invisible marks of its own. A mixed line then reads strictly from the left, which is wrong for a card worded in Arabic or Hebrew: there, give the card's
own words to `Grid.text_aligned`, and only the foreign part (a path, a command), on a line of its own, to `plain_line`.

## Typing

`core/typing.blood` is what every input uses: the prompt, the launcher, the agent, widget inputs and the editor.

| For | Use |
| --- | --- |
| a character a body sent | `typed_char(code)`; from U+10000 up it carries bit `0x200000`, see `heme_key` in [DESIGN.md](DESIGN.md) |
| the cursor | `back`, the bytes **after** it: 0 is the end, and stays the end when text is added |
| a key in a line | `line_key(mut s, mut back, code, most)`: letters, Backspace, Delete, Left, Right, Home, End |
| the line with its lead and cursor | `Grid.prompt(…)`, and `prompt_tap(…)` for a tap in it |
| a part of a longer line | `seen_line(s, at, w)`: what fits around the cursor |

Left and Right move the way the line runs: in a line that begins at the right, Left goes on in the text. In a word of the other direction the
cursor moves against the key, as in most editors.

Text that an input method hasn't finished stays with the body. The web page shows it in a strip above the prompt and sends it once, when it is finished.

## Words a person says yes to

`apart(own, foreign)` gives Heme's own words and then what came from outside. Anything but plain ASCII stands on a line of its own, through
`own_line`, which is `plain_line` pinned to run from the left. Nothing is cut: long lines fold, and a card that doesn't fit is read on with `y` before `y` means yes.

## Terminals

Most terminals neither order nor join, so `ansi` sends cells as they are seen: from left to right, Arabic in presentation forms.
The few that do both would turn it around again. Before the first such letter `CSI 8 l` tells them not to, which
VTE (GNOME) and mintty follow; Konsole has a setting for it, and the rest ignore it. The terminal body says `CSI 8 h` when it leaves. After any sign whose width terminals disagree about, the
cursor is placed anew, so one wrong guess can't push the rest of the line. Control characters never reach the terminal, whoever put them in a cell.

## The tables and fonts

```
python3 tools/genfont.py core core --ucd UCD --emoji NotoEmoji.ttf
```

needs FreeType, Pillow, DejaVu Sans Mono and Noto (Debian: `fonts-dejavu-mono fonts-noto-core fonts-noto-cjk`), `NotoEmoji[wght].ttf` from
github.com/google/fonts, and three files from unicode.org/Public/16.0.0/ucd in `UCD`: `BidiMirroring.txt`, `BidiBrackets.txt`,
`ArabicShaping.txt`. The tables follow the Unicode version of Python's `unicodedata`. Run it again after a font changed: the same fonts give the same files.

## Not yet

- **Devanagari** and its relatives need their letters joined and turned around. The pack shows each letter and its signs, conjuncts with a visible virama,
  and a short i after its letter instead of before. That can be deciphered, not read.
- Syriac, N'Ko, Mongolian and other joined scripts besides Arabic.
- Emoji made of several (families, professions) show their parts beside each other; skin tones are left out; flags are two letters.
- Bold and italic.
