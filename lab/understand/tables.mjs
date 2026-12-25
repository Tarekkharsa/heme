// Today's tables: every sentence goes to the built kernel (out/heme.wasm) on a phone, without any model, and
// what Heme did is read back from what it said and what it stored. Writes results/tables.jsonl.
//
//   node lab/understand/tables.mjs [said/*.tsv ...]
//
// Each sentence starts from the same desk: a shopping list with milk, a clock, a timer, football on Tuesdays.
import fs from 'fs'
import path from 'path'
import { person } from '../../tools/person.mjs'
import { readSaid } from './said.mjs'

const here = import.meta.dirname
export const phone = { cols: 53, rows: 52, body: 'browser', powers: 2 | 2048 | 8192 | 16384 }
const weather = () => '{"current":{"temperature_2m":12,"weather_code":3},"daily":{"time":[],"temperature_2m_max":[],"temperature_2m_min":[],"weather_code":[]}}'

// What a widget's kind means here. Kinds come from the line `widget KIND` of what Heme stored.
const KIND = {
  timer: 'timer', reminder: 'remind', clock: 'clock', worldclock: 'world_clock', weather: 'weather', list: 'list_new', shopping: 'list_new',
  notes: 'note', note: 'note', countdown: 'countdown', days: 'countdown', counter: 'counter', habits: 'habit', habit: 'habit', calendar: 'event',
  convert: 'convert', money: 'convert', currency: 'convert', units: 'convert', split: 'split', costs: 'split', calculator: 'calculator',
  stopwatch: 'stopwatch', breathe: 'breathing', breathing: 'breathing', dice: 'dice', pick: 'dice', news: 'news', cards: 'flashcards',
  flashcards: 'flashcards', prayer: 'prayer', prayers: 'prayer', prices: 'price_list', table: 'price_list', timetable: 'timetable',
  essay: 'write', writer: 'write', document: 'write', snake: 'game', game: 'game', world: 'world_clock', picker: 'dice', price: 'price_list', converter: 'convert', to: 'list_new', todo: 'list_new', medicine: 'remind', birthdays: 'event', mood: 'habit', routine: 'habit',
}

export async function desk(more = {}) {
  const p = await person({ ...phone, web: weather, ...more })
  for (const s of ['a shopping list with milk', 'a clock', 'a timer for 10 minutes', 'football practice for Tom every tuesday at 5pm']) {
    p.say(s); p.wait(300)
    if (/not kept yet/.test(p.parts())) { p.say('keep'); p.wait(300) }
    p.press(/^English$/) || p.press(/English/)
  }
  return p.save()
}

// Heme's own words in all five languages, from the kernel's tables, as patterns: "{name} is deleted." and its four translations.
const WORDS = {}
for (const f of fs.readdirSync(`${here}/../../core`).filter(f => /words.*\.blood$/.test(f)))
  for (const l of fs.readFileSync(`${here}/../../core/${f}`, 'utf8').split('\n')) {
    const m = /^"?(?:const \w+: str = ")?([a-z][\w.]*)\|(.+?)"?$/.exec(l); if (!m) continue
    const re = m[2].replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\\?\{\w+\\?\}/g, '.*?').replace(/\s+/g, '\\s*')
    ;(WORDS[m[1]] ??= []).push(re)
  }
