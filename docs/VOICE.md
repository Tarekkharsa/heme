# Talking to Heme

Tap the button once and speak, as on the telephone. Heme hears when you have finished, shows the words, does it, says the answer and
listens again, until you hang up. Nothing is held.

```
▄████▄  ▄▄▄▄▄▄▄▄▄▄▄▄▄▄
██▌▐██ ▐● tap to talk ▌
▀████▀  ▀▀▀▀▀▀▀▀▀▀▀▀▀▀
```

- **Tap** the button for a call: you talk and Heme answers, with your hands free.
- **Hold** it instead for a single sentence, for example where it is loud. Let go to send.
- **While you write** in a text, a tap takes down what you say and stops by itself after a pause.
- **Press while Heme speaks** and it is quiet at once and listens to you.
- Say **"stop"** to stop everything, **"undo"** to take the last change back.

The face shows what is going on: it listens with round eyes, looks around while it thinks, and moves its mouth while it
speaks. On a watch the whole face is the button.

**The words appear while you still talk**, if the computer that listens for you is fast enough, and a widget you wish for forms from them.
Nothing is done before you have finished. What Heme offers next on a button you can also say.

## What you can say

These work without any AI model. You can say them in your own way, with "please" or "could you", in English.

| You want | Say |
| --- | --- |
| An app | "open Firefox", "launch the calculator" |
| A website | "open github.com", "open YouTube", "open the Wikipedia website" |
| A file | "open report.pdf", "open the file called Budget 2026" |
| A web search | "search for a hotel in Rome", "look up the weather in Dubai" |
| Music | "play", "pause the music", "next song", "go back a song" |
| Volume | "turn it down a bit", "mute", "set the volume to 40" |
| Typing | "type see you at five" |
| Keys | "press enter", "press control shift T" |
| Windows | "what windows are open", "switch to the terminal" |
| The lock | "lock my computer" |
| Your screen | "what does this error mean", "take a look at my screen" |
| Work on code | "open a thread that fixes the login bug in shop" |
| A message on a computer | "show a message on studio saying dinner is ready" |
| A command | "run the command git status" |
| What waits for you | "what needs me?", "read my notifications" |
| An answer | "Postgres", "the second one", "tell it to use the old name" |
| A widget | "put a clock on my phone", "make the timer red" |

**Which computer.** With one computer you need not say it. With more, add its name: "on studio", "on my laptop". If two fit,
Heme asks. Said at a computer itself, it means that computer.

**When you type by voice**, everything after "type" is text. Put the computer first if the text ends in a place: "on studio, type I
left it on my phone". The full stop at the very end is left out.

**When Heme isn't sure, it asks.** It does one thing at a time, right away, and only things your computer offers. It never
guesses a file, an address or a project you didn't say. With a model connected, the model gets the sentences these rules don't know, and it
can choose only from the same list.

## Calls

A call is a conversation. The microphone stays open, Heme finds out by itself when you have finished a sentence, answers, and listens again. It
remembers what was said during the call, so "and send it to Anna" works.

| You want | Do this |
| --- | --- |
| To begin | tap the button or press the talk key (F9) once, or type or say "chat" or "let's talk" |
| To interrupt | just speak: Heme is silent at once |
| To close the microphone for a moment | F9, or tap **mute** |
| To end | say "hang up" or "goodbye", press Esc, or tap **hang up** |

- **You always see it.** The top row is red as long as the microphone is open. It shows the time and which of your devices hears and thinks.
  Tap the picture below to put it away; the red row stays.
- **It ends by itself** after two minutes in which nobody spoke, when the page stays hidden for half a minute, when the device sleeps or is locked by
  Heme, when it leaves the circle, and when the computer with ears goes away.
- **Heme does what it does when you type.** Every sentence goes the way a typed one goes, so whatever can be typed can be said. The answer
  is shorter, because the rest stands on the screen, and a page that only shows something goes away at your next sentence. When Heme
  didn't understand, it says what comes near.
- **Several steps.** With a model connected, Heme can do one thing after the other and says what it did: "I opened the budget. Shall I send it?"
  It does at most six steps before it asks you again.
- **It may do no more than with the button.** A call hears everybody in the room, also a television. So a risky step still waits for your touch, and no
  voice pairs a device, turns on hands or starts a call on another device. After Heme read something from outside, such as the titles of windows,
  whatever its model plans next needs a touch too.
- **Nothing is sent while nobody speaks.** Your own device tells speech from silence, hiss and hum. Only sentences go to the ears.
- **Its own voice.** The browser takes the echo out. Heme also knows what it is playing and how loud that comes back, and takes only something
  clearly louder for you. With a loud speaker and no such help from the browser, come closer to interrupt, or press F9. Headphones avoid all of this.
- When the call ends, the conversation is forgotten. The ledger notes that there was a call and how long, not what was said.

A call is with Heme. "call Sara" still calls Sara on the telephone. "chat", "let's talk", "lass uns reden", "parlons", "hablemos" and "لنتحدث" begin a conversation, and so does "call"
on its own, as before.

## With a key of your own

Somebody who has a key from OpenAI or from Claude can use it: say or type "use my own key" in the browser, and paste it on the page that
opens. `body/web/own.js` does this; the other bodies don't have it yet.

| With a key from | You get |
| --- | --- |
| OpenAI | a **live call** (GPT-Live): it hears you while it speaks, in your language, and you interrupt it by speaking. And answers to what Heme's own rules don't know |
| Claude | answers to what Heme's own rules don't know. The voice stays the one of this device |

- **Heme still does the work.** The voice of a live call has no hands. It hands each wish to Heme, which does it by the same rules as ever: a
  risky step waits for your touch, and no voice answers it.
