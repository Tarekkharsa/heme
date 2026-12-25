# What Heme knows about somebody, and what needs them

Two lists that a person can always open, on every device, in five languages: `core/know.blood` and `core/needs.blood`.
Both stand on one plain page (`core/roll.blood`) that works by finger, by keys and by voice.

## What you told me

- "Remember that Omar is allergic to nuts" writes one line down as it was said. No model is needed for it, and none rewrites it.
- "What do you know about me" opens the page: every line, each to be changed or forgotten. "What is Omar allergic to", "where is the
  key" and "what do you know about Lina" are answered from the lines, without a model. Nothing is guessed: every word of the question has
  to be in the line, or the line has to be about exactly that.
- A line that differs from an older one only in a number takes its place ("my shoe size is 43"). Anything else that is said about the
  same stays beside it, and one press takes the old one out. "Undo" works for all of it.
- "Forget everything about me" asks first. "Don't forget the dentist on Friday at 9" is an appointment and goes into the calendar.

| File | Who has it | Who is told |
|---|---|---|
| `notes/remembered.txt` | the person's own devices | an AI the person asks, with the question (`Desk.told`), the newest 40 lines |
| `private/remembered` | this device only | nobody |

A line with a password, a PIN or a code in it goes into the second file (`know.secret` in `tools/said.py`). The page shows what it is about
and three dots until it is pressed; a voice never reads it out; undo and the list of what happened name it without its words. It is a help, not
a safe: a line that doesn't say it is a password is kept like any other, and what was taken out stays in this device's ledger until old
moments are folded away. A file of either name that came from outside is ignored.

## What needs you

"What needs me", or the button above the prompt when something does. Nothing is stored for the list. Each look reads it from what it is
about, so a line goes away on every device as soon as it is done on one:

1. a device that wants to join, 2. what rings, 3. a child's question, for the parent's devices only, 4. agents that ask, 5. questions and
failures that computers report, asked again every 30 seconds while the page is open, 6. something shared that waits for a yes or no, 7. unread
messages, 8. work that stopped or an answer nobody read, 9. a wish that can be done now.

The list answers nothing by itself. A press goes to the place where the question lives, with the rules it has there: a yes that needs a touch still
needs one. A press counts only on rows that stood still for 0.7 seconds, so a list that changes under a finger isn't pressed by accident.
