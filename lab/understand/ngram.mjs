// Way B: a classifier of a few megabytes, letters in groups of one to four, trained on made-up sentences only.
// It needs no runtime: adding up integer weights can be done in the kernel itself, the same on every machine.
//
//   node lab/understand/ngram.mjs [--langs en,ar,de,fr,es] [--name ngram5]
import fs from 'fs'
import { allSaid, readSaid } from './said.mjs'
import { MEANINGS, decide, choose } from './decide.mjs'

const here = import.meta.dirname
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d }
const LANGS = arg('--langs', 'en,ar,de,fr,es').split(',')
const NAME = arg('--name', 'ngram')
const BITS = 16, B = 1 << BITS, C = MEANINGS.length

/// The same letters however they were typed: no case, no accents, one alef, digits as one sign.
export function norm(s) {
  return s.toLowerCase().normalize('NFKD')
    .replace(/[\u0300-\u036f\u064b-\u0652\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ı/g, 'i')
    .replace(/[\u0660-\u0669]/g, c => String(c.charCodeAt(0) - 0x660)).replace(/[\u06f0-\u06f9]/g, c => String(c.charCodeAt(0) - 0x6f0))
    .replace(/\d+([.,]\d+)?/g, '0').replace(/[^\p{L}\p{M}0 ]+/gu, ' ').replace(/\s+/g, ' ').trim()
}

function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) } return (h >>> 0) & (B - 1) }

export function features(s) {
  const out = new Map(), words = norm(s).split(' ').filter(Boolean)
  const add = f => { const k = hash(f); out.set(k, (out.get(k) ?? 0) + 1) }
  for (const w of words) {
    add('w' + w)
    const g = [...` ${w} `]
    for (let n = 2; n <= 4; n++) for (let i = 0; i + n <= g.length; i++) add(g.slice(i, i + n).join(''))
  }
  for (let i = 0; i + 1 < words.length; i++) add('b' + words[i] + ' ' + words[i + 1])
  const norm2 = Math.sqrt([...out.values()].reduce((a, v) => a + v * v, 0)) || 1
  return [...out].map(([k, v]) => [k, v / norm2])
}

// Slips a person makes: a letter missing, two swapped, one twice, a word left out.
function slip(s, rnd) {
  const w = s.split(' ')
  const o = w.map(x => {
    if (x.length < 4 || rnd() > 0.25) return x
    const a = [...x], i = 1 + Math.floor(rnd() * (a.length - 2)), k = rnd()
    if (k < 0.4) a.splice(i, 1); else if (k < 0.7) [a[i], a[i + 1]] = [a[i + 1] ?? a[i], a[i]]; else a.splice(i, 0, a[i])
    return a.join('')
  })
  if (o.length > 3 && rnd() < 0.2) o.splice(Math.floor(rnd() * o.length), 1)
  return o.join(' ')
}

export function train(rows, epochs = 20) {
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
  const data = []
  for (const r of rows) { const y = MEANINGS.indexOf(r.meant); if (y < 0) continue; data.push([features(r.sentence), y]); for (let k = 0; k < 2; k++) data.push([features(slip(r.sentence, rnd)), y]) }
  const W = new Float32Array(B * C), G = new Float32Array(B * C).fill(1e-6), bias = new Float32Array(C)
  const lr = 0.4, l2 = 1e-6
  for (let e = 0; e < epochs; e++) {
    for (let i = data.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [data[i], data[j]] = [data[j], data[i]] }
    for (const [x, y] of data) {
      const z = scores(W, bias, x), m = Math.max(...z), ex = z.map(v => Math.exp(v - m)), sum = ex.reduce((a, b) => a + b, 0)
      for (let c = 0; c < C; c++) {
        const g = ex[c] / sum - (c === y ? 1 : 0)
        if (Math.abs(g) < 1e-4) continue
        bias[c] -= lr * 0.1 * g
        for (const [k, v] of x) { const at = k * C + c, gr = g * v + l2 * W[at]; G[at] += gr * gr; W[at] -= lr * gr / Math.sqrt(G[at]) }
      }
    }
  }
  return { W, bias }
}

function scores(W, bias, x) { const z = Array.from(bias); for (const [k, v] of x) for (let c = 0; c < C; c++) z[c] += W[k * C + c] * v; return z }

/// Weights as bytes, as a device would carry them; the answer is read from these, not from the floats.
export function quantize({ W, bias }) {
  let most = 0; for (const v of W) most = Math.max(most, Math.abs(v))
  const scale = 127 / most, q = new Int8Array(W.length)
  for (let i = 0; i < W.length; i++) q[i] = Math.round(W[i] * scale)
  return { q, scale, bias }
}

export function rank(m, s) {
  const x = features(s), z = Array.from(m.bias)
  for (const [k, v] of x) for (let c = 0; c < C; c++) z[c] += m.q[k * C + c] / m.scale * v
  const mx = Math.max(...z), ex = z.map(v => Math.exp(v - mx)), sum = ex.reduce((a, b) => a + b, 0)
  return MEANINGS.map((name, c) => [name, ex[c] / sum]).sort((a, b) => b[1] - a[1])
}

if (process.argv[1]?.endsWith('ngram.mjs')) {
  const MORE = process.argv.includes('--more')
  const rowsOf = f => fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(x => x && !x.startsWith('#')).map(x => { const [meant, sentence] = x.split('\t'); return { meant, sentence } }) : []
  const seeds = LANGS.flatMap(l => rowsOf(`${here}/seeds/${l}.tsv`).concat(MORE ? rowsOf(`${here}/more/${l}.tsv`) : []))
  const t0 = performance.now(), m = quantize(train(seeds))
  const trainS = (performance.now() - t0) / 1000
  const used = new Set(); for (let k = 0; k < B; k++) for (let c = 0; c < C; c++) if (m.q[k * C + c]) { used.add(k); break }
  const dev = readSaid(`${here}/said_dev/tests.tsv`).map(r => ({ ...r, ranked: rank(m, r.sentence) }))
  const best = choose(dev, { act: [0.3, 0.4, 0.5, 0.6, 0.7, 0.8], risky: [0.5, 0.6, 0.7, 0.8, 0.9, 0.95], ask: [0.1, 0.15, 0.2, 0.3], margin: [0, 0.1, 0.2] })
  const test = allSaid(`${here}/said`)
  const t1 = performance.now()
  const rows = test.map(r => { const ranked = rank(m, r.sentence); return { ...r, ...decide(ranked, best.t), top: ranked.slice(0, 2).map(([a, p]) => `${a} ${p.toFixed(2)}`).join(', ') } })
  const ms = (performance.now() - t1) / test.length
  fs.mkdirSync(`${here}/results`, { recursive: true })
  fs.writeFileSync(`${here}/results/${NAME}.jsonl`, rows.map(r => JSON.stringify(r)).join('\n') + '\n')
  const info = { name: NAME, langs: LANGS, seeds: seeds.length, thresholds: best.t, devNet: best.net, bytes: B * C, usedBuckets: used.size, sparseBytes: used.size * (C + 4), msPerSentence: +ms.toFixed(3), trainSeconds: +trainS.toFixed(1) }
  fs.writeFileSync(`${here}/results/${NAME}.info.json`, JSON.stringify(info, null, 1) + '\n')
  console.log(info)
}
