// Way C with a better sense of its own certainty: a small softmax layer over the sentence model's numbers, trained on
// the made-up sentences only. The nearest examples still decide for the person's own words (see learn.mjs);
// this gives probabilities that can be held to a threshold. Uses the vectors embed.mjs left in out/ai/cache.
//
//   node lab/understand/head.mjs egemma2_8 [name]
import fs from 'fs'
import path from 'path'
import { allSaid } from './said.mjs'
import { MEANINGS, decide, choose } from './decide.mjs'

const here = import.meta.dirname, root = path.resolve(here, '../..')
const from = process.argv[2], NAME = process.argv[3] ?? `${from}_head`
const c = JSON.parse(fs.readFileSync(`${root}/out/ai/cache/${from}.json`, 'utf8'))
const D = c.bank[0].v.length, C = MEANINGS.length

function train(bank, epochs = 30) {
  const W = new Float64Array(D * C), b = new Float64Array(C)
  let seed = 3; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
  const data = bank.map(e => [e.v, MEANINGS.indexOf(e.meant)]).filter(x => x[1] >= 0)
  const lr = 0.02, l2 = 1e-5, T = 10  // the vectors are unit length: a temperature spreads them
  for (let e = 0; e < epochs; e++) {
    for (let i = data.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [data[i], data[j]] = [data[j], data[i]] }
    for (const [v, y] of data) {
      const p = probs(W, b, v, T)
      for (let k = 0; k < C; k++) {
        const g = p[k] - (k === y ? 1 : 0)
        b[k] -= lr * g * 0.1
        for (let d = 0; d < D; d++) W[d * C + k] -= lr * (g * v[d] * T + l2 * W[d * C + k])
      }
    }
  }
  return v => { const p = probs(W, b, v, T); return MEANINGS.map((m, k) => [m, p[k]]).sort((x, y) => y[1] - x[1]) }
}
function probs(W, b, v, T) {
  const z = Array.from(b)
  for (let d = 0; d < D; d++) { const x = v[d] * T; for (let k = 0; k < C; k++) z[k] += W[d * C + k] * x }
  const m = Math.max(...z), ex = z.map(q => Math.exp(q - m)), s = ex.reduce((a, q) => a + q, 0)
  return ex.map(q => q / s)
}

const t0 = performance.now(), rank = train(c.bank), secs = (performance.now() - t0) / 1000
const dev = c.dev.map(r => ({ ...r, ranked: rank(r.v) }))
const best = choose(dev, { act: [0.4, 0.5, 0.6, 0.7, 0.8, 0.9], risky: [0.6, 0.7, 0.8, 0.9, 0.95], ask: [0.1, 0.2, 0.3], margin: [0, 0.1, 0.2] })
const vec = new Map(c.test.map(t => [t.id, t.v]))
const rows = allSaid(`${here}/said`).map(r => { const ranked = rank(vec.get(r.id)); return { ...r, ...decide(ranked, best.t), top: ranked.slice(0, 2).map(([a, p]) => `${a} ${p.toFixed(2)}`).join(', ') } })
fs.writeFileSync(`${here}/results/${NAME}.jsonl`, rows.map(r => JSON.stringify(r)).join('\n') + '\n')
const info = { name: NAME, from, thresholds: best.t, devNet: best.net, headBytes: D * C * 4, trainSeconds: +secs.toFixed(1) }
fs.writeFileSync(`${here}/results/${NAME}.info.json`, JSON.stringify(info, null, 1) + '\n')
console.log(info)
