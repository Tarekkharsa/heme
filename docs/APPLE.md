# Heme on iPhone, iPad, Apple Watch and Mac

`body/apple/` is a native app that carries the same kernel as every other body. The kernel is translated to C
before it is built, so nothing is compiled on the device, which Apple forbids. There are no parts from others in it.

On an iPhone, iPad or watch Heme is an app among others. It can't be the home screen or the system itself.

## What you need

- A Mac with Xcode 26 or later, and an Apple ID. No paid account.
- The kernel in C. Either make it, which needs Docker and Node (`tools/build-apple.sh code`), or take it ready-made: open
  the newest green run of the **apple** workflow on GitHub, download `kernel-c`, and unpack it so that
  `out/apple/c/heme_0.c` exists.

## Install it with a free Apple ID

1. In Xcode, Settings, Accounts: add your Apple ID. It becomes a "Personal Team".
2. Beside `body/apple/Heme.xcconfig`, make a file `Local.xcconfig` with two lines. Git ignores it.
   ```
   DEVELOPMENT_TEAM = your team's ten letters
   HEME_ID = com.example.yourname.heme
   ```
   `HEME_ID` can be anything nobody else uses. The ten letters are the *OU* of your certificate in Keychain Access
   ("Apple Development: ..."), or: open the project, pick your team under Signing & Capabilities, and Xcode fills it in.
3. On the iPhone: Settings, Privacy & Security, Developer Mode, on. It restarts. Do the same on the watch, where the switch
   appears after the first try from Xcode.
4. Connect the iPhone with a cable, open `body/apple/Heme.xcodeproj`, choose the scheme **Heme** and your iPhone, and press Run.
5. The first time, the iPhone says it doesn't trust you: Settings, General, VPN & Device Management, your Apple ID, Trust.
6. The watch app comes with it. If it doesn't appear, open the Watch app on the iPhone and install Heme from its list, or
   run the scheme **HemeWatch** straight to the watch.

For the Mac itself, choose the scheme Heme and "My Mac". That copy does not expire.

**After 7 days** an app from a free account no longer opens. Connect the phone and press Run again. Nothing is lost:
the ledger stays, as long as you don't delete the app. A free account also allows only 3 such apps on a device,
and 10 new app names a week.

## With a paid account (99 USD a year)

The same steps, and an install lasts a year. With Product, Archive you can also send it to your other devices, or to
others through TestFlight, where each build lasts 90 days. The App Store is another matter: Apple reviews what is there, and may
object to an app that makes programs from words (rule 2.5.2), although Heme only interprets its own small widget files. Nobody has tried.

## How it behaves

| | iPhone and iPad | Apple Watch | Mac |
| --- | --- | --- | --- |
| Typing | tap near the prompt, or the first key of the bar; also a real keyboard and dictation | tap the last row: speak, scribble or type | keys. The left Option is Alt, the right one types symbols |
| Pages | a mouse wheel or trackpad | the crown | wheel or trackpad |
| Letters | pinch | fixed, at least 18 across | Command + and - |
| Joining a circle | open a `heme://` link, or "scan" in the bar | from the iPhone: "Join, and ask on the watch too" | open a link |
| The circle | direct, while Heme is open | through the iPhone | direct, also when the window is hidden |
| Microphone, speaker | yes | yes | yes |
| Turns speech into words itself | where Apple has the language on the device | no | the same |
| Speaks itself | yes | yes | yes |
| "Allow" with a proof of who you are | Face ID, Touch ID or the code | the watch's code | Touch ID or the password |

- **Siri, Shortcuts, the Action button.** "Ask Heme" takes your words and opens Heme. The words are shown and sent only
  when you touch "Ask", since a voice can be misheard.
- **Always asked first.** Any app and any web page can send a link, so joining a circle is always a question.
- **Your sound** goes only where the kernel sends it. If the device can't turn it into words by itself, Heme says so. It never
  uses Apple's servers for that.
- **The ledger** is one file that can only be read while the device is unlocked. It is left out of backups, because it holds the
  secret of your circle. So deleting the app deletes what no other device of your circle has.
- **Web requests** go to https addresses only, apart from devices at home. Apple's systems insist on that.
- **Hubs** at home are reached over the raw framing (`docs/DESIGN.md`, "The hub"), and one invited to with `https://` over a WebSocket with TLS.

## What Apple does not allow

- Replacing the system, the home screen or the lock screen. No jailbreak is involved or needed here.
- Installing without a Mac, a signature or the 7-day limit, except through TestFlight or the App Store. In the EU and some other places there
  are other stores, which also need a paid account.
- Staying connected while the app is closed. An iPhone stops it a few seconds after you leave, so the circle catches up when
  you open it again. A watch app stops when the screen changes.
- TCP or a WebSocket from a watch app, except while it streams sound ([TN3135](https://developer.apple.com/documentation/technotes/tn3135-low-level-networking-on-watchos)).
  So the watch passes its sealed frames to Heme on the iPhone, which passes them to the hub and can't read them. The iPhone has to be near.
  Web requests work without it.
- Long-running sessions on the watch for anything but workouts, mindfulness, alarms and the like. Heme uses none: it is drawn while you look at it.
- Listening in the background, or a wake word.
- Seeing or controlling other apps. Hands need a computer, and on a Mac this body does not offer them yet.

## Building and testing without a Mac

`.github/workflows/apple.yml` translates the kernel on Linux, then builds and tests on GitHub's Macs, without any account:

```
tools/build-apple.sh code                    # Linux or Mac: the kernel in C
tools/build-apple.sh build                   # Mac: iPhone with the watch app inside, watch, Mac; unsigned
tools/build-apple.sh test mac iphone watch   # Mac: also ipad, and standin (tools/fake_kernel.c in place of the kernel)
```

The tests compare the kernel's self-test with the number Node computes on Linux, then type, tap, save, start again, break the kernel on purpose,
and send frames through `tools/fake_hub.mjs`. Screenshots are in the run's `tried-...` files.

**Nothing here has run on a real iPhone, iPad or watch yet.** A simulator has no camera, no Face ID of its own, no watch near a
phone, and does not enforce the watch's ban on TCP. So the scanner, the microphone, on-device speech recognition, the unlock and the way
from the watch through the phone are built but untried.
