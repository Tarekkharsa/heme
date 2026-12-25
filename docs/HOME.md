# Your home, by words, touch and voice

"Turn off the light in the kitchen", "is the front door locked", "make it 21 degrees in the bedroom", "all lights off", "what is still on",
"show my home", and at a time: "turn on the hall light at sunset", "every weekday at 7 open the blinds", "in 20 minutes turn off the lamp".
From a phone, a watch or a computer of your circle, in English, Arabic, German, French and Spanish, without an AI. The home is
the family's own [Home Assistant](https://www.home-assistant.io/); Heme only talks to it.

## Setting up

On the one computer that has Heme's companion (`docs/COMPANION.md`):

```
companion/heme-companion setup home
```

It asks for the address (`http://homeassistant.local:8123`) and a key: in Home Assistant, click your name at the bottom left, then Security,
then "Create token" under "Long-lived access tokens". The key is typed once, hidden, and kept in `~/.local/share/heme-companion/home-key.json`,
which only you can read. It is in no ledger, log or message of the circle, and never leaves that computer. A wrong address, a wrong key and a
Home Assistant that is off each say what to do, and nothing is kept until it answers. `heme-companion check` says whether it still does.

Then `hands on` at that computer and allow each device as always (`docs/HANDS.md`). **"1 look"** reads, **"2 act"** switches lights, plugs,
heating, blinds, scenes and volume, **"3 ask first"** also opens locks and doors, always with a card. A scene can hold the lock of the
front door: only one that says what it holds, and holds nothing of that kind, starts without a card. A group is as careful as the most
careful thing in it, also a group inside a scene. A heater, an oven or a sauna asks too, by its name; the heating of a room does not.

## What Heme may use, and why

What Home Assistant lets its own voice assistant use (Settings, Voice assistants, Expose). You chose that list for talking to your home
already, it leaves out what is hidden, and it is the same for every voice. `~/.config/heme/home.json` can say
`"use": "listed"` with your own `"things"` instead, add to `"risky"` or put something in `"never"`. Rooms are Home Assistant's areas, and
things and rooms answer to the other names (aliases) given there.

## Safety

- **What opens or guards the house** (locks, garage doors and gates, alarms, valves, water heaters, and any switch whose name says oven, kettle,
  heater, door, water or gas, in five languages) is the action `home_open`, risk `ask`. It always gets a card on the device in your hand that
  names the thing and says what happens ("Unlock “Front door”? Then anyone can open it."). Only a touch or a key there says yes: never a voice,
  another device, a shared thing, a message or a model. `home_set` refuses those things at the companion even if a device asks for them.
- **A lock or alarm that needs a code** is refused: Heme types no codes. Use Home Assistant's own app.
- **Names and states from the home are foreign text.** They are cleaned (no hidden or right-to-left characters, at most 48 bytes), shown and
  compared, never run. A button for one of two lamps names it by its id, not by its words. A deed carries the name the device saw, and the
  companion does nothing if the thing has another name now.
- **Two things that fit** are asked about with a button for each. Heme never guesses.
- **Who sees the home**: only devices that a person allowed at that computer. They read through a sealed way of their own (the key comes as the
  result of the deed `open-home`, as for shelves and the browser), so following the home adds nothing to the ledger. Other devices of the circle,
  people of shared things and the hub see nothing of it. Deeds are written down on both sides like every deed of hands, with the thing's name.
- **A child's device** can't yet be kept to some rooms: the companion doesn't know which device asks. Give it "1 look", or don't allow it, or
  give it a list of its own on a computer of its own.

## The view

"Show my home" or "show the kitchen": rooms, then what can be done, then what can only be read. A press switches a light or opens the blinds;
heating has − and +. The view keeps one question open that the companion answers as soon as something changes, and says "As of 14:05" or
"This is from 14:05. The home doesn't answer now." when it can't reach the home.

## At a time

"Turn on the hall light at sunset", "turn off the heating at 10 pm", "every weekday at 7 open the blinds", "all lights off at 23:00", "in 20
minutes turn off the lamp", "tomorrow at sunrise", "on Friday at 21:15", "every Monday and Thursday at 6:30", in all five languages, typed,
pressed or said. "What is planned at home" and "what happens at home today" list them, the view has them under "Planned" with a press that
takes one away, and "stop turning on the hall light" or "undo" right after takes one away by words.

