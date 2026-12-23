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
| `Bar` `Curve` | how much, and a line through numbers | half blocks, and eighths |
| `Lit` | a solid thing under a lamp, made of dots | the same shape in half blocks |
| `Logo` | the drop and the name | `● heme` |
| `Title` | words in one of the two display faces, as tall as their place | the words on one line |
| `Ring` | a ring of small lights, for the devices around this one | nothing |
| `Trace` | a line with a mark for each change, and a drop on the chosen one | the marks in eighths |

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

## A wide screen

From 76 columns on, a screen is a page (`core/canvas.blood`). One thing stands large in the middle, the rest in
columns around it, and all of them begin on the same line. The columns come from the size of the page only, so a new
thing takes a free place and nothing that is there ever moves. What a person puts somewhere stays there; what is let
go within two cells of a line goes to that line. "tidy up" makes the page again, and undo takes it back.

**Nobody has to know a key** (`core/easy.blood`):

- The last row says in ordinary words what can be done now, and each word is a button. The key that does the same
  stands beside it while there is room.
- A thing is dragged by any part of it and sized at its corner. "bigger", "smaller" and "put it away" do it in one press.
- The prompt understands the same: "make the clock bigger", "put it away", "go back in time", "help".
- Words from inside the system (ledger, agent, glass) don't stand on these screens. The launcher lists what is for makers
  last, under "inside", and finds it by its old names too.

What comes up over the page (`core/overlays.blood`) is no box: the page makes room, one thing is written large, and
the rest stands around it. Tools (`core/sheets.blood`) stand side by side while each has 70 columns; the top row
names the others. Narrow and very small screens keep their own ways.

## Pictures by name

A widget can show one of these: `sun`, `moon`, `cloud`, `partly`, `rain`, `snow`, `storm`, `drop`, `ball`.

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
