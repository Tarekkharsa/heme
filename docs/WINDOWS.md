# Heme on Windows

One file, no installer. It needs Windows 10 or later: `heme-windows-x64.exe` for most computers,
`heme-windows-arm64.exe` for ones with an ARM processor. Put it where you like and start it. To remove it,
delete it and the folder `%LOCALAPPDATA%\Heme`.

**Getting it.** There is no release yet. The program is built on Linux (`tools/build-windows.sh`, [below](#building-and-testing)),
or, with a GitHub account, downloaded from the newest green run of this repository's **windows** workflow: the
`heme-windows` file there holds both programs and is kept for 14 days. Or somebody who built it hands it to you.

Heme starts in Windows' language, when that is English, Arabic, German, French or Spanish. "In English" or "بالعربية"
changes it.

**Windows will warn you.** The program is not signed, since a certificate for that costs money every year. SmartScreen
says "Windows protected your PC"; "More info" and then "Run anyway" starts it. Do that only with a file you built
yourself or got from a place you trust. `heme-windows-x64.exe --selftest` shows that it computes what
the other devices do; it does not show who made it.

## Using it

| | |
| --- | --- |
| Whole screen | F11 or Alt+Enter |
| Paste | Ctrl+V or Shift+Insert. Pasted text is only text: it can't press Enter at the end |
| Mouse, touch, pen | one finger or the left button; the wheel turns pages |
| Talk | hold F9. The microphone is open only then |
| Everything else | F1 shows the keys |

`--help` lists the options. The ones you may want:

    heme --quiet                 no window, only an icon in the tray
    heme --hub HOST:PORT         the hub for a circle started here; https://HOST for one with a certificate
    heme --join LINK             join a circle, after asking
    heme --model "PROGRAM ARGS"  a program that reads a prompt and writes a reply
    heme --no-hands              nobody can have anything done here

**Invitations.** `--links`, the menu of the title bar, or the menu of the tray icon offer to open `heme://` links with
this program. Nothing is registered before you say yes, only your own Windows user is changed, and the same
place undoes it. A click on such a link always asks before it joins anything.

**Starting with Windows.** Heme never does this by itself. Press Win+R, type `shell:startup`, and put a shortcut to the program there.
Add ` --quiet` to the end of its target if it should start without a window. Delete the shortcut to stop it.

## What another device can have done here

With hands turned on in Heme, and only for the devices you allowed there, these actions exist. Which device may use which is
decided by Heme at this computer, from the risk in this table. `safe` runs for a device you gave that level; `ask` always shows a card with the exact words.

| Action | Risk | Why |
| --- | --- | --- |
| `list_windows` | look | Only reads. Titles do tell what you are working on |
| `open_app` | safe | Only programs in the Start menu, without arguments. Uninstallers are left out |
| `web_search` | safe | The words can only become a search on one fixed site (DuckDuckGo) |
| `media`, `volume` | safe | Undone in a second |
| `lock_screen` | safe | Makes the computer safer, never less so |
| `notify` | safe | Shows a message, marked as coming from your circle |
| `focus_window` | safe | Only brings a window to the front |
| `open_url` | ask | A page opens with everything you are signed in to |
| `open_file` | ask | Documents, pictures, sound and video in Documents, Desktop, Downloads, Pictures, Music and Videos. Nothing that can run, and links that lead elsewhere are refused |
| `type_text` | ask | Typing can do whatever the window in front can do |
| `press_keys` | ask | A fixed list of keys. Not the Windows key, Alt+F4 or anything that ends a program |
| `run_command` | ask | Not there at all unless Heme was started with `--allow-commands`. Starts one program with its arguments, for at most 60 seconds, without a shell; the command prompt and batch files are refused |

Typing and keys are refused, with the reason, when the screen is locked or shows a security question, when the window in
front runs as administrator, when it is Heme itself (a device could allow itself more), and when it is a terminal, the
Start menu, the file manager or another program that starts things from what is typed. That last list can't be complete, which is why
typing always asks. If you start Heme as administrator, its hands are off.

A reminder rings while Heme runs, also as only a tray icon. When another window is in front, Windows shows a note at the tray, and a press on it opens Heme. A new message (`docs/LETTERS.md`) gets such a note too, once.

The tray icon gets a green dot while a device is using this computer and says what it did. "Stop" in its menu ends what is
running and refuses everything until you allow it again.

`--hands "PROGRAM ARGS"` adds actions of your own: the program is started with `offers` or `do` as its last argument, as
[DESIGN.md](DESIGN.md) describes under Voice. It can't replace the ones above.

## What it keeps, and who can read it

Everything is in `%LOCALAPPDATA%\Heme\ledger`. The file is sealed with your Windows account (DPAPI), because it holds your
circle's secret. Another user or a stolen disk can't read it, but a program running as you can. It
can't be copied to another computer; join the circle there instead. If it can't be opened, Heme leaves it alone and says so:
start with another file (`--ledger FILE`) and join your circle from another device, and everything comes back.
Only one Heme runs with one ledger: a second start shows the first.

Web requests carry no cookies, no names and no Windows passwords, and follow no redirects. They use the proxy that is set in Windows.

A new version is a new `.exe`: close Heme, keep the old file beside it under another name, and put the new one in its place.
If the new one doesn't start well, put the old one back. Heme doesn't look for updates by itself on Windows.

## What it can't do yet

- **Windows Hello.** Confirming with a fingerprint or face is not used, so other devices see this one as having no screen lock.
- **Understanding speech.** Windows' own voice speaks, but turning speech into words needs a program given with `--ears`.
- **Bringing things in.** This program doesn't answer yet when Heme asks what is on this computer to bring along.
- **A hub with a certificate on another port than 443** works when given with `--hub https://HOST:PORT`, not from an invitation, which carries only host and port.
- **Text being composed** with an input method appears near the bottom of the window, not at the cursor.
- **The touch keyboard** doesn't come up by itself. Open it from the taskbar.

## Screen readers

Narrator, NVDA and JAWS find each thing in the window by itself: buttons, boxes to tick, words and where to write. Pressing one is a click in its middle, and what is new is
read out. It goes through `IAccessible`, the older of Windows' two ways, which all of them know. That way has no headings, so a widget's name comes as words. The tests ask the window as a reader does;
nobody has listened to it with a real one yet.

## Building and testing

    ./in.sh tools/build-core.sh && tools/build-windows.sh     both programs, on Linux, in a container
    tools/windows_test.sh                                     the tests in Wine

`body/windows/imports.txt` is the whole list of what the program asks of Windows. `.github/workflows/windows.yml` builds
it and runs the same tests on real Windows, for both processors. Wine calls every window an administrator's and has no
sound here, so typing into another window, the voice, touch and the browser are only tried there. Those machines have
no microphone and no speaker: hearing and playing sound have not been tried on a real one yet.
