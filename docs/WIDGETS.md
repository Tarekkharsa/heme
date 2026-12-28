# Writing a widget

A widget is one short text file. It says what it needs, what it remembers and what it shows. You can write
one by hand, or ask the agent for it and read what it wrote. Every example on this page is run by a test.

## The smallest one

```
widget hello
show
  text "Hello, it is {clock("HH:MM")}"
```

- The first line gives the name: lower-case letters, digits and `-`.
- What belongs to a line goes below it, set in by two spaces.
- Text stands in double quotes. `{…}` inside puts in a value. `{{` is a plain brace.
- A line that starts with `#` is a comment.

A widget that reads the clock is drawn again every second. All others are drawn when something changes.

## Remember something

```
widget counter
about Counts whatever you like
size 26 9
keep count = 0

show
  big count
  row
    button "-" -> change(-1)
    button "+" -> change(1)
    button "reset" -> reset

on change(by)
  count += by

on reset
  count = 0
```

- `keep` makes a value that lasts. It is saved, and it moves with the widget to your other devices.
- `button LABEL -> EVENT` runs the block `on EVENT`. Values go in brackets on both sides.
- `row` puts things side by side. What stands above each other in rows that look alike lines up like a table.
- `size 26 9` is the size you would like, in cells, frame included. The picture adapts to any other size.

If you later change `keep count = 0` to `keep count = 10`, the widget starts from 10. Other saved values stay.

## A list

```
widget to-do
about Things to do
size 34 14
keep items = []
let left = len([t for t in items if not t.done])

show
  input task "what to do" -> enter
  for t, i in items
    row
      check t.done t.name -> toggle(i)
      button "x" -> remove(i)
  if len(items) == 0
    dim "nothing to do"
  else
    dim "{left} left"

on enter
  add (name: typed, done: false) to items

on toggle(i)
  set items[i].done = not items[i].done

on remove(i)
  drop i from items
```

- `input NAME HINT -> EVENT` is a text field. Enter runs the event, and there `typed` is what was entered. An empty field sends nothing.
- `check ON LABEL -> EVENT` is a box. It shows `ON` and changes nothing by itself; the event does.
- `for t, i in items` also counts, from 0.
- `(name: typed, done: false)` is a record: a value with named fields.
- `let` is a value worked out each time it is read. Use it to give a name to a longer expression.

If an event goes wrong halfway, nothing it did counts. The widget says which line failed, and a tap brings it back.

## Something from the web

```
widget weather
about Weather for one city
size 36 14
needs net api.open-meteo.com
keep lat = 25.2
keep lon = 55.3
get now every 30m "https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}&current=temperature_2m,weather_code&hourly=temperature_2m&forecast_days=1"
let code = now.current.weather_code
let sky = "clear" if code < 2 else "cloudy" if code < 50 else "rain" if code < 70 else "snow or storm"

show
  if now.ready
    row
      big "{round(now.current.temperature_2m)}°"
      dim sky
    spark now.hourly.temperature_2m
    dim "{round(min(now.hourly.temperature_2m))}° to {round(max(now.hourly.temperature_2m))}°"
  else
    dim now.why
  button "refresh" -> refresh

on refresh
  fetch now
```

- `needs net HOST` asks for the right to reach one exact host. Without it the address is refused.
- `get NAME every 30m "ADDRESS"` asks again every 30 minutes, and at once when a value inside the address changes.
  Values are encoded, so what someone types cannot change where the request goes.
- `NAME.ready` says whether an answer is there. `NAME.why` says what is going on when it is not. `NAME.text` is the raw answer.
- Everything else after the dot is read from the JSON answer. When the answer is a list, `NAME[0]`, `len(NAME)` and `for x in NAME` work.
- When a server fails, the old answer stays and Heme tries again after 15 seconds, then 30, 60 and so on.

A service that wants a key of yours is named with `needs key` instead:

```
widget tasks
about My open tasks
size 40 12
needs key api.example.com
get now every 15m "https://api.example.com/v1/tasks"

show
  if now.ready
    for t in now
      text t.title
  else
    dim now.why
```

- The key is never written into a widget. You give it once, on your computer, under "keys for services", and say yes to the widget there.
- Heme adds it as a bearer key. When the service wants it elsewhere, say where: `needs key HOST header X-Api-Key` or `needs key HOST query appid`.
- Such a widget needs nothing else: no other host, no files, no agent, no plugin. So what it reads has no way out. [How](SERVICE-KEYS.md)

One source may use another. It waits until the first has answered:

