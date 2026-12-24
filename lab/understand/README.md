# Understanding what anybody says, on the device

A laboratory, not part of Heme: nothing here is wired into the kernel or a body. It answers one question with
measurements: how can Heme understand what a person says, in many languages, on the device itself, on an old phone
and in a browser, and never do a thing that wasn't meant?

**Answer in one line.** Keep the tables for what they are good at (exact deeds and reading the details: numbers,
times, names), and put a small multilingual sentence model beside them that only ever chooses among Heme's own
meanings. A deed of the tables is done only when the model agrees; what the tables don't understand the model
decides alone when it is sure, else it offers its best meanings as buttons. Measured on 669 new sentences in eight
languages: today 52 % right and 1.8 % wrongly done; with e5-small (118 MB, fits an old phone and a browser) 65 %
right and **no** wrong deed; with EmbeddingGemma 2 (206 MB, for computers and newer phones) 74 % right and no wrong
deed. A new language costs a few minutes of a computer plus an hour of one speaker's checking.

## The numbers

669 sentences people would say, written before any result (commit `lab/understand: 669 sentences…`): English 119,
Arabic 90, German 82, French 80, Spanish 80, and three languages Heme doesn't have, Turkish 73, Hindi 71,
Indonesian 74. Typing slips, dialect (Egyptian, Levantine, Gulf Arabic; Bavarian; Hinglish; casual Indonesian), half
sentences, and 176 (26 %) that ask for nothing Heme can do or aren't meant for it. Each has one of 45 meanings
(`decide.mjs`). Scoring (`score.mjs`): **right**; **wrongly done**, any deed other than the one meant, or any deed
for a sentence that wanted none; **asked**, nothing done (a question, buttons, or "I didn't understand"); **net** =
right − 10 × wrong, per 100 sentences. *Right on a button*: of the asked, the meant meaning was one of the buttons.
*Risky wrong*: a wrong deed that deletes, shares, calls, undoes, rings or ticks off.

| way | right % | wrongly done % | asked % | right on a button % | risky wrong | net | new 3 languages: right / wrong % |
|---|---|---|---|---|---|---|---|
| Today's tables (kernel) | 52.2 | 1.8 | 46 | 0 | 1 | 34 | 28 / 1.8 |
| A: n-gram, 8 languages (in kernel) | 59.6 | 2.4 | 38 | 16.6 | 8 | 36 | 54.6 / 3.7 |
| B: e5-small + head | 56.1 | 0.1 | 43.8 | 32.9 | 1 | 55 | 56.4 / 0 |
| B: EmbeddingGemma 2 + head | 75.6 | 0.3 | 24.1 | 18.1 | 2 | 73 | 73.9 / 0 |
| C: Qwen3.5-0.8B + grammar | 46.3 | 0.9 | 52.8 | 23.5 | 1 | 37 | 41.7 / 0.9 |
| C: Gemma 4 E2B + grammar | 86.8 | 7.2 | 6 | 0.1 | 12 | 15 | 87.2 / 6.9 |
| Tables checked by n-gram, n-gram only offers | 47.5 | 0.1 | 52.3 | 31.1 | 1 | 46 | 28 / 0.5 |
| **Tables checked by e5-small + head** | 64.6 | **0** | 35.4 | 21.5 | 0 | 65 | 56 / 0 |
| **Tables checked by EmbeddingGemma 2 + head** | 74.3 | **0** | 25.7 | 15.4 | 0 | 74 | 73.4 / 0 |
| Gemma 4 E2B = EmbeddingGemma 2 + head | 83.6 | 0.6 | 15.8 | 13.3 | 3 | 78 | 85.8 / 0.5 |
| Gemma 4 E2B = EmbeddingGemma 2 + head, safe | 74 | 0.1 | 25.9 | 22.9 | 0 | 72 | 75.7 / 0 |

