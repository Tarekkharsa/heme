# The companion: ears, voice, hands and an AI on a computer

`companion/heme-companion` is one command that a Heme device on someone's normal computer starts to hear, speak, act and think.
It needs Node 24 and nothing else, except for Kokoro's libraries, which `setup` fetches after a yes. Ideas and parts of
the code come from [Relay](https://github.com/Tarekkharsa/relay-voice) (MIT, same author).

```
companion/heme-companion setup    # choose what is allowed; downloads only after a yes
companion/heme-companion check    # what works on this desktop, what does not, and what fixes it
```

## How the terminal body starts it

One process for each job, without a shell: `execve(".../companion/heme-companion", ["heme-companion", KIND], environ)`.
Write the input to its stdin, close stdin, read stdout to the end, then read the exit status.

| Command | stdin, at most | stdout | Give up after |
| --- | --- | --- | --- |
| `ears` | a WAV, 10 MB (5 minutes at 16 kHz) | the words, one line, empty when nobody spoke | 270 s |
| `voice` | `VOICE SPEED\n` + text, 4,000 bytes of text | a WAV, 24 kHz mono 16-bit | 390 s |
| `think` | a question, 256 KB | the answer | 280 s |
| `offers` | nothing | one JSON record per line | 30 s |
| `do` | one JSON record, 64,000 bytes | text for the person, about 8,000 bytes | 310 s |
| `needs` | nothing | one JSON record per line, at most 50 | 120 s |

- **Exit status 0 is done.** Anything else is failure, and then stdout holds the reason in words a person can read. stderr is for developers.
- **Pass the environment on.** The desktop is found through `HOME`, `PATH`, `XDG_RUNTIME_DIR`, `DBUS_SESSION_BUS_ADDRESS`, `DISPLAY`,
  `WAYLAND_DISPLAY`, `XDG_CURRENT_DESKTOP`, `XDG_SESSION_TYPE` and `SWAYSOCK`. A body started over SSH has none of these, and then little is offered.
- **To stop a job, send SIGTERM.** It takes everything it started with it. After SIGKILL it cannot. What was asked for a time, such as a power mode, goes on: see below.
- The limits are long because models may have to load. Normal jobs end by themselves much earlier, with their own limits.
- `offers` lists only what is allowed and also works on this desktop. Ask again after `setup`.
- A body uses `think` only when `~/.local/share/heme-companion/thinks` is there, which `setup ai` writes and removes, and when no `--model` was named.
- To warm up, start `heme-companion serve --idle 1800` when hands are turned on. It is not needed: the first `ears` or `voice` starts it.
- `heme-companion plans` does deeds at home planned for a time. `do` and `offers` start it by themselves when there are plans, and it ends when
  none are left. `plans --once` does what is due now and ends.

**`do` checks the request, not the right to make it.** Who may ask, the level, and the yes on a card for `ask` are the
Heme device's work, before it starts `do`. What `do` does check, whatever happened before: the action exists, is on and works here;
exactly the listed arguments; text, not empty, within `max` (counted in bytes); no line breaks, control characters or invisible
characters that would make the card show something else than what happens.
For `home_*` actions Heme also writes two fields of its own next to `args`: `by`, the device that asked, and `who`, the devices that may still
act here, so that plans of a device that may not any more stop.

## Files

| Where | What |
| --- | --- |
| `~/.config/heme/hands.json` | what is allowed |
| `~/.config/heme/home.json` | which things of Home Assistant Heme may use, and which always ask ([HOME.md](HOME.md)) |
| `~/.local/share/heme-companion/home-key.json` | Home Assistant's address and key, readable by you only |
| `~/.local/share/heme-companion/home-plans.json`, `home-plans/` | deeds at home planned for a time, readable by you only, and one claim and result for each time ([HOME.md](HOME.md)) |
| `~/.local/share/heme-companion/agent-passes.json` | the pass of each agent started from a device: where, until when, and why it ended ([AGENTS-IN-HAND.md](AGENTS-IN-HAND.md)) |
| `~/.local/share/heme-companion/door/` | the key of each AI program that may ask, and questions and answers on their way ([AI-DOOR.md](AI-DOOR.md)). Readable by you only |
| `~/.local/share/heme-companion/service-keys.json` | your keys for services on the web, each for one host ([SERVICE-KEYS.md](SERVICE-KEYS.md)). Readable by you only |
| `~/.config/heme/companion.json` | which ears and voice, and where to look for what waits |
| `~/.local/share/heme-companion/` | Hex, Kokoro, the small AI, the key for T3 Code, the desktop's token for typing |
| `~/.local/share/heme-companion/keep/` | what ends by itself: which process, until when, and what to put back. Never a password |
| `$XDG_RUNTIME_DIR/heme-companion/` | the socket, and sound on its way through a program |

A settings file that somebody else owns or may write to is refused. Without `hands.json` nothing is allowed.

### companion.json

```json
{
  "ears": { "kind": "command", "run": ["whisper-cli", "-m", "/models/base.bin", "-nt", "-np", "-f", "{wav}"], "seconds": 60 },
  "voice": { "kind": "command", "run": ["piper", "--model", "/models/voice.onnx", "--output_file", "{wav}"] },
  "think": { "kind": "own", "model": "gemma-4-e2b-q4_0.gguf" },
  "needs": { "t3": true, "run": [["my-reminders"]] }
}
```

- `ears.kind`: `hex` (`model`, `language`; with `"app": true` it uses the Hex app when that is open) or `command`. Without `{wav}` the program gets the WAV on stdin.
- `voice.kind`: `kokoro` (`voice` is used when a device asks for one that does not exist), `command`, `espeak` or `none`. A program gets the text on
  stdin, and may use `{voice}`, `{speed}` and `{wav}`. Any common WAV is fine; it is converted.
- `think.kind`: `own` (the small AI, `model` is its file), `command` (`run` gets the question on stdin and prints the answer, `seconds`) or `none`.
- `needs.run`: programs that print the contract's lines. One that fails does not stop the others.

### Your own actions

```json
{
  "actions": { "volume": { "on": true }, "web_search": { "on": true, "risk": "safe" } },
  "own": [{
    "name": "lights", "about": "Turn the desk lamp on or off", "risk": "safe",
    "args": [{ "name": "state", "about": "on or off", "max": 3, "only": ["on", "off"] }],
    "run": ["lamp-control", "--state={state}"], "seconds": 10
  }]
}
```

No shell is involved and each value stays inside one argument. A value that begins an argument may not start with a dash, unless a `--`
stands before it. `only` lists the values that count. Without `risk` it is `ask`. Refused: an argument as the program itself, inside the text of a script (`sh -c`, `python -c`
and others), or handed to `ssh`, which gives it to a shell on the other side.

## The actions

`look` only tells something. `safe` is small and easy to undo even when a word was misheard. `ask` shows a card each time.
The question behind each risk was: what is the worst a misheard sentence, or a model that a web page tricked, can do with this?

| Action | Risk | At first | Why |
| --- | --- | --- | --- |
| `list_apps` | look | on | Tells which apps are installed. |
| `open_app(name)` | safe | on | Opens at worst an unwanted app. Exact name only, no arguments. Terminals are refused, because they can run anything (`"also": ["app-id"]` allows one). |
| `find_files(words)` | look | on | Names of documents, only in listed folders. |
| `open_file(path)` | safe | on | Only shows a file. Only listed folders, links followed first, no hidden files, and only documents, pictures, sound and film: no scripts, app launchers, web pages or macro documents. |
| `open_url(url)` | ask, or safe if you choose | on | A visit sends the address to a site, signed in as you, and could carry private words. http and https only; no names in front of the site; nothing inside your own network. |
| `web_search(words)` | ask, or safe if you choose | on | Sends the words to a search engine (`"url"` picks another one). |
| `media(what)` | safe | on | At worst a pause or the wrong song. |
| `volume(change)` | safe | on | Up by at most 20 points at a time, so "ten" heard as "hundred" hurts nobody. |
| `type_text(text)` | ask | on | Nobody can be sure which window is in front: a chat, a form, a terminal. One line, never Enter. |
| `press_keys(keys)` | safe | on | Arrows, page up and down, home, end, next and previous tab, alt+tab. These only move. |
| `press_other_keys(keys)` | ask | off | Enter sends and runs; others close, delete or log out. `companion/lib/keys.js` says why each stays out of the harmless list. |
| `list_windows` | look | on | Titles can hold names or subjects. |
| `focus_window(title)` | safe | on | Does nothing when more than one window fits. |
| `lock_screen` | safe | on | Loses nothing. |
| `notify(text)` | safe | on | Words under the name Heme; tags and links in them do not work. |
| `hardware` | look | on | Only reads. The names of the five busiest programs are in it. |
| `power_mode(mode, for)` | safe | on | At worst the computer is slower or its fan louder. |
| `brightness(what, percent)` | safe | on | The screen never goes below 5 percent, so it can always be read. |
| `radio(which, state)` | ask | on | It can cut off a keyboard, headphones or a download. |
| `keep_awake(for, why)` | safe | on | Costs some battery and ends by itself. |
| `sleep` | ask | on | Work and downloads pause, and nobody can wake it from another device. |
| `share_internet(for, this_computer)` | ask | off | Whoever has the password is on your internet, and can reach your home network through this computer. |
| `stop_sharing` | safe | on | Only ends what `share_internet` began. |
| `look_at_screen(question)` | ask | off | The picture can show passwords. It goes only to the program you set as `"run"` with `{image}` and `{question}`, and is deleted after. |
| `start_thread(project, task)` | ask | off | An agent works on your code and costs money. It starts in T3 Code's "approval required" mode unless `"mode"` says otherwise. |
| `run_command(command)` | ask, always | off | Can do anything you can. One program with quotes, no shell: `;`, `|`, `$( )` and the like are refused. |
| `home_look`, `home_watch` | look | off | What is at home, from Home Assistant: only what you let Heme use. `home_watch` answers when something changes, or after 25 seconds. `setup home` turns these six on ([HOME.md](HOME.md)). |
| `home_set(thing, called, to)` | safe | off | Lights, plugs, heating, blinds, scenes, volume. Refuses whatever opens or guards the house, and a thing whose name is not `called` any more. |
| `home_open(thing, called, to)` | ask | off | Locks, doors, gates, alarms, water and heat. Never a code. |
| `home_plan(thing, called, to, when)`, `home_unplan(plan)` | safe | off | A deed of `home_set` at a time, kept and done once by `heme-companion plans` on this computer. Only an absolute state, never what `home_open` does, at most 30 plans. Refused without `by`, which only Heme on this computer writes. |
| `agents_look`, `agents_watch`, `agent_read(agent)` | look | off | What T3 Code's agents do, what they ask, and what one said. `agents_watch` answers when one changes, or after 25 seconds. `setup t3` turns these on ([AGENTS-IN-HAND.md](AGENTS-IN-HAND.md)). |
| `agent_answer(agent, question, asked, choice)` | safe | off | Answers a question with one of its own choices, only if the question still has that id and those words. Never a command's approval: T3 Code does not let outside programs give that. |
| `agent_stop(agent)` | safe | off | T3 Code's Stop button. |
| `agent_send(agent, words, ticket)`, `agent_start(project, called, task, hours, may, ticket)` | ask | off | Cost money. A start has a pass that ends by itself; the ticket makes a retry arrive once. |
| `ai_door_watch` | look | off | Carries what AI programs on this computer ask to this computer's own Heme, and its answers back. Never offered to another device. `setup door` turns it on ([AI-DOOR.md](AI-DOOR.md)). |
| `service_keys`, `service_key_keep(host, key)`, `service_key_forget(host)`, `service_get(url, how)` | look | off | Keep your keys for services and read from a service with its key, for this computer's own Heme. The key is never answered. Never offered to another device. `setup keys` turns them on. |

`risk` in `hands.json` can always raise a risk. It lowers only the two that say so.

What windows, files and programs answer is foreign text. The device should treat it that way: "when the agent has read text from outside, every action is `ask`".

## The hardware

Linux only so far, and always without root: through the system's own services, which let the person who sits at the computer do these things.
Each action is offered only when its service runs and this computer has the part.

| Action | Through | Good to know |
| --- | --- | --- |
| `hardware` | `/sys`, `/proc`, UPower, and the services below | First words for a person, then an empty line, then lines of `name: value`. The names stay the same; a value can be `unknown` or `none`. Watts are what the battery gives, so a computer on a cable says `unknown`. The kernel does not say how much energy each program uses, so `top_1` to `top_5` go by processor time. |
| `power_mode` | power-profiles-daemon, or TuneD | `saver`, `balanced` or `fast`; `for` is `always`, a time, or `while PROGRAM runs`. `back` ends one early. |
| `brightness` | logind | `screen` or `keyboard`, 5 to 100, `up` or `down`. Screens on a cable (DDC) are not in it. |
| `radio` | NetworkManager, BlueZ | It refuses to switch off what Heme itself uses. |
| `keep_awake` | logind and the desktop portal | The desktop can show the reason. It ends when the battery is down to 10 percent. Closing the lid still sends a laptop to sleep. |
| `sleep` | logind | The answer goes out first, three seconds before. When another program keeps the computer awake, it says which one and does nothing. |
| `share_internet` | NetworkManager | See below. |

A time is `90 seconds`, `30 minutes` or `2 hours`, and at most 12 hours.

**What ends by itself.** `do` starts a small process, `heme-companion keep`, that ends the thing in time (about 50 MB of memory meanwhile). Wherever the system offers it,
the thing hangs on that process: the power daemon's hold, the lock against sleep and the hotspot are gone the moment it is, also after a crash.
TuneD, and the `balanced` mode, have nothing like that. For those a note on the disk says what to put back, and the next `offers`, `do` or `check` does it, which is at most ten
minutes later while Heme runs. A mode that somebody chose by hand in between stays. The key that stops everything does not end these; ask for `back`, `off` or `stop_sharing`.

**The connection Heme uses** is found in three ways: the way out to the internet, NetworkManager's main connection, and the address of the connections that the program that started the
companion has open. When a tunnel hides which one it is, all that are up count.

**Sharing the internet.** One Wi-Fi interface is either in a network or a hotspot, never both. So before it asks, it finds out which of these is true, and says so in its offer and on the card:

| This computer is online | Its Wi-Fi card | What happens |
| --- | --- | --- |
| over a cable or mobile data | in no network | It shares and stays online. |
| over a cable or mobile data | in a network | It shares and stays online; its own Wi-Fi connection ends meanwhile and comes back after. |
| over Wi-Fi | the same card, with a second interface | It shares and stays online, on the same channel. |
| over Wi-Fi | the same card, one interface | **Not offered**: its own connection would end, and there would be nothing to share. `check` says whether the card could do both. A second interface needs an administrator once. |

- The argument `this_computer` has to repeat what is true, so it stands on the card. If the network changed since, the deed is refused.
- Every time it makes a new name and a new password (79 bits). The password goes from process to process over a pipe, and NetworkManager keeps it in memory only.
- It uses WPA2, and NetworkManager offers WPA3 beside it where the card can.
- The result begins with `heme-code: ` and the text that phone cameras know, `WIFI:T:WPA;S:NAME;P:PASSWORD;;`. `docs/HANDS.md` says what a device does with that. No other action can answer with such a line.
- A phone cannot scan its own screen, so name and password stand below the picture.
- A firewall of your own, or Docker's, can keep the guests from the internet although the network opens.

## What works where

X11 and Sway were tested for real. The GNOME and KDE columns say what those desktops document; there only stand-ins were tested.

| | X11 | Sway and similar | GNOME on Wayland | KDE on Wayland |
| --- | --- | --- | --- | --- |
| open apps, files, pages | yes | yes | yes | yes |
| media, volume, notify | yes | yes, notify with a message program | yes | yes |
| lock | yes | told to, cannot tell whether it did | yes | yes |
| typing, keys | `xdotool` | `wtype` | the desktop portal, after one yes on the desktop's dialog | the same |
| list and focus windows | `wmctrl` | yes on Sway | **no** | **no** |
| picture of the screen | `maim` or `scrot` | `grim` | the portal, the desktop asks once | the same |

- **GNOME and KDE on Wayland** tell other programs nothing about windows, by design, and nothing fixes that. `open_app` brings most open apps to the front.
- **Typing there** goes through `org.freedesktop.portal.RemoteDesktop`. `setup typing` opens the desktop's own dialog; the token it gives is used once and replaced each time.
  You can take it back in the desktop's settings. `ydotool` is used only when it is already installed and running and there is no portal.
- **The hardware actions** need the services named above, which GNOME, KDE and most distributions bring. They do not depend on the desktop, except that `brightness` works only for the session on the screen.
- **macOS** uses `open`, `osascript` (values are arguments, never part of the script), `pmset` and `screencapture`. **Nobody has tested it on a Mac.** Lock may only
  turn the screen off. Typing and windows need Accessibility permission for the app that runs Heme.

## The process with the models

`ears` with Hex, `voice` with Kokoro and `think` with the small AI talk to `heme-companion serve`, which starts at the first use and ends after 30 quiet minutes. `setup login` can start it at login instead.
Together the speech models take about 1.3 GB of memory. The small AI takes about as much as its file is large, and only once somebody asks it something.

- The socket is `0600` in a `0700` folder that must belong to this user, so the system lets nobody else connect.
- Node cannot ask who is on the other end (`SO_PEERCRED`). Instead both ends prove that they can read a `0600` key made at each start. That is a proof of the
  same thing, but it is not the kernel's word.
- One job at a time for each model, at most eight waiting. A model that hangs is ended and loaded again. The log has no spoken words.
- Models are only downloaded by `setup`. If one is missing, the job fails and says so.

## Downloads

| What | Size | Checked with |
| --- | --- | --- |
| Hex 3.9.1 from its GitHub release | 151 MB | SHA-256 in `setup.js` |
| Hex's speech model | about 700 MB | Hex's own check |
| Kokoro's model, one exact version from Hugging Face | 326 MB | SHA-256 in `setup.js` |
| llama.cpp b13368 from its GitHub release | about 25 MB | SHA-256 in `setup.js` |
| Gemma 4 E2B or E4B, one exact version from Hugging Face | 3.4 or 5.2 GB | SHA-256 in `setup.js` |
| Kokoro's libraries from npm, without their install scripts | about 410 MB on disk | `companion/kokoro/package-lock.json` |

## The AI

`setup ai` offers four things, and nothing is chosen until the person chooses:

1. **A small one of its own.** llama.cpp and a Gemma 4 that fits this computer's memory. It listens on a socket in the folder above and on no network,
   started with `--offline`, so what is said stays in the circle. It understands sentences in any language and answers short questions. It does not
   write new widgets: a question longer than 20,000 bytes fails with "This needs a larger AI", and Heme then says what it can do instead.
2. **Claude**, through the person's own Claude Code, without tools, connected services or a kept session. It also writes widgets.
3. **Any program** that reads a question and prints an answer.
4. **None.** Heme keeps to its own rules.

The other devices of the circle borrow it, as they borrow any model. The contract for the question and the answer is in [DESIGN.md](DESIGN.md).

### How clever the small one is

`node tools/clever_test.mjs --engine FOLDER --gguf MODEL.gguf --threads 10` plays sixty wishes of a family with a model, a third of them
in the four other languages and some by voice, and checks each on the ledger. Without a model a stand-in answers in seconds, as a test
for everybody. Measured in December 2026 on ten processor cores without a graphics card, on a machine that was busy with other work,
so the seconds are an upper bound:

| Model | done right | done wrong | asked well | refused rightly | nothing came of it | seconds: median, longest |
|---|---|---|---|---|---|---|
| Gemma 4 E4B, one line at a time (before "Several things in one wish") | 4 | 14 | 0 | 9 | 33 | 2 / 19 |
| Gemma 4 E4B (Apache 2.0, 5.2 GB) | 33 | 8 | 5 | 9 | 5 | 3.5 / 44 |
| Qwen3.5-9B, Q4_K_M (Apache 2.0, 5.7 GB), tried as a larger one | 24 | 12 | 4 | 8 | 12 | 14 / 540 |

A wish done wrong stood in the draft before the yes, and the test says yes without reading it. Run again, the same model gives one
or two wishes more or less. The small one doesn't plan a week of dinners from a list, drops half of "this instead of that", and can't
act on a letter in French. The larger one was no better with the words that were found for the small one, and four times slower, so
Gemma 4 E4B stays. Claude was not measured: no account was used. It is told the same as the small one: the calendar, the lists, the
beginning of the notes, the names of the people one can call (never their numbers) and what Heme was told to remember. With the small
one none of that leaves the circle.

## T3 Code

`setup t3` signs Heme in the way T3 Code offers to outside programs: you approve on its own page, and Heme gets its own key, which ends after some weeks and which
T3 Code can take back. It asks only to read, unless devices may act on agents or `start_thread` is on. `needs` then shows threads that wait for an answer or an approval.

Devices of the circle see the agents and answer them through the `agent*` actions: [AGENTS-IN-HAND.md](AGENTS-IN-HAND.md). Approvals of
commands and file changes are given in T3 Code only. `heme-companion passes` is the small process that ends passes in time; a start begins
it, and it ends when no pass is open.

## AI programs

`setup door` lets an AI program on this computer, such as Claude Code or Cursor, find and read what you allow it in Heme and propose changes
over MCP; you say yes to each change on a card in Heme. The program starts `heme-companion door NAME` itself, and no port is opened:
[AI-DOOR.md](AI-DOOR.md). The action `ai_door_watch` carries its questions to this computer's own Heme and is never offered to another device.

`setup keys` lets Heme on this computer keep keys for services on the web, for widgets that need one: [SERVICE-KEYS.md](SERVICE-KEYS.md).

## Tests

`tools/companion_test.sh` runs everything in a container without a network: stand-ins for each program, a real X11 session, a real Sway session, a stand-in for the portal
on a real D-Bus, a silent PulseAudio, and a second user who tries the socket. The hardware has stand-ins too (`tools/companion_hardware.py`): a private D-Bus with the power daemon, TuneD, NetworkManager, BlueZ, UPower,
logind and the portal, and a made-up `/sys` and `/proc`. So no test changes the computer it runs on. `tools/companion_test.sh --speech` downloads the real models through `setup`, speaks three sentences and listens to them.

`node tools/agents_test.mjs` tests the agents' actions against a stand-in of T3 Code, without a container. `node tools/keyring_test.mjs` tests the keys for services against a pretend service. `node tools/ai_door_test.mjs` (after `tools/build-core.sh`) tests the AI door with the real kernel, in a home folder of its own.

Not tested: the hardware actions with the real services and real radios, a real GNOME or KDE session (the portal was a stand-in), the real T3 Code, `ydotool`, `wpctl` beyond a stand-in, and anything on a Mac.