```
widget top-story
about The first story on Hacker News
size 44 8
needs net hacker-news.firebaseio.com
get ids every 15m "https://hacker-news.firebaseio.com/v0/topstories.json"
get story every 15m "https://hacker-news.firebaseio.com/v0/item/{ids[0]}.json"

show
  if story.ready
    text story.title
    dim "{story.score} points by {story.by}"
  else
    dim story.why
```

## Time

```
widget tea
about Tells you when the tea is ready
size 28 10
keep minutes = 4
keep ends = 0
let left = max(0, ends - now)

show
  if ends > 0
    big "{floor(left / 60)}:{pad(left % 60, 2) if left % 60 > 9 else "0{left % 60}"}"
    bar minutes * 60 - left of minutes * 60
    button "stop" -> stop
  else
    big "{minutes} min"
    row
      button "-" -> change(-1)
      button "+" -> change(1)
      button "start" -> start

on change(by)
  minutes = max(1, minutes + by)

on start
  ends = now + minutes * 60

on stop
  ends = 0

rings [(what: "The tea is ready", at: ends)] if ends > 0 else [] -> over

on over(ring)
  ends = 0
```

- `now` counts seconds since 1970. `today` has `.year .month .day .weekday .hour .minute .second`; Sunday is 0.
- `clock("DDDD D MMMM")` writes the time. `HH H12 MM SS AM` are the time, `DDDD DDD D MMMM MMM MO YYYY` the date.
  `MM` is minutes and `MO` is the number of the month. `clock("HH:MM", 9)` is the time nine hours east of UTC.
- `rings LIST` calls the person aloud, with a card over everything, on all their devices. See below.
- `every 10s` runs its block on a timer. Lengths are `10s 5m 2h 1d`, or `1h30m`.

## Ring

```
widget walk
about Rings for a walk
size 30 8
keep walks = [(what: "Walk the dog", time: 1080, days: [1, 2, 3, 4, 5]), (what: "Long walk", time: 600, days: [0, 6])]

show
  for w in walks
    pair w.what, "{floor(w.time / 60)}:{pad(w.time % 60, 2) if w.time % 60 > 9 else "0{w.time % 60}"}"

rings walks
```

- Each record has the words, `what`, and says when: `at`, a second since 1970, for once; or `time`, a minute of the day, with `days`
  (0 is Sunday) for again and again, or with `day`, a day counted from 1970.
- `from` and `until`, seconds since 1970, are optional: nothing rings before the one or after the other.
- `rings LIST -> EVENT` runs `on EVENT(ring)` when the person says "done". `ring` is the record.
- The list can't use `now`, `today` or a `get`: Heme has to know ahead when to ring. Keep the moment instead, as the tea does.
- At most 64 things ring for one widget. No right is needed, and you see the times before you keep the widget.

## Pictures

```
widget shapes
size 34 18
keep days = [3, 5, 2, 8, 6, 9, 4]

show
  title "This week"
  spark days
  bar sum(days) of 50
  line
  dots [".xx.xx.", "xxxxxxx", ".xxxxx.", "...x..."]
  row
    good "done"
    warn "soon"
    bad "late"
    hot "new"
```

| Line | Draws |
| --- | --- |
| `text X` `dim X` `title X` | plain, quiet, and heading |
| `hot X` `good X` `warn X` `bad X` | in the accent colour, and in green, yellow and red of the theme |
| `let paint = "blue"` | a line under `size`: the whole widget in that colour. Red, green, yellow, orange, blue, purple, pink, brown, turquoise, gold, silver, beige, grey or white |
| `stamp X` | a red label for one or two words |
| `big X` | large digits and capitals, or plain text where they do not fit |
| `pair LEFT, RIGHT` | a name and what belongs to it, at both ends of a line |
| `bar X of MAX` | how much of the whole |
| `dial X of MAX, TEXT` | the same as a ring, with a short text inside |
| `face "10:08"` | a clock with hands; with seconds it has a third one |
| `month N, DATES` | the days of this month, or of the one `N` months on; `DATES` such as `["2026-01-31"]` are marked, and `"sunday"` as a third value starts the week there |
| `spark LIST` | numbers as a small chart |
| `bars LIST, NAMES` | numbers as columns side by side, the last one in red, with names below if you give them |
| `dots LIST` | a picture from texts; any character but a space and `.` is a lit dot |
| `dots "rain"` | a picture by name, see below |
| `dots "ball", X of MAX` | the same, as large as `X` of `MAX` |
| `line` `gap` | a rule, and some air |

The pictures: `sun` `moon` `cloud` `partly` `rain` `snow` `storm` `drop` `ball` `die1` to `die6` `mood1` (sad) to `mood5` (happy)
`cup` `glass` `basket` `hourglass` `heart` `bell` `coin` `globe` `book` `flame` `note` `target` `star` `gift` `pill` `plate` `brush` `shirt` `shoe` `bag` `bed`.

