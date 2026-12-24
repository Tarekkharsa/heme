// The table of numbers in README.md, written again from results/: node lab/understand/summary.mjs > lab/understand/results/summary.md
import fs from 'fs'
import { tally, judge } from './score.mjs'
import { cascade } from './cascade.mjs'
import { agree } from './agree.mjs'
const R = `${import.meta.dirname}/results`
const read = n => fs.readFileSync(`${R}/${n}.jsonl`, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))
const HEME = new Set(['en', 'ar', 'de', 'fr', 'es'])
const tables = read('tables')
const WAYS = [
  ['Today\'s tables (kernel)', tables],
  ['A: n-gram, 8 languages (in kernel)', read('ngram_8')],
  ['B: e5-small + head', read('e5_8_head')],
  ['B: EmbeddingGemma 2 + head', read('egemma2_8_head')],
  ['C: Qwen3.5-0.8B + grammar', read('llm_qwen35_08b')],
  ['C: Gemma 4 E2B + grammar', read('llm_gemma4_e2b')],
  ['Tables checked by n-gram, n-gram only offers', cascade(tables, read('ngram_8'), 'checked-offers')],
  ['Tables checked by e5-small + head', cascade(tables, read('e5_8_head'), 'checked')],
  ['Tables checked by EmbeddingGemma 2 + head', cascade(tables, read('egemma2_8_head'), 'checked')],
  ['Gemma 4 E2B = EmbeddingGemma 2 + head', agree(read('llm_gemma4_e2b'), read('egemma2_8_head'))],
  ['Gemma 4 E2B = EmbeddingGemma 2 + head, safe', agree(read('llm_gemma4_e2b'), read('egemma2_8_head'), null, true)],
]
const pct = (a, n) => `${Math.round(a * 1000 / n) / 10}`
console.log('| way | right % | wrongly done % | asked % | right on a button % | risky wrong | net | new 3 languages: right / wrong % |')
console.log('|---|---|---|---|---|---|---|---|')
for (const [name, rows] of WAYS) {
  const t = tally(rows), n3 = tally(rows.filter(r => !HEME.has(r.lang)))
  const tap = rows.filter(r => r.offer && judge(r) === 'asked' && r.offer.includes(r.meant)).length
  console.log(`| ${name} | ${pct(t.right, t.n)} | ${pct(t.wrong, t.n)} | ${pct(t.asked, t.n)} | ${pct(tap, t.n)} | ${t.risky} | ${t.net} | ${pct(n3.right, n3.n)} / ${pct(n3.wrong, n3.n)} |`)
}
