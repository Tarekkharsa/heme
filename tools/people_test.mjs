// Five people on their first day, played on the real kernel: `node tools/people_test.mjs` after
// tools/build-core.sh. Each one only types sentences and taps. Pictures go to out/shots/people-*.png.
import path from 'path'
import { person } from './person.mjs'

const shots = path.resolve(import.meta.dirname, '../out/shots')
const phone = { cols: 53, rows: 52, body: 'browser', powers: 2 | 2048 | 8192 | 16384 }
const weather = url => url.includes('geocoding')
  ? JSON.stringify({ results: [{ name: 'Lyon', latitude: 45.7, longitude: 4.8 }] })
  : JSON.stringify({ utc_offset_seconds: 3600, current: { temperature_2m: 7.4, apparent_temperature: 5.1, relative_humidity_2m: 80, wind_speed_10m: 12, weather_code: 3 }, daily: { time: ['a', 'b', 'c', 'd'], temperature_2m_max: [9, 10, 11, 8], temperature_2m_min: [2, 3, 4, 1], precipitation_probability_max: [10, 20, 30, 40] } })
let failed = 0
const check = (who, what, ok, p) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${who}: ${what}`); if (!ok) { failed++; console.log(p.text().split('\n').filter(l => l.trim()).join('\n')) } }
// Words of the engine room that nobody should meet on a first day.
const engine = /widgets\/|\.cell\b|undefined|\bnull\b|trap|panic|reminder-\d|[a-z]+_[a-z]+\(/
const plain = (who, p) => check(who, 'no word from the engine room', !engine.test(p.text()), p)

{ // A grandparent on a phone, whose clock could be in Dubai.
  const who = 'grandparent', p = await person({ ...phone, zone: 240, web: weather })
  check(who, 'no town is on the empty screen', !p.shows(/Dubai/), p)
  p.say("what's the weather today"); p.wait(400)
  check(who, 'the weather asks where one lives', p.shows(/Where do you live\?/) && p.shows(/Dubai\?/), p)
  p.say('Lyon'); p.wait(900)
  check(who, 'the answer is kept and said', p.shows(/remember that you live in Lyon/) && p.shows(/Lyon/), p)
  p.press(/keep/, 0, 0, true); p.wait(1200)
  p.say('remind me to call the dentist at 5'); p.wait(500); p.press(/keep/, 0, 0, true); p.wait(1200)
  check(who, 'the reminder is called what it says', p.shows(/Call the dentist/) && !p.shows(/reminder-?\d|REMINDER/), p)
  p.say('larger text'); p.wait(300)
  check(who, 'a setting says how to go back', p.shows(/normal text/), p)
  p.say('undo'); p.wait(300); plain(who, p)
  p.wait(2500); p.shot(`${shots}/people-grandparent.png`, 16)
}
{ // A child of eight.
  const who = 'child', p = await person(phone)
  p.say('i want a game'); p.wait(500)
  check(who, 'a game comes', p.shows(/Snake/), p)
  p.key(27); p.wait(300)
  for (const s of ['whats 7 times 8', 'a timmer for 5 minuts', 'what time is it', 'help']) { p.say(s); p.wait(500); plain(who, p) }
}
{ // Somebody who only reads Arabic: nothing was chosen, the first sentence chooses.
  const who = 'arabic', p = await person(phone)
  p.say('مؤقت لمدة 10 دقائق'); p.wait(500)
  check(who, 'the screen turns to Arabic', !p.shows(/What do you want|keep|drop|not kept/), p)
  p.key('y'.codePointAt(0)); p.wait(1200)
  p.say('كم الساعة'); p.wait(300)
  check(who, 'the day is said in Arabic', !p.shows(/Sunday|December/), p)
  p.say('احذف المؤقت'); p.wait(300)
  check(who, 'the timer is found by its Arabic name', !/Timer|⣿/.test(p.text()), p)
  p.say('مؤقت لمدة 10 دقائق'); p.wait(2500); p.shot(`${shots}/people-arabic.png`, 16)
}
{ // Somebody whose hand shakes: beside the button, sliding, twice.
  const who = 'shaking hand', p = await person(phone)
  p.press(/a timer/, 0, 1); p.wait(400)
  const keep = p.find(/keep/, true); p.shaky(keep[0] + 6, keep[1], 2, 1); p.wait(1200)
  check(who, 'a slide beside keep keeps', p.shows(/Kept/), p)
  const plus = p.find(/\+1 min/)
  p.tap(plus[0] + 9, plus[1] + 1); p.wait(300); p.tap(plus[0] + 9, plus[1] + 1); p.wait(400)
  check(who, 'two taps two columns beside a button count', p.shows(/12:00/), p)
  p.say('lager text'); p.wait(400)
  check(who, 'a missed key is read as it was meant', p.shows(/larger text/) && !p.shows(/messages/), p)
  p.say('whats the wether'); p.wait(400)
  check(who, 'a misspelt weather asks for the town', p.shows(/Where do you live\?/), p)
  p.wait(2500); p.shot(`${shots}/people-shaking.png`, 16)
}
{ // Somebody with a watch only.
  const who = 'watch', p = await person({ cols: 22, rows: 11, body: 'wear', round: true, web: weather })
  p.say('help'); p.wait(300)
  check(who, 'help fits the screen', p.shows(/a timer/) && !p.shows(/…/), p)
  p.say('the weather'); p.wait(400)
  check(who, 'the town is said, not typed', p.shows(/Say your town/) && !p.shows(/Type/), p)
  p.say('a timer for 1 minute'); p.wait(500); p.press(/keep/, 0, 0, true); p.wait(1200)
  p.press(/start/); p.wait(62000)
  check(who, 'the timer rings on the watch', p.shows(/time/i) && p.shows(/done/), p)
  p.wait(2500); p.shot(`${shots}/people-watch.png`, 20)
}
{ // A family that keeps its week in one calendar, on a phone.
  const who = 'family', p = await person(phone)
  p.say('dentist on friday at 10'); p.wait(500)
  check(who, 'the first appointment makes the calendar', p.shows(/Dentist/) && p.shows(/10:00/) && p.shows(/December 2026/), p)
  p.press(/keep/, 0, 0, true); p.wait(1200)
  p.say('holiday from 3 to 10 august'); p.wait(500)
  check(who, 'the next one goes in at once', p.shows(/Holiday/) && p.shows(/August/), p)
  p.say('what do i have on friday'); p.wait(500)
  check(who, 'looking ahead shows it rings before', p.shows(/9:30/) && p.shows(/Dentist, 10:00/), p)
  p.key(27); p.wait(300)
  p.say('move the dentist to monday'); p.wait(500)
  check(who, 'moving keeps the time', p.shows(/Monday/) && p.shows(/10:00/), p)
  p.shot(`${shots}/people-family-month.png`, 16)
  // By touch alone: a day, a word, an hour.
  p.press(/\b23\b/); p.wait(400)
  check(who, 'a pressed day is shown in words', p.shows(/Wednesday 23 December/) && p.shows(/What is on this day/), p)
  p.press(/What is on this day/); p.type('Piano lesson\n'); p.wait(400)
  p.press(/\b16\b/); p.wait(400)
  check(who, 'a time is chosen with large buttons', p.shows(/16:00/) && p.shows(/Piano lesson/), p)
  plain(who, p)
  p.wait(2500); p.shot(`${shots}/people-family.png`, 16)
}
{ // A student who writes an essay on a computer, pastes most of it, comes back the next day and finds it by a word inside.
  const who = 'student', p = await person({ cols: 110, rows: 34 })
  p.say('i want to write an essay'); p.wait(400)
  check(who, 'a page with a title opens', p.shows(/Essay/) && p.shows(/Write here/), p)
  const words = ['valley', 'mill', 'river', 'harvest', 'road', 'winter']
  const essay = Array.from({ length: 60 }, (_, n) => `${n === 41 ? 'Then came the quarrel about the water. ' : ''}Paragraph ${n + 1}: the farmers of the ${words[n % 6]} met again, spoke of the old ${words[(n + 2) % 6]} and went home before the rain.`).join('\n')
  p.paste(essay); p.wait(2500)
  check(who, '60 pasted paragraphs wrap and keep themselves', p.shows(/Paragraph 60:/) && p.shows(/Saved/) && !p.shows(/^\s*\d+ /m), p)
  p.shot(`${shots}/people-student.png`, 12)
  p.key(27); p.wait(300)
  const q = await person({ cols: 110, rows: 34, saved: p.save() })
  q.key(0x10022); q.type('quarrel'); q.wait(300)
  check(who, 'after a reload search finds it by a word inside', q.shows(/Essay/), q)
  q.key(13); q.wait(400)
  check(who, 'it opens where one goes on writing', q.shows(/Paragraph 60:/) && q.shows(/Saved/), q)
  q.key(27); q.wait(300)
  q.say('where is my essay'); q.wait(400)
  check(who, '"where is my essay" brings it', q.shows(/Paragraph 60:/), q)
  plain(who, q)
}
console.log(failed ? `${failed} failed` : 'all five got through')
process.exit(failed ? 1 : 0)
