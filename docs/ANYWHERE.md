# Your circle from anywhere

At home, the hub is a small program on one of your machines, and only devices on the same network reach it. To
use your circle from a train, or the microphone on a phone, the hub needs an address the world can reach and a certificate
(https). This page helps you choose one, and says what each choice lets others see.

## Choose

| | Home only | Tailscale | Your own server | Cloudflare |
| --- | --- | --- | --- | --- |
| Works away from home | no | yes, on devices with the Tailscale app | yes | yes |
| Microphone, screen kept awake, install from Chrome | no (plain http) | yes | yes | yes |
| Terminals (`heme-linux-*`) | yes | yes | yes, with one more open port | not yet: they can't speak https |
| You need | nothing | a Tailscale account | a server and a name | a Cloudflare account |
| Costs | nothing | nothing for a person, see their site | the server | nothing within the free limits below |
| Who gives your browser the page | you | you | you, on a rented machine | Cloudflare |

**If you use Tailscale already, take that.** Nobody outside can even knock, and the page comes from your own machine. **If you want a
link that opens on any phone, take Cloudflare.** Take your own server if you have one and look after it.

All of them carry the same circle. A device can move to another hub by opening an invitation with the same code there.

### Home only

    out/heme-hub --lan

### Tailscale

On the machine that runs the hub. Turn on MagicDNS and HTTPS Certificates once, on the DNS page of Tailscale's admin console.

    out/heme-hub                                                # listens on this machine only
    tailscale serve --bg 7777                                   # https://MACHINE.TAILNET.ts.net/
    tailscale serve --bg --tcp 7777 tcp://localhost:7777        # for terminals: MACHINE.TAILNET.ts.net:7777
    tailscale serve status
    tailscale serve reset                                       # takes both away again

Use `serve`, not `funnel`: funnel opens it to the whole internet. The name of the machine and of your tailnet get into the public list of
certificates, so don't put a secret in them.

### Your own server

A name must point at the server, and ports 80 and 443 must be open. Caddy gets the certificate and renews it.

    tools/build-all.sh && node hub-cloud/build.mjs
    HEME_HOST=heme.example.org docker compose -f hub-cloud/own/compose.yaml up -d --build

Without containers, `heme-hub` is one static file, and Caddy is another. Put `hub-cloud/dist` at `/srv/page`, then:

    out/heme-hub &
    HEME_HOST=heme.example.org HEME_HUB=127.0.0.1:7777 caddy run --config hub-cloud/own/Caddyfile

`heme-hub` keeps the sealed copies for people's cards (CIRCLE.md, "The card") as files: `--copies DIR` says where, and without it they go
to its user's own folder for data. The container has no such folder, so it keeps none until `--copies /copies` and a volume there are added
to `compose.yaml`; Heme then tells a person who asks for a card that this meeting place keeps no copies.

Terminals connect without https: open port 7777 too (see `compose.yaml`) and give them `heme://heme.example.org:7777/#CODE`. What they
send is sealed all the same, but the room name passes in the open. Anyone who finds the hub can use it: it takes 64
clients in all and has no limit per address.

### Cloudflare

You need an account at cloudflare.com. Then, on a machine with Node 22 or newer:

    tools/build-all.sh
    cd hub-cloud && npm ci
    npx wrangler login        # opens a browser
    npm run deploy            # says the address: https://heme-hub.YOURNAME.workers.dev
    npm run check -- https://heme-hub.YOURNAME.workers.dev

The first time it may ask which name you want before `.workers.dev`. An update is `npm run deploy` again. `npx wrangler delete` removes it.

**The free limits, in daily use** (checked in December 2026):

