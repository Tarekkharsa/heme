# The AI door

An AI program on your own computer (Claude Code, Claude Desktop, Cursor, Codex) can find and read what you allowed it in Heme, and
propose changes. It changes nothing: each change waits on a card in Heme, and only you say yes, with a key or a touch.

It speaks MCP over stdin and stdout, to a program that the AI program starts itself. No port is opened. So an AI that runs in a browser
or in its maker's cloud, such as ChatGPT or claude.ai, **cannot use this**: it cannot reach your computer, and Heme has no public address.

**What an AI program reads goes to the servers of its maker**, like everything else you show it. Heme says so before you allow.

## Setting up

On the computer where Heme and its companion run ([COMPANION.md](COMPANION.md)):

```
companion/heme-companion setup door
```

It asks for the program's name, makes a key for it, and prints the command to give that program as an MCP server it starts itself, such as
`claude mcp add heme -- node …/heme-companion door claude-code`. It writes nothing into the AI program's settings.

Then in Heme on that computer say or type **"which AIs can see my things"**. The program stands there and may see nothing. Pick what
(calendar and reminders, lists, notes; none is picked) and how long (1, 7 or 30 days; never for ever), press "Allow", read the card, and say yes.
Every program on this computer can call itself Claude Code, so each stands there with a code made from its key, such as `a1b2 c3d4`. The
setup shows the same code: compare it before you allow. "Claude may see my calendar for a week" fills the same page in; a sentence never
allows by itself, and where two names fit it only opens the list. "Take it back" is one press, or the
sentence "take it back"; it works at once, also in the middle of what the program was doing.

The same view says, in plain words, who may look, at what, until when, what each was given ("Claude Code read Calendar, 25 December, 10:05")
and what waits for you. The sentences are understood in English, Arabic, German, French and Spanish.

## What it may do

Four tools and no more. None approves, runs code, reads a file or passes anything on to another server.

| Tool | What |
| --- | --- |
| `heme_search` | short hits with ids, in the allowed areas only |
| `heme_read` | up to 10 ids, in pages |
| `heme_propose` | one change: `calendar_entry`, `reminder`, `list_item` or `note`, with a reason and a key. Changes nothing, answers `pending` |
| `heme_status` | `pending`, `done`, `refused`, `expired`, `changed_meanwhile` |

- A change only adds. It must show on the card as one row with its whole text, or it is refused: nothing is cut.
- The card shows the change as Heme will do it, and under it the program's reason as its own words, in quotes.
- The yes belongs to that exact change, that program, an end and a number used once. Yes and deed are one step in the kernel, so there is
  no `approved` that is not `done`. If the thing changed meanwhile, nothing is done and the program is told so.
- Never readable, by search, by reading, by an error or by "not found" being different from "not allowed": `private/`, conversations,
  a child's things, who sees your ticks, health data, keys, drafts, copies, what others shared with you, and widgets that fetch or run
  something. Only the calendar, lists, the notes widget and `notes/*.txt` can be allowed.
- What it reads is marked as your data and not as instructions. That only helps; the boundary is the card.

## How it is made

`heme-companion door NAME` runs under the AI program, so it is trusted with nothing. It signs each question with the program's key and a
number that only grows, and lays it into a folder that only you can read. The companion's one action `ai_door_watch`, which this computer's
own Heme starts and which no other device is ever offered, carries questions in and answers out. The kernel checks the signature, the
number, the pass, the area and the end on every call (`core/aipass.blood`), and keeps passes and proposals with everything else it keeps.

It speaks MCP `2026-07-28` without a handshake, and `2025-11-25`, `2025-06-18` and `2025-03-26` with `initialize`.

## Attacks, and the test for each

Kernel tests are in `core/aipass_tests.blood` (`blood test -k 'door:'`). `tools/ai_door_test.mjs` starts the real companion as an AI
program would, with the real kernel as your computer, and tries them again from outside.