- **What it costs.** The service bills your key: a live call about 5 US cents a minute, a question usually less than one cent (December 2026).
  Make a key only for Heme and set a monthly limit for it.
- **What leaves the device.** In a live call your sound, and what Heme answers. For a question, the sentence and what Heme needs to answer it.
  Heme asks OpenAI not to store it (`store: false`). When Claude's largest model declines a question, Anthropic lets another of its models
  answer (server-side fallback).
- **Where the key is.** On this device only, encrypted by the browser with a key that can't be taken out of it. It goes to no other device of
  your circle, and no widget, program or AI can ask for it. Still, whoever can change the page Heme comes from, or run code in this browser as
  you, could use it. That is why OpenAI and Anthropic advise against keys in a browser, and why a limited key of its own is the right one here.
- "Forget my key" deletes it.
- The microphone closes with the call, and the call ends when the page is left.

Not yet tried with a real key: the tests play OpenAI's and Anthropic's side (`tools/live_web_test.mjs`).

## Reading aloud

These work in English, Arabic, German, French and Spanish, typed or said, on every device that has a voice:

| You want | Say |
| --- | --- |
| To hear what is on the screen | "read the screen", "read this to me", "lies mir das vor", "lis-moi l'écran", "léeme esto", "اقرأ الشاشة" |
| Quiet | "stop reading", "hör auf zu lesen", "arrête de lire", "deja de leer", "توقف عن القراءة" |
| Slower or faster | "slower", "faster", "langsamer", "plus vite", "más despacio", "أبطأ" |
| As it was | "normal speed", "normales Tempo", "vitesse normale", "velocidad normal" |

The speed is kept (`system/speed`). A list or a timer asked for by voice is kept as it is said, and the voice
says so the first time. A draft that
waits is dropped by voice too, and kept by voice when it may see and change nothing: "keep it", "behalte es", "garde-le", "guárdalo",
"احتفظ به". What would get any right needs a touch on keep.

## On a device alone

A phone or a browser with no computer beside it hears and speaks with its own system:

- **Android 13 and later** writes down what you say with Android's speech recognition, and reads with Android's voice. Only voices that work
  without the internet are used. An older Android reads aloud but doesn't hear by itself.
- **A browser** reads with its own voice, where the browser has one on the device (Chrome, Edge and Safari mostly do).
- **Chrome** has ears of its own for many languages, English, German, French and Spanish among them, that stay on the device. The first
  time you press talk Heme has Chrome fetch them, which takes some seconds, and the call begins by itself. Your words stand on the screen
  while you speak, and what you asked for is done within a second after the last one. You can talk over Heme's answer: it is silent when
  your words come, and its own voice is never taken for yours.
- **Where a browser has no such ears** it hears with ears
  of Heme's own, in Chrome, Edge, Safari and Firefox, on a computer and on a phone: a helper that understands English, Arabic, German,
  French and Spanish and finds out by itself which one you speak. The first time you press talk, Heme asks: it can fetch the helper once,
  for nothing, about 400 MB (570 MB on a device whose graphics chip can't help), or you can use a key of your own, or not now. While it
  comes you can type, the screen says how far it is, and after a break it goes on where it stopped. After that Heme hears you without
  the internet. On a device with a graphics chip a short sentence is written down in a second or two. Without one it takes several
  seconds, and Heme tells you how many when the helper is ready.
- **Where nothing can write speech down** and the device can't run the helper, a browser offers to use a key of your own when you press
  talk. Other devices have no talk button then, and the talk key says so. Typing always works, and "read the screen" still reads.
- The first time you press talk, Heme says why it needs the microphone, and then the system asks.

## A voice never approves anything

A voice can be misheard, and others may talk near you. So "yes" and "approve it" never allow a risky action. You get a card with exactly
what will happen, and you touch it. Ordinary questions, such as "Postgres or SQLite?", you can answer by voice.

## Where the sound goes

- The microphone is on only while Heme shows that it listens. Nothing from before the press is kept. In a call the last half second is
  kept until somebody speaks, so that no sentence loses its beginning.
- Nothing is sent until there is speech. If you say nothing, Heme says "I heard nothing" and throws the sound away.
  A live call with your own key is the exception: there the service listens as long as the call lasts and isn't muted.
- The sound goes sealed to a computer of your own circle that has ears, in pieces of one second, so the words come sooner. The hub in between
  can't read it.
- That computer joins the pieces in memory, gives them to its speech program and wipes them. A recording whose end never arrives is wiped
  after 20 seconds.
- Your device wipes each piece once it is handed on. Heme writes no sound to a file or to the ledger.
- The words and the answer leave the screen after two minutes.
- On a device alone the sound Heme recorded is handed to the system's speech recognition, and nothing else opens the microphone. Where the
  system says its recognition stays on the device, that is all. Where it may send the sound to the company that made it, Heme asks you
  first, once, on a card you touch: a voice can't answer it. Until you say yes, a computer in your circle with ears is used instead, if
  there is one.
- With Heme's own ears in a browser the sound stays in the page: the helper runs there, and nothing but its files, once, came from the
  internet. What is not speech, and what the helper isn't sure of, is thrown away as nothing.
- It stays that way unless you connect a voice service yourself, such as with a key of your own. Then that service gets the sound.

## When it doesn't work

| Heme says | Do this |
| --- | --- |
| "No sound comes from the microphone. Is it allowed?" | Allow the microphone for Heme in the browser or the phone's settings |
| "I heard nothing." | Hold the button a little longer, or come closer |
| "No words came back. Is the computer with ears awake?" | Wake that computer, and look whether its speech program runs |
| "The call ended. Nobody spoke for two minutes." | Press twice to begin another |
| "No computer lets this device use it yet." | At the computer, turn on Hands and allow this device |
| "The computer doesn't answer. It may still be working on it." | Look at that computer before you ask again |
