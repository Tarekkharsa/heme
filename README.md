# Heme

An operating system that starts empty. You say what you want, an agent makes it, you see it running, and you keep it or
drop it. Its kernel is one [Blood](https://blood-lang.org/) program that runs the same on every device, and your
devices act as one.

**[See it and try it in your browser](https://tarekkharsa.github.io/heme/)**, in English, Arabic, German, French or Spanish, with nothing to install.

**This is an early version.** Nobody independent has checked how safe it is, and most of it has only run in virtual
machines, emulators and headless browsers. Keep nothing important in it. [What is tested](#what-is-tested-and-what-isnt) says exactly what.

![Four pictures of a phone: an empty start, a timer that forms while its wish is typed, the timer before it is kept, and the weather above a shopping list](docs/img/phone.png)

*A phone. The timer forms while you type, you see what it may touch, and you keep it. Below stands what fits next.*

![A computer with the weather, a timer, a clock and a shopping list](docs/img/computer.png)

*A computer. Everything on it was asked for in a sentence.*

![Four pictures of a watch: the cell and a button to talk, a timer with keep and drop, the kept timer with three large keys, and a call](docs/img/watch.png)

*A watch. One thing at a glance, a few large keys, and a button to talk.*

## Ideas

- **For everybody.** Everything works by touch, mouse, keys and voice, in words a child or a grandparent knows. "Where is my shopping list?",
  "undo that" and "help" do what they say. On a watch, a phone and a wall the same things are laid out for that screen.
- **Also for people who don't see it.** The screen reader of a phone, a computer or a browser finds every button by its name and can press it. Where there
  is none, say "read the screen to me" and Heme reads by itself.
- **You see it before it happens.** A wish takes shape while you type or say it. Nothing is done before you finish, and what is done can be undone.
- **No apps.** There are *widgets*, small programs in Heme's own language that you ask for in words, and *plugins*, which teach
  the system new words and data. A widget says what it may touch, and you see that before you keep it.
- **Your devices are a circle.** One link or QR code, and a yes at a device you have, joins another. What you make is on all of them. Everything between them
  is sealed, so the hub that passes it on can't read it; it sees only when and how much. No account. Nobody independent has checked this yet.
- **One thing for somebody else.** "Share my shopping list with Anna" gives a link to that list and nothing else. Anna keeps her own
  circle, both change the list, and either can stop.
- **A widget for anybody.** "Give a copy of my timetable" makes a link with the widget itself in it, empty. Whoever opens it sees it run, reads what it may
  do and keeps it with one press. The [gallery](https://tarekkharsa.github.io/heme/gallery/) has some to begin with. [How](docs/WIDGETS.md#give-it-to-somebody)
- **Widgets get better, and stay yours.** When Heme has a better timer it says so once and shows it running with what is in it. It changes only after your
  yes, keeps your name, colour and changes, and undo brings the old one back. [How](docs/WIDGETS.md#when-a-widget-gets-better)
- **Messages, without an account.** "Write to Sara: I'm late": the first time a link to give her, then a sentence is enough. Sent, arrived and read
  only when known, groups, and a list sent with a sentence that she takes with one press. On the charger a closed phone still rings for them. [How](docs/LETTERS.md)
- **Letting family see that the tablets are ticked.** "Sara may see that I took my tablets", said once and allowed with a press, shows Sara "Tablets 8:00:
  ticked at 8:12", and only that. Only the person it is about can start it, and stopping it takes one press and tells nobody. Not ticked is never
  shown as not taken, nor silence as either. Not a medical device. [How](docs/CARE.md)
- **A family.** "Lina's evening: pyjamas, teeth, story, light off at 8" makes a child's routine as pictures, one step at a time, on a tablet, an old
  phone or a watch, and the child sees that a parent sees it too. "Lina may ask me" lets her ask for more time or a video, and only the parent's own
  devices can answer. "Cook in turns with Sam and Noor" says whose turn it is and who did it, without points, streaks or a ranking, and shifts when
  somebody is ill. A yes is the parent's word: Heme locks no app. [How](docs/FAMILY.md)
- **Your home, by words.** "Turn off the light in the kitchen", "is the front door locked", "all lights off", from any device you allowed, through
  your own Home Assistant and the computer with the companion. Locks and doors always ask with a card in your hand. [How](docs/HOME.md)
- **One device lends to another.** A browser without a model uses your computer's. A phone without the net borrows it.
- **It uses what your phone already has.** "Call Anna", "text Anna saying on my way", "take a photo", "directions to the station": the phone's
  own app opens with everything filled in, and you press call or send. Heme never does that by itself.
- **Your own photos and music.** "Take a photo", "this is Lina at the lake", "a picture frame", "play my music", "stop in 20 minutes": in a
  browser and on Android, sealed on the device. Where it was taken is removed from a photo before it is kept. Your other devices get the name
  and a small picture, and the whole thing only when you ask. Nothing is built in, and there are no films yet ([photos and sound](docs/MEDIA.md)).
- **Say it in your language.** The screen itself is in English, Arabic, German, French or Spanish: say which. An AI understands the sentences that Heme's own rules don't, and answers questions. A small one can run on
  your own computer, for all your devices, so what you say goes to nobody else. Claude is there if you choose it. Without any AI Heme still works.
- **Your voice, their hands.** Hold a button on the phone and say "open Firefox on my computer". You allow each device once, at the
  computer, by comparing six digits. A risky action shows a card with exactly what will be done, and only a touch says yes. A voice never does.
- **One card brings everything back.** "Make me a card" keeps a locked copy of your things where your devices meet, and shows a picture
  and eight groups of letters. If your only device is lost, scan or type the card on a new one. No account, and the hub can't read the copy.
- **Agents in your hand.** "What are my agents doing?" shows the coding agents of [T3 Code](https://github.com/pingdotgg/t3code) on your computer, from a
  phone or a watch: answer what they ask, stop one, or start one with a pass that says what it may do and ends by itself after some
  hours. Tried only with a stand-in of T3 Code so far. [How](docs/AGENTS-IN-HAND.md)
- **An AI program may look, and only propose.** Claude Code, Cursor or another AI program on your computer finds and reads what you
  allowed it (calendar, lists, notes) for some days, over MCP, and proposes changes; each waits for your yes on a card. One press takes it
  back. Tried only with the test's own client so far. [How](docs/AI-DOOR.md)
- **Keys the AI never sees.** A widget may read a service with a key of yours. You give the key once on your computer and say yes to that one widget; the key goes
  only to that service, and no AI, widget or other device ever gets it. [How](docs/SERVICE-KEYS.md)
- **Agents propose, people decide.** Text from outside is marked, and an agent that read some can't act on it alone.
- **All of them work as one.** Work goes to the device that does it best now: by battery, heat, how busy it is and how fast it answered before.
  A device where nothing happens may sleep.
- **You can see what happened.** `trace` shows what came of a wish, `why` where it failed, and each device keeps its part. Never what was said in it.
- **See tomorrow.** "Show me tomorrow" runs your widgets ahead: what will ring, what comes too close together, and how your screen looks then.
- **A page to write on.** "Write an essay" or "a letter to the bank" opens a calm page with a title that keeps itself; "where is my essay" and the words inside find it again.
- **Paper is a device.** "Print my shopping list", "print my essay" or "print the calendar for august" gives a clean sheet with boxes to tick, from the right in Arabic. A device that can't print hands it to one of yours that can.
- **Wishes that wait.** What Heme can't do yet stays on your device, as you said it, and is offered once when it can: "You asked: “make me a timetable”. Now I can."
- **A calendar that holds appointments.** "Dentist on Friday at 10" or "Urlaub vom 3. bis 10. August" lands on its day and rings before it.
  A day can be pressed and a time chosen with large buttons, and the calendar is shared like a list.
- **Changed in words.** "I bought the milk", "remove pasta", "football practice every Tuesday at 5", "cancel the dentist" or "annule le
  coiffeur" change lists and the calendar without an AI, and the answer says what changed, with "undo that" beside it.
- **What the old phone was for.** Prayer times worked out from the sun on the device ("when is maghrib"), a price list and a till
  ("croissants are 1.60 now"), flashcards with a quiz by voice, a timetable, "5 miles in km", and the recovery card on one page to fold.
  No AI and no net needed, in all five languages.
- **Habits in your words.** "Run twice a week", "quit smoking", "drink less coffee", "I slept 7 hours": each becomes the right thing at once, in five
  languages. A day missed or slipped on takes nothing from the days before.
- **A day that holds together.** "A morning routine", or "after breakfast I want to walk 10 minutes": one step at a time, on any device
  and by voice, with a short version for a bad day. It counts what you did and never what you missed.
- **It follows you.** Ask on the phone and sit down at the computer: the running work and its answer are there, once. A device that
  goes to sleep hands its work on, nothing that sends or pays is ever done twice, and "carry on here" opens the page, the line or
  the song that was in front on another device ([docs/FOLLOWS.md](docs/FOLLOWS.md)).
- **It remembers what you tell it, and you can see all of it.** "Remember that Omar is allergic to nuts", "what do you know about me". Each
  line can be changed or forgotten, and a password stays on the one device. "What needs me" is one list on every device; a line goes away
  when it is done ([docs/MEMORY.md](docs/MEMORY.md)).
- **Changes can be taken back.** Every change is an entry in a ledger. Rewind to an earlier moment. A crash is a restart from it.
- **You don't have to move.** Start with one widget in a browser, and go on only as far as you like.

[Why Heme exists](docs/WHY.md) has the longer story, and [the words, checked](docs/WORDS.md) says what is still missing.

## Run it

**The quickest way:** open [tarekkharsa.github.io/heme/try](https://tarekkharsa.github.io/heme/try/) on any phone, tablet or computer, and add it to the
home screen. That is one device by itself: what you make stays in that browser, and nothing there passes messages between devices.

**There is no release yet.** Nothing is signed or offered for download, so every other way in starts with somebody building
Heme from this repository on Linux. Whoever did can hand on the rest: the address of their hub opens Heme in any browser,
and the Android app, the Windows program and the USB stick image are files like any other. Take them only from somebody
you trust.

### On Linux, in a terminal

You need Docker that runs without `sudo`, Python 3, Node 24 or later, and about 5 GB of disk.

    tools/build-all.sh
    ./heme

The first build makes its tool image: it downloads the compilers and QEMU, about a gigabyte, and takes 10 to 30
minutes. Later builds take 5 to 10. Everything lands in `out/`.

`./heme` asks one question before Heme starts: whether it should have an AI. Enter skips it, and Heme works without one.
Then the terminal shows "What do you want?" with a few examples. Type `a shopping list with milk` and press Enter, and
the list is there and kept. `help` or F1 shows what else there is, and `off` ends it. Half a minute later Heme asks
whether you have another device: answer 2, "add one now", scan the code with the phone, and say yes at the computer
when both show the same six digits.

Beside Heme it starts a hub, so that your other devices find each other; devices on your network can reach it, but not
your circle. `./heme --alone` starts without it. It also starts the helpers for a voice, for hands on this computer and
for your old files, which do nothing until you allow them. Heme keeps your things in `~/.heme`, the helpers' settings in
`~/.config/heme` and `~/.local/share/heme-companion`, and the hub's in `~/.local/state/heme-hub`. To remove
Heme, delete those and this folder.

### Every other way

| Where | How to get it today | Then |
| --- | --- | --- |
| A browser on a phone or a computer, together with your other devices | from a computer where `./heme` runs: `~/.heme/hub.log` names its address for other devices, such as `http://192.168.1.20:7777/`. Or the file `out/heme.html` (15 MB) | open the address, or the file from the disk. Chrome, Firefox and Safari ([what each can do](docs/BROWSERS.md)); a file doesn't open on an iPhone |
| Linux terminal alone | `out/heme-linux-x64` from the build above (also `arm64`, `riscv64`; one static file each) | `out/heme-linux-x64 --ledger my.ledger`. `--updates URL` allows signed updates, which go back by themselves ([updates](docs/DESIGN.md#updates)) |
| Windows 10 and 11 (tried on 11 and Server 2025) | `tools/build-windows.sh` after the build above, or, with a GitHub account, from the newest green run of the **windows** workflow (`heme-windows`, kept 14 days) | start `heme-windows-x64.exe` or `-arm64.exe`: one file, no installer. Windows warns about it ([more](docs/WINDOWS.md)) |
| Android 5 and later, watches and televisions too | `tools/build-android.sh`, which needs an Android SDK and a JDK | copy `out/heme.apk` to the phone and open it ([more](docs/ANDROID.md)) |
| iPhone, iPad, Apple Watch, Mac | a Mac with Xcode 26 and an Apple ID, a free one is enough | press Run in Xcode ([how](docs/APPLE.md)) |
| A PC without any other system | `out/heme.img` from the build above | write it to a USB stick and start from it, or [install it](docs/INSTALL-PC.md) |
| A PC with Linux's drivers underneath, a Raspberry Pi | `tools/build-linux.sh`, which needs about 3 GB more | write `out/heme-linux-pc.img` or `-arm64.img` to a stick; from there it installs itself on a PC's disk ([more](docs/INSTALL-LINUX.md)) |
| As the desktop of a Linux computer, with your old programs in it | `tools/build-session.sh` | ([more](docs/SESSION.md)) |
| Virtual machine | the build above | `python3 tools/vm.py x64 out/shots "serial=HEME desktop up" shot=desk` |
| with a model | | `./heme --model claude` if you have Claude Code, or `--model 'COMMAND'`: any program that reads the prompt on stdin and answers on stdout, such as `ollama run NAME` |
| with an AI of its own | | `./heme` asks at its first start; later, `companion/heme-companion setup ai` ([more](docs/COMPANION.md#the-ai)) |
| with ears, a voice and hands | | `./heme` adds them; with another start, add `--companion companion/heme-companion` ([setup](docs/COMPANION.md)) |

Heme speaks the language of the browser, the phone or the computer from its first screen, when that is English, Arabic,
German, French or Spanish, and "in English" or "بالعربية" changes it. On Linux the clock is the computer's own time zone.

Writing an image erases the whole stick.

### Use the computer from the phone

1. Start `./heme` on the computer, add the phone, and type `hands on` at the computer.
2. On the phone, type `use NAME`. Both show six digits. If they are the same, say so on both.
3. Tap the button on the phone and talk. Heme listens and answers until you hang up.

A browser gives a page the microphone only over https. [Anywhere](docs/ANYWHERE.md) says how to get that.

![The desktop of a Linux computer, with the names of ten other devices at its top](docs/img/together.png)

*The desktop of a Linux computer in a circle with ten other devices. Another one's AI answered it.*

## Read more

[Widgets](docs/WIDGETS.md) · [Circle](docs/CIRCLE.md) · [Voice](docs/VOICE.md) · [Hands](docs/HANDS.md) · [Sharing](docs/SHARING.md) · [Moving in](docs/MOVING.md) ·
[Bringing your files](docs/BRING.md) · [Photos and sound](docs/MEDIA.md) · [Browsers](docs/BROWSERS.md) · [A lent browser](docs/WEB.md) · [Look](docs/LOOK.md) · [Writing](docs/WRITING.md) · [Engines](docs/ENGINES.md) · [Design](docs/DESIGN.md)

`core/` is the kernel, `body/` the part for each machine, `hub/` and `hub-cloud/` pass messages, `companion/`, `bring/` and `browse/` help on a
computer with another system, `linux/` makes a full system on Linux's drivers, `tools/` builds and tests.

## Build and test

Needs Docker, Python 3 and Node. The first build makes the tool image, compiler included.

    tools/build-all.sh
    (cd core && ../in.sh blood test)
    node tools/fuzz_test.mjs
    node tools/year_test.mjs
    python3 tools/tty_test.py
    node tools/web_test.mjs
    node tools/engines_test.mjs
    node tools/hub_test.mjs
    python3 tools/circle_test.py
    python3 tools/share_test.py
    python3 tools/call_test.py
    node tools/call_web_test.mjs
    node tools/live_web_test.mjs
    node tools/lent_web_test.mjs
    python3 tools/lent_circle_test.py
    node tools/world_test.mjs
    node tools/people_test.mjs
    node tools/gift_test.mjs
    node tools/follows_test.mjs
    python3 tools/together_test.py

The website is `site/`, in five languages, with pictures that Heme makes itself: `node tools/site_shots.mjs out/site/img`, `python3 tools/build-site.py out/site`,
`node tools/site_test.mjs`. `tools/bundle.sh` packs what a release would hand out into `out/release/`, and `python3 tools/install_test.py` tries
`install.sh`, the one line for Linux, against it.

`node tools/fuzz.mjs --minutes 30` fuzzes the kernel for longer, and `node tools/replay.mjs FILE` plays a recording again:
[Record and replay](docs/DESIGN.md#record-and-replay).

The last one puts eleven devices of every kind this computer can hold into one circle. It also needs `tools/build-session.sh test`,
`tools/build-windows.sh`, `tools/build-linux.sh` and `tools/build-android.sh`, the Android SDK, and the test images of `tools/windows_test.sh` and `tools/session_test.sh`.

## What is tested, and what isn't

- **Tested by programs:** the kernel; the Linux terminal; Chrome, Firefox and WebKit (Safari's engine) without a window; bare metal in QEMU on x86-64, ARM64 and RISC-V; the Linux image
  in QEMU; the desktop session without a screen; Windows on x64 and ARM64
  machines of GitHub; Android in an emulator; iPhone, iPad and Apple Watch in simulators and the Mac app on a Mac, all of GitHub; a phone and a computer as two processes in one circle, from a spoken sentence to
  the deed and back; and eleven devices at once (a terminal on three processors, a phone's page, the Android app, Windows, the Linux desktop, the Linux image and
  bare metal, both on two processors), where each gets the files of all others and asks the model of one.
- **Not tried yet:** any real phone, watch, graphics card, Wi-Fi, microphone, camera or loudspeaker; a PC of a person; Safari on a real iPhone ([what only one can tell](docs/BROWSERS.md#on-an-iphone)); an installation on a real disk.
- **Not reviewed:** the protocols and Blood's cryptography. A hub can't read your circle, but it can hold messages back.
- **Not finished:** letters of Devanagari aren't joined.
- The ledger is sealed on the disk except on bare metal; on a Linux desktop its key lies beside it ([sealed at rest](docs/DESIGN.md#sealed-at-rest)). The images aren't signed for Secure Boot. Updates are signed, but there is no release with a key yet. Blood itself is an early pre-release.

## Thanks

The look follows the [Blood website](https://blood-lang.org). The letters are [OpenMono](https://github.com/anomalyco/openmono) and
[Anton](https://github.com/googlefonts/AntonFont), both under the SIL Open Font License; the texts are in `licenses/`.
Everything else that came from somewhere is in [THIRD-PARTY.md](THIRD-PARTY.md). Heme is made by one person. Neither Blood's
authors nor any other company named here make it, check it or stand behind it.

Heme is under the [MIT License](LICENSE). A safety problem goes to [SECURITY.md](SECURITY.md), not to an open issue.
