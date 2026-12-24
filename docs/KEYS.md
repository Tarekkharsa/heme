# The keys of the circle

How the devices of one person know each other, and what each holds. Frames, files and the card are in `docs/CIRCLE.md`. Code:
`core/keys_hpke.blood` (a note for one device), `keys_list.blood` (the list), `keys_lock.blood` (the lock), `keys_door.blood` (joining,
the old lock), `keys_desk.blood` (what is shown).

**One outside review, no audit.** In December 2026 a reviewer found four holes (door, welcome, note to go on): `core/keys_attack_tests.blood`
shows them, and they are closed as written below. Every part is a standard construction, named with its document, but putting sound parts together
is where such designs fail, and Blood's `std.crypto` says itself that it is unaudited. Don't trust a circle with something that must not leak.

## Who we defend against

| Who | What they have |
| --- | --- |
| **The hub**, or anyone on the path | every frame, for years; can drop, delay, repeat, shuffle and make up frames |
| **Somebody with the invitation** | a photo of the code or the link; can connect to the hub like a device |
| **A device that was put out** | everything it held until then: keys, the list, the code of before, and a recording if it kept one |
| **A device stolen later** | all it holds at that moment, and perhaps a recording of the hub from before |
| **A member gone bad**, still inside | its own keys and the circle's current ones |
| **A recorder with a quantum computer, later** | any of the above, plus a machine that breaks X25519 and Ed25519 |

A circle is at most 32 devices of one person or family. Devices are off for weeks. The hub passes messages, keeps none, and is not
trusted. A person can be asked a question at a device, and that is the one thing no attacker above can do for them. Not defended
here, as before: a page served by a bad hub to a browser (`docs/ANYWHERE.md`), and an unlocked device in somebody else's hand.

## What was wrong (the old lock)

Every device held the same 32-byte secret from the invitation, and every key came from it. `core/keys_found_tests.blood` shows what
follows, and all four tests pass against the old lock: the secret of a phone lost today opens what a hub recorded months ago; one
device can speak as another; a device that is put out comes along under a second name it made before, because the invitation alone
lets a device in; and the note with the new secret is readable by the device that is put out, down to one X25519 exchange.

## Two designs weighed

**A tree, as in MLS (RFC 9420).** Every device is a leaf, every change a commit that renews the keys on a path to the root, and the
group heals after a key was copied. It needs every member to see every commit in one order, which MLS leaves to a service that
keeps and orders them. Our hub keeps nothing, may lie about order, and half of our devices are off when a change is made: commits
would fork. With 32 devices a path of five steps against 31 notes is no gain, and it is thousands of lines nobody reviewed.

**A signed list, and one group key handed to each device by a note of its own.** A list says who is in, each line signed by the
device that let the other in. One secret for the circle seals the frames; it goes to each device in a note for that device alone,
is replaced when somebody is put out, and between such changes moves forward by a one-way step.

**We chose the second.** Each of its properties can be said in a sentence and tested. It rests on one assumption: *a circle is
small, and its changes are rare and wanted by a person*, so a change may cost one note per device and one yes. What it gives up is
healing: a key copied without anybody noticing stays good until some device is put out.

## The parts, and where each comes from

| Part | Used for | Document |
| --- | --- | --- |
| X25519 | exchanges | RFC 7748 |
| Ed25519 | signatures: lines of the list, every frame | RFC 8032 |
| HKDF-SHA256 | every key from another | RFC 5869 |
| ChaCha20-Poly1305 | sealing frames | RFC 8439 |
| HPKE, mode AuthPSK, DHKEM(X25519, HKDF-SHA256), HKDF-SHA256, ChaCha20Poly1305 | a note for one device | RFC 9180, sections 4.1, 5.1.4, 6.1 |
| A one-way step of a secret | forward secrecy | as the key update of TLS 1.3, RFC 8446 section 7.2 |
| An address that is the hash of a public key | the invitation says which circle is the real one | as in self-certifying names; SHA-256, FIPS 180-4 |

Nothing else. HPKE is implemented from the RFC in `core/keys_hpke.blood` and checked against the RFC's own vectors (appendix A.2,
all four modes). The others are Blood's, checked against their RFCs' vectors in `core/keys_vectors_tests.blood`.

## What each device holds

- **Its own keys**, made on the device from the body's random seed, saved with its state and sent nowhere: an Ed25519 key that signs
  and an X25519 key for notes. They are in no card, no copy and no frame. A new session also makes an X25519 key that is never saved.
- **The list.** For each device: its id, name, the two public keys, which sealings it understands, and *who let it in*, signed by that
  one. It begins with a founding signed by the device that made it, and names the keys that were put out. At most 32 devices and
  200 added lines. Two lists with one founding are joined line by line; a line counts only when a device of the list signed it.
