# Moving in: finds, bring and shelf

`bring/heme-bring` runs on the old computer (Node 24 or newer, nothing else). It either brings a copy of what
matters into Heme, or lets the other devices of the circle look into folders where they lie. It only reads. The
jobs are in `docs/DESIGN.md` under "Moving in"; this page has the answers, the limits and what it never opens.

## For the person at that computer

```
heme-bring shelves add ~/Pictures        your other devices may look in here
heme-bring shelves add ~/Papers "Tax"    the same, under another name
heme-bring shelves list
heme-bring shelves remove Tax            nothing was moved, so nothing has to be moved back
heme-bring finds ~/Downloads/Takeout     look at an export (Google Keep, Apple Notes) from now on
```

There are no shelves until someone adds one. Heme can't add one: `shelves` isn't a job.

## How a body starts it

The terminal body has the option `--bring PATH`, such as `heme --bring ~/heme/bring/heme-bring`. Without it nothing here is ever started.
A body that has it sets power bit 512. It starts the program directly, without a shell, in the person's own session (it needs `HOME`, and on Linux `XDG_*`, `LANG`, `DBUS_*`).

| Job kind | Command | stdin | Time limit | Answer |
| --- | --- | --- | --- | --- |
| `finds` | `heme-bring finds` | nothing | 25 s | one JSON record per line |
| `bring` | `heme-bring bring` | `{"kind","id"}` from a find | 40 s | `{"path","text"}`, one per line, up to about 4 MB as JSON |
| `shelf` | `heme-bring shelf` | one question | 20 s | one JSON record, less than 256 KB |

Exit status 0 is success. Otherwise `bring` and `finds` say why on stderr; `shelf` answers `{"why"}` on stdout, which the body
passes on as the bytes of a failed job. Two shelf jobs at a time are enough; the kernel never hands out more.

## finds

`{"kind","name","id","count","bytes","detail"}`. An `id` means something only to `bring`, which looks for the same find again.
It is never a path, so nobody can name a file with it.

| Kind | Where it looks | What `bring` makes |
| --- | --- | --- |
| `program` | `.desktop` files, `/Applications`, Start menu | nothing; it stays |
| `folder` | documents, pictures, music, videos, downloads, desktop: number and size, at most 20,000 entries each | nothing; put it on a shelf |
| `notes` | Obsidian vaults, folders of Markdown and text, Google Keep and other exports | `notes/FOLDER/…`, as they are; Keep and HTML become Markdown |
| `calendar` | GNOME, KOrganizer, Thunderbird, macOS, `.ics` files | `calendar/NAME/YEAR`, `calendar/NAME/next` (30 days), `calendar/NAME/to-do` |
| `contacts` | `.vcf` files | `people/NAME`; after 760 people the rest share `people/more-N` |
| `bookmarks` | Firefox, Chrome, Chromium, Brave, Edge, Vivaldi, Arc, Safari | `links/BROWSER/FOLDER`, one `ADDRESS  TITLE` per line |
| `theme` | light or dark, accent, the main colours of the wallpaper | `system/theme` with the closest of Heme's looks |
| `locale` | language, zone, 12 or 24 hours, keyboard | `system/locale` |

Every `bring` ends with `brought/NAME`: what came, and each thing that was left behind with the reason. Limits: 64 KB a
file, 800 files, 2 MB in all. A note that is too large is left out whole, never cut. Times in calendars are on the clock of the old
computer. Repeating events stand once in each year with their rule in words, and one by one in `next`.

Texts may be UTF-8, UTF-16 or the old Windows alphabet. Paths have no spaces, at most 120 bytes, and never repeat.

## shelf

| Question | Answer |
| --- | --- |
| `{"do":"shelves"}` | `{"shelves":[{"name","here"}]}`; `here` is false while a drive is unplugged |
| `{"do":"list","shelf","path","from"}` | `{"path","from","next","total","hidden","cut","stamp","items":[{"name","dir","size","at"}]}`: folders first, at most 400 items. `next` is the next `from`, or 0 |
| `{"do":"find","shelf","words"}` | `{"words","items":[{"path","dir","size","at"}],"more"}`: at most 200 names that hold the words, without regard to accents and capitals |
| `{"do":"read","shelf","path","at","n"}` | `{"path","at","n","size","last","stamp","sum","data"}`: `data` is base64, `n` at most 131,072 |
| `{"do":"picture","shelf","path","w","h"}` | `{"path","w","h","width","height","stamp","rows"}`: each row is `w` colours as `rrggbb`, at most 200 by 200 |
| any, when refused | `{"why"}` |

