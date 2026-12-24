// The person's own words teach it, on the device: when Heme asked and the person tapped the right button, or kept
// what it made, that sentence becomes one more example. Nothing is trained and nothing leaves the device: a row is
// added to a list. Each sentence is judged BEFORE it can be learned from. Uses the vectors embed.mjs left in out/ai/cache.
//
//   node lab/understand/learn.mjs egemma2_8
import fs from 'fs'
import path from 'path'
import { allSaid } from './said.mjs'
import { decide } from './decide.mjs'
import { tally, judge } from './score.mjs'
import { rank } from './rank.mjs'

const here = import.meta.dirname, root = path.resolve(here, '../..')
const name = process.argv[2]
const c = JSON.parse(fs.readFileSync(`${root}/out/ai/cache/${name}.json`, 'utf8'))
const vec = new Map(c.test.map(t => [t.id, t.v]))
// One person per language, saying their sentences in a shuffled order.
let seed = 11; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
const out = { static: [], learning: [] }
for (const lang of ['en', 'ar', 'de', 'fr', 'es', 'tr', 'hi', 'id']) {
  const said = allSaid(`${here}/said`).filter(r => r.lang === lang)
  for (let i = said.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [said[i], said[j]] = [said[j], said[i]] }
  const own = []
  said.forEach((r, k) => {
    const v = vec.get(r.id)
    const a = { ...r, ...decide(rank(c.bank, v), c.thresholds) }
    const b = { ...r, ...decide(rank(c.bank.concat(own), v), c.thresholds) }
    // Only the second half counts: by then the person has said something.
    if (k >= said.length / 2) { out.static.push(a); out.learning.push(b) }
    // What the person showed: a tap on the right button, or a deed kept. A wrong deed is undone and teaches nothing.
    const top = rank(c.bank.concat(own), v).slice(0, 2).map(x => x[0])
    if (b.how === 'ask' && top.includes(r.meant) || judge(b) === 'right' && b.how === 'act') own.push({ meant: r.meant, v })
  })
}
for (const k of ['static', 'learning']) { const t = tally(out[k]); console.log(k.padEnd(9), `n ${t.n} right ${Math.round(t.right * 100 / t.n)}% wrong ${Math.round(t.wrong * 100 / t.n)}% asked ${Math.round(t.asked * 100 / t.n)}% net ${t.net}`) }
