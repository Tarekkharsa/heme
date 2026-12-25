// People on their first day and on an ordinary one, in five languages, played on the real kernel: `node tools/people_test.mjs` after
// tools/build-core.sh. Each one only types sentences and taps. Pictures go to out/shots/people-*.png.
import path from 'path'
import fs from 'fs'
import { person } from './person.mjs'
import { paper } from './paper.mjs'
import { browser } from './page.mjs'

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
  p.say('remind me to call the dentist at 5'); p.wait(1700)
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
  p.wait(1200)
  p.say('كم الساعة'); p.wait(300)
  check(who, 'the day is said in Arabic', !p.shows(/Sunday|December/), p)
  p.say('احذف المؤقت'); p.wait(300)
  check(who, 'the timer is found by its Arabic name', !/Timer|⣿/.test(p.text()), p)
  p.say('مؤقت لمدة 10 دقائق'); p.wait(2500); p.shot(`${shots}/people-arabic.png`, 16)
}
{ // Somebody whose hand shakes: beside the button, sliding, twice.
  const who = 'shaking hand', p = await person({ ...phone, web: weather })
  // The news reaches the net, so it waits to be kept. A timer asks for nothing and is kept as it is made.
  p.say('the news'); p.wait(900)
  const keep = p.find(/keep/, true); p.shaky(keep[0] + 6, keep[1], 2, 1); p.wait(1200)
  check(who, 'a slide beside keep keeps', p.shows(/Kept/), p)
  p.say('a timer'); p.wait(600)
  check(who, 'a timer is kept as it is made, and says so', p.shows(/It is kept/) && !p.shows(/not kept yet/), p)
  const plus = p.find(/\+1 min/)
  p.tap(plus[0] + 9, plus[1] + 1); p.wait(300); p.tap(plus[0] + 9, plus[1] + 1); p.wait(400)
  check(who, 'two taps two columns beside a button count', p.shows(/0?7:00/), p)
  p.say('lager text'); p.wait(400)
  check(who, 'a missed key is read as it was meant', p.shows(/larger text/) && !p.shows(/messages/), p)
  p.say('the weather in Lyon'); p.wait(900)
  p.say('whats the wether'); p.wait(400)
  check(who, 'a misspelt weather is that of the town that is there', p.shows(/Lyon/) && !p.shows(/Type your town/), p)
  p.wait(2500); p.shot(`${shots}/people-shaking.png`, 16)
}
{ // Somebody with a watch only.
  const who = 'watch', p = await person({ cols: 22, rows: 11, body: 'wear', round: true, web: weather })
  p.say('help'); p.wait(300)
  check(who, 'help fits the screen', p.shows(/a timer/) && !p.shows(/…/), p)
  p.say('the weather'); p.wait(400)
  check(who, 'the town is said, not typed', p.shows(/Say your town/) && !p.shows(/Type/), p)
  p.say('a timer for 1 minute'); p.wait(1700)
  p.wait(62000)
  check(who, 'the timer rings on the watch', p.shows(/time/i) && p.shows(/done/), p)
  p.wait(2500); p.shot(`${shots}/people-watch.png`, 20)
}
// No button cuts its word: each is as wide as what stands on it, in every language.
const whole = (who, what, p) => {
  const cut = p.parts().split('\n').map(l => l.split('\t')).filter(f => f[0] === 'button' && f[2] && +f[1].split(' ')[2] > 3 && [...f[2].replace(/\p{M}/gu, '')].length > +f[1].split(' ')[2])
  check(who, `${what}: every button shows its whole word${cut.length ? ' (cut: ' + cut.map(f => f[2]).join(', ') + ')' : ''}`, cut.length === 0, p)
}
// Words of Heme that stayed English where another language was chosen.
const english = /\b(call|talk|full screen|every day|make|ask|keep|drop|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|December|January|I can't|I don't|Your devices|This device)\b|\bat \d+:\d\d/
const own = (who, what, p) => check(who, `${what}: nothing is left in English`, !english.test(p.text()), p)