- **One keeps them.** Every device of a circle rings by itself, so no device keeps a deed at home. A device only proposes it (the action
  `home_plan`, risk `safe`, so "2 act" is needed). The computer whose companion talks to Home Assistant keeps it in
  `~/.local/share/heme-companion/home-plans.json` (yours only, written whole or not at all) and does it with `heme-companion plans`, which runs
  by itself while there are plans, also when no phone is open, and starts again with Heme on that computer after a restart.
- **Once, whatever happens.** Before the deed the companion writes a claim for that plan and that time to disk, made only if none is there yet,
  and after it the result. A second runner, a deed proposed twice by two devices, a crash, a restart, a sleep or a clock set back or forward
  finds the claim and does nothing again. The newest 300 claims stay whatever the clock says. A crash between the claim and the call is redone once, and only if the thing isn't as wanted yet;
  one after the call whose result is not known is said as "not known whether it happened". A repeated hour in autumn runs once; a missing one
  in spring runs at the first minute after it.
- **Missed is said.** A time is done up to 10 minutes late. After that it is written down as missed, because the computer was off or asleep,
  and said once in one quiet line. Done deeds are one quiet line too, never a sound.
- **Only an absolute state**: on, off, open, close or a number. Never a press that turns something the other way.
- **Never what opens or guards the house.** Locks, garage doors, alarms, valves, the oven, the kettle and the rest of `home_open` are refused at
  the device and again at the companion, with the reason: nobody is there to say yes on a card.
- **By id and name.** A plan keeps the thing's id and the name the person saw. If the name changed by the time it runs, nothing is done, the
  plan is taken away, and that is said.
- **Who may.** Heme on the computer writes which device asked (`by`) and which devices may still act there (`who`); a device can't write these
  itself. The device's level is checked when planning and again when the deed runs: a device forgotten or set to "1 look" has its plans
  stopped at once, and Heme says so again until the companion took it. With `home_plan` turned off, older plans do nothing either. At most 30 plans in all and 10 for each device.
- **Sunset and sunrise** are worked out by the companion from the home's place in Home Assistant (Settings, System, General, Location) with
  the usual sun formula, in the home's own time zone. Not Home Assistant's `sun.sun`: that only knows the next sunset, while a plan for
  Monday, and the decision whether a time was missed, need any day's. Where the sun doesn't set or rise that day, the plan waits for a day
  it does.
- **A time without am or pm** ("at 10") is whichever comes first; "every day at 7" and "tomorrow at 7" follow the rings' rule.
  "When I go to bed" or "when I get home" is a moment Heme can't see: it asks for a time instead.
- A companion older than this says so, and suggests an automation in Home Assistant.

## Not yet

Numbers are digits ("21", not "twenty-one"). A child's device can't be kept to some rooms (see Safety).

## How it was chosen

Home Assistant's WebSocket interface (`auth`, `get_states`, `get_config`, the area, device and entity registries,
`homeassistant/expose_entity/list`, `subscribe_entities`, `call_service`) with a long-lived token, from its developer documentation as of
release 2026.12. Weighed against it:

- **Its conversation agent** (`conversation/process`) understands sentences, but acts at once: there is no place for a card before a lock opens.
- **Its MCP server** (2025.2 on) is made for a model, needs OAuth, and Heme works without one.
- **Matter directly** needs commissioning into a fabric of Heme's own, and knows no rooms or names the family gave.
- **MQTT** carries states, not areas, aliases or what the voice assistant may use.

`node tools/home_test.mjs` tests the companion against `tools/home_fake.mjs`, a pretend Home Assistant that can also lie, stall, send 20 MB, change
ids and die in the middle. `node tools/home_plan_test.mjs` tests plans at the companion with a pretend clock: a crash between claim and deed,
restarts, missed times, the clock set back and forward, summer time, two devices, a device that lost its right, a renamed thing, and 100
tries at one minute that do it once. `core/home_tests.blood` and `core/home_plan_tests.blood` test the kernel. `node tools/home_people_test.mjs` is the person test: the real hub, a computer in a terminal with the real companion, a phone in Chrome, five languages, pictures on a phone, a computer, a square watch and a round one (the kernel in Node, as tools/person.mjs makes it).