### Make it look designed

One large thing first: a dial, a clock, a picture or a big number. Beside it a `column` with the few words that belong to it.

```
widget water
about Glasses of water today
size 38 12
keep glasses = 3

show
  row
    dial glasses of 8, text(glasses)
    column
      if glasses >= 8
        stamp "DONE"
      else
        text "{8 - glasses} to go"
      dim "of 8 glasses"
      gap
      button "+1" -> more
  bars [5, 8, 6, glasses], ["Mo", "Tu", "We", "Th"]

on more
  glasses += 1
```

- `row` puts things side by side, and `column` inside a row puts them below each other.
- Dials, clocks and pictures take the room that is left, so they are large on a computer and still round on a watch.
- On a watch a row with a picture becomes lines in the middle, and the first button stays in sight.
- The name of the widget already stands above it. A title that only says it again is left out.
- Say with a word what a colour says: `hot "not yet"`, not just something red.

When a widget is too small for all of it, air goes first, then large letters, then long texts are cut with `…`.
After that it scrolls.

## Files, notices and the agent

```
widget journal
about One line a day
size 40 12
needs read notes/
needs write notes/
needs agent
let path = "notes/{clock("YYYY-MO-DD")}.txt"

show
  title clock("DDDD D MMMM")
  text file(path) if file(path) != none else "nothing yet"
  input entry "what happened" -> save
  button "sum up" -> summary

on save
  write path (file(path) + "\n" if file(path) != none else "") + typed
  tell "saved"

on summary
  ask "Sum up {path} in one sentence."
```

- `needs read PREFIX` and `needs write PREFIX` open the files whose path starts so. `file(path)` is `none` when there is no such file.
- `write PATH TEXT` replaces a file. `widgets/`, `plugins/`, `glass/` and `system/` stay closed to every widget.
- `tell X` shows a short notice. `ask X` hands words to the agent and needs `needs agent`.

What stands after `needs` is all a widget may do, and you see it before you keep the widget.

## Plugins

A plugin draws nothing. It gives functions to widgets and words to the prompt.

```
plugin rates
about Exchange rates
needs net api.frankfurter.dev
get quote every 6h "https://api.frankfurter.dev/v2/rate/{from}/{to}"

give convert(n, from, to) = n * quote.rate if quote.ready else none
  about n of one currency in another, or none while it loads

command eur rest = "{rest} EUR is {fixed(convert(number(rest), "EUR", "USD"), 2)} USD" if convert(1, "EUR", "USD") != none else "still loading"
```

```
widget rent
about What the rent is in euros
size 30 8
uses rates
keep rent = 1500
let euros = rates.convert(rent, "USD", "EUR")

show
  text "${rent} is"
  if euros == none
    dim "loading…"
  else
    big round(euros)
  input amount "another amount" -> change

on change
  rent = number(typed) if number(typed) != none else rent
```

- `uses rates` lets the widget call `rates.convert(…)`. The plugin needs its own rights; the widget does not repeat them.
- A plugin's `get` may use the values its `give` or `command` was called with. Each different address is a source of its own, at most 8 for one widget.
- `command WORD REST = X` answers a line typed at the prompt. `REST` is what came after the word.

## Give it to somebody