const said_is = (key, s, whole = false) => (WORDS[key] ?? []).some(re => new RegExp(whole ? re + '$' : re).test(s))
// "Uhr" and "Horloge" are the clock: the names of things on the screen, back to their kind.
const brought = s => {
  for (const f of ['words_day', 'words_de', 'words_fr', 'words_es', 'words']) {
    const file = `${here}/../../core/${f}.blood`; if (!fs.existsSync(file)) continue
    for (const l of fs.readFileSync(file, 'utf8').split('\n')) { const m = /^kind\.(clock|timer|shopping|calendar|world-clock)\|(.+?)"?$/.exec(l); if (m && s.includes(m[2])) return m[1].replace('-', '_') }
  }
  return (/(Clock|Timer|Shopping|Calendar)/.exec(s)?.[1] ?? '').toLowerCase()
}
const said = p => p.parts().split('\n').filter(l => l.startsWith('said\t')).map(l => l.slice(5)).join(' / ')
const heads = p => p.parts().split('\n').filter(l => l.startsWith('head\t')).map(l => l.split('\t').pop())
const text = b => new TextDecoder().decode(b)
const counts = t => { const c = {}; for (const m of t.matchAll(/(widgets|state|glass|system|private)\/([\w\-]+?)(?=[^\w\-]|$)/g)) c[m[0]] = (c[m[0]] ?? 0) + 1; return c }

/// What Heme did with one sentence.
/// `more` goes to the person: other powers, a helper for jobs.
export async function outcome(base, sentence, more = {}) {
  const p = await person({ ...phone, web: weather, saved: base, ...more })
  const before = counts(text(base)), had = heads(p)
  p.say(sentence); p.wait(500)
  const words = said(p), shown = heads(p), parts = p.parts()
  let label = '', how = ''
  const draft = shown.find(h => said_is('draft.new', h)) ?? (/ is ready\.|Keep it, change it or drop it/.test(words) ? 'draft' : undefined)
  if (draft) { p.say('keep'); p.wait(300) }
  const after = text(p.save()), now = counts(after)
  const changed = Object.keys(now).filter(k => now[k] !== before[k])
  const fresh = changed.filter(k => k.startsWith('widgets/') && !before[k])
  const has = key => said_is(key, words)
  // Undo says what it took back since the study began: "Calendar is gone again."
  if (has('plain.undone') || ['made', 'removed', 'added', 'took', 'took.day', 'changed', 'touched'].some(k => said_is(`undo.${k}`, words, true))) { label = 'undo'; how = 'act' }
  else if (has('print.alone') || has('print.there')) { how = 'not' }
  else if (fresh.length) {
    const at = after.lastIndexOf(fresh[0]), m = /widget (\w+)/.exec(after.slice(at))
    const kind = m ? m[1] : fresh[0].slice(8)
    label = KIND[kind] ?? KIND[kind.replace(/\d+$/, '')] ?? `made:${kind}`; how = 'act'
  }
  else if (draft) { const k = draft.replace(/ .*/, '').toLowerCase(); label = KIND[k] ?? 'made:' + draft; how = 'act' }
  // The same thing is there already, or its timer runs: it is brought, not made twice.
  else if (has('share.have') || has('timer.runs')) { label = KIND[brought(words)] ?? 'made:' + words; how = 'act' }
  else if (has('said.added')) { label = 'list_add'; how = 'act' }
  else if (has('list.ticked') || has('list.ticked.already')) { label = 'list_tick'; how = 'act' }
  else if (has('plain.deleted')) { label = 'delete'; how = 'act' }
  else if (has('plain.away')) { label = 'hide'; how = 'act' }
  else if (has('cal.added')) { label = 'event'; how = 'act' }
  else if (/Reminds you/.test(words)) { label = 'remind'; how = 'act' }
  else if (has('did.text.large') || has('did.text.largest')) { label = 'larger'; how = 'act' }
  else if (has('did.text.normal') || has('did.text.small')) { label = 'smaller'; how = 'act' }
  else if (has('did.light.dark')) { label = 'dark'; how = 'act' }
  else if (has('did.light.light') || has('did.light.auto')) { label = 'light'; how = 'act' }
  else if (has('place.ask')) { label = 'town'; how = 'ask' }
  else if (changed.some(k => k.startsWith('state/shopping'))) { label = 'list_add'; how = 'act' }
  else if (changed.some(k => k.startsWith('state/calendar'))) { label = 'event'; how = 'act' }
  else if (changed.some(k => k.startsWith('widgets/') || k.startsWith('state/'))) { label = 'changed:' + changed.filter(k => k.startsWith('widgets/') || k.startsWith('state/')).join(','); how = 'act' }
  else if (p.opened.length) { label = 'open:' + p.opened[0]; how = 'act' }
  else if (has('cannot.near') || has('cannot.none') || has('cannot.know') || words.replace(/^[^/]*(بالعربية|English)[^/]*(\/|$)/, '').trim() === '') { how = 'not' }
  else if (/[?؟]/.test(words) && /\nbutton/.test(parts)) { how = 'ask' }
  else { how = 'answer' }
  return { how, label, said: words.slice(0, 300) }
}

if (process.argv[1]?.endsWith('tables.mjs')) {
  const files = process.argv.slice(2).length ? process.argv.slice(2) : fs.readdirSync(`${here}/said`).filter(f => f.endsWith('.tsv')).map(f => `${here}/said/${f}`)
  const base = await desk()
  fs.mkdirSync(`${here}/results`, { recursive: true })
  const out = fs.createWriteStream(`${here}/results/tables.jsonl`)
  let n = 0; const t0 = performance.now()
  for (const f of files) for (const s of readSaid(f)) {
    const t = performance.now()
    let o
    try { o = await outcome(base, s.sentence) } catch (e) { o = { how: 'trap', label: '', said: String(e).slice(0, 200) }; console.log('TRAP', s.id, s.sentence) }
    out.write(JSON.stringify({ ...s, ...o, ms: Math.round(performance.now() - t) }) + '\n'); n++
  }
  out.end()
  console.log(`${n} sentences in ${((performance.now() - t0) / 1000).toFixed(0)} s`)
}
