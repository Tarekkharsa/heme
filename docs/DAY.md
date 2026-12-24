# The day: where was I, anchors, the look back

Three helps for an ordinary day, without a model, in the five languages, by touch, keys, voice and screen reader, on a watch, a
phone and a computer (`core/day.blood`, `core/day_anchor.blood`, `core/day_week.blood`; tests in `core/day_tests.blood` and
`tools/day_test.mjs`). They are helps, not treatment: no screen says they help memory or attention.

## Where was I

"Where was I", "what was I doing", "I lost my thread", "I got distracted" (and the same in Arabic, German, French and Spanish) answer
from what the device already holds, newest first, at most three, each with a button that goes on exactly there:

- a thread kept by hand ("I'm in the middle of the taxes", "remember I'm doing the tax letter"), tied to the page, list or thing
  that was in front, and given back with it;
- a routine at its step, a running timer with the time left;
- a page written on or a list changed in the last 36 hours, from the ledger, by the person on any of their devices;
- a conversation whose newest message is somebody else's (who, never what), a message half written.

"Go on with the taxes" goes there; "the taxes are done" lets the thread go. When two fit ("the tax"), Heme shows both and asks; it
never picks one silently. Nothing comes by itself: no card, no ring, no notification.

**Kept where.** Threads are lines in `system/threads` (at most 12, finished ones dropped after 8 days), so they follow the person
round their own sealed circle, from the watch to the computer. `files_for` leaves the file out of what any model is told, also one on
the same device; the log says that a thread was kept, never its words. Private things (`letters/`, care, anything `told_never`) are
named at most by who, never by content.

*The other way* was a "resume card" that offers the last thing whenever the person comes back. It rests on the assumption that an
unasked card helps more than it distracts; for a person whose attention is the problem, it is one more thing on the screen, so the
answer comes only when asked.

## Anchors

A habit can hang on a prayer ("after fajr I want to read"), sunrise or sunset, another routine ("after my morning routine I want to
stretch"), or an appointment ("after school", from the calendar or the timetable). What was there before: the words ("after
breakfast", the prayers, "school", "work") were kept as a label only, and nothing rang.

- **Prayer and sun.** Heme works out the next ten days from the prayer-times cell of where the person lives (20 minutes after the
  prayer, the sun itself for sunrise and sunset) and writes them into the routine as moments in UTC (`keep moments`, `on anchored`).
  The cell rings at those moments. Because they are UTC, a clock change moves nothing; the zone and the day are part of a mark that is
  checked every 30 seconds, and the moments are written again when it changes. A day without such a time (the sun doesn't set, a prayer
  has no value) has no moment, so nothing rings that day; beyond 65° the cell's own rule of 65° applies. No place yet: Heme says it
  needs one, with the button that asks.
- **Another routine.** When it ends (done or "I did my morning routine"), Heme offers the next one with a "start" button.
- **School and appointments.** The end of the calendar entries named so (an hour when no end is written), or the last lesson of the
  timetable and 45 minutes. Without either, Heme says it won't ring until it has a time.
- Writing the moments is quiet: not on the screen, not in undo, not in "what changed".

*The other way* was an `after:` field in the ring contract, resolved by the kernel at every look. It rests on the assumption that every
body evaluates rings live; bodies that hand moments to the phone's own alarm need absolute times, which routine moments give.

## The look back

"How was my week" at any time gives a short page: what went well (routines done and on how many days, lists finished or things ticked,
people written to, pages written, threads finished), at most one thing that may not fit ("“Walk” was done on Monday only. Move it to
Monday?", with a button; "undo" brings every day back), and next week's calendar. Never a score, a streak or what was missed.

The first time it was wanted, it asks once whether to have it ready each week, on a day the person picks. On that day, once, on a quiet
screen by day (the same rule as wishes that wait: 7 to 22, not in a call, only over an empty screen, never over a reminder) one line
says it is ready, with "show me" and "not now". It never rings. "No more look back" stops it. A watch gets the page without the question
and without empty lines; the question waits for a bigger screen.

*The other way* was a weekly notification. It rests on the assumption that a person wants to be reached; the look back is for them,
so it waits where they already are.

## What it rests on (looked up December 2026)

- Habits take a long and varied time: a median of 66 days to automaticity (18 to 254) in Lally et al. 2010, and a single missed day
  didn't matter; a 2024 review (Singh et al., *Healthcare*, PMC11641623) found medians of 59 to 66 days and a range of 4 to 335. Hence
  no counter of days in a row, and a missed day is never mentioned.
- A broken streak lowers motivation (Silverman and Barasch, 2023). Hence no streaks.
- Memory for goals (Altmann and Trafton, 2002): an interrupted task is found again through cues, and a cue laid down before the
  interruption shortens the way back. Hence "I'm in the middle of …" and the tie to what was in front.
- External memory aids are widely used and promising in small studies, but the evidence is thin; nothing here claims a medical effect.

## Limits

Routines kept before this keep their old source, without moments or weekdays, until changed. Lessons are taken as 45 minutes. Calendar
ends are turned into UTC with today's zone and worked out again each day. Threads go round the circle only as far as `system/` does.
