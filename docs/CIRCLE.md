# The circle: protocol and threat model

A circle is the devices of one person. They find each other through a hub and keep the same files. The hub
passes frames and can read none of them. The code is `core/link.blood` (sessions and presence),
`core/link_files.blood` (file sync), `core/link_wire.blood` (keys and bytes) and `core/keys_*.blood` (each device's own keys).

**There are two locks.** A circle made by a Heme of today has **its own keys**: each device has a key pair that never leaves it, a
signed list says who is in, and nobody comes in without a yes at a device inside. That is `docs/KEYS.md`, with what it is worth and
what not. A circle made before **shares one secret** among all its devices, and changes over by itself once its devices
understand (KEYS.md, "Moving from the old lock"). Things shared with other people (`docs/SHARING.md`) stay with one secret. This
file describes the shared secret first, and says where a circle with its own keys differs. Sessions, freshness, messages and files
are the same in both.

**The cryptography is not audited.** The construction below is ours, and Blood's `std.crypto` (SHA-256,
HMAC, HKDF, ChaCha20-Poly1305, X25519, Ed25519) says itself that it is not for production. Don't trust a circle with
something that must not leak.

## Secret and invitation

- The secret is 32 random bytes. In a circle that shares one secret, whoever has it is in the circle, until the others move on
  without them. In a circle with its own keys the 32 bytes of the invitation are a hash of a public key: they say which circle is
  meant and let a device **ask**. A device inside gives it a number, both then show the same six digits, and a person there
  says yes or no. With no device of the circle on there are no digits, and the one that waits says so.
- An invitation is `http://HOST:PORT/#CODE`. The code is the secret and three check bytes in Crockford's
  base32: 56 letters in groups of eight. Case, blanks, `-`, `_` and `.` don't matter, `O` reads as 0 and `I`, `L`
  as 1. A typo gets through once in 16 million. `heme://`, `https://` and `HOST:PORT CODE` work too.
- **A link moves nobody by itself.** Any page or message can open an address with somebody else's code. A device that is in another circle, or that holds
  something of its person, asks first. The question never takes the place of another one, no letter of a sentence being typed answers it, and a yes in
  its first 0.7 seconds doesn't count. An empty device joins at once (into a circle with its own keys: asks at once): look at whose
  circle it says it is in before you put something there.
- A browser doesn't send what follows `#`. It does keep it in its history, and a page served by a bad hub can read it.
- `root = HKDF-Extract("heme circle", secret)`. Every other value is `HKDF-Expand(root, "heme circle 1 " + label + more)`.
- The room name is the one with label `room`. The hub sees it and can't get back to the secret.

## Putting one device out

`circle without PHONE`, for one that was lost or sold. The others go on with a new secret (`core/link_move.blood`). What follows is
the circle that shares one secret. With its own keys the steps and the questions are the same, and what is handed over differs: a
new door, a new secret and a list without the one that goes, in a note for each device (KEYS.md, "Putting a device out").

- Every device has an X25519 key of its own, kept in its save, and shows the public half in its hellos. The others remember the first one
  they saw for an id and never believe a second.
- The person reads who comes along, who isn't here now and what it means, and says yes at that device. It draws a new secret and seals it for each of
  the others: ChaCha20-Poly1305 with a key from HKDF over two shared numbers, one from a number used once and one from both devices' own keys. The first
  keeps it from everybody who holds the circle's secret, the second says who wrote it.
- **Each device asks its own person** before it follows, and names who says so and who is to stay behind. Without that a stolen phone could take the
  others away. Keys that arrive by steering, words and agents can't say yes.
- Files, ids and what was allowed stay. The rights of the one put out end on each device that follows.
- A device that isn't here at that moment, or doesn't answer within 8 seconds, joins again with the new code. The code of the circle before is refused by every
  device that moved, so an old stick or link can't lead it back.
- What the lost device already has stays on it, and it can read what was sent before. A device it had slipped in under a new id
  would come along: look at the names on the card. With its own keys, what it holds opens nothing from before the circle's last
  daily step, nothing comes along that no person let in, and a device that the lost one let in is named in the question.
- *Make a new invitation* (the devices panel, or the card *somebody keeps knocking*; `circle renew`) goes the same way with nobody put out:
  every device stays, the code of before lets nobody in any more, and a device that was off is shown the new one.

## Frames

