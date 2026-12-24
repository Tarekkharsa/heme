# The keys of the circle

How the devices of one person know each other, and what each of them holds. `docs/CIRCLE.md` has the frames, the files and the card;
this file has the keys. The code is `core/keys_hpke.blood` (a note for one device), `core/keys_list.blood` (the signed list),
`core/keys_lock.blood` (the lock), `core/keys_door.blood` (joining, and the old lock) and `core/keys_desk.blood` (what is shown).

**Nobody independent has reviewed this.** The design is ours. Every part of it is a standard construction, named below with the
document it comes from, but putting sound parts together is exactly where such designs fail. Blood's `std.crypto` says itself that it
is unaudited and not for production. Don't trust a circle with something that must not leak.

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
trusted. A person can be asked a question at a device, and that is the one thing no attacker above can do for them.

Not defended here, as before: a page served by a bad hub to a browser (`docs/ANYWHERE.md`), and a device that is unlocked in
somebody else's hand, which can do what its person can.

## What was wrong (the old lock)

Every device held the same 32-byte secret from the invitation, and every key came from it. `core/keys_found_tests.blood` shows on the
code what follows from that, and all four tests pass against the old lock:

1. the secret of a phone lost today opens what a hub recorded months ago;
2. one device can speak as another, since both hold the same key;
3. a device that is put out comes along under a second name it made before, because the invitation alone lets a device in;
4. the note with the new secret is readable by the device that is put out, down to one X25519 exchange.

## Two designs weighed

**A tree, as in MLS (RFC 9420).** Every device is a leaf, every change is a commit that renews the keys on a path to the root, and
the group heals after a key was copied. It is the best known answer for large groups. It needs every member to see every commit in
one order, which MLS leaves to a delivery service that keeps and orders them. Our hub keeps nothing, may lie about order, and half of
our devices are off when a change is made, so commits would fork and a device back after a month would have to be fed the whole
history by somebody. The tree itself saves work only in large groups: with 32 devices a path of five steps against 31 notes is no
gain. And it is thousands of lines that nobody has reviewed. Sender keys, as in Signal's groups, have the same trouble in a smaller
form: each sender's chain must reach each device, and a device that was away has missed all of them.

**A signed list, and one group key handed to each device by a note of its own.** Devices have their own keys. A list says who is in,
and each line is signed by the device that let the other in. One secret for the whole circle seals the frames; it goes to each
device in a note sealed for that device alone, and it is replaced by a new one whenever somebody is put out. Between such changes it
moves forward by a one-way step, so that what a device holds today doesn't open yesterday.

**We chose the second.** Every one of its properties can be said in a sentence and tested (below). It rests on one assumption: *a
circle is small, and its changes are rare and wanted by a person*, so that a change may cost one note per device and one yes. What it
gives up against the tree is healing: a key that was copied without anybody noticing stays good until some device is put out. In a
circle that is the common case anyway: a device is lost, the person notices, and puts it out.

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
  200 added lines. A device of the list may sign a line for itself under a new id (below, a copy). Two lists with one founding are
  joined line by line; a line counts only when a device already in the list signed it.
- **The circle's secret** `G`, 32 bytes, and its step number. `G` seals nothing itself: the key of a session is
  `HKDF-Expand(G, "heme circle 2 send" + list id + device + salt)`.
- **The door**: an Ed25519 key that all members hold. The invitation's 32 bytes are `SHA-256("heme circle 2 door" + its public key)`.

## Frames

