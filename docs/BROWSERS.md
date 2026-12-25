# Heme in Chrome, Firefox and Safari

The page `out/heme.html` is the same in every browser: opened as a file, or given by a hub. There is no public address yet: the page
comes from a computer where `./heme` runs (its address for other devices stands in `~/.heme/hub.log`), or as the file itself,
which `tools/build-all.sh` makes. It speaks the browser's language from the first screen, when Heme speaks it. Heme draws its own letters, so a word looks the
same in each of them, down to the pixel. What differs is what a browser lets a page do. Where one can't do something, Heme doesn't offer it,
or says so in a sentence in the person's language.

`node tools/engines_test.mjs` tries the page in Firefox and in WebKit, the engine of Safari, beside Chromium. They are Playwright's builds,
without a window, in a container of their own (`tools/engines_test.Dockerfile`) that has no network; without docker the test says so and
is skipped. Pictures go to `out/shots/engines/`, with what a screen reader finds and the table below as it came out.

## What works

| | Chrome | Firefox | Safari (WebKit) |
| --- | --- | --- | --- |
| Starts from a file or a hub, with the same kernel | yes | yes | yes |
| Keys, letters made with a dead key or an input method, Arabic | yes | yes | yes |
| A phone: taps, the phone's keyboard, a long press, the keyboard making the screen smaller | yes | yes | yes |
| Sharp at two and three pixels to a point: the screen is exactly the kernel's pixels | yes | yes | yes |
| Keeps your things sealed, and has them after starting again or the back button | yes | yes | yes |
| Storage refused, or its key thrown away: says so and writes nothing | yes | yes | yes |
| In a circle through the hub, with each of the others | yes | yes | yes |
| A card: everything back in a new profile | yes | yes | yes |
| Printing: the sheet goes to the browser's own dialog | yes | yes | yes |
| A link to a map opens the phone's own map (Apple Maps on an iPhone) | yes | yes | yes |
| The microphone (https or this machine only) | yes | yes | yes |
| Understands more of what you say with a model on the device, after a yes (the `meaning` job; `node tools/meaning_web_test.mjs`) | yes, tried | not tried; needs WebAssembly SIMD | not tried; needs WebAssembly SIMD |
| Understands free talk and answers plain questions with an AI in the page, after a yes (the `brain` job, 3.4 GB; `node tools/brain_web_test.mjs`, and `tools/brain_real_test.mjs` with the real model) | on a computer with a graphics card the browser can use (WebGPU) and 8 GB of memory; tried in Chrome 158 on Linux with WebGPU switched on. Not on a phone | not tried; needs WebGPU and JSPI | not tried; needs WebGPU, JSPI and relaxed SIMD |
| Heme hears by itself, without a computer in the circle, with ears it fetches once after a yes (the `ears` job; `node tools/ears_web_test.mjs real`) | yes, tried | yes, tried | yes, tried |
| The browser's own ears, fetched at the first press of talk, with the words on the screen while they are spoken | Chrome 139 and later, on the device, for the languages it has a pack for (not Arabic) | no | no |
| A notice of the system when something rings | yes | yes | only from the home screen, see below |
| Shaking when something rings | Android | no | no |
| Full screen button | yes | yes | not on an iPhone |
| The phone's share sheet | Android | Android | yes |

Heme hears by itself in all three. Chrome uses its own ears on the device where it has them. Everywhere else, after one yes, Heme fetches a helper that understands English, Arabic, German, French and Spanish
(about 570 MB, or about 400 MB where the graphics chip reckons with half-size numbers), keeps it on the device and hears with it from
then on, also without the internet. The sound never leaves the device. `node tools/ears_web_test.mjs real` fetches it in each engine over
a line that breaks off once, and lets it hear ten sentences said by natural voices in the five languages, silence and noise. In the
container, without a graphics chip for pages, each engine wrote all ten down right; after the button was let go, half of them were there
within about 2.3 seconds in Firefox, 3.2 in WebKit and 3.5 in Chromium, and the slowest took 3.3, 5 and 9 seconds. A device that needs longer than two and a half
seconds for a sentence is told so once, in seconds. Firefox has no sound card in the container, so there the test gives the kernel
the sound the page's microphone would give. It was not tried on a real phone yet: a phone needs room for the helper in its memory, and one
that says it has less than 4 GB isn't offered it. Where the helper can't run, Heme hears through a computer in the circle, as on a watch.