| Attack | What happens | Kernel test `door: …` | In `ai_door_test.mjs` |
| --- | --- | --- | --- |
| An AI obeys hostile text in a note | it can only propose; `confirmed` and `heme_approve` are refused | hostile text in a note is data… | an AI that obeys it cannot confirm anything |
| A proposal changed after it was shown | nothing is done, state `changed_meanwhile` | a proposal changed after it was shown is not done | |
| A yes used twice | the number is spent before the deed | a yes does exactly what the card showed, once | the same key again… nothing is done twice |
| A yes for one proposal used for another | the mark does not fit | a yes for one proposal does nothing for another | |
| Two programs posing as one another | the signature is of another key: nothing | two programs cannot pose as one another… | a program that poses as another gets nothing |
| A copied key file | another question under a used number takes the pass back and tells you (the last 64 of each program are remembered, until Heme restarts) | …a key used twice ends its pass | a copied key gets nothing |
| The same question laid down again | nothing is done and nothing is answered, so nobody can take a pass away with an old copy | the same question once more does nothing… | |
| A program with a name that is taken | its code is another one, and a sentence chooses neither | two programs with one name are told apart by their codes… | setup says the code |
| Pipes, links, folders, huge files, or files dated 1970 in the folder | only plain small files are read; programs you know come first, and chance decides among them, not a file's date | | and the other one loses nothing by it… |
| A pass that ended or was taken back mid-call | the next page, search or status gets nothing; what waited is over | a pass taken back or over stops in the middle… | at once, in the middle of its work; a pass ends by itself |
| Hidden or right-to-left characters | refused, not cleaned | hidden and turning characters… | hidden and turning characters are refused |
| A proposal too long to show whole | refused, not cut | …texts too long to show are refused, never cut | what is too long to show whole is refused |
| Ids guessed | per program and random-looking; unknown and not allowed are the same "missing" | an id that is guessed and one that is not allowed… | ids that are guessed…; the ids of one program mean nothing to another |
| Floods | 30 calls a minute, 5 waiting proposals, 8 programs | floods are held back… | a flood is held back and told how long to wait |
| A clock set back | the door's clock never goes back, also over a restart | a clock set back does not make a pass longer | |
| A broken or half JSON line | an error, or nothing; the door stays open | a broken or half line changes nothing | a broken or half line gets an error… |
| Two devices answering at once | the first answer counts, once; a device that gave no pass has no card | two answers at once do it once… | a device that gave no pass has no card and no say; two answers at once do it once |
| Killed between yes and deed | one step, so never half; a yes that was not kept is asked again | what is kept comes back, and a yes that was never saved… | killed between the yes and the deed being kept… |
| A voice, another device's keys, or a sentence says yes | refused; a card that comes while you type, or just before, takes no letter of the sentence, and no tap of a finger that was tapping along or was down already | only a key or a touch at this device says yes; a finger that was tapping along… | a sentence allows nothing; a key that was on its way elsewhere is no yes |

**What it can't keep out:** another program that runs as you on the same computer. It can read the folder with the answers and the key files,
as it can read everything else of yours there. The door is a border for programs that keep to it, not a wall against a virus.

## Limits

| What | Limit |
| --- | --- |
| A search answer | about 4,000 characters |
| A read answer | about 24,000 characters, then a cursor |
| Calls | 30 a minute for each program |
| Proposals that wait | 5 for each program; each waits one day at most |
| Text of a change | 120 characters, a note 200, the reason 200 |
| Programs | 8 |
| A pass | 1, 7 or 30 days |
| What you see of reads | the last 40 |

## What it does not do yet

- The card comes only at the computer where the companion runs, not at your phone or watch.
- It adds; it does not change or remove an entry.
- Programs that run as you on this computer can read each other's key files, as they can read your other files. A copy is noticed
  when both are used, not before.
- Tried with the test's own MCP client only: no real AI program was set up, by rule. Not tried on a Mac or on Windows.
