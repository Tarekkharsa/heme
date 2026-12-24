// "Where was I", habits that hang on a prayer or the sun, and the look back on the week, played on the real kernel as a
// person says them, in five languages, on a phone and a round watch: `node tools/day_test.mjs` after tools/build-core.sh.
// A model is attached to every one of them and must never be asked. Pictures go to out/shots/day-*.png.
import path from 'path'
import { person } from './person.mjs'

const shots = path.resolve(import.meta.dirname, '../out/shots')
const phone = { cols: 53, rows: 52, body: 'browser', powers: 1 | 2 | 2048 | 8192 | 16384 }
const watch = { cols: 24, rows: 12, body: 'wear', powers: 1, round: true }
const DAY = 86_400_000
let failed = 0
const check = (who, what, ok, p) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${who}: ${what}`); if (!ok) { failed++; console.log(p.parts()) } }
/// What a screen reader says, and the buttons it names.
const said = p => p.parts().split('\n').filter(l => l.startsWith('said\t')).map(l => l.slice(5)).join(' ').replace(/\s+/g, ' ')
const buttons = p => p.parts().split('\n').filter(l => l.startsWith('button\t')).map(l => l.split('\t')[2] ?? '')
/// A finger on the button named so, found as a screen reader finds it.
const tap = (p, re) => {
  for (const l of p.parts().split('\n')) {
    const [kind, at, label] = l.split('\t')
    if (kind === 'button' && re.test(label ?? '')) { const [x, y, w, h] = at.split(' ').map(Number); p.tap(x + (w >> 1), y + (h >> 1)); p.wait(400); return true }
  }
  return false
}
/// Every question to a model, which must stay empty.
const minded = (o = {}) => { const asked = []; return [asked, { ...o, model: q => { asked.push(q); return 'FAIL' } }] }
const say = (p, s, ms = 500) => { p.say(s); p.wait(ms) }

{ // Somebody who is interrupted all day, on a phone.
  const who = 'phone', [asked, o] = minded(phone), p = await person(o)
  say(p, 'where was I')
  check(who, 'nothing yet, and how to keep a place', /I don't see anything you were in the middle of/.test(said(p)), p)
  say(p, 'a shopping list with milk, eggs and bread', 1500)
  say(p, 'I bought the milk', 800)
  say(p, 'a timer for 10 minutes', 800)
  say(p, "I'm in the middle of the taxes")
  check(who, 'a thread is kept by hand', /I'll keep your place: taxes/.test(said(p)), p)
  p.key(27); p.wait(300)
  say(p, 'I got distracted')
  const s = said(p)
  check(who, 'where was I: the thread first, the timer, the list', /Where you were, the newest first/.test(s) && s.indexOf('taxes') < s.indexOf('Timer') && /Shopping/.test(s), p)
  check(who, 'a button for each, at most three', buttons(p).filter(b => /taxes|Timer|Shopping/.test(b)).length === 3, p)
  p.wait(1500); p.shot(`${shots}/day-phone-where.png`, 16)
  check(who, 'the timer button says the time left', tap(p, /Timer/) && /Timer: \d+:\d\d left/.test(said(p)), p)
  say(p, 'go on with the taxes')
  check(who, 'going on by words', /Back to “taxes”/.test(said(p)), p)
  say(p, 'the taxes are done')
  check(who, 'done lets it go', /“taxes” is done/.test(said(p)), p)
  // An hour of quiet: nothing comes by itself.
  p.key(27); p.wait(3000)
  for (let i = 0; i < 120; i++) p.wait(30_000)
  check(who, 'nothing nags', !/Where you were|ready to look back/.test(said(p)), p)
  // The timer rang meanwhile, as timers do; it is pressed away.
  for (let i = 0; i < 3 && /Reminder/.test(said(p)); i++) tap(p, /^done$/)
  say(p, 'how was my week')
  const week = said(p).slice(said(p).indexOf('Your week'))
  check(who, 'the look back is kind', /Your week/.test(week) && /Shopping: one thing done/.test(week) && /Finished: taxes/.test(week) && !/missed|streak|score|%/.test(week), p)
  check(who, 'it asks once for a day of its own', /Shall I have this ready once a week/.test(said(p)) && buttons(p).some(b => /no, thank you/.test(b)), p)
  p.wait(1500); p.shot(`${shots}/day-phone-week.png`, 16)
  check(who, 'a day is chosen by a finger', tap(p, /every Friday/) && /ready to look back on every Friday/.test(said(p)), p)
  check(who, 'no model was asked', asked.length === 0, p)
  // Five days later, a Friday morning: the phone is picked up, and one quiet line waits.
  const saved = p.save(), [asked2, o2] = minded({ ...phone, saved, wall: 1_797_750_000_000 + 5 * DAY + 3 * 3_600_000 }), q = await person(o2)
  // The timer that rang while it was away is put aside first: the line waits for a calm screen.
  for (let i = 0; i < 4; i++) { q.wait(1500); if (/Reminder/.test(said(q))) tap(q, /^done$/) }
  q.key(27); q.wait(25_000)
  check(who, 'on the chosen day, one quiet line', /Your week is ready to look back on/.test(said(q)) && buttons(q).some(b => /not now/.test(b)), q)
  q.wait(1500); q.shot(`${shots}/day-phone-ready.png`, 16)
  check(who, 'show me gives the week', tap(q, /show me/) && /Your week/.test(said(q)) && !/Shall I have this ready/.test(said(q)), q)
  check(who, 'still no model asked', asked2.length === 0, q)
}
{ // Somebody who prays, in Dubai, whose habit hangs on Fajr and whose walk hangs on sunset.
  const who = 'anchors', [asked, o] = minded({ ...phone, zone: 240 }), p = await person(o)
  say(p, 'I live in Dubai', 900)
  say(p, 'after fajr I want to read')
  check(who, 'every day or only today is asked', buttons(p).length >= 2, p)
  tap(p, /every day/); p.wait(400)
  check(who, 'it rings 20 minutes after Fajr, moving with the sun', /20 minutes after Fajr/.test(said(p)) && /The next time: /.test(said(p)), p)
  p.wait(1500); p.shot(`${shots}/day-phone-fajr.png`, 16)
  p.key(27); p.wait(300)
  say(p, 'after sunset I want to walk 10 minutes'); tap(p, /every day/); p.wait(400)
  check(who, 'and at sunset', /at sunset each day/.test(said(p)), p)
  check(who, 'no model was asked', asked.length === 0, p)
}
{ // A round watch: the same sentences, the answer fits.
  const who = 'watch', [asked, o] = minded(watch), p = await person(o)
  say(p, "I'm in the middle of the taxes")
  say(p, 'where was I')
  check(who, 'where was I on a watch', /taxes/.test(said(p)) && /taxes/.test(p.text()), p)
  p.wait(1500); p.shot(`${shots}/day-watch-where.png`, 20)
  say(p, 'how was my week')
  check(who, 'the look back on a watch', /Your week/.test(said(p)), p)
  p.wait(1500); p.shot(`${shots}/day-watch-week.png`, 20)
  check(who, 'no model was asked', asked.length === 0, p)
}
// The same in four more languages, as people there say it.
for (const [lang, set, keep, where, done, week, word] of [
  ['German', 'auf Deutsch', 'ich bin mitten in der Steuererklärung', 'wo war ich', 'die Steuererklärung ist fertig', 'wie war meine Woche', 'Steuererklärung'],
  ['Arabic', 'بالعربية', 'أنا في منتصف الضرائب', 'أين كنت', 'انتهيت من الضرائب', 'كيف كان أسبوعي', 'الضرائب'],
  ['French', 'en français', "je suis au milieu de ma déclaration d'impôts", 'où en étais-je', "j'ai fini ma déclaration d'impôts", "comment s'est passée ma semaine", 'déclaration d’impôts'],
  ['Spanish', 'en español', 'estoy en medio de la declaración de la renta', 'dónde estaba', 'terminé la declaración de la renta', 'cómo fue mi semana', 'declaración de la renta']]) {
  const who = lang, [asked, o] = minded(phone), p = await person(o), t = () => said(p).normalize('NFKC').replace(/[’']/g, "'")
  const w = word.normalize('NFKC').replace(/[’']/g, "'")
  say(p, set)
  say(p, keep)
  check(who, 'a thread is kept', t().includes(w), p)
  say(p, where)
  check(who, 'where was I', t().includes(w) && !/Where you were|This is where/.test(said(p)), p)
  say(p, done)
  check(who, 'done', t().includes(w), p)
  say(p, week)
  check(who, 'the look back, in its language', !/Your week|What went well/.test(said(p)) && buttons(p).length >= 3, p)
  if (lang === 'Arabic') { p.wait(1500); p.shot(`${shots}/day-phone-arabic.png`, 16) }
  check(who, 'no model was asked', asked.length === 0, p)
}
console.log(failed ? `${failed} failed` : 'all ok')
process.exit(failed ? 1 : 0)