`path` is relative with `/`, and `""` is the shelf itself. `at` in items is seconds since 1970. `stamp` changes whenever the file or folder
does, so pieces with different stamps don't belong together. The last piece of a file up to 8 MB carries `sum`, the SHA-256 of the
whole file.

Between devices the same question and answer travel as `Link.ask` kind `shelf`, sealed so that only the two devices can read, ask or
answer: a question of the circle proves that somebody is in the circle, not which device it is. The key comes from hands, so the
asking device must be allowed there, and hands must be on. `docs/HANDS.md` has the form under "Shelves". Inside the seal the
answer's status is 1 for yes and 2 for no. An answer above 196,000 bytes is refused, so ask for at most 131,072 bytes of a file.

On a computer that runs only Heme a USB stick is a shelf of its own kind: the body answers `list` and `read` itself,
for that computer alone (`docs/DESIGN.md`, "The computer itself").

## What it never opens

Password stores, key rings, keys and tokens, cookies, sessions, browsing history, mail and messages. `bring/deny.mjs` has the one
list. `bring/eyes.mjs` is the only file that opens anything, and asks the list twice: with the path it was given, and with the path that was
really opened. In folders where programs keep their own things (hidden folders, `Library`, `AppData`, `snap`) it is the other way round:
only the few files named in the list may be opened. A file that starts like a private key is closed again whatever it is called.

- **Firefox keeps bookmarks and history in one file.** It is copied into a private folder, SQLite is allowed to read only the two tables
  that hold bookmarks and their addresses, only addresses that belong to a bookmark are asked for, and the copy is removed.
- **Bookmarks with a password or a long token** in their address keep only the site. This also cuts links to shared documents.
- The list goes by names, so it can be wrong both ways. A file called `passwords.md` stays behind, and so does a Keynote file (`.key`). A secret
  in a file called `holiday.txt` isn't noticed.

## Why a shelf doesn't leak

A folder is opened first and checked after, on the open file itself, so there is no moment in between:

- On Linux the real path comes from `/proc/self/fd`. It must be exactly the shelf's path and the asked one. A link, `..` or a folder
  that was swapped meanwhile gives another path and is refused, also when it leads to somewhere inside.
- It must be on the shelf's own mount. Another drive can be a shelf of its own.
- Pipes and devices are neither shown nor opened. Hidden files and the list above are left out and counted as `hidden`.
- A file that changes while it is read gives a reason instead of a piece.
- Pictures are read by a process of its own that may open no files and has 8 seconds. PNG and JPEG need nothing else.
  GIF, WebP and BMP need `ffmpeg`, which is told the kind and gets only the bytes; without it the answer is no.

What it can't see: a hard link that someone who can write in the shelf made to a file elsewhere on the same drive.

## In the kernel

`core/shelf.blood` has `Nook`, the panel that looks, and `NookDoor`, which stands before the helper. The top of the file says how to wire
them, and `core/settle_shelf.blood` does it. The door takes `allowed` with every question, from hands. The panel holds at most 1 MB of a file and 1 MB of answers it has seen,
and asks again for what got lost.

`keep` makes `kept/NAME`: text up to 1 MB, anything else up to 768 KB as base64 in `kept/NAME.base64`. It counts as text from outside.

"My files", or "files on desk", opens the panel. "What about my programs?" shows what `finds` said about programs, and "bring my notes" fetches.

## Tested

`node tools/bring_test.mjs` makes a home with one of everything and with traps, watches every file the helper opens, and removes it again.
`cd core && ../in.sh blood test shelf_tests.blood` tests the panel and the door.

**Only Linux was run.** The places on macOS and Windows are written from what is known about them and have never been tried; there the path is
checked with `realpath` and the file's number instead of `/proc`, which leaves a race. What is read there (Safari's list, `.ics`,
Chromium's file) is tested with sample files. Real `ffmpeg` wasn't tried either, only that it is started as described.