The first frame of a connection is `HEME1` + the room name. A frame that begins with `HEME4` is about the hub's letterbox for shared rooms
(`docs/SHARING.md`). A frame that begins with `HEME2` is about another room on the same connection, for one thing
shared with another person: `docs/SHARING.md`. Such a thing is a circle too, made by this very code with a key of its own, but a narrow one
(`Link.narrow`): it knows four files and drops every question and every key unread. Every other frame is:

| Bytes | Holds |
| --- | --- |
| 1 | format, 1 |
| 8 | device id |
| 16 | session salt |
| 8 | counter, from 1 |
| rest | sealed message, 16-byte tag at its end |

The key is the one with label `send` and `more` = id + salt. The nonce is the counter, and the 33 bytes of the head are
authenticated. Frames are at most 64 KB. Messages are sealed when they leave, so counters go out in order.

A circle with its own keys uses **format 2**: the same head and four more bytes, the step of the circle's secret, and inside the
seal the sender's signature after the message. **Format 3** is a frame of the door, sealed with a key that comes from the
invitation. Its second byte says which: 4 a device's promise (a hash of what it will say), 5 the circle's number for that promise,
signed by the door, 1 the device saying who it is, 2 the welcome for it, which is taken only by a device that asked and names
that asking, and 3 a notice for a device that still speaks format 1. A circle with its own keys reads no frame of format 1: it
only tells the sender, by that notice, that it has changed over. All of it is in KEYS.md, "Joining needs a yes".

### Why a nonce is never used twice

Counters start again with each session, so what matters is that no salt comes twice. A salt is drawn from a
pool that is replaced on every draw. The pool is stirred with 32 fresh random bytes at each start, with the boot count, and with
a one-way remainder of the pool of before.

- A crash or restart: nothing about the running session is saved, so it can't be continued. A new one has a new salt.
- A saved state put back, or copied to a second machine: the boot count and remainder repeat, the seed doesn't.
- A body whose randomness repeats: the boot count differs, as long as the state was saved.
- Only a repeated seed together with a repeated state repeats a salt. A body without true randomness must not call `heme_seed`.

## Fresh, not just genuine

A good tag proves that somebody with the secret once made a frame, not that they made it now. The hub can
keep frames for years. So:

1. **Proof.** A hello lists the salts of the sessions its sender hears, each with the clock that session last told.
   A session is believed only once one of its hellos named *our* salt, which is new for each connection. No
   recording from before can hold it.
2. **Floor.** Only frames with a higher counter than that proof count. Older ones may be from before we existed.
3. **Window.** Each session remembers its highest counter and the 64 below. A frame counts once.
4. **Addressed messages** (questions, answers, keys, requests for files) also hold the receiver's salt and its own clock said back. In
   another session they mean nothing. A key press older than 10 s and a question older than 15 s are dropped, so a hub that
   holds one back can't have it act later. Keys also have to come in order.
5. **One session per device.** A new session replaces the old one only if it heard our clock later, whatever the
   hub did to the order. A replaced session is never believed again. After 64 of those we take a new salt ourselves, which
   is cheaper than remembering them and makes them all worthless.
6. **Files** don't depend on any of this: an old version loses to a newer one whenever it comes.

Until a session is proven all it gets is a hello, at most five a second.

## Messages

| Kind | To | Holds |
| --- | --- | --- |
| 1 hello | all | clock, name, screen, powers, battery and strain, 16 file marks, own public key, then salt + clock of each session heard |
| 2 tell | one | a mask: list your versions in these sixteenths |
| 3 listing | all | paths with versions |
| 4 fetch | one | path, version, piece number, repeated |
| 5 piece | all | path, version, piece number, up to 48,000 bytes |
| 6 said | one | question (with the id of the wish it is for, see the log) or answer, id, status, kind, part `k` of `n`, text |
| 7 steer | one | key code, modifiers |
| 8 bye | all | nothing |
| 9 list | all | the signed list of devices (KEYS.md) |
| 10 keys | all | a device's signing key and its key for notes, signed; in a circle that shares one secret, before it changes over |
| 11 note | one | the circle's new secret and list, sealed for one device, when a circle changes over |
| 12 door | all | a promise from the door and the number this device gave it, so that the others can say where the yes is asked |

A Heme from before drops 9 to 12 unread.

"To one" is a rule the devices follow, not a wall: every member holds the same secret, so every member *could* read
and even forge everything in the circle. A sender's id is a label among friends and not a proof. With its own keys every member
can still read everything, but every frame is signed by its device: none can speak as another.