How often the best guess is the meant meaning, before any rule about certainty (`top1.mjs`): EmbeddingGemma 2 + head
87 %, Gemma 4 E2B 83 %, e5-small + head 78 %, n-gram 65 %, Qwen3.5-0.8B 56 %. Understanding is not the problem of the
small models; knowing when they are sure is. Gemma 4 E2B understands most and is the most overconfident ("the
letters are tiny" → smaller text; "apaga la luz de la cocina" → dark look; 13 % of the sentences for nobody acted on).

What each costs. Measured on one core of the desktop CPU this ran on (a desktop processor of 2023, shared with other work), the
same core throughout. An old phone's core is taken as **about 10× slower** (a budget phone of 2019–2021; phones with
only Cortex-A53 cores more like 15–20×): an estimate, not a measurement. Energy is estimated from that time at
0.3 W for one busy small phone core.

| way | download | one core, native | one core, WebAssembly | old phone, estimate | energy per sentence, estimate |
|---|---|---|---|---|---|
| tables | 0 (in the 8.0 MB kernel; 250 KB of table source) | — | 10 ms (includes a redraw) | ~0.1 s | ~30 mJ |
| n-gram | 1.3 MB (2.9 MB unpacked), integer weights | 0.06 ms | same order | < 1 ms | ~0 |
| e5-small + head | 118 MB int8 + 17 MB tokenizer + 69 KB head | 13 ms | 24 ms | 0.15–0.25 s | ~0.05 J |
| EmbeddingGemma 2 + head | 174 MB q4 + 32 MB tokenizer + 138 KB head | 169 ms | 862 ms | 2–9 s | 0.5–2.5 J |
| Qwen3.5-0.8B Q4_0 | 563 MB | 0.6 s, plus 14 s once for the rules | not tried | ~6 s, plus minutes once | ~2 J |
| Gemma 4 E2B Q4_0 | 2.84 GB | 1.4 s, plus 22 s once | not tried | does not fit in 2–3 GB | — |

Memory: the weights above are what has to sit in memory; the Node processes measured 0.5–0.6 GB for the
embedding ways (most of it Node and the tokenizer's tables) and llama-server 1.2 GB for Qwen with an 8k context.
Energy is small in every case (100 sentences a day at 1 J is 0.2 % of a phone battery); waiting time is what an old
phone feels.

## What exists today (looked up 24 December 2026, primary pages)

- **Models a page may use from the browser.** Chrome's Prompt API (Gemini Nano, `LanguageModel`) is stable for web
  pages since Chrome 148, accepts only English, Japanese, Spanish, German and French (no Arabic), and needs Windows,
  macOS, Linux or a Chromebook Plus with 22 GB free and a GPU over 4 GB or 16 GB of memory; "Chrome for Android, iOS
  … are not yet supported" (developer.chrome.com/docs/ai/prompt-api, updated 2026-10-21; /docs/ai/get-started,
  2026-12-02). It can be held to a JSON Schema (`responseConstraint`). Not for Heme's people, but a fine extra where present.
- **Models a phone brings along.** ML Kit GenAI Prompt API on Android uses Gemini Nano through AICore on recent
  flagships only (Pixel 9 and newer, some Samsung, Honor, OPPO, vivo…; developers.google.com/ml-kit/genai, updated
  2026-12-14), and only in the foreground app. Apple's Foundation Models need an Apple Intelligence device (iPhone
  15 Pro or newer). Neither reaches an old phone.
- **Running your own in a page.** WebAssembly (ONNX Runtime Web 1.31-dev, Transformers.js 4.3.2) works everywhere;
  WebGPU is in all major browsers but not on old phones; WebNN is still an origin trial (Chrome 146–148) and Android
  was left out of it (blink-dev, February 2026).
- **Sentence models with free licences.** EmbeddingGemma 2 (Google, Apache 2.0, September 2026; 270 M text part,
  100+ languages, Matryoshka 128–768; ai.google.dev/gemma/docs/embeddinggemma, ONNX at
  huggingface.co/onnx-community/embeddinggemma-2-ONNX); EmbeddingGemma 300m (Gemma terms, gated on Hugging Face);
  multilingual-e5-small (MIT, 118 M, ~100 languages; huggingface.co/intfloat/multilingual-e5-small);
  paraphrase-multilingual-MiniLM-L12-v2 (Apache 2.0, 50+ languages). jina-embeddings-v5-text-nano is CC BY-NC: not free.
