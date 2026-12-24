# A family: a child's day in pictures, "May I?", and what people do together

Three things on top of what was there, and no second system: two widgets (`catalogue/kids-routine.cell`, `catalogue/together.cell`) and one shared
thing of its own kind, `heme ask 1`. They travel as any shared thing does (`docs/SHARING.md`); the circle's keys and links are untouched. Code:
`core/family.blood`, `core/mayi.blood`, `core/mayi_desk.blood`, `core/doing.blood`. Words: `tools/said.py` and `tools/words.py`, each under `FAMILY`.

## A child's routine as pictures

| Language | Said |
| --- | --- |
| English | "Lina's evening: pyjamas, teeth, story, light off at 8", "an evening routine for Lina: bath, pyjamas, a story, sleep" |
| Arabic | "مساء لينا: بيجامة، أسنان، قصة، إطفاء النور الساعة 8" |
| German | "Jonas' Morgen: aufstehen, anziehen, Frühstück, Zähne putzen, Schuhe, Schultasche um 7:30" |
| French | "la soirée de Lina : pyjama, dents, histoire, lumière éteinte à 8" |
| Spanish | "la noche de Lina: pijama, dientes, cuento, luz apagada a las 8" |

The line must say whose it is ("Lina's", "for Lina", "de Lina", an Arabic name after the word). "Monday morning: gym, emails" stays the calendar's and
the routines' (`docs/DAY.md`). Where a name may be two ("Linas Abend"), Heme asks "Is the child called Lina or Linas?" with two buttons.

**What the child sees:** one step: its picture, its few words, its time if it has one, "then: Story", a bar, and "done", "read to me", "later", "back". "Later"
puts the step behind the others and says nothing about it. After the last one a star and "All done". By voice "done", "later", "read it", in the five languages,
while the routine is in front. "Read to me" speaks the step on that device, or shows it large where there is no voice. Each step's words find one of 16 pictures
(teeth, shoes, bed, story …); a step without one shows its number, never a picture that is only near.

**What it leaves out, on purpose:** no points, streaks or praise by the device, and nothing of the days before: the widget keeps today's ticks only. No bell
unless asked: once kept, Heme offers "ring at 19:30" (half an hour before the first step with a time); "Lina's evening rings at 7:30" and "Lina's evening
doesn't ring" set and stop it.

**On the child's device:** the button "put it on Lina's device" is "share Lina's evening with Lina": the ordinary link, opened once on the tablet, old
phone or watch. Both sides hold one routine and either can tick. **No secret watching:** while it is shared, its head on the child's device reads
"Mum sees this · Lina's evening", and on the parent's "Lina sees this · Lina's evening" (`kids_title`), read out by a screen reader like any head.

## "May I?"

| Said | Where | What happens |
| --- | --- | --- |
| "Lina may ask me" ("Lina darf mich fragen", "Lina peut me demander", "Lina puede preguntarme", "دع لينا تسألني") | parent | A card that says what it is; then a link for Lina's device |
| the buttons "More time", "A video", "Visit a friend", or own words in the field | child | The question goes. "take it back" removes it |
| "ask Mum whether I may watch a video"; "may I go to Noor's?" asks back with one button "ask Mum" | child | The same, by words |
| "yes", "not now", "let's talk": one press, or the word with the question in front, or "tell Lina yes" | parent | The child sees "Mum says: yes" and the time |

The parent's card, word for word: "Lina can ask you from their device: more time, a video, a visit to a friend, or in their own words. You answer with one
press: yes, not now, or let's talk." "Only your own devices can answer. Each answer belongs to one exact question, and one that comes after two hours does
nothing." "You see what Lina asks here, and Lina's device says so. Nothing else of that device is shown to you." "Your yes is your word. Heme can't lock or
unlock an app, a video or a door on Lina's device." The child's side says "Mum sees what you ask here, and nothing else on this device." and "You can take it
away whenever you like."

**Bound to the exact question.** Making it draws an Ed25519 key. The secret half is a file of the parent's own circle (`asks/NAME`), never in the
room and never told to a model; the public half stands in the widget's text, which both agreed to on a card (a changed widget is refused). An answer
is signed over the thing's id, the question's id, its moment, its exact words, the answer and its moment (`mayi_statement`). The kernel shows an
answer only when the signature fits the newest question (`mayi_now`). So:

- **A child's device can't give itself a yes.** It can write anything into the shared state; without the secret no kernel shows it as an answer.
- **A late yes does nothing.** A question is open for two hours by the parent's clock; after that there is nothing to press, and "tell Lina yes" answers "Lina's
  question is no longer open, so nothing was sent." A yes given in time that reaches the child's device after the two hours shows nothing there, and the parent
  reads "It didn't reach Lina's device in time, so nothing is shown there." A yes to the question before, or to the same words asked again, fits neither.
- **A yes is for what was read.** A question that came or changed in the last second takes no answer, so the child can't swap it under the parent's
  finger: "Lina has only just asked this: … Nothing was sent."
- The parent reads "Lina has seen it." or "It hasn't reached Lina's device yet."; a question shows once as a quiet message, never as an alarm.

## What Heme can't enforce, and doesn't pretend to

On Android and iOS Heme is one app among others. It can't lock another app, end a video or keep a child out of anything: Apple gives that only to apps holding
its Family Controls entitlement, and Google restricts the accessibility service that parental-control apps use for it. So a yes is the parent's word, shown
truthfully, and the card says so before anything begins: no timer that pretends to stop a game, no "locked" screen, no report of what the child did elsewhere.

## Together