- **The circle's secret** `G`, 32 bytes, and its step number. `G` seals nothing itself: the key of a session is
  `HKDF-Expand(G, "heme circle 2 send" + list id + device + salt)`.
- **The door**: an Ed25519 key that all members hold. The invitation's 32 bytes are `SHA-256("heme circle 2 door" + its public key)`.

## Frames

A frame is as in `docs/CIRCLE.md`, with format 2 and the step number in its head. Inside the seal, after the message, stands the sender's
Ed25519 signature over the list's id and a SHA-256 of head and message; the receiver checks it against the list's key for that device (about
a millisecond each way on a computer, phones not measured). Freshness is unchanged: salts said back, counters that count once.

- **A step.** `G' = HKDF-Expand(G, "heme circle 2 step")`, and `G` is wiped. A device takes one step for each 24 hours of its clock (one only when
  the clock jumped by years) and starts a new session. A frame with a higher step is followed only as far as the device's own days allow: one step
  for each day since its last, and two more because clocks differ; early steps are paid for by the days after them. Work for a frame that nobody
  signed yet is done once and kept. A device further behind asks, and a device of its list tells it: it steps its own secret forward (20,000 steps
  at most) and goes on only if that gives exactly the secret it was told. A frame with a lower step can't be read any more; its sender hears a
  hello and follows. The count ends at 4,000,000,000 and nothing runs over it.
- **No nonce twice.** As before: a session's key belongs to its random salt, counters start at 1 in each session, and nothing of a
  session is saved. After a restart there is a new salt, a new session key and a new X25519 key for notes. No counter is ever saved.
- **A copy.** Two devices that run from one saved state hold one key. The one with the lower salt stays who it is; the other makes
  new keys and adds a line for itself, signed with the key of before. With the list full it waits at the door instead.

## A note for one device

Used to let a device in, to hand the circle a new secret, and to bring an old circle to the new lock. It is one HPKE message
(single-shot, RFC 9180 section 6.1) in mode AuthPSK:

- receiver's key: the X25519 key of the receiver's **running session**, which it forgets at its next restart;
- sender's key: the sender's own X25519 key, so the note says who wrote it;
- `psk = HKDF-Extract(what both already share, X25519(sender's own key, receiver's own key))`, so a note opens only for the holder of
  both the session's key and the device's own key;
- `info`: what the note is for, the sealing's number, both devices' signing keys, the receiver's session key and the list's id.

"What both already share" is a secret of the door for a device that joins, a secret of the old circle's current step for a device
that goes along, and a secret of the old lock for a circle that changes over.

## Joining needs a yes