- A hello goes out every 3 s and when something about the device changes. Ten seconds without one is `Left`. A hello whose
  echo of our clock is over 20 s old doesn't count: it was held back.
- Two devices of one name: the lowest id keeps it, the others show `NAME-` and four digits of their id.
- A question's kind is a word of up to 16 bytes that the circle only passes on. Questions and answers can be 256 KB (longer
  answers are cut). They go to one peer in the order they were made. 64 may wait for an answer from one peer; a
  question that is not answered (40 s for `net`, 180 s for the rest) or can't be sent gets status 0. One that gets lost is not sent again.
- A device that proves itself with our own id is a copy of our saved state. Both take a new id. With its own keys one of the
  two stays who it is and the other becomes a new device (KEYS.md, "A copy").

## Files

Each path has a version: a **dot** (count, device), a hash of the text and its foreign flag, whether it is gone, the name of the
device, and up to 16 dots that it was made **knowing**, the newest one of each device.

- A change gets the count `max(highest count seen + 1, wall clock in ms)`. That is a Lamport counter that also follows the
  clock, so of two changes made apart the later one wins, and a device put back to an old state doesn't reuse counts.
- **The highest version wins on every device.** Count, then device, then hash decide. Order of arrival plays no part.
- If the winner was made knowing the loser, that is an update. If neither knew the other, it is a clash: whoever holds the losing
  text keeps it at `PATH.from-DEVICE` (a text `notes/NAME.txt` at `notes/NAME.from-DEVICE.txt`, so that it is one of the person's
  texts too) and gets a `Clash` event, which Heme says once, in plain words. The copy carries the loser's own version, so
  every device that does this makes the very same file, and a copy you threw away stays away. A path that would get too long
  goes to `lost/HASH`. What widgets keep (`state/`) is merged instead, below. For `glass/`, where widgets stand on one device's page,
  the winner is enough: two layouts put together could put two widgets on one place.
- A plain counter with a device id, as first planned, can't tell a clash from an update that skipped a version. That is why versions carry
  what they know.
- A removal is a version too. The last 4,000 are remembered. A device that was away for longer than that can bring a file back.
- Someone who joins has all their files at count 1: what the circle has wins, and what differs is kept beside it.
- Local changes are read from the new end of the ledger. If the ledger isn't the one the link was saved with, the device starts over like a
  newcomer, so a lost ledger never looks like a removal of everything.

### What widgets keep

`state/NAME` holds a widget's values: the medicines and when each was taken, a shopping list, habits, reminders, appointments, counts. Two
versions made apart are **put together**, not lost (`core/link_join.blood`, `core/merge.blood`):

- **From what both grew from.** The base is the newest change that both versions were made knowing (the smaller count of each device in
  their `known`, and of those the newest). A device remembers the last 16 versions of each such file it had, as dot and hash; the texts
  are in its ledger, and those that came only to be merged are kept beside, 256 KB at most. Only that very version counts as base, so
  every device that has it starts from the same text. **When no base is known, the merge only adds**: nothing counts as taken away, and of
  a value both changed the winner's counts. In a line of a list, what is ticked on either side is ticked then, and the greater number counts
  (the day a medicine was last taken): a tick that nobody made is seen and undone, a lost one is not noticed.
- **Line by line, field by field.** A line that stayed or moved is matched first. A line that changed is the same thing as a line of the
  base when the fields its widget never changes are equal: the source says which ones it changes in place (`set items[i].day = ...`), so
  for Medicine a line is its name and time, whatever is ticked. Without that, the first of `id`, `name`, `what`, `title`, `text`, `word`,
  `label`, `who` names it, so an appointment that was dropped and added again on another day is still that appointment. What either
  side added stays, and a line both added alike is there once. What either took out goes, unless the other changed that line: a tick made
  anywhere survives, and an untick made knowing the tick counts like any change. A line both changed is put together field by field;
  of a field both changed, the winner's counts (the later clock). A number that the source counts (`count += 1`,
  `count = max(0, count + by)`) gets what both counted. The order is the winner's, with what only the loser has after the line it stood
  after there.