| Limit | What it means here |
| --- | --- |
| 100,000 requests to rooms a day; 20 incoming messages count as one ([prices](https://developers.cloudflare.com/durable-objects/platform/pricing/)) | An open Heme says hello every 3 seconds, which is 1,440 requests in 24 hours. So about 69 devices could be open day and night, or five with room for well over a million other messages |
| 13,000 GB-seconds a day of running rooms (same page) | About 28 hours of work. A room counts only while it handles a message, and passing one on takes a moment |
| 100,000 calls of the Worker a day ([limits](https://developers.cloudflare.com/workers/platform/limits/)) | One for each connection made, and for each request to an address that doesn't exist |
| The page and its files | [Free and without a limit](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) |

Nothing is charged on the free plan. When a limit is passed, the hub stops until midnight UTC and your devices go on alone and
sync later; the page still opens. A stranger who hammers your address can use up a day like that. A device whose page is closed costs nothing, and
a room without messages sleeps.

Our own limits: 16 devices in a room, 60 connections a minute from one address and into one room, and for each device about 200 frames and 1 MB a second after a
first burst of 600 frames and 8 MB. Who passes one is disconnected and may come back. The limit per address is
[approximate and per Cloudflare location](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/).

## Who sees what

| | Your files, words, keys | The invitation's code | Addresses, times, sizes, device ids | Room name |
| --- | --- | --- | --- | --- |
| The hub, wherever it runs | no | no | yes | yes |
| Cloudflare, when it is the hub | no | no | yes | yes |
| Tailscale | no | no | which of your devices talk, and when | no |
| Your internet provider, a café's Wi-Fi, with https | no | no | your address, the hub's name, times and sizes | no |
| The same, with plain http at home | no | no | yes | yes |
| **Whoever serves the page, if they turn bad** | **yes** | **yes** | yes | yes |

Sizes and times say something: a key press and a large file look different. The room name lets someone into the room to listen to sealed frames or to
disturb. It doesn't open them. Our Worker stores nothing and logs nothing. What Cloudflare notes about its own network is up to Cloudflare.

## What the page keeps on the device

The page keeps its ledger in the browser, sealed with a WebCrypto key that can't be exported and lives in IndexedDB. A copy of
`localStorage` alone gives nothing; a copy of the whole browser profile does. If the key is gone (site data partly cleared), the page
says so, writes nothing, and offers "Start over here", which keeps the locked copy under another name. Over plain `http` from
another address browsers give no WebCrypto, and the ledger stays as before.

## The page is the weak spot

The hub can't read your circle. The **page** can, because it is Heme itself. If the server that gives you the page turns bad, or somebody breaks into it, it can hand you a
changed page that sends your circle's secret away. No sealing helps against that. This is what we do about it:

1. **The page is kept.** After the first visit your browser opens its own copy, also offline. The server no longer decides at every visit what runs.
2. **A change is a question.** When the server has another page, you see both hashes and choose. *Keep mine* is remembered.
   `https://YOUR-HUB/?about` shows what you have, and lets you take the other one later.
3. **It must match its hash.** The browser refuses a page that isn't the one it was told about.
4. **The hashes are public.** Each release is listed in `hub-cloud/HASHES`. `node hub-cloud/check.mjs https://YOUR-HUB` compares a server with
   that list. Anyone can run it, from anywhere, as often as they like.

**What this protects against:** updates you didn't notice; a page swapped by mistake, by a cache, or by someone who can change only that file.

**What it does not:**

- *The first visit.* You take what you get. Compare the hash if it matters.
- *A server that is set on it.* The part that keeps the page (`sw.js`) also comes from the server, and browsers fetch it again by themselves. A server
  that replaces it wins, without a question. No web page can prevent that; our tests show it happening.
- *A lie to you alone.* `check.mjs` sees what the server gives to it, not what it gives to you.
- *Checking from inside.* A small loader with a hash in it ("subresource integrity") is no protection by itself, since the loader comes from the same
  server. It is only how point 3 is done.
- *A stronger lock in the browser.* A key the page can't read out doesn't help either: a bad page would simply use it.

So: **use a page from someone you would let into your circle, or from yourself.** If you don't trust the server at all, use Heme as a program (terminal, Android, Linux), or:

**Save the page.** `https://YOUR-HUB/?about` has *Save it as a file*. That file never changes and no server can touch it. Open it, and join with your
invitation. It is good on a computer. On phones a page from a file can't use the microphone and can't be installed.

## Phones

- **iPhone, iPad:** open the address in Safari, then Share, *Add to Home Screen*, and open it from there. That app has a memory of its own, apart from Safari's,
  so join your circle inside it. Do this even if you don't care for the icon: Safari
  [forgets a site's data](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/) after seven days of use without a visit to it, and with it
  your place in the circle. Apps on the home screen are not touched by that. A link or a card scanned with the camera opens in Safari, not in that
  app: open Heme from the home screen and type the card's letters there. In Safari itself Heme says once that it may forget, and offers a card.
  More in [BROWSERS.md](BROWSERS.md).
- **Android:** open the address in Chrome, then the menu, *Install*.
- An https page can't connect to a hub at home that has no certificate. Use one hub that all devices reach.

## Going direct

Two devices on one network could talk without the hub, using WebRTC. `hub-cloud/page/direct.js` does this: the hub carries three short sealed texts to introduce
them, then frames go straight across, and through the hub again when that fails. It uses no relay and, unless told to, no outside server.
**It is ready and tested, but Heme doesn't use it yet.**

It is worth having for steering and voice, where the way to a data centre and back is felt, and it keeps running when the internet goes away. It is not worth it for
saving money, and it brings no secrecy: the frames are sealed either way. It fails on networks that keep their devices apart (many guest networks) and between different networks,
and newer versions of Chrome [may ask](https://developer.chrome.com/blog/local-network-access) before a page may reach the local network.

To use it, the kernel must do two things: carry the introduction as a question of kind `direct`, and say how many devices are here. A frame is for
the whole circle, so the page may leave the hub out only while *all* of them are connected directly.
