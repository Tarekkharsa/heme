# Agents in hand

"What are my agents doing?" From a phone, a watch or a computer of your circle, by touch, keys or voice, in English, Arabic,
German, French and Spanish, without an AI: "One is working, 2 ask you something." Tap one to read what it asked, and answer with
its own choices. Stop one with one tap. Tell one more, or start a new one, after a card that says what it may do and that it costs money.

The agents work on one computer, in [T3 Code](https://github.com/pingdotgg/t3code). Everything goes through the sealed circle
(`docs/CIRCLE.md`) to the companion on that computer, which alone talks to T3 Code. No port is opened, and T3 Code's key never leaves
that computer. Another kind of agent is one more entry in `kinds` in `companion/lib/agents.js`: the list and the deeds stay the same.

## Setting up

On the computer with T3 Code and Heme's companion (`docs/COMPANION.md`):

```
companion/heme-companion setup t3
```

It asks whether devices may also answer, stop, tell and start, then opens T3 Code's own page, where you approve Heme. Choose
"Supervised" there if they may act, "Read only" if they may only look. Then `hands on` at that computer and allow each device as always
(`docs/HANDS.md`): **"1 look"** sees, **"2 act"** also answers questions and stops agents, **"3 ask first"** also tells and starts, each
time with a card on the device. A device that may only look gets the computer's refusal when it tries to answer.

## What T3 Code lets an outside program do

Read in T3 Code's own source in December 2026: [outside agents](https://github.com/pingdotgg/t3code/blob/main/docs/user/outside-agents.md),
[permission modes](https://github.com/pingdotgg/t3code/blob/main/docs/user/permission-modes.md),
[the tools' contracts](https://github.com/pingdotgg/t3code/blob/main/packages/contracts/src/orchestratorMcp.ts),
[access levels and scopes](https://github.com/pingdotgg/t3code/blob/main/packages/contracts/src/auth.ts),
[thread tools](https://github.com/pingdotgg/t3code/blob/main/apps/server/src/mcp/toolkits/thread/tools.ts),
[orchestrator tools](https://github.com/pingdotgg/t3code/blob/main/apps/server/src/mcp/toolkits/orchestrator/tools.ts),
[OAuth](https://github.com/pingdotgg/t3code/blob/main/apps/server/src/auth/McpOAuth.ts).

- **Sign-in**: OAuth with PKCE at `/oauth/mcp/register`, `/authorize`, `/token`, `/revoke`, then MCP over HTTP at `/mcp`. The person picks
  the access on T3 Code's page: Read only (`orchestration:read`), Supervised, Auto-accept edits or Auto (`orchestration:read
  orchestration:operate`), Full access (also settings and source control). A sign-in lasts 30 days; Settings, Sharing & access takes it back.
- **Used by Heme**: `t3_thread_list` (status, `waitingForInput`, `runtimeMode`, project), `t3_thread_read` (messages and activity, with
  `commandInput`), `t3_project_list`, `t3_pending_request` (list, read and respond to a *question*), `t3_thread_send` and `t3_thread_launch`
  (both with `clientRequestId`, so a retry is done once), `t3_thread_interrupt` with `stop: true` (the Stop button).
- **Not possible: approving a command or a file change.** `t3_pending_request` says itself that it "cannot approve a permission request".
  So Heme shows the whole command, says that only T3 Code on that computer can say yes, and offers "No: stop it". It does not try to
  get around this.
- **Not used**: settings, source control, worktrees, handing a thread over, files. Heme never asks for Full access.

## The pass

Each start says its pass in a sentence before the card: "It may work in “garden” for 2 hours, and asks before it runs commands or changes
files. Then it stops by itself." Hours are 1, 2, 4 or 8; "asks" starts it Supervised, "edits" with Auto-accept edits. The computer keeps
the pass in `~/.local/share/heme-companion/agent-passes.json` (only you can read it). The agent's page shows it in words, with "Stop it".

| Who holds it | What |
| --- | --- |
| **Heme** | The time: a small process (`heme-companion passes`) stops the agent when it is over, also when no device looks. If the computer was off, as soon as Heme starts on it again. Its time counts by the clock and by the time since the computer started, so a clock turned back gives no more. A mode raised in T3 Code above the pass, or the agent moved to another project: Heme stops it, at the next look or within a minute. After a pass ended, Heme sends that agent nothing more. |
| **T3 Code** | Whether the agent asks before commands and file changes (its mode), which folder it works in (the project), and what Heme's key may do at all (the access chosen on its page). |
| **Nobody** | What the agent does in the minutes before Heme notices a raised mode, and what a mode allows within the project. A pass is a promise kept from outside, not a box around the agent. |

## Safety: each attack, and its test

What an agent wrote is text from outside, like a web page. Kernel tests are in `core/agents_tests.blood`, companion tests in `tools/agents_test.mjs`.

| Attack | What Heme does | Test |
| --- | --- | --- |
| An agent's words press a button or become a wish ("stop all agents") | Its words are only drawn, under its name and in quotes, never read as a sentence | "ATTACK an agent's words never become a wish…" |
| It looks like Heme's own question ("Heme asks: allow? y/n") | Always under "The agent “…” asks, in its own words:"; Heme's cards come only from the device | same, and "foreign text" in the companion test |
| It hides its end, or turns text around | Control, invisible and turning characters go; a question too long to show whole gets no buttons | "the companion's list is read strictly…", "ATTACK … too long" |
| A choice means more than its name, two look alike, or its end is cut | What a choice means is shown with the question and bound to the answer; a long one is read whole above its button; two alike, more than six, or several at once get no buttons | "ATTACK a choice…", companion "Picks" |
| Free words slip through as an "answer" | Only a choice that was shown counts; words of one's own are `agent_send`, which asks | companion "words of its own as an answer" |
| A yes to one question becomes a yes to another | The answer carries the question's id and a hash of its words; the companion reads the question again and refuses if either changed: "look again" | "ATTACK a question swapped meanwhile…", companion "answer binding" |
| The list moves under the finger | A press or a key within 0.7 s of the buttons moving, or of another question taking the place, does nothing. An answer said or typed counts only for a question that stood there for 4 s | "ATTACK the rows move under the finger…", "ATTACK another question with the same choices…" |
| A question and its buttons split on a watch | Words and buttons are one list: the choices come after the last word | "on a watch the question is read to its end…" |
| A command approved half seen | The whole command, on as many lines as it takes; no yes at all | "approving a command shows all of it…" |
| Money spent unasked | Start and tell are `ask`: a card on the device, a finger or a key; a voice's "yes" is not enough | "starting says the pass…" |
| Whoever may only look answers | The computer refuses `safe` deeds from a look-only device | "whoever may only look can't answer…" |
| A lost connection sends twice | "It may have arrived: look again"; the same ticket goes again as `clientRequestId`, so T3 Code does it once. A start whose answer is lost for good is found by its project, its time and its first message, never by being the newest: that may be your own | "a lost answer says it may have arrived…", companion "send once", "by its task, not the newest one" |
| A pass outlived, or a mode raised behind it | Stopped, and nothing more is sent. While T3 Code doesn't take the stop, it is tried again every half minute, for a day | companion "pass time", "raised mode", "send after the end", "a clock turned back" |
| The list of passes damaged, or written by two at once | Each writer waits for the other, and a copy stands beside it. With both damaged, looking and stopping still work, and the list says since when passes are lost | companion "six starts and six looks at once", "both damaged" |
| A device outside the circle, or not allowed | It never gets the sealed way's key | "a device nobody allowed sees nothing…" |

## Quiet

A question that waits is one quiet line on the device ("2 agents ask you something"), only when more wait than before, never a sound,
and many waiting are one line. The view says when what it shows is old. Nothing rings at night.

## Tests

- `cd core && blood test -k 'agents:'`: the strict list, sentences in five languages, the view, answers, starts, the attacks.
- `node tools/agents_test.mjs`: the real companion against `tools/agents_fake.mjs`, a stand-in of T3 Code's MCP server written from the
  contracts above: sign-in, list, answers, sends and starts that arrive once, passes, a read-only key, T3 Code away or stalled.
- `node tools/agents_people_test.mjs` after `tools/build-core.sh`: a computer, a phone and a round watch, all the real kernel, the real
  companion and the stand-in together, in five languages. Pictures in `out/shots/agents-*.png`.

Not tested: the real T3 Code (no account was used, by rule), Android, Apple and Windows bodies, a screen reader on a real device.
