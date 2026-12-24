// Two ways that learned differently act only when they name the same meaning; when they differ, both meanings
// become buttons. Optionally after the tables, which keep everything they understood.
//
//   node lab/understand/agree.mjs results/A.jsonl results/B.jsonl [results/tables.jsonl]
import fs from 'fs'
import path from 'path'
import { judge, tally, ANSWERS, RISKY } from './score.mjs'

const read = f => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))
const best = r => (r.top ?? '').split(', ')[0]?.split(' ')[0] || r.label
const HEME = new Set(['en', 'ar', 'de', 'fr', 'es'])
const pct = (a, n) => `${Math.round(a * 100 / Math.max(1, n))}%`.padStart(4)

export function agree(A, B, tables, safe) {
  const b = new Map(B.map(r => [r.id, r])), t = new Map((tables ?? []).map(r => [r.id, r]))
  return A.map(a => {
    const tr = t.get(a.id)
    if (tr && tr.how !== 'not' && tr.how !== 'trap') return { ...tr, from: 'tables' }
    const x = best(a), y = best(b.get(a.id))
    if (x === y) {
      if (x === 'none') return { ...a, how: 'answer', label: 'none' }
      if (ANSWERS.has(x)) return { ...a, how: 'answer', label: x }
      if (safe && RISKY.has(x)) return { ...a, how: 'ask', label: '', offer: [x] }
      return { ...a, how: 'act', label: x }
    }
    const offer = [x, y].filter(m => m !== 'none')
    return offer.length ? { ...a, how: 'ask', label: '', offer } : { ...a, how: 'not', label: '' }
  })
}

if (process.argv[1]?.endsWith('agree.mjs')) {
  const [fa, fb, ft] = process.argv.slice(2)
  console.log('way'.padEnd(40) + 'set     n  right wrong asked onetap risky  net')
  for (const safe of [false, true]) {
    const rows = agree(read(fa), read(fb), ft ? read(ft) : null, safe)
    for (const [set, keep] of [['all', () => true], ['heme5', r => HEME.has(r.lang)], ['new3', r => !HEME.has(r.lang)]]) {
      const rs = rows.filter(keep), s = tally(rs), tap = rs.filter(r => r.offer && judge(r) === 'asked' && r.offer.includes(r.meant)).length
      console.log(`${ft ? 'tables+' : ''}${path.basename(fa, '.jsonl')}=${path.basename(fb, '.jsonl')}${safe ? ' safe' : ''}`.padEnd(40) + set.padEnd(7) + String(s.n).padStart(4) + '  ' + pct(s.right, s.n) + '  ' + pct(s.wrong, s.n) + '  ' + pct(s.asked, s.n) + '  ' + pct(tap, s.n) + '  ' + String(s.risky).padStart(5) + '  ' + String(s.net).padStart(4))
    }
  }
}