Say "give a copy of my timetable", or hold the widget and press "give a copy". You get a link. Whoever opens it, or pastes it into a Heme, sees
the widget run as a draft, reads what it may do, and keeps or drops it. The [gallery](https://tarekkharsa.github.io/heme/gallery/) is a page of such links.

- **The widget is in the link.** It stands after the `#`, which a browser never sends, so no server sees it, and no account is needed.
  `…/#add-NAME` names a widget that every Heme has, and it comes in the language of whoever opens it. `…/#add.CODE` holds the packed text of one, with a check
  that notices a cut or changed link. The code is `core/gift.blood`.
- **What is in yours stays with you.** The link never has the saved values. What the first sentence wrote into the text itself, such as the milk of "a shopping list with
  milk", is taken out of every widget that comes from the catalogue. For one that somebody wrote, or an AI, Heme shows the texts in it before it makes the link.
- **The two copies know nothing of each other.** For one list that both change, [share it](SHARING.md#one-thing-shared-with-another-person) instead.
- **From a stranger it may do less.** It can't read or write files, use an AI, a key or a plugin, or run an engine, and it can't ask a machine that is named as one at home. It may reach
  the hosts on its card, and asks them nothing before it is kept. What it holds counts as text from outside for every AI that reads it later.
- **A link can't be taken back**, and what somebody took from it does not change when you change yours: a newer one is a new link.

## When a widget gets better

Heme's own widgets, the ones in `catalogue/`, get better with time. Somebody who has an older one is told so once, in a calm moment: "There is
something new for Eggs. Nothing changes unless you say so." **Nothing is ever changed without a yes.**

- **Show me** runs the new one in the place of the old one, with what is in it, and says in a sentence what is new. Then it is kept or dropped.
- "What's new", "are there updates", "update the shopping list" and "update everything" do the same at any time. A widget's menu has "what is new" while
  there is something.
- **What somebody changed stays**: its name, colour, size, values, a button of their own. Heme knows the version it began as, and puts both changes
  together. Where both changed the same lines it changes nothing and says so.
- **Update everything** takes only those that may do no more than before. One that wants to do more is shown first, with what it asks for.
- Undo brings the old one back. In a circle one device tells it, not each of them. Nothing is looked up on the internet: the new versions come with Heme itself.

This is for Heme's own widgets. One from a link or from an AI has no newer version that Heme could know of.

Whoever changes a file in `catalogue/` says which of two it is, and the build waits for it:

    tools/gencatalogue.py --new timer     # people have the last one: it is kept in catalogue/was/ as an older version
    tools/gencatalogue.py --same timer    # nobody has it yet

A new version is told about when `tools/words.py` has a sentence for it, `fresh.timer.3` for the third timer: one line in five languages on what
somebody gets from it. Without one it is still there for whoever asks.

## An engine in a widget

`runs NAME` in place of `show` puts an engine inside the frame. See [ENGINES.md](ENGINES.md).

## Values

| Kind | Written |
| --- | --- |
| number | `12`, `-0.5`. Exact to six decimals, up to ±9,223,372,036,854 |
| text | `"a {b}"`, with `\"`, `\\` and `\n` |
| yes or no | `true`, `false` |
| list | `[1, 2]`. `x[0]` is the first, `x[-1]` the last |
| record | `(name: "x", done: false)`. `x.name`, or `x["name"]` |
| nothing | `none`: what a missing field, item, file or number is |

`+ - * / %` count; `+` also joins texts and lists. `== != < <= > >= and or not` compare. `A if COND else B` chooses.
`[t.name for t in items if t.done]` makes a list from a list. Arithmetic on `none` is an error, so check first.

| Function | Gives |
| --- | --- |
| `round(x)` `round(x, places)` `floor(x)` `ceil(x)` `abs(x)` | a number near `x` |
| `min(a, b)` `max(a, b)` `sum(list)` | also `min(list)` and `max(list)` |
| `len(x)` | the length of a text, list or record |
| `upper(s)` `lower(s)` `trim(s)` | the text changed |
| `join(list, sep)` `split(s, sep)` | a text from a list, and back |
| `slice(x, from, to)` | a part of a text or list; `slice(x, -3)` is the last three |
| `contains(x, y)` | whether a text, list or record has `y` |
| `range(n)` `sort(list)` | `0` to `n-1`, and the list in order |
| `number(s)` `text(x)` `fixed(x, places)` | `number("abc")` is `none`; `fixed(2, 2)` is `2.00` |
| `pad(x, width)` | spaces in front up to `width`; with `-width` they go behind |
| `clock(format)` `clock(format, hours)` | the time as text |
| `random(n)` | a whole number from 0 to `n-1` |
| `sin(d)` `cos(d)` `tan(d)` | of an angle in degrees, to a millionth; `tan(90)` is `none` |
| `asin(x)` `acos(x)` `atan(y, x)` | the angle in degrees; `none` past 1 |
| `file(path)` | a file's text |

`device` is the name of the device it runs on. `wide` is true when the glass has room for things side by side, as on a computer, and false on a phone or a watch: a timetable shows the week, or today. `me` is what the person at this device asked to be called, or "": a thing shared between people writes beside a tick who set it. Only a widget that `needs` nothing knows it, so a name never travels to a server.

## In an event

`NAME = X`, `NAME += X`, `NAME -= X`, `add X to LIST`, `drop INDEX from LIST`, `set LIST[I].FIELD = X`, `fetch NAME`,
`tell X`, `write PATH X`, `ask X`, `if`, `for`. Only a `keep` can change.

## Limits

| What | Most |
| --- | --- |
| source | 16 KB |
| saved values | 64 KB |
| steps in one event or picture | 20,000 |
| a list | 2,000 items; a longer one from the web is cut |
| things in one picture | 400 |
| an answer from the web | 256 KB |
| `tell`, `write` and `ask` | 8 in one event |
| web sources, timers, plugins | 8 of each |
| blocks inside blocks | 12 |

There is no `while`, no `? :`, and no `x.method()`: write `len(x)`. A mistake names its line and says what to write instead.
An error is shown inside the widget and never leaves it.