- **The same on every device.** A device that meets two versions made apart, the one that lost and the one that won alike, fetches what
  it lacks and puts them together. If that is the winner's text, nothing new is made. Otherwise it writes the result as a new version that
  knows both, by its own dot, as one ledger entry by the sender's name, with the note `together`. Every device that does this makes the
  same text, so the versions agree by their hash and the highest one stays, without another round; where one device lacked the base and
  only added, the next round starts from one of the two versions every merger had in hand, and agrees. Nothing is written while nothing
  changes.
- **The same values in other words** are the text that came: a merge never sends a text round only because it was written differently.
- **A Heme from before** keeps taking the winner. It loses its own change when it loses, unless a device that merges fetches it first;
  when it wins, the device that merges does the work.
- Two changes that make the very same text are one change: two devices that each counted one from 5 make 6, not 7.
- **On the screen**, values that come while the person is using that widget (two seconds after this device last saved it) wait, and then
  show; what the person does meanwhile is put together with them when it is saved, so nothing under a finger moves or is written over.
  What is typed in a widget's field is not one of its values and stays.
- **"undo"** passes over an entry with the note `together`: it takes back the person's own last change, and only that change, from the
  values as they are now.
- A text that isn't a widget's values (not a JSON record) is not merged: the winner is enough, as before.

A **mark** is the xor of a hash of every version in one sixteenth of the paths. When marks differ, a device asks for the listing of
those sixteenths, wants what beats its own, and fetches it in pieces, 256 KB under way at most. The hash of the whole
is checked before anything is written. New changes are listed to all at once, so the marks only matter after a loss.
What merges is one ledger entry, verb `merge`, by the name of the sender.

Not shared: `private/`, paths `clean_path` refuses, files over 1 MB, and what goes beyond 2,000 files or 32 MB. A file that grows too
large stays as it was on the others.

## Bounds

2 MB waiting to be sent, then things are dropped and synced later. 1,000 events and 8 MB of questions and answers not taken yet. 32
devices, 16 unproven sessions. 16 half-arrived long texts per device. Every length is checked before it is used.

## Who can do what

**The hub, or anyone on the network path**, can:
- see the room name, device ids, addresses, when devices are there, and the size and time of every frame. A key press and a
  large file look different. Ids stay the same as long as a device is in one circle.
- drop, delay, shuffle and repeat. That stops the circle or slows it. It can drop single key presses, so don't steer something
  dangerous through a hub you don't trust.
- serve a changed browser version, since the page comes from the hub over plain HTTP. **That gives it everything**, for a device that
  joins through a browser. Sealing protects against a hub that looks, not against one that lies to a browser.
- not read, change or make up a message, and not bring back an old file, key press or question.

**Someone who gets the secret** (a photo of the code, a stolen disk, the saved link) can read everything, *also what they recorded
earlier*: there is no forward secrecy. They can change every file and steer every device. Leaving wipes the secret from memory here, but
not from old saves, and does not keep out anyone who has it. **This is the circle that shares one secret.** With its own keys a
photo of the code lets nobody in and opens nothing, and a stolen device opens nothing from before the last step: KEYS.md says
exactly what is reached and what is not.

**A device in the circle that has gone bad** can do all of that too. The limits keep it from crashing the others, not
from ruining files. The ledger of each device still has what was there. It can also push the counts to their end (2^60), after which
new changes no longer win.

**Not covered:** two devices with the same saved state that change files *before* they first meet share an id for those
changes, and one may silently replace the other (each ledger has its own). Wall clocks that are far off decide clashes wrongly, but
nothing is lost by that.

# The card: a sealed copy of everything, kept by the hub

Somebody with one device has no copy anywhere, and somebody whose devices are all gone has nothing to join from. So a device can
keep one **sealed copy** of the person's things at the hub, and show a **card** that opens it: a picture to scan and eight groups of
letters to write down. On any new device the card brings everything back. There is no account, and the hub can read nothing.
The code is `core/spare.blood` (keys, the code on the card, the copy), `core/spare_wire.blood` (the talk with the hub),
`core/spare_desk.blood` (what the person sees) and `hub/keep.blood` (what the hub does).

Nothing here is new cryptography, and none of it is audited: see the warning at the top.

## What the person sees

- **"Make me a card"**, "keep a copy of my things", "what if I lose my phone". Heme also offers it once by itself, as one of its
  questions after the first day (`core/moving.blood`): on a device that has things and knows a hub, not on a watch or a television,
  and never again after a no. A question says what will happen: a locked copy goes to the place where the devices meet,
  only the card opens it. **Nothing leaves the device before a yes by touch or key on this device.** A voice, another device and a
  model can ask for the question and can't answer it.
