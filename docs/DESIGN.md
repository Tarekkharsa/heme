# Heme 0.2: the empty system

Heme starts with nothing on it. You say what you want, an agent writes it, you see it running
before you keep it. Your devices form a circle, and what you made is on all of them.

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

From [Omarchy](https://omarchy.org): keyboard first, a launcher as the front door, themes for everything.

From Apple's Continuity: it should just work when devices are near. What we drop: one brand, one account,
and a separate feature for each trick.

## The circle

A circle is the devices of one person. Joining is opening a link or scanning a picture: no account, no
install (a browser is enough), no brand. Everything follows from one idea: **everything is a file, and the
circle shares files.** Widgets, where they sit (`glass/DEVICE`), their state (`state/NAME`), plugins and the
theme are files, so they follow you without a feature each.

- **Move, don't mirror.** Moving a widget to another device moves the program and its state. It then runs there.
- **Lend.** A device without a network or a model uses another's. The lender checks the request itself.
- **Steer.** One keyboard drives any device in the circle.
- **Drift and mend.** Devices work alone and merge when they meet. When two changed the same file, both versions are kept.
- **Blind hub.** Something must pass messages between devices. It sees only sealed bytes.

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
| iPhone, iPad | the page, on the home screen | nothing: Apple allows no other system |

Not possible today: Apple Watch (no browser, and its apps need Apple's tools and a paid account), and Apple Silicon
Macs or locked Android phones as a full system.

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
| `show` + block | what is drawn |
| `runs ENGINE` | shows an engine instead of `show` |
| `give NAME(a, b) = EXPR` | plugins only: a function others may call; `about` text may follow on the next line, indented: `about TEXT` |
| `command WORD REST = EXPR` | plugins only: typing `WORD ...` at the prompt says EXPR; REST is the text after WORD |

Durations: `10s 5m 2h 1d`. Show elements, one per line: `text`, `big` (large digits and capitals), `title`, `dim`,
`hot`, `good`, `warn`, `bad` (each + EXPR); `bar EXPR of EXPR`; `spark LIST`; `dots LIST` (texts; any character but space
or `.` is a lit half-cell); `line`; `gap`; `button EXPR -> EVENT(args)`; `check EXPR EXPR -> EVENT(args)` (on?, label);
`input NAME EXPR -> EVENT` (a text field; EXPR is its hint; in the event `typed` is what was entered and the field is cleared);
`row` + block (children side by side); `if`/`else if`/`else`; `for X in LIST` or `for X, I in LIST` (I starts at 0).

In events: `NAME = EXPR`, `NAME += EXPR`, `-=`, `add EXPR to NAME`, `drop INDEX from NAME`, `set NAME[INDEX].FIELD = EXPR`,
`if`/`else`, `for`, `fetch NAME`, `tell EXPR` (a short notice), `write PATHEXPR EXPR` (needs write), `ask EXPR` (hands words to the agent; needs agent).

Values: numbers (decimal, exact to six places, no floats, so every machine agrees), text `"a {expr} b"` (`{{` for a brace),
`true`/`false`, lists `[1, 2]`, records `(name: "x", done: false)`, `none`. Operators `+ - * / % == != < <= > >= and or not`,
`+` joins text and lists, `a if c else b`, `x.field`, `x[i]`. Reading a missing field gives `none`; arithmetic on `none` is an error.

Functions: `round floor ceil abs min max sum len upper lower trim join(list, sep) split(text, sep) slice(x, from, to) contains(x, y)
range(n) sort(list) number(text) text(x) fixed(x, places) pad(x, width) clock(format, hours) random(n) file(path)` (needs read)
`now` (seconds since 1970, UTC), `today` (`(year, month, day, weekday, hour, minute, second)`, local), `device`.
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
| `glass/DEVICE` | lines `NAME X Y W H`, in the order made |
| `system/theme` | the look |

## The border (exports)

As in 0.1 (`heme_boot` … `heme_note`), plus:

| Export | Meaning |
| --- | --- |
| `heme_boot(cols, rows, wall_ms, powers, body)` | `powers`: 1 a model answers, 2 the net answers |
| `heme_seed(h, 32 bytes)` | true randomness. Without it there is no circle |
| `heme_zone(h, minutes + 1440)` | minutes east of UTC. `wall_ms` is local time |
| `heme_hub(h, "host:port")` | a hub this body can reach, used by a new circle |
| `heme_join(h, link)` | join the circle of this link |
| `heme_pointer(h, kind, x, y)` | 0 down, 1 move while down, 2 up |
| `heme_dial(h, out)` | the hub to be connected to, or nothing. Ask when tick says DIAL |
| `heme_linked(h, up)` | the connection to the hub opened (1) or closed (0) |
| `heme_link_out(h, out)` | next frame for the hub, 0 when none. Ask when tick says LINK, until 0 |
| `heme_link_in(h, frame)` | a frame from the hub |
| `heme_net_out(h, out)` | next web request as `ID\nURL`, 0 when none. Ask when tick says NET, until 0 |
| `heme_net_in(h, id, status, body)` | its answer; status 0 when it failed, and then body says why |

Tick bits: SAVE 1, MODEL 2, OFF 4, DREW 8, DIAL 16, LINK 32, NET 64.
A web request is a GET. The body never follows a redirect, keeps at most 256 KB, and gives up after 15 s.

## The hub

`hub/` is a small server. It passes frames between the devices of a room and knows nothing else.

- `GET /` serves the browser version, so joining needs no install. `GET /ws` opens a WebSocket: one binary message is one frame.
- On the same port a connection whose first bytes are `HEME1\n` is a raw pipe: from then on each frame is a little-endian u32 length and that many bytes, both ways.
- The first frame a client sends is `HEME1` + a 32-byte room name. The hub answers nothing. Every later frame goes to everyone else in the room, unchanged.
- Frames are at most 64 KB. Limits: 64 clients, 1 MB waiting per client (then it is closed).
- Listens on 127.0.0.1 unless told `--lan`.

An invitation is `http://HOST:PORT/#CODE`. The part after `#` never leaves the browser, so the hub never sees it.
