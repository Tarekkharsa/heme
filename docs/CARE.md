# Letting somebody see what one ticks

Amal is 78 and takes tablets. She says once "Sara may see that I took my tablets", presses "allow", and Sara's Heme shows a quiet "Tablets 8:00:
ticked at 8:12". It is one shared thing of the kind `heme care 1` (`docs/SHARING.md`): no second protocol, no account, and the hub reads nothing
(`core/care.blood`, `core/care_desk.blood`, `core/care_tests.blood`).

## Who decides

Only the person it is about, at their own device. A sentence opens a card; only a touch or a key at that device says yes (`only_here`): not a voice
from another device, not a model, not the other person. The other person can ask, never switch it on:

| Said | Where | What happens |
| --- | --- | --- |
| "Sara may see that I took my tablets", "let Sara see my walk", "Sara may see that I'm up" | hers | The card below. "share my medicine with Sara" leads here too: medicine and routines are never shared whole |
| "ask Mum whether I may see her tablets" | his | A question in their conversation. It does nothing until she presses "answer" and then "allow" on her own device |
| "who sees my tablets", "who sees what" | either | Every person and what they see, and how to stop |
| "stop Sara seeing my tablets", "nobody may see my tablets", or "stop" on it | hers | Stopped at once on this device, without a question |
| "tell Sara if I haven't ticked my tablets" | hers | A second card for the one quiet notice, off until then |
| "no notices for Sara" | hers | Off again |
| "I'm fine", or the button | hers | Seen by everybody who sees her ticks |
| "I saw it", "♥" (buttons) | his | She sees "Sara saw it (8:14)" |

The same in Arabic, German, French and Spanish (`tools/said.py`, `CARE`; words in `tools/words.py`, `CARE`).

The card, word for word: "Let Sara see what you tick?", then "Sara will see: Tablets at 8:00, 20:00. Each day: ticked and when, or not yet." "And
when your Heme last had a connection, so that Sara can tell silence from a missing tick." "Not the names of your medicines, not your other things,
not the days before." "You can stop it at any time with one press, or by saying: stop Sara seeing my tablets. Sara is not told that you stopped
it." "This is not a medical device and not an emergency service. If something is wrong, call for help as you always would." On a watch it is one
line: "Sara sees: Tablets at 8:00, 20:00?".

With somebody she writes with already, the link goes into that conversation and Sara opens it there. Otherwise it is a link to give in any way, as for
any shared thing. Sara's card says what she will see, that "Not ticked doesn't mean not taken, and no news only means that the device is off or
offline", and that what comes from Amal's Heme is shown and never acted on.

## What travels

The state of the care widget, written only by her devices, from what she agreed (`care/NAME`, a file of her own circle that never goes to the room):

