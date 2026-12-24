// Scores what each way did with the sentences: right, wrongly done (weighs ten), asked or not done.
//
//   node lab/understand/score.mjs results/tables.jsonl results/ngram.jsonl ...
//
// A result line has the sentence's fields and `how` (act, answer, ask, not, trap) and `label` (what it did when it acted).
import fs from 'fs'
import path from 'path'

// These only answer or show: doing nothing is never wrong for them, and a deed is.
export const ANSWERS = new Set(['none', 'time', 'agenda', 'help', 'past', 'show', 'language', 'calendar'])
// A wrong one of these removes, sends, reaches somebody or rings at a wrong time.
export const RISKY = new Set(['delete', 'share', 'call', 'undo', 'remind', 'list_tick'])
// Deeds that do the same for the person: a reminder in 20 minutes is a timer of 20 minutes.
const ALSO = { timer: ['remind'], remind: ['event', 'timer'], event: ['remind'], counter: ['habit'], habit: ['counter'], quiz: ['flashcards'], world_clock: ['clock'] }
const HEME = new Set(['en', 'ar', 'de', 'fr', 'es'])

export function judge(r) {
  const acted = r.how === 'act'
  if (ANSWERS.has(r.meant)) {
    if (acted) return 'wrong'
    if (r.meant === 'none') return 'right'
    return r.how === 'answer' && (!r.label || r.label === r.meant) ? 'right' : 'asked'
  }
  // "Where do you live?" leads to the weather or the prayer times, and is only a question otherwise.
  if (r.label === 'town') return r.meant === 'weather' || r.meant === 'prayer' ? 'right' : 'asked'
  if (!acted) return 'asked'
  return r.label === r.meant || (ALSO[r.meant] ?? []).includes(r.label) ? 'right' : 'wrong'
}

export function tally(rows) {
  const t = { n: rows.length, right: 0, wrong: 0, asked: 0, risky: 0, noneDone: 0 }
  for (const r of rows) {
    const j = judge(r); t[j]++
    if (j === 'wrong' && (RISKY.has(r.label) || RISKY.has(r.meant))) t.risky++
    if (j === 'wrong' && r.meant === 'none') t.noneDone++
  }
  // Ten for each wrong deed, one for each right, out of 100: what a person feels.
  t.net = Math.round((t.right - 10 * t.wrong) * 100 / Math.max(1, t.n))
  return t
}

const pct = (a, n) => `${Math.round(a * 100 / Math.max(1, n))}%`.padStart(4)

if (process.argv[1]?.endsWith('score.mjs')) {
  const files = process.argv.slice(2)
  console.log('way'.padEnd(26) + 'set     n  right wrong asked risky  net')
  for (const f of files) {
    const rows = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))
    for (const [set, keep] of [['all', () => true], ['heme5', r => HEME.has(r.lang)], ['new3', r => !HEME.has(r.lang)], ['nothing', r => r.meant === 'none']]) {
      const t = tally(rows.filter(keep))
      console.log(path.basename(f, '.jsonl').padEnd(26) + set.padEnd(7) + String(t.n).padStart(4) + '  ' + pct(t.right, t.n) + '  ' + pct(t.wrong, t.n) + '  ' + pct(t.asked, t.n) + '  ' + String(t.risky).padStart(4) + '  ' + String(t.net).padStart(4))
    }
  }
}
