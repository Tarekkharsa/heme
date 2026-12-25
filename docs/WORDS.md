# The words, checked

A list of 3,019 words that people use when they build software, held against Heme. Words that can't apply here (cloud products, React, SQL,
scrum) are left out. **Has**: it is there and a test uses it. **Half**: it works with a gap, which is named. **Missing**: not there.

## Safe

| Words | State | Where, or what is missing |
| --- | --- | --- |
| Memory safety, undefined behavior, checked arithmetic | has | the kernel is Blood. The bodies are small C programs around it, and those are not memory safe |
| Least privilege, deny by default, allowlist | has | a widget names what it touches; helpers and actions are lists ([hands](HANDS.md)) |
| Sandbox | has | the kernel and engines are WebAssembly without imports; guests on Linux can run in a cage |
| End-to-end encryption, replay attack | half | [the circle](CIRCLE.md) and [its keys](KEYS.md); nobody has audited it |
| Revocation, key rotation | has | `circle without PHONE` goes on with new keys ([the circle](CIRCLE.md)) |
| Forward secrecy | half | a circle with its own keys steps its secret once a day, so a stolen device opens nothing from before the last step ([the keys](KEYS.md)). A circle from before, until it changes over, and things shared with other people: missing. No healing after a key was copied |
| Post-quantum | missing | the circle's secret travels in notes that rest on X25519, and signatures are Ed25519. A place for a second exchange is kept, with its number signed ([the keys](KEYS.md)); no ML-KEM is written |
| Encryption at rest | has | sealed with the system's own keys on every device but bare metal ([sealed at rest](DESIGN.md#sealed-at-rest)). On a Linux desktop the key lies beside it, which stops a copy, not your account |
| Prompt injection | has | outside text is marked, and an agent that read some can't act on it alone |
| Human in the loop, step-up authentication | has | a card for risky deeds, only a touch says yes, with the screen lock if asked |
| Artifact signing, secure boot | half | updates are signed with Ed25519 and checked against a key in the program ([updates](DESIGN.md#updates)); the images are not signed for Secure Boot |
| SBOM, dependency scanning, secret scanning | missing | [THIRD-PARTY](../THIRD-PARTY.md) is written by hand |
| Input validation | has | every frame, file and widget is checked in the kernel |
| Threat model | has | written for the circle, hands, moving in and the lent browser |

## Fast and light

| Words | State | Where, or what is missing |
| --- | --- | --- |
| Tickless idle, battery | has | bodies sleep until the kernel has something to do ([Rest](DESIGN.md#rest)) |
| Load balancing, model routing, circuit breaker | has | [who does what](DESIGN.md#who-does-what) |
| Backpressure, load shedding, graceful degradation | has | a strained device puts off what nobody waits for and draws less |
| OOM killer, nice | has | helpers and guests go before the desktop, on Linux |
| Thermal throttling | half | Heme reads heat on Linux; no phone or Mac tells it yet |
| cgroups, scheduler priority for the program in front | missing | |
| Sleep, hibernate | half | on the Linux image by words, its key and the lid ([the computer itself](DESIGN.md#the-computer-itself)); no hibernate |
| App size | half | the kernel is one file of about 4.5 MB; its letters could go into packs |
| Streaming (first word early) | missing | an answer comes when it is whole |

## Reliable

| Words | State | Where, or what is missing |
| --- | --- | --- |
| Event sourcing, write-ahead log, point-in-time restore | has | the ledger; rewind to any moment |
| Crash recovery, process death | has | a crash is a restart from the ledger |
| Offline first, eventual consistency | has | each device has all of it; the circle evens it out |
| Conflict resolution (CRDT) | half | the newest version of a file wins, two edits of one file aren't merged. What a widget shared with another person holds is merged value by value ([sharing](SHARING.md)) |
| Timeout, retry with backoff, idempotent | has | the circle and helpers |
| Structured logging, distributed trace | has | [the log](DESIGN.md#the-log) |
| Metrics, SLO | missing | `work` shows usual answer times, nothing is kept |
| Backup, restore, recovery key | has | another device of the circle is a copy. For one device, or all of them lost: [a card](CIRCLE.md) opens a sealed copy at the hub, a picture or eight groups of letters. A lost card can't be recovered |
| Atomic update, A/B update, roll back | half | the Linux terminal and the Linux image on a PC swap whole and go back by themselves ([updates](DESIGN.md#updates)); ARM, the Pi and bare metal not yet |

## Nice

| Words | State | Where, or what is missing |
| --- | --- | --- |
| Accessibility, screen reader | half | each thing has its words and can be pressed: TalkBack, VoiceOver, browsers, Windows. Elsewhere Heme reads the screen itself. No blind person has tried it yet |
| Contrast, dark mode, reduced motion | has | [say it](MOVING.md) |
| Dynamic type (the system's letter size) | missing | |
| Touch target, responsive design | has | |
| Right-to-left, input method, i18n | half | [writing](WRITING.md); Devanagari isn't joined. Heme itself speaks English, Arabic, German, French and Spanish from the first screen, in the language the browser, phone or computer says, and the sentences of every day (find, add to a list, share, call, go back, what can't be done, reminders with a day) are understood and answered in all five, as are the fixed answers, a call, the voice page, shared cards, the shelves and notices; the tools for programmers and an agent's window are English |
| Empty state, onboarding | has | empty on purpose, and one question at a time that can be skipped |
| Push notification while it is closed | missing | |
| Voice activity detection, echo cancellation, barge-in | half | [calls](DESIGN.md#calls); tested with recorded sound, never in a room |

## Working with AI

| Words | State | Where, or what is missing |
| --- | --- | --- |
| Agentic loop, tool use, permission mode | has | read, propose, a person applies |
| Generative UI | has | widgets are made from words |
| Bring your own model, local model | has | any program that reads a question and writes an answer |
| Context engineering | half | only what a wish needs is sent; long talks aren't summed up |
| Eval, golden dataset | missing | tests use pretended models; nothing measures how good real answers are |
| MCP | half | [the AI door](AI-DOOR.md): an AI program on the same computer finds, reads and proposes over stdio, and a person says yes on a card. Heme uses no MCP server of others except T3 Code's, plugins are Heme's own, and an AI in a vendor's cloud cannot reach it |

## How it is built

| Words | State | Where, or what is missing |
| --- | --- | --- |
| Unit, integration and end-to-end tests | has | for each body, with pretended hubs, webs and models |
| CI | half | GitHub tests Windows and Apple, and fuzzes the kernel for a minute; Linux and the page are tested by hand before a push |
| Reproducible build | half | a container with fixed tools; nobody has compared two builds |
| Deterministic simulation, fault injection | half | circles of several kernels run on one pretended clock; no random faults |
| Fuzzing, shrinking | has | [every export](DESIGN.md#record-and-replay), with a member of the circle who lies; a crash shrinks to a few calls and becomes a kernel test |
| Record and replay | half | [a bug is a file](DESIGN.md#record-and-replay); the page and the tools record, the other bodies don't |

## What this says to do next

1. Seal the ledger on bare metal too.
2. Updates that go back on ARM, the Pi and bare metal too, and images signed for Secure Boot.
3. Answers that start before they are finished.
