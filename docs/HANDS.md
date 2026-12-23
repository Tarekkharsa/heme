# Hands: using your computer from your phone

This says how one of your devices may use another, what protects you, and what doesn't. The code is
`core/hands.blood` (who may do what) and `core/hands_wire.blood` (messages and checks). "Phone" is the device that
asks and "computer" the one that is used; any device can be either.

## In short

- Hands is off until you turn it on at the computer. Being in the circle gives a device nothing.
- You allow each device once, at the computer, after comparing six digits on both screens. Say yes on **both**.
- The computer has a list of named actions. Nothing outside it exists.
- A risky action shows a card on the phone with exactly what will be done. Only a touch or a key says yes.
- "Stop" on any device stops everything. Turning hands off at the computer does too, at once.

## What it protects against

Every device of the circle holds the same circle secret. So this assumes that one of them is hostile: an old tablet
somebody else has now, or an invitation that leaked. Such a member can read, hold back, change, repeat and invent any message, under
any name. It can't:

| It tries to | Why it fails |
| --- | --- |
| be your phone | requests are signed with a key that never leaves the phone |
| get between the two while you connect them | the digits then differ, except once in a million tries, and there are five tries in ten minutes |
| take the place of a device you allowed | a known device's key is never replaced: you have to forget the device first |
| send a request again, later, or to another computer | each request holds a number the computer made for it, good once and for 60 seconds, and both devices' ids and keys |
| change an action or an argument, or remove the mark "planned from outside text" | all of it is under the signature |
| get a yes to something else | the phone writes the card's text itself from what it asked for, and says no if the computer's text or request differs |
| use old requests after a restart | open numbers aren't kept, and new ones never repeat |
| read passwords, arguments or results | they are sealed with a key only the two devices have |
| fill the ledger or the memory | every list has a limit, and lines that anybody can cause are at most eleven a minute |

## What it doesn't protect against

- **An unlocked phone in the wrong hands.** It can do whatever you allowed the phone to do, and say yes to cards. Give a phone the
  lowest level that is useful, and use its screen lock for cards. The computer can't check that the phone asked for the lock.
- **A phone or computer that is itself taken over.** A bad phone can say yes without you. A bad computer can do anything it likes to itself, lie
  about results, and read what you send it.
- **Being annoyed.** Any member of the circle can say stop, hold messages back, use up the five tries, or keep a device waiting. It can
  prevent, not do. If it goes on, make a new circle without that device.
- **Being watched from outside the content.** A member sees that two devices talk, when, and how much. The names of devices, what the computer offers and how the
  level is set are not hidden from the circle.
- **Letters that look alike.** Invisible characters, and those that change the direction of text, are written out on a card. A Cyrillic "а" in an address
  looks like a Latin "a" and is not marked. For device names, look-alikes of devices you allowed are called out.
- **A bad helper.** What an action does is up to the helper program on the computer. An action marked `safe` that isn't safe runs without a card.
- **Somebody who can read the computer's or phone's save.** It holds the device's private key.
- **Mistakes in the cryptography.** Ed25519, X25519, ChaCha20-Poly1305 and SHA-256 come from Blood's standard library, which its makers say has not been
  audited. Nor has this protocol.

A device you lose: choose "forget" at every computer that allowed it. That is enough to take its hands away. It still is in the
circle and can read the circle's files until you make a new circle.

## Connecting two devices

```
phone                                          computer
KNOCK    key, name, commitment to number P ->
                                            <- NONCE    key, number C, the commitment (signed)
REVEAL   number P, number C (signed)       ->
         both show six digits
                                               a person presses allow and picks a level
                                            <- ALLOWED  level, everything agreed on (signed)
a person says the digits are the same
```

The digits come from a hash over both ids, both keys, the name and both numbers. The phone is bound to its number before
it sees the computer's, and shows it only afterwards, so nobody can pick numbers until the digits fit. The computer
counts a try when it answers a knock, not when digits appear: whoever starts over early would otherwise have endless tries.

- One at a time. The first answer has 10 seconds, the person two minutes.
- Five tries in ten minutes. Turning hands off and on at the computer starts the count anew.
- **The phone asks too.** Without that, someone in the middle could tell the phone "allowed" while you still look at two different numbers.
- A press in the first 0.7 seconds after the digits or a card appear doesn't count: it was meant for something else.
- Names are shown without control or invisible characters, at most 32 characters long.

## Asking for something

```
phone                                          computer
CALL     one-time key                      ->
                                            <- NUMBER   the one-time key, the computer's own one-time key
REQUEST  action, arguments, outside mark   ->  checks its own list, the level, the limits
                                            <- CARD     card number, hash of the request, text   (risky actions only)
YES      card number, both hashes          ->
                                            <- ANSWER   accepted, refused, done, failed or cancelled
```

- "The number" of a request is the computer's one-time X25519 key. It is made from fresh randomness, the count of starts and a counter.
- REQUEST, CARD, YES, NO and ANSWER are signed, then sealed with a key from both one-time keys. The keys are forgotten afterwards, so
  a device stolen later doesn't open old conversations.
- What is signed starts with `heme hands 1`, the kind of message, both ids with their lengths, both keys and the length of the rest. Every
  text inside has its length before it. So two different requests never have the same bytes.