- **The card** is on the screen: the picture, the eight groups, and when the copy was made. Take a photo of it with another device, or
  write the groups on paper. A screen too narrow for the picture shows the groups and says to type them; a watch shows them numbered,
  a few at a time. "Show my card" shows it again, at the device itself only: asked by a voice or from another device, Heme first asks
  on the screen whether to show it, and only a touch or a key there says yes.
- **"Put my things here"** on a new device asks for the card: scan the picture with the device's camera (it is the address of the page with
  the secret after `#`), or type the groups. A whole card typed without being asked is known for what it is. A wrong letter is named by
  its group, and the line stays to be mended. Heme then says what is in the copy, from which device and from when, and takes nothing
  before a yes. What is already on the device stays: where both have a file, the copy's is used and the device's own is kept beside it.
- **"How old is my copy"** says from when it is, which copy it is (the first, the twelfth) and whether anything changed since.
- **"Forget the card"** removes the copy at the hub and the secret on the device, and on every other device that holds the same card
  (below). The old card opens nothing after that. A new card can be made.
- **"Take the lost device out"** is offered after things came back: it names the device the copy came from.

## The secret, the code and the keys

- The card's secret is 32 random bytes of its own. It has nothing to do with the circle's secret, so the circle can move on to a new
  secret and the card still fits.
