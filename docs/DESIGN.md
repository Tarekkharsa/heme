# Heme 0.2: the empty system

Heme starts with nothing on it. You say what you want, an agent writes it, you see it running
before you keep it. Your devices form a circle, and what you made is on all of them.

## Who it is for

Everybody: a child, a grandparent, somebody who can't see the screen, and a developer. On every device they have.

- Everything can be done by touch, with a mouse, with keys alone, and by typing or saying what you want. Keys are a faster
  way for those who like them, and never the only way.
- Nobody has to learn a command. "Where is my shopping list", "put the clock away", "undo that" and "help" work as
  they are, in each of the five languages and by the name the screen shows for a thing (`core/said.blood`,
  `core/plain.blood`). An answer never names a command to learn when a sentence would do.
- Words on the screen are words people use. *Ledger*, *kernel* and *glass* are for this folder, not for the screen.
- Nothing is lost by trying. A plain thing, a list, a timer, a reminder or an appointment, is kept as soon as it is asked
  for, and its answer says so and that "undo" takes it away (`core/atonce.blood`). A draft asked "keep it?" about a thing that
  had nothing to allow, and whoever went on talking without pressing "keep" lost it. What reaches the net, uses a plugin or
  runs a program is still shown first, with what it may do, because keeping it is what allows that; so is anything a model
  wrote, and anything that didn't come from the person's own sentence. Undo says what it took back.
- What was said is done, not only made ready. A timer whose length was said runs at once: who says "a timer for 10 minutes" turns to the stove. Said again, the same
  timer runs again when it is over; while it runs, a second one begins beside it.
- The terminal, the files and the monitor are one wish away. They are not what a new person sees first.

## Apps, widgets or plugins?

| | App | Widget | Plugin |
| --- | --- | --- | --- |
| What it is | a closed program with its own files and look | one small text file that shows something | one small text file that gives the system a new ability |
| Can an agent write it in one go | rarely | yes | yes |
| Can you read all of it before allowing it | no | yes | yes |
| Works with other parts | only if both makers agree | shares plugins and files | that is its purpose |
| Moves between devices | install again | the file and its state move | the file moves |

**Verdict: no apps.** An app is a widget that grew walls. Heme has two things: widgets, which you see,
and plugins, which widgets and the agent use. Heavy computing (a game, a decoder) is an *engine*: a
WebAssembly module with a budget and no rights, shown inside a widget.

What an app still does better: large tools such as a video editor. A widget can fill the screen and
use engines, but nobody has built something that big here.

## What we took from others