A frame is as in `docs/CIRCLE.md`, with format 2 and the step number in its head. Inside the seal, after the message, stands the
sender's Ed25519 signature over the list's id and a SHA-256 of head and message. A receiver opens the seal with the session's key,
then checks the signature against the key the list has for that device. Everything about freshness (a session is believed once it
said our salt back, counters count once, addressed messages carry the receiver's salt) is unchanged and still tested.

- **A step.** `G' = HKDF-Expand(G, "heme circle 2 step")`, and `G` is wiped. A device takes a step when it has held one `G` for 24
  hours by its clock, and starts a new session. Whoever sees a genuine frame with a higher step follows (at most 1,024 steps at once)
  and forgets the lower ones. A frame with a lower step can't be read any more; its sender hears a hello and follows. A device
  further behind than 1,024 steps asks at the door, and is told without a question since the list names it.
- **No nonce twice.** As before: a session's key belongs to its random salt, counters start at 1 in each session, and nothing of a
  session is saved. After a restart there is a new salt, a new session key and a new X25519 key for notes. No counter is ever saved.
- **A copy.** Two devices that run from one saved state hold one key. Both see both sessions' salts: the one with the lower salt
  stays who it is, the other makes new keys and adds a line for itself, signed with the key of before. With the list full it waits
  at the door instead.
- **What it costs.** A signature made and one checked for every frame, about a millisecond each on a computer. Phones: not measured.

## A note for one device

Used three times: to let a device in, to hand the circle a new secret, and to bring an old circle to the new lock. It is one HPKE
message (single-shot, RFC 9180 section 6.1) in mode AuthPSK:

- receiver's key: the X25519 key of the receiver's **running session**, which it forgets at its next restart;
- sender's key: the sender's own X25519 key, so the note says who wrote it;
- `psk = HKDF-Extract(what both already share, X25519(sender's own key, receiver's own key))`, so a note opens only for the holder of
  both the session's key and the device's own key;
- `info`: what the note is for, the sealing's number, both devices' signing keys, the receiver's session key and the list's id.

"What both already share" is a secret of the door for a device that joins, a secret of the old circle's current step for a device
that goes along, and a secret of the old lock for a circle that changes over.

## Joining needs a yes

1. The new device reads the invitation, makes its keys, and sends an **ask** into the room: id, name, public keys, its session's
   key, signed with its own key and sealed with a key of the door. It shows six digits, a hash of the invitation and those keys.
2. Each device inside asks its person: *let this device in?*, with the name and the same six digits. Nothing lets a device in but
   this yes, given at a device inside. A key that comes from another device answers no card. A no holds for a minute. The digits
   are new with every session, and a yes counts only for the digits that were on the card.
3. On a yes that device adds a line to the list, signs it, and sends a **welcome**: a note with `G`, the step, the list and the
   door's key, signed with the door's key.
4. The new device checks that the door's public key hashes to the invitation it was given, and the signature. So whoever only has
   the invitation can't pretend to be the circle.

A device that is already in the list (back after a restart, or after others went on without a third) is welcomed again without a
question. An ask that comes twice replaces the first. Asks from a key that was put out say so in the question. Two that ask with
the same digits are not shown at all.

The device that waits says *say yes on your other device* with its digits, and gets nothing until then. What it made while it
waited is a newcomer's: where both have a file, the circle's is used. With *I have no other device* it goes on alone, in a circle
of its own, with what it holds.

## Putting a device out

The device where the person says so makes a new door, a new `G`, and a list without the one that goes (and names its keys as put
out). It sends each other device that is there a note. **Each asks its own person** before it goes along, as before, so a stolen
device can't take the others away. A device that wasn't there gets the new invitation shown, and is welcomed without a question
since the list names it.

The device that was put out holds none of: the new door, the new room's name, the new `G`, or a line in the new list. Under a new
name it has no invitation to ask with. A device that it let in **stays** until it is put out too; the question names it (*it let
these in*).

Two halves of a circle that each put a device out while apart are two circles afterwards, and each shows the others as away. The
person joins them with an invitation. The list of the half that is joined counts, so what the other half decided has to be said
again there.

## What is reached

Each has a test in `core/keys_tests.blood` (names begin with `keys:`) or `core/keys_desk_tests.blood` (`door:`).

1. **Own keys.** No frame holds a device's private key or the circle's secret (`keys: no private key …`).
2. **No way in without a yes at a device inside.** Not with the invitation, and not with the hub's help (`keys: the invitation alone
   lets nobody in …`, `keys: somebody else who holds the invitation …`, `door: both devices show the same numbers …`).
3. **Out is out.** After the others went on, the device that was put out reads nothing new and joins under no id without a new yes
   (`keys: a device that is put out …`, `keys: a device the lost one let in …`, `keys: two devices put each other out …`).
4. **One device can't speak as another**, also not a member: every frame is signed (`keys: one device can't speak as another …`).
5. **What a stolen device holds opens nothing from before its last step** (`keys: what is taken from a device …`). The window: a step
   is at most 24 hours old while any device of the circle is on and has a clock. A device that was off holds the step of the day
   it went off, so it opens what was sent since then. Notes are no way around this: their receiver's key lived for one session
   (`keys: a note opens for the one device …`).
6. **The hub** reads nothing, changes nothing, lets nobody in, and can bring back no old frame (`keys: a hub that plays frames
   again …`, `keys: any edits, any losses, any order …`).
7. **A restart** in the middle of joining, of being let in, of a step or of putting a device out repeats no key, and the step is
   done again or was never begun (`keys: a restart in the middle of joining …`, `keys: a restart in the middle of putting …`).
   What is not kept over a restart: a note that waited for a yes, and the question itself. Such a device comes in by the new
   invitation, without a question since the list names it. The device that began keeps what it prepared, but it doesn't go on by
   itself after a restart: the person says it again.
8. **Devices that were apart** meet again: after steps (`keys: devices that step the secret while apart …`), after years (`keys: a
   device back after years …`), and after a change-over made in two halves (`keys: two halves of an old circle …`).

## What is not reached

- **Healing.** A key copied without notice (a device unlocked for an hour, a backup of its save) reads on until some device is put
  out. Put a device out when in doubt: it changes everything.
- **A quantum computer later.** Frames are sealed with keys that come from `G`, which is safe. But `G` travels in notes that rest on
  X25519. Whoever holds the invitation, or was a member, and recorded the hub when a note passed, can open that note with such a
  machine and read on from there. A stranger at the hub can't: the notes travel inside seals whose keys come from the invitation,
  which never crossed the wire. Signatures don't matter for old recordings. See the next section.
- **Old saves.** The step is forgotten in memory and in the next save. A body that keeps older saves, or a disk that keeps what was
  overwritten, keeps older steps.
- **A stolen device that is unlocked** can say yes to a stranger. The list says who let whom in, and the question on putting it out
  names them.
- **The six digits** help a person see which device asks. They don't stop somebody who has the invitation *and* runs the hub: they
  can hold back the real ask and send their own with a key they searched until its digits were the same.
- **An old invitation.** A circle that came from the old lock keeps its invitation, which is no hash of a key, until a device is put
  out. Whoever has it can pretend to be the circle to a device that joins with it, though not get into the circle.
- **Who is there.** The hub sees the room, the ids and the sizes, as before. So does a device that was put out, in the room of before.
- **Files.** A member gone bad can still ruin files for everybody; each device's ledger keeps what was there.
- **Clocks.** A device without a clock takes no step by itself. It follows the others. A circle of such devices only never steps.

## The place for a second exchange

We did not write ML-KEM. Blood has none, and one written here would be the least reviewed part of all. What is in place:

- Every note names its **sealing** by number. Number 1 is HPKE with DHKEM(X25519, HKDF-SHA256), as above. The number is part of the
  note's `info`, so a note made for one sealing opens under no other.
- Every line of the list says which sealings the device understands, and the line is signed. Sender and receiver both work out the
  best sealing they share **from the signed list**, and a note under any other is refused. So nobody on the path can make two
  devices that both know a better sealing use a worse one (`keys: a sealing this Heme doesn't know is neither made nor opened,
  and two devices use the best both signed for`).
- A line has room for a second public key for such a sealing.

Still needed for sealing 2: an ML-KEM-768 in `std.crypto` that somebody reviewed (FIPS 203); a final document for the combination
(X-Wing, or the hybrid KEMs of `draft-ietf-hpke-pq`); room for a 1,184-byte key in the hello; and the same for signatures only
when forging one *now* matters, which a later machine can't do to an old frame.

## Moving from the old lock

- **A circle of before stays as it is** until all its devices understand the new lock: same secret, same frames, nothing lost. A
  Heme that understands says so in a bit of its hello that older ones ignore, and tells its keys in a message they drop.
- **Meanwhile the devices panel says so**: *NAME needs a newer Heme. Until then your devices share one key.* That is also what
  somebody would have to cause in order to hold a circle on the old lock: a device that stays old, in sight, by name, and for
  thirty days at most. After that the circle goes on without it, and it needs a newer Heme and a yes like a new device.
- **It changes over** when at least two devices that understand are on together, each showed its keys in this session, and no
  device with an older Heme was seen in the last 30 days. The one with the lowest id of those that are there founds the list from
  the keys each device showed, and sends each a note. Room and invitation stay. A device that was away is told when it comes
  back. Two foundings made apart end with the one whose id is higher. A device alone stays on the old lock until a second comes.
- **Never back.** A device that is on the new lock answers nothing of the old one. It tells an older Heme that knocks, and the panel
  says *NAME has an older Heme and can't come in*.
- **What the change can't mend:** it takes the devices as the circle knew them. Somebody who held the old secret and was active
  then may be among them, under a name. After the change each device says who is in the list.
- **New circles** begin with the new lock. Their invitation has the same letters and length, and an older Heme says it is none.
- **The card** has the same words, and opens every copy made before. A copy of a circle with its own keys says so in a new format
  byte. A device that brings things back from it has the files at once, and asks to be let in like any other. With no device
  left to say yes, it goes on alone and keeps the files.
- **Things shared with other people** (`docs/SHARING.md`) keep the key in their link, as they are.

## What a reviewer should attack first

1. The note: is AuthPSK with the session key as receiver, and the static-static secret inside the `psk`, what we think it is?
2. The welcome without a question: a device of the list that says it is behind is handed `G`. Can anybody else get that note open?
3. Following a step and a welcome: can anything make a device forget a `G` it still needs, or take one it shouldn't?
4. The change from the old lock: can a holder of the old secret end up in the list unseen, or split a circle for good?
5. The list: a line that no member signed, a line a device signs for itself, two devices that hold different lists for good.

## What we looked up (24 December 2026)

- MLS is RFC 9420. Its post-quantum cipher suites are `draft-ietf-mls-pq-ciphersuites-09` (23 December 2026), in IESG evaluation.
  Hybrid key exchange in TLS 1.3 is RFC 9954 and X25519MLKEM768 is RFC 10024: both are for TLS, not for this.
- HPKE is RFC 9180; its revision `draft-ietf-hpke-hpke-06` is in the RFC Editor's queue. `draft-ietf-hpke-pq-05` and X-Wing
  (`draft-connolly-cfrg-xwing-kem-11`) are drafts.
- CPace is `draft-irtf-cfrg-cpace-21` (22 December 2026), with the RFC Editor, not published. We don't need a PAKE while the
  invitation is 32 random bytes; a short code that a person types would need one.
- Noise is revision 34. Its patterns need strong keys on both sides, which a device that joins doesn't have yet for the circle.