- for each agreed thing its name ("Tablets", or a routine's name) and its times today, and for each time whether it was ticked today and at which
  minute. Medicine names only if she chose them (`names` in `care/`, off by default; no sentence sets it yet);
- her time zone, her day, and the moment her device last wrote (`spoke`);
- when she last said "I'm fine"; and from Sara, when she pressed "I saw it" or "♥".

Nothing else: not the rest of the medicine list, not doses, no history (each write replaces the last), not the other widgets. Sara's side can write the
state as any shared thing allows, but only `saw` and `heart` mean anything there; her view of what she shares comes from her own widgets, and her
device writes its truth again when the state differs.

**When it writes:** when what it says changes (a tick, an undone tick, a new time), when a day begins, and once for each time that is still unticked an
hour after it, so that "not ticked yet, as of 9:01" can be said at all. Never for being there: that her device is in the room is heard live and kept in
memory only. A simulated year of a tick every morning and evening and a touch every ten minutes from 7 to 22 makes 1096 entries (about 0.9 MB before
the ledger folds), three a day, however often she is there.

## What each side sees

Times are hers, with "Times are Amal's: it is 9:40 there." when the zones differ. Each time is one of:

| State | Words |
| --- | --- |
| ticked today | "Tablets 8:00: ticked at 8:12" |
| done today, no time known (a routine) | "Walk: done today" |
| not yet due | "Tablets 20:00: due at 20:00" |
| due, not ticked, and her device was heard after the time | "Tablets 8:00: not ticked yet, as of 9:40" |
| due, and nothing heard since before the time | "Tablets 8:00: no news since yesterday 20:15" |

Then "Last news from Amal's Heme: 9:40.", and when anything is unknown "No news can mean that the device is off or offline. It says nothing about
Tablets." After two days: "No news for 2 days. Amal's Heme may be off or offline, or the sharing may have ended. It says nothing about Tablets." With
two devices of hers, one away: "anna-tablet: last news 7:31. A tick made there shows when it is back." A clock ahead: "Amal's clock seems 39 minutes
ahead, so these times may be wrong." (news is never later than now). "Amal: I'm fine (8:15)". Buttons "I saw it", "♥", "stop".

She sees "Sara sees whether you ticked:", "Tablets: 8:00, 20:00", "Not the names of your medicines.", "Nothing else: not your other things, not the days
before.", "Sara hasn't opened it yet." until Sara has, "Sara saw it (8:14)" or "Sara sends you a heart ♥", and the buttons "I'm fine" and "stop".

"Not ticked" is never "not taken", and silence is never either. A tick from yesterday is never shown as today's: a state of another day says nothing
about today. The view is drawn by the kernel for whoever looks, in their language and clock, by touch, keys, voice and screen reader (it is a widget
like any, so watch, round watch and right to left come with it); the file and the state stay as they are.

## The notice

Off by default, and only for exactly what she agreed to on its own card. One notice an hour after a time that isn't ticked, until four hours after; once
a day for each time; a quiet line, never an alarm:

- known: "Amal hasn't ticked Tablets 8:00 (8:00) yet. Not ticked doesn't mean not taken: perhaps only the press is missing."
- silence: "No news from Amal's Heme since yesterday, 9:05, so nothing is known about Tablets 8:00 (8:00). The device may just be off or offline."

On a screen that may be locked only "Amal: one thing isn't ticked yet. Open Heme to see." or "Amal: no news for a while. Open Heme to see.", shown as
a message (`letter-care…` in `heme_rings`). A device that just woke or reconnected waits ten minutes before any notice: until then it hasn't heard
what came while it slept, and would call that silence.

## Stopping, and what the other side then sees

She stops it with one press or sentence, at once, on her device, whether Sara's side can be reached or not. Her device leaves the room, forgets the
key and removes the widget; her other devices see the widget go through their circle and leave the same way. **Nothing is written to the room.** Sara
keeps the last state, then "no news since …", and after two days the line above that names the end as one possibility. Never "stopped", by whom, or
on purpose.

Why: an "Amal stopped sharing" is read by the person it is shown to, and a person who lives with somebody controlling may not be safe when that person
reads it. Silence looks like a phone that is off, which happens every day. A person who isn't in danger can simply tell. The cost: Sara can't tell a
stop from a broken phone, so she may worry or call, which is what we want her to do anyway.

Sara can stop looking ("stop" on it, then a card). Her side may say so: Amal sees "Sara no longer looks. Nothing goes to Sara now."

## Where it never goes

- **Models:** neither the care state nor what was agreed is in what any model is told, also a model on the same device (`files_for`, `care_private`).
- **The card's sealed copy:** the care state is left out (`care_state_file`); her device writes it again, and his gets it again from the room.
- **Logs:** "a notice", "begun", "stopped", never what or whose.
- **Locked screens:** the words above, without the thing or its time.
- **Changes:** a changed care widget is refused on the other side ("it shows only what was agreed"), "share it" on a care widget leads to the sentence,
  and it can't be shared whole to a third.

## What research changed

- Older mothers and their adult children disagree: the children want more monitoring, underestimate how much the mothers understand, and privacy is the
  concern named most (Innovation in Aging 2019, PMC6840614). So the person decides alone, on her device, and sees at any time exactly who sees what.
- A 2026 scoping review of 110 publications (The Gerontologist, doi 10.1093/geront/gnaf261) names loss of autonomy, privacy, eroded trust and less
  human contact. So: the smallest data, no history, "I'm fine" for her and a heart for him instead of more watching, and the notice off by default.
- The trials of medication reminders we found are small, and none tests a carer's alert on its own. So no claim that a notice makes anybody safer, and
  the words say it isn't a medical device.
- Research on technology in abusive relationships warns that cutting off surveillance can make things worse for the person; we could read only a
  snippet of it. The quiet stop is our own conclusion from that, above.

## Limits

- Ticks are what the person presses. Nothing here knows what anybody took.
- Two of her devices ticking the same list within seconds can lose one of the ticks: the medicine list is one value in the circle's merge. Care shows
  what the list says.
- Somebody who has the link (from her conversation or wherever she gave it) can read what Sara reads, like any shared link (`docs/SHARING.md`).
- After a stop, Sara's devices keep the last state and the key for a room nobody writes to.

## Tests

- `core/care_tests.blood`: what can be said of a time (zones, a wrong clock, a week off, an undone tick), the notice, what is read from outside; then
  Anna and Tom with two devices each through the hub model of `share_tests.blood`, which loses, repeats and holds back: the sentence, the card and
  its yes at the device only, the view on both sides, "I saw it", "♥", "I'm fine", asking in a conversation, the notice known and in silence and
  once, a quiet stop while away and what the other side then sees, the one who looks stopping, two devices of hers, five languages, a watch and a
  round watch, nothing written while both are idle, and a simulated year.
- `tools/care_test.mjs`: two browser profiles at the real hub, a phone and a computer, then each on the other screen and on a watch; pictures in
  `out/shots/care-*.png`.
