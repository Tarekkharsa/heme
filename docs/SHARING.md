# Sharing

Two things are called sharing here. [Lending](#what-one-device-can-lend-another) is between the devices of one person. [A shared thing](#one-thing-shared-with-another-person)
is between two people, and is the only way anything leaves a circle.

# What one device can lend another

A research note from December 2026: which parts of its hardware a device can honestly lend another one today, how, and what each system forbids.
"Heme" says what is there already. Links lead to the source of each claim. Apple's forum answers were read only as excerpts.

## In short

- **A computer can lend almost anything. A phone lends what its owner allows each time, and an iPhone lends little.**
- **No ordinary app can switch on a phone's hotspot.** From the phone, the person does it by hand. From a Linux computer, Heme can: `share_internet`.
- **No ordinary app can send a whole phone's traffic elsewhere** without the system's own VPN permission.
- **Next, in this order:** the computer's screen on the phone, the phone's camera and microphone for the computer, the phone's position for the computer.

## Part by part

| Part | From a computer | From an Android phone | From an iPhone | Heme |
| --- | --- | --- | --- | --- |
| Internet | A hotspot through NetworkManager | The person switches the hotspot on. An app cannot | The same | `share_internet` on Linux. A lender also fetches web pages for devices that cannot |
| Screen | The desktop's portal, after a yes | A yes before every session | The person starts it from the system's own button | One picture for a question: `look_at_screen` |
| Camera | Any program that may use it | As a USB webcam on some phones, or through an app or web page | To a Mac only, or through an app or web page | No |
| Microphone | The same | An app or web page, after a yes | The same | Yes: words spoken into a phone are written down by a computer |
| Speaker | Easy | Easy | Easy, after a touch | Yes: a computer makes the voice, the phone plays it |
| Keyboard | Easy | An app can be a Bluetooth keyboard | An app cannot | Yes: keys steer another Heme device, hands type into a normal computer |
| Storage | Easy | Files the person picks | Files the person picks | Yes: the circle's files, and the shelves of allowed computers |
| Processor | Easy | Only while the system lets the app run | Hardly in the background | Only for single jobs: speech, widgets, helpers |
| AI model | Easy | Small ones | Small ones | Yes: a device with a model answers for the others |
| Position | Mostly a guess from Wi-Fi | Good, after a yes | Good, after a yes | No |
| Battery | By cable | By cable, on many phones | By cable, small devices | Only watched: `hardware`, `power_mode` |

## Internet

- **Android.** The call that starts tethering, [TetheringManager](https://developer.android.com/reference/android/net/TetheringManager), became public in Android 16, but not for everybody.
  [The service behind it](https://android.googlesource.com/platform/packages/modules/Connectivity/+/refs/heads/main/Tethering/src/com/android/networkstack/tethering/TetheringService.java)
  lets in only apps of the system, of the carrier, or of a company that owns the phone, and its comments say that it wants to keep other apps out. What an ordinary app can open is a
  [local-only hotspot](https://developer.android.com/develop/connectivity/wifi/localonlyhotspot), which has no internet.
- **iOS.** Apple's engineers say that no app can switch on Personal Hotspot, or ask whether it is on ([one](https://developer.apple.com/forums/thread/113933), [two](https://developer.apple.com/forums/thread/749966), [three](https://developer.apple.com/forums/thread/802003)).
- **All of a phone's traffic** goes elsewhere only through a VPN. Android asks the person in [a dialog of its own](https://developer.android.com/develop/connectivity/vpn), and only one VPN can be on at a time.
  iOS needs [a packet tunnel with an entitlement from Apple](https://developer.apple.com/documentation/networkextension/nepackettunnelprovider). A web page cannot do either.
- **Linux.** NetworkManager opens a hotspot for the person at the computer without root. One interface is either in a network or a hotspot, so a computer that is online over its only Wi-Fi interface has nothing left to share.
  [Its D-Bus interface](https://networkmanager.dev/docs/api/latest/gdbus-org.freedesktop.NetworkManager.html) lets the hotspot end together with the program that opened it, and Heme uses that.

## Screen

- **Android** asks [before every session](https://developer.android.com/media/grow/media-projection). Sound of other apps needs [the same yes and the microphone permission](https://developer.android.com/media/platform/av-capture), and those apps can say no.
- **iOS** shows the whole screen only through an extension that the person starts from [the system's own button](https://developer.apple.com/documentation/replaykit/rpsystembroadcastpickerview). Developers report [a limit of 50 MB](https://developer.apple.com/forums/thread/651367) for it.
- **In a browser** [getDisplayMedia](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getDisplayMedia) works on computers, and [not in Safari on iOS](https://caniuse.com/mdn-api_mediadevices_getdisplaymedia).
- **Linux on Wayland** gives a program the screen through the desktop portal after a yes. The same portal session can press keys, which Heme's typing uses already.

## Camera and microphone

- **Android 14 and later** can be [a normal USB webcam](https://source.android.com/docs/core/camera/webcam), also for Linux, when the maker of the phone turned that on. The person picks it in the USB settings.
- **An iPhone** is a camera [for a Mac](https://support.apple.com/102546) and for no other computer without an extra app.
- **A web page** gets both after a yes, but [only over HTTPS or on the same device](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia). A Heme page from `http://192.168…` gets neither. The Android app does not have that limit.
- **On the computer's side** PipeWire can offer [a virtual camera](https://ideasonboard.com/news/pipewire-is-the-new-v4l2loopback) without a kernel module. It works in Firefox; for Chrome we found nothing sure.

## Keyboard

- An Android app can be [a Bluetooth keyboard or mouse](https://developer.android.com/reference/android/bluetooth/BluetoothHidDevice) for a computer that has no Heme at all.
- An iOS app [may not](https://developer.apple.com/forums/thread/733916).

## Position

- Programs on Linux ask GeoClue, which reads positions [from the local network](https://evertpot.com/broadcasting-gps-on-local-network/) when a device announces them there ([more](https://hackaday.com/2026/05/08/broadcasting-gps-on-the-local-network-to-help-geoclue-find-you/)). That is plain text for everybody in the network, so Heme would send it through the circle and hand it over only on the computer itself.
- A web page needs [HTTPS and a yes](https://developer.mozilla.org/en-US/docs/Web/API/Geolocation_API).

## Battery

Energy goes only through a cable. USB-C lets two devices agree on who gives, and Linux shows it as [`power_role`](https://www.kernel.org/doc/Documentation/ABI/testing/sysfs-class-typec); changing it needs root.
What Heme can do is spend less: let the device on a cable do the work of the one on a battery. `hardware` tells which one that is.

## Worth building next

1. **The computer's screen on the phone, to look at and touch.** One yes on the desktop's portal, then pictures through the circle and touches back through hands. It is the most useful one, because it covers everything no action exists for.
   Hard: pictures that are small and fast enough, and a clear sign on the computer while somebody watches.
2. **The phone's camera and microphone for the computer.** Every phone has a better camera than a laptop. It needs the Android app, or HTTPS in the browser, and a virtual camera in PipeWire.
   Hard: delay, and that not every program sees such a camera.
3. **The phone's position for the computer.** Small: a few bytes a minute, after a yes on the phone, handed to GeoClue on the computer. Maps, weather and the time zone then fit.

Not worth it now: a hotspot from the phone (forbidden), a whole phone's traffic over another device (a VPN app of its own, with all its duties), and lending the processor for anything (single jobs, as now, are easier to make safe).

# One thing, shared with another person

A circle is the devices of one person. "Share my shopping list with Anna" lets one widget, and only that, live in two circles at once. The code is `core/share*.blood`;
the circle's own code (`core/link*.blood`) does the sealing and the merging, and `docs/CIRCLE.md` says what that is worth.

Medicine times and routines are never shared whole: "share my medicine with Sara" becomes letting Sara see only what is ticked (`docs/CARE.md`), which
stops without writing `end`.

## What the two people see

- **"Share my shopping list with Anna"** shows a link and its picture to scan, like an invitation. It is the key to that one thing: whoever opens it can take part.
  Give it to Anna and nobody else. The first time, Heme asks what the person is called, since Anna reads that name; without one she reads the name of the device.
- **Anna opens it** on any of her devices, in her own circle or in none (it then starts one, of this one device). A card says who shares what and what the
  thing may do there. One touch puts it on her page. Until that touch nothing is written, run or shown. A device in no circle has
  to call the place of the link to see what it is; after a no it stops calling and forgets the place.
- **Both change the same list.** A change is on the other's screen within a second or two. Changes made apart are merged when the two meet again: a list keeps
  what both added and loses what either took out, a tick made by either stays; of a single value that both changed, the later one counts.
- **Each person's other devices have it too**, because the widget and what it holds are files of their circle. They tell each other what is shared, sealed like
  everything in a circle, and each then comes to the shared room by itself: no device has to be on for another one's changes to get across.
- **"Who sees this"** names who a thing is shared with and which of their devices have come for it. A shared widget wears a small sign.
- **"Stop sharing the shopping list"**, by either of them, ends it for both. Each keeps the thing as it was at that moment, and it goes on working alone.
- **A change to the widget itself** is never taken by itself. Whoever changes how theirs works thereby suggests it: it appears on the other side as a card that
  one touch accepts, with what it would newly be allowed. A no is remembered, and each goes on with their own.
- **By touch and by keys** it is the last word in a widget's menu and in the row of words under the screen: "share it", or "who sees it" once it is shared. A
  touch on the sign asks the same. With nobody named, the other person is "somebody" until they take it.

The sentences are understood in English, German, French, Spanish and Arabic (`core/share_words.blood`). The cards answer in English, like every card so far.

## Rooms

A body holds one connection to a hub, and until now that meant one room. A shared thing needs a room that both circles can reach, so **a connection can now be
in several rooms** (`hub/`, and `tools/fake_hub.mjs` for tests). No body changes: it passes frames as before, and the kernel does the rest.

After the first frame, a client may send frames that begin with `HEME2` and one more byte:

| From the client | Meaning |
| --- | --- |
| `HEME2+` room | be in this room too. The hub answers `HEME2=` room, or `HEME2!` room when that is one too many (32) |
| `HEME2-` room | no longer |
| `HEME2>` room frame | pass `frame` to everyone else in that room |

A client that is in a room this way gets its frames as `HEME2<` room frame. Frames without `HEME2` go to and come from the first room, as ever.
The hub stays blind: a room is 32 bytes that mean nothing to it, and every frame is sealed with a key it never sees.

- **An old hub** passes `HEME2+` on to the circle like any frame, where it is ignored, and never answers `HEME2=`. After six seconds the kernel says that this
  meeting place is too old to share with other people, and tries again at the next connection. The circle itself works as before.
- **An old kernel** reads a share link as a damaged invitation and says so. It can't mistake it for a circle: the code has another length and another check.
- **The hub on Cloudflare (`hub-cloud/`) is such an old hub for now.** There a room is an object of its own, and a connection ends in the object of its first
  room. Being in a second room means one object passing frames to another, with limits of its own against misuse. That is not built, so circles that meet
  there get the sentence above.
- **Both circles must meet at the same hub**, since a body dials one. A device whose circle meets somewhere else says that, and takes nothing.
- A device holds at most 32 shared things, the ended ones of the last thirty days included, and a hub lets a connection into 32 rooms beside its own.

## Keys

Nothing here is new cryptography, and none of it is audited: see the warning in `docs/CIRCLE.md`.

- Each shared thing has a secret of its own, 32 random bytes, made on the device where sharing was asked for. It has nothing to do with either circle's secret.
- The link is `http://HOST:PORT/#share-CODE`: the secret and three check bytes in the letters of an invitation, 61 letters with the word in front.
- `ring = HKDF-Extract("heme share", secret)`. From it come the thing's name among a person's own devices (`HKDF-Expand(ring, "heme share 1 id")`, 8 bytes) and the
  secret of a small circle of its own (`"heme share 1 link"`). That circle is a `Link` like the large one: its own room name, session keys, proof of freshness and
  file versions. So a frame for one shared thing can't be opened, replayed or answered in another, or in either circle.
- A device takes a new id for each shared thing, so nothing ties its ids together except the connection they arrive on.

## What travels

The small circle is **narrow**. It knows four files and no others, and understands no questions and no keys:

| File | Holds |
| --- | --- |
| `source` | the widget's text |
| `state` | what it remembers |
| `about` | its name, and what the two call each other. Written by the one who shares; the one who takes it adds their name |
| `end` | exists once somebody stopped it |

- A listing or a piece for any other path is dropped before anything is looked up. Borrowing the net, a model, ears, a voice or hands, a shelf, a browser and
  steering are questions and keys, and a narrow circle throws those away unread. There is no way to name a file, a device or a deed of either circle through it.
- The four files live in a small store beside the real one. `state` is copied to and from the widget's own file. `source` is only ever *compared* with it.
- The names differ: Anna may have a shopping list already, and hers gets another name.
- None of the four may be larger than a widget's state (64 KB), whatever a device in the room says there is.

### Two ways to the same file

A person's devices now get what a shared widget holds twice: through their circle, as ever, and through the thing's room. The two don't decide alike. The
circle merges two changes made apart too (CIRCLE.md, "What widgets keep"), but from what one person's devices knew, which can be another base than the
room's. So a device tells apart what it sees in the widget's file:

- **Written here** (typed, ticked, changed by an agent): it goes to the room at once, merged with what the room has if that changed too.
- **Brought by the circle, and the room held exactly that before**: an old text coming round again. The room's is put back, and nothing is sent.
- **Brought by the circle, and new**: another device of this person changed it and is saying so in the room itself. This one waits. If the room hasn't got it
  after two and a half seconds, that device can't say it (it runs a Heme from before sharing) or the room is behind, and this one says it for it. Nobody
  knows what such a text grew from as far as the room is concerned: the person's devices may have agreed on a list without the salt while the other person
  was away, and the other person took nothing out. So it only adds to what the room has. The price: something taken out on a device that can't say so in the room comes back once.

A device that only heard of a shared thing from its siblings sends nothing of its own until it has agreed once with a device in the room. Then it merges what
was changed on it meanwhile, starting from what it held when it heard.

### Merging

A device remembers which state it last agreed on with each of the others. Two states made apart grew from the newest of these that both sides knew, and
`share_merge` starts from that one. It must not be simply the last agreement: one person's two devices agree with each other while the other person is away,
and what was added there would then look like something the other took out. When no such state is known, the merge only adds.

`share_merge` takes that state and the two that grew from it, and is the very merge of a person's own devices (`state_merge` in `core/merge.blood`,
described in CIRCLE.md): value by value, what only one side changed is kept. A list that both changed keeps what either added and loses what either took
out, unless the other side changed that line: a tick made anywhere survives. A line that both changed (the same medicine ticked by both, an appointment both
moved) is one line, put together field by field. Of anything else that both changed, the one the room chose counts, which is the later clock. A value that one side doesn't have was not taken away, because the two may run
different texts of the widget. A widget marks each value with a hash of its first value, and starts a value again when that differs: two who run different
texts that begin a value differently will each see their own beginning until one takes the other's change.

Messages are such a thing: `docs/LETTERS.md`.

## A thing from somebody else

- **It runs only after a yes at the device**, by its own keys, mouse or screen: not by keys that arrive by steering, words, a voice or an agent.
- **It may ask for less than a widget of your own.** A widget that reads or writes files, talks to an agent, uses a plugin or runs an engine can't be shared and can't
  be taken, and a change that adds one of those is refused. What it remembers goes to the other person, so reading a file would be sending it. The net is allowed,
  named on the card, because it is the widget's own business and not a way into the circle. A host that means another machine in every home (`localhost`, a
  bare name, an address in numbers, `.local`, `.lan`) is refused: such a widget could read the router there and hand it back. A public name that leads
  to an address at home isn't noticed by the kernel, and the bodies don't check it.
- **A changed source needs a new yes there.** Until then each side runs the text it agreed to, on the same state.
- **What it holds is text from outside**, on both sides and always, also after sharing ended: it is left out of what a model is told, and an agent that has read it must ask for everything.
- **Names are claims.** "Tarek" on the card is what the link's holder wrote. The link is the proof, so it matters who handed it over.

## Stopping

Stopping writes `end`, which every device of both people takes as the last word: from then on it copies nothing in either direction. For thirty days the
devices stay in the room, only to tell `end` to latecomers, and then forget the key. At a hub with a letterbox `end` lies there too, alone (below). Taking the widget away is stopping too, and empties nothing on the
other side. A person's other devices also hear of the end through their circle.

What stopping can't undo, and the screen says so:

- The other person keeps the thing as it was, with everything that was ever in it.
- Whoever has the link can go on using it with others who have it. Nothing of yours gets there any more.
- Devices that have not heard of the end yet go on among themselves until they do. One that stays away for more than thirty days never hears of it, and
  tells its person's other devices that the thing is shared. Nothing crosses to the other person unless a device of theirs did the same.
- To share the same thing again you make a new link. The old one opens nothing, and says so.

## The letterbox

Two people's devices are seldom on at the same moment. So the hub keeps, for each shared thing, what its devices last put there, sealed, and a device
that comes later takes it. The code is `core/share_box.blood` and `hub/letterbox.blood`. Nothing here is audited either.

**What it rests on:** a shared thing is four small files that are merged, each with a version that says what it was made knowing. So no queue is needed:
one sealed box for each file, the newest, and an older one is simply behind. **The other way, weighed:** a queue of sealed messages for each device, as a
messenger's server keeps. It needs a key of its own for every device that the others know, an order, and room per device that a stranger could fill; and
the same state would travel in two forms. Not taken (see "Better" at the end of this section).

### Keys

All of them come from the thing's secret, so whoever holds the link holds them, and the hub holds none.

| Key | From `ring` with | Used for |
| --- | --- | --- |
| the place's key, Ed25519 | `"heme share 1 box post"` as its seed | The place is `SHA-256("heme box place" + public key)`. A connection is let at a place when it signs the hub's number for this connection with it. The hub sees the public key, which opens nothing |
| the number key | `"heme share 1 box number"` | `number = HMAC-SHA256(format, slot, padded content)`, 32 bytes in the box's head |
| the seal key | `"heme share 1 box seal"` | the key of one box is `HKDF-Expand(seal key, "heme box 1 lock " + head)`; ChaCha20-Poly1305 with the head as associated data |

A box is: format (1), slot (0 `about`, 1 `end`, 2 `source`, 3 `state`), the number, then sealed: a length, the file's version exactly as it travels in the
room (who made it, what it knew, its hash) and its text, filled with zeros to a multiple of 512. It is 562 to 66,098 bytes. It opens only when the seal
opens, the number is the HMAC of what came out, the slot is the head's, the file is that slot's, and the text has the version's hash.

**No nonce can repeat, because there is none.** The key of a box is made from everything in the box (a synthetic IV). No device counts or draws anything
for it, so a restart, a copy brought back, two devices from one save or a bad random source change nothing: two boxes have one key only when they are the
same box. The price is that the same file and version give the same box on every device. The hub sees that two devices put the same thing, which it
could tell anyway, and devices use it: a box is known by its hash without being fetched. Version numbers are the other thing that must not repeat: a
device that takes a box moves its clock above every number the box knows, its own earlier ones too, so one brought back from an old copy numbers on above them.

### Frames

On the connection a device has anyway, frames that begin with `HEME4` are for the hub. A device asks only when it holds a shared thing at that hub.

| Device says | Hub answers |
| --- | --- |
| `HEME4?` | `HEME4=` a number for this connection (16 bytes), the largest box (u32), the days it keeps one (u32); `HEME4!` when it has no letterbox |
| `HEME4W` place, public key, signature over `"heme box 1 watch"`, place, the number | `HEME4w` place, 0 and what lies there (four times: SHA-256, size, day; zeros for none), or why not. From then on `HEME4*` place and the same list whenever another connection changes a box |
| `HEME4P` place, slot, size, SHA-256 of the box, SHA-256 of the box it takes the place of (left out for none) | `HEME4p` place, slot, 0 go on, or why not, and what lies there. `HEME4k` at once when that very box lies there already: it then stays for its days again |
| `HEME4+` place, slot, offset, up to 48,000 bytes | after the last piece `HEME4k` place, slot, 0 kept or why not, and what lies there |
| `HEME4G` place, slot, offset | `HEME4<` place, slot, offset, up to 48,000 bytes |
| `HEME4D` place, which slots (a bit each) | `HEME4d` place, 0, what lies there |
| `HEME4-` place | nothing: this connection is no longer told about it |

Why not: 1 too large, 2 full, 3 too often, 4 wrong key, 5 another box lies there than the one named, 6 not whole, 7 not written, 8 too many at once,
9 this connection hasn't shown the key. **A box only takes the place of the one it names.** A device that hasn't seen what another one put gets 5,
fetches that box, merges, and puts the result. So no change is written over unseen.

What comes out of a box goes the way a version from a device in the room goes (`Link.settle`): a newer one that knew ours takes its place, an older
one is dropped, and one made apart is merged value by value from the newest state both knew ("Merging" above). The letterbox counts as a device for that:
the state a device and the letterbox both held is remembered as agreed on.

### What the hub learns

Which connections show the key of one place, so which circles share something (it knew that from the rooms); when each comes and goes; when a box
changes, which of the four it is, and its size to the next 512 bytes. From that it can guess that somebody wrote. It never learns what a thing is, a name,
a word, or who of the two wrote: every device puts the same kind of box. It can't tie a place to a room except by the connection both are asked on.

### A hub that means harm

| It | What comes of it |
| --- | --- |
| drops a box, or says "kept" and keeps nothing | The device that was away doesn't get it until one of each side is on at once, as before the letterbox. The writer can't see this: "in the letterbox" is the hub's word, and that is why it never counts as arrived |
| holds back: shows an old list, or tells nobody | The same, for as long as it does. Nothing is lost: every device keeps what it has until a newer version covers it |
| puts an old box back | A device that holds something newer sees that its version knew the old one, drops it, and puts its own again. A device that never held anything newer (a new one, or one from an old copy) takes the old state for the present one, which is as much as a hub that drops everything would leave it with; it takes the newer one whenever it meets it, and what it changed meanwhile is merged as made apart |
| the same, to bring something back | No box can take a file away, so `end` once seen stays; a thing that ended is never taken up again by a device that saw its end, and a person's other devices hear of the end in their own circle. Who is blocked is a file of the person's own circle, where no box reaches |
| gives answers in another order, or twice | Every answer is held against what was asked (place, slot, offset, size), and a box counts only when its SHA-256 is the listed one and it opens. The order of boxes means nothing; versions do |
| hands over the box of another room, or of another file | Another room's box doesn't open: other keys. Another file's doesn't either: slot is in the number and in the head. Such a box is fetched once, never again, and written over with the next change |
| makes one up | It can't: it has no key |
| says no, or "full" | The message waits on the device, and the words say so |

Somebody at the hub's address who is **not** the hub can read no list and no box and put nothing without the key of the place; eight wrong signatures end the connection.

### Somebody who gets the link or a device later

They hold the keys. They can read what lies there now (the newest state: for a conversation the last 12 messages and the marks; `about`; `source`), put
boxes (as they could write in the room) and empty the place. Earlier states are gone from an honest hub, which keeps one box for a file. A hub or a
listener that kept old boxes or old frames can open all of them with the link, for ever: neither rooms nor boxes have keys that move forward. After a
thing ended only `end` lies there, as far as the hub obeys.

### Limits, since anybody can reach a hub

| What | Limit | At the limit |
| --- | --- | --- |
| One box | 73,728 bytes | 1: the device keeps the change and says the letterbox is full |
| One room, four boxes | 131,072 bytes | 1 |
| Rooms | `--letters-most`, 256 unless said | 2 for a new room; rooms that are there go on |
| All rooms together | 65,536 bytes for each room allowed (16 MiB) | 2: nothing may grow |
| How long a box waits | 60 days after it was last put. A device that is there puts it again every week, without sending it | it is removed; the next device that holds the file puts it again |
| Boxes put at one place | 30 at once, then one every 2 seconds | 3: the device tries again half a minute later |
| New places | 64 at once, then one a minute, for the whole hub; for one address 32 at once, then one every half hour | 3 |
| Boxes arriving at once | 16 for the hub, one for a connection, each within a minute | 8, or the box is dropped |
| Places one connection watches | 32 | 8 |
| Wrong signatures | 8 | the connection ends |

Whoever fills the hub with rooms of their own keeps new rooms out and old ones from growing, until their boxes are 60 days old. Nothing that people
wrote is lost by that: it waits on their devices and crosses when both are there, as on a hub without a letterbox. `--letters DIR` says where the boxes
are (one file for a room), `--letters none` keeps none; without either it is `heme-hub/letters` beside the copies.

### Old and new

- **A hub from before** passes `HEME4?` into the circle's room, where every kernel drops it, and never answers. After six seconds the device goes on as
  before the letterbox, and asks again at the next connection. It sends nothing else about boxes.
- **A Heme from before** never asks, so a new hub does nothing for it. It still gets everything from a newer Heme in the room, which puts the boxes for both.
  What it writes reaches a newer device that is in use at once, and one that waits at the letterbox within five minutes (`letterbox: a Heme that knows no
  letterbox…`). What a device knows of the letterbox is saved behind the shared things, where an older Heme stops reading.
- **The hub on Cloudflare** answers `HEME4!`. It has no shared rooms yet either. A letterbox there would take: an object for each place with its four boxes in
  its own SQLite storage (a box is far below the largest value, and that storage is in the free plan), its one alarm for the 60 days, and the signature
  checked with the platform's Ed25519; the number of a connection in the socket's attachment, which outlives hibernation; the same passing from one object to
  another that rooms need, so that `HEME4*` reaches a connection that ends in another object; and one more object, or the platform's own rate limits, for
  what counts for the whole hub. How one object calls another, and what that costs, we did not read up on.
- **The container in `hub-cloud/own`** has no folder for it and keeps none until it is started with `--letters` and a volume.

### What the person is told

| Words | Said when |
| --- | --- |
| waiting | none of the below. Also at a hub without a letterbox while the other side is away: a hub that keeps nothing was handed nothing |
| in the letterbox | the hub's last word was that the box with this message lies there |
| sent | a device that is not this person's own was here, proved it holds the key, and holds this state |
| arrived, read | a device of the other person wrote so into the shared state. Never from the hub |

Under the conversation, while something written here has not arrived: "It waits in the letterbox, locked, until one of Anna's devices comes. This
device needn't stay on." The fact comes first, since a phone shows one line of it. Once everything arrived it says nothing: with a letterbox the other
side's devices come and go by themselves. With a full letterbox it says that, and that both must be on at once. All in five languages
(`letters.fate.5`, `letters.wait.box`, `letters.link.box`, `letters.box.full`).

### Waiting made cheap

A device that nobody has touched for 20 seconds, and whose every file of a thing lies in the letterbox, leaves that thing's room. It then says no hello
there, and the hub tells it when a box changes. It comes back into the room when it is used, when the letterbox is full or refuses, and every five
minutes for twenty seconds, since a Heme from before the letterbox says what it has only in the room. So two phones that lie on tables exchange a
message through the letterbox with no hello in between (`letterbox: a device nobody uses waits at the letterbox…`).

Not built, and what it would need: the circle's own room still has its hello every 3 to 12 seconds, so a waiting phone still wakes for that. `Keep.java`
would need (1) a kernel that, while closed and with nothing to say to the circle, tells the body "only wake me for a frame", (2) the socket's own
keep-alive every few minutes in place of the kernel's tick, and (3) a hub that pings so seldom. The circle's hello is the circle's business and is left alone here.

### Leaving, blocking, stopping

- **Stopping, leaving, deleting** write `end` as before. The device then puts `end` into the letterbox and asks the hub to empty the other three boxes.
  Whoever comes later reads the end and nothing else. It does not depend on the hub: a device that saw `end` takes nothing more.
- **Blocking** asks the hub to empty the state's box once, and this device doesn't put that state back as it is. The others' devices put theirs again when
  they come, since it is their conversation too. What hides a blocked person's words is the list in the person's own circle.
- A thing that is forgotten on a device (thirty days after it ended) is no longer watched from there.

### Not reached

- **A person's second device** hears of a new shared thing from the first one in their own circle, and the circle has no letterbox: the two must be on
  together once. After that each gets everything from the letterbox by itself.
- **No key moves forward**, and nobody signs as themselves: whoever has the link reads and writes, as in the room.
- A thing whose every device forgot it leaves boxes behind until they are 60 days old.

### What we looked up (24 December 2026), and what we took

- **RFC 9750**, the architecture of MLS (April 2025): its delivery service is not trusted with content, may reorder, show different members different
  things, or refuse; nobody but the service should be able to deny service cheaply; padding is the application's. Taken: the list of what the hub may do
  above, the key that a place needs, the limits, and the padding.
- **RFC 9771** (May 2025) on what AEADs promise: ChaCha20-Poly1305 does not resist a repeated nonce, and the SIV construction is the general way to get
  that. **RFC 8452** makes a key for each nonce and, with a repeated one, only shows whether two messages were equal. Taken: the number and the key of a box.
- **RFC 8937**: mix a long-term key into what is drawn at random. Heme's draws already do; the boxes need no draw at all.
- **Signal**: its server queues sealed messages for devices that are away, must know where to deliver, and lets a sender in with a token that proves the
  right to send without saying who it is (sealed sender); a server that means harm can make communication fail (PQXDH). Taken: the signature that lets a
  device at a place without saying which device it is. Not taken: the queue, for the reason at the top.
- **Cloudflare's Durable Objects** pages, for the paragraph above.

**Better, and larger than this:** give every device of a shared thing a key pair of its own, told to the others inside the sealed `about`. Then a box can
be sealed for each receiving device (HPKE, as the circle's new lock does for its notes), with a sender's key that moves forward at every box. That gives
what is missing here: old boxes that a later holder of the link can't open, messages signed by their writer, and one person put out of a group without
ending it. It needs the device keys and the signed list that the circle is getting, in the small circle of a shared thing too.

## Who can do what

**Somebody who has the link**, whether the one it was meant for or not, before it is stopped:
- can read and change what the thing holds, and offer a change of the widget, which needs a yes. That is all of it: the two circles' secrets, files, devices and
  deeds are not reachable, because the small circle has no message that names them.
- sees the devices that come for it: their names for this thing, when they are there, and how often it changes.
- can fill the state up to its limit (64 KB), ring you if the widget rings, and write text meant to fool a reader or a model. It is shown as data and marked as from outside.
- can't make the thing do more than its card said, on a device that didn't say yes.

**One of the two people** can do all of that, and stop it. Neither can prove to a third who wrote what: both hold the same key.

**The hub** learns one more thing than before: which connections are in a shared room together, so which circles share something, how often and how much. It still reads nothing.
With a letterbox it also keeps four sealed boxes for the room; what it learns from them, and what it can do with them, is in "The letterbox".

**Not covered:** a person who took the thing and is then put out of it keeps the key. Stopping ends it for everybody, and sharing again with the others makes a new link.
Somebody who gets a device gets its shared things with it. A link is for two people in what the screen says ("with Anna"), but nothing counts who opened it:
three who have it all take part, and "who sees this" lists every device that came. Which of them are the
person's own is known from their own circle, not from what a device says of itself in the room.

## Tests

- `core/share_tests.blood`: two circles of two devices and a fifth device in none, through a hub model with several rooms. Taking, both directions, the other
  devices, changes made apart, stopping and leaving, who sees it, touch and keys, a watch, a changed widget and its yes, rights that are refused, an old hub, a
  restart, a room that is slower than the circle, and somebody who holds only the link and a whole (not narrow) link to go with it.
- `tools/share_test.py`: four real Hemes in two circles through the real hub, which is also stopped and started again in the middle.
- `hub/conn_tests.blood` and `tools/hub_test.mjs`: several rooms on one connection.
- `core/share_box_tests.blood`: the letterbox. Two and three people who are never there together, through a hub that loses, repeats, turns round and holds
  back its frames, puts old boxes back, starts again, and loses all it kept; devices that start again, one of them from an old copy; left, deleted and
  blocked; a hub from before and a full one; a device nobody uses; and the seal.
- `hub/letterbox_tests.blood` and `tools/hub_test.mjs`: the key, a box that takes the place only of the one it names, every limit, 60 days, a restart.
- `tools/letters_test.mjs`: Tom writes and closes his browser, then Anna opens hers and has it (`out/shots/letters-letterbox-*.png`).