- **The code** is the secret and three check bytes (the first three of SHA-256 of `heme card code ` and the secret) in the letters of an
  invitation, 56 of them, written as eight groups of seven. Each group gets an eighth letter that is a check of that group alone
  (five bits of SHA-256 of `heme card group`, the group's number and its seven letters). So a slip is found, and Heme can say in
  which group it is: 31 times of 32 by the group's letter, and the three check bytes catch the rest. Case, blanks and dashes don't
  matter, `O` reads as 0 and `I`, `L` as 1.
- **The address on the picture** is `http://HOST:PORT/#card-CODE`. What follows `#` never goes to the hub. The page takes it out
  of the address line at once, but a browser may still keep the visit in its history, with the whole address. So the picture is best
  scanned with Heme's own app, or with a browser that only you use.
- `ring = HKDF-Extract("heme card", secret)`. Every other value is `HKDF-Expand(ring, "heme card 1 " + label)`, as in a circle:

| Label | What it is | Who needs it |
| --- | --- | --- |
| `seal` | the key the copy is sealed with | whoever reads or writes what is *inside* |
| `read` | the seed of an Ed25519 key | to be handed the sealed bytes |
| `write` | the seed of another one | to put a copy there, or replace it |
| `drop` | the seed of a third | to make the copy go away |

- **The place** of a copy at the hub is SHA-256 of `heme card place` and the three public keys. So the hub can check by itself that
  three keys belong to a place, needs no list of keys, and nobody can ever put other keys at a place that somebody else's card leads to.
- **The copy is sealed like a ledger at rest** (`heme_seal`, with 4 for "a card" where a ledger says how its key is kept): 16 fresh
  random bytes, a key for this one copy from HKDF over the `seal` key and the head, ChaCha20-Poly1305 with the head as associated data.

## What the device and the hub say to each other

On the connection a device has anyway, frames that begin with `HEME3` are for the hub itself. No body changes: it passes frames as before.

| From the device | Meaning | The hub answers |
| --- | --- | --- |
| `HEME3?` | do you keep copies? | `HEME3=` a number used once (16 bytes), the largest copy it takes (u32), how many days it keeps one (u32). `HEME3!` when it keeps none |
| `HEME3W` place, three public keys, size (u32), SHA-256 of the sealed copy, signature | here comes a copy | `HEME3w` place, 0 go on, or why not; a new number |
| `HEME3+` place, offset (u32), up to 48,000 bytes | the next piece, in order | after the last one `HEME3k` place, 0 kept, or why not; a new number |
| `HEME3R` place, three public keys, signature | give me the copy | `HEME3r` place, 0, its size, its SHA-256 and the day it was written; or why not; a new number |
| `HEME3-` place, offset (u32) | a piece of it | `HEME3<` place, offset, up to 48,000 bytes |
| `HEME3D` place, three public keys, signature | remove it | `HEME3d` place, 0 gone, or why not; a new number |

- **A signature** is over `heme card 1 `, the word `read`, `write` or `drop`, the place, the hub's number and, for a write, the size and the
  hash. Each is by the key of that word. The hub checks that the three keys make the place, then the signature.
- **Fresh, not just genuine.** The hub's number is random, belongs to one connection and is replaced after every use. A recorded write
  can't be played again to bring an old copy back, and a recorded removal removes nothing later.
- **Pieces only after the key.** `HEME3-` is answered only on a connection that just showed the `read` key for that place, and `HEME3+`
  only after a `HEME3W` that was let in. Whoever only knows a place gets no byte of it.
- **Why not** is one byte: 1 too large, 2 the hub is full, 3 too often, 4 the keys or the signature are wrong, 5 there is no such copy,
  6 it did not arrive whole, 7 the hub could not write it, 8 too many at once.
- **An old hub** passes `HEME3?` into the room, where every kernel drops it, and never answers. After six seconds Heme says that this
  meeting place keeps no copies yet. Nothing was sent to it but the question.

## What the hub does, and its limits

- **Blind.** It sees a place, three public keys, sizes, times, and sealed bytes. Nothing of that leads back to the secret, the names,
  the room of the circle or the circle's secret. The place and the room have nothing in common, but they arrive on the same connection:
  a hub can tell which room keeps which copy.
- **Whole or not at all.** A copy is taken into memory piece by piece, its hash is checked, and only then is it written: to a new file
  beside the old one, flushed to the disk, renamed over it, and the folder flushed. A copy that didn't arrive whole changes nothing, and
  after a power cut there is the old copy or the new one. Copies are files, so they are there after a restart of the hub.
- **Limits**, so that a stranger can't fill the hub:

| What | Limit |
| --- | --- |
| One copy | 8 MiB |
| Copies in all | 64, or what `--copies-most` says. A full hub takes no new place and never removes one for it |
| Age | a copy that was not written for 400 days is removed. A device writes at least every 30 days, changed or not. The hub's clock must have gone evenly for a day first, so one that jumps ahead removes nothing |
| Writes to one place | 6 at once, then one every 10 minutes |
| New places | 8 at once, then one every 8 minutes, for the whole hub. For one address 4 at once, then one every 6 hours. Counted when the copy is all there: announcing one takes no place |
| Wrong keys or signatures | the eighth on one connection closes it |
| Copies arriving at the same time | 4, each within 2 minutes, one for each connection and two for each address |

- An address is remembered only in memory, for these limits. A proxy on the hub's own machine is
  believed when it names the visitor (the last address in `X-Forwarded-For`); without that only the limits for the whole hub count there. For a proxy in
  a container beside the hub, start the hub with `--behind-proxy`: then every address of a private network is believed, so let nobody else in it.
- `--copies DIR` says where they are kept, `--copies none` keeps none. Without either it is `heme-hub/copies` in the folder for
  programs' own data of whoever runs the hub. The hub looks into the folder when the first device asks about copies, and makes it when
  the first copy comes: a hub that nobody asks never touches it. The container in `hub-cloud/own` has no such folder and keeps none
  until it is started with `--copies` and a volume for it.
- **The hub on Cloudflare** keeps no copies for now. It answers `HEME3!`, and Heme says that this meeting place keeps no copies and that a
  hub of one's own does.

## What is in the copy, and what never is

In it: when it was made and its number (1 for the first copy of a card, one more each time), the name of the device that made it and
the id the circle's other devices know it by (so that "take the lost device out" takes the right one), the circle's hub and
invitation (the shared secret, or with own keys the 32 bytes that only let a device ask, and which of the two it is),
the keys of the things shared with other people, and every file that goes round a circle, as it is now. A copy of a circle with
its own keys has format 2; copies made before are format 1 and open as they did.

Never in it, and so never at the hub even sealed:

- `private/`, as in a circle.
- **Keys that belong to one device**: its own X25519 key, the Ed25519 key its hands sign with, which devices it allowed to use it, and
  the key that seals its ledger on its disk. Its id in the circle is no key: every device of the circle sees it, the copy names it,
  and a device that brings things back draws a new one for itself.
- **Wi-Fi passwords.** They are in no file of the ledger at all (`wifi.kept`, DESIGN.md, "Sealed at rest").
- **Screen-lock secrets.** Heme never has them: it only hears from the system that the person unlocked.
- The card's own secret, which whoever restores holds in their hand, and the history of the files: the copy is what is there now.

A copy is at most 8 MiB. When a person's things are more than that, Heme says so and sends nothing, rather than half.

## Bringing it back

- **Untrusted until it opens.** What the hub hands over is checked against the size and hash it announced, and then opened with the `seal`
  key. Bytes that don't open are dropped, and Heme says that this card opens nothing there. Only then is it read, with limits: 2,000
  files, 1 MB each, paths that a circle would take, names cleaned like every name from outside.
- **A card can come from a stranger**, as a link or a picture, and a yes to it would put this device into the stranger's circle. So a
  device that has another card, or is in a circle with others, refuses a card of any other circle and says how to change over. One that
  has neither says what a yes means before it asks. If the circle changed while the question stood, nothing is taken.
- **An old copy is noticeable.** A dishonest hub can keep an older copy and hand that out; it can't make one. So the question before
  anything is taken says the date, the number of the copy and the device that made it. A device that made copies itself remembers its
  last number, and says so when the hub's is lower.
- **The device joins its circle again, as a new device.** It takes the circle's secret from the copy and enters like any device that
  joins: a new id, its own keys, its own name. Its files count as a newcomer's, so what the circle's other devices have wins over the
  copy where they differ, and what only the copy has goes to them. What the lost device was allowed (hands, shelves) the new one is
  not: that was given to a key which is gone.
- **With its own keys the circle asks first.** The files of the copy are on the device at once. To be in the circle again it needs a
  yes on a device that is still inside, like any other, and says so: *say yes on your other device*. Somebody whose only device is
  gone answers *I have no other device*: this one goes on alone, in a new circle of its own, and the lost one is in no circle with it.
- **Where things stand.** The layout of the device that made the copy becomes this device's, unless it has one.
- **The lost device is one touch away from out.** After bringing things back Heme names it and offers "take NAME out", which is
  `circle without NAME` above: the circle goes on with a new secret. On a device that still waits for its yes it means going on alone.
- **A card ends everywhere at once.** Forgetting it writes half of its place into `system/cards-gone`, a file that goes round the
  circle. Every other device that holds the same card gives it up when it sees that, and removes the copy once more, in case one of
  its own was still on its way.
- **A card belongs to one circle.** It remembers a hash of the secret of the circle it was made in. A device that is put out knew the
  card, so when a circle goes on without a device, moves to another hub, or the device joins another circle, each device that holds
  the card removes the copy at the hub, forgets the card and says that a new one is needed. The new copy holds the new secret, under
  a card the lost device never saw. A device that was away meanwhile does the same when it comes back, before it sends anything.
- **The restored device holds the card from then on** and keeps the copy fresh, since the person still has the paper. A device that
  holds a card may use it on itself too: it then hears whether the hub's copy is older than its own last one.

## Keeping it fresh

A device that holds a card looks once a minute whether its things changed, and sends a new copy after a minute of quiet, a quarter of
an hour after the last one at the earliest. Somebody who never stops typing gets one every hour. More than half a megabyte goes
every 6 hours, and on a network that costs money (power bit 4194304, which a body sets when its system says so) once a day at most.
Unchanged, a copy goes every 30 days. It waits while the battery is used and below 30 percent and while the device saves power or is
strained (the steward, DESIGN.md), sends only when the hub was there at the look before, and after a failure tries again a quarter of
an hour later. "Copy my things now" sends at once.

## Who can do what

- **The hub** can keep, lose, or refuse a copy, and hand out an older one. It can't read one, change one unnoticed, or make one. It
  knows which connection wrote which place, and so which room and address a copy belongs to.
- **Whoever sees the place** (on the network path, or in the hub's folder) can do nothing with it: reading, replacing and removing
  each need a signature by a key they don't have, over a number the hub just made.
- **Whoever gets the card** (a photo of it, the paper) has everything: the copy, the circle's secret in it, and with that every device
  of the circle. Keep it like the key to a house. "Forget the card" ends what it opens at the hub; it can't take back what somebody
  already fetched, and the circle's secret they got then is still the circle's. `circle without` makes a new one. In a circle with
  its own keys the card still gives every file as of the copy, but no way into the circle: only a place at its door, where a
  person inside is asked.
- **A lost device** that is unlocked can show the card, like everything else on it.
- **A page from a bad hub** gets everything a browser types into it, the card too: see "The page is the weak spot" in ANYWHERE.md.
