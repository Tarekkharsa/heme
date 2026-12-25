# How it looks

Heme draws cells: a letter, its colour and the colour behind it. A terminal, a screen reader and the tests see
exactly those. A body with pixels gets a better picture of the same thing from `core/look.blood`, in the manner of
the [Blood website](https://blood-lang.org): near-black ground, one red, names in capitals, and solid things made of dots. The ground is plain. What a person has
stands on it on cards with round corners, and the cards of a page begin and end on common lines.

## Cells and art

While something draws its cells, it may add **art**: what a screen with pixels shows in that place.

| Kind | What it is | In a terminal |
| --- | --- | --- |
| `Card` | a panel with round corners and a thin edge. The one of a thing begins a little above its first row | a frame of line signs |
| `Cover` | what is written over older art | nothing |
| `Field` `Key` | a box under the prompt, or under a word that can be pressed | nothing |
| `Stamp` | words on a button with round corners and a lit upper edge, the loud one in red. Words the button face can't write, such as Arabic or an arrow, stay in their cells and stand in the middle of the key all the same | the words on a colour |
| `Head` | the name of a panel. Which one is in use, the edge of its card says | the name |
| `Big` | large figures in one heavy face | figures of half blocks |
| `Bar` `Curve` `Bars` | how much, a line through numbers, and numbers side by side | half blocks, and eighths |
| `Dial` `Face` | a ring that is partly full, and a clock with hands | the same in the small dots of braille signs |
| `Tick` `Strike` | the box of something to tick, and the line through what is done | `○` or `✓` |
| `Lit` | a solid thing under a lamp, made of dots | the same shape in small dots |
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
(at most 12), and draws those again from the ground up. What a person just did comes up in 4 steps; the kernel asks for
these steps itself (`Desk.rest`). Drawing only what changed has to give the same picture as drawing everything, and
`core/look_tests.blood` checks it.

Where there is room (28 rows or more, and not a narrow screen) the prompt, the examples and the buttons reach a little
over their rows, so that they look like something to press; cells and presses stay where they are. A button that looks
like one names no letter. A terminal has only letters to show it with, so there it says `y join`. The key works on both.

## Motion that explains

A screen with pixels shows what happened to a thing (`core/motion.blood`):

| What happened | What is seen |
| --- | --- |
| it was made, or put on the screen | it comes up out of the ground |
| it arrived from another device | it comes down from the top, where the devices are |
| it was moved, or others made room | it comes from where it was |
| it was taken away, dropped or undone | it sinks, and what belongs there comes through |
| it was kept | a stamp around it, once, that dries away |

Ten steps, about a sixth of a second. There is none of it for somebody who said "less motion" or whose battery is low:
then every picture is drawn at once. The kernel reads what happened off the things on the screen, between one picture
and the next, so there is no clock and no chance in it: the same events move the same way on every device, and the last
step is exactly the picture that would have been drawn at once (`core/motion_tests.blood`). A body adds only what is
truly its own, such as a tick in the hand.

What changes by itself, such as the hand of a clock or a new minute, is drawn at once and never in steps. Nothing moves
while nothing happens, so nothing wakes a sleeping computer for it.

## Words that can be read

Every letter stands at least 4.5 to 1 against what is behind it, in every look, with strong colours and without, on
every kind of device. That is not left to each place that draws: when a screen is finished it is gone over once
(`core/legible.blood`), and a colour that is too close is moved towards the ink of the look, no further than it has to
be. Lines, blocks and the dots of pictures keep their shade, which is their meaning. A terminal gets the same cells, so
it can be read as well. `core/look_contrast_tests.blood` draws real screens in all looks and measures them.

## Looking at it

Tests of text can't see pixels. `node tools/look_shots.mjs after` draws the same scenes (empty, six things, a question,
typing, a call, Arabic, light, large letters) on a phone, an old small phone, two watches, a tablet, a laptop, a monitor
and a television, at the cells and pixels each really has, into `out/shots/look/`; with pictures of an earlier kernel in
`before/` it puts both side by side. `node tools/look_shots.mjs readme` makes the pictures of the README.
`node tools/large_shots.mjs` opens the real page in Chrome on eight screens from a foldable phone to an ultrawide monitor,
with none, one, two, three and twelve things, and lays the pictures on one sheet, `out/shots/sheet-large.png`; with an
older page as its argument it shows both.
`node tools/look_cost.mjs` says how long a frame takes and how often an idle minute wakes a body and makes it draw.

The cell on an empty glass turns for 12 seconds after somebody was there. Then it stands still and costs nothing.

## A wide screen: the room

From 76 columns on, a screen is a room (`core/room.blood`). One rule holds from an open foldable phone to a television:
**what a person put somewhere stays there; everything else Heme places, from the size of the screen and the order of
the things and from nothing else.**

- **Sharing.** The things Heme places share the largest empty part of the screen, in strips side by side or below
  each other. Every such cut is tried. The one that writes everything largest wins, then the one that writes the
  first thing larger (by one size at most), then the one whose shape is nearest to the screen's. So one thing fills a
  tablet as it fills a watch, two stand side by side on a screen that lies and below each other on one that stands,
  three are one large and two beside it, and twelve are a grid.
- **Larger, not only more.** A thing is laid out on the cells it asks for and drawn with cells up to four times as
  large, in half steps (`core/inset.blood`). Letters, pictures and buttons grow together, a press is counted back to
  the cell it meant, and somebody who doesn't see is told the same words. All things of a page are written alike;
  only the first may be larger. A game and a photo keep sizes of their own. A screen of letters alone writes
  everything at one size, and is only placed.
- **A few that nearly fit** (up to six) stand on one screen all the same: the tallest give up rows, down to nine. A thing
  draws its picture smaller first and keeps its words.
