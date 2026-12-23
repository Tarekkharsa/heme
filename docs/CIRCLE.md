# The circle: protocol and threat model

A circle is the devices of one person. They share one secret, find each other through a hub, and keep
the same files. The hub passes frames and can read none of them. The code is `core/link.blood` (sessions
and presence), `core/link_files.blood` (file sync) and `core/link_wire.blood` (keys and bytes).

**The cryptography is not audited.** The construction below is ours, and Blood's `std.crypto` (SHA-256,
HMAC, HKDF, ChaCha20-Poly1305) says itself that it is not for production. Don't trust a circle with
something that must not leak.

## Secret and invitation

- The secret is 32 random bytes. Whoever has it is in the circle, until the others move on without them.
- An invitation is `http://HOST:PORT/#CODE`. The code is the secret and three check bytes in Crockford's
  base32: 56 letters in groups of eight. Case, blanks, `-`, `_` and `.` don't matter, `O` reads as 0 and `I`, `L`
  as 1. A typo gets through once in 16 million. `heme://`, `https://` and `HOST:PORT CODE` work too.
- A browser doesn't send what follows `#`. It does keep it in its history, and a page served by a bad hub can read it.
- `root = HKDF-Extract("heme circle", secret)`. Every other value is `HKDF-Expand(root, "heme circle 1 " + label + more)`.
- The room name is the one with label `room`. The hub sees it and can't get back to the secret.

## Putting one device out

`circle without PHONE`, for one that was lost or sold. Everybody holds the same secret, so the others go on with a new one
(`core/link_move.blood`).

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
  would come along: look at the names on the card.

## Frames

The first frame of a connection is `HEME1` + the room name. A frame that begins with `HEME2` is about another room on the same connection, for one thing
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

"To one" is a rule the devices follow, not a wall: every member holds the same secret, so every member *could* read
and even forge everything in the circle. A sender's id is a label among friends and not a proof.

- A hello goes out every 3 s and when something about the device changes. Ten seconds without one is `Left`. A hello whose
  echo of our clock is over 20 s old doesn't count: it was held back.
- Two devices of one name: the lowest id keeps it, the others show `NAME-` and four digits of their id.
- A question's kind is a word of up to 16 bytes that the circle only passes on. Questions and answers can be 256 KB (longer
  answers are cut). They go to one peer in the order they were made. 64 may wait for an answer from one peer; a
  question that is not answered (40 s for `net`, 180 s for the rest) or can't be sent gets status 0. One that gets lost is not sent again.
- A device that proves itself with our own id is a copy of our saved state. Both take a new id.

## Files

Each path has a version: a **dot** (count, device), a hash of the text and its foreign flag, whether it is gone, the name of the
device, and up to 16 dots that it was made **knowing**, the newest one of each device.

- A change gets the count `max(highest count seen + 1, wall clock in ms)`. That is a Lamport counter that also follows the
  clock, so of two changes made apart the later one wins, and a device put back to an old state doesn't reuse counts.
- **The highest version wins on every device.** Count, then device, then hash decide. Order of arrival plays no part.
- If the winner was made knowing the loser, that is an update. If neither knew the other, it is a clash: whoever holds the losing
  text keeps it at `PATH.from-DEVICE` and gets a `Clash` event. The copy carries the loser's own version, so
  every device that does this makes the very same file, and a copy you threw away stays away. A path that would get too long
  goes to `lost/HASH`. For `state/` and `glass/` the winner is enough.
- A plain counter with a device id, as first planned, can't tell a clash from an update that skipped a version. That is why versions carry
  what they know.
- A removal is a version too. The last 4,000 are remembered. A device that was away for longer than that can bring a file back.
- Someone who joins has all their files at count 1: what the circle has wins, and what differs is kept beside it.
- Local changes are read from the new end of the ledger. If the ledger isn't the one the link was saved with, the device starts over like a
  newcomer, so a lost ledger never looks like a removal of everything.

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
not from old saves, and does not keep out anyone who has it.

**A device in the circle that has gone bad** can do all of that too. The limits keep it from crashing the others, not
from ruining files. The ledger of each device still has what was there. It can also push the counts to their end (2^60), after which
new changes no longer win.

**Not covered:** two devices with the same saved state that change files *before* they first meet share an id for those
changes, and one may silently replace the other (each ledger has its own). Wall clocks that are far off decide clashes wrongly, but
nothing is lost by that.