From [Pi Roam](https://pi.dev/roam): a small base with everything else as plugins; widgets as one versioned
document with shared live state; a widget's errors go back to the agent that wrote it; plugins describe
themselves so agents can use them; a broken plugin is left out and never stops the system.
What we do differently: Roam's docs say it has no sandbox yet and a server that owns the data. Here a
widget or plugin has only the rights written at its top, and there is no server that can read anything.

From [Omarchy](https://omarchy.org): how fast a computer feels when every step has a key, and that a system may have taste.
What we do differently: it is one opinion for people who like keys, on computers. Heme is for everybody, and each kind of
device has its own form (`docs/LOOK.md`).

From Apple's Continuity: it should just work when devices are near. What we drop: one brand, one account,
and a separate feature for each trick.

## The circle

A circle is the devices of one person. Joining is opening a link or scanning a picture, and a yes on a device
that is already in: no account, no install (a browser is enough), no brand. Each device has keys of its own that
never leave it (`docs/KEYS.md`). Everything follows from one idea: **everything is a file, and the
circle shares files.** Widgets, where they sit (`glass/DEVICE`), their state (`state/NAME`), plugins and the
theme are files, so they follow you without a feature each.

- **Move, don't mirror.** Moving a widget to another device moves the program and its state. It then runs there.
- **Lend.** A device without a network or a model uses another's. The lender checks the request itself.
- **Steer.** One keyboard drives any device in the circle.
- **Drift and mend.** Devices work alone and merge when they meet. When two changed the same file, both versions are kept; what a widget
  keeps is put together line by line (`docs/CIRCLE.md`).

**One thing for another person.** "Share my shopping list with Anna" gives a link to that one widget and what it holds. Anna's devices are a circle of
their own and stay one: the shared thing is a small circle beside both, with its own key, its own room at the hub and four files, and no way to ask,
steer, borrow or name anything else. What comes from another person needs a yes at the device, may never reach files, an agent or a plugin, and what it
holds counts as text from outside. Two who change it apart are merged. `docs/SHARING.md` has all of it.
- **Blind hub.** Something must pass messages between devices. It sees only sealed bytes.
- **A card for everything.** "Make me a card" keeps one sealed copy of a person's things at the hub and shows a card, a picture and eight
  groups of letters, that opens it. Somebody whose only device is lost says "put my things here" on any new one, scans or types the card,
  and has everything back. It is in their circle again as a new device once a device there said yes, or goes on alone when none is
  left. No account, and the hub can read nothing. `docs/CIRCLE.md`, "The card".

`private/` never leaves a device.

## Every device

One kernel, several ways in. The body is the only part that differs.

| Device | Way in | What it replaces |
| --- | --- | --- |
| Any phone, tablet or computer with a browser | open the page, or an invitation | nothing |
| Android phone, tablet, TV, Wear OS watch | the Android body: an app that can be the home screen | the home screen, not Android itself |
| PC or Intel Mac with UEFI | the USB image, then "install" beside the old system or on the whole disk | the operating system |
| Older PC without UEFI, Raspberry Pi, phones that can run a mainline Linux kernel | the Linux image: a Linux kernel for its drivers, with Heme as its only program | the operating system |
| Linux terminal, or a server over SSH | the static program | nothing |
| Linux with a screen | Heme as the desktop session; programs made for Linux run as guests | the desktop, not Linux |
| Windows | the Windows body, a small program; or WSL, or the page | nothing |
| Mac, iPhone, iPad, Apple Watch | the Apple body, built with Apple's tools. Without a paid account it must be installed again every 7 days | nothing |
| iPhone, iPad without that | the page, on the home screen | nothing |

Not possible today: replacing the system itself on Apple's phones, watches and Apple Silicon Macs, or on locked Android phones.

## Voice and hands

You tap a button on your phone and say "open the budget on my computer". The phone only records. Your computer
turns the sound into words, works out what you want and does it. The rules come from
[Relay](https://github.com/Tarekkharsa/relay-voice), the voice app this grew out of:

- **A voice can be misheard, so a voice never approves anything.** A risky action shows a card with the exact words of
  what will happen. Only a touch or a key on that card allows it.
- **Off until you turn it on, at the computer.** Being in the circle gives a device no hands. A person at the computer
  allows each device by name, after both screens show the same six digits.
- **Named actions, not a shell.** The computer offers a list of actions. Nothing outside it exists. Running any command
  is one more action that is off by default and always asks.
- **Nobody has to hold a button.** One tap begins a call. The microphone stays open, the kernel finds the sentences, and each goes the way
  of a held button, with the same rights. It is always seen, in red, and one tap ends it.
- **Your sound stays in the circle.** It goes sealed to your own computer and nowhere else, unless you connect a voice service yourself.
- **It shows, and it stops.** The computer says who is using it and doing what. One key takes all hands away at once.
- **"Needs you".** Work that waits for an answer appears as a card on whichever device you are holding.

---

# Contracts

Everything below is what the parts agree on. `core/*.blood` holds the exact signatures.

## Widget language

One text file per widget at `widgets/NAME`, per plugin at `plugins/NAME`. Lines; blocks by indenting two
spaces; `#` starts a comment at the start of a line. The first line is `widget NAME` or `plugin NAME`
(lower-case letters, digits, `-`).

```
widget weather
about Weather for one city
size 30 9
needs net api.open-meteo.com
keep city = "Dubai"
keep lat = 25.2
keep lon = 55.3
get now every 30m "https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}&current=temperature_2m"

show
  dim "{city}"
  if now.ready
    big "{round(now.current.temperature_2m)}°"
  else
    dim "{now.why}"
  button "refresh" -> refresh

on refresh
  fetch now
```

Top level:

| Line | Meaning |
| --- | --- |
| `about TEXT` | one sentence |
| `size W H` | wanted size in cells, frame included |
| `needs POWER TARGET` | a right: `net HOST`, `read PREFIX`, `write PREFIX`, `agent` (no target) |
| `uses NAME` | may call plugin NAME as `NAME.give(args)` |
| `keep NAME = EXPR` | state; saved, follows the widget between devices |
| `let NAME = EXPR` | worked out again whenever it is read |
| `get NAME every DUR TEXT` | a web source. `NAME.ready` (true/false), `NAME.why` (text), else fields of the JSON reply; `NAME.text` is the raw reply. Asked again after DUR, and at once when its address changes |
| `every DUR` + block | runs the block on a timer (at least `1s`) |
| `on EVENT` or `on EVENT(a, b)` + block | runs when a button, check or input names it |
| `rings LIST` or `rings LIST -> EVENT` | what calls the person, and when, see "Rings" |
| `show` + block | what is drawn |
| `runs ENGINE` | shows an engine instead of `show` |
| `give NAME(a, b) = EXPR` | plugins only: a function others may call; `about` text may follow on the next line, indented: `about TEXT` |
| `command WORD REST = EXPR` | plugins only: typing `WORD ...` at the prompt says EXPR; REST is the text after WORD |

Durations: `10s 5m 2h 1d`. Show elements, one per line: `text`, `big` (large digits and capitals), `title`, `dim`,
`hot`, `good`, `warn`, `bad` (each + EXPR); `bar EXPR of EXPR`; `spark LIST`; `dots LIST` (texts; any character but space
or `.` is a lit half-cell) or a picture by name, `dots NAME, EXPR of EXPR` for a smaller one; `stamp EXPR` (a red label);
`pair EXPR, EXPR` (both ends of a line); `dial EXPR of EXPR, TEXT` (a ring with a short text inside); `face TIME` (a clock with hands);
`month N, DATES` or `month N, DATES -> EVENT` (DATES are texts like `"2027-01-31"`, days since 1970, or a calendar's records with `day`, `last` and
`every: "year"`, or `every: "week"` and `until`, which mark that weekday from the first day to the last, or `every: "month"` as in the rings; each day is then a button that gives EVENT the day since 1970); `bars LIST, NAMES` (columns); `line`; `gap`; `button EXPR -> EVENT(args)`; `check EXPR EXPR -> EVENT(args)` (on?, label);
`input NAME EXPR -> EVENT` (a text field; EXPR is its hint; in the event `typed` is what was entered and the field is cleared);
`row` + block (children side by side); `column` + block (below each other, inside a row); `if`/`else if`/`else`; `for X in LIST` or `for X, I in LIST` (I starts at 0).

In events: `NAME = EXPR`, `NAME += EXPR`, `-=`, `add EXPR to NAME`, `drop INDEX from NAME`, `set NAME[INDEX].FIELD = EXPR`,
`if`/`else`, `for`, `fetch NAME`, `tell EXPR` (a short notice), `write PATHEXPR EXPR` (needs write), `ask EXPR` (hands words to the agent; needs agent).

Values: numbers (decimal, exact to six places, no floats, so every machine agrees), text `"a {expr} b"` (`{{` for a brace),
`true`/`false`, lists `[1, 2]`, records `(name: "x", done: false)`, `none`. Operators `+ - * / % == != < <= > >= and or not`,
`+` joins text and lists, `a if c else b`, `x.field`, `x[i]`. Reading a missing field gives `none`; arithmetic on `none` is an error.

Functions: `round floor ceil abs min max sum len upper lower trim join(list, sep) split(text, sep) slice(x, from, to) contains(x, y)
range(n) sort(list) number(text) text(x) fixed(x, places) pad(x, width) clock(format, hours) random(n) file(path)` (needs read)
`date(day)` (`(year, month, day, weekday)` of a day since 1970) `days(year, month, day)` (the other way round) `sin cos tan(degrees)` `asin acos(x)` `atan(y, x)` (degrees, in whole millionths: prayer times are worked out with them)
`now` (seconds since 1970, UTC), `today` (`(year, month, day, weekday, hour, minute, second)`, local), `device`, `wide` (true when the glass has room for a week side by side, false on a phone or a watch), `me` (what this person asked to be called, or ""; only a widget that needs nothing knows it).
`clock` fills `HH H12 MM SS AM DDDD DDD D MMMM MMM YYYY MO`; without `hours` it is local time, with it UTC plus that many hours.

Limits: source 16 KB, state 64 KB, 20,000 steps per event or picture, lists 2,000 long. Passing one stops that event with
an error naming the line. An error is shown inside the widget and never leaves it.

**Rights.** The `needs` lines are the whole of what it may do, and keeping the widget is what grants them. Changing them
means asking again. `write` can never reach `widgets/ plugins/ glass/ system/`. A widget that needs both `read` and `net`
is called out, since it could send what it reads. A reply from the web is foreign text, and so is the state of any widget that
needs `net` (or uses a plugin that does).

## Files

| Path | Holds |
| --- | --- |
| `widgets/NAME`, `plugins/NAME` | source |
| `plugins/NAME.engine` | an engine, base64 WebAssembly |
| `state/NAME` | the widget's `keep` values |
| `state/rung.DEVICE` | what was answered on that device to things that rang |
| `glass/DEVICE` | lines `NAME X Y W H`, in the order made. A first line `page W H` says for which size; without it the places count as they are. `heme NAME` says that Heme places the thing and its numbers are only where it last stood; `you NAME` that a person put it there since. A thing with neither stays as it is (docs/LOOK.md, "A wide screen") |
| `system/theme` | the look |
| `fonts/NAME.pack` | letters the kernel doesn't have, see `docs/WRITING.md` |
| `notes/NAME.txt` | a text from the page to write on: the first line is its title, see "A page to write on" |
| `media/p-ID`, `media/sounds.DEVICE` | a photo's name, hash, size and small picture; the songs a device holds. The bytes stay with the body: [MEDIA.md](MEDIA.md) |
| `system/follows.DEVICE` | what this device was asked, does and has in front, for the others of the circle: [FOLLOWS.md](FOLLOWS.md) |

## The border (exports)

As in 0.1 (`heme_boot` … `heme_note`), plus:

A body tells its device's language once after each `heme_load`, as the note `@language` and the setting: `@language de-AT`
from a browser, `@language ar` from Android, Windows or Apple, `@language de_DE.UTF-8` from a terminal's `LANG`. The kernel keeps
it in `private/language` when it is one of its five, speaks it until the person says which language they read
(`system/language`), and never sends it to the circle (`core/here_tongue.blood`). The terminal body takes its time zone
from `TZ` or `/etc/localtime` itself (`body/rt/zone.h`), unless `HEME_UTC_OFFSET` names one.

| Export | Meaning |
| --- | --- |
| `heme_boot(cols, rows, wall_ms, powers, body)` | `powers`: 1 a model answers, 2 the net answers. `body`: the kind of device, or `=NAME` when the person has named it |
| `heme_seed(h, 32 bytes)` | true randomness. Without it there is no circle |
| `heme_zone(h, minutes + 1440)` | minutes east of UTC. `wall_ms` is local time |
| `heme_hub(h, "host:port")` | a hub this body can reach, used by a new circle |
| `heme_join(h, link)` | join the circle of this link. `outside ` before it: another app sent it, so a new device asks too. Also a link to a shared thing, and one with a widget in it (`#add-NAME`, `#add.CODE`), which becomes a draft |
| `heme_pointer(h, kind, x, y)` | 0 down, 1 move while down, 2 up, 3 the system took the touch away: nothing is pressed, 4 the menu is wanted here: the other button of a mouse, two fingers on a pad, the menu key. The kernel never sees which button it was, so a body sends 4 in place of a press; a kernel that doesn't know 4 presses nothing. With 8 added it was a mouse: after a finger the buttons are larger, after a mouse all stays where it is |
| `heme_typing(h, x, y)` | For a keyboard on the screen. Bit 1: a tap on this cell is on something text goes into. Bit 2: a call is on. Bit 3: that something is a tool, where arrows and Esc help. Bit 4: a question waits for its answer |
| `heme_dial(h, out)` | the hub to be connected to, or nothing. Ask when tick says DIAL |
| `heme_linked(h, up)` | the connection to the hub opened (1) or closed (0) |
| `heme_link_out(h, out)` | next frame for the hub, 0 when none. Ask when tick says LINK, until 0 |
| `heme_link_in(h, frame)` | a frame from the hub |
| `heme_net_out(h, out)` | next web request as `ID\nURL`, 0 when none. Ask when tick says NET, until 0 |
| `heme_net_in(h, id, status, body)` | its answer; status 0 when it failed, and then body says why |
| `heme_rest(h)` | how many milliseconds the body may sleep after a tick when nothing happens, at least 1 and at most a minute |
| `heme_now(h, now_ms)` | the time by the clock of `heme_tick`, told on waking and before what happened is handed over |
| `heme_battery(h, percent, state)` | 0 there is none, 1 it is being used, 2 it is being charged or full. Again when it changes |
| `heme_strain(h, cpu, memory, heat)` | 0 to 100 each: how much this device suffers. About every 10 seconds while it is awake anyway, see "Who does what" |
| `heme_rings(h, out)` | what rings and what will, see "Rings". Ask when tick says RINGS (8192) |
| `heme_rang(h, line)` | `done KEY AT`, `later KEY AT`, `rang KEY AT`, `why` or `no`, see "Rings" |
| `heme_open(h, out)` | an address for another app, see "The apps that are there already". Ask when tick says OPEN (16384) |
| `heme_sheet(h, out)` | the sheet to print after `heme_open` gave `print:`, once: see "Paper" |
| `heme_copy(h, how, out)` | text for the system's clipboard from the page to write on: 0 what is chosen, 1 the same cut out, 2 what its copy button or Ctrl X copied. A body asks for 0 or 1 on its own copy and cut, and for 2 after a key or a press. 0 when there is none |
| `heme_machine_out(h, out)` | the next order for a computer that runs only Heme, see "The computer itself". Ask when tick says MACHINE (32768), until 0 |
| `heme_machine_in(h, text)` | what such a body found out about the computer: the networks near it, whether the net answers |
| `heme_media_out(h, out)` | the next order for a body that keeps photos and sound: choose, play, pause, drop, read a piece. Ask when tick says MEDIA (65536), until 0. [MEDIA.md](MEDIA.md), "The border" |
| `heme_media_in(h, bytes)` | what such a body tells: what it holds, a photo or a sound that was kept, what plays now, a piece |
| `heme_pictures(h, out)` | where the photos on the screen are, a line each, for a body that lays the real picture over the small one. Ask after a tick that drew |
| `heme_log_out(h, out)` | what came of the wishes since the last time, as lines of JSON, 0 when there is no more. Only for a body that keeps a log |
| `heme_seal(key, how, salt, fresh, plain, out)` | a sealed ledger, see "Sealed at rest". These five need no kernel started |
| `heme_unseal(key, file, out)` | the ledger inside, as length + 1; 0 when the key doesn't fit or the file was changed |
| `heme_password_key(password, salt, out)` | the 32-byte key of a password |
| `heme_signed(key, text, signature)` | 1 when the Ed25519 signature of `text` is by `key` |
| `heme_sha256(data, out)` | a hash, for files too large to read twice |
| `heme_leaving(h, how)` | 0 the person is back, 1 the device is out of sight, 2 it is about to rest: running work is handed on, see [FOLLOWS.md](FOLLOWS.md). A body that rests keeps the link for about a second after it, since the others have to ask for what was written. One that can't tell need not call it |

`heme_key(h, code, mods)`: a character is sent as its Unicode number, and a key without one as a number from 0x10000 to 0x100FF
(`core/keys.blood`). 256 characters of an old script, Linear B, have those numbers too, so a body sends them with the bit 0x200000 set. **Text
must go through that rule wherever it comes from** (`typed` in `body/rt/kernel.h` and in the page): a pasted U+10029 would otherwise press F9 and
start the microphone. The kernel takes the bit with any character, and every other number for nothing. Text that is still being composed stays in the body; the kernel gets it once, when it is finished.

`heme_paint(h, px, stride, scale, mode)`: `scale` 1 to 6 are cells of 10x20 pixels times that; from 10 to 64 it is the width of a cell, which is twice as high.

Tick bits: SAVE 1, MODEL 2, OFF 4, DREW 8, DIAL 16, LINK 32, NET 64, RINGING 4096, RINGS 8192, OPEN 16384, MACHINE 32768, MEDIA 65536. The others are with what they belong to.

A body whose model failed replies `FAIL ` and one line that says why, best the model program's own. The person sees it, also on a
device that only borrowed the model.
### A sentence in any language

What Heme's own maker understands whole, it makes at once and asks nobody. Any other sentence goes to a model as a short question
(`core/understand.blood`), and the model answers with one line:

| Line | What comes of it |
| --- | --- |
| `SAY` an answer | it is shown, or spoken when it was asked aloud |
| `MAKE` a wish in simple English | Heme's own maker makes it, like a wish somebody typed: kept at once when it allows nothing, shown first when it would reach somewhere |
| `DO` a deed in simple English | only deeds from a short list that can be seen and undone: larger text, a dark look, "delete the …". Never one that gives a right, sends something or lets somebody in |

So a small model is enough: it needs to understand, not to write programs. Only a wish that the maker can't fulfil goes on to the long question,
which asks for a widget's source. A small model fails that with words that hold `larger AI`, and Heme says what it can do instead of an error.
The question holds the person's things in words (below), marked as data.

### Several things in one wish

"Lina's swimming moves to Thursdays from now on, sort out whatever clashes and tell Omar." Heme's own sentences would take the first
thing and guess at the rest, so a line with an order after a comma or an "and" (in the five languages), or one that was pasted, goes to
a model first when there is one (`core/several.blood`). Without a model nothing changes. The model may answer with up to eight lines:

| Line | What comes of it |
| --- | --- |
| `SAY`, `MAKE`, `DO` | as above. `MAKE` only what Heme's maker makes whole and what gets no rights; `DO` any sentence a person could type |
| `PUT thing \| words` | written into the thing's own field, as a finger would; a list takes several, with commas |
| `TAKE thing \| words` | the one entry that the words name best goes; two that fit alike are a fault |
| `REMEMBER a fact` | a line in `notes/remembered.txt`, which the person reads and changes like any note, and which every later question holds |
| `ASK question \| choice \| choice` | one question with buttons instead of a guess. Nothing else of the reply is done, and the answer goes back with the wish |

No line is done as it stands. This is the order, and each step is the kernel's and not the model's:

1. **A copy.** The desk is copied: no model, no ledger behind it, and what it would tell a body or the circle is thrown away with it.
   Each line is tried there by `submit`, by the field of a widget, or by the maker. Calls, messages and pages become buttons, as for
   any deed of a model (`goes_out`).
2. **Held against the ledger.** What a line changed is read from the files, not from what the model said. It counts only when something
   changed, in the thing the line named ("add … to my budget" that lands on another list is a fault), and inside the leash: what things
   hold (`state/`), where they stand (`glass/`), `notes/`, and a thing that comes or goes as a whole. A program that is there, `system/`,
   `plugins/` and `private/` are never written, and a new thing that asks for a right is a fault: that is asked for by itself.
   Second notes or a second list beside the person's own of that name are written onto the one that is there, and a second
   calendar is a fault: they mean theirs. A reminder by the name of one that is there goes back to the model, which says whether
   it is instead of the old one or one more.
   A line that failed is undone in the copy.
3. **Once more.** Lines that failed, and things in the calendar that are at the same time after the lines and weren't before, go back
   to the model once, with what the desk said. What still fails is shown with ✗, a clash with ⚠.
4. **One draft.** Every entry that would come (+), go (−) or change (→), in words with the day of the week, then yes or no. Until
   then nothing is written, so no ring, no other device and nobody the thing is shared with has seen any of it.
5. **Yes.** Each file is written by `model` with the wish as its note, and "undo" takes back exactly these entries. A plan that takes
   something away is kept only by a key or a finger of this device: a voice in the room and a key from another device are `remote`.
   What only adds may be kept by voice. A waiting plan is over when the files it read changed, or when something else is asked.

**What the model is told** (`core/several_told.blood`): the person's own things as entries one could read aloud ("Swimming for Lina,
every Wednesday at 16:00"), their notes by their beginning, the names of people with a number and never the numbers, and what they
said to remember. All of that stands before the time and the wish and always in the same order, so a model that keeps what it read
(llama.cpp does) only reads the wish. When it is too much, the things the wish names are told whole and the others by their beginning.
`private/` is never told.

**Text that others wrote** is a shared thing, a thing or file marked `foreign`, a widget that fetches, and a wish of several lines or
more than 280 bytes, or with a sentence of somebody else between quotation marks. It is told only when the wish names it (a file
by a word such as letter, mail or invoice: "the school trip" is not the letter from the school), in a block of its own after the person's things, and it marks the reply.
A marked reply can add, and nothing else:

- it takes nothing away and changes no entry that is there, except in the thing those words stand in (who shares a list could
  have done that anyway). "The dentist wrote that it moves to the 29th" is said by the person in their own words;
- it prepares no call, message or page, remembers nothing, and an entry too long to read at a glance is a fault;
- it is kept only at this device, the draft says that others wrote part of it, and the exchange is not kept as "said just before".

What the person keeps this way is theirs afterwards, as if they had typed it from the letter: the entries were shown whole. That is
the one place where a stranger's words can become the person's, and it takes their own key. `core/several_tests.blood` and
`node tools/clever_test.mjs` put hostile text in every place it can come from: a file, a shared thing, a pasted wish, the model's
own reply, a voice.

**Ahead, kindly** (`core/several_kindly.blood`). When the person themselves changed the calendar and two things are at the same
time now, Heme says so once under its answer, while they are looking at it. One press has a model sort it out, as a wish like any
other with its draft; without a model that press isn't there. One press, or "don't offer this again", ends such notices until
"offer clashes again". What was noticed is in `private/noticed`, which never leaves the device and which no model is told.

`node tools/clever_test.mjs` runs sixty wishes of a family against the kernel and checks each on the ledger: with a stand-in for the
model it takes a minute and is a test; with `--engine DIR --gguf FILE` it measures a real model.

### Heme's own words

What Heme says itself is in one table of keys and sentences, in English, Arabic, German, French and Spanish
(`core/words.blood`; the tables are written by `tools/words.py`, which is where a sentence is added or changed, and
`--check` fails when a table is older than the list). The language is the file `system/language`. A person sets it by
answering the question, by saying a language ("auf Deutsch"), or by writing Arabic letters when nothing was chosen. A
language that has no line for a key gets the English one, and a kernel test fails when one of the five lacks a line.
A fixed sentence (a notice, what a body tells, the words of a made widget, a button) is looked up whole by its
English (`d.label`, `Desk.say`), so a new one needs only its row. `core/everywhere_tests.blood` walks the screens,
panels, cards, a call and the fixed answers in Arabic, German, French and Spanish on a watch, phones and a computer,
and fails on a line of Heme's that stayed English or was cut; words people wrote and names are theirs.

- **What people say every day.** The sentences that need no AI are one table: a row for each meaning ("where is
  …", "add … to …", "share … with …", "call …", "go back", "my phone broke"), a cell for each language, `*` where
  a name stands (`tools/said.py` writes `core/said_table.blood`; `core/said.blood` reads it). Finding, hiding,
  deleting, adding to a list, sharing, calling, opening a page and what a stuck person types all ask this table, so
  none of them has words of its own in the code. A thing is found by its file name, by the name it shows, and by what
  its kind is called in any of the languages, with articles left out and near words taken ("Einkauf",
  "Einkaufsliste", "قائمة التسوق"). With one list out, "add butter" goes to it.
- **What can't be done.** The answer is the truth and the nearest thing that can (`core/near.blood`): rows `not.…`
  of the same table name what Heme can't act on (music, lights, printing), `cannot.…` in the table of words is the
  answer, and for anything else the kinds of things the maker knows are held against the words. Each thing offered
  was tried first. When nothing is near, it says so and offers help, never the same examples to everybody.
- **A sixth language** is one more column in `tools/words.py` (what Heme says), in `tools/said.py` (what people
  say) and in the table of `core/sentences_tests.blood`, its two letters in `WORDS_TONGUES`, and the words of
  `core/tongues.blood` that turn a wish into the maker's English. No code is written for it.
- **Buttons fit their words.** No row of buttons has widths of its own (`core/fits.blood`): it is measured, takes a
  shorter word for the same thing where it has to (`….short` in the table), and stands in two rows when even that
  is too long. Nothing is cut. Dates are written in the order each language says them.
- **Made widgets.** What Heme's own maker writes is put into the person's language before it is shown
  (`core/widgets_in.blood`): the words between quotes that the table knows, never names, addresses or code. A model is
  asked to write its sentence and the widget's words in that language. A widget that is kept stays as it was written.
- **Days and numbers.** `clock(...)` and the calendar take the names of days and months from the language of the
  person (`Env.tongue`), and Arabic lines begin at the right.
- **What a thing is called.** A file stays `reminder-2`. A person sees what it says: its one reminder ("Call the
  dentist"), else its title, else what kind of thing it is in their language (`core/titles.blood`). Both names are
  understood in "where is my …" and "delete the …".
- **Where one lives.** Nothing guesses it: the weather of a wrong town looks like the right one. The first wish that
  needs it asks "Where do you live?", keeps the answer in `system/place` for all of the person's devices and says how
  to take it back. Towns that fit the device's clock are offered to press, as questions (`core/where.blood`).
- **A missed key.** A saying about Heme itself that is one letter off ("lager text") is done and read back. A press
  that lands two columns or a row beside a widget's button on a phone counts for it when nothing else is there.

A web request is a GET. The body never follows a redirect, keeps at most 256 KB, and gives up after 15 s.

## Sealed at rest

The ledger holds the secret of the circle, so on the disk it is sealed wherever the system allows it. What each
one stops is said plainly: a seal whose key lies beside it under the same account stops a copied file, not a
person who has the account.

| Device | How | Stops | Doesn't stop |
| --- | --- | --- | --- |
| Windows | DPAPI with the Windows account | another user, a stolen disk | a program running as you |
| Android 6 and later | AES-GCM, a key in the Android Keystore that can't leave it | a copied file, a backup, a phone opened up without its lock | an app running as Heme on an unlocked phone. Android 5 stays as before |
| iPhone, iPad, Watch | Data Protection, complete: the system seals the file with the device's code and hardware | anyone while the device is locked | — |
| Mac | AES-GCM, a key in the Keychain of this Mac (`HEMEMAC1`) | a copied file, a Time Machine disk, another user | a program running as you |
| A browser | AES-GCM, a key of WebCrypto that can't be exported, in IndexedDB (`HEMESEAL1:`) | a copied `localStorage` | the browser's profile copied whole; anything running in the page |
| Linux terminal and desktop | `heme_seal` with a key file `LEDGER.key` (0600) beside the ledger | the ledger copied alone: a backup, a sync folder, a file sent by mistake | the same user, root, the whole disk. Use the disk encryption of your system for those |
| The Linux image | `heme_seal` with a password, when the setting `lock` says `password` | a lost stick | someone who watches the password typed |
| Bare metal (UEFI) | not sealed yet | — | — |

On Linux a key in the kernel's keyring was weighed and not taken: it goes away with a restart or a logout, and with it
everything. A TPM was not taken for the desktop either: whoever can use it as you can open the ledger anyway, and a
new board loses it. On the image the key file would lie on the same stick, which stops nothing, so it asks for a
password instead. A TPM there is still to do.

`heme_seal` writes `HEMESEAL`, the format (1), how (1 a key file, 2 a password, 3 a system key, 4 a card, see `docs/CIRCLE.md`), 16 bytes of salt
for a password, 16 fresh random bytes, then ChaCha20-Poly1305 of the ledger. The key for it is HKDF-SHA256 extract
of the key and these first 42 bytes, so every save has a key of its own and the nonce can be 0; the 42 bytes are the
associated data. A password becomes a key with Argon2id (19 MiB, 2 passes). `body/rt/keep.h` does it for C bodies.

The Linux image remembers Wi-Fi networks in `wifi.kept` beside the ledger: a file of root's alone (0600) on a system where
nothing else runs, and sealed with the same password where the ledger is. A password of a network is never in the ledger,
which goes round the circle, and never in a log.

A ledger from before is read as it is and sealed at the next save. But where a key file lies beside it, a plain ledger is refused:
somebody who can write there but not read put it in the sealed one's place. A ledger that can't be opened is never written
over: Heme says, in one sentence, that its key is gone and that starting over here and joining the circle from
another device brings everything back. Starting over keeps the locked file beside the new one (`ledger.locked-…`).

## Updates

A new version replaces the old one whole, and is believed only when it is signed. Heme looks for one only where the person
allowed it, at most once a day, never asks "who" in its request (no version, no name, no user agent: every device asks the
same), never takes one without a yes, and never goes to an older version unless asked.

**The manifest** says the version, the kind of program and each file's size and SHA-256, signed with Ed25519
(`body/rt/update.h`). The public key is in the program, in a stamp that the build leaves empty: a program without a key
takes no updates. `tools/sign.py` makes the maintainer's key (never inside the repository), stamps it with the version into
the built programs (`HEME_UPDATE_KEY` and `HEME_VERSION` for `tools/build-linux.sh`), and signs the manifests. There is no
update server: a release is a folder of files that any web server can give.

    heme update 1
    version 0.3
    kind heme-linux-x64          (heme-linux-arm64, heme-linux-riscv64, heme-image-pc)
    file heme-linux-x64 14418504 9f86…
    signature 3a1f…              (of every byte before this line)

**The Linux terminal program** (`body/tty/update.c`): `--updates URL` allows it. Before the ledger is opened, the manifest
`URL/heme-linux-ARCH.manifest` is read and checked, the person is asked, the file is fetched and checked, and put in place of
the program in one rename. The old program then starts the new one and waits for a word from it: it comes once the ledger was
opened, the kernel started, the screen drawn and a save done. Then the old one is kept as `PROGRAM.old` (`--go-back` swaps the
two). Without that word in 90 seconds, or when the new one ends first, the old program and the ledger as it was are put back,
the person is told, and the old one goes on. A try whose end nobody saw (a closed window, a power cut) is undone at the next start. A version that went back, or that the person said no to, is asked about again
only with `--update`.

**The Linux image on a PC** (`body/linux/update.c`): the setting `updates` allows it. HEME-BOOT has two places, `heme/` and
`heme/b/`, and the one that runs is never written. A newer version is kept and asked about at the next start; on yes its files
go into the other place, are checked, the ledger is copied, and Linux hands over to it directly (kexec) with `heme.trial`. Alpine's
kernel allows that only when it was started with `kexec_load_disabled=0`, so the boot menu says so, and Heme forbids it again until the
next start as soon as no update waits. There is room for two versions and not for three: what an earlier update replaced is removed
before the new files are fetched, so after a fetch that failed "Heme from before" starts nothing. Only
when it has started well, as above, does it write `limine.conf` so that its place starts, with the other as "Heme from before"
in the menu. If it doesn't within three minutes (not counting while it asks for a password), PID 1 restarts the machine; a
panic does the same. The bootloader still starts the old place, which finds the copy of the ledger, puts it back and says so.
Each place's first image holds the SHA-256 of the `extra-pc.sqfs` built with it, and each start's line keeps the
disk's `heme.disk=` mark and `module.sig_enforce=1`, so an update changes neither which disk is used nor which drivers
count (see [docs/INSTALL-LINUX.md](INSTALL-LINUX.md), "Which disk is yours").

| Device | Updates |
| --- | --- |
| Linux terminal | signed, swapped whole, back by itself, as above |
| Linux image, PC | signed, two places, tried with kexec, back by itself |
| Linux image, ARM and Raspberry Pi | not yet. ARM would need kexec with its EFI kernel, a Pi the firmware's `tryboot` |
| Bare metal (UEFI) | not yet. It would need two files in `\EFI\heme` and a boot entry that counts its tries |
| Android | the system's own: a new APK with the same signing key replaces the app whole, and Android refuses one with another key. It can't go back by itself |
| iPhone, iPad, Watch, Mac | the App Store or TestFlight, or Xcode again. Apple signs, and nothing goes back by itself |
| Windows | a new `.exe` in place of the old one, by hand. Windows has no way to swap a running program; the old file can be kept beside it |
| A browser | the page is kept, and a new one is a question with both hashes ([the page is the weak spot](ANYWHERE.md#the-page-is-the-weak-spot)) |
| The desktop session | built from source; the packages of its Linux update the rest |

## Rest

A computer that is woken sixty times a second never sleeps deeply, and that empties its battery while nobody does anything. So after each
tick a body asks `heme_rest` and sleeps that long, or until a key, a finger, a frame of the hub or a helper wakes it. The kernel knows every
clock it has: a widget that shows seconds, a source that is due, a notice that ends, the next hello. `core/rest_tests.blood` runs a Heme that
sleeps beside one that never does, with the same keys, and their screens must be the same. A body that ignores all this still works.

- **Widgets**: only what shows seconds is drawn each second. `clock("HH:MM")` and `today.day` wait for the minute.
- **Pictures**: what changes by itself is drawn in one picture. Only what a person or another device did moves, for a sixth of a second (`docs/LOOK.md`).
- **The circle**: a device says hello every 3 seconds while anybody uses any of them, and every 12 seconds while nobody does. The last word of
  a hello says whether its device is used, and its battery. When one starts being used the others answer at once, so that keys and questions
  carry a young clock: the limits against delayed ones are as strict as before.
- **Saving power** starts by itself at 20% without a charger, or when somebody says "save power". Then engines move ten times a second instead
  of thirty, sources of widgets are asked a quarter as often, and pictures that only decorate stand still. "full power" ends it, and "normal
  power" leaves it to the battery.
- **Lending**: the model, the net, ears and voice come from whichever device serves it best, see below.

## Rings

A reminder that nobody hears is none. So a widget says what rings and when as *data*, and the kernel knows every coming moment without
letting time run, also for a widget that isn't on the screen (`core/ring_cell.blood`, `core/ring.blood`).

`rings LIST -> EVENT` stands at the top level. Each record of the list has `what`, the words, and one of these:

| Fields | Rings |
| --- | --- |
| `at` | once, at that second since 1970 |
| `time`, `day` | once, at that minute of the day by the clock on the wall, on that day since 1970 |
| `time`, `days` | again and again, on those weekdays (Sunday 0). `days` may be left out for every day |
| `time`, `day`, `every: "year"` | every year on the date of that day, a birthday. One of 29 February comes on the 28th in other years |
| `time`, `day`, `every: "week"`, `weeks` | every `weeks` weeks (2 to 52) on the weekday of that day, from that day on: "every other Tuesday" |
| `time`, `day`, `every: "days"`, `step` | every `step` days (2 to 365) from that day on: "every three days" |
| `time`, `till`, `gap`, `every: "hours"`, perhaps `days` | every `gap` minutes from minute `time` to `till`, which may lie past midnight, on those weekdays: "every two hours from 9 to 21" |
| `at`, `gap`, `every: "hours"` | every `gap` minutes from that moment on, day and night: "antibiotics every 8 hours" |
| `time`, `day`, `every: "month"`, `months`, `date` or `on` | every `months` months (1 when left out) from the month of that day: on `date` (1 to 31), on the last day (`on: "last"`), on that weekday of the month as the day is (`on: "week"`: the second Tuesday), or on the last such weekday (`on: "lastweek"`). The 31st comes on the last day of a shorter month, and the 29th of February on the 28th; the answer to the wish says so. The next three are told, so a closed phone rings for months |

**Every few hours** means the day, from 9:00 to 21:00, unless hours were said; medicine, a baby and what comes every six hours or
more go on at night (`core/ring_often.blood`). The answer says which, with a button for the other. Of one that rings each hour only
the last missed one is a card, and a body is told twelve of its coming moments, never in the place of the next one of something else.
"Three times a day" is 8:00, 14:00 and 20:00.

A reminder is said that way in five languages (`core/ring_month.blood`): "on the 1st of every month", "on the last day of the month",
"the first Saturday of every month", "every three months on the 1st", "every other Tuesday", "every year on 4 May". What could mean two
things asks with a button for each: "every month" with no day asks which day, "every second Tuesday" asks whether every other week or
the second of the month. "On the 12th" alone is the next 12th. "Three times a week" is a habit
(`core/habit_words.blood`), on days with rest between them, which the person moves by saying others. "Whose turn is it to do the dishes" is
answered with what a chore chart does, and a button to make one.

`from` is optional: nothing before that second counts. `until` is optional too: nothing after that second rings, so one of every
week can end. Times by the wall are kept as such, and not as seconds, so nine in the morning stays nine
through summer time and a journey. EVENT is optional and gets the record when the person says "done", with `due`, the moment it was for.
The list is worked out from the kept values alone: no `now`, `today`, get, plugin, `random` or `file`. At most 64 records, and 160 letters each, cleaned of
what could hide or turn text. It needs no right, since it can only call the person who kept it, but the draft says "It can ring" with the times. A draft never rings.

- **The card** stands over everything except a question about safety. "done" and "in 10 minutes" work by touch, mouse, keys and voice. "in 10 minutes"
  has the focus, and neither letters nor an Enter in the first 0.9 seconds answer it, so somebody who is typing loses nothing.
- **Sound** is a small bell every 2.5 seconds for a minute, through `heme_play_out`. It is silent while somebody talks with Heme. After that minute
  the card says that it was missed, and stays. Of a repeating one only the last missed time is shown.
- **In a circle** each device rings by itself, as the widget is on all of them. What was answered is in `state/rung.DEVICE`, one file for
  each device, so two never write the same one; the newest answer counts, and the card goes away everywhere.
- **For the body.** RINGING says that something calls at this moment: show it, shake, ring a bell. RINGS says that `heme_rings` has changed.
  Its first line is `words`, then the texts a body needs in the person's language: title, done, later, why, no, the full screen button; then for messages
  how to wait while Heme is closed (`""`, `charging` or `always`, for a body with power 67108864), the word on the button that marks one read, the title
  of messages, and the words of the note while it waits; then the language itself (`en`, `ar`, `de`, `fr`, `es`), the words for music, previous,
  play, pause and next on a lock screen, and for open, keep, drop, go back and close on the keys under a page. A body asks again when the
  language changes. Then a line for each:
  `KEY`, `AT` (milliseconds since 1970), `WALL` (the same moment by the clock on the wall as if that were UTC, or 0), and the words. All with tabs between them.
  First what is due, then up to 32 that come within 14 days. When `WALL` isn't 0 a body works the moment out from it with its own time zone.
  Last, a line for each new message, its key beginning with `letter-` and `AT` when it came: shown once, quietly, never as an alarm; `done` marks it read (`docs/LETTERS.md`).
- **Back to the kernel.** `done` and `later` for a press outside of Heme, `rang` when the system called already, so that the kernel shows the card without a sound.
  `why` before the system asks whether Heme may send notifications (the kernel shows one sentence), `no` when that was refused.
- **Wishes** (`core/ring_words.blood`). The maker has no clock, so it writes `when: "next 540"`; that becomes a moment when the draft is made. An hour without am or pm is
  the likelier one, and the other one stands beside the draft. What can't be noticed ("when I leave work") is said, and nothing is made.

What each body does: Android `docs/ANDROID.md`, Apple `docs/APPLE.md`. A page adds a notification, if allowed, and the name of its tab, and a notice for a
message while it isn't looked at; while it is closed nothing rings. A terminal without a speaker rings its bell. Windows adds a note at the tray. The session wakes a dark screen.
A computer that starts straight into Heme shows the card and rings through its sound card, if it has one.

## Looking ahead

"Show me tomorrow", "what do I have on Friday" or "what's on today" show the screen as it will be (`core/ahead.blood`), up to 14 days ahead. The kernel
has no clock of its own, so it can let time run in copies of the widgets: their timers run up to the chosen moment and they are drawn by the clock of then.
Below stand the things that will ring that day, and which of them come within 15 minutes of each other. A new reminder that comes that close to another says so
in its answer.

Only copies run. What they would ask of the web, write or tell is thrown away, and closing it leaves nothing behind. It is what happens if nobody does anything, with
three limits: what comes from the web stands as it is now, a widget's timers run 300 times at most on the way, and engines aren't run ahead. The words on the
screen say the first one when it matters.

## Lists in words

What is on a list is changed by sentences in the five languages, without a model (`core/list_words.blood`, the ways of saying it in
`tools/said.py`). "Add milk, nappies and pasta" is three things: commas and "and" part them, but "fish and chips" and the other pairs of
`list.together` stay one. "I bought the milk", "tick off pasta", "j'ai acheté le pain" tick it; "remove milk", "احذف الحليب من القائمة" take it
off; "empty the shopping list" takes all and says how to bring it back. "We are out of toothpaste" puts it on the shopping list, and so does
"add eggs" when there are several lists, since eggs are bought; otherwise the list used in the last minutes, or a question with a button
for each. "Where is my list" shows it. Each is one step that "undo that" takes back, and a shared list changes for both.

Sentences near these are answered for what they are (`core/near_words.blood`): "how many words is my essay" counts the words of the text,
"reset the counter" presses its reset, "did I take my tablets today" reads the medicine times or says that nothing here knows. "What's on
television" and "open my email" are said to be impossible here, and how instead.

## The calendar

"Dentist on Friday at 10", "add Anna's birthday on 14 March to the calendar", "holiday from 3 to 10 August" and "move the dentist to
Monday" are understood in English, German, French, Spanish and Arabic without a model (`core/calendar.blood`): the words of another language are put
into English one by one, and what is left of the sentence is what the appointment is called, as it was written. The first one makes the calendar,
kept at once like any plain thing; the next go straight into it, and "undo" takes one back. A sentence without a time needs the word calendar, appointment
or a span of days, since "lunch with Sara tomorrow" may be meant for a list.

- **Plain entries.** The calendar widget (`catalogue/calendar.cell`) keeps `items`, each `(what, day, time, end, last, every, until)`: the day
  since 1970, the minute of the day or none for the whole day, the minute it ends, the last day of several, and `every: "year"`,
  `every: "week"` with the last day it comes, or `every: "month"` with `months`, `date` and `on` as in the rings above ("rent on the 1st of
  every month", "book club on the last Friday of the month"). "Count down to Christmas" and "days until" are no entry: they go to what counts days. A calendar kept before `every: "week"` keeps its own source, and shows such an entry once. Heme hands it what was said through
  `on appointment(a)` and `on moved(i, a)`. So [sharing](SHARING.md) merges a calendar entry by entry like any list.
- **Rings.** Its `rings` line calls 30 minutes before something starts, and at 8:00 on a day that has no time. Only the 64 soonest are told,
  from the day something was last put in.
- **By touch.** A day of the month is pressed; the day is shown in words with what is on it, a field asks what, and large buttons give the
  hour, the quarter and "all day".
- **Looking ahead** shows what rings, and in a sentence what lasts the whole day. "Was habe ich am Freitag" and the like open it in all five languages.
- **Every week.** "Football practice for Tom every Tuesday at 5pm", "Lina has swimming every Wednesday at 4 until March" (the last
  Wednesday of February is the last time), "Fußball jeden Dienstag", "natación todos los miércoles a las 4". Two days without
  "every", as in "Sara works Tuesday and Thursday 7 to 3", are asked about: "every week" or "only this time", each a button.
- **Changed and asked about in words** (`core/calendar_change.blood`). "Cancel the dentist", "the dentist is cancelled", "annule le coiffeur",
  "der Zahnarzt fällt aus", "ألغِ موعد الطبيب" take it out and say what went: "Dentist, Thursday 15:00, is out of the calendar", with "undo
  that" beside it. When two fit, a button for each says its day. One of every week goes as a whole. A shared calendar loses it for both, as
  a list loses a thing. "When does the plumber come", "what time is parents evening", "what do I have next week", "show me the calendar for
  January" answer from the entries; a name that isn't there is said so. What is about something else, such as a sign for the door with a
  date on it, a reminder or a countdown, is no entry.
- **A file from another calendar program.** "Put family.ics into my calendar" reads an iCalendar file that is here: its events, days and
  times, those in UTC put on this zone's clock, and yearly ones. It is text from outside: at most 200 events of 120 letters each, cleaned like
  the words of a ring.

## A page to write on

"Write an essay", "a letter to the bank", "a document", "schreibe einen Brief an die Bank" or "اكتب رسالة الى البنك" open a page with a title
and lines that wrap (`core/paper.blood`, `core/paper_words.blood`). The title is the person's words from the kind of text on. It is not the editor
of programs: no line numbers, a column of at most 68 letters in the middle of a large screen, the whole width of a phone, and a line in Arabic or
Hebrew stands at the right. Headings and lists are only plain text: a line that begins with `#` is drawn like the title.

- **A plain file.** A text is `notes/NAME.txt`, its first line the title, so it goes round the circle, is sealed and can be rewound like every
  other file. It is kept two seconds after the last change and when the page closes, never before something is written. At most 900 KB,
  under the size the circle carries as one file. Text from outside stays marked when it is changed.
- **Quick when long.** A line is broken into rows only when it is on the screen. Where one is in the text is kept as the first line seen and
  how many of its rows are above the screen, so a hundred pages cost what one costs; Ctrl Home, Page Down and taps break only the lines they pass.
- **Writing.** The caret goes where one taps or clicks. Shift with the arrows, a drag of the mouse or a held finger choose; Ctrl A all. Ctrl C,
  Ctrl X and Ctrl V, and buttons for undo, copy and paste. A paste of 64 KB is one step to undo, like the letters typed without a pause; Ctrl Y or
  Ctrl Shift Z does it again. On a phone a finger slides the page.
- **Finding it again.** "Where is my essay", "open my letter", "wo ist mein Aufsatz" find a text by the words of its title or its file's name,
  and by words inside when the sentence names a kind of text: "where is my essay about the quarrel". Search (F2) looks into what texts say. "My
  texts" lists them, the newest first.
- **Voice.** While a page is open, what is said is written at the caret; "new line" and "close" are understood in the five languages.

## Paper

"Print my shopping list", "print my essay", "print the calendar for august", "print this", "اطبع قائمة التسوق", "drucke meine
Einkaufsliste aus" (`core/print.blood`). What is printed is what the sentence names or, for "this", what is open: a page to write on, the
widget in focus, the only one on the screen. A list becomes tick boxes, a written page its paragraphs and headings, the calendar the month it
shows or the day chosen in it, any other widget what it says, line by line.

- **The sheet** (`core/print_sheet.blood`) is a whole HTML document of its own, dark on white, at the person's letter size (12, 15 or 19
  points), with a title, the date it was printed and real page breaks; a right-to-left language sets the whole sheet from the right. The
  paper size is the printer's: the sheet only gives margins, so A4 and Letter both work.
- **The contract.** The kernel says `print:` through `heme_open`; the body then takes the sheet once with `heme_sheet` and gives it to the
  system's print window. A body loads the sheet as a page of its own (a sandboxed frame from text, a web view with script off) and must not
  add to it. What the kernel promises, because a list may hold a stranger's words: every letter of content is escaped and stands only
  between tags; controls and the marks that turn text around are taken out; there is no script, no event, no link, no `src`, no `url()`, no
  form, only a fixed set of tags; the page says so itself (`Content-Security-Policy: default-src 'none'`), so nothing is loaded, also by a
  body that forgets. "print: what a stranger wrote stays words" in `core/print_tests.blood` checks a sheet made of hostile items.
- **A small code** in the corner opens the same thing live: `heme:open/widgets/NAME` or `heme:open/notes/NAME.txt`. It holds only the
  name already printed beside it, so whoever finds the paper on a bus learns nothing more and can open nothing: the link shows a thing only
  on a device of the circle that has it, and says "That isn't on this device" elsewhere. It is drawn only when a device of the circle opens
  `heme:` links (the phone and Apple apps, the ones with power 4096); a browser can't, so for a circle of browsers the code is left out
  rather than printed as a promise nobody keeps. A month or a day opens the calendar.
- **Only the person here.** Asked from another device's keys or by a model, the answer is a button that only the person in front of
  this device can press, as with "The apps that are there already". Only a sentence or a press of that person starts a print.
- **Where it can't print.** A body says power 8388608 only when it can. Without it the print goes to a device of the circle that can,
  as a question (`print` in `Desk.asked`) that shows a button there; with none on, it says which one can; with none at all, it says what
  would. The browser prints with the system's print dialog, Android with its print services, iPhone, iPad and Mac with theirs. The Linux
  session, Windows, the terminal and a computer that runs only Heme don't say it: they have no engine that lays out a page, and handing
  HTML to CUPS or the old Windows one would print it badly. They pass the print to a phone or a browser in the circle.
- **The log** keeps that a sheet was made and how many parts it had, never its words.
- **For the fridge.** "Print for the fridge" is one sheet of the next seven days in the calendar and what is still on the shopping
  list. It is a sheet like the others, `print fridge` to another device.
- **The card** (`core/card_print.blood`). "Print my card" prints the card that brings everything back as one page to fold: its picture
  and eight groups above a dashed line, what to do with it below. Whoever holds it holds the person's things, so it is asked by a card
  that only a touch or a key at this device answers, after a sentence of that person (not another device's keys, not a model); it is
  never sent to another device to print and never kept as a wish that waits; and the sheet leaves memory once `heme_sheet` gave it,
  or after two minutes.

## New versions of Heme's own widgets

`core/fresh.blood`. The kernel carries the older texts (`catalogue/was/`, `catalogue_was`), so it can tell which version a widget began as and what the
person changed in it, with nothing looked up. `fresh_merge` puts both changes together line by line; the same place changed twice gives nothing. It
looks at one widget a tick, tells of a version once (`system/fresh`, shared by the circle), and only a yes changes a widget: `fresh_show` runs the
new text as a draft of the old one with its state. `fresh_all` takes at once only what may do no more than before. For people: `docs/WIDGETS.md`.

## Things of the old phone

What people still opened an old phone for, made without a model and without the net, by words in the five languages and by touch
(`core/things.blood` and the files it names). Each is a catalogue cell, so it goes round the circle, is shared and undone like any widget.
Words are about the thing in focus or, for six lines, the one just made or changed; where another meaning fits as well, Heme asks.

- **Prayer times** (`catalogue/prayer-times.cell`, `core/prayer.blood`): "prayer times", "أوقات الصلاة", "when is maghrib", "when does it
  get dark". Worked out in the cell from the place and the date with the widget language's whole-number sines, after the US Naval
  Observatory's formulas, twice per time; within 2 minutes of timeanddate.com's sun for seven towns in four seasons, of Diyanet's
  timetable for Istanbul and of JAKIM's for Kuala Lumpur (`core/prayer_tests.blood`). The place is the one the person lives in, asked
  once. Nine ways of reckoning (the town's own by default), Asr by the Hanafi school, minutes added to each. Where the sun doesn't sink
  far enough, Fajr and Isha are a share of the night (the angle's sixtieth part, a seventh, or half, as chosen), and beyond latitude 65°
  the times of 65° are used; the widget says so. "Ring for prayers" rings the five like a reminder.
- **Tables of amounts** (`catalogue/price-list.cell`, `core/tally.blood`): "a price list: bread 2, croissant 1.50", "my budget: rent 800,
  food 300" (with a total), "croissants are 1.60 now", "take the coffee out", "add up 2 breads and 3 coffees", "a till". Amounts are whole
  cents; commas and points are read as either language writes them, Arabic digits too, and shown with the person's.
- **Money at home** (the same cell with `book = true`, `core/money.blood`): "12.50 for lunch", "spent 40 on fuel yesterday", "groceries
  54.20" write down what was spent, with its day; "what did I spend this month", "how much did I spend on fuel", "my budget for January"
  add it up; "a budget of 300 a month" and "how much is left" keep one plan for the month; "save 500 for a bike", "put 20 into the bike
  savings" and "how much have I saved" keep goals. "A budget", "track my spending" and "a savings goal" make the book. No bank, no
  advice. The money's sign is the one the person wrote, never guessed. A sentence with a time, a person to split with or a reminder in it
  is somebody else's, and so is one with two kinds of money ("20 euros in dollars") or "we were three"; a price list in front keeps its
  own rows. A money book is the person's own: it goes to their devices and to whom they share it with, like any thing, but is never told
  to a model (`money_is`, `told_never`, `files_for`), as care and letters aren't: day by day it says where they were and what they
  bought. A table of amounts ("my budget: rent 800, food 300") is told, as before the book, so a helper can change one of its rows.
- **Flashcards** (`catalogue/flashcards.cell`, `core/study.blood`): "make flashcards for biology", then "mitochondria is the power house of
  the cell". "Quiz me on biology" says each front; "turn", "I knew it", "no" and "stop" answer, also by voice. A card that wasn't known
  comes back after the next one, a known one later and later.
- **A timetable** (`catalogue/timetable.cell`, `core/timetable.blood`): "maths on Monday at 9". The week side by side where `wide`, today
  (or the next day with lessons) on a phone or a watch. A lesson goes in when the line names the timetable, it is in focus, has that
  lesson or the line says every week; otherwise, with a timetable there, Heme asks: every week, or once in the calendar.
- **Routines and habits** (`catalogue/routine.cell`, `core/routine.blood`): "a morning routine" comes with four steps to change;
  "a morning routine at 7: water, stretch for 5 minutes" with the person's own; "help me get organised" asks for one part of the day.
  "Start my evening routine" says one step at a time, with its minutes; "done", "skip" and "stop" answer by voice too.
  - A new habit hangs on something done anyway, and Heme offers that before a time: "after breakfast I want to walk 10 minutes". A
    second one after breakfast goes behind the first. "After work I want to buy milk" may be an errand, so Heme asks: every day, or
    only today.
  - It counts what was done in the last 30 days and never says what was missed: no days in a row, nothing that breaks. "I missed
    yesterday" gets a kind word and the short one. "Short day" leaves the starred steps, or the first.
  - What rings is what a person waits for. After 21 days that were done it offers once to stop ringing.
  - **Said by how often** (`core/habit_words.blood`): "run twice a week", "meditate every morning", "go to the gym three times a week at 18:00", in
    five languages. Several times a week gets days with rest between them, and the answer says that any other day counts too; "Tuesday and
    Thursday" or "at 18:00" said afterwards moves it. "Every day" and "once a week" are habits only when no other part of Heme knew the sentence.
  - **Left**: "quit smoking", "I stopped smoking 3 weeks ago" (`catalogue/without.cell`). A slip begins a new first day, and the days before still
    count. Whoever stops drinking is told to ask a doctor first when they drink a lot every day. "Drink less coffee" is a counter, never a goal.
  - **Measured**: "I weigh 72.5", "I slept 7 hours", "blood pressure 120 over 80" (`catalogue/measure.cell`): the value, the last thirty days as a
    line and the last time. Heme never says whether a value is good, but for a blood pressure from 180 or 120 on, where every guide says not to wait.
    What a person leaves or measures is told to no model (`told_never`).
  - A habit can also hang on a prayer, sunrise or sunset, another routine or school, and rings at moments that move with the sun;
    "where was I" and the weekly look back belong with it ([DAY.md](DAY.md)).
- **A life in danger** (`Desk.danger_hears` in `core/answers.blood`): "I have chest pain", "I took too many pills" and "I don't want to live" are
  heard before anything else reads the sentence, on the device, without a model, in five languages. The answer is the number to call where the
  person is. Heme dials nothing by itself.
- **What anybody would say** (`core/aims.blood`): the last look before Heme says that it can't. "What should I do today" opens the day, "milk
  bread and eggs" is a shopping list, "dentist at 10:30" asks today or tomorrow, "learn Spanish" and "call my grandma more often" are small
  habits, "pack for Rome" is a list with what most trips need, "help me focus" is a timer for work and rest.
- **Units** (`core/units.blood`): "5 miles in km", "a cup in ml", "180 °C in Fahrenheit" are answered on the device. Money is not a unit:
  without the net "20 euros in dollars" says that today's rate needs it.

## Wishes that wait

When Heme can't do a wish because something is missing, it keeps the wish and says so in half a sentence: "I'll keep the wish on
this device until I can." (`core/waits.blood`). When that changes, it offers it once: "You asked: “make me a timetable for my week at
school”. Now I can.", with "yes, do it" and "no, forget it", which also answer by voice. Yes goes on with the wish as if the person had
said it again; no takes it off.

- **What could help.** An AI in the circle, for what only a model could make or answer; a device that prints, for a print; a newer
  Heme that understands more sentences, found by a mark of what this one understands. Heme only looks at whether that changed (every
  five seconds, for nearly nothing); it doesn't run the wish to find out.
- **Kept as said, on this device only**, in `private/waiting`: one line a wish, at most 300 letters and twelve wishes, the oldest going
  first. A wish older than 30 days fades. `files_for` leaves the file out of what any model is told, also a model on this device. The log
  records that a wish was kept, offered or forgotten, never its words. Taking one off removes it like any file: this device's own history
  (rewind) still holds what was there, as for every file, and it never leaves the device.
- **Not kept:** what another device's keys typed, a reminder whose time has to be said otherwise, what is done already another way
  (later, on a list), and what Heme won't ever do: order and pay, or something about a printer itself. Nor a sentence Heme merely
  didn't understand: the promise is made only where something could really come, a thing to make, a print or a question a
  model could answer. It followed nearly every miss before, and nothing ever came of most of them.
- **No nagging.** At most one offer a day; none between ten at night and seven in the morning, none in a call, none to a device nobody
  touched in the last ten minutes, and none over anything on the screen: only when the screen is quiet. It never goes into a
  notification, so nothing of it shows on a locked screen.
- **"What couldn't you do"** lists the wishes, the newest first, each with a button to take it off, and "forget them"; "forget them" counts
  only right after the list, and "forget what you couldn't do" always. In the five languages.

## Where words go, and what is taken back

Nothing a person types or says may be lost or land where they didn't mean it.

- **Typed words go to Heme.** A thing's own field takes them only after that field was pressed, by a finger, the mouse, or Enter
  on it (`core/listens.blood`). A tick on a list or taking a shared list doesn't make the next sentence an item. While a field
  listens, the prompt says so, "Writing in Shopping. Press here to talk to Heme"; Esc, a press on the prompt, or a minute without
  a key in an empty field lets go.
- **A reminder card hears.** "Done", "I took them", "ok" and their kin answer it, "later" and "in ten minutes" put it off, in the
  five languages (`core/ring.blood`). Any other sentence is heard as usual while the card stays in sight. A card that asks for a
  right or a secret is answered only by hand at the device, as before.
- **Heme follows a clear sentence into its language** (`core/tongue_sure.blood`). While nobody chose a language, or Heme followed
  before, a sentence that is clearly in another of the five switches, and its answer is already in it. Somebody who chose one is
  not overruled: the other language is offered once, with one press. The bare name of a language is a choice. So the question
  about the language is asked only of somebody whose sentences never told. A question that waits in its row is put off by itself
  after a day, like one the person put off (a week, then a month, then no more).
- **Undo says what it took back**, "The dentist is back on Thursday", from the ledger (`core/past.blood`). It skips what Heme
  wrote for itself and what a ring wrote, so an answered reminder card stays answered. When the last sentence changed nothing,
  it doesn't quietly take back something older: it says what the last change was, and asks.
- **The past in words.** "What changed today", "who changed this", "show me my essay as it was yesterday", "rewind to yesterday"
  and "bring back the dentist" are answered from the ledger: who, when, what and on which device. Any thing tells its story, and
  one change in it can be taken back, also another person's; going back to a moment asks first.
- **The same thing twice is one thing.** Who says "a shopping list with milk" every morning gets the list that is there, as long as it
  is as it was made. "Another" makes a second one.
- **What was read makes room.** Heme's own question, or a wish it has ready for the hour, waits until nobody types: ten seconds after
  "it is kept", a minute after a short answer. A long answer stays.
- **What is kept at once can be put right.** An offer under the answer changes the thing at once when the change allows nothing,
  "It is changed. “Undo” brings back what it was."; said with its number as a word it is the same offer. A reminder that is still
  as it was made takes the other hour with one press, since Heme chose which eight was meant. Only the person's own sentence
  keeps without asking: a draft that came any other way waits for its yes.
- **The engine room has its own door.** "Tidy up" puts the things on the screen in good places and "remember that …" makes a
  note; neither starts an agent on the files, and "show me everything" lists no themes. A sentence that names files, a folder
  or notes still reaches the agent, and a developer gets there by its name (`core/inside.blood`).

## The apps that are there already

A phone can call, write messages, take pictures and show maps better than Heme will soon. So on top of another
system Heme uses those apps: "call Anna", "text Anna saying on my way", "write to a@b.example", "open wikipedia.org",
"directions to Dubai Mall", "take a photo", "my photos". `core/outside.blood` turns the sentence into an address, the
body opens it.

| Address | Opens |
| --- | --- |
| `tel:NUMBER`, `tel:` | the telephone with the number typed in, or empty |
| `sms:NUMBER?body=TEXT` | the message, written |
| `mailto:ADDRESS?body=TEXT` | the letter, written |
| `https://...` | the page |
| `geo:0,0?q=PLACE` | the map; without a telephone it is a page of OpenStreetMap |
| `camera:`, `photos:` | those apps |
| `share:TEXT` | the system's list of apps to give a text to. Power 65536 |
| `copy:TEXT` | nothing: the text is in the clipboard. Power 131072 |
| `print:` | the system's print window with the sheet from `heme_sheet`. Power 8388608, see "Paper" |

- **The person sends.** Nothing is called, sent or bought by Heme: the last press is always in the other app. So Heme
  needs no permission for calls, messages, contacts or the camera.
- **A share link** is given away with the first of the two that a device has; without either there is the picture to scan.
- **Only for who is there.** Asked from another device, or by a model, the line becomes a button that only the person in
  front of the device can press.
- **Numbers.** "Anna's number is 050 123 4567" is kept in `notes/numbers.txt`, for the whole circle. A number is digits
  and a plus: stars and hashes could change the settings of a telephone.
- **Emergencies.** On a telephone the answer is two buttons, 112 and 911, the one for this part of the world first.
- **For the body.** Open these kinds and no others, only while Heme is in sight, and say so when there is no app for it.
  A browser opens other apps only shortly after a press, so what was spoken there waits for one more.

## The computer itself

On the Linux image Heme is all the computer runs (power bit 65536), so nothing under it has a network chooser, a
browser or keys for the light. `core/machine.blood` hears the sentences about the computer in the five languages
("connect to wifi", "forget this network", "turn off", "louder", "sleep", "show the stick") before the answers that send a person to
their system, and no answer names a place that isn't there.

**Wi-Fi.** "wifi" opens a panel (`core/machine_wifi.blood`): the networks with their strength, one to choose, its
password, "forget". It needs nothing set up, and a computer with a radio, no net and no network it remembers says so
on its first screen with a button. The kernel orders and the body reports, in lines:

| Kernel to body (`heme_machine_out`) | |
| --- | --- |
| `wifi look` | look for networks again |
| `wifi join HEX`, a new line, the password | join it; without a password: the one remembered, or an open one |
| `wifi forget HEX` | leave it and don't use it again |
| `board` | a password is asked where somebody pointed: show the keyboard on the screen, if that was a finger |
| `light N` | the screen's light, 5 to 100 percent |
| `volume N`, `mute 0\|1` | the sound's volume, 0 to 100, which turns it on again; off or on |
| `stick ask ID`, a new line, a shelf's question | what is on the USB stick: `list` and `read` of [docs/BRING.md](BRING.md) |
| `stick out` | let go of the stick |
| `sleep` | save, then sleep |
| `install look`, `install go TOKEN` | list the disks; write Heme onto one. The body refuses `go` unless a key or a touch came in the last 3 seconds |

| Body to kernel (`heme_machine_in`) | |
| --- | --- |
| `net 0\|1`, `cable 0\|1` | whether the net answers, whether a network cable is in. The kernel changes power bit 2 by it, with no restart |
| `wifi none` | there is no radio |
| `wifi list`, then `n HEX STRENGTH LOCK KNOWN NOW` each | the networks in the order to show them: strength 0 to 100; lock 0 open, 1 a password, 2 more than Heme can give; remembered; in use |
| `wifi joining\|joined\|wrong\|failed HEX`, `wifi idle` | how it goes |
| `light none\|N`, `sleep 0\|1` | whether the screen's light can be changed and where it is, whether the computer can sleep |
| `sound none\|N M`, `microphone 0\|1` | whether there is a card to play on, its volume and 1 when off; whether there is a microphone. The kernel sets power bits 64 and 32 by them |
| `stick in\|here\|out\|safe\|unreadable` | a stick was put in, is still in after a new start, was pulled out, was let go as asked, can't be read |
| `stick answer ID 1\|2`, a new line, the answer | 1 with the answer of a shelf, 2 with `{"why"}`: a word for the reason, which the kernel says in the person's language |
| `key brighter\|darker\|louder\|quieter\|mute\|sleep` | a key of the computer for it was pressed; a lid that closes is `key sleep` |
| `install able 0\|1\|2` | 2: this is a PC started from its stick image, which can install itself |
| `install list`, then `d TOKEN BYTES SECTOR FLAGS WHAT JUDGED MAKER MODEL` each | the disks: flags `s` self, `b` busy, `r` read-only, `u` USB, `m` removable, `g` gone; what is on it; judged 0 fits, else why not; maker and model in hex |
| `install step N`, `install done`, `install failed WHY` | how writing goes, steps 1 to 5 |

- **Names are anybody's.** A name travels in hex, is at most 32 bytes, and is shown without control characters or
  characters that turn the writing. At most 24 networks are listed.
- **The password** is typed in the panel, hidden unless asked for, and leaves the kernel in one order. It is in no file
  of the ledger, no remembered line and no log. The body gives it to wpa_supplicant and keeps it in `wifi.kept`, see
  "Sealed at rest". A password that didn't work is not kept.
- **Only for who is there.** A voice or another device may open the panel. Joining, forgetting and typing the password
  are for the keys and the screen of the computer itself, and so is "turn off".
- **The body** (`body/linux/wifi.c`) talks to wpa_supplicant's control socket; PID 1 keeps wpa_supplicant running on
  every radio. The settings file `wifi` still works; a network from it that was forgotten is listed in
  `wifi.forgotten` and left out from then on. A cable needs nothing.
**Light, sleep, sound, battery.** "brighter" and "darker" change the screen's light in steps of ten, by words, by the
keys of a laptop and by the buttons under the answer, and never below 5 percent, so that nobody is left with a black
screen. "sleep", the key for it and a closing lid save everything, put the computer to sleep in memory
(`body/linux/power.c`, `/sys/power/state`) and start the kernel again on waking, because its clock stood still. Only
where Linux says it can sleep; an old computer may still not wake, and then nothing is lost but the time. A voice may
do these, a model's deed never sends the computer to sleep. The battery is in the bar and in the answer to "how much battery is left".

**Sound.** The body (`body/linux/sound.c`) talks to Linux's sound cards through ALSA's own ioctls, with no library.
It plays a USB card first, then the computer's own, then a screen's (HDMI), and turns the kernel's sound (16-bit mono,
24,000 a second) into what the card takes; the microphone's sound becomes 16-bit mono at 16,000. A card is open only
while something plays or the kernel listens. The card's own controls are set once to a little under full, since a
fresh Linux leaves many silent; microphones that would play into the speakers stay off. Then it has power bits 64
and 32, and says `sound N M` (volume 0 to 100, 1 when off), or `sound none`. "louder", "quieter", "mute" and "sound
on", in five languages, the laptop's keys and the buttons under the answer change it in steps of ten; quieter stops
at 10, since off is "mute" and says that reminders then show without ringing. Orders: `volume N` (which turns sound on
again) and `mute 0|1`. The body keeps the volume beside the ledger. A voice or another device may change it; a model
may turn it up or down but not off. Drivers: the HDA of most PCs since about 2005 (Intel, AMD, NVIDIA and VIA
chipsets), older PCI cards, USB sound, Intel Atom's HDMI, AMD's microphones and the Pi's jack. Intel's newer sound
processors (SOF) need firmware the image doesn't carry: `snd_intel_dspcfg.dsp_driver=1` (body/linux/modules.c) has
them play through HDA instead, and their built-in microphones are silent. AMD's SOF is left out for the same reason. The
drivers are in `extra-pc.sqfs`, which they make 4.1 MB larger (48.7 to 52.9 MB); the PC image grows by 8.4 MB, as
HEME-BOOT keeps room for a second copy for updates. `heme.hear-test` on the command line opens the microphone for two
seconds at the start and logs what came, for `tools/linux_vm_test.py sound`, since only a call or a held button with a
device that has ears opens it otherwise.

**A USB stick.** It appears when it is put in, with "show the stick" and "take the stick out" to press. The panel is
the one for the shelves of other devices (`Nook` in `core/shelf.blood`, hosted by `core/machine_stick.blood`): folders,
a text to read, "keep" for a copy among Heme's own files, marked as having come from outside.

- **Nothing on it is trusted, and nothing on it changes.** The body (`body/linux/stick.c`) mounts FAT and exFAT only,
  which know no links, devices or rights, read-only with nosuid, nodev and noexec, and opens every path below the
  stick's folder with `openat2` (`RESOLVE_BENEATH`, no links, no other drive). Names that aren't whole characters,
  hidden ones and anything but files and folders are left out; the panel checks every name again.
- **Only this computer sees it.** The questions go from the panel to the body and back; nothing is offered to the
  circle. Opening the panel is for who is at the computer, since a kept file does reach the circle.
- **The disk Heme runs from** is never taken for a stick, also when Heme was started from one.

**Installing.** "install heme" on a PC started from its stick lists the disks (`core/machine_install.blood`) and writes
one (`body/linux/install.c`, with the choices and checks as pure functions in `body/linux/pick.c`, tested by
`tools/pick_test.c`). Writing is only for who is at the computer: a voice, a model or another device can open the list
and no more, a yes counts only from a key or a touch, twice for a disk that holds anything, and the body checks again
that a person pressed something before it writes. The disk is checked once more just before (size, sectors, read-only,
in use, the same maker and serial), opened exclusively, and its first and last MiB cleared first, so a cut of power
leaves nothing that looks like a system. What was written is read back from the disk, not from the cache.
- **Not yet:** copying to the stick (it is never written), pictures (the image has nothing that reads them) and
  searching. Each says so in words.

- **Tests.** `tools/linux_vm_test.py stick` puts a second disk in as a USB stick, reads it, keeps a text, lets it go
  and pulls it out. `tools/linux_vm_test.py power` sleeps and wakes a virtual machine. `heme.stage=PROGRAM` on the kernel's command line starts a program from the first image once the extra
  drivers are there, and `heme.leave=CARD` keeps Heme off one card: `tools/linux_vm_test.py wifi` sets up a pretended
  radio (`mac80211_hwsim`) and a network at home with them.

## Who does what

One steward for all devices of a person (`core/steward.blood`), so that each gives its best and none is worn out. `work` in a shell shows it.

- **A body says how strained its device is** (`heme_strain`). On Linux this is how long something had to *wait* for the processor or for memory
  (`/proc/pressure`), the memory that is left, and the heat between 60 degrees and the point where the computer switches itself off
  (`body/rt/strain.h`). A processor that works while nobody waits still has room. Windows tells only how busy it is and how much memory is used.
  A page asks Chrome (`PressureObserver`); other browsers don't tell.
- **Where.** Questions to a model, hearing, speaking and the web go to the device that serves them best now: its strain, its battery, how long
  its answers usually take, and whether it failed in the last minute. A device does what it can itself, unless another one is clearly better off.
- **How much.** An engine gets as much work a frame as its device really finishes in time, from a quarter of the usual up to four times as much.
  Nothing guesses the kind of device: a fast one shows it by being fast.
- **When.** What nobody waits for (the offers of other programs, counts of shelves) is put off while a device is strained or saves power.
- **Strained** begins at 70 and ends below 50, so that it doesn't flicker. The circle hears it with the usual hello; no radio wakes up for it.
- **When memory runs out** Linux ends a helper or a guest first, never the desktop with everybody's windows (`oom_score_adj`). Helpers that work
  ahead also take the processor only when nobody else wants it. A program that a person starts gets neither, so it runs as everywhere.

## The log

`trace` lists the last wishes, `trace N` shows all that came of one, and `why` goes to where the last failed one broke. A wish
spoken to the phone and the deed at the computer are one story: its id travels with each question of the circle, and each device keeps its own
part under that id.

- **Records are values**, with the levels, the trace ids and the JSON lines of Blood's own `std.log` and `pkg/log`. Its `Log` capability wasn't used: it
  would stand in the signature of everything down to each test, and here the kernel has no output of its own, only answers for its body.
- **Never the words.** A record holds names, counts, times and results. `log_word` lets only a short plain name through and counts anything else;
  an address is cut to its host. `core/log_tests.blood` looks for what was typed, a key and an invitation.
- **It stays small**: the last 512 in memory. A body may take them out: `--log FILE` in a terminal (`-` is stderr), `heme.log(true)` in the
  console of a page. Nothing is sent anywhere.

## Record and replay

The kernel is deterministic, so a session is a list of calls of its border, and a crash is a file that crashes again
(`tools/replay.mjs`). The file has one JSON line for each call, with its arguments and its answer; bytes are text when they are
UTF-8, else base64, and of a buffer for answers only its size is written.

- **Nothing records unless asked.** A recording holds everything that went in: what was typed and said, the answers of the web
  and the model, and the whole ledger it loaded, with the circle's secret and the device's own keys. Whoever has the file can read
  all of it and can be that device in its circle. In a page `heme.record(true)` in the console starts the kernel again and records, and `heme.record(false)` saves
  the file. The other bodies don't record.
- **Playing.** `node tools/replay.mjs FILE` plays it on a new kernel and says whether every answer, the words on the screen, the
  picture and the ledger came out the same. `--shrink FILE OUT` keeps the fewest calls that crash in the same way, and
  `--blood FILE NAME` writes them as a kernel test, where Blood names the expression that trapped and its values.
- **Fuzzing.** `tools/fuzz.mjs` drives every export with sensible and hostile input: keys, pointers, sizes down to 1 by 1, time
  that jumps or goes back, zones, ledgers that are cut, flipped or older, frames of a member that holds the secret and of a
  stranger (`tools/circle_peer.mjs` is a member written in JavaScript, of a circle that shares one secret), answers of the web, the model and the helpers, guests,
  rings, sound, sentences in five languages and widget sources changed from the catalogue's, cards and their copies at the hub, printing,
  wishes that wait, prayer times, tables, flashcards, calendar words and `.ics` files. After every step: no trap, memory
  under a limit, paint inside its buffer, `heme_parts` well formed and inside the grid, and `heme_rest` between 1 and a minute.
  Every save must load again to the same files, and an hour without input must neither grow memory nor keep the body awake.
  What fails is written to `out/fuzz/` as a recording, and a trap is shrunk. `tools/fuzz_test.mjs` runs fixed seeds for a minute, also on GitHub;
  `node tools/fuzz.mjs --minutes 30` runs new seeds by hand. Each trap it found is a test in `core/fuzz_tests.blood`.

## The hub

`hub/` is a small server. It passes frames between the devices of a room and knows nothing else.

- `GET /` serves the browser version, so joining needs no install. `GET /ws` opens a WebSocket: one binary message is one frame.
- On the same port a connection whose first bytes are `HEME1\n` is a raw pipe: from then on each frame is a little-endian u32 length and that many bytes, both ways.
- The first frame a client sends is `HEME1` + a 32-byte room name. The hub answers nothing. Every later frame goes to everyone else in the room, unchanged.
- A connection can be in up to 32 more rooms, for things shared with other people. `HEME2+` room asks (answered `HEME2=` room, or `HEME2!` room), `HEME2-`
  room leaves, `HEME2>` room frame passes a frame there, and what comes from such a room arrives as `HEME2<` room frame. A hub from before answers none of
  it, and the kernel then says that it is too old for sharing. The hub on Cloudflare is such a hub for now.
- Frames that begin with `HEME3` are for the hub itself: it keeps one sealed copy for each card, as files in `--copies DIR`. Reading, writing and
  removing one each need a signature by a key of their own; a copy is at most 8 MiB, there are at most 64, and one that nobody wrote for 400 days
  goes. `docs/CIRCLE.md`, "The card", has the frames and all limits. The hub on Cloudflare answers that it keeps none.
- Frames that begin with `HEME4` are for the hub too: its letterbox keeps four sealed boxes for each shared room, as one file in `--letters DIR`, for the
  devices that aren't there. A connection must sign the hub's number with the room's key before it is told, handed or allowed anything; a box is at most
  73,728 bytes, there are at most 256 rooms, and a box nobody put again for 60 days goes. `docs/SHARING.md`, "The letterbox", has the frames, the limits
  and what a hub that means harm can do. A hub from before answers nothing, and the hub on Cloudflare that it has none: then both sides must be there at once.
- Frames are at most 64 KB. Limits: 64 clients, 1 MB waiting per client (then it is closed).
- Listens on 127.0.0.1 unless told `--lan`.

An invitation is `http://HOST:PORT/#CODE`. The part after `#` never leaves the browser, so the hub never sees it.

## Voice

A body with a microphone records only while the kernel says so (tick bit LISTEN 128) and shows that it does.

| Export | Meaning |
| --- | --- |
| `heme_text(h, out)` | the whole screen as text, a line for each row, for the tests |
| `heme_parts(h, out)` | what is on the screen, thing by thing, for the screen reader of the body's system: [below](#for-people-who-dont-see-it) |
| `heme_hear(h, pcm)` | a piece of sound: 16-bit little-endian mono at 16,000 a second, at most 8,192 bytes |
| `heme_play_out(h, out)` | the next piece of sound to play, same format at 24,000 a second. Ask when tick says PLAY (256), until 0 |
| `heme_job_out(h, out)` | the next job for a helper program as `ID KIND\n` + bytes. Ask when tick says JOB (512), until 0 |
| `heme_job_in(h, id, status, bytes)` | its answer; status 0 is failure and then the bytes say why |
| `heme_letters(h)` | how large the letters should be: 0, 1 or 2. For a body with power bit 2048, which then calls `heme_resize` |
| `heme_unlocked(h, ok)` | the person proved to the device that it is them (fingerprint or screen lock); asked for by tick bit UNLOCK (1024) |

Power bits for `heme_boot`: 1 model, 2 net, 4 ears, 8 voice, 16 hands, 32 microphone, 64 speaker, 128 screen lock,
256 guests, 512 can look at an old system, 1024 lends a web browser, 2048 can make its letters larger,
4096 the system under it also rings what the kernel lists when Heme is closed,
8192 it opens web pages, 16384 it has a telephone, 32768 it has a camera app and photos.
262144 its ears and voice are the system's own (Android's, a browser's): an `ears` job then begins with the person's language, `LANG\n`,
before the WAV. 524288 those ears may send the sound to their maker: the kernel uses them only after the person said yes by touch on
this device (`private/ears away`), and prefers ears in the circle until then. 1048576 the voice speaks by itself: a `voice` job is answered
with no bytes once it was said, and a `stop` silences it. `docs/VOICE.md`, "On a device alone".
2097152 Heme is all this computer runs (`core/machine.blood`): no answer may send the person to a system under it.
4194304 the network this device is on costs money or is slow, as its system says: the copy for the card is then sent once a day at most.
8388608 it can print: `heme_open` may give `print:`, see "Paper".
16777216 it keeps the person's photos and sound, sealed, and plays sound (`core/media.blood`): without it the kernel shows only names and small
pictures and says that this device can't. 33554432 it can take a photo into Heme with the device's camera. [MEDIA.md](MEDIA.md).
67108864 it can keep one quiet connection to the hub while Heme is closed, so that a message rings: `heme_rings` says when (`docs/LETTERS.md`).
134217728 it can find the meaning of a sentence with a model on the device, once the person said yes: the `meaning` job, see "Meaning".
268435456 it has a service whose key somebody gave (`core/keyring.blood`).
536870912 it can keep a key of the person's own for an AI service, and make live calls with it: the `own` and `live` jobs, see "A key of the
person's own".
1073741824 its ears are a speech model it fetches once, after the person said yes (`core/ears.blood`, the page's `body/web/ears.js`): an
`ears` job that says `get` where the language would stand, see below. Bit 4 beside it at the start means other ears of the body that stay
on the device and hear meanwhile; the kernel sets bit 4 itself once the model answered `ready`.
2147483648 it can run a small language model of its own, once the person said yes: the `brain` job, see "A model in the page".

Helper programs (the terminal body starts them, each without a shell):

| Kind | Given on stdin | Answers on stdout |
| --- | --- | --- |
| `ears` | a WAV file, 16 kHz mono 16-bit. With power bit 1073741824 also `get\n`: fetch or wake the model | the words, or nothing for silence, noise and what it isn't sure of. For `get`: `ready MS`, how long a short sentence takes here |
| `voice` | `VOICE SPEED\n` + text. VOICE is the person's language in two letters, such as `de`; a helper picks its voice for it | a WAV file, 24 kHz mono 16-bit |
| `offers` | nothing | one JSON record per line: `{"name","risk","about","args":[{"name","about","max"}]}` |
| `do` | one JSON record `{"id","name","args":{...}}` | text for the person; exit status 0 when done |
| `needs` | nothing | one JSON record per line: `{"id","kind","title","text","options":[],"link"}` |
| `finds` | nothing | one JSON record per line, see "Moving in". 25 s |
| `bring` | one JSON record `{"kind","id"}` | one JSON record per line: `{"path","text"}`. 40 s |
| `shelf` | one JSON record, the question | one JSON record. 20 s. When it refuses, its stdout `{"why"}` is the reason, not its stderr |
| `meaning` | `get\n`, or `find\n` + a sentence. Only a body with power bit 134217728 | `ready`, or 384 whole numbers from -127 to 127. See "Meaning" |
| `brain` | `get\n`, `how\n` or `drop\n`. Only a body with power bit 2147483648 | `ready`, `part N` while N per cent are on the device, or `gone`. See "A model in the page" |
| `web` | one JSON record, a step | one JSON record, the page as cells. 130 s, because a step may wait for a change. Refusals as with `shelf`. `docs/WEB.md` |

`finds`, `bring` and `shelf` are one program of its own (`--bring PATH` in the terminal body, power bit 512), so a computer can lend
its folders without lending its hands.
`web` is another (`--web PATH`, power bit 1024). Its waiting questions aren't counted among the jobs that may run at the same time.

### Calls

A call needs nothing new of a body: LISTEN stays set, `heme_hear` gets all of the sound, and PLAY comes and goes meanwhile. So a body has to
be able to record and play at the same time.

- **One tap of the talk key** starts a call: a press let go within 250 ms, or within a second when nothing was said. A second press within 450 ms
  is the same tap, and so is a key that a terminal repeats. Held longer, it takes one sentence and sends it when let go. While a text is being
  written, a tap takes down a sentence and stops by itself.
- **The first time**, a body whose system will ask about the microphone sends the note `@hear.why`; the reason then stays on the screen while the
  person decides, for a minute at most. When the ears of a body fail, it says `@hear.fails WHY`, and the call or the sentence ends with that reason.
- **`HANG_UP` (key 0x1004A)** ends a call, and does nothing without one. A body sends it when its page or app stays hidden (the page: after 30
  seconds) or when its device is locked. A body that just stops ticking for 10 seconds ends the call too, at its next tick.
- **Muted** means LISTEN is off: the microphone is closed, not ignored.
- **`Desk.sound_needs()`** is the one place that says what sound needs: the microphone, the speaker, and within how many ms the next tick should
  come (0: none). LISTEN and PLAY come from it, and whoever saves power may use the time. Sound that comes in between two ticks isn't lost.
- **Echo.** The kernel remembers how loud each 20 ms was that it gave to the speaker, and learns how loud that comes back. Only what is twice as
  loud as this and doesn't rise and fall like it is a person. For this the time of the ticks has to be the time of the sound: a body gives
  sound of the last moments, and plays within about 200 ms.
- **Files:** `core/call_ear.blood` finds sentences, `core/call.blood` is the conversation, `core/call_draw.blood` its picture.

Between devices all of this travels as `Link.ask` with kinds `hear` (`ID SEQ LAST\n` + base64), `say`, `hands`, `needs`.
The answer to a piece of `hear` that isn't the last holds the words so far, or nothing (`core/hearing.blood`). They are only shown:
an order comes from the last answer alone. A computer whose ears are slow or busy leaves them out.
`shelf` and `web` are sealed as well, each with a key of its own from hands: `docs/HANDS.md`.

### A key of the person's own

`core/own_key.blood`, for a body with power bit 536870912 (the page, `body/web/own.js`). The key itself never reaches the kernel, so it can't get
into the ledger, the log, another device, a widget or an AI. The kernel is told whose it is and its last four signs.

| Job | Body | Answer |
| --- | --- | --- |
| `own` | `ask\n` + the words of the page, one per line; or `forget\n` | none; the notes `@own has KIND TAIL LIVE` (at the start), `@own now KIND TAIL LIVE` (just typed) and `@own gone` tell |
| `live` | `start\n` + what the voice is told about itself; `say\nID\nTEXT` answers what was handed over; `mute\n1` or `0`; `end\n` | the notes below |

| Note | Meaning |
| --- | --- |
| `@live up` | the line stands |
| `@live hears TEXT`, `@live you TEXT` | what the person says, while they speak and when they have finished |
| `@live speaks TEXT`, `@live heme TEXT` | the same for the voice |
| `@live ask ID\nTEXT` | something is to be done or looked up. It goes the way of a sentence said in a call, with the rights of a voice |
| `@live says 0` or `1`, `@live level A B` | whether the voice sounds, and how loud the person and the voice are, for the picture |
| `@live end WHY` | the line is gone, with a reason for the person or without one |

Whatever is handed over gets an answer: when only the screen changes, the voice is told so after 1.2 seconds, so nobody is left in silence.

## For people who don't see it

A picture of cells says nothing to somebody who doesn't see it, and a wall of text is hardly better. So while the kernel draws, it marks
each thing it draws, and `heme_parts` lists them in the order in which one reads:

    said<TAB>WORDS                what was said last: an answer, a question, a card, a reminder. Any number of these
    focus<TAB>WORDS               where the keys go now
    KIND<TAB>X Y W H<TAB>WORDS    one thing and its place in cells

KIND is `text`, `button`, `off` and `on` (a box to tick), `field` (press it, then write), `picture` or `head`. Lines, frames and signs that only
look nice aren't in it, a chart is told in numbers, and Arabic comes in the order it is spoken. Every word in it is in the person's
language, also the ones Heme adds itself ("ready", "you can press", "percent"). A day of a calendar is called by its date and what
is on it, "24 December 2026: Dentist 10:00", not by a dot, and the two answers of a card are buttons without the letter of a key
wherever a finger answers.

Two more lines have no tab, so that a body from before passes them over. Their fields are divided by U+001F:

    names␟FIELD␟TYPING␟FULL               what a body calls a field it makes itself, the field that takes the typing (Heme,
                                          or the thing whose own field listens), and its button for the whole screen
    edit␟X Y W H␟CARET␟OTHER␟NAME␟TEXT    the open page to write on

`edit` is there while a page to write on is open. TEXT is the text as it is written, its line ends as U+001E, at most 6000 bytes of
whole lines around the caret; CARET and OTHER are the two ends of what is chosen, counted in UTF-16 units as a browser and a phone
count. A body makes a real edit field of it at that place, with the text, the caret and NAME, so that a screen reader reads by the
line, the word and the letter; the keys still go to the kernel, which is the one that writes (`core/paper_parts.blood`). The same
place is still listed as a `field` for a body that reads only that.

A body gives each thing to its system as an element of its own. Pressing one is a pointer down and up at `X + W/2, Y + H/2`, the same as a
finger, so nothing works for the eye only. A body reads out the `said` lines that weren't there before, where a changed number doesn't
make a line new, and reads `focus` only to somebody who uses the keys. It asks for the list only while a reader is on.

Where the system has no reader, on a terminal, in the Linux session and on Heme's own images, Heme reads by itself after "read the screen to me",
as long as the device has a voice. "What is on the screen?" reads all of it, and any key stops the voice.

## Hands

Every device has its own signing key (Ed25519), made from its seed, kept in its own save and never shared. The circle's
secret is not enough to use a computer.

- **Allowing.** The phone asks; the computer shows the name and six digits, the phone shows the same six. They come from both
  public keys and two random numbers, committed to before they are shown, so nobody in between can choose them. A person
  presses "allow" at the computer and picks a level. The computer remembers the public key.
- **Levels.** `look` (read-only actions), `act` (also safe ones), `ask` (also risky ones, each with a card).
- **Risk of an action.** `look`, `safe`, `ask`. The computer decides from its own list, never from what the phone says.
- **A request** is signed over: both devices' ids, a number the computer just gave, the action, its arguments. Each number works once, for 60 seconds.
- **A card.** For `ask` the computer answers with the exact action and arguments as it understood them. The phone shows that text. The yes is a second
  signature over the hash of that text, with its own number, and is sent only after a touch or key on the card and, where the phone has one, its screen lock.
- **Only the person here.** Keys that arrive by steering, words, widgets and agents can never allow a device, touch a card's yes, turn hands on
  or keep a draft that asks for rights. Only this device's own keys, mouse and screen can.
- **Stop.** Any device may send stop; it needs no right. At the computer one key drops everything and turns hands off.
- **Record.** Both sides write every request, refusal and result in the ledger, without the spoken words.
- **Foreign text.** When the agent that plans has read text from outside, every action it plans is treated as `ask`.

### AI programs on the same computer

An AI program that the person runs on their computer reaches Heme through a door of its own, not through hands ([AI-DOOR.md](AI-DOOR.md)).
The process that speaks MCP runs under the AI program and is trusted with nothing: it signs each question with the program's key and a
number that only grows. The kernel checks signature, number, pass, area and end on every call (`aipass.blood`), answers only from the
calendar, lists and notes that `files_for` would also give an AI, and keeps every change as a proposal. A proposal is done by the same
`card_answer` as every other card, so only by this device's own keys and screen, and only if a new try of the change still gives the
rows that were shown.

## Guests

A guest is a window of a program made for another system, on a body that is a desktop itself. The kernel gives it a place
on the glass beside the widgets and draws its frame; the body puts the window inside. The kernel never sees its pixels.

| Export | Meaning |
| --- | --- |
| `heme_guest(h, id, state, w, h, text)` | a guest window came, changed or went. `state` is 0 gone, 1 here, 2 wants attention, 3 doesn't answer, plus 16 while it wants the whole glass; `w` and `h` are the size it would like; `text` is `PROGRAM\nTITLE` |
| `heme_guest_programs(h, text)` | what could be started: lines `ID\tNAME` |
| `heme_guest_out(h, out)` | whole lines for the body, 0 when none: `place ID X Y W H` (cells, inside the frame), `hide ID`, `focus ID` (0 for none), `close ID`, `start PROGRAM`. Ask when tick says GUESTS (2048), until 0 |

Power bit 256: this body can show guests.

- **Units.** Sizes in `heme_guest` count 10 by 20 to a cell, whatever the screen's scale is. Places are in cells.
- **PROGRAM** is the ID from `heme_guest_programs`, the one that `start` was given. A program the body can't match says its own name there. Of several programs with the same name the first in the list is the one a name means.
- **Order.** The lines belong to the picture of the same tick. The body carries them out before it shows that picture, and before it takes jobs.
- **Above and below.** The body draws every window above the kernel's picture. So the kernel hides all of them while a card, a panel,
  the launcher or any other list is open, and each one that would touch the talk picture, a draft, words above the prompt or whatever lies
  on top of it. A question of Heme's is therefore never covered. A real one never has a window beside it, and a frame always starts with
  the program's name, whatever the title says. Menus and dialogs of a guest are hidden with it.
- **Keys.** While a guest has the focus the body sends it all keys except those with Super, which stay the system's. Super alone, pressed
  shortly, is Super with Space: the launcher. Super with Esc goes to the prompt, Super with F9 talks. The focus is 0 whenever Heme asks or
  lists something, or a line at the prompt has begun. A guest that only the talk picture or words hide keeps the keys.
- **Pointer.** Presses on a window go to it. When it isn't in focus the body first sends the kernel a tap on that cell, and the kernel answers with `focus`.
- **Coming to the front.** A new window takes the keys only when a person asked for that program in the last 30 seconds, or when neither
  a line at the prompt nor anything but the same program has them. Otherwise it is only announced.
- **The whole glass.** A guest that wants it (16) gets everything below the top row while it has the focus, and its frame again when it hasn't.
  The top row stays Heme's and names the program.
- **Closing.** `close` asks the program, which may ask about unsaved work. The body ends one that doesn't answer. "Take off" only hides it.
- **Starting.** "open NAME" typed or said here, or a line of the launcher, sends `start`, or brings the window that is there to the front.
  Only listed programs start. Words that came from outside need a yes first,
  and keys that arrive by steering start nothing: from another device it is the action `open_app` in Hands.
- **Layout** is kept in memory only: a program isn't on the circle's other devices, so its place is in no file.

Guests have no rights in Heme: no files, no circle, no hands. The clipboard passes between guests, and to Heme only when the person pastes.

## Moving in

**Steps.** `core/moving.blood` decides which one question is worth asking now, from what this device is and what has been
answered. Answers are in `system/moving` (for the person) and `private/moving` (for this device). Every step can be skipped, asked for
again (`setup`), and undone. The prompt works before, during and without any of it. `core/settle.blood` puts it on the desk: one small card
where the glass is free, or one line above the prompt, gone while someone types. Tab at the empty prompt or a touch goes to it; no other key does.
What this device noticed about habits is in `private/habits`, and never leaves it.

**Finds.** A helper on the old system (`bring/`) says what is there; job kind `finds`, one JSON record per line:
`{"kind","name","id","count","bytes","detail"}`. Kinds: `program`, `folder`, `notes`, `calendar`, `contacts`, `bookmarks`, `theme`, `locale`.
It never looks for passwords, keys, cookies, messages or browsing history, and says so.

**Bringing.** Job kind `bring` with `{"kind","id"}` answers records `{"path","text"}`, one per line. They are shown as one change to
keep or drop, like an agent's, and they count as text from outside. Only `notes/ calendar/ people/ links/ brought/` can be written, and
nothing that is there is replaced: a file whose name is taken gets a number.

**Reach.** Large or many files stay where they are. A device offers *shelves*: folders the person picked there. Job and ask kind `shelf`,
one JSON record: `{"do":"shelves"}`, `{"do":"list","shelf","path","from"}`, `{"do":"find","shelf","words"}`,
`{"do":"read","shelf","path","at","n"}` (n up to 128 KB, answered as base64), `{"do":"picture","shelf","path","w","h"}` (a small picture as rows of colours). Read-only.
A device must be allowed (as in Hands, level `look` or more, hands turned on) before it may look at a shelf, and proves with a signed
deed which device it is. A computer looks at its own shelves without any of that. `keep` copies one file into the reader's own store.

## Messages

A conversation is a shared thing of the kind `heme letters 1` (`core/letters*.blood`, `docs/LETTERS.md`): the state holds the newest 12 messages and who has
what; older ones are files of each device's own under `letters/`. Each person is a name of their own in each conversation, so two conversations
can't be tied together. What others write is text from outside. Sent, arrived and read are said only when known.

## Letting somebody see what one ticks

"Sara may see that I took my tablets" is a shared thing of the kind `heme care 1` (`core/care*.blood`, `docs/CARE.md`). Only the person it is about
starts it, with a press at their own device; the other can ask. The state holds each agreed thing's name, its times today, today's ticks and when that
device last wrote, and nothing else; it is written on a change, a new day, or once for a time still unticked an hour after it, never for being there.
The kernel draws the view itself for whoever looks: ticked at, not ticked yet as of, or no news since, never "not taken". Stopping writes nothing to
the room. The care state is in no model's files and not in the card's sealed copy.

## A family

Three things on shared things as they are (`docs/FAMILY.md`). A child's routine is the widget `kids-routine`, made by one sentence of a parent
("Lina's evening: pyjamas, teeth, story, light off at 8"): one step at a time with a picture, one tap for done, nothing counted and nothing kept of the
days before; while it is shared its head says on each side who else sees it. "May I?" is a shared thing of the kind `heme ask 1` (`core/mayi*.blood`):
whoever answers holds an Ed25519 key in a file of their own circle (`asks/NAME`), and an answer is shown only when it is signed over the newest
question's id, moment and exact words, within two hours. A yes is the parent's word: Heme locks nothing. What people do together is the widget
`together` (`core/doing.blood`): who did it today and who said so, in turns or each for themselves, shifting when somebody is ill or away, with no
count for any one person. A child's routine, a "May I?" and the answer key are in no model's files (`family_private`).

## Meaning

What a person types or says is read by the tables (`core/said.blood` and the rest), at once and the same everywhere. Two checks
come after them, and neither may do more than the tables could ([lab/understand](../lab/understand/README.md)):

- **The n-gram** (`core/sense.blood`, weights in `core/sense_tables.blood`, made by `tools/meaning.mjs`) sees which of 45 meanings the
  words are like: hashed words and letter groups, whole numbers only, 56 KB. It never does anything itself, and it is right only a little
  more than half the time, so it only stops: the tables first act on a copy of the desk, and what they did stands unless the n-gram is
  sure of another meaning (750 per mille) and gives the deed almost nothing (less than 60, 120 for a deed that takes something away or
  reaches somebody). Then nothing is done: "Did you mean one of these?" offers what the tables read and what the n-gram reads, and
  saying the same sentence again does it as the tables read it. A widget changed (taken away and made again) is not judged. When the
  tables didn't understand, the n-gram's best guesses are the buttons.
- **Ears of Heme's own**, for a body with power bit 1073741824 (the page, `body/web/ears.js`): Cohere Transcribe 2 Nano in ONNX Runtime
  Web, on the graphics chip where a page may use one and in WebAssembly otherwise. It writes down English, Arabic, German, French and
  Spanish, finds the language by itself, and is asked a second time with the person's language only when it is unsure. The body says at
  its start how large the files are for this device (`@ears MEGABYTES`: about 400, or 570 where the chip can't reckon with half-size
  numbers or there is none). Where nothing hears yet, a press of talk puts one question with every way as a button: these ears, with
  their size and that the sound stays on the device; the person's own key, where the body keeps one; or not now. "Hear me here", pressed
  or typed at the device, is the yes (`private/ears`, a line per device); said aloud it only opens a card that a touch answers. Then the
  kernel sends `ears` with `get`. The body fetches each file in pieces of 4 MB, keeps them, checks the whole file by its SHA-256 and
  goes on from the last whole piece after a break; it tells how far it is (`@ears.part N` of a hundred), which stands on the screen at
  every tenth and whenever talk is pressed. A fetch that failed is tried again after 20 seconds, then after twice as long each time, and
  at once at a press. `ready MS` says how long three seconds of speech take: above 2.5 seconds the person is told the number. Whoever
  pressed talk in the half minute before is then in a call without pressing again. After a start the model is woken without a word.
  Silence, noise and whatever the model wasn't sure of come back as nothing (the bounds are in `body/web/ears.js`, measured on speech
  and on seventy sounds that are not speech). Other ears of the browser are used meanwhile only where they stay on the device, and the
  question comes when they fail; ears that would send the sound away are not offered by a body that can fetch these.
- **Ears the browser gets by itself** come before those: Chrome's own speech pack, which stays on the device. The body says at its start
  that it can be had (`@ears.near 1`). A press of talk then sends `ears` with `near` and no question, because it is small, quick and the
  browser's own; only on a line that costs money is the person asked. While the microphone is open they write along: `@ears.words TEXT` is
  what they have so far, the kernel still finds where a sentence begins and ends, and the `ears` job of a sentence is answered from what
  was written meanwhile (or by hearing the recording, when nothing was). The kernel can't know the sound of the system's own voice, so with
  ears that write along the words decide who spoke: a take that began while that voice was heard is `mixed`, Heme's own words are taken
  off its front (`call_without_echo`), and only what is left interrupts and is done.
- **Said is typed.** A spoken sentence that the voice's own rules (`intent`: deeds on the person's computers, stop, undo, cards) don't know
  goes through the typed path on a copy of the desk (`far_typed`), as a line from another device does, so it gives no rights. What it did
  stands unless Heme only said that it doesn't know; then a model is asked, and without one the nearest things are offered aloud. Commands
  are never run from a voice. A test says the sentence tables both ways and compares what is left behind.
- **The `meaning` job**, for a body with power bit 134217728 (the page and Android, `body/web/meaning.js`), after the person said yes by
  touch on that device (`private/meaning`, a line per device; `no ID` when they said no). The body fetches e5-small and ONNX Runtime
  Web once (about 150 MB, each file checked by its SHA-256), keeps them on the device, and answers a sentence with its vector. The kernel
  reads the vector with its own head and decides. Its answer is never trusted to be more than numbers: it can only choose among
  meanings the kernel has a line for, it never deletes, sends, pays, shares or reaches another device (those need the words and the
  person's yes as before), and it is dropped when it comes after the person went on or later than 5 seconds. It is asked only about
  sentences the tables didn't understand, and acts alone only when it is sure (600 per mille, 200 ahead of the next) of a meaning that
  needs no detail; otherwise its best guesses are the buttons. Models mix up opposites, so larger and smaller, dark and light are always both offered. Without the power, before the yes, offline or while it is fetched,
  everything works as above.

`node tools/understand_test.mjs` runs the study's 669 sentences through the real kernel both ways, and fails when right answers go down
or wrong deeds go up against `tools/understand.tsv`. A third of the sentences are held out of all tuning (`held()` in it).

## A model in the page

A page in a browser that stands alone has no computer beside it to think for it. Where the device is strong enough, the page can
run a small language model itself (`core/brain.blood`, `body/web/brain.js`): power bit 2147483648 and the `brain` job. It is the last
to be asked: the tables first, then a model of the body or of a computer in the circle (`Desk.brain`), and only then this one. It is
never lent to the circle, and the copy of the desk that tries a wish out has none.

- **The question to the person.** After a sentence that Heme could not do or answer by itself ("I can't answer questions by myself",
  "Did you mean one of these?"), once a session, or when somebody says "get an AI", a card says what it is, that it is about 3.4 GB,
  that it stays on the device and that everything works without it. Only a yes by touch or key at this device counts
  (`private/brain`, a line per device; `no ID` after a no, and then it is offered only when asked for). On a network that costs money
  it is not offered unasked. "Take the AI away" removes every byte again. A page on a device that can't carry it answers "get an AI"
  with that, in plain words.
- **The job.** `get` fetches what is missing and answers `ready` or `part N`; `how` says how far it is (asked every 3 seconds while it
  is fetched, and the person is told every 5 per cent); `drop` removes it. The worker fetches in pieces of 16 MiB with a range
  request each, checks every piece against a SHA-256 in its table before it is written, and keeps them in the browser's own folder for
  this site (OPFS). After a break or a new start it goes on with the first piece that is missing. Nothing is fetched before the yes,
  and after it nothing but those pieces: a question never leaves the device. The engine is loaded once for the first question,
  never twice, and leaves the memory after three minutes without a question.
- **What it is asked.** Only what it was measured on: one sentence that the tables didn't understand (`core/understand.blood`). Not
  the source of a widget (Heme then says what it can do instead), not a second round about several things, not a question about
  computers of the circle, nothing over 16 000 bytes. `Desk.brain_question` is the one place where the question changes for it: short
  rules of its own (one line that begins with SAY, MAKE or DO; an honest "I can't know that" for news, results and anything about
  people), 24 pairs of a sentence and its line in seven languages, what was said just before, and what the person has. The body
  sends the pairs as a conversation and the sentence alone at its end, with what the person has as a turn of its own just before
  it. That order is measured: with the kernel's long rules and its examples as a list the same model was right far less often, and
  with anything else in the same message as the sentence it only repeated the sentence. All before the last two turns is the same
  every time, so the engine keeps what it has read of it.
- **What it can write.** One line in the form the kernel's reader takes, and nothing else: the engine holds it to a grammar
  (`FORMS` in `brain.js`). What comes back goes through `read_meant` and the same checks as any model's answer: a wish is made by
  Heme's own maker, a deed is one of the short list that can be seen and undone, and words that came from outside stay marked as
  foreign. What the person has stands after the line `=== data` at the end of the question, and no line in it is read as a line of
  the conversation.
- **Which device.** The page gives the power only with a graphics card the browser can use (WebGPU), the wasm features the engine
  needs (JSPI, relaxed SIMD), 8 GB of memory where the browser tells, room for 8 GB, and not on a phone. On the processor alone
  it is too slow on anything but a fast desktop computer (below), and a model small enough for a phone was wrong too often. There
  Heme works with its tables and the `meaning` job, and says so.

The model is Gemma 4 E2B (QAT, 4 bit, 3.35 GB, Apache-2.0) from `google/gemma-4-E2B-it-qat-q4_0-gguf`, and the engine llama.cpp as
wasm (wllama 4.1.0, MIT), both pinned by release and by SHA-256 in `tools/brain_get.mjs`, which also writes the table of pieces
into `brain.js` (`--pin`). Chrome's built-in Prompt API was weighed and not taken: it knows no Arabic, exists only in desktop
Chrome, and comes under Google's terms.

`node tools/brain_measure.mjs` says the sentences of `tools/brain_said.mjs` to the real kernel as a page boots it, lets the model
answer what the tables don't know, exactly as the worker asks it, and reads the verdict from the ledger: the kernel is the judge.
There are 85 sentences in the five languages (deeds, plain questions, and questions nobody can know the answer to), and 40 more that
were written after the question was done and never used to shape it (`--held`):

| Model | Size | 85 sentences: right, wrong, nothing | 40 held out: right, wrong, nothing |
| --- | --- | --- | --- |
| Gemma 4 E2B, QAT 4 bit | 3.35 GB | 79, 1, 5 | 39, 0, 1 |
| Qwen3.5 2B, Q4_K_M | 1.28 GB | 70, 12, 3 | 33, 7, 0 |
| Gemma 4 E2B, QAT 2 bit | 2.19 GB | 39, 12, 34 | not tried |
| Qwen3.5 0.8B, Q4_K_M | 0.53 GB | English 12 of 17, Arabic 5 of 17, then stopped | not tried |

Wrong means that something else was made or something false was said: the 2B model named Sydney as Australia's capital, made up
what a neighbour had for lunch, and made a weather widget when asked for the colour of a car. So there is one model, and no smaller
one for weaker devices. `node tools/brain_web_test.mjs` runs the page with a stand-in engine and model in the normal round (nothing
before the yes, a break, a wrong piece, one load, the rest, taking it away). `node tools/brain_real_test.mjs` does it with the real
ones in a Chrome of its own that can reach nothing but the test. On a desktop computer with integrated Intel graphics (UHD 770,
through Vulkan, one thread, the page not isolated, headless Chrome 158 on Linux with WebGPU switched on) all 36 layers ran on the
graphics card. The first answer came after 32 s (the engine starts, loads the model and reads 1 277 tokens of rules and pairs), each
one after it in 5 to 7 s (about 1 200 tokens are kept, 100 to 170 are read, about 5 a second are written), and seven sentences in
the five languages got the line they should. The whole browser held 1.8 GB before, 3.7 GB with the model loaded and 1.3 GB after
three minutes of rest; the first answer after a rest took 32 s again. On the same computer without a graphics card the first
answer took 64 s and the next 10 s, with 4.7 GB held. The 3 360 MB were fetched and checked in 13 s, but from a server on the same
machine, which says nothing about a real network. The table above was measured with the same model file in llama.cpp outside a
browser, on four threads of a desktop processor: 7.5 s for the first answer, about 1 s for one after it. Not tried: a graphics
card of its own, a Mac, Windows, Firefox, Safari, and any phone.

## What is kept, and for how long

A person is promised their things, the past of the last month, and that nothing they kept goes because room runs out. All else has a limit.

| What | Kept | Where |
| --- | --- | --- |
| Files (widgets, state, notes, glass) | always, until the person removes them | the ledger's base and log |
| Each change, for undo and rewind | 30 days; older changes are folded into the base once the ledger passes 2 MB (`LEDGER_SOFT`) | `core/ledger_keep.blood` |
| The whole ledger | at most the body's room, 8 MB; past that the oldest changes fold whatever their age, and at the last the person is told that new changes are not kept (`keep.room`) | `Desk.fold_ledger` |
| A reminder answered, with nothing more to come | 7 days, then it is put away from the desk and its files removed by "heme" (rewind still reaches it) | `core/tidy.blood` |
| Removals a circle remembers | the last 4000 | `LINK_GONE` |
| The log | the last 512 records, in memory | `LOG_ROOM` |
| What was answered to a ring | 2 days after it is no longer due | `state/rung.DEVICE` |
| Wishes that wait | 12, each at most 30 days | `private/waiting` |
| Work that follows the person | open 7 days, an answer not read 3 days, read or given up 1 hour; what is in front a day | `system/follows.DEVICE`, [FOLLOWS.md](FOLLOWS.md) |
| Shares | 32, an ended one 30 days | `SHARES`, `SHARE_LINGER` |
| The card's copy at the hub | 8 MB, 400 days after its last write | `hub/keep.blood` |

**Two devices apart.** When both changed the same widget's `state/` while apart, both changes are put together, value by value, from a
version both had (`core/link_join.blood`, docs/CIRCLE.md); where none is known it only adds, so nothing added is lost. Sources and glass
still go to the newest whole. A name the circle remembers, also of a thing removed, is not given to a new thing.

**When room runs out.** Every body writes a save next to the old one and renames it over, so a cut save leaves the old one; a damaged file is set
aside, not overwritten. A page whose storage is full tries again with a smaller ledger (older changes folded) before it says `keep.full`.
A disk that fails says `keep.disk`. A card copy above 8 MB is not sent, and the copy before stays (`card.why.large`).

**A year in minutes.** `tools/year.mjs` lets four devices and two friends live a year through the kernel, from a seed: lists, reminders that
ring, weekly entries, an essay, shares, days away and offline, summer time, a clock a day ahead, a low battery, a restart each morning, a device
lost and brought back with the card, a widget's source changed, and the first day on an older kernel. At the end all devices must agree and
hold what each kept; `--measure N` writes sizes and times every N days. `tools/year_test.mjs` is its short form, with the other tests.

**On a quiet day** four devices awake send about 9 MB to the hub: a hello every `LINK_REST` (12 s) for the 20 s bound on freshness.
Each thing shared adds its own hello, about 2.5 MB a day for each device awake. A device asleep sends nothing.

## What follows the person

What Heme was asked on one device is seen on all devices of the circle, its answer is shown once, and a device that goes away hands its
work on; work with an effect is never done a second time, and "carry on here" opens what was in front elsewhere
(`core/follows.blood`, `core/follows_carry.blood`, [FOLLOWS.md](FOLLOWS.md)).

## The home

"Turn off the light in the kitchen" goes to the family's Home Assistant through the one computer whose companion holds its key (`core/home*.blood`,
`companion/lib/home.js`, [HOME.md](HOME.md)). Reading is a sealed way of kind `home` with a key from the deed `open-home`; doing is `home_set`
or, for whatever opens or guards the house, `home_open` with a card. Names from the home are foreign text, and two that fit are asked about.
