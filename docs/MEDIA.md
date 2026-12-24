# Photos and sound

A person's own pictures and their own music, inside Heme: "take a photo", "add a picture", "a picture frame",
"this is Lina at the lake", "play my music", "play Fairuz", "pause", "stop in 20 minutes". Nothing is built in:
no station, no song, no picture. A person adds their own.

It works in a browser and in the Android app. The other bodies say one honest sentence, see [Not yet](#not-yet).

## Where the bytes live

A photo is some megabytes and a song is more. The ledger's files hold at most 1 MB each, all of them go round the
circle, and all of them are in the copy for the card. So the ledger never holds the bytes.

| What | Where | Goes to the circle |
| --- | --- | --- |
| A photo's line: its name in the person's words, hash, size, when and where it was added, and a small picture of at most 32 dots a side | the file `media/p-ID` | at once, like every file |
| The songs a device holds: for each its hash, size, length and the title, artist and album its file says | one file for each device, `media/sounds.DEVICE`, marked as text from outside | at once |
| A radio station or a recitation by its address | a plugin `plugins/station-NAME` that needs `net HOST` | at once |
| The bytes themselves | with the body, on the device, sealed | only when asked for, see below |
| How loud, and what was deleted and when | `private/media`, which never leaves the device | never |

`ID` is the first 12 letters of the SHA-256 of the bytes as they are kept, so the same picture added twice is one.

**Sealed.** The browser keeps the bytes in a database of their own (`heme-media`), each sealed with an AES-GCM key
that the page can use and can't read. The Android app keeps them as files in its own folder, in pieces of 64 KB,
each piece sealed with AES-GCM under a key that lies beside them wrapped by the key in the Android Keystore; a piece
knows its number and whether it is the last, so none can be left out or moved. What this stops and doesn't stop is
what [Sealed at rest](DESIGN.md#sealed-at-rest) says for the ledger. While Heme runs, the Android key is in its memory.

## What goes to the other devices, and when

- **The line and the small picture at once.** Every device of the circle knows that the photo is there, what it is
  called and roughly what it looks like, and lists every song by its title. That costs a few kilobytes.
- **The whole photo only when a person asks.** A photo whose bytes are elsewhere is shown as its small picture, with
  a button "the whole picture". That fetches the bytes from a device of the circle that holds them and is here: in
  pieces of 96 KB, each a question over the sealed link (kind `media`), kept only when the whole has the hash the
  ledger names. One at a time.
- **Not where it costs money.** A device whose network is paid by the megabyte (power bit 4194304) asks first:
  "This network costs money by the megabyte. Bring it here anyway?" Without that yes it also doesn't fetch from a
  device that says so of itself. No device sends pieces by itself.
- **A song plays where it is.** "Play Fairuz", said at a device that doesn't hold the song, plays it on the device
  that does, and "pause", "next", "louder" go there too. That is all a watch does. The asking device hears what
  plays as the answer to each of its own orders; it does not keep asking, so what it shows can be behind.
- **Another person.** A photo or a song can't be shared with another person yet.

## What a strange file can do

Nothing.

- **Decoding is the system's.** The kernel never reads a JPEG or an MP3. The body hands the file to the decoder of
  its system (the browser's, Android's), the part of a device that is kept up to date for exactly this.
- **A photo is made anew.** The body draws the decoded picture, upright, and writes a new JPEG from the dots alone,
  at most 2560 dots a side. Where it was taken, with which camera, when, and whatever else was hidden in the file is
  not in the new one. Only the new file is kept, shown, printed and sent. A file that can't be decoded is refused.
- **The kernel gets numbers.** For a photo: a hash, a size, two lengths and at most 32 by 32 dots of colour. For a
  song: a hash, a size, a length and three texts of at most 120 letters, cleaned of what hides or turns writing and
  marked as text from outside. A song without a title is called by its file's name, cleaned the same way.
- **Sound is kept as it is,** since it can't be made anew without making it worse. It is only ever given to the
  system's player. Its hidden data stays in it, and it goes nowhere but to the person's own devices.
- **An address** plays only when it is `https` and belongs to a station the person kept by hand, a plugin that
  names its host like every other plugin. The Android app follows it to no other host. A browser's own player does
  follow where the station sends it; that is not stopped yet.

## Room

- At most 300 photos, at most 2,000 songs on a device, 8 MB a photo after it was made anew, and 256 MB a song (96 MB
  in a browser, where a file passes through memory). More is refused with a sentence that says so.
- "How much room do my photos take" answers from what the body says it holds, and says what the card's copy holds.
- **Deleting.** "Delete this photo" takes its line away at once, on every device. "Undo" brings it back. Seven days
  later each device that holds the bytes removes them for good. A song is the same. What stays: the ledger keeps
  its history, so the name and the small picture of a deleted photo are still in it and in the card's copy. The
  picture itself is gone.
- Bytes without a line (a file that came but was never listed) are removed the same way, after seven days.
- Bytes that the system took away (a browser clears a site, an app's data is wiped) are noticed at the next start:
  the line stays, and the photo is shown as its small picture.

## The card's copy

The copy that a [card](CIRCLE.md) brings back holds the ledger: every photo's name and small picture and every
song's title. It does **not** hold the photos and the music themselves. "How much room do my photos take" says so:
"The card that brings everything back holds their names and small pictures, not the photos and songs themselves."
Somebody whose only device is lost has lost the pictures. Until Heme can keep sealed bytes somewhere else, the
honest advice is to have them on two devices of the circle ("the whole picture" on the second), or to keep the
originals where they came from.

## Things on the glass

A frame and a player are widgets like every other (`catalogue/picture-frame.cell`, `catalogue/player.cell`): they
can be moved, sized, found by their name and put away, and they follow the circle. Asking for one that stands on
the glass already leads to it. The widget language got three things for them:

| | |
| --- | --- |
| `photo ID` | a show line: that photo, as large as the room allows. With `-> event` it can be pressed. A screen reader hears its name |
| `photos`, `songs`, `player` | values: the photos (`id`, `name`), the songs and stations (`id`, `title`, `artist`), and what plays (`state`, `title`, `artist`, `at`, `long`, `loud`, `left`, `where`, `can`, `camera`, `small`) |
| `media "TEXT"` | in an event: `play`, `play ID`, `pause`, `toggle`, `next`, `back`, `stop`, `louder`, `quieter`, `sleep N`, `look ID`, `add picture`, `add music`, `take photo`. Only a press of the person does it |

A widget that uses them needs `read media/`, which the draft shows before it is kept. Until then it sees nothing.

**The picture.** The kernel draws the small picture, in cells for a terminal and in dots where there are pixels, so
the same events give the same picture everywhere. A body that holds the bytes lays the real picture over that
place: after a tick that drew it asks `heme_pictures`. One that lies under something else stays the small picture.

**In full.** "My photos" or a press on a frame shows a photo as large as the screen, with its name under it to
write, the photo before and after, "on a page" and "delete". A sentence written there is heard as one.

**On a page and on paper.** A line of a written page that is `[photo ID]` is drawn as that photo, with its name.
Printed, the sheet holds the small picture and names the photo; a body that holds the bytes puts the real picture
there before it prints.

**While something else is on.** The first row shows a small player: play or pause, next, and the title, which
leads to the player. On a watch the player is play, pause and next.

## What people say

In English, Arabic, German, French and Spanish (`tools/said.py`, the rows `media.…`):

| Sentence | What happens |
| --- | --- |
| "take a photo" | the camera of the device, into Heme (power 33554432); on a body that can't, the camera app as before |
| "add a picture", "add music" | the system's own chooser, which gives Heme only what the person picks, so no permission is needed |
| "my photos", "the photo of Lina" | the photos in full, or that one |
| "this is Lina at the lake", "call this photo …" | names the photo that is open or was added a moment ago |
| "a picture frame", "a music player" | a thing on the glass |
| "put this photo on a page" | a page with it |
| "delete this photo", "delete the photo of Lina", "delete the song …" | as above, with undo. When several fit, they are shown and nothing is deleted |
| "play my music", "play Fairuz" | plays; "Fairuz" is looked for in titles, artists, albums and stations |
| "pause", "go on", "next", "the song before", "louder", "quieter", "stop the music" | while something plays |
| "stop in 20 minutes" | the body stops it then, also with the screen off |
| "add the station NAME https://…" | a draft that says which host it reaches; keeping it by hand is the yes |
| "how much room do my photos take" | |

"Play chess", "play snake", "a picture of a cat", "next" and "pause" while nothing plays stay what they were: a
sentence is about media only when it is one of the fixed ones or names something of the person's that is there.

## Sound that goes on

The kernel has no clock of its own, so it doesn't play: it gives the body a list, and the body goes through it,
also while the screen is off and the kernel sleeps. The body tells what happened, and the kernel works out the
place in a song from the time of its ticks.

- **Android:** a media session and a service in the foreground with the system's own notice. Its buttons are on
  the lock screen, a headset, a watch and a car. Pulling the headphones out pauses. Another app's sound or a phone
  call makes it wait or go quiet, as that app asks.
- **A browser:** an `<audio>` element and Media Session, so the keys of a keyboard and the lock screen of a phone
  work. A browser may stop a page in the background; then it goes on when the page is opened. A browser lets sound
  begin only after a press on the page, and Heme says so.
- **Quiet for Heme.** While Heme speaks or something rings, the music is low. While Heme listens or a call is on,
  it waits, and goes on after.
- **Power.** Nothing decodes or wakes while nothing plays: no timer, no player, no session, no service. A frame
  changes its picture by the minute, like a clock.

## The border

Power bits: 16777216, the body keeps photos and sound and plays them; 33554432, it can take a photo into Heme.
Tick bit 65536: an order waits.

`heme_media_out(h, out)`: the next order, a line, until 0. For `list` more lines follow, for `put` bytes.

| Order | |
| --- | --- |
| `choose photo`, `choose sound`, `camera` | open the system's chooser or camera. Only after the person here asked |
| `list`, then a line `ITEM<TAB>TITLE<TAB>ARTIST` each | what to play, in order. ITEM is a song's ID or an https address |
| `play N MS` | play the Nth of the list (0 first) from that place, and go on through the list |
| `pause`, `stop` | `stop` also lets go of everything that plays sound |
| `loud P` | 0 to 100 |
| `hush 0\|1\|2` | 0 as loud as set, 1 low (Heme speaks, something rings), 2 waiting (Heme listens, a call) |
| `sleep MS` | stop after that long; 0 takes it back |
| `drop ID` | remove these bytes for good |
| `read ASK ID AT N` | answer `piece ASK` with up to N bytes from AT |
| `put HASH AT TOTAL KIND` + bytes | a piece from another device. After the last one the hash is checked, and `have` or `bad` is told |

`heme_media_in(h, bytes)`: what the body tells, lines.

| Line | |
| --- | --- |
| `holds`, then `have ID SIZE` each | at the start: everything that is here. Later one `have` when something came |
| `photo HASH SIZE KIND WIDE HIGH PW PH DOTS` | a photo was made anew and kept. DOTS: PW by PH dots, three bytes each, as base64 |
| `sound HASH SIZE KIND MS<TAB>TITLE<TAB>ARTIST<TAB>ALBUM` | a sound file was kept |
| `not large\|strange\|full\|none` | why nothing was kept; `none`: the chooser was closed |
| `at N MS playing\|paused\|ended\|failed` | what plays now. Told when it changes, not every second |
| `key play\|pause\|toggle\|next\|back\|stop` | a button outside of Heme, for a body that leaves the deed to the kernel |
| `piece ASK` + bytes | the answer to `read`; no bytes when it can't |
| `bad HASH` | what came in pieces didn't have that hash and was thrown away |

Neither a photo nor a sound is taken when the kernel didn't order `choose` or `camera` shortly before.

`heme_pictures(h, out)`: a line `ID X Y W H WIDE HIGH CX CY CW CH RIM` for each photo on the screen that nothing
covers: its place in cells, the dots of the real picture (laid into that place whole and in the middle), the part
of the place that is to be seen, and 1 when the keys stand on it and a rim two dots wide stays free.

## Not yet

- The Linux, Windows and Apple bodies, the terminal and a computer that runs only Heme say: "This device can't keep
  photos or play sound inside Heme yet. Heme in a browser or on an Android phone can." They show the small
  pictures and the lists, and steer what plays on a device of the circle that can.
- Films and videos. Albums and folders. Changing a picture (cutting, turning). Words inside a picture.
- Titles in a browser are read from MP3 files (ID3v2.3 and 2.4); other files are called by their file's name.
  Android reads whatever its own reader reads.
- Fetching a song to a second device has no button yet; a photo has one.
- The words on Android's lock-screen buttons are English.
- Sharing a photo with another person, bytes in the card's copy, and taking the history of a deleted photo out of
  the ledger.