- **Too many** make a page that scrolls, in rows of as many as stand side by side. There they are written larger
  only while two of them still stand on the screen together.
- **Nothing is remembered** about a thing Heme places, so the same things look right again after the screen was
  turned, the window halved or the device changed. `glass/DEVICE` says who placed a thing (`heme NAME`,
  `you NAME`). A thing with neither line is from before this rule: it stays where it was and is drawn as it was, so
  nobody's screen changed with the update.
- **A hand makes it yours.** Moving and sizing, by finger, mouse, keys or voice, and "bigger" and "smaller" put a
  thing where it then stays, written as large as the place given to it allows. It keeps clear only of what stays;
  what Heme placed makes room. "tidy up" gives everything back to Heme, "in the middle" only the thing in focus, as
  the first and largest, and undo takes either back.
- **Edges.** The margin grows with the screen and is never less than a television hides. A few rows above the prompt
  stay free for what Heme says. A longer answer moves the page up for as long as it stands, as a keyboard does, and
  never against a hand that turns the page. A question of Heme's lies over what Heme placed, and beside what a
  person placed.
- Where one reads from the right, the first thing stands on the right.

It is whole numbers throughout, so the same events give the same picture. Of a thing that is written large only the
part that changed is painted, and a still screen is not painted at all. On a page and on a watch every thing is
written as usual, also when the window was a room a moment ago.

Today's systems sort a window into classes (Android by widths of 600, 840, 1200 and 1600, Windows by 640 and 1008,
Apple by two size classes), give a widget a few fixed sizes, and keep a twentieth free at the edge of a television.
Heme has one rule and no classes, and its things have no fixed sizes. What it rests on: that the cell a body chooses
is right for Heme's own rows, so only the things have to grow. The other way is to grow the cell itself with the
screen and the distance, as those systems do with their units. That grows everything, and it changes how many cells
a screen has, which moves every thing a person placed; see "What is not good yet".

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

A widget can show one of these: `sun` `moon` `cloud` `partly` `rain` `snow` `storm` `drop` `ball`, `die1` to `die6`,
`mood1` to `mood5`, `cup` `glass` `basket` `hourglass` `heart` `bell` `coin` `globe` `book` `flame` `note` `target` `star` `gift`
`pill` `plate` `brush` `shirt` `shoe` `bag` `bed`. A new one is a few shapes in `tools/genlook_things.py`; each takes about 4 KB for every colour it has.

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

- **Watch:** one thing at a glance that fills the screen, or the cell and *hold to talk*. Large figures are centred, what is
  pressed is two or three rows high, and a notice is one sentence where the dots are. A new thing is answered with two halves.
- **Phone:** one flowing page (`core/pages.blood`), with the prompt and the voice under the thumb. What came last is on top and
  largest. Two small things after it stand side by side. Each is as high as what it shows, whatever size its file asks for.
- **Tablet, computer, television:** on an empty screen the prompt stands in the middle, under the cell, which is as large as
  a third of the glass. Later it is the room above, with the prompt at the foot: the same rule gives a tablet that stands a
  column, a monitor a grid, and a television one or two things that can be read from across the room.
- **Terminal:** the same cells, with frames.

Every thing stands on a card, so that a page of several reads as a tidy one and not as pictures that float. Cards in a row
or a column begin and end on common lines, whatever they hold. The edge of the one in use is a little redder.

What is not good yet: the top row, the prompt and the words at the foot keep the size of a cell on every screen, which
is small on a large monitor and from across a room. For that the body has to choose a larger cell and say so, and what
people placed has to be carried over. A thing that is only tried is shown at its usual size and grows when it is kept.
"In the middle" makes a thing the first, which is the middle only while it is alone. Three things are already a page
that scrolls on a television. Buttons that are one row high are small for a finger wherever a thing is written at its
usual size. A thing written three times as large has nine times the dots and costs about as much more to paint:
a clock that fills a laptop's screen costs about eight times as much each second as a small one. All text has one width of letter, which is plain to read and looks like a typewriter.

A wish **forms while it is typed** (`Desk.form`): what this device can make by itself is shown at once, before Enter. It has no
rights, is not in the ledger, and can't be pressed. The dim rest of the line is what Tab would add, and the last row says what
Enter would do, and who does it: this device, or the AI on which device. A wish that changes something shows what is different
before Enter (`core/differs.blood`). When a wish lacks something, such as the day, Heme asks for it. When it can't be done, Heme
says so in plain words and offers the nearest thing.

**Next steps** (`core/nextsteps.blood`) stand as two or three buttons above the prompt after something was made. The kernel works
them out without a model. They can be pressed, typed or said, and go away by themselves.

**The AI at work** (`core/atwork.blood`) looks the same wherever it works: one strip with what it does now in everyday words, "stop",
and "undo" when it is done. What it ran and touched, word for word, is behind "details".

### With a finger only

Whoever has a phone or a watch needs no key and no command, and is never shown the name of one:

| Finger | Phone | Watch |
| --- | --- | --- |
| tap | presses; the row beside a button counts too | the same |
| sideways | moves a thing aside: *change* and *take off* | the next page |
| hold | picks a thing up to put it elsewhere, or opens its menu when it is let go | opens its menu; on the talk page it listens |
| up from the foot | everything that can be opened, also under *more things* | the talk page, then *more things* |
| *back*, *close* | at the foot of a tool, at the top of the list | sideways |

The lists use the words of somebody who never used a computer (`page_tools`, `page_name`): *what happened here* and not
ledger. A widget is told where it stands by `Stage`, and `stage_paint` draws what is different there. When a phone's text is
set larger there are fewer columns: buttons go below each other and pairs become single things.
