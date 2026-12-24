# Messages

Writing to somebody who has Heme too, and a message that rings while Heme is closed. A conversation is one shared thing
(`docs/SHARING.md`): no second protocol, no account, and the hub reads nothing. To somebody without Heme the phone's own
message app stays the way (`core/outside.blood`).

## In words

| Said | What happens |
| --- | --- |
| "write to Sara: I'm late", "tell Omar dinner is at 8" | The first time: what a link means, then the link to give in any way (a text, a mail, a QR code). After that a sentence is enough |
| "read me my messages" | What is new, the oldest first; then it is read |
| "answer her: yes" | To whoever wrote last |
| "a family chat", "a group called Dinner" | One link for several people |
| "send my shopping list to Sara" | A list, a reminder or an appointment. The other side takes it with one press, and "undo that" takes it back |
| "Sara may see that I took my tablets", "ask Mum whether I may see her tablets" | Letting somebody see what one ticks, or asking for it: it goes in the conversation and does nothing until the person it is about presses yes (`docs/CARE.md`) |
| "block Sara", "leave the conversation with Dinner", "delete my conversation with Sara" | One sentence each, and a card says what it does to the other side |
| "always wait for messages", "wait for messages only while charging", "stop waiting for messages", "do messages ring when Heme is closed?" | How a phone waits while Heme is closed, below |

The same in Arabic, German, French and Spanish (`tools/said.py`, `LETTERS`).

## The conversation

- **Large plain bubbles**, who wrote and when. One's own on the right, from the left in Arabic. Ready words to press under them ("yes", "on my way"), a field
  and a speak button. On a watch: the newest, and the ready words.
- **Truthful.** "in the letterbox" once the hub said that it keeps the sealed message for the other side, "sent" once a device of somebody else was
  here and has it, "arrived" once a device of the other person said so in the conversation, "read" once they had it on the screen or heard it read aloud.
  "waiting" otherwise: a hub that keeps nothing was handed nothing. Never more than is known, and never "arrived" on the hub's word (`docs/SHARING.md`, "The letterbox"). With several people: "arrived for 2 of 3". A message that was pushed out of the shared state before anybody had it says so.
  A device that is hidden (a phone that is put away, the body's `HANG_UP` key) reads nothing.
- **Waiting.** While the other side is away, it says so, and where the message waits: in the letterbox, so that this device needn't stay on, or on this
  device when the hub has no letterbox or a full one. With a letterbox it says so only while something hasn't arrived.
- **What others write is text from outside**: marked, never acted on by an agent, and no button does anything without a yes on this device.
- **On every device of both**: each person's devices take it from their own circle.

## What is kept

The shared state holds the newest 12 messages, the marks of who has what, and whatever is still to be taken; that keeps every change small (each one is in the
ledger twice, before and after). Older messages go into files of their own on each device, written once each (`letters/NAME/DEVICE-N`). 5,000 messages
keep the ledger small (`letters: 5,000 messages…` in `core/letters_tests.blood`).

## While Heme is closed

There is no push service: Heme uses neither Google's nor Apple's, and so no account. What that costs:

- **A message reaches a device only while it can reach the hub.** A phone may keep one quiet connection to the person's own hub while Heme is closed:
  by default only while it charges (no battery cost), or always when the person says so. "Always" costs clearly more battery, because the
  connection stays up all day and the kernel says hello to the other devices every 3 to 12 seconds. Android shows a small note while it waits; that is its rule.
- **The two sides needn't be there at the same time.** The hub keeps the conversation's newest state in its letterbox, sealed, for whoever comes
  later (`docs/SHARING.md`, "The letterbox"). A message written while the other person's devices are all away lies there, and the writer may close Heme.
  At a hub without a letterbox (one from before, the one on Cloudflare) or a full one, it waits on the writer's devices and crosses when one of each is
  there at once, and the screen says which of the two it is.
- **A phone that waits says less.** A device nobody uses leaves a conversation's room once the letterbox holds everything, and the hub tells it when
  something comes. The hello of the person's own circle, every 3 to 12 seconds, is still there; what `Keep.java` would need to wait without it is in
  "Waiting made cheap" there.
- **Android** (`Keep.java`, foreground service of type `remoteMessaging`): Android lets it begin only right after Heme was seen, after a restart or after an update.
  So plugging the cable in while Heme is closed doesn't start it; it begins the next time Heme is left on the charger. It ends when the cable comes out.
  A phone's own battery saver or "Force stop" ends it too.
- **iPhone**: Apple lets an app stay connected only with its push service. Heme hears of a message while it is open and for the few seconds after it was left.
- **A page** can't be called while it is closed without a push service. While it is open in a tab that isn't looked at, a message is a notice of the system,
  if allowed. The Notification Triggers API, which would have let a page set a reminder ahead, ended as an origin trial and was not launched.
- **Windows**: while Heme runs and another window is in front, a note at the tray.

A message is a line of `heme_rings` whose key begins with `letter-` (`docs/DESIGN.md`, Rings): bodies show it once, quietly, as a message and never as an
alarm, and `done` on it marks it read.

## Reminders after a restart

Before the first unlock after a restart Android can't read the app's own storage. `Rings` keeps a copy of the times in the device's storage with the
title in place of the words, and `Alarm` is direct-boot aware, so a reminder rings then too and tells nobody what it is for. What rang and what was pressed
meanwhile counts after the unlock.

## Not covered

- Everybody who has a conversation's link holds the same key: a person in a group could write a message that claims another's name. Each person's
  messages are not signed by them.
- Somebody who opens a link without having said their name is shown by their device's name.
- A reminder sent as a thing is taken only if it has a time.

## Better

The letterbox is built (`docs/SHARING.md`). What is still better: a person's second device learns of a new conversation only when it meets the first one,
since the circle itself has no letterbox; a phone still says hello to its circle every few seconds; and every device of a conversation holds the same
key, so no message is signed by its writer and no key moves forward. The last is described at the end of "The letterbox".

## Tests

- `core/letters_tests.blood`: 2 and 3 people through a hub that loses, repeats and holds back; a stranger's text; a list taken and undone; block, leave
  and delete; five languages; keys, touch, a watch and a screen reader; 5,000 messages; waiting while closed.
- `core/share_box_tests.blood`: people who are never there together, and a hub that loses, repeats, turns round, holds back and puts old boxes back.
- `tools/letters_test.mjs`: two Chrome profiles and two kernels at the real hub. Tom writes and closes his browser, then Anna opens hers and has it;
  with pictures of the letterbox on both sides, a phone, a computer, a watch, Arabic and a group.
- `tools/android_test.py --part letters`: Tom in a terminal and the phone at the hub; a message rings quietly while Heme is closed on the charger; "read"
  on it reaches Tom; always and never; a reminder before the first unlock.