- **Small generative models.** Gemma 4 E2B (Apache 2.0, April 2026; 2.3 B effective, 5.1 B with embeddings; 35+
  languages out of the box, 140+ in pre-training; GGUF by ggml-org); Qwen3.5-0.8B (Apache 2.0, February 2026, 201
  languages). Grammars that hold a model to valid answers: llama.cpp GBNF (release b13683, 2026-12-24), used here.

Downloads came only from Hugging Face model pages of the authors or of ggml-org/onnx-community and from llama.cpp's
GitHub releases, into the ignored `out/ai/` (5.0 GB with tools). No account, no upload.

## The ways that were built

- **Today's tables** (`tables.mjs`): every sentence goes to the built kernel (`out/heme.wasm`, commit 75b3a49) on a
  phone body without any model, from the same desk (a shopping list with milk, a clock, a timer, football on
  Tuesdays). What Heme did is read from what it said, in all five of its languages (patterns made from the kernel's
  own word tables), and from what it stored. A draft is kept, as a person tapping "keep" would.
- **A: n-gram** (`ngram.mjs`): letters in groups of two to four and words, hashed into 65,536 buckets, a softmax
  layer, weights stored as bytes. Inference is adding integers: it could live in the kernel, deterministic.
- **B: sentence model + head** (`embed.mjs`, `head.mjs`): the model turns a sentence into a vector; a softmax layer
  of 69–138 KB, trained in seconds on the made-up sentences, gives each meaning a probability. The nearest made-up
  sentences give the same meanings without the head (`rank.mjs`), worse calibrated (68 % right at 1 %).
- **C: generative model + grammar** (`llm.mjs`): llama-server, a list of the 45 meanings with two English examples
  each, and a grammar that allows only a meaning's name. Certainty is the probability of the chosen tokens.

Nothing was trained on the test sentences. The made-up sentences: 211 plain English seeds (`seeds/en.tsv`, written
once), said again by Gemma 4 E2B in each other language "the way an ordinary person would type it on their phone"
(`translate.mjs`, `seeds/*.tsv`, not checked by a person), plus two paraphrases each for English, German, Spanish and
part of Arabic and Indonesian (`paraphrase.mjs`, `more/`; this run was stopped to stay within eight cores). Slips are
added at training time. Thresholds were chosen only on 78 sentences from Heme's own tests (`said_dev/tests.tsv`),
never on the 669. 20 of the 669 (3 %, stock phrases like "help", "hola", "mode sombre") also occur among the made-up
sentences (`overlap.mjs`).

## How it would sit in Heme

The kernel stays as it is: deterministic, no clock, no chance. A sentence model is a **job of the body**, like the
`think` job of today (`core/understand.blood`, `docs/COMPANION.md`): the kernel sends the sentence, the body answers
one line per meaning with an integer score (per mille). The answer comes in through the border like any reply, so
record and replay still give the same picture. The kernel then decides with fixed integer thresholds:

1. The tables run first, as now. If they would do a deed and the model's best meaning is the same, it is done.
   If they differ, both meanings become two buttons ("Put the clock away?" / "Delete the clock?").
2. If the tables didn't understand, the model's meaning is used when its score is over the threshold, and then the
   kernel's own readers fill in the details (the number of minutes, the time, the item, the town) from the sentence,
   with the meaning known; a detail that can't be read is asked ("A timer — for how long?").
3. Otherwise its best two meanings are offered as buttons; "nothing for me" gives today's answer.

