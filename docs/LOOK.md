# How it looks

Heme draws cells: a letter, its colour and the colour behind it. A terminal, a screen reader and the tests see
exactly those. A body with pixels gets a better picture of the same thing from `core/look.blood`, in the manner of
the [Blood website](https://blood-lang.org): near-black ground, one red, stamps, names in capitals with a line drawn
under them by hand, and solid things made of dots.

## Cells and art

While something draws its cells, it may add **art**: what a screen with pixels shows in that place.

| Kind | What it is | In a terminal |
| --- | --- | --- |
| `Card` | a panel with a thin edge | a frame of line signs |
| `Cover` | what is written over older art | nothing |
| `Field` `Key` | a box under the prompt, or under a word that can be pressed | nothing |
| `Stamp` | words on a button | the words on a colour |
| `Head` | the name of a panel, underlined in red when it is in use | the name |
| `Big` | large figures in one heavy face | figures of half blocks |
| `Bar` `Curve` `Bars` | how much, a line through numbers, and numbers side by side | half blocks, and eighths |
| `Dial` `Face` | a ring that is partly full, and a clock with hands | the same in the small dots of braille signs |
| `Tick` `Strike` | the box of something to tick, and the line through what is done | `○` or `✓` |
| `Lit` | a solid thing under a lamp, made of dots | the same shape in small dots |
| `Logo` | the drop and the name | `● heme` |

**Nothing in the art may say what the cells don't.** Someone who listens to the screen has to get all of it. A press
is always worked out from cells.

Art moves with its picture: `paste` and `w_draw` take it over with the cells (`Grid.take_art`), and `Grid.fill` puts a
cover over what was there.

## Drawing

`heme_paint` calls `Look.paint`. It keeps its own canvas and the last cells and art, finds the places that changed
(at most 12), and draws those again from the ground up. New things come up in 4 steps, which is off when somebody
wants less motion or the battery is low; the kernel asks for these steps itself (`Desk.rest`). Drawing only what changed has to
give the same picture as drawing everything, and `core/look_tests.blood` checks it.

The rough edges and the dust are worked out from where they are (`grain`), so they never flicker.

The cell on an empty glass turns for 12 seconds after somebody was there. Then it stands still and costs nothing.

## Pictures by name

A widget can show one of these: `sun` `moon` `cloud` `partly` `rain` `snow` `storm` `drop` `ball`, `die1` to `die6`,
`mood1` to `mood5`, `cup` `glass` `basket` `hourglass` `heart` `bell` `coin` `globe` `book` `flame` `note` `target` `star` `gift`
`pill` `plate`. A new one is a few shapes in `tools/genlook_things.py`; each takes about 4 KB for every colour it has.

```
show
  dots "partly"
```

## Letters

| Face | For | From |
| --- | --- | --- |
| text and bold | everything in cells | OpenMono Kinky |
| narrow | names of panels | OpenMono Condensed |
| heavy | large figures, the name | Anton |

All are under the SIL Open Font License 1.1 (`licenses/`). They are kept as outlines, so they are sharp at any size.
Letters they don't have, such as Arabic, come from `docs/WRITING.md`.

`core/look_data.blood` is made by `tools/genlook.py OUT --fonts DIR`: outlines in thousandths of the size, and
the pictures, which are worked out there once by following light onto shapes. A picture is 88 by 88 points, each a
light from 0 to 15, and the kernel turns light into dots.

The website's own code and pictures have no open licence that we could find, so none of them are used here. The colours and the
manner follow it; the drawing is ours.

## Each device its own experience

One kernel, but not one layout made smaller:

- **Watch:** one thing at a glance that fills the screen, or the cell and *hold to talk*.
- **Phone:** one flowing page, with the prompt and the voice under the thumb.
- **Computer:** on an empty screen the prompt stands in the middle. Later it is a wide canvas, with the prompt at the foot.
- **Terminal:** the same cells, with frames.

What nobody uses just now stands open on the ground, without a box. An edge shows what is in use.

A wish **forms while it is typed** (`Desk.form`): what this device can make by itself is shown at once, before Enter. It has no
rights, is not in the ledger, and can't be pressed. The dim rest of the line is what Tab would add, and the last row says what
Enter would do.
