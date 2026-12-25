// Fuzzing through the whole border: keys, pointers, sizes, time, ledgers, the circle, the web, the model, helpers,
// guests, rings, sound and pictures, with sensible and hostile input. After every step: no trap, memory that doesn't
// grow without end, a list of things that is well formed, paint inside its buffer, a rest that is never 0. Every
// ledger must load again to the same files. What fails is written to out/fuzz/ as a recording, and a trap is shrunk.
//
//   node tools/fuzz_test.mjs             the short run: fixed seeds, about a minute, also on GitHub
//   node tools/fuzz.mjs --minutes 30     a long run by hand, new seeds until the time is up (--steps 1500 for longer runs)
//   node tools/fuzz.mjs --seed 17        one seed, to look at again; --stats says what the runs reached
import fs from 'fs'
import crypto from 'crypto'
import { Kernel, Trap, toFile, play, shrink, asText, sha } from './replay.mjs'
import { Peer, code, seal } from './circle_peer.mjs'

const root = new URL('..', import.meta.url).pathname
const outDir = `${root}out/fuzz`

/// Numbers from a seed, the same on every machine.
export function rng(seed) {
  let a = seed >>> 0 ^ 0x9E3779B9, b = 0x243F6A88, c = 0xB7E15162, d = seed * 7 + 1 >>> 0
  const next = () => { const t = b << 9; let r = a * 5; r = (r << 7 | r >>> 25) * 9; c ^= a; d ^= b; b ^= c; a ^= d; c ^= t; d = d << 11 | d >>> 21; return r >>> 0 }
  const R = n => n <= 0 ? 0 : n <= 2 ** 32 ? Math.floor(next() / 2 ** 32 * n) : Math.floor((next() * 2 ** 21 + (next() >>> 11)) / 2 ** 53 * n)
  R.chance = p => next() / 2 ** 32 < p
  R.pick = a => a[R(a.length)]
  R.bytes = n => Uint8Array.from({ length: n }, () => R(256))
  R.weighted = table => { let t = R(table.reduce((s, x) => s + x[0], 0)); for (const x of table) if ((t -= x[0]) < 0) return x[1] }
  return R
}

