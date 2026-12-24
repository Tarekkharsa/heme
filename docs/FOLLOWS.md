# What Heme does for you follows you

What Heme is doing for a person belongs to the person, not to the device it was asked on (`core/follows.blood`,
`core/follows_carry.blood`; tests in `core/follows_tests.blood`, `core/follows_desk_tests.blood` and `tools/follows_test.mjs`).
It works without a model, in the five languages, by touch, keys, voice and screen reader, on a watch, a phone and a computer.

## What a person sees

- **Asked on one, seen on all.** A question asked on the phone is a row on every device of the circle: "Asked on your phone at
  9:10", who is working on it, and "forget it". The answer comes to all of them, and is shown once: on the device in the hand.
  That device tells; the others stay quiet. The device that showed it writes that it was seen, and the row goes everywhere.
- **The device goes away.** A device that is put to rest, is nearly empty (10 percent or less, not charging) or is not heard
  for 30 seconds gives its work up. Another device that could do the same work takes it, if the work can safely be done again.
- **Never twice.** Sending, paying, switching something at home, an agent's start: such work is never taken over. When its
  device is not heard for two minutes, the others say where it stopped ("I can't tell whether it happened") and ask with
  buttons: "do it here" (only where this device may and can), "forget it".
- **Carry on here.** "Carry on here" opens what was in front on another device: a page and how far it was read, a half-written
  line, a conversation, a list or recipe, music or a video at its place. "Take this to the kitchen tablet", "continue on my
  phone" sends it; a device is named by its name or its kind. When two devices have something in front, or two fit the name,
  Heme asks with buttons. A device in the hand with something on its screen is offered it ("open it"), not interrupted.
- **Apart.** Without a connection nothing is lost and nothing with an effect is done twice. The row says what is known:
  "asked on your phone at 9:10, not heard from since".

"What is running", "what are you doing for me" lists it. "Where was I" ([DAY.md](DAY.md)) stays what it was: the past of this
person; "carry on here" falls back on it when no other device has anything in front. Music moves by the same lines as in
[MEDIA.md](MEDIA.md): a song goes on where this device holds it too; where it doesn't, Heme says that it stays on the other.

## How

**One file for each device.** `system/follows.DEVICE` is written only by that device and synced like every file of the circle
([CIRCLE.md](CIRCLE.md)), sealed, through the blind hub. Seven fields in a line, tabs between: `verb id n at a b text`.

| Verb | Says |
| --- | --- |
| `ask` | this device was asked: the kind (`answer` can be done again, `deed` has an effect), flags, the words |
| `do` | this device does it now; `n` is the try, counted up by whoever takes over |
| `gave` | this device gives it up: `before` anything happened, or `mid` |
| `done` | `ok` with the answer, `no`, or `needs` the person |
| `seen`, `drop` | the person read it, or said "forget it" |
| `front`, `carry`, `took` | what is in front here; "take it to X"; "X opened it" |

The id of a piece of work is the asking device and its clock at that moment; it is the same in every line about it, so two
answers to one question are one answer.

**The picture is a fold.** Every device reads the files of the circle's members and folds them into the same list
(`follows_picture`): who does a piece of work is the highest try, and with equal tries the higher device id. A late line of a
lower try changes nothing. No device decides for another; the same files give the same picture on each.

**The rule** (`follow_move`), for one piece of work on one device:

- Work that can be done again is taken when its doer gave it up, or was silent for 30 seconds *by this device's own clock while
  this device itself is connected*. A device that is cut off takes nothing: it cannot tell "gone" from "I am alone". Devices
  wait their rank times 5 seconds, so mostly one takes it; if two do, the higher try wins and the other stops. At most 4 tries.
- Work with an effect is never taken. Its device writes `do` before the effect and `done` after. A device that wakes with a
  `do` of its own and no `done` writes `gave mid`. Everybody else then asks the person; nobody guesses.
- A device takes only what it could do itself: it needs a model of its own for an answer, and for "do it here" the deed must
  have travelled whole and be allowed here.

