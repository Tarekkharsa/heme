# Keys for services

A widget that shows your tasks, your code or your bills needs a key of yours at that service. **No AI, no widget and no other device ever
gets that key.** You give it once, on your computer. From there it goes to the one service it is for, and nowhere else.

## Using it

Once, on the computer that has Heme's companion ([COMPANION.md](COMPANION.md)): `companion/heme-companion setup keys`.

Then ask for a widget as always: "show my open tasks from example.com". When it needs a key, it stands under "what needs you" on that computer:
"Tasks needs your key for api.example.com". Press it, type or paste the key (it shows as dots), press "Let it use the key", read the card and
say yes. The widget then works on all your devices, as long as that computer is on.

"Keys for services" opens the page at any time, in English, Arabic, German, French and Spanish: which widget may use which key, "Take it
back", "Use another key", "Forget the key". A sentence only opens the page. It never gives a key or a yes.

## What a widget can do with it

It writes `needs key api.example.com` at its top ([WIDGETS.md](WIDGETS.md)). Then

- it may read (`GET`) from exactly that host, over https, and do **nothing else**: no other host, no files, no agent, no plugin, no engine. What it
  reads has no way out;
- it says where the service wants the key (bearer, a header, or a part of the address), and never sees what stands there;
- your yes is for the widget **as it is written now**. Changed by a single letter, by you, an AI or another device, it asks again;
- it can't be shared with another person, and one that is shared can't become one with a key;
- what it holds is its own: no other widget may read it, no model is told of it, and it goes when something else takes the widget's place.

## How it is made

| Part | What it does | What it never has |
| --- | --- | --- |
| The widget | names the host and the address | the key |
| The kernel on that computer (`core/keyring.blood`) | checks the widget, the address and your yes, on every request, from its own copy | the key, except while you type it: then it hands it on and forgets it |
| The companion (`companion/lib/keyring.js`) | keeps the key, makes the request, answers with what the service said | the yes: it does what this computer's Heme asks, within its own rules |
| Your other devices | ask that computer for the widget's answer | the key |

The yes is kept with the device's own keys and not as a file, so no widget, agent, plan, rewind or other device can write one.

## Attacks, and the test for each

Kernel: `core/keyring_tests.blood` (`blood test -k "keys: "`). Companion: `node tools/keyring_test.mjs`, with a pretend service.

| Attack | What happens |
| --- | --- |
| A widget sends what it read, or the key, to another host | such a widget is refused when it is read: one host and no other right |
| An AI or a device rewrites a widget that was allowed | the yes was for other letters: it asks again |
| It is rewritten while the card is open | the yes gives nothing |
| It is written back later, letter for letter | the yes ended with the widget: it asks again |
| Another device names another address, port or widget, also at the same host | the computer asks only what its own copy of the widget asks now. What was just chosen on a phone may take up to 8 seconds to arrive |
| Another widget, a model or an AI at the door reads what it holds | refused, however the line with the key is written |
| The plain way for web requests is used for such a widget | refused on both sides, so nothing goes out without the check |
| A redirect carries the key elsewhere | no redirect is followed |
| The host's name leads to the router or this computer, at once or the second time (DNS rebinding) | every address is checked, and the connection goes to the address that was checked |
| A false certificate, a proxy, a switch that turns certificates off | the certificate is always checked, and no proxy is used |
| The service repeats the key in its answer | any eight letters of it in a row are blotted out: plain, up to three layers deep in the escapes of addresses, JSON, scripts and pages, in base64 and in hexadecimal. This is the last net, not the wall: a service that wants to can always hide it |
| The key stands in an error, a log, the ledger, the screen or a save | errors are our own words; logs hold sizes; the page shows dots |
| A voice, a sentence or another device's keys give a key or a yes | only this computer's own keyboard and touch do |
| The page goes away under the hands that type a key | the rest is swallowed until Enter or a pause, so it is no sentence for a model and no answer on a card. Cards of other devices wait until the typing is over |

## What it does not do

- **It reads only.** A service that changes something on a `GET` can't be told from one that doesn't. Choose a key that may only read.
- **The person decides what a host is.** A yes for the wrong service gives that service the key. The card names it in full.
- Programs that run as you on that computer can read the file with the keys, as they can read your other files. It isn't encrypted there,
  because whatever could open it would stand beside it.
- **Your own devices are trusted with the answers.** A device of your circle could say that it keeps keys and give a widget false answers, as
  it could write a false widget: all of them share your files. What it never gets is a key.
- An address that depends on something only one device knows, such as its name, works only where the key is.
- One computer answers. With two that keep different keys, a phone asks the one that is better off, and a key only the other has isn't found.
- The key passes through Heme's memory while you type it. It isn't written anywhere from there.
- No keys on a device without a companion yet, and no services that want a sign-in page (OAuth) or a name and password.
