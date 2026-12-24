# Heme on Android

One small app for phones, tablets, televisions and Wear OS watches, from Android 5 (2014) on. It is an app like any
other, and it can also be the home screen. Android itself stays: Heme replaces the home screen, not the system.

## Get it

There is no release and no entry in a store yet. `heme.apk` comes from `tools/build-android.sh` on Linux ([below](#build)), or
from somebody who built it and hands it to you like any file. Take it only from somebody you trust: every build is signed
with the key of whoever made it, and later versions must come from the same person.

## Install

- **Phone or tablet:** copy `heme.apk` to it and open it, or `adb install out/heme.apk`. Android asks once whether that source may install apps.
  Heme's app comes from no developer Google has verified. On phones with Google's apps, where Google asks for that (from
  September 2026 in a few countries, later everywhere), Android only installs it after its *advanced flow*: turn on the
  developer options, ask there to allow apps from unverified developers, wait the one day Android asks for, confirm with
  your PIN or finger, and then press "Install anyway". Google's
  [announcement](https://android-developers.googleblog.com/2026/03/android-developer-verification.html) says more.
- **Television:** turn on developer options and network debugging, then `adb connect ADDRESS` and `adb install out/heme.apk`. Heme appears in the row of apps.
- **Wear OS watch:** turn on wireless debugging in the developer options, `adb pair ADDRESS:PORT`, `adb connect ADDRESS:PORT`, then `adb install out/heme.apk`. It needs no phone.

## As the home screen

- **Phone or tablet:** press Home after installing and choose Heme, or go to Settings, Apps, Default apps, Home app.
- **Television or watch:** most have no such setting. `adb shell cmd package set-home-activity os.heme/.Heme` works on many, not all.

**Going back:** swipe down from the top of the screen twice, open Settings with the gear, then Apps, Default apps, Home app, and
choose the old one. Removing Heme also brings the old one back. With adb: `adb shell cmd package set-home-activity` and the old
one's name, or `adb uninstall os.heme`. Removing Heme removes its ledger: join a circle first if you want to keep what is in it.

Heme doesn't list Android's apps yet. As the home screen, reach them from the overview of recent apps, notifications or Settings.

## Build

```
tools/build-android.sh
```

Needs docker, a JDK (17 or later) and an Android SDK with build-tools, a platform and an NDK. It uses `aapt2`, `javac`,
`d8`, `zipalign` and `apksigner` directly, and installs nothing. It makes:

- `out/heme.apk`, for 64-bit and 32-bit ARM and x86 in one file
- `out/heme-debug.apk`, the same with hooks for the tests. Don't keep real things in it: over USB, anyone can read its files.
- `out/android-debug.keystore`, the signing key, made once. **Keep it.** Android only updates an app when the key is the
  same; with another key Heme must be removed first, and its ledger goes with it.

## Using it

Heme starts in the phone's language, when that is English, Arabic, German, French or Spanish. "In English" or "بالعربية"
changes it.

| You do | Heme gets |
| --- | --- |
| tap, drag | the same |
| tap the prompt | the keyboard opens. A tap on a button or a card never opens it |
| hold the talk button, or F9 | it listens until you let go. A short tap listens until you stop talking |
| tap "chat", or press talk twice | a call: it listens and answers until you hang up. Tapping talk mutes it |
| Back | Esc. It never leaves Heme; Home does, unless Heme is the home screen |
| crown, bezel or mouse wheel, channel up and down | PgUp and PgDn |
| Menu on a remote | the launcher |
| hold the middle button of a remote | the keyboard |
| a keyboard over USB or Bluetooth | every key |

**Joining a circle:** open a `heme://HOST:PORT/#CODE` link, or share the invitation from any app to Heme. Heme asks once, in your language, and says that another app sent it. While another app lies over the screen, no question of Heme can be answered by touch.
Heme does not offer itself for `http://` links, because Android can't tell an invitation from any other page; share those instead.

## What it may do, and what it keeps

- Permissions: the internet, knowing whether there is a network, the microphone, and for reminders: notifications, exact alarms, showing
  a card over the lock screen, starting after a restart, and vibration; for music: a service in the foreground that plays, and keeping the phone awake
  while it does; for messages: a service in the foreground of the kind `remoteMessaging`. Nothing else: no permission for files, photos or the camera.
- **Reminders** ring when Heme is closed, when the screen is off, and after a restart of the phone, also before it is first unlocked: then with only the title, since the words are locked away. Android's own alarm clock calls, with the
  sound and the volume of alarms, for a minute or until somebody answers. "done" and "in 10 minutes" are on the notification. On a locked or
  sleeping phone a card fills the screen with only the words, the time and the two buttons; if you hide notifications on the lock screen, the words are left out. While Heme is in sight it rings by itself.
- Android asks whether Heme may send notifications when the first reminder is kept, not before, and Heme says why. After a no, reminders ring only while Heme is
  open, and Heme says so. Allow them in Settings, Apps, Heme, Notifications.
- **In a circle** a closed phone goes to the hub for a few seconds when it rings and after a press, so "done" on it stops the others. When another device was faster, the card
  on a sleeping phone goes away at once, and a notification on one that is in use after a minute at most.
- **Messages** (`docs/LETTERS.md`) are a quiet notification, once, with "read" on it. While Heme is closed on the charger one connection to your hub stays up, and
  Android shows a small note for it; "always wait for messages" keeps it on battery too, and costs clearly more battery. It begins only when Heme is left, after a restart or
  after an update: Android lets it begin at no other time.
- An app that was ended with "Force stop" can't ring until it is opened again. That is Android's rule. Some makers' own battery savers do the same.
- **Microphone.** Android asks when you first want to talk, not before. It is open only while Heme shows that it listens, and it closes at once when you
  let go, leave Heme or a call takes it. Coming back never opens it again by itself. After two refusals Android stops asking: allow it in
  Settings, Apps, Heme, Permissions. Heme says why just before Android asks. Heme keeps no sound; it goes to the computer in your circle that
  writes it down, or, on Android 13 and later, to Android's own speech recognition through a pipe: Android opens no microphone of its own.
  Where Android says its recognition stays on the phone, that is used as it is; any other may send the sound to its maker, and Heme asks
  first, once, on a card you touch. Without a computer in the circle, Heme reads aloud with Android's voice, using only voices that need no
  internet. A phone or watch with neither shows no talk button. `docs/VOICE.md`, "On a device alone".
- **A call** goes on for 30 seconds while you look at another app, and ends at once when the screen goes off. The screen stays on during a call. Newer Android gives
  an app that isn't in sight only silence from the microphone, so it hears you again when you come back.
- **Screen lock.** When the device has a PIN, pattern or password, a yes to something risky also asks for that (or your finger or face), in Android's own window.
  Cancelling is a no: nothing is done, and the card stays until you answer it. Without a lock, a touch on yes is enough.
- **Screen readers.** With TalkBack on, each thing on the screen is a button, a box to tick, a heading or words of its own, and pressing one is a tap in its middle. What is new is said once a
  second at most. Where only a number moved, nothing is said.
- **Photos and music** ([MEDIA.md](MEDIA.md)). "Add a picture" and "add music" open Android's own chooser, which gives Heme only what you pick. "Take a photo" opens
  the phone's camera app, which hands the one photo back. A photo is drawn anew before it is kept, so where and when it was taken is not in it. Everything is kept
  in pieces in `files/media`, sealed like the ledger, out of backups, on Android 6 and later; before that Heme says that this device can't.
- **Music goes on** while the screen is off or another app is in sight: a notice with back, pause and next, the same buttons on the lock screen, a headset, a watch
  and a car. Pulling the headphones out pauses. A phone call or another app's sound makes it wait or go quiet. "Stop in 20 minutes" stops it then. While nothing
  plays, there is no service, no notice and nothing awake. The words on those buttons, on the lock screen and in the notices
  are in the person's language, as Heme's own words are.
- The ledger is `files/ledger` in the app's private folder. It holds the secret of your circle, so it is kept out of Android's backups and transfers to a new phone.
- On Android 6 and later the ledger is sealed with a key in the Android Keystore, which never leaves it. A copy of the file, or a phone
  opened up, gives nothing. An older ledger is sealed at the next save. On Android 5 it stays as before.
- If that key is lost (the system was reset without removing Heme, for example), Heme says so and writes nothing over the file. "Start over
  here" keeps it beside as `ledger.locked-…` and begins anew; join your circle from another device to get everything back.
- A damaged ledger is kept beside the new one as `ledger.damaged`.
- A new version is a new APK signed with the same key: Android replaces the app whole and keeps its files, and refuses an APK
  signed with another key. Heme doesn't look for updates by itself here, and nothing goes back by itself.
- While hidden, Heme leaves the hub and does nothing at all, unless it waits for messages. It catches up when it is seen again. In sight, it sleeps as long as the kernel says nothing will happen.

## Inside

`Rings` keeps the kernel's list of what is to come and sets one alarm, for the next (`setAlarmClock`); `Alarm` hears that alarm, the buttons, a restart of the
phone and a changed clock; `Card` is the screen over the lock screen. None of them needs a kernel to ring. After a ring or a press `Core.visit` runs the kernel for
a moment without a screen, so that it knows and gives the next list. What was pressed waits in the app's preferences until a kernel has heard it. A copy of the
times, with the title for words, is in the device's own storage for before the first unlock. `Keep` holds the quiet connection for messages: it keeps the
kernel running without a screen, in the circle and in its shared rooms.

`jni.c` is the native half: events in, bytes out, one function that draws. In Java, `Core` has the kernel's thread, the ledger and
the clock; `Ear` and `Mouth` are the microphone and the speaker; `Speech` is Android's own speech recognition and voice; `Screen` has the picture and all input; `Link` is the connection to the hub; `Web` does the web requests; `Heme` is the Activity.
`Media` keeps photos and sound in sealed pieces and reads them piece by piece (a song is never whole in memory); `Tune` plays, with the media session, the
sound focus and the notice; `Player` is the service that keeps the app alive while something plays; `Shot` lends the camera app one file to write the photo into.

- A cell is 10x20, 15x30 or 20x40 pixels, and larger ones are stretched from those. On a phone it is about 8 dp wide.
- The kernel is told the time only when it starts. When the clock or the time zone changes, it starts again from the ledger.
- The keyboard opens after a tap when the kernel says that text goes there (`heme_typing`): the prompt, a terminal, the editor, the agent.
- When Android takes a touch away, the kernel hears that, and nothing is pressed.
- A screen lock is known when Heme starts or comes to the front. If it was set or removed, the kernel starts again from the ledger.
- The kernel hears of the battery about every 50 seconds and of memory and heat every 10, but only when it is awake anyway. Android doesn't tell apps how busy
  the processor is, so that stays 0.
- `inCall` in `Core.java` reads the kernel's first row to know that there is a call. The kernel's log goes to logcat only in the debug build, and only when asked.
- `body/android/debug` has the hooks for the tests, such as a file in place of the microphone. `heme.apk` is compiled without them.
- On a round screen the picture fills the circle when the kernel has `heme_shape`, and otherwise the largest square in it.
- `targetSdk` is 36. From 37 on, Android asks the person before an app may reach the local network, where the hub is
  (`ACCESS_LOCAL_NETWORK`). Going there means asking for that when the first circle is joined.

## Tests

```
python3 tools/android_test.py
```

It makes an emulator of its own in a temporary folder in `out` and removes it at the end. Pictures go to `out/android/shots`.
It has eight parts, and `--part` runs one: `alone`, `leaves`, `rings` (sets the clock forward and restarts the phone), `circle` (with a real hub and a computer in a terminal; needs `out/heme-hub`
and `out/heme-linux-x64`; Android's own speech is turned off there), `speech` (Android's own ears and voice, with real words where `espeak-ng` is installed), `media` (a generated photo with a place hidden in it and two generated
songs, through a stand-in for the chooser; needs Pillow), `meaning` (the `meaning` job in a WebView nobody sees, with e5-small served from `out/ai/meaning`; skipped on a WebView older than 91) and `plain`. The microphone is a file, and the emulator has no sound, so nobody has heard Heme on Android yet.
That emulator runs x86-64, and arm64 translated. The kernels for all four CPUs run without Android too:

```
./in.sh qemu-arm out/android/cpu_test-armeabi-v7a      # also: qemu-aarch64 ...-arm64-v8a, qemu-i386 ...-x86
```

The hash they print must be the one of `node tools/probe.mjs`. No test has run on a real device, on Android 5 to 15, or on
real Wear OS or television software.