// Sentences. Real ones in five languages come from the tables in core/sentences_tests.blood; a grammar makes more.
const TABLES = fs.readFileSync(`${root}core/sentences_tests.blood`, 'utf8')
const rows = name => TABLES.split(`const ${name}: str = "`)[1].split('"\n')[0].split('\n').map(l => l.replace(/\\"/g, '"'))
const REAL = [...['SENTENCES', 'HOUSEHOLD', 'HOUSEHOLD_FOUR', 'EVERYDAY_FIVE', 'EVERYDAY_DAYS'].flatMap(rows).map(l => l.replace(/^\?/, '').split(' => ')[0]),
  ...rows('SENTENCES_FIVE').flatMap(l => l.split(' | ').slice(1))].filter(Boolean)
const WORDS = {
  en: { thing: ['timer', 'clock', 'shopping list', 'to-do list', 'stopwatch', 'calculator', 'calendar', 'notes', 'weather', 'counter', 'dice', 'news', 'habit tracker'],
    item: ['milk', 'eggs', 'bread', 'coffees', 'glasses of water', 'push-ups'], task: ['call mum', 'take my pills', 'water the plants', 'buy milk'],
    lead: ['a', 'make me a', 'I want a', 'please show me a', 'can you make a', 'give me my', 'delete the', 'remove the', 'put the', 'open', 'where is my'],
    tail: ['', 'away', 'on my computer', 'on the phone', 'bigger', 'in green', 'for tomorrow', 'every day'] },
  es: { thing: ['temporizador', 'reloj', 'lista de la compra', 'cronometro', 'calculadora', 'calendario', 'notas', 'el tiempo', 'contador', 'dados'],
    item: ['leche', 'huevos', 'pan'], task: ['llamar a mama', 'tomar las pastillas'], lead: ['un', 'quiero un', 'hazme una', 'recuerdame', 'pon una alarma'], tail: ['', 'por favor', 'manana', 'cada dia'] },
  fr: { thing: ['minuteur', 'horloge', 'liste de courses', 'chronometre', 'calculatrice', 'calendrier', 'note', 'meteo', 'compteur'],
    item: ['lait', 'oeufs', 'pain'], task: ["appeler maman", 'prendre mes medicaments'], lead: ['un', 'je veux un', 'fais-moi une', 'rappelle-moi de', 'mets une alarme'], tail: ['', "s'il te plait", 'demain', 'tous les jours'] },
  de: { thing: ['timer', 'uhr', 'einkaufsliste', 'stoppuhr', 'taschenrechner', 'kalender', 'notiz', 'wetter', 'zahler', 'wurfel'],
    item: ['milch', 'eier', 'brot'], task: ['mama anrufen', 'tabletten nehmen'], lead: ['ein', 'ich mochte einen', 'mach mir eine', 'erinnere mich daran', 'stell einen wecker'], tail: ['', 'bitte', 'morgen', 'jeden tag'] },
  ar: { thing: ['موقت', 'ساعه', 'قائمه تسوق', 'ساعه توقيف', 'حاسبه', 'تقويم', 'ملاحظه', 'طقس', 'عداد', 'نرد'],
    item: ['حليب', 'بيض', 'خبز'], task: ['اتصل بامي', 'خذ الدواء'], lead: ['اريد', 'اعمل لي', 'ذكرني ان', 'اضبط منبه', ''], tail: ['', 'من فضلك', 'غدا', 'كل يوم'] },
}
const PEOPLE = ['dentist', 'Zahnarzt', 'coiffeur', 'médico', 'الطبيب', 'football practice for Tom', 'x'.repeat(170), '\u202Eevil', 'parents evening']
const TOWNS = ['Dubai', 'Paris', 'Tokyo', 'New York', 'دبي', 'Berlin', 'القاهره', 'Zürich', 'São Paulo']
const COMMANDS = ['help', 'undo', 'undo that', 'ls', 'trace', 'trace 1', 'why', 'verify', 'setup', 'hands on', 'hands off', 'circle new', 'circle',
  'show me tomorrow', "what's on today", 'what do I have on Friday', 'read the screen to me', 'what is on the screen?', 'save power', 'full power',
  'normal power', 'larger text', 'smaller text', 'a dark look', 'theme vein', 'work', '/log', 'rewind 3', 'name desk', 'call Anna', 'text Anna saying on my way',
  "Anna's number is 050 123 4567", 'open wikipedia.org', 'directions to Dubai Mall', 'take a photo', 'my photos', 'write notes/a.txt one', 'read notes/a.txt',
  'ask write notes/b.txt saying two', 'remove clock', 'forget notes/a.txt', 'play snake', 'life', 'open firefox', 'use desk', 'circle without phone', 'leave the circle',
  'remind me at 9 to call mum', 'remind me in 10 minutes', 'every monday at 8 take out the bins', 'wake me at 6:30', 'emergency', 'find milk', 'bring my notes',
  // What came after: cards, paper, wishes that wait, prayer times, tables, flashcards, a timetable, units, calendar words, a file of another calendar.
  'make me a card', 'show my card', 'put my things here', 'forget the card', 'copy my things now', 'print my card', 'what if I lose my phone', 'take phone out',
  'print my shopping list', 'print for the fridge', 'print this', 'print my essay', 'print the calendar for august', 'اطبع قائمة التسوق', 'drucke meine Einkaufsliste aus',
  "what couldn't you do", 'forget them', 'forget what you couldn\'t do', 'yes, do it', 'no, forget it',
  'prayer times', 'when is maghrib', 'أوقات الصلاة', 'متى المغرب', 'ring for prayers', 'when does it get dark', 'I live in Dubai', 'I live in ' + 'x'.repeat(300), 'forget where I live',
  'a price list: bread 2, croissant 1.50', 'my budget: rent 800, food 300', 'croissants are 1.60 now', 'take the coffee out', 'add up 2 breads and 3 coffees', 'a till', 'bread ٢٫٥٠',
  'make flashcards for biology', 'mitochondria is the power house of the cell', 'quiz me on biology', 'turn', 'I knew it', 'stop',
  'maths on Monday at 9', 'a timetable', '5 miles in km', 'a cup in ml', '180 °C in Fahrenheit', '20 euros in dollars', '1e999 km in miles',
  'dentist on Friday at 10', "add Anna's birthday on 14 March to the calendar", 'holiday from 3 to 10 August', 'move the dentist to Monday', 'cancel the dentist',
  'Sara works Tuesday and Thursday 7 to 3', 'Lina has swimming every Wednesday at 4 until March', 'Fußball jeden Dienstag', 'natación todos los miércoles a las 4',
  'ألغِ موعد الطبيب', 'der Zahnarzt fällt aus', 'annule le coiffeur', 'what do I have next week', 'show me the calendar for January', 'put family.ics into my calendar',
  'add milk, nappies and pasta', 'I bought the milk', 'empty the shopping list', 'we are out of toothpaste', 'write an essay', 'a letter to the bank', 'where is my essay', 'my texts']
const CARD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const cardTyped = R => Array.from({ length: R.pick([8, 8, 7, 1, 9]) }, () => Array.from({ length: R.pick([8, 8, 8, 7, 9]) }, () => R.chance(0.97) ? R.pick([...CARD]) : R.pick(['I', 'L', 'O', 'U', 'é', ' ', '-'])).join('')).join(R.pick([' ', '-', '', '\n']))
function sentence(R) {
  const lang = R.pick(Object.keys(WORDS)), w = WORDS[lang]
  const n = R.pick([1, 2, 5, 9, 10, 30, 90, 0, 1000000, -3, 2.5])
  const forms = [
    () => R.pick(REAL), () => R.pick(COMMANDS),
    // The start of one and the end of another, slips and all: halves meet rules that were written for whole sentences.
    () => R.pick(REAL), () => { const [a, b] = [R.pick(REAL).split(' '), R.pick(REAL).split(' ')]; return mutate(R, [...a.slice(0, 1 + R(a.length)), ...b.slice(R(b.length))].join(' '), 0.5) },
    () => `${R.pick(w.lead)} ${R.pick(w.thing)} ${R.pick(w.tail)}`.trim(),
    () => `${R.pick(w.lead)} ${R.pick(w.thing)} ${n} ${R.pick(['minutes', 'min', 'minutos', 'Minuten', 'دقائق', 'h', 's'])}`,
    () => `${R.pick(w.lead)} ${R.pick(w.thing)} ${R.pick(['with', 'con', 'avec', 'mit', 'مع'])} ${R.pick(w.item)} ${R.pick(['and', 'y', 'et', 'und', 'و'])} ${R.pick(w.item)}`,
    () => `${R.pick(w.lead)} ${R.pick(w.task)} ${R.pick(['at', 'a las', 'a', 'um', 'الساعه'])} ${R(25)}${R.chance(0.5) ? ':' + String(R(60)).padStart(2, '0') : ''} ${R.pick(['', 'am', 'pm', 'Uhr'])}`,
    () => `${R.pick(['the weather in', 'el tiempo en', 'meteo a', 'wetter in', 'طقس'])} ${R.pick(TOWNS)}`,
    () => R.chance(0.5) ? cardTyped(R) : `http://127.0.0.1:${R(70000)}/#card-${cardTyped(R).replace(/ /g, '-')}`,
    () => `${R.pick(['print', 'drucke', 'imprime', 'اطبع', 'imprimir'])} ${R.pick(w.thing)}`,
    () => `${R.pick(['a price list:', 'my budget:', 'eine Preisliste:', 'une liste de prix :', 'قائمة أسعار:'])} ${Array.from({ length: R(8) }, () => `${R.pick(w.item)} ${R.pick(['2', '1.50', '1,50', '٣', '-4', '99999999999', '0.001', ''])}`).join(R.pick([', ', ' and ', '، ']))}`,
    () => `${R.pick(['make flashcards for', 'quiz me on', 'Karteikarten für', 'des fiches pour', 'بطاقات عن'])} ${R.pick(['biology', 'Biologie', 'الأحياء', '', 'x'.repeat(200)])}`,
    () => `${R.pick(PEOPLE)} ${R.pick(['on', 'am', 'le', 'el', 'يوم'])} ${R.pick(['Friday', 'Freitag', 'vendredi', 'viernes', 'الجمعة', '31 February', '2027-13-40'])} ${R.pick(['at 10', 'um 10', 'à 10h', 'a las 10', 'الساعة 10', 'at 25:99', ''])}`,
    () => `${R.pick(PEOPLE)} ${R.pick(['every', 'jeden', 'tous les', 'todos los', 'كل'])} ${R.pick(['Tuesday', 'Dienstag', 'mardis', 'martes', 'ثلاثاء'])} ${R.pick(['at 5pm', 'um 17 Uhr', 'à 17h', 'a las 5', ''])} ${R.pick(['', 'until March', 'bis März', "jusqu'en mars", 'hasta marzo'])}`,
  ]
  return mutate(R, R.pick(forms)(), 0.15)
}
/// Small slips and hostile letters: what people type, and what nobody should.
function mutate(R, s, p) {
  if (!R.chance(p)) return s
  const odd = ['\u202E', '\u200B', '\u0301', '\uFEFF', '👍🏽', '\u{10029}', '\t', '"', '{', '}', '{{', '\\', '..', '/', '\u0000', 'é', 'ß', 'ﷺ', '\uD7FF', '#']
  const c = [...s]
  for (let k = 1 + R(3); k--;) {
    const at = R(c.length + 1)
    R.weighted([[3, () => c.splice(at, 1)], [3, () => c.splice(at, 0, R.pick(odd))], [1, () => c.splice(at, 0, ...[...s].slice(0, R(40)))],
      [1, () => c.splice(at, 0, 'x'.repeat(R.pick([100, 1000, 5000])))], [2, () => { const j = R(c.length); [c[at], c[j]] = [c[j], c[at]] }]])()
  }
  return c.filter(x => x !== undefined).join('')
}

// Widget sources: the maker's own, then changed.
const SOURCES = fs.readdirSync(`${root}catalogue`).filter(f => f.endsWith('.cell')).sort().map(f => fs.readFileSync(`${root}catalogue/${f}`, 'utf8'))
function source(R) {
  let lines = R.pick(SOURCES).split('\n')
  const tokens = ['0', '-1', '999999999999', '1e9', '""', 'none', 'true', '[]', '()', 'range(2000)', 'range(100000)', 'now', 'today.year', 'random(0)',
    '1/0', '"{"', 'x.y.z', 'len(none)', 'slice("abc", 5, 1)', 'pad("a", 100000)', 'split("", "")', 'clock("HHHHHHHH")', 'sort([none, 1, "a"])', 'fixed(1, 99)',
    'join(range(2000), "xxxxxxxx")', '"' + 'é'.repeat(300) + '"', 'file("../../etc")', 'max()', 'min([])', 'number("1e400")', '-0', '0.0000001', '7 % 0', '2000 * 2000 * 2000 * 2000']
  const other = R.pick(SOURCES).split('\n')
  for (let k = 1 + R(4); k--;) {
    const at = R(lines.length)
    R.weighted([
      [3, () => lines.splice(at, 1)], [2, () => lines.splice(at, 0, lines[R(lines.length)] ?? '')], [3, () => lines.splice(at, 0, R.pick(other))],
      [4, () => { lines[at] = (lines[at] ?? '').replace(/[0-9]+|"[^"]*"|\b[a-z]+\b/, () => R.pick(tokens)) }],
      [1, () => { lines[at] = '  '.repeat(R(40)) + (lines[at] ?? '').trim() }], [1, () => { lines[at] = (lines[at] ?? '').slice(0, R(80)) }],
      [1, () => lines.splice(at, 0, ...Array.from({ length: R(300) }, (_, i) => '  '.repeat(Math.min(i, 60)) + 'row'))],
      [1, () => lines.splice(at, 0, 'show', ...Array.from({ length: R(50) }, () => '  for x in range(2000)'), '    text "{x}"')],
      [1, () => { lines[0] = R.pick(['widget ' + 'a'.repeat(R(200)), 'plugin x', 'widget', 'widget Ä', 'widget clock\nwidget clock', '']) }],
      [1, () => { lines[at] = mutate(R, lines[at] ?? '', 1) }],
    ])()
  }
  return lines.join('\n')
}

function modelReply(R, prompt) {
  const make = prompt.includes('You make widgets'), agent = prompt.includes('You operate Heme'), meaning = !make && !agent
  const kind = R.chance(0.8) ? (make ? 'make' : agent ? 'agent' : 'meaning') : R.pick(['make', 'agent', 'meaning', 'junk'])
  if (kind === 'make') return R.weighted([[6, () => `Here it is.\n\`\`\`\n${source(R)}\n\`\`\``], [1, () => source(R)], [1, () => 'FAIL needs a larger AI'],
    [1, () => '```\n' + source(R)], [1, () => `Two:\n\`\`\`\n${source(R)}\n\`\`\`\n\`\`\`\n${source(R)}\n\`\`\``]])()
  if (kind === 'agent') return Array.from({ length: 1 + R(6) }, () => R.pick([`READ ${R.pick(['notes/a.txt', 'inbox/mail.txt', '../x', 'widgets/clock', ''])}`,
    `WRITE notes/${R.pick(['a', 'b', 'c d', '../../x', 'é'])}.txt | ${mutate(R, 'hello\\nworld', 0.3)}`, `APPEND notes/a.txt | more`, `REMOVE ${R.pick(['notes/a.txt', 'widgets/clock', 'glass/x', 'scratch/y'])}`,
    `SEND a@b.example | ${sentence(R)}`, `SAY ${sentence(R)}`, `THEME ${R.pick(['vein', 'plasma', 'nothing'])}`, 'DONE', 'WRITE', '| |', ''])).join('\n')
  if (kind === 'meaning') return Array.from({ length: 1 + R(2) }, () => R.pick([`SAY ${sentence(R)}`, `MAKE ${sentence(R)}`, `DO ${sentence(R)}`,
    `DO delete the ${R.pick(WORDS.en.thing)}`, 'DO larger text', `MAKE a timer for ${R(100)} minutes`, `ASK ${sentence(R)}`, 'MAKE', 'SAY'])).join('\n')
  return mutate(R, R.pick(['', 'DONE', 'FAIL ', 'FAIL the model is gone', '\u0000'.repeat(10), 'x'.repeat(R.pick([10, 300000]))]), 0.5)
}

function json(R, depth = 0) {
  return R.weighted([[2, () => R(1000) - 500], [1, () => R(2 ** 40) / 1000], [2, () => JSON.stringify(sentence(R))], [1, () => 'null'], [1, () => 'true'],
    [depth < 6 ? 2 : 0, () => `[${Array.from({ length: R(5) }, () => json(R, depth + 1)).join(',')}]`],
    [depth < 6 ? 3 : 0, () => `{${Array.from({ length: R(6) }, () => `${JSON.stringify(R.pick(['current', 'temperature_2m', 'id', 'name', 'text', 'items', 'kind', 'path', 'title', 'options', 'risk', 'args', 'max', 'about', 'why', 'cells', 'w', 'h', 'rows', 'x']))}:${json(R, depth + 1)}`).join(',')}}`]])()
}
function netBody(R) {
  return R.weighted([[5, () => json(R)], [1, () => '{"current":{"temperature_2m":' + R.pick(['21.5', '-0', '1e308', '"hot"', 'null']) + '}}'],
    [1, () => '<html>' + 'x'.repeat(R(5000))], [1, () => R.bytes(R(300))], [1, () => '['.repeat(R.pick([100, 10000]))], [1, () => 'x'.repeat(R.pick([0, 262144, 300000]))]])()
}
/// A sound file as the helpers write it, sometimes with a header that lies.
function wav(R, rate, n) {
  const b = Buffer.alloc(44 + n * 2); b.write('RIFF'); b.writeUInt32LE(R.chance(0.9) ? 36 + n * 2 : R(2 ** 32), 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20); b.writeUInt16LE(R.chance(0.9) ? 1 : R(9), 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(R.chance(0.9) ? 16 : R(64), 34)
  b.write('data', 36); b.writeUInt32LE(R.chance(0.9) ? n * 2 : R(2 ** 32), 40); for (let i = 0; i < n; i++) b.writeInt16LE(R(65536) - 32768, 44 + i * 2)
  return b
}
const JOB = {
  ears: R => R.pick([sentence(R), '', 'x'.repeat(5000)]),
  voice: R => R.chance(0.3) ? R.bytes(R.pick([0, 44, 100, 8000])) : wav(R, R.pick([24000, 24000, 16000, 8000, 0]), R(48000)),
  offers: R => Array.from({ length: R(5) }, () => R.chance(0.7) ? JSON.stringify({ name: R.pick(['open_app', 'lock_screen', 'run', 'x'.repeat(300)]), risk: R.pick(['look', 'safe', 'ask', 'boom']), about: sentence(R), args: [{ name: 'name', about: 'its name', max: R.pick([0, 100, -1, 1e12]) }] }) : json(R)).join('\n'),
  do: R => R.pick(['It is open.', '', sentence(R)]), needs: R => Array.from({ length: R(4) }, () => R.chance(0.7) ? JSON.stringify({ id: String(R(9)), kind: 'question', title: sentence(R), text: sentence(R), options: ['yes', 'no'], link: R.pick(['', 'https://example.com', 'javascript:x']) }) : json(R)).join('\n'),
  finds: R => Array.from({ length: R(6) }, () => R.chance(0.7) ? JSON.stringify({ kind: R.pick(['program', 'folder', 'notes', 'calendar', 'contacts', 'bookmarks', 'theme', 'locale', 'x']), name: sentence(R), id: String(R(99)), count: R(1e6), bytes: R(1e9), detail: sentence(R) }) : json(R)).join('\n'),
  bring: R => Array.from({ length: R(6) }, () => R.chance(0.7) ? JSON.stringify({ path: R.pick(['notes/a.txt', 'calendar/x.ics', '../x', 'widgets/evil', 'people/' + 'é'.repeat(50)]), text: sentence(R) }) : json(R)).join('\n'),
  shelf: R => R.chance(0.5) ? JSON.stringify({ shelves: [{ name: 'Photos', id: 1 }], items: [{ name: 'a.jpg', kind: 'file', size: 10 }], data: 'aGVsbG8=', rows: ['ff0000'] }) : json(R),
  web: R => R.chance(0.5) ? JSON.stringify({ w: R(200), h: R(100), title: sentence(R), cells: [[R(10), R(10), 'x', 16777215]], url: 'https://example.com' }) : json(R),
}

// Ledgers: a few made the same way every time, those of this run, and the same cut, flipped, or in an older form.
let ledgers = [], made = null
function madeLedgers() {
  if (made) return made
  const k = new Kernel({ record: false }).boot(100, 40, 1_750_000_000_000, 3, 'pc')
  k.call('heme_seed', new Uint8Array(32).fill(5)); k.call('heme_load', new Uint8Array(0), 0)
  let now = 1000; const tick = () => k.call('heme_tick', now += 40)
  const type = s => { for (const c of s) { k.call('heme_key', c.codePointAt(0), 0); tick() } for (let i = 0; i < 8; i++) tick() }
  made = []
  for (const w of ['a clock\r', 'a shopping list with milk and eggs\r', 'write notes/a.txt one two\r', 'a timer for 10 minutes\r', 'count my coffees\r', 'circle new\r', 'remind me at 9 to call mum\r']) {
    type(w); if (!/^(write|circle) /.test(w)) made.push(k.save()) // a plain thing is kept as it is made
  }
  return made
}
const KEPT = 0x32534d48
/// The files a save holds, as one text to compare, or null when it can't be read.
export function treeOf(bytes) {
  try {
    const b = Buffer.from(bytes); let at = 0
    const u32 = () => { const v = b.readUInt32LE(at); at += 4; return v }
    let ledger = b
    if (b.readUInt32LE(0) === KEPT) { at = 4; const n = u32(); at += 32; ledger = b.subarray(at, at + n) }
    const L = ledger; let p = 0
    const r32 = () => { const v = L.readUInt32LE(p); p += 4; return v }
    const text = () => { const n = r32(); const s = L.subarray(p, p + n).toString('utf8'); p += n; return s }
    const file = () => { const t = L[p++]; if (!t) return null; return { path: text(), text: text(), foreign: t === 2 } }
    const magic = r32(), n = r32(), files = new Map()
    if (magic === 0x32454d48) { p += 8 + 32; for (let k = r32(); k--;) { const f = file(); files.set(f.path, f) } }
    for (let i = 0; i < n; i++) {
      p += 8; const verb = L[p++]; text(); const path = text(); text(); file(); const now = file(); p += 32
      if (verb <= 3) { if (now) files.set(path, now); else files.delete(path) }
    }
    return [...files.keys()].sort().map(k => `${k}${files.get(k).foreign ? ' (outside)' : ''}\n${files.get(k).text}`).join('\n\0')
  } catch { return null }
}
// The engines Heme carries, as WebAssembly, to be changed and given back as plugins/NAME.engine.
const ENGINES = [...fs.readFileSync(`${root}core/apps.blood`, 'utf8').matchAll(/b"((?:\\x[0-9a-f]{2})+)"/g)].map(m => Buffer.from(m[1].replace(/\\x/g, ''), 'hex'))
const sha256 = b => crypto.createHash('sha256').update(b).digest()
/// A ledger that is whole and true, with files a member of the circle could have sent: any source, layout, state, engine.
export function crafted(R) {
  const name = R.pick(['dev', 'phone', 'desk', 'x'.repeat(24)]), files = new Map(), entries = [], names = []
  const text = s => { const b = Buffer.from(String(s)); const n = Buffer.alloc(4); n.writeUInt32LE(b.length); return Buffer.concat([n, b]) }
  const file = f => f ? Buffer.concat([Buffer.from([f.foreign ? 2 : 1]), text(f.path), text(f.text)]) : Buffer.from([0])
  const put = (path, body, foreign = R.chance(0.2)) => { if (path) entries.push({ path, now: { path, text: body, foreign } }) }
  for (let n = 1 + R(8); n--;) {
    const src = source(R), w = (src.match(/^widget ([a-z0-9-]+)/) ?? [])[1] ?? 'w' + R(9)
    put(`widgets/${w}`, src)
    if (R.chance(0.6)) put(`state/${w}`, R.chance(0.7) ? `{${[...src.matchAll(/^keep (\w+)/gm)].map(m => `${JSON.stringify(m[1])}:${json(R)}`).join(',')}}` : json(R))
    names.push(w)
  }
  const sane = () => `${R(100)} ${R(40)} ${10 + R(40)} ${4 + R(15)}`, wild = () => `${R(300) - 20} ${R(2 ** 32)} ${R.pick([0, 1, 1000, 2 ** 40])} ${R(100) - 50}`
  if (R.chance(0.9)) put(`glass/${name}`, [...(R.chance(0.3) ? [`page ${R(500)} ${R(300)}`] : []), ...names.map(w => `${R.chance(0.95) ? w : 'nothing'} ${R.chance(0.8) ? sane() : wild()}`)].join('\n'))
  if (R.chance(0.5)) {
    const e = 'e' + R(9), raw = Buffer.from(R.pick(ENGINES))
    for (let k = R(6); k--;) raw[R(raw.length)] = R(256)
    put(`plugins/${e}.engine`, (R.chance(0.2) ? raw.subarray(0, R(raw.length)) : raw).toString('base64')); put(`widgets/${e}`, `widget ${e}\nabout An engine\nsize ${R(80)} ${R(40)}\nruns ${e}\n`)
    put(`glass/${name}`, `${e} 0 1 40 14`)
  }
  if (R.chance(0.3)) put(R.pick(['files/family.ics', 'notes/family.ics', 'calendar/x.ics']), ics(R))
  for (let n = R(4); n--;) put(R.pick(['system/theme', 'system/moving', 'notes/numbers.txt', 'fonts/x.pack', `state/rung.${name}`, 'private/habits', 'private/moving', 'notes/a.txt', 'calendar/x.ics', 'plugins/p']), R.chance(0.5) ? sentence(R) : json(R))
  let prev = Buffer.alloc(32), at = BigInt(1_750_000_000_000 + R(1e9))
  const body = []
  for (const e of entries) {
    const head = Buffer.alloc(9); head.writeBigUInt64LE(at++); head[8] = 0
    const b = Buffer.concat([head, text('you'), text(e.path), text(''), file(files.get(e.path)), file(e.now)])
    prev = sha256(Buffer.concat([prev, b])); body.push(b, prev); files.set(e.path, e.now)
  }
  const top = Buffer.alloc(52); top.writeUInt32LE(0x32454d48, 0); top.writeUInt32LE(entries.length, 4)
  const ledger = Buffer.concat([top, ...body])
  const part = b => { const n = Buffer.alloc(4); n.writeUInt32LE(b.length); return Buffer.concat([n, sha256(b), b]) }
  const magic = Buffer.alloc(4); magic.writeUInt32LE(KEPT)
  return Buffer.concat([magic, part(ledger), part(Buffer.alloc(0)), part(Buffer.from(name)), part(Buffer.alloc(0))])
}
/// A file of another calendar program: whole, cut, or with lines that lie.
function ics(R) {
  const ev = () => ['BEGIN:VEVENT', `DTSTART${R.pick([';VALUE=DATE:', ':', ';TZID=Europe/Paris:'])}${R.pick(['20270314', '20270314T090000Z', '20271340T999999', '1', ''])}`,
    `DTEND:${R.pick(['20270315', '20270314T100000', ''])}`, `SUMMARY:${mutate(R, R.pick(['Dentist', 'Geburtstag', 'عيد ميلاد', 'x'.repeat(R.pick([10, 500]))]), 0.3)}`,
    ...(R.chance(0.3) ? [`RRULE:FREQ=${R.pick(['YEARLY', 'WEEKLY', 'DAILY', 'x'])}`] : []), 'END:VEVENT']
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', ...Array.from({ length: R.pick([1, 3, 50, 300]) }, ev).flat(), 'END:VCALENDAR']
  return R.chance(0.2) ? lines.slice(0, R(lines.length)).join('\r\n') : lines.join(R.pick(['\r\n', '\n', '\r\n ']))
}
function ledger(R) {
  if (R.chance(0.3)) return crafted(R)
  if (R.chance(0.15)) return R.chance(0.5) ? new Uint8Array(0) : R.bytes(R(200))
  const b = Buffer.from(R.pick(ledgers))
  return R.weighted([
    [4, () => b], [2, () => b.subarray(0, R(b.length))], [2, () => { const c = Buffer.from(b); for (let k = 1 + R(4); k--;) c[R(c.length)] ^= 1 << R(8); return c }],
    [1, () => { const c = Buffer.from(b); c.writeUInt32LE(R.pick([0x31454d48, 0x32454d48, KEPT + 1, 0]), 0); return c }],
    // The ledger alone, as Heme 0.1 kept it, and a save from before hands.
    [1, () => { const n = b.readUInt32LE(4); return b.subarray(40, 40 + n) }],
    [1, () => { let at = 4; for (let k = 0; k < 3; k++) at += 36 + b.readUInt32LE(at); return b.subarray(0, at) }],
    [1, () => { const c = Buffer.from(b); c.writeUInt32LE(R.pick([0xFFFFFFFF, 0x7FFFFFFF, 0]), 4 + 36 * R(2)); return c }],
  ])()
}

const SIZES = [[1, 1], [2, 1], [1, 3], [4, 2], [10, 5], [22, 11], [30, 14], [40, 30], [80, 24], [100, 40], [120, 36], [200, 60], [400, 150]]
const POWERS = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384, 32768, 65536]
const SPECIAL = Array.from({ length: 0x100 }, (_, i) => 0x10000 + i)
const LIMIT = 768 << 20 // no growth without end: far more than any kernel needs
/// What the runs reached, for --stats: a fuzzer that never gets anywhere finds nothing.
export const seen = {}
const saw = what => { seen[what] = (seen[what] ?? 0) + 1 }

/// One run. Answers null when all went well, else what failed.
export function run(seed, { steps = 400, record = true } = {}) {
  const R = rng(seed)
  ledgers = madeLedgers().slice()
  // A quarter of the runs stay on tiny screens, where every place is near zero.
  const tiny = R.chance(0.25), size = () => tiny ? [1 + R(12), 1 + R(8)] : R.chance(0.1) ? [R(600), R(300)] : R.pick(SIZES)
  const [cols0, rows0] = size()
  let cols = cols0, rows = rows0, round = false
  const powers = R.chance(0.2) ? R(2 ** 17) : POWERS.filter(() => R.chance(0.4)).reduce((a, b) => a | b, 0) | 1 | 2
  const body = R.weighted([[6, () => R.pick(['node', 'browser', 'phone', 'pc', 'watch', 'tv', 'tablet'])], [1, () => '=' + sentence(R)], [1, () => R.bytes(R(100))], [1, () => 'x'.repeat(R(300))]])()
  let now = 1000 + R(1e6), wall = R.chance(0.9) ? 1_750_000_000_000 + R(1e11) : R.pick([0, 1, 2 ** 53, 2 ** 62])
  const k = new Kernel({ record }).boot(cols, rows, wall, powers, body)
  const seeded = R.chance(0.9)
  const boot = kk => { if (seeded) kk.call('heme_seed', rng(seed + 1).bytes(32)) }
  const fail = (kind, why, extra = {}) => ({ seed, kind, why, k, ...extra })
  const state = { copyAsks: [], copies: new Map(), pending: [], nets: [], jobs: [], ringKeys: [], peer: null, b: null, stranger: [], frames: [], linked: false, secret: null }
  const pick = R.pick.bind(R)

  const tick = (dt = 40) => {
    now = Math.max(0, now + dt)
    const want = k.call('heme_tick', now).r
    for (let bit = 1; bit <= 16384; bit <<= 1) if (want & bit) saw(`tick bit ${bit}`)
    const rest = k.call('heme_rest').r
    if (rest < 1 || rest > 60000) throw new Check(`heme_rest said ${rest}`)
    if (want & 2) { const p = k.text('heme_outbox', R.pick([1 << 20, 1 << 20, 64, 0])); if (p || R.chance(0.3)) state.pending.push({ at: R(6), text: modelReply(R, p) }) }
    if (want & 64) for (let n = 0; n < 50; n++) { const s = k.text('heme_net_out', R.pick([4096, 4096, 8])); if (!s) break; state.nets.push(parseInt(s)) }
    if (want & 512) for (let n = 0; n < 50; n++) { const s = k.text('heme_job_out', 1 << 20); if (!s) break; const [id, kind] = s.split('\n')[0].split(' '); state.jobs.push({ id: +id, kind }) }
    if (want & 256) for (let n = 0; n < 50 && k.bytes('heme_play_out', 1 << 16).length; n++);
    if (want & 2048) for (let n = 0; n < 50 && k.text('heme_guest_out', 1 << 16); n++);
    if (want & 8192) { const s = k.text('heme_rings', 1 << 20); state.ringKeys = s.split('\n').slice(1).map(l => l.split('\t')[0]).filter(Boolean) }
    if (want & 16384) { const at = k.text('heme_open', 4096); if (at === 'print:') k.text('heme_sheet', 8 << 20) }
    if (want & 32768) for (let n = 0; n < 20; n++) if (!k.text('heme_machine_out', R.pick([4096, 4096, 8]))) break
    if (want & 1024) k.call('heme_unlocked', R(3))
    if (want & 16) state.dial = k.text('heme_dial', 512)
    return want
  }
  const typeLine = s => { for (const c of s) { k.call('heme_key', c === '\n' ? 13 : c.codePointAt(0) >= 0x10000 && c.codePointAt(0) <= 0x100FF ? c.codePointAt(0) | 0x200000 : c.codePointAt(0), 0); if (R.chance(0.3)) tick() } k.call('heme_key', 13, 0); tick() }
  const checkParts = () => {
    const s = k.text('heme_parts', R.pick([1 << 20, 1 << 20, 100, 0]))
    for (const line of s.split('\n').filter(Boolean)) {
      const f = line.split('\t')
      if ((f[0] === 'said' || f[0] === 'focus') && f.length === 2) continue
      // What the places without words are called, in the person's language.
      if (line.startsWith('names\x1f') && line.split('\x1f').length === 4) continue
      // The page being written: where it is, the caret, the other end of what is chosen, its name, its text.
      if (line.startsWith('edit\x1f')) {
        const e = line.split('\x1f'), inside = n => /^\d+$/.test(n) && +n <= e[5].length
        if (e.length !== 6 || !/^\d+ \d+ \d+ \d+$/.test(e[1]) || !inside(e[2]) || !inside(e[3])) throw new Check(`a page that isn't well formed: ${JSON.stringify(line.slice(0, 300))}`)
        saw('a page being written')
        continue
      }
      if (f[0] === 'button' && /keep/.test(f[2])) saw('a draft to keep')
      if (f.length !== 3 || !['text', 'button', 'off', 'on', 'field', 'picture', 'head'].includes(f[0])) throw new Check(`a part that isn't well formed: ${JSON.stringify(line)}`)
      const n = f[1].split(' ')
      if (n.length !== 4 || !n.every(x => /^\d+$/.test(x))) throw new Check(`a part's place isn't four numbers: ${JSON.stringify(line)}`)
      const [x, y, w, h] = n.map(Number)
      if (x + w > cols || y + h > rows) throw new Check(`a part outside the grid of ${cols}x${rows}: ${JSON.stringify(line)}`)
    }
  }
  const reload = why => {
    const bytes = k.save(), mine = treeOf(bytes)
    if (mine === null) throw new Check(`${why}: the save can't be read`)
    const k2 = new Kernel({ record })
    let was
    try { k2.boot(cols0, rows0, wall, powers, body); boot(k2); was = k2.call('heme_load', bytes, 0).r } catch (err) { if (err instanceof Trap) err.kernel = k2; throw err }
    saw('a save loaded again')
    if (was !== 1) throw new Check(`${why}: the save didn't load (${was})`)
    if (treeOf(k2.save()) !== mine) throw new Check(`${why}: the save loaded to other files`)
    ledgers.push(bytes)
  }
  // The circle: a real kernel, a member who lies, and a stranger without the secret.
  const joinCircle = () => {
    state.secret = Buffer.from(R.bytes(32))
    const link = R.chance(0.9) ? `http://127.0.0.1:${1 + R(65535)}/#${code(state.secret)}` : mutate(R, `heme://hub.example/#${code(state.secret)}`, 1)
    k.call('heme_join', link)
    state.peer = new Peer(state.secret, R, R.pick(['phone', 'desk', 'x'.repeat(30), 'é']))
    if (R.chance(0.5)) {
      const b = new Kernel({ record }).boot(80, 24, wall, 3, 'other'); b.call('heme_seed', R.bytes(32)); b.call('heme_load', new Uint8Array(0), 0); b.call('heme_join', link)
      b.call('heme_tick', now); b.call('heme_linked', 1); state.b = b
    }
  }
  const pump = () => {
    if (!state.linked) return
    for (let n = 0; n < 200; n++) {
      const f = k.bytes('heme_link_out', R.chance(0.02) ? 40 : 70000); if (!f.length) break
      if (f.length >= 6 && Buffer.from(f.subarray(0, 5)).toString() === 'HEME3') { saw('the kernel asked the hub about a copy'); state.copyAsks.push(Buffer.from(f)); continue }
      const o = state.peer?.hear(f); if (o && o.body[0] !== 1) saw(`the kernel told the member ${o.body[0]}`)
      state.frames.push(f); if (state.frames.length > 50) state.frames.shift()
      if (state.b) state.b.call('heme_link_in', f)
    }
    if (state.b) {
      state.b.call('heme_tick', now)
      for (let n = 0; n < 200; n++) {
        const f = state.b.bytes('heme_link_out', 70000); if (!f.length) break
        if (f.length > 49) { k.call('heme_link_in', f); const o = state.peer?.hear(f); if (o && o.body[0] !== 1) state.stranger.push(o.body) }
      }
    }
  }
  const member = () => {
    const p = state.peer; if (!p || !state.linked) return
    const them = [...p.heard.values()].filter(h => h.dev !== p.dev)
    const t = them.length ? pick(them) : { salt: Buffer.alloc(16), clock: 0n }
    const body = R.weighted([
      [4, () => null], [3, () => 'hello'],
      [3, () => state.stranger.length ? mutateBytes(R, pick(state.stranger)) : null],
      [3, () => p.said({ them: t, what: R(3), id: BigInt(R(2 ** 31)), status: R(300), kind: pick(['model', 'net', 'hear', 'say', 'hands', 'needs', 'shelf', 'web', 'x'.repeat(17), '']), k: R(3), total: R.pick([1, 1, 2, 3, 0, 255]), data: Buffer.from(R.chance(0.5) ? sentence(R) : R.bytes(R(300))) })],
      [2, () => Buffer.concat([p.to(7, t), Buffer.from(new Uint32Array([R.chance(0.5) ? R(128) : pick(SPECIAL), R(16)]).buffer)])],
      [1, () => Buffer.concat([p.to(2, t), Buffer.from([R(256), R(256)])])], [1, () => Buffer.concat([p.to(4, t), R.bytes(R(80))])],
      [1, () => Buffer.from([8])], [1, () => Buffer.from(R.bytes(1 + R(100)))], [1, () => Buffer.concat([Buffer.from([R.pick([3, 5])]), R.bytes(R(400))])],
    ])()
    saw('the member sealed something')
    if (body === 'hello') k.call('heme_link_in', p.hello(BigInt(now), { cols: R(500), rows: R(500), powers: R(2 ** 16), state: R(2 ** 32), marks: Array.from({ length: 16 }, () => BigInt(R(2 ** 40))) }))
    else if (body) k.call('heme_link_in', p.seal(body))
  }
  // The hub that keeps copies for cards: what it answers, true or made up, whole or cut, in order or not.
  const hubCopy = () => {
    const ask = state.copyAsks.length && R.chance(0.8) ? state.copyAsks.shift() : null
    const op = ask ? String.fromCharCode(ask[5]) : R.pick(['?', 'W', 'R', 'D', '+', '-'])
    const place = ask && ask.length >= 38 ? ask.subarray(6, 38) : Buffer.from(R.bytes(32)), fresh = () => Buffer.from(R.bytes(16))
    const u32 = v => { const b = Buffer.alloc(4); b.writeUInt32LE(v >>> 0); return b }, status = () => Buffer.from([R.chance(0.7) ? 0 : R(30)])
    const reply = R.weighted([
      [4, () => op === '?' ? Buffer.concat([Buffer.from('HEME3='), fresh(), u32(R.chance(0.8) ? 8 << 20 : R(2 ** 32)), u32(R.pick([400, 0, 2 ** 32 - 1]))]) : null],
      [1, () => Buffer.from('HEME3!')],
      [4, () => op === 'W' || op === '+' ? Buffer.concat([Buffer.from('HEME3' + (op === 'W' ? 'w' : 'k')), place, status(), fresh()]) : null],
      [4, () => op === 'R' ? Buffer.concat([Buffer.from('HEME3r'), place, status(), fresh(), u32(R.pick([0, 100, 48000, 96001, 8 << 20, 2 ** 32 - 1])), Buffer.from(R.bytes(32)), u32(R(30000))]) : null],
      [4, () => op === '-' && ask?.length >= 42 ? Buffer.concat([Buffer.from('HEME3<'), place, R.chance(0.8) ? ask.subarray(38, 42) : u32(R(2 ** 32)), Buffer.from(R.bytes(R.pick([0, 1, 48000, 48001, 60000])))]) : null],
      [2, () => op === 'D' ? Buffer.concat([Buffer.from('HEME3d'), place, status(), fresh()]) : null],
      [2, () => Buffer.concat([Buffer.from('HEME3' + R.pick(['=', 'w', 'k', 'r', '<', 'd', '?', 'x'])), Buffer.from(R.bytes(R.pick([0, 1, 32, 48, 49, 70, 200])))])],
    ])()
    if (reply) k.call('heme_link_in', R.chance(0.9) ? reply : reply.subarray(0, R(reply.length)))
  }
  const strangerFrame = () => {
    const f = R.weighted([[2, () => R.bytes(R(120))], [2, () => state.frames.length ? pick(state.frames) : R.bytes(60)],
      [2, () => state.frames.length ? mutateBytes(R, pick(state.frames)) : R.bytes(60)],
      [2, () => seal(Buffer.from(R.bytes(32)), BigInt(R(2 ** 31)), Buffer.from(R.bytes(16)), BigInt(R(100)), Buffer.from([1, ...R.bytes(R(300))]))],
      [1, () => R.bytes(R.pick([0, 1, 33, 48, 49, 65536, 65537]))]])()
    k.call('heme_link_in', f)
  }

  const actions = [
    [30, () => { const c = R.weighted([[6, () => 32 + R(95)], [2, () => pick(SPECIAL)], [1, () => R(0x110000)], [1, () => R(2 ** 32)], [1, () => 0x200000 | R(0x110000)], [2, () => pick([13, 27, 8, 9, 127, 'y'.charCodeAt(0), 'n'.charCodeAt(0)])]])(); k.call('heme_key', c, R.chance(0.8) ? 0 : R(32)); tick() }],
    [10, () => typeLine(sentence(R))],
    [12, () => { const x = R(cols + 3), y = R(rows + 3); k.call('heme_pointer', 0, x, y); for (let m = R(4); m--;) k.call('heme_pointer', 1, R(cols + 2), R(rows + 2)); k.call('heme_pointer', R.chance(0.9) ? 2 : 3, R(cols + 2), R(rows + 2)); tick() }],
    [4, () => { k.call('heme_touch', R(cols + 2), R(rows + 2)); tick() }], [2, () => k.call('heme_pointer', R(6), R(2 ** 32), R(2 ** 32))],
    [20, () => { for (let n = 1 + R(20); n--;) tick() }],
    [3, () => tick(R.weighted([[3, () => R(5000)], [2, () => 60000 + R(3600000)], [1, () => 86400000 * (1 + R(30))], [1, () => -R(5000)], [1, () => 0], [1, () => 365 * 86400000]])())],
    [2, () => { now += R(100000); k.call('heme_now', R.chance(0.9) ? now : R(2 ** 52)); tick() }],
    [3, () => { [cols, rows] = size(); k.call('heme_resize', cols, rows); tick() }],
    [1, () => { round = !round; k.call('heme_shape', round ? 1 : R(3)); tick() }],
    [2, () => k.call('heme_zone', R.chance(0.8) ? R(2881) : R(2 ** 32))],
    [2, () => { k.call('heme_strain', R(130), R(130), R(130)); k.call('heme_battery', R(130), R(4)); tick() }],
    [1, () => { k.call('heme_leaving', R.chance(0.9) ? R(3) : R(2 ** 32)); tick() }],
    [6, () => {
      const scale = R.chance(0.8) ? pick([1, 2, 3, 4, 6, 10, 15, 20, 30]) : pick([0, 5, 7, 9, 11, 63, 64, 65, 1000])
      const cw = scale < 10 ? 10 * scale : scale, w = cols * cw, h = rows * 2 * cw
      if (w * h > 16e6 || !w || !h) return
      const stride = R.chance(0.8) ? w : w + R(30) - 10
      const n = R.chance(0.8) ? Math.max(1, stride * h) : R(stride * h + 10) + 1
      const r = k.call('heme_paint', n, Math.max(0, stride), scale, R(4)).r
      if (r && (r >>> 16) > (r & 0xFFFF) && h < 65536) throw new Check(`paint answered rows ${r >>> 16} to ${r & 0xFFFF}`)
    }],
    [6, checkParts],
    // A press on one thing of the list, as a screen reader does: the way to the buttons that keep, allow and answer.
    [14, () => {
      const things = k.text('heme_parts').split('\n').map(l => l.split('\t')).filter(f => f.length === 3 && f[0] !== 'text')
      if (!things.length) return
      const keep = things.filter(f => /keep|allow|yes|done|join|the same/.test(f[2]))
      const [x, y, w, h] = (keep.length && R.chance(0.5) ? pick(keep) : pick(things))[1].split(' ').map(Number)
      k.call('heme_pointer', 0, x + (w >> 1), y + (h >> 1)); tick(R(200)); k.call('heme_pointer', 2, x + (w >> 1), y + (h >> 1)); tick()
      if (things[0]?.[0] === 'field' && R.chance(0.5)) typeLine(sentence(R))
    }],
    [2, () => { k.text('heme_text', pick([1 << 20, 10, 0])); k.text('heme_ansi', pick([1 << 20, 100, 0])); k.call('heme_typing', R(cols + 2), R(rows + 2)); k.call('heme_letters') }],
    [2, () => { const s = k.text('heme_log_out', pick([1 << 16, 100])); for (const l of s.split('\n').filter(Boolean)) try { JSON.parse(l) } catch { throw new Check(`a line of the log isn't JSON: ${l.slice(0, 200)}`) } }],
    [3, () => { const need = k.call('heme_save', 0).r; k.call('heme_save', R.chance(0.5) ? need + 64 : R(need + 1)); tick() }],
    [1, () => reload('after a save')],
    [4, () => { const m = state.pending.splice(0, 1 + R(2)); for (const x of m) { k.call('heme_reply', x.text); tick() } }],
    [1, () => { k.call('heme_reply', modelReply(R, '')); tick() }],
    [4, () => { const id = state.nets.length && R.chance(0.9) ? state.nets.splice(R(state.nets.length), 1)[0] : R(100); k.call('heme_net_in', id, pick([200, 200, 0, 404, 500, 301]), netBody(R)); tick() }],
    [4, () => { const j = state.jobs.length && R.chance(0.9) ? state.jobs.splice(R(state.jobs.length), 1)[0] : { id: R(100), kind: pick(Object.keys(JOB)) }; k.call('heme_job_in', j.id, R.chance(0.85) ? 1 : 0, (JOB[j.kind] ?? JOB.do)(R)); tick() }],
    [2, () => { k.call('heme_hear', R.chance(0.8) ? R.bytes(2 * R(4096)) : R.bytes(R(20000))); tick() }],
    [2, () => { k.call('heme_guest', R(8), pick([0, 1, 2, 3, 17, 18, 99]), R(5000), R(5000), R.chance(0.8) ? `${pick(['1', '2', 'firefox', ''])}\n${sentence(R)}` : R.bytes(R(100))); tick() }],
    [1, () => k.call('heme_guest_programs', Array.from({ length: R(6) }, () => `${R(9)}\t${pick(['Firefox', 'Files', 'é'.repeat(R(100)), ''])}`).join('\n'))],
    [2, () => { const key = state.ringKeys.length ? pick(state.ringKeys) : String(R(100)); k.call('heme_rang', pick([`done ${key} ${R(2 ** 42)}`, `later ${key} ${now}`, `rang ${key} ${R(2 ** 42)}`, 'why', 'no', mutate(R, `done ${key} 1`, 1), ''])); tick() }],
    [1, () => k.call('heme_note', sentence(R))], [1, () => k.call('heme_unlocked', R(3))],
    [2, () => { const hex = n => Buffer.from(R.bytes(R(n))).toString('hex'); k.call('heme_machine_in', R.chance(0.8) ? `net ${R(2)}\ncable ${R(2)}\nwifi list\n${Array.from({ length: R(40) }, () => `n ${hex(36)} ${R(200)} ${R(4)} ${R(2)} ${R(2)}`).join('\n')}\nwifi ${pick(['joined', 'joining', 'wrong', 'failed', 'idle', 'none'])} ${hex(34)}` : mutate(R, 'wifi list\nn 486f6d65 80 1 0 0\nwifi wrong 486f6d65', 1)); tick() }],
    [1, () => k.call('heme_hub', R.chance(0.7) ? `127.0.0.1:${R(70000)}` : mutate(R, 'hub.example:443', 1))],
    [2, () => { if (!state.secret) joinCircle(); else if (R.chance(0.2)) k.call('heme_join', mutate(R, `http://x:1/#${code(Buffer.from(R.bytes(32)))}`, 0.5)); tick() }],
    [3, () => { if (state.dial || R.chance(0.1)) { const up = R.chance(0.85) ? 1 : 0; k.call('heme_linked', up); state.linked = !!up && !!state.dial } tick() }],
    [10, () => { pump(); member(); pump(); tick() }], [3, () => { strangerFrame(); tick() }],
    [4, () => { if (state.linked) { for (let n = 1 + R(6); n--;) hubCopy(); tick() } }],
    // A member who floods: many long questions in pieces, each new. What waits must stay bounded.
    [1, () => {
      const p = state.peer, them = p && [...p.heard.values()].filter(h => h.dev !== p.dev)
      if (!state.linked || !them?.length) return
      for (let n = 0; n < 300; n++) k.call('heme_link_in', p.seal(p.said({ them: pick(them), id: BigInt(1 + n * 2), kind: pick(['model', 'net', 'hands']), k: 0, total: 5, data: Buffer.alloc(48000, 97) })))
      tick()
    }],
  ]

  let step = 0
  try {
    boot(k)
    if (R.chance(0.1)) k.call('heme_zone', R(2881))
    if (R.chance(0.1)) { round = true; k.call('heme_shape', 1) }
    if (R.chance(0.1)) k.call('heme_join', `http://127.0.0.1:1/#${code(Buffer.from(R.bytes(32)))}`)
    k.call('heme_load', ledger(R), R(2))
    tick()
    for (; step < steps; step++) {
      R.weighted(actions)()
      if (k.memory() > LIMIT) throw new Check(`memory grew to ${k.memory() >> 20} MB`)
      if (k.slowest.ms > 10_000) throw new Check(`${k.slowest.name} took ${(k.slowest.ms / 1000).toFixed(0)} s`)
    }
    reload('at the end')
    // Nobody does anything for an hour, and a body sleeps as long as it is told: memory stays, and rest is not 1 forever.
    const start = k.memory(); let busy = 0, t = 0
    for (let n = 0; n < 1500 && t < 3600_000; n++) {
      const dt = k.call('heme_rest').r; t += dt; tick(dt)
      busy = dt < 20 ? busy + dt : 0
      if (busy > 30_000) throw new Check('idle, it asks to be woken more than fifty times a second for half a minute')
    }
    if (k.memory() - start > 32 << 20) throw new Check(`idle for an hour, memory grew from ${start >> 20} to ${k.memory() >> 20} MB`)
  } catch (err) {
    // The recording is of the kernel that trapped: this one, the other of the circle, or the one that loaded a save.
    if (err instanceof Trap) { const by = err.kernel ?? (err === state.b?.dead ? state.b : k); return fail('trap', (by === k ? '' : 'another kernel: ') + err.message, { step, k: by }) }
    if (err instanceof Check) return fail('check', err.message, { step })
    throw err
  }
  return null
}
class Check extends Error {}
function mutateBytes(R, b) {
  const c = Buffer.from(b)
  return R.weighted([[3, () => { for (let k = 1 + R(4); k--;) if (c.length) c[R(c.length)] ^= 1 << R(8); return c }], [2, () => c.subarray(0, R(c.length + 1))],
    [1, () => Buffer.concat([c, R.bytes(R(200))])], [1, () => { if (c.length > 9) c.writeUInt32LE(R.pick([0, 0xFFFFFFFF, R(70000)]), 1 + R(c.length - 8)); return c }]])()
}

/// Writes a failure down and shrinks it: the same trap, or the same check failing, with fewer calls.
function report(f) {
  fs.mkdirSync(outDir, { recursive: true })
  const name = `${outDir}/seed-${f.seed}`
  fs.writeFileSync(`${name}.jsonl`, toFile(f.k.calls))
  console.log(`FAIL seed ${f.seed} step ${f.step}: ${f.kind}: ${f.why}\n     recorded in ${name}.jsonl`)
  if (f.kind !== 'trap' || process.argv.includes('--no-shrink')) return
  const why = f.why.replace(/^another kernel: /, '')
  const same = c => play(c, { strict: false }).trap?.why === why
  if (!same(f.k.calls)) { console.log('     it does not crash again when played: look for a difference between runs'); return }
  const small = shrink(f.k.calls, same, { budget: 120_000 })
  fs.writeFileSync(`${name}.min.jsonl`, toFile(small))
  console.log(`     shrunk to ${small.length} calls in ${name}.min.jsonl`)
}

if (process.argv[1]?.endsWith('fuzz.mjs')) {
  const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? Number(process.argv[i + 1]) : d }
  const one = arg('--seed', null), minutes = arg('--minutes', 0), steps = arg('--steps', 400)
  const seeds = one !== null ? [one] : minutes ? null : Array.from({ length: arg('--seeds', 60) }, (_, i) => i + 1)
  const until = Date.now() + minutes * 60_000, t0 = Date.now()
  let n = 0, bad = 0
  for (let s = minutes ? Date.now() % 1e6 : 0; seeds ? n < seeds.length : Date.now() < until; s++, n++) {
    const seed = seeds ? seeds[n] : s
    const f = run(seed, { steps })
    if (f) { bad++; report(f) }
    if (!seeds && n % 20 === 0) process.stderr.write(`\r${n} runs, ${bad} failed, ${((Date.now() - t0) / 1000).toFixed(0)} s `)
  }
  if (process.argv.includes('--stats')) for (const [w, c] of Object.entries(seen).sort()) console.log(`  ${String(c).padStart(7)}  ${w}`)
  console.log(`${n} runs of ${steps} steps, ${bad} failed, ${((Date.now() - t0) / 1000).toFixed(0)} s`)
  process.exit(bad ? 1 : 0)
}
