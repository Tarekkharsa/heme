# The companion: ears, voice and hands on a computer

`companion/heme-companion` is one command that a Heme device on someone's normal computer starts to hear, speak and act.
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
| `offers` | nothing | one JSON record per line | 30 s |
| `do` | one JSON record, 64,000 bytes | text for the person, about 8,000 bytes | 310 s |
| `needs` | nothing | one JSON record per line, at most 50 | 120 s |

- **Exit status 0 is done.** Anything else is failure, and then stdout holds the reason in words a person can read. stderr is for developers.
- **Pass the environment on.** The desktop is found through `HOME`, `PATH`, `XDG_RUNTIME_DIR`, `DBUS_SESSION_BUS_ADDRESS`, `DISPLAY`,
  `WAYLAND_DISPLAY`, `XDG_CURRENT_DESKTOP`, `XDG_SESSION_TYPE` and `SWAYSOCK`. A body started over SSH has none of these, and then little is offered.
- **To stop a job, send SIGTERM.** It takes everything it started with it. After SIGKILL it cannot.
- The limits are long because models may have to load. Normal jobs end by themselves much earlier, with their own limits.
- `offers` lists only what is allowed and also works on this desktop. Ask again after `setup`.
- To warm up, start `heme-companion serve --idle 1800` when hands are turned on. It is not needed: the first `ears` or `voice` starts it.

**`do` checks the request, not the right to make it.** Who may ask, the level, and the yes on a card for `ask` are the
Heme device's work, before it starts `do`. What `do` does check, whatever happened before: the action exists, is on and works here;
exactly the listed arguments; text, not empty, within `max` (counted in bytes); no line breaks, control characters or invisible
characters that would make the card show something else than what happens.

## Files

| Where | What |
| --- | --- |
| `~/.config/heme/hands.json` | what is allowed |
| `~/.config/heme/companion.json` | which ears and voice, and where to look for what waits |
| `~/.local/share/heme-companion/` | Hex, Kokoro, the key for T3 Code, the desktop's token for typing |
| `$XDG_RUNTIME_DIR/heme-companion/` | the socket, and sound on its way through a program |

A settings file that somebody else owns or may write to is refused. Without `hands.json` nothing is allowed.

### companion.json

```json
{
  "ears": { "kind": "command", "run": ["whisper-cli", "-m", "/models/base.bin", "-nt", "-np", "-f", "{wav}"], "seconds": 60 },
  "voice": { "kind": "command", "run": ["piper", "--model", "/models/voice.onnx", "--output_file", "{wav}"] },
  "needs": { "t3": true, "run": [["my-reminders"]] }
}
```

- `ears.kind`: `hex` (`model`, `language`; with `"app": true` it uses the Hex app when that is open) or `command`. Without `{wav}` the program gets the WAV on stdin.
- `voice.kind`: `kokoro` (`voice` is used when a device asks for one that does not exist), `command`, `espeak` or `none`. A program gets the text on
  stdin, and may use `{voice}`, `{speed}` and `{wav}`. Any common WAV is fine; it is converted.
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
| `look_at_screen(question)` | ask | off | The picture can show passwords. It goes only to the program you set as `"run"` with `{image}` and `{question}`, and is deleted after. |
| `start_thread(project, task)` | ask | off | An agent works on your code and costs money. It starts in T3 Code's "approval required" mode unless `"mode"` says otherwise. |
| `run_command(command)` | ask, always | off | Can do anything you can. One program with quotes, no shell: `;`, `|`, `$( )` and the like are refused. |

`risk` in `hands.json` can always raise a risk. It lowers only the two that say so.

What windows, files and programs answer is foreign text. The device should treat it that way: "when the agent has read text from outside, every action is `ask`".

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
- **macOS** uses `open`, `osascript` (values are arguments, never part of the script), `pmset` and `screencapture`. **Nobody has tested it on a Mac.** Lock may only
  turn the screen off. Typing and windows need Accessibility permission for the app that runs Heme.

## The process with the models

`ears` with Hex and `voice` with Kokoro talk to `heme-companion serve`, which starts at the first use and ends after 30 quiet minutes. `setup login` can start it at login instead.
Together the models take about 1.3 GB of memory.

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
| Kokoro's libraries from npm, without their install scripts | about 410 MB on disk | `companion/kokoro/package-lock.json` |

## T3 Code

`setup t3` signs Heme in the way T3 Code offers to outside programs: you approve on its own page, and Heme gets its own key, which ends after some weeks and which
T3 Code can take back. It asks only to read, unless `start_thread` is on; turn that on first, or connect again after. `needs` then shows threads that wait for an answer or an approval.
Answers and approvals are given in T3 Code.

## Tests

`tools/companion_test.sh` runs everything in a container without a network: stand-ins for each program, a real X11 session, a real Sway session, a stand-in for the portal
on a real D-Bus, a silent PulseAudio, and a second user who tries the socket. `tools/companion_test.sh --speech` downloads the real models through `setup`, speaks three sentences and listens to them.

Not tested: a real GNOME or KDE session (the portal was a stand-in), the real T3 Code, `ydotool`, `wpctl` beyond a stand-in, and anything on a Mac.