| Said | What it is |
| --- | --- |
| "walk every evening together with Sam", "learn Spanish together with Noor" | Each ticks for themselves |
| "cook in turns with Sam and Noor", "pick up the children in turns with Sam" | One has it today, then the next one who is here |
| "whose turn is it", "who picks up the children today", "who cooks today" | "Pick up the children: Sam has it today." or "… Tom did it today. Next: Sam." |
| "I cooked", "I picked up the children", "Sam walked", or the tick | Done today. A tick for somebody else reads "says Tom" beside it |
| "I'm ill", "Sam is ill", "Tom is away until Friday", "I'm back" | "Sam rests today. The others go on, and nothing is counted. Get well soon." |

The same in the other four languages ("kochen abwechselnd mit Sam und Noor", "cuisiner à tour de rôle avec Sam et Noor", "cocinar por turnos con Sam y Noor",
"الطبخ بالدور مع سام و نور"). "Share Cook with Sam" gives the link; Sam may live in another home with another circle. A chores wheel is one such thing for each
chore.

**No race:** it says who did it today and on how many of the last seven days anybody did ("Done on 5 of the last 7 days", of all together). No count
for each person, no streak, no ranking, no "missed". Somebody ill or away is passed over in turns, and "not today" hands the turn on without a note.
Heme must know what to call this person ("What is your name?", asked once), because a tick says who set it.

## Who sees what, and what remains

- **A child's name, steps and times stay on the family's devices.** In the room they are sealed like every shared thing. A child's routine, a "May I?" and the
  answer key are told to no model (`family_private`, `told_never`). Nothing asks for a birth date, an age or a photo.
- **Names are claims.** Whoever holds a thing's link can write its state, so a changed program could tick as "Sam" without "says …". That is what
  sharing allows today (`docs/SHARING.md`); Heme's own kernel always writes who pressed. Only a "May I?" answer is signed.
- A child who changes the program on their own device can make their own screen show anything. A parent's device never shows a yes it didn't give.
- Two hours are counted by each device's own clock. A device whose person has no name ticks without "says". On a watch the head with who sees isn't
  drawn; the card before it and larger screens say it. The parent's device shows "Lina asks: A video?" as a message, also on a locked screen.

## What research changed

- Picture schedules are an evidence-based practice for autistic children ([Knight et al. 2015](https://link.springer.com/10.1007/s10803-014-2201-z),
  [run by parents, 2023](https://link.springer.com/article/10.1007/s40489-023-00390-6)); we found no trial with other children and claim nothing for them. A bedtime
  routine goes with better sleep in a cross-sectional, company-paid study of 10,085 mothers ([Mindell et al. 2015](https://pmc.ncbi.nlm.nih.gov/articles/PMC4402657)).
- Expected rewards weaken the wish to do a thing for its own sake ([Deci, Koestner & Ryan 1999](https://pubmed.ncbi.nlm.nih.gov/10589297/), 128 studies; disputed
  by Cameron & Pierce). Praise helps when it is sincere and about what was done ([Henderlong & Lepper 2002](https://pubmed.ncbi.nlm.nih.gov/12206194/),
  [Gunderson et al. 2013](https://pmc.ncbi.nlm.nih.gov/articles/PMC3655123), correlational). So no points and no praise from a device: a person praises.
- Parents who support autonomy have children who do better ([Vasquez et al. 2016](https://link.springer.com/doi/10.1007/s10648-015-9329-z), 36 studies). So the
  child ticks, may say "later", and asks instead of being blocked.
- Children rate parental-control apps far lower than parents do and call them invasive ([Ghosh et al. 2018](https://stars.library.ucf.edu/scopus2015/7883), 736 reviews).
  The UK Children's Code asks for an obvious sign to the child when a parent can see ([standard 11](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/childrens-information/childrens-code-guidance-and-resources/age-appropriate-design-a-code-of-practice-for-online-services/11-parental-controls/)).
- What an app on a phone may do: [Apple Family Controls](https://developer.apple.com/documentation/familycontrols), [Google Play on the accessibility service](https://support.google.com/googleplay/android-developer/answer/10964491),
  and a [control app blocked from the store](https://techcrunch.com/2020/08/04/parental-control-app-boomerang-repeatedly-blocked-from-play-store-losing-business).
- Chores felt to be shared fairly go with a better relationship ([Gillespie et al. 2019](https://pmc.ncbi.nlm.nih.gov/articles/PMC6426245)). The evidence on rankings is
  mixed, and we found no study of why families give up chore apps (one, [ChoreMonster](https://en.wikipedia.org/wiki/ChoreMonster), is gone).

**The assumption it rests on:** a child follows a routine more willingly when it is theirs to tick and the parent sees the same picture, and a family keeps a
shared habit longer when nobody is counted. We can't test that here. **Another way, weighed:** enforcement, where steps unlock the device and a yes unlocks an
app. Parents often ask for it, but Heme can't do it honestly on Android or iOS, the reviews above say children resent it, and a lock that can be walked around
teaches the wrong thing. Where Heme is the whole system, a real time limit is possible and needs its own design.

## Tests

`core/family_tests.blood` (9), `core/mayi_tests.blood` (6), `core/doing_tests.blood` (5): the sentences in five languages and those that stay somebody
else's, one step at a time on a phone, a watch and a round watch, a parent's phone and a child's tablet through the hub model of `share_tests.blood`,
a forged yes, a late yes, a yes for another question, damaged state, two homes, ill and away, and what leaves in the clear. `tools/family_test.mjs`:
three browsers at the real hub (a parent's phone, a child's tablet, a computer in another home), with pictures in `out/shots/family-*.png`.
