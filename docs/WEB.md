# A lent web browser

This is about a browser that one computer lends to Heme's other devices. Heme itself in Chrome, Firefox and Safari is in [BROWSERS.md](BROWSERS.md).

Most devices that run Heme have no web browser. A computer with Chrome lends one: the page stands in a pane on the watch, the phone or
the bare PC, and the person and an agent use it together. It isn't video. The page comes as cells: real text with its colours, links,
fields, buttons, and pictures as half blocks. So it is readable everywhere, and an agent reads exactly what the person sees.

## Use

Say `open example.com here`, `web WORDS` to search, or pick "web page" in the launcher.

| Key | Finger or mouse | |
| --- | --- | --- |
| `Esc` | "take control" | takes control back from the agent; otherwise closes the pane. The page stays |
| `^L` | the address | another address, or words to search for |
| `^G` | "ask agent" | tell the agent what to do on this page |
| `^R`, `Alt` and arrows | `↻` `‹` `›` | reload, back, forward |
| `^Q` | "stop" | close the page and forget it |
| arrows, `PgUp`, `PgDn` | drag, wheel | scroll. Other keys go to the page |

The line below the page always says who has control. An agent takes one small step at a time: read, click, type, scroll, open. Anything the person
does in the pane ends that at once, and so does closing the pane. Before it types a password or card number, sends a form, pays, or
goes to a site the person didn't name, a card asks, and only a key or a touch on this device can say yes, for that one step.

## Lend it

`./heme` does it when the computer has Chrome, Chromium or Edge, and Node 24. By hand: `--web PATH`, such as `--web browse/heme-web`. Then
`hands on` at the computer, and `use NAME` once at the other device, as for [hands](HANDS.md). Any level is enough. The computer
notes which sites a device opens. `hands off` closes the pages at once.

```
heme-web check              which browser it uses
heme-web allow nas.local    let it open one host in your home (also localhost:8000)
heme-web forbid nas.local   stop that
heme-web allowed            what you let it open
heme-web stop               close all pages and end it
```

## What it can't do

- **It isn't your browser.** It is a Chrome without a window, with an empty profile in the runtime folder that is deleted when it ends. It knows
  none of your sites. Each device has cookies of its own.
- **It is no door into your home.** Every connection goes through a gate in the helper, which looks the name up itself and connects to the address
  it checked: pages, redirects, pictures, frames, sockets. This computer, private and link-local addresses and the networks it is on are closed
  unless you allowed the host by name. Only `http` and `https`.
- Nothing is downloaded, no site is allowed anything (place, camera, notices), no password is saved, and a question a page asks is answered with no.
- Four devices, three tabs each, 200 MB for one connection, 180 KB for one answer. It ends after ten minutes in which nobody did
  anything; watching doesn't count. Then a device opens its page again.

## The job

`heme-web web` gets one JSON record on stdin and answers one on stdout. A small process of the same user keeps the browser, on a socket with
mode 0600 in `$XDG_RUNTIME_DIR/heme-web`; the first `open` starts it.

| Ask | |
| --- | --- |
| all | `do`, `w`, `h` in cells; `who`: whose page. A device can't choose it, the lending computer writes it |
| `open` | `url` |
| `view` | the page. With `stamp` and `wait` (seconds, up to 100) it answers when the page looks different, or `{"same":true}` |
| `click` | `id` of a thing on the page `stamp`, or `x`, `y` |
| `type` | `text`, into `id` or where the cursor is |
| `key` | `key`: enter, tab, back, delete, left, right, up, down, home, end; `shift` |
| `scroll` | `by` rows |
| `back` `forward` `reload` `stop` | |

An agent's steps carry `careful`, and `may` with what a person agreed to. The helper checks again on its own, so a page that
changed in between gains nothing: a held step answers `stopped`: `secret`, `pay`, `send HOST` or `leave HOST`.

The answer has `title`, `url`, `stamp`, `top` and `tall` in rows, `rows` and `targets`. A stretch of a row is `[cells, text, colour, behind]`, or
`[cells, digits]` for pictures: eight digits a cell, upper and lower half. A target is `{id, kind, x, y, w, h, label}`, with `value`, `to`, `form`,
`secret`, `sends`, `pays` where they apply. Refused is `{"why"}` and exit status 1; `gone` says that there is no page any more.

Between devices this is `Link.ask` kind `web`, sealed as [shelves](HANDS.md#shelves) are, with a key of its own from the deed `open-web`.

## How the text gets sharp

Chrome is told to write everything in one size of one font whose letters are exactly a cell, so its own layout is the grid. Where the letters stand
comes from the page's structure (`DOMSnapshot`), the colours around them from a picture of the page. A letter that can't be seen in
that picture is left out, so a page can't tell an agent something the person doesn't see.

## Limits

- A script can send something without a form when a harmless-looking button is pressed. Nothing tells that apart in general. Leaving the site is
  held back also then.
- `Esc` never reaches the page. Pages that are one drawing (maps, games) are coarse.
- The public address of your own router looks like any other site on the internet.
- What a lending computer shows, its owner could change. Type a password only through a computer that is yours.

`node tools/lent_web_test.mjs` tests the helper with a real Chrome, `python3 tools/lent_circle_test.py` two devices in a circle.
