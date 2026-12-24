// The tables first, a model only for what they didn't understand. Two ways for the model's part:
//   acts:    it does the thing when it is sure, as the classifier alone would;
//   safe:    it acts, except that deleting, sharing, calling, undoing, reminding and ticking off are offered as a button;
//   checked: as acts, and a deed of the tables is only done when the model's best guess agrees, else both are buttons;
//   checked-offers: checked, and for the rest the model only offers buttons (the first step: no model ever acts);
//   offers:  it never does anything, it shows its best two meanings as buttons ("A timer?" "A reminder?").
// "one tap" counts the sentences where the right meaning was on a button: one tap away instead of lost.
//
//   node lab/understand/cascade.mjs results/tables.jsonl results/WAY.jsonl ...
import fs from 'fs'
import path from 'path'
import { judge, tally, RISKY } from './score.mjs'

const read = f => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))
const HEME = new Set(['en', 'ar', 'de', 'fr', 'es'])
const pct = (a, n) => `${Math.round(a * 100 / Math.max(1, n))}%`.padStart(4)

export function cascade(tables, way, mode) {
  const by = new Map(way.map(r => [r.id, r]))
  return tables.map(t => {
    const m = by.get(t.id)
    // Checked: a deed of the tables is done only when the model's best guess is the same; else both are buttons.
    if ((mode === 'checked' || mode === 'checked-offers') && t.how === 'act' && m) {
      const top = (m.top ?? '').split(', ')[0].split(' ')[0]
      if (top !== t.label && !(t.label === 'town' && top === 'weather')) return { ...t, how: 'ask', label: '', offer: [t.label, top].filter(x => x && x !== 'none'), from: 'both' }
    }
    // The tables keep whatever they did or asked; the model hears only what they said they didn't understand.
    if (t.how !== 'not' && t.how !== 'trap') return { ...t, from: 'tables' }
    if (!m) return { ...t, from: 'tables' }
    if (mode === 'checked') return { ...m, from: 'model' }
    if (mode === 'acts') return { ...m, from: 'model' }
    // Safe: as acts, but what removes, sends or reaches somebody is only offered, never done on a model's word.
    if (mode === 'safe') return m.how === 'act' && RISKY.has(m.label) ? { ...m, how: 'ask', label: '', offer: [m.label], from: 'model' } : { ...m, from: 'model' }
    // Offers (also after checked-offers): the top two meanings, unless the best is "nothing for Heme".
    const top = (m.top ?? '').split(', ').map(x => x.split(' ')[0]).filter(Boolean)
    if (!top.length || top[0] === 'none' || m.how === 'not') return { ...t, how: 'not', label: '', from: 'model' }
    return { ...t, how: 'ask', label: '', offer: top.slice(0, 2), from: 'model' }
  })
}

if (process.argv[1]?.endsWith('cascade.mjs')) {
  const [tf, ...ways] = process.argv.slice(2), tables = read(tf)
  console.log('way'.padEnd(34) + 'set     n  right wrong asked onetap risky  net')
  for (const wf of ways) for (const mode of ['acts', 'safe', 'offers', 'checked', 'checked-offers']) {
    const rows = cascade(tables, read(wf), mode)
    for (const [set, keep] of [['all', () => true], ['heme5', r => HEME.has(r.lang)], ['new3', r => !HEME.has(r.lang)]]) {
      const rs = rows.filter(keep), t = tally(rs)
      const tap = rs.filter(r => r.offer && judge(r) === 'asked' && r.offer.includes(r.meant)).length
      console.log(`tables+${path.basename(wf, '.jsonl')} ${mode}`.padEnd(34) + set.padEnd(7) + String(t.n).padStart(4) + '  ' + pct(t.right, t.n) + '  ' + pct(t.wrong, t.n) + '  ' + pct(t.asked, t.n) + '  ' + pct(tap, t.n) + '  ' + String(t.risky).padStart(5) + '  ' + String(t.net).padStart(4))
    }
  }
}