The body runs the model where it can: in the browser with ONNX Runtime Web (WebAssembly; WebGPU where there is one),
on Android with ONNX Runtime Mobile (CPU, or NNAPI's successor where it helps), on a computer in the companion.
Without the model file Heme is exactly today's Heme. The n-gram, alone, can go into the kernel, since it is integers.

## What happens to the tables

They stay, and stop growing sideways. Rows that read details (numbers in five languages, times, dates, names, items,
"every Tuesday") and rows for deeds stay and are the reason no model needs to write a wish. Rows that only add
another way of saying the same thing (`said.py`'s synonyms, `near.blood`'s neighbours) are no longer the way to
widen understanding: a missing way of saying becomes made-up sentences for the model, per language, in a file. The
tables did 2 % wrong deeds on their own (a slip read as another word: "how tall is the eiffel tower" → a counter
"How"; "shopping list delete karo" → a new shopping list; "kauf mir ein Zugticket" → on the shopping list), and the
model's check removes those.

## A new language in a day

1. The 211 English seeds are said again in the new language by a local model: here 27 minutes for seven languages
   on one computer (about 4 minutes each), offline.
2. One speaker reads the 211 lines and fixes what is odd: about an hour.
3. Paraphrases if wanted (another model run), the vectors and the head (seconds).
4. The screen's own words (`tools/words.py`) are separate work, as today.

Measured: Turkish, Hindi and Indonesian with no rows of their own were understood 54 % right by EmbeddingGemma 2
(it is multilingual already); with the machine-said rows 74 % right and no wrong deed. The n-gram went 21 % → 61 %
best-guess accuracy with them; it needs the rows more.

## The person's own words

When Heme asked and the person tapped the right button, or kept what it made, the sentence and its meaning become one
more example in the person's own folder on the device: nothing is trained, nothing leaves, one row is added, and it
can be taken back. Measured honestly (`learn.mjs`, each sentence judged before it can teach): **no gain on this set**
(67 % before and after), because each "person" here rarely says the same thing twice. By construction a person's
own way of saying a thing is understood from the second time on, which is where it matters (a grandmother's word
for her pills); a test with real repeats is still to be done.

## What stays certain by design

- A model only chooses among Heme's 45 meanings (the grammar, or the head's fixed list). It cannot invent a deed,
  write a widget or name a program.
- Deleting, sharing, calling, undoing, ringing and ticking off are never done on a model's word alone: either the
  tables and the model agree, or it is a button.
- The tables' own deeds are checked by a second opinion that learned differently.
- Everything a model starts is a draft or can be undone, as today.
- The decision is integer arithmetic in the kernel on what the body answered: the same answer gives the same deed.
- Only what the person typed or said goes to the model; nothing from a page or a peer.

## A plan, in steps that each work

1. **(small)** Make `node lab/understand/tables.mjs` a gate in `tools/`, so every new row shows its gains and its
   new wrong deeds on 669 sentences; fix the trap below. Put the n-gram into the kernel only as a check on the
   tables' deeds and as buttons where they fail (measured: wrong deeds 1.8 % → 0.1 %, right on a button 31 %).