1. The new device reads the invitation and makes its keys. It sends a **promise**: a hash of a random number of its own and of
   all it is going to say (id, name, public keys, its session's key). Nobody can tell from the promise what that will be.
2. One device inside answers for the circle, the one with the lowest id that is on. It gives the promise a **number**: 32 random
   bytes, signed with the door's key. One promise gets one number, the same again when it asks again and never a second. A
   device gives out eight numbers at once and then one every four seconds, and tells the others inside in a message of the circle.
3. The new device takes the first number that the door of its invitation signed, and no second one for the same promise. Only
   then it **says who it is**, signed with its own key, and shows six digits: a hash of the invitation, its signing key, its own
   random number, the promise and the circle's number. Without a device inside that is on, it has no digits and says so.
4. A device inside shows the ask to its person only when it is what was promised and its digits come from the number that was
   given: *let this device in?*, with the name and the same digits. Nothing lets a device in but this yes at a device inside. A
   key that comes from another device answers no card. A no holds for a minute.
5. On a yes that device adds a line to the list, signs it, and sends a **welcome**: a note with `G`, the step, the list and the
   door's key, signed with the door's key, which names the asking it answers. The new device takes it only as the answer to what
   it asked, and checks that the door's key hashes to its invitation.

**Somebody in the middle** who has the invitation, runs the hub and speaks to both sides wants the person to say yes to *its* key.
For that the device inside must show, for that key, the digits the person reads on the phone.

- It can't pick its own digits. They hang on the circle's number, which it gets only after its promise fixed everything else.
- It can't pick the phone's digits. They hang on the phone's random number, which the phone tells only after it took the circle's
  number, and that number it can't make, because the door signs it. The phone takes one number for a promise; given another, it
  starts over with a new promise and new digits rather than change the old ones.
- It can't say something other than it promised, or pass the phone's ask off as its own: the digits are also a hash of the key
  that asks, and the welcome is sealed for the keys in the promise.
- So it can only guess. Each number given out is one try in a million: about twenty tries in the minute a person needs, for each
  device inside that answers (a hub can make each think it is the one), and about one in a thousand in an hour of trying.
- A full door (four asks) sends the oldest away to make room, never the one a person is looking at: the card under the finger
  stays that device with those digits, and the yes counts for nothing else. Two asks with equal digits are both sent away, both
  get other numbers, and the person is told: *two devices ask with the same numbers*.
- What it can still do is keep the phone out: drop frames, or crowd the door so that the person sees cards whose numbers don't
  fit and says no. In a circle that came from the old lock no door signs the number, so somebody with the invitation can hand the
  phone a number of its own. The phone's digits still hang on what only the phone knew, so they fit only by the same chance.

A device already in the list (after a restart, or when others went on without a third) is welcomed again without a question,
and only when it asked. **A device that is in a list takes no other list for it.** From its own list it takes lines by the rules
every line goes by, never fewer, and a later step only as above. The one exception is two foundings of one change-over (below).

The device that waits says *say yes on your other device* with its digits, and gets nothing until then. What it made while it
waited is a newcomer's: where both have a file, the circle's is used. With *I have no other device* it goes on alone.

## Putting a device out

The device where the person says so makes a new door, a new `G`, and a list without the one that goes (and names its keys as put
out). It sends each other device that is there a note. **Each asks its own person** before it goes along, so a stolen device can't
take the others away. And each asks only when the new list is its own list without exactly the one that goes: a note that leaves
anybody else behind is refused. A device that knows of somebody the sender hasn't heard of yet refuses too and tells its list;
said again a moment later, it works. A device that wasn't there is shown the new invitation, and is welcomed without a question.

The device that was put out holds none of: the new door, the new room's name, the new `G`, or a line in the new list. Under a new
name it has no invitation to ask with. A device that it let in **stays** until it is put out too; the question names it.

Two halves of a circle that each put a device out while apart are two circles afterwards, and each shows the others as away. The
person joins them with an invitation; the list of the half that is joined counts.

## What is reached

Tests: `core/keys_tests.blood` (`keys:`), `core/keys_desk_tests.blood` (`door:`), the reviewer's `core/keys_attack_tests.blood`
(`keys attack:`), and `core/keys_door_tests.blood` (`keys door:`, `keys step:`, `keys old lock:`: an attacker who speaks the door's words).

1. **Own keys.** No frame holds a device's private key or the circle's secret (`keys: no private key …`).
2. **No way in without a yes at a device inside**, and no yes for other digits than the person compared: not with the invitation,
   and with the hub's help only by a guess (`keys attack: whoever has the invitation …`, all of `keys door:`, `door: the question …`).
3. **Out is out.** After the others went on, the device that was put out reads nothing new and joins under no id without a new yes
   (`keys: a device that is put out …`, `keys: a device the lost one let in …`, `keys: two devices put each other out …`).
4. **One device can't speak as another**, also not a member: every frame is signed (`keys: one device can't speak as another …`).
   Nor can a member give a device a list or a secret of its making, or leave one behind unseen (`keys attack: a member …`,
   `keys attack: a note to go on …`, `keys door: a welcome answers …`, `… of two foundings …`, `… a note to go on …`).
5. **What a stolen device holds opens nothing from before its last step** (`keys: what is taken from a device …`): at most 24
   hours back while any device is on and has a clock; a device that was off holds the step of the day it went off. Notes are no
   way around this: their receiver's key lived for one session (`keys: a note opens for the one device …`).
6. **The hub** reads nothing, changes nothing, lets nobody in, brings back no old frame, and moves no device's step faster than
   its days (`keys: a hub that plays frames again …`, `keys: any edits, any losses, any order …`, `keys step: …`).
7. **A restart** in the middle of joining, of being let in, of a step or of putting a device out repeats no key, and the step is
   done again or was never begun (`keys: a restart in the middle of joining …`, `… of putting …`). Not kept over a restart: a
   note that waited for a yes, the question, and the numbers given at the door (the device that waits then shows new digits).
8. **Devices that were apart** meet again: after steps, after years, after a change-over in two halves (`keys: devices that step …`,
   `keys: a device back after years …`, `keys: two halves of an old circle …`).

## What is not reached

- **Healing.** A key copied without notice (a device unlocked for an hour, a backup of its save) reads on until some device is put out.
- **A quantum computer later.** Frames are sealed with keys from `G`, which is safe. But `G` travels in notes that rest on X25519.
  Whoever holds the invitation, or was a member, and recorded the hub when a note passed, can open that note with such a machine
  and read on. A stranger at the hub can't: notes travel inside seals whose keys come from the invitation. See the next section.
- **Old saves.** The step is forgotten in memory and in the next save. A body or a disk that keeps older saves keeps older steps.
- **The door can be kept shut.** Whoever has the invitation can crowd it or, with the hub, drop what the phone says. Nobody gets
  in by that. And the six digits are a guess of one in a million for each number given out, not of none.
- **A stolen device that is unlocked, or a member gone bad,** can say yes to a stranger; the list says who let whom in. It can
  also move the circle's step on, by up to 20,000 for each answer to a device that asked. That costs some hashing and opens
  nothing: it holds every secret while it is in, and putting it out begins a new count.
- **An old invitation.** A circle that came from the old lock keeps its invitation, which is no hash of a key, until a device is put
  out. Whoever has it can pretend to be the circle to a device that joins with it, though not get into the circle.
- **Who is there.** The hub sees the room, the ids and the sizes. So does a device that was put out, in the room of before.
- **Files and clocks.** A member gone bad can still ruin files for everybody; each device's ledger keeps what was there. A device
  without a clock takes no step by itself and follows the others.

## The place for a second exchange

We did not write ML-KEM. Blood has none, and one written here would be the least reviewed part of all. What is in place:

- Every note names its **sealing** by number. Number 1 is HPKE with DHKEM(X25519, HKDF-SHA256). The number is part of the note's
  `info`, so a note made for one sealing opens under no other.
- Every line of the list says which sealings the device understands, and the line is signed. Both sides work out the best sealing
  they share **from the signed list** and refuse a note under any other, so nobody on the path can make them use a worse one
  (`keys: a sealing this Heme doesn't know …`). A line has room for a second public key.

Still needed for sealing 2: a reviewed ML-KEM-768 in `std.crypto` (FIPS 203); a final document for the combination (X-Wing, or
`draft-ietf-hpke-pq`); room for a 1,184-byte key in the hello. Signatures only when forging one *now* matters.

## Moving from the old lock

- **A circle of before stays as it is** until all its devices understand the new lock: same secret, same frames, nothing lost. A
  Heme that understands says so in a bit of its hello that older ones ignore, and tells its keys in a message they drop.
- **Meanwhile the devices panel says so**: *NAME needs a newer Heme. Until then your devices share one key.* To hold a circle on
  the old lock somebody needs an old Heme that keeps coming, in sight and by name: the thirty days count from when it was last seen.
- **It changes over** when at least two devices that understand are on together, each showed its keys in this session, and no
  device with an older Heme was seen in the last 30 days. The lowest id of those that are there founds the list from the keys
  each device showed, and sends each a note. Room and invitation stay. A device that was away is told when it comes back. Of two
  foundings made apart the higher id stays, and only when both name the same devices with the same keys; otherwise they stay two circles.
- **Two keys for one device.** Under the old lock every device holds the one secret, so one can show a key under another's id. The
  first key shown stays. When a second comes, the panel says *NAME shows two different keys*, and the change waits until the person
  put that device out and added it again.
- **Never back.** A device on the new lock answers nothing of the old one. It tells an older Heme that knocks, and the panel says
  *NAME has an older Heme and can't come in*. New circles begin with the new lock; an older Heme says their invitation is none.
- **What the change can't mend:** it takes the devices as the circle knew them. Somebody who held the old secret and was active
  then may be among them, under a name or under a device's id with a key that came first. Each device says who is in the list.
- **The card** has the same words, and opens every copy made before. A copy of a circle with its own keys says so in a new format
  byte. A device that brings things back from it has the files at once, and asks to be let in like any other; with no device left
  to say yes, it goes on alone and keeps the files. Things shared with other people (`docs/SHARING.md`) stay as they are.

## What a reviewer should attack first

1. The door: promise, number, ask. Is there an order of frames in which either side's digits can be chosen, or a second number?
2. The note: is AuthPSK with the session key as receiver, and the static-static secret inside the `psk`, what we think it is?
3. The welcome without a question: a device of the list that says it is behind is handed `G`. Can anybody else get that note open?
4. Following a step and a welcome: can anything make a device forget a `G` it still needs, or take one it shouldn't?
5. The change from the old lock: can a holder of the old secret end up in the list unseen, or split a circle for good?

## What we looked up (24 December 2026)

- MLS is RFC 9420; its post-quantum suites are `draft-ietf-mls-pq-ciphersuites-09`. HPKE is RFC 9180; `draft-ietf-hpke-pq-05` and
  X-Wing (`draft-connolly-cfrg-xwing-kem-11`) are drafts. CPace (`draft-irtf-cfrg-cpace-21`) is not published: we need no PAKE
  while the invitation is 32 random bytes. Noise (revision 34) needs strong keys on both sides, which a joining device lacks.