{ // A day in German on a phone: the sentences of the review, by the names the screen shows.
  const who = 'german day', p = await person({ ...phone, powers: phone.powers | 32 })
  p.say('auf Deutsch'); p.wait(500); whole(who, 'the empty screen', p); own(who, 'the empty screen', p)
  p.type('eine Einkaufsliste mit Milch'); p.wait(300); whole(who, 'while typing', p); own(who, 'while typing', p)
  p.key(13); p.wait(900); whole(who, 'what was made', p); own(who, 'what was made', p)
  p.wait(1200)
  p.say('wo ist meine Einkaufsliste'); p.wait(400)
  check(who, 'the list is found by the name it shows', p.shows(/Hier ist es: Einkauf/), p)
  p.say('füge Butter zur Einkaufsliste hinzu'); p.wait(400)
  check(who, 'butter goes on the list', p.shows(/„Butter“ steht jetzt auf Einkauf/) && p.shows(/○ Butter/), p)
  p.say('Äpfel hinzufügen'); p.wait(400)
  check(who, 'with one list out, "add" alone goes to it, as it was spelled', p.shows(/○ Äpfel/), p)
  p.say('ruf meine Tochter an'); p.wait(400)
  check(who, 'a call asks for the number once, in German', p.shows(/Ich kenne die Nummer noch nicht/) && p.shows(/Die Nummer von Tochter ist/), p)
  whole(who, 'the number line', p); own(who, 'the number line', p)
  p.key(27); p.key(27); p.wait(300)
  p.say('google'); p.wait(400)
  check(who, '"google" opens the page', p.shows(/Browser dieses Geräts/), p)
  p.say('teile meine Einkaufsliste mit Anna'); p.wait(400)
  check(who, 'sharing says in German what is missing', p.shows(/Treffpunkt/), p); own(who, 'sharing', p)
  p.say('spiel Musik'); p.wait(400)
  check(who, 'music gets the truth and something near', p.shows(/keinen Ton abspielen/) && !p.shows(/Timer für 10 Minuten/), p); own(who, 'what can\'t be done', p)
  p.say('erinnere mich morgen an die Blumen'); p.wait(600); own(who, 'a reminder without a time', p); whole(who, 'a reminder without a time', p)
  p.key(27); p.wait(200)
  p.say('was habe ich morgen'); p.wait(600)
  check(who, 'the date is written the German way', p.shows(/(Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag), \d+\. \p{L}+/u), p)
  whole(who, 'the day ahead', p); own(who, 'the day ahead', p)
  p.wait(2500); p.shot(`${shots}/people-german-day.png`, 16); p.key(27); p.wait(300)
  p.say('zurück'); p.wait(300)
  check(who, '"go back" says where one is', p.shows(/Das ist der Anfang/), p)
  p.say('lösche die Einkaufsliste'); p.wait(400)
  check(who, 'the list is deleted by its shown name', p.shows(/Einkauf ist gelöscht/), p); plain(who, p)
}
{ // The same day in Arabic.
  const who = 'arabic day', p = await person(phone), t = () => p.text().normalize('NFKC')
  p.say('بالعربية'); p.wait(500); whole(who, 'the empty screen', p); own(who, 'the empty screen', p)
  p.type('قائمة تسوق مع حليب'); p.wait(300); whole(who, 'while typing', p); own(who, 'while typing', p)
  p.key(13); p.wait(900); whole(who, 'what was made', p); own(who, 'what was made', p)
  p.wait(1200)
  for (const [say, what] of [['أين قائمة التسوق', 'where is'], ['أضف زبدة إلى قائمة التسوق', 'add to'], ['أضف خبز', 'add'], ['اتصل بابنتي', 'call'], ['شارك قائمة التسوق مع سارة', 'share'], ['هاتفي انكسر', 'my phone broke'], ['شغل موسيقى', 'music'], ['ارجع', 'go back'], ['مساعدة', 'help']]) {
    p.say(say); p.wait(500)
    check(who, `"${what}" is answered in Arabic`, /[\u0600-\u06ff]/.test(t().split('\n').filter(l => l.trim()).slice(-4, -1).join(' ')) && !p.shows(/I can't|I don't|Your devices|This is/), p)
    whole(who, what, p); own(who, what, p)
    if (what === 'call') { p.key(27); p.key(27); p.wait(200) }
  }
  p.say('ماذا لدي غدا'); p.wait(600); whole(who, 'the day ahead', p); own(who, 'the day ahead', p)
  p.wait(2500); p.shot(`${shots}/people-arabic-day.png`, 16)
}
{ // French and Spanish, a few sentences each.
  for (const [who, set, list, where, add, here, added] of [
    ['french day', 'en français', 'une liste de courses avec du lait', 'où est ma liste de courses', 'ajoute du beurre à la liste de courses', /Le voici : Courses/, /est maintenant sur Courses/],
    ['spanish day', 'en español', 'una lista de la compra con leche', 'dónde está mi lista de la compra', 'añade mantequilla a la lista de la compra', /Aquí está: Compra/, /ya está en Compra/]]) {
    const p = await person(phone)
    p.say(set); p.wait(500); p.say(list); p.wait(2100)
    p.say(where); p.wait(400); check(who, 'the list is found by the name it shows', p.shows(here), p)
    p.say(add); p.wait(400); check(who, 'something is added to it', p.shows(added), p)
    p.say('google'); p.wait(400); own(who, 'a page', p); whole(who, 'a page', p)
  }
}
{ // Somebody who is stuck, in their own words.
  const who = 'stuck', p = await person(phone)
  p.say('a shopping list with milk'); p.wait(2100)
  p.say('i dont understand'); p.wait(300)
  check(who, '"i dont understand" gets help', p.shows(/in your own words/i) || p.shows(/For example/), p)
  p.say('my phone broke'); p.wait(300)
  check(who, 'a broken phone gets the truth and a way on', p.shows(/I am sorry/) && p.shows(/add a device/), p)
  p.say('how do i move to a new phone'); p.wait(300)
  check(who, 'moving to a new phone is explained', p.shows(/Open Heme on the new device/), p)
  p.say('back up my things'); p.wait(300)
  check(who, 'a backup is answered honestly', p.shows(/There is no copy yet/), p)
  p.say('go back'); p.wait(300)
  check(who, '"go back" says where one is', p.shows(/This is the start/) && p.shows(/undo/), p)
  p.say('blorf the quux'); p.wait(300)
  check(who, 'nonsense does not get the same three examples', p.shows(/nothing near it/) && !p.shows(/a timer for 10 minutes/), p)
  p.say('order a pizza'); p.wait(300)
  check(who, 'a wish that can\'t be done gets the nearest thing', p.shows(/can't order/) && p.shows(/remind me|on a list/), p)
  p.say('add butter'); p.wait(400)
  check(who, 'with one list out, "add butter" goes to it', p.shows(/“butter” is on Shopping now/), p)
  p.say('show me everything'); p.wait(400)
  check(who, '"show me everything" shows what there is', p.shows(/shopping/i), p); plain(who, p)
  p.wait(2500); p.shot(`${shots}/people-stuck.png`, 16)
}
{ // Larger text and a watch, in German and Arabic: fewer columns for the same words.
  for (const [lang, set, list, ahead] of [['German', 'auf Deutsch', 'eine Einkaufsliste mit Milch', 'was habe ich morgen'], ['Arabic', 'بالعربية', 'قائمة تسوق مع حليب', 'ماذا لدي غدا']]) {
    for (const [dev, o] of [['a narrow phone', { ...phone, cols: 34, rows: 40 }], ['a watch', { cols: 22, rows: 11, body: 'wear', round: true }], ['a computer', { cols: 120, rows: 40, body: 'pc', powers: 2 | 32 | 8192 }]]) {
      const who = `${lang} on ${dev}`, p = await person(o)
      p.say(set); p.wait(500); whole(who, 'the empty screen', p)
      p.type(list); p.wait(300); whole(who, 'while typing', p)
      p.key(13); p.wait(900); whole(who, 'what was made', p)
      p.wait(1500); p.shot(`${shots}/people-${lang.toLowerCase()}-${dev.split(' ').pop()}-made.png`, dev === 'a computer' ? 10 : 16)
      p.wait(1200); whole(who, 'what was kept', p)
      p.say(ahead); p.wait(600); whole(who, 'the day ahead', p); own(who, 'the day ahead', p)
      p.wait(1500); p.shot(`${shots}/people-${lang.toLowerCase()}-${dev.split(' ').pop()}-ahead.png`, dev === 'a computer' ? 10 : 16)
    }
  }
}
{ // A family that keeps its week in one calendar, on a phone.
  const who = 'family', p = await person(phone)
  p.say('dentist on friday at 10'); p.wait(500)
  check(who, 'the first appointment makes the calendar, kept at once', p.shows(/Dentist/) && p.shows(/10:00/) && p.shows(/December 2026/) && p.shows(/It is kept/), p)
  p.wait(1200)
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
{ // Wishes that wait: somebody asks for what nothing here can do yet, and gets it once an AI is in the circle.
  const who = 'a wish that waits', p = await person(phone)
  p.say('make me a timetable for my week at school'); p.wait(500)
  check(who, 'it says in half a sentence that the wish stays here', p.shows(/keep the wish on this device until I can/), p)
  p.key(27); p.wait(300)
  p.say("what couldn't you do"); p.wait(400)
  check(who, '"what couldn\'t you do" lists it, with a way to take it off', p.shows(/What I couldn't do yet/) && p.shows(/timetable/) && p.shows(/forget them/), p)
  p.wait(1500); p.shot(`${shots}/people-waiting-list.png`, 16)
  // The next day an AI is there: the same phone, started again from what it kept, now with a pretended model.
  const q = await person({ ...phone, powers: phone.powers | 1, saved: p.save(), model: x => x.includes('timetable') ? 'MAKE a timetable for the school week' : 'NOTHING' })
  q.wait(6000)
  check(who, 'once an AI is there it is offered once, with yes and no', /You asked: “make me a timetable for my week at school”\. Now I can\./.test(q.text().replace(/\s+/g, ' ')) && q.shows(/yes, do it/) && q.shows(/no, forget it/), q)
  q.wait(1500); q.shot(`${shots}/people-waiting-offer.png`, 16)
  q.press(/yes, do it/); q.wait(800)
  check(who, 'yes goes on with the wish, now with the AI', q.asked.some(a => a.includes('timetable')), q)
  q.key(27); q.wait(300); q.say("what couldn't you do"); q.wait(400)
  check(who, 'and it no longer waits', q.shows(/Nothing is waiting/), q); plain(who, q)
}
{ // A parent who keeps the family's lists and calendar in words only: ticked, taken off, cancelled, every week.
  for (const [dev, o] of [['phone', phone], ['computer', { cols: 120, rows: 40, body: 'pc', powers: 2 | 32 | 8192 }]]) {
    const who = `parent on a ${dev}`, p = await person(o)
    p.say('we need a shopping list for the family'); p.wait(600); p.press(/keep/, 0, 0, true); p.wait(1200)
    p.say('add milk, nappies and pasta'); p.wait(400)
    check(who, 'three things go on the list', p.shows(/milk, nappies and pasta are on Shopping now/i), p)
    p.say('I bought the milk'); p.wait(400)
    check(who, 'the milk is ticked, and it says how to undo', p.shows(/Milk: ticked on Shopping/) && p.shows(/undo that/), p)
    if (dev === 'phone') { p.wait(1500); p.shot(`${shots}/people-parent-list.png`, 16) }
    p.say('football practice for Tom every tuesday at 5pm'); p.wait(500); p.press(/keep/, 0, 0, true); p.wait(1200)
    p.say('dentist on thursday at 3'); p.wait(500)
    p.say('delete the dentist'); p.wait(400)
    check(who, 'the answer names what is out of the calendar', p.shows(/Dentist, Thursday 24 December, 15:00, is out/), p)
    p.say('when is football practice'); p.wait(400)
    check(who, 'a weekly entry is said as every week', p.shows(/every Tuesday/), p); plain(who, p)
    p.wait(1500); p.shot(`${shots}/people-parent-calendar-${dev}.png`, dev === 'computer' ? 10 : 16)
  }
  const who = 'parent in Arabic', p = await person(phone)
  p.say('بالعربية'); p.wait(500)
  p.say('عندي موعد عند الطبيب يوم الخميس الساعة ٣'); p.wait(500); p.key('y'.codePointAt(0)); p.wait(1200)
  p.say('غيّر موعد الطبيب إلى يوم السبت'); p.wait(400)
  check(who, 'the doctor moves to Saturday, with no digit in the name', p.text().normalize('NFKC').includes('15:00') && !/الطبيب ?٣/.test(p.text()), p)
  p.say('كم الساعة الآن'); p.wait(400); plain(who, p)
  p.wait(1500); p.shot(`${shots}/people-parent-arabic.png`, 16)
}
{ // What people opened their old phone for, without an AI and without the net: prayer times, a price list and a till,
  // flashcards, a timetable, units. Pictures: out/shots/people-things-*.png.
  const who = 'old phone things', p = await person({ ...phone, powers: 2048 | 8192 | 16384, zone: 120 })
  p.say('I live in Cairo'); p.wait(300)
  p.say('prayer times'); p.wait(900)
  check(who, 'prayer times come for the town, worked out here', p.shows(/Fajr/) && p.shows(/Maghrib/) && p.shows(/Egyptian/), p)
  p.press(/keep/, 0, 0, true); p.wait(1200); p.shot(`${shots}/people-things-prayer.png`, 16)
  p.say('when is maghrib'); p.wait(300)
  check(who, '"when is maghrib" is a time', p.shows(/Maghrib is at \d+:\d\d/), p)
  p.say('20 euros in dollars'); p.wait(300)
  check(who, 'money without the net is said kindly', p.shows(/need the net/), p)
  p.say('5 miles in km'); p.wait(300)
  check(who, 'units are worked out here', p.shows(/8\.05 km/), p)
  p.say('a price list: bread 2, croissant 1.50, coffee 2.50'); p.wait(900); p.press(/keep/, 0, 0, true); p.wait(1200)
  p.say('croissants are 1.60 now'); p.wait(300); p.say('add up 2 breads and 3 coffees'); p.wait(300)
  check(who, 'the price list adds up in cents', p.shows(/11\.50/), p)
  p.shot(`${shots}/people-things-prices.png`, 16)
  p.say('make flashcards for biology'); p.wait(900); p.press(/keep/, 0, 0, true); p.wait(1200)
  p.say('mitochondria is the power house of the cell'); p.wait(300); p.say('DNA is the code of life'); p.wait(300)
  p.say('quiz me on biology'); p.wait(300)
  check(who, 'a quiz asks the first card', p.shows(/Mitochondria\?/), p)
  p.say('no'); p.wait(300)
  check(who, '"no" answers the card, and the next comes', p.shows(/power house/) && p.shows(/DNA\?/), p)
  p.say('stop'); p.wait(300); p.shot(`${shots}/people-things-cards.png`, 16); plain(who, p)
}
{ // Somebody whose days fall apart: a routine of small steps, gone through by words, and a new habit after breakfast.
  // Pictures: out/shots/people-routine-*.png.
  const who = 'a day that holds together', p = await person({ ...phone, powers: 2048 | 8192 | 16384 })
  p.say('help me get organised'); p.wait(400)
  check(who, 'one part of the day is asked for, not a plan for life', p.shows(/One is enough/) && p.shows(/Morning routine/), p)
  p.say('a morning routine'); p.wait(900); p.press(/keep/, 0, 0, true); p.wait(1200)
  check(who, 'it comes with steps to change', p.shows(/Drink a glass of water/) && p.shows(/Breakfast/), p)
  p.shot(`${shots}/people-routine.png`, 16)
  p.say('start my morning routine'); p.wait(400); p.say('done'); p.wait(400)
  check(who, 'one step at a time, with what comes then', p.shows(/Now: Wash and get dressed/) && p.shows(/then: Breakfast/), p)
  p.wait(1500); p.shot(`${shots}/people-routine-step.png`, 16)
  for (const s of ['done', 'skip', 'done']) { p.say(s); p.wait(400) }
  check(who, 'the end is said, and what was done counts', p.shows(/Well done/) && p.shows(/1 of the last 30 days/), p)
  p.say('I missed yesterday'); p.wait(400)
  check(who, 'a missed day takes nothing away', p.shows(/still counts/), p)
  p.say('after breakfast I want to walk for 10 minutes'); p.wait(900); p.press(/keep/, 0, 0, true); p.wait(1200)
  check(who, 'a habit hangs on breakfast', p.shows(/after breakfast/) && p.shows(/Walk/), p)
  p.wait(1500); p.shot(`${shots}/people-routine-habit.png`, 16); plain(who, p)
}
{ // The same in Arabic, and a timetable on a computer: the week side by side.
  const who = 'old phone things in Arabic', p = await person({ ...phone, powers: 2048 | 8192 | 16384, zone: 180 })
  p.say('بالعربية'); p.wait(300); p.say('أسكن في القاهرة'); p.wait(300)
  p.say('أوقات الصلاة'); p.wait(900); p.key('y'.codePointAt(0)); p.wait(1200)
  check(who, 'prayer times in Arabic', p.text().normalize('NFKC').includes([...'المغرب'].reverse().join('')) || p.text().includes('المغرب'), p)
  p.shot(`${shots}/people-things-prayer-arabic.png`, 16)
  const c = await person({ cols: 110, rows: 34, powers: 2048 | 8192 | 16384 })
  c.say('a timetable'); c.wait(900); c.press(/keep/, 0, 0, true); c.wait(1200)
  for (const s of ['maths on monday at 9', 'physics on tuesday at 10', 'art on friday at 2']) { c.say(s); c.wait(300) }
  check(who, 'the timetable shows the week on a computer', c.shows(/Mon/) && c.shows(/Fri/) && c.shows(/Physics/), c)
  c.shot(`${shots}/people-things-timetable.png`, 16)
}
{ // Paper: somebody prints a list, an essay, a list in Arabic and a month. Each sheet is laid out on A4 and Letter
  // by headless Chrome, and its pages are kept as pictures to look at: out/shots/paper-*.png.
  const printer = 8388608, sheets = []
  const sheet = (who, what, p, also = () => true) => {
    const html = p.sheets.at(-1) ?? ''
    check(who, `${what}: one clean sheet comes out`, p.sheets.length > 0 && html.startsWith('<!doctype html>') && !/<script|<a |href|src=|url\(|\son\w+=/i.test(html) && also(html), p)
    p.sheets.length = 0; return html
  }
  { const who = 'printing a list', p = await person({ ...phone, powers: phone.powers | printer })
    p.say('a shopping list with milk, eggs and bread'); p.wait(2100)
    p.say('print my shopping list'); p.wait(400)
    check(who, 'it says what is printed and what comes next', p.shows(/Printing “Shopping”/) && p.shows(/choose the printer/), p)
    sheets.push(['list', sheet(who, 'a short list', p, h => /<li[^>]*><i><\/i><span>Milk</.test(h) && /<h1[^>]*>Shopping</.test(h))])
    p.say('larger text'); p.wait(300); p.say('print this'); p.wait(400)
    sheet(who, 'larger text is larger on paper too', p, h => /font-size:15pt/.test(h)); plain(who, p) }
  { const who = 'printing an essay', p = await person({ cols: 110, rows: 34, powers: printer })
    p.say('i want to write an essay'); p.wait(400)
    const words = ['valley', 'mill', 'river', 'harvest', 'road', 'winter']
    p.paste(Array.from({ length: 70 }, (_, n) => `${n % 12 === 0 ? `# Part ${n / 12 + 1}\n` : ''}Paragraph ${n + 1}: the farmers of the ${words[n % 6]} met again in the long hall, spoke of the old ${words[(n + 2) % 6]}, of the prices at the market and of the weather that had turned, and went home before the rain came down over the hills.`).join('\n')); p.wait(2500)
    p.key(27); p.wait(300)
    p.say('print my essay'); p.wait(400)
    sheets.push(['essay', sheet(who, 'a long essay', p, h => /Paragraph 70:/.test(h) && /<h2[^>]*>Part 6</.test(h))]) }
  { // On the phone app, which opens heme: links: the sheet gets a small code that opens the list again there.
    const who = 'printing in Arabic', p = await person({ ...phone, body: 'android', powers: phone.powers | printer | 4096 })
    p.say('بالعربية'); p.wait(500); p.say('قائمة تسوق مع حليب'); p.wait(2100)
    p.say('أضف زبدة إلى قائمة التسوق'); p.wait(400); p.say('أضف خبز'); p.wait(400)
    p.say('اطبع قائمة التسوق'); p.wait(400)
    check(who, 'it is said in Arabic', p.text().normalize('NFKC').includes([...'طباعة'].reverse().join('')), p)
    sheets.push(['arabic', sheet(who, 'an Arabic list', p, h => /dir="rtl"/.test(h) && /lang="ar"/.test(h) && /زبدة/.test(h) && /<svg[^>]*>/.test(h) && /يفتحه في Heme/.test(h))]) }
  { const who = 'printing a month', p = await person({ ...phone, powers: phone.powers | printer })
    p.say('holiday from 3 to 10 august'); p.wait(1700)
    p.say('dentist on 14 august at 10'); p.wait(500); p.say('piano lesson on 20 august at 16'); p.wait(500)
    p.say('print the calendar for august'); p.wait(400)
    sheets.push(['month', sheet(who, 'a month', p, h => /August 2027/.test(h) && /<table/.test(h) && /Dentist/.test(h))])
    p.say('print my appointments on 14 august'); p.wait(400)
    sheet(who, 'a day', p, h => /10:00/.test(h) && /Dentist/.test(h)) }
  { const who = 'printing for the fridge', p = await person({ ...phone, powers: phone.powers | printer })
    p.say('a shopping list with milk, eggs and bread'); p.wait(900); p.press(/keep/, 0, 0, true); p.wait(1200)
    p.say('dentist tomorrow at 10'); p.wait(500); p.press(/keep/, 0, 0, true); p.wait(1200)
    p.say('print for the fridge'); p.wait(400)
    sheets.push(['fridge', sheet(who, 'the next days and the shopping list', p, h => /Dentist/.test(h) && /<li[^>]*><i><\/i><span>Milk</.test(h))])
    p.say('print my card'); p.wait(400)
    check(who, 'without a card, printing one prints nothing', p.sheets.length === 0, p) }
  { const who = 'a watch that cannot print', p = await person({ cols: 22, rows: 11, body: 'wear', round: true })
    p.say('print my shopping list'); p.wait(400)
    check(who, 'it says so and what would help, and prints nothing', p.sheets.length === 0 && p.shows(/can't print/), p) }
  fs.mkdirSync(shots, { recursive: true })
  const chrome = await paper(path.resolve(import.meta.dirname, '../out/log/paper'))
  if (!chrome) console.log('skip paper: no google-chrome or pdftoppm here')
  for (const [name, html] of sheets) {
    fs.writeFileSync(`${shots}/paper-${name}.html`, html)
    if (!chrome) continue
    const pages = await chrome.print(html, `${shots}/paper-${name}`), want = name === 'essay' ? n => n >= 5 : n => n === 1
    check('paper', `the ${name} takes ${name === 'essay' ? 'five pages or more' : 'one page'} on A4 (${pages.A4}) and Letter (${pages.Letter})`, want(pages.A4) && want(pages.Letter), { text: () => '' })
  }
  chrome?.close()
}
// What a screen reader is really given: not the kernel's list of parts but the browser's own accessibility tree of the built
// page, on a phone, in Arabic. It needs out/heme.html (tools/build-web.py) and google-chrome.
{
  const who = 'a blind person in Arabic, in a browser', dir = path.resolve(import.meta.dirname, '../out/log/reader'), built = path.resolve(import.meta.dirname, '../out/heme.html')
  fs.rmSync(dir, { recursive: true, force: true })
  const b = fs.existsSync(built) ? await browser(dir) : null
  if (!b) console.log('skip the page as a screen reader gets it: no google-chrome or no out/heme.html here')
  else {
    const p = await b.open(`file://${built}`, 390, 844, true)
    let tree = []
    const see = async () => { tree = await p.tree() }, line = n => `${n.role} "${n.name}"${n.value ? ` = ${JSON.stringify(n.value)}` : ''}${n.checked === undefined ? '' : ` checked=${n.checked}`}`
    const shown = { text: () => tree.map(line).join('\n') }
    const has = (role, name, more = () => true) => tree.some(n => n.role === role && (name instanceof RegExp ? name.test(n.name) : n.name === name) && more(n))
    // Latin letters are a word that stayed English, but for Heme's own name and the languages, each called as it calls itself.
    const latin = () => tree.filter(n => /[A-Za-z]{2,}/.test(`${n.name} ${n.value}`.replace(/\b(heme|English|Deutsch|français|español)\b/gi, '')))
    const arabic = what => check(who, `${what}: nothing a screen reader gets is left in English`, latin().length === 0, { text: () => latin().map(line).join('\n') })
    await p.wait(1500); await see()
    check(who, 'the page starts without an error of its own', b.errors.length === 0, { text: () => b.errors.join('\n') })
    check(who, 'before a word is said the ideas are buttons and the field to type in has a name', has('button', 'a clock') && has('textbox', 'Say what you want, write here'), shown)
    check(who, 'a narrow phone offers a list, a reminder and an appointment first', has('button', 'a shopping list') && has('button', 'remind me') && has('button', 'dentist on Friday at 10'), shown)
    await p.shot(`${shots}/people-page-first.png`)
    await p.say('عربي'); await see()
    check(who, 'after one word the field and the ideas are Arabic', has('textbox', 'قل ما تريد، اكتب هنا') && has('button', 'ساعة') && has('button', /^قائمة تسوق/) && has('button', /^ذكرني/) && has('button', /^اكتب هنا: /), shown); arabic('the first screen')
    await p.say('قائمة تسوق فيها حليب وخبز'); await see()
    check(who, 'a list is a heading and boxes to tick', has('heading', 'التسوق') && has('checkbox', 'حليب', n => String(n.checked) === 'false') && has('checkbox', 'خبز'), shown)
    check(who, 'it is kept at once, and that is read out in Arabic', has('StaticText', /تم حفظ/) && has('StaticText', /يمكنك الضغط على/), shown); arabic('a list')
    check(who, 'a press ticks the box', await p.press('[role=checkbox]', 'حليب') && (await see(), has('checkbox', 'حليب', n => String(n.checked) === 'true')), shown)
    await p.say('طبيب الأسنان الجمعة الساعة 10'); await see()
    check(who, 'a sentence after a tick is an appointment and no item of the list', !has('checkbox', /طبيب/) && has('StaticText', /في تقويمك/), shown)
    // On the last Fridays of a month the next one is on another page of the calendar. Then the answer names the date, on as many lines as it takes.
    const today = new Date(), friday = new Date(today); friday.setDate(today.getDate() + ((5 - today.getDay() + 7) % 7 || (today.getHours() < 10 ? 0 : 7)))
    const on = friday.getMonth() === today.getMonth() ? has('button', /^\d+ \S+ \d{4}: طبيب الأسنان 10:00$/) : new RegExp(`طبيب الأسنان، الجمعة ${friday.getDate()} \\S+، 10:00`).test(tree.filter(n => n.role === 'StaticText').map(n => n.name).join(' '))
    check(who, 'and its day says the date and what is on it', on, shown); arabic('a calendar')
    await p.shot(`${shots}/people-page-arabic.png`)
    await p.say('اكتب مقالاً'); await p.keys('عن البحر\nسطر ثان'); await see()
    const field = tree.find(n => n.role === 'textbox'), caret = await p.js(`(() => { const t = document.getElementById('type'); return t.selectionStart === t.value.length && t.selectionEnd === t.value.length })()`)
    check(who, 'the page to write on is one field with its lines, named in Arabic', !!field?.multiline && field.name.startsWith('اكتب هنا: ') && field.value.endsWith('عن البحر\nسطر ثان'), shown)
    check(who, 'and its caret stands where the next letter goes', caret === true, shown); arabic('a page to write on')
    await p.shot(`${shots}/people-page-essay.png`)
    b.close()
  }
}
console.log(failed ? `${failed} failed` : 'everybody got through')
process.exit(failed ? 1 : 0)