Until its own ears are here, Heme uses the browser's where they stay on the device (Chrome 139 and later with the speech pack). Safari has
ears of its own (`webkitSpeechRecognition`), but they send the sound to Apple and can't say whether they do, so Heme doesn't use them.
Firefox has none.

## When the browser throws things away

A browser may delete what a page keeps: when the device runs short of room, and Safari after seven days in which Safari was used but this
page wasn't opened. The helper that hears is among those things, and is fetched again when it is gone. A page on the home screen of an iPhone counts its days apart and is spared. Heme asks the browser to keep its things
for good (`navigator.storage.persist()`) at the first press after it started with something to lose. Chrome decides by itself, Firefox asks
the person, Safari says yes on the home screen. If the answer is no, Heme says once, on its first screen:

> This browser may throw away your things here: Safari does after seven days without a visit, unless Heme is on the home screen.
> Your other devices or a card bring them back.

with a button to make a card. Both help: a device that joins the circle again gets everything from the others, and a card gets it from the
hub's sealed copy even when no other device is left (`tools/card_test.mjs`, and here in Firefox and Safari). What a private window
keeps is gone when it closes; a page can't tell that it is in one, so Heme says nothing there.

## On an iPhone

Nearly every browser on an iPhone is Safari's engine inside. Add Heme to the home screen (Share, *Add to Home Screen*) and use it from there: it keeps its
things apart from Safari's, isn't cleared after seven days, and opens without the address bar. Then:

- **Join inside the app.** A link or a code scanned with the camera opens in Safari, not in the app. Open Heme from the home screen and
  say "put my things here" with the card's letters, or open the invitation's address there.
- **Something that rings is heard only while Heme is open**, as in every browser. Safari shows notices of the system only to an app on the home
  screen, and only through a service worker, which the page of `hub-cloud/` has and a home hub's doesn't. With the ring/silent switch on silent
  an iPhone also mutes a page's sound.
- **The microphone** needs https (a hub on Tailscale or Cloudflare, [ANYWHERE.md](ANYWHERE.md)) and a press first. So does sound.
- A page saved as a file can't run on an iPhone: Files shows it without its program. Use the address of a hub.

What the test can't see, because it needs a real iPhone, and what we took from Apple's and WebKit's documentation:

- the keyboard on the screen: on an iPhone it covers the page instead of making it smaller, and the page shrinks itself to what is left;
- that sound and speech start after the first press, and that the voices of the phone are found;
- a long press without the phone's magnifier or menu, and scrolling with the finger;
- the print dialog of the phone, and how the sheet comes out on paper there (the sheet itself looks the same in all three engines);
- the camera opening a card's or an invitation's address in Safari;
- what a home-screen Heme may do: notices, keeping the screen awake (iOS 18.4 and later), the microphone;
- that the seven days are counted as described, and that a page on the home screen is spared them;
- VoiceOver: the test reads the tree of buttons and text the page offers, which is the same in all three engines, not what VoiceOver says;
- how much battery the turning cell of the first screen costs. Without a graphics card the engines use 45% (Chrome, Firefox) to 210%
  (WebKit) of one processor for it, and 7 to 28% while only a clock changes. A phone draws it with its graphics chip.

- older iPhones: a hub sends the page with rules that allow WebAssembly by `wasm-unsafe-eval`. A Safari that doesn't know that word refuses the
  kernel, and the page stays empty. Which versions those are we didn't find out; WebKit 27 knows it.