2. Add the `meaning` job and e5-small + head in the browser and Android bodies (118 MB, after a yes, like the
   companion's downloads): 65 % right and no wrong deed, Turkish, Hindi, Indonesian at 56 %.
3. EmbeddingGemma 2 + head where the device is fast (companion, WebGPU, newer phones): 74 %, no wrong deed.
4. Move synonym rows into seed files per language; add Turkish, Hindi and Indonesian as above.
5. On computers with the companion, add Gemma 4 E2B as a second opinion and for questions (`SAY`): 84 % right,
   0.6 % wrong, or 74 % and no risky deed with the safe rule.
6. The person's own words, with a test of real repeats.

If only one thing is done: steps 1 and 2. If no model may ever be downloaded, step 1 alone gives up a little of
today's understanding (47.5 % right instead of 52 %), removes almost every wrong deed, and puts the right meaning
one tap away for a third of the sentences that fail today.

## Found on the way

- **Typing "note x" (any "note" and a word) traps the kernel** at 75b3a49, on every body, while it is being typed
  (before Enter): `node lab/understand/tables.mjs` records it as `trap` for "note que la clé est sous le pot de fleurs".
- After an Arabic sentence Heme switches to Arabic but the draft's line stays English: "مؤقت is ready. … Keep it,
  change it or drop it?".
- The slip reader turns a question into a deed: "how tall is the eiffel tower" is read as "how tally …" and a
  counter called "How" is offered.

## Running it again

Everything writes into `results/` (kept) and `out/` (ignored).

```
sh tools/build-core.sh                                          # inside ./in.sh: out/heme.wasm
node lab/understand/tables.mjs                                  # today's tables, 669 sentences, ~2 minutes
node lab/understand/ngram.mjs --langs en,ar,de,fr,es,tr,hi,id --name ngram_8
# Models: see "What exists today" for the pages. Expected under out/ai/:
#   m/e5/{tokenizer.json,config.json,tokenizer_config.json,onnx/model_quantized.onnx}       (intfloat/multilingual-e5-small, onnx/model_qint8_avx512_vnni.onnx)
#   m/egemma2/{tokenizer.json,config.json,tokenizer_config.json,onnx/model_q4.onnx{,_data}}  (onnx-community/embeddinggemma-2-ONNX)
#   m/gemma4/gemma-4-E2B-it-Q4_0.gguf, m/qwen35/Qwen3.5-0.8B-Q4_0.gguf, llama/llama-b13683/  (ggml-org, llama.cpp releases)
#   node/ with: npm install @huggingface/transformers@4.3.2
node lab/understand/embed.mjs --model egemma2 --langs en,ar,de,fr,es,tr,hi,id --name egemma2_8
node lab/understand/head.mjs egemma2_8
llama-server -m out/ai/m/gemma4/gemma-4-E2B-it-Q4_0.gguf -t 8 -np 4 --port 18431 &
node lab/understand/translate.mjs tr        # made-up sentences for a language
node lab/understand/llm.mjs --name llm_gemma4_e2b
node lab/understand/score.mjs lab/understand/results/*.jsonl
node lab/understand/cascade.mjs lab/understand/results/tables.jsonl lab/understand/results/e5_8_head.jsonl
node lab/understand/agree.mjs lab/understand/results/llm_gemma4_e2b.jsonl lab/understand/results/egemma2_8_head.jsonl
node lab/understand/wasm_time.mjs e5 100    # one core in WebAssembly; --native for ONNX Runtime itself
node lab/understand/summary.mjs             # the first table
```

Steps 1 and 2 are built (docs/DESIGN.md, "Meaning"). Their tools:

```
node tools/understand_test.mjs              # the gate: 669 sentences through the real kernel, the tables way and the meaning way, ~40 s
node tools/understand_test.mjs --wrong      # also each sentence that got worse; --update keeps the numbers in tools/understand.tsv
node tools/meaning_e5.mjs                   # e5 vectors of the training rows and of the 669 sentences (needs the four files of
                                            #   body/web/meaning.js in out/ai/meaning, and onnxruntime-web in its node_modules)
node tools/meaning.mjs                      # trains the n-gram and the head, writes core/sense_tables.blood
node tools/meaning.mjs --try | --cascade    # what they do on the tuned two thirds; --held only to report, never to tune
node tools/meaning_web_test.mjs             # the job in Chrome, with the model served from out/ai/meaning
```

A third of the 669 sentences (`held()` in `tools/understand_test.mjs`, by a hash of the id) were held out: nothing was tuned
on them. The tuning used the other 447: the n-gram's size and its rule (`SURE`, `VETO`), the head's `ACT` and `MARGIN`, which
meanings the model may do alone, and the lines it does them with. The simulations need what the tables did before the check:
`git show a6e3a70:tools/understand.tsv > out/tsv_base.tsv` and `--tables out/tsv_base.tsv`.

What came out (Heme as of 24 December 2026, right / wrongly done):

| | tuned 447 | held out 222 |
| --- | --- | --- |
| tables alone, before step 1 | 236 / 5 | 118 / 7 |
| step 1: tables checked by the n-gram | 235 / 4 | 117 / 7 |
| step 2: and the `meaning` job | 280 / 4 | 137 / 8 |

The rule that the n-gram stops every deed it doesn't see (as measured in the study) stopped Heme's own words in its tests ("a
calendar", "remove a", "put it away"), so it stops only when it is sure of something else. The one wrong deed the model adds
in the held-out part: "make the writing smaller" made the text larger. Embeddings put opposites close together; larger, smaller,
dark and light are candidates for buttons only. That was seen after tuning ended and is not changed here.

## Limits

One author wrote the test sentences, the seeds and the labels; the models translated the seeds, not the person, and
the overlap is 3 %. Some "wrong" deeds are arguable (the tables opening youtube.com when asked to, an LLM making a
page to write an e-mail), and were counted wrong. Timings were taken on a machine shared with other work, and the
old-phone and energy columns are estimates. The tables were scored on a phone body without powers to print or call.
The made-up sentences in Hindi, Turkish and Indonesian were never read by a speaker.