- A YES names the card's own number, the hash of the exact request and the hash of the text that was shown.
- The phone never sends a request a second time by itself. "No answer came" says that it may have been done all the same.
- STOP, "I give up connecting" and "something changed here" are not signed. All they can do is stop something or cause a question.

## Who may do what

| Level | `look` | `safe` | `ask` | planned from outside text |
| --- | --- | --- | --- | --- |
| look | yes | no | no | no |
| act | yes | yes | no | no |
| ask | yes | yes | with a card | with a card, whatever it is |

The computer decides from its own list. It refuses: unknown actions; unknown, missing, repeated or wrongly ordered arguments; control
characters; an argument longer than its `max`; a card that would be too long to show whole. The list and the level are
checked again when a waiting deed starts.

## The list of actions

One JSON record per line from the `offers` helper: `{"name","risk","about","args":[{"name","about","max"}]}`.

- `name` and `risk` are needed, and so are an argument's `name` and `max`. Unknown or repeated fields make the line count as wrong.
- Names start with a small letter; then small letters, digits, `-`, `_` and `.`, at most 40 in all.
- `max` is in bytes of UTF-8, at least 1. More than 4,096 is taken as 4,096.
- At most 64 actions, 8 arguments each, 8 KB a line, 24 KB together.
- A wrong line is left out and called out. Of two actions with the same name neither counts.
- An argument named `secret` or `password` is whole on the card and dots in every record and on the computer's screen.

## Shelves

Looking into shared folders (`docs/BRING.md`) needs more room and more questions than deeds have. So a deed only opens the door:

1. A computer that has shelves offers `open-shelves`, risk `look`. A device does it like any deed: signed, checked against the level, sealed.
2. The result is a fresh key of 32 bytes, as hex. It is never shown and never written down. A new one replaces the old one.
3. Every question goes as `Link.ask` kind `shelf`, text `N\n` + base64, and is answered with status 200 and base64. Both are sealed with
   ChaCha20-Poly1305. The keys are HMAC-SHA-256 of the given key over `heme shelf 1 ask` and `heme shelf 1 answer`. The nonce is N, and both
   ids with their lengths, sender first, are bound to it. Inside an answer the first byte is the status, then comes the JSON.
4. N grows with each question. The computer ignores a number it has seen or passed.
5. Without a good key the computer answers status 0 and `key`, whoever asks. The phone then does the deed again and repeats the question.

The computer forgets the key after 30 minutes without a question, and at once when hands go off, the device is forgotten, its level
is taken away or its signing key changes. What is under way then gets no answer. Any level is enough, because shelves can only be read.

A hostile member of the circle can hold these messages back, or send `key` to make the phone ask for another one. It sees who
looks, when, and how much. It can't look itself, read a name or a file, change an answer, or play an old question again.
Unlike with deeds, one key serves many questions: somebody who takes it out of a running device can read what was sent with it.

The browser of a computer (`docs/WEB.md`) is lent the same way: the deed is `open-web`, the kind `web`, and its key is its own. It isn't only
reading, but it reaches the internet and nothing at home, so any level is enough there too.

## Limits

| | |
| --- | --- |
| devices allowed at a computer, computers a device uses | 16 each |
| requests from one device | 20 a minute, one running at a time, 4 waiting for at most a minute |
| cards from one device | 4 open, two minutes each |
| all arguments of a request | 12,000 bytes; a card's text 6,000 |
| a result | 16,000 bytes, then cut and marked |

## For whoever connects this to the rest

1. At a start: `load_hands(raw) ?? Hands.new()`, then `set_seed` with 32 fresh random bytes and `Link.id`. Then save, before any message is
   sent: the count of starts is in the save. `take_dirty` says when to save again.
2. The save holds a private key. Keep it in the device's own store, never in a file of the circle or in the ledger.
3. Every `Send` goes out with `Link.ask(to, "hands", text)`. Answer every incoming ask of kind `hands` at once with an empty text, or the link
   runs out of open questions. An empty or failed answer needs nothing. Pass each message to `receive`.
4. On `Digits`, show them with "same" (`allow(to, level, now)`; the level is ignored here) and "not the same" (`refuse(to)`).
5. On `Card`, show all of `text`, scrolling if needed. Never cut it. Call `yes` only for a touch or key on that card, after the screen
   lock where there is one. `yes`, `allow` and `turn(true)` are only for this device's own keys, mouse and screen: never for words, widgets, agents or
   keys that arrive by steering. This module can't see where a call comes from.
6. On `Do`, start the helper with `json` and always call `finished`, also when it fails or takes too long: the device's next deed waits for it.
   After every `receive`, `stop`, `turn`, `allow` and `forget`, end the helpers whose id is no longer `doing(id)`.
7. A result's text is from outside. Show it, but never let it be instructions for an agent. An agent that read it plans with `foreign: true`.
   A result that begins with `heme-code: ` is a code to scan: the rest of that line goes into a QR picture, the lines after it are words. It can hold a password.
   So it is shown in a panel of its own on the device that asked, for at most ten minutes, and never spoken, kept as an answer or written in the ledger.
8. The key that stops everything calls `stop`. It also turns hands off on the device where it is pressed.
9. Write every `Say` in the ledger. Never write a card's text or `json` there: they hold secrets in full.
10. Call `tick` about once a second.