**Clocks.** Two devices' clocks are never compared to decide who works or what is forgotten. Silence is measured by the looking
device, and forgetting by the device that owns the line. Times are shown as the asking device wrote them. Only "what is in
front" has an age by two clocks: see the limits.

**Forgetting.** The asker drops open work after 7 days, an answer nobody read after 3 days, and read, failed or forgotten work
after an hour, counted from its own last line. Other devices keep their lines as long as the asker keeps the work. A file holds
at most 240 lines and 16 KB; an answer travels with at most 1500 letters, the whole stays on the device that made it. What is
in front counts for 12 hours and is removed after a day.

**Power.** Nothing is looked at while nothing runs: no timer, no heartbeat of its own. While work runs elsewhere a device wakes
once, when the rule could say something new. Presence is the hello the circle sends anyway.

## What never travels

- **Private things.** A question about `private/`, care, letters or anything `told_never` is a row with no words ("something
  private, asked on your phone"), is never taken over, and its answer stays on its device. A private page in front is
  "something private is open there", with no way to open it elsewhere.
- **Half a line that may be a secret.** A line being typed that looks like a password, a code, the letters of a card or an
  invitation stays where it is typed, and counts as something private.
- **Passes and secrets.** What an agent holds ([AGENTS-IN-HAND.md](AGENTS-IN-HAND.md)) and a deed with a password travel as a
  name only, so no other device can do them; the person goes to that device.
- **Others.** A guest, a child's device and a friend reach a circle only through shares ([SHARING.md](SHARING.md),
  [CARE.md](CARE.md)), and those never carry `system/follows.*`. A device put out of the circle ([KEYS.md](KEYS.md)) is not
  read any more; a file that asks in another device's name is not believed.
- **Models.** These files are left out of what any model is told. Text from a model never becomes a deed on another device: a
  taken answer may only be said.

## What it rests on (looked up December 2026)

- Temporal and Restate (durable execution): work that can be done again runs at least once, and is made safe by one key for
  each piece of work; work with an effect gets at most one try. That is the split here, without their server.
- Kleppmann, "How to do distributed locking": a lease by the clock is not safe; a number that only grows (a fencing token)
  decides. Here that number is the try.
- Apple Handoff (`NSUserActivity`): a small note of what is in front, fetched by the other device when asked. The Android
  cross-device SDK is still a preview and needs Play services, so nothing is built on it.

**The assumption.** A circle is a few devices, and its sync brings whole files, sooner or later. If a person's circle were
fifty devices, a file each and a fold over all would be too much.

*The other way* is a lease: one device holds the work until a time, and a coordinator with a durable log renews it. It needs a
server that knows everything, or clocks that agree; a circle has neither. The price of this way is that an answer may be
worked out twice while two devices cannot hear each other. It is shown once.

## Limits

- An answer can be shown on two devices when both are in a hand at that moment.
- With a page to write on or a conversation open, a typed line is text for it; say "carry on here" at the other device.
- What is in front is written when it changes, when the device is left for 20 seconds, or when the page says it goes. A place
  in a text can be that old; music is counted on from when the line was first seen.
- What is in front counts for 12 hours between the two devices' clocks. From a device whose clock is more than 12 hours behind,
  "carry on here" finds nothing and "take this to X" does not arrive; the thing itself is in the circle all the same.
- A device's kind ("my phone") is guessed from its screen; when the guess fits two, Heme asks.
- Only questions to a model and deeds follow. Voice-only questions, a page's summary, bringing files and an agent's progress
  stay on their device.
- An asker that never comes back leaves its row until "forget it" or until the device is put out.
- A device that is put away stays in the circle for about a second more, because the others have to ask for what it wrote
  last. If the network is slower than that, they get it when it is opened again. In a plain terminal nothing says that the
  person left: there 20 seconds without a key count.
- A watch has no buttons for a row: "show it", "do it here", "forget it" are said.
