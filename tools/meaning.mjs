// Writes core/sense_tables.blood: the small n-gram the kernel uses to check what its tables would do, and the head
// that turns a sentence vector of e5-small (the `meaning` job of a body) into Heme's meanings. core/sense.blood reads them.
//
//   node tools/meaning.mjs                 # trains both and writes the table
//   node tools/meaning.mjs --try           # how the n-gram does on the tuned part of the study's sentences, nothing written
//   node tools/meaning.mjs --vectors DIR   # also reads e5-small's vectors of the seeds from DIR (made by tools/meaning_e5.mjs)
//
// Nothing here is trained on the study's 669 sentences. The n-gram learns from the made-up sentences of the study
// (lab/understand/seeds, lab/understand/more) and Heme's own test sentences; `--try` looks only at the tuned two thirds
// (tools/understand_test.mjs, `held`). The arithmetic of `rank` is the kernel's, integer for integer, so what this
// file says the kernel does, it does: core/sense_tests.blood checks a few sentences against numbers written here.
import fs from 'fs'
import path from 'path'
import { execFileSync } from 'child_process'

const root = path.resolve(import.meta.dirname, '..'), lab = `${root}/lab/understand`

/// Heme's meanings, in the order of the tables. The study's 45 (lab/understand/decide.mjs).
export const MEANINGS = ['timer', 'remind', 'event', 'agenda', 'calendar', 'time', 'clock', 'world_clock', 'weather', 'list_new', 'list_add',
  'list_tick', 'note', 'countdown', 'counter', 'habit', 'convert', 'split', 'calculator', 'stopwatch', 'breathing', 'dice', 'news', 'flashcards',
  'quiz', 'prayer', 'price_list', 'timetable', 'write', 'game', 'print', 'larger', 'smaller', 'dark', 'light', 'undo', 'delete', 'hide', 'show',
  'share', 'call', 'help', 'past', 'language', 'none']
const C = MEANINGS.length

// The same letters however they were typed. Each code point becomes one code point, nothing, or a space.
const LATIN = {}
for (let c = 0xc0; c < 0x250; c++) {
  const ch = String.fromCodePoint(c), base = ch.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  if (base.length === 1 && base !== ch.toLowerCase() || base.length === 1 && /[a-z]/.test(base)) LATIN[c] = base.codePointAt(0)
}
Object.assign(LATIN, { 0xdf: 0x73, 0xe6: 0x61, 0xc6: 0x61, 0x153: 0x6f, 0x152: 0x6f, 0xf8: 0x6f, 0xd8: 0x6f, 0x111: 0x64, 0x110: 0x64, 0x142: 0x6c, 0x141: 0x6c, 0x131: 0x69, 0x130: 0x69, 0xd7: 0x20, 0xf7: 0x20 })
const NUKTA = { 0x958: 0x915, 0x959: 0x916, 0x95a: 0x917, 0x95b: 0x91c, 0x95c: 0x921, 0x95d: 0x922, 0x95e: 0x92b, 0x95f: 0x92f }
/// One code point folded: -1 drops it, 32 is a space, 48 ('0') any digit.
export function foldChar(c) {
  if (c >= 0x41 && c <= 0x5a) return c + 32
  if (c >= 0x61 && c <= 0x7a) return c
  if (c >= 0x30 && c <= 0x39 || c >= 0x660 && c <= 0x669 || c >= 0x6f0 && c <= 0x6f9 || c >= 0x966 && c <= 0x96f) return 48
  if (c < 0xc0) return 32
  if (c < 0x250) return LATIN[c] ?? c
  if (c >= 0x300 && c <= 0x36f || c >= 0x64b && c <= 0x65f || c === 0x670 || c === 0x640 || c === 0x93c) return -1
  if (c === 0x622 || c === 0x623 || c === 0x625 || c === 0x671) return 0x627
  if (c === 0x649) return 0x64a
  if (c === 0x629) return 0x647
  if (NUKTA[c]) return NUKTA[c]
  if (c === 0x60c || c === 0x61b || c === 0x61f || c >= 0x66a && c <= 0x66d || c === 0x6d4 || c === 0x964 || c === 0x965) return 32
  if (c >= 0x2000 && c <= 0x2bff || c >= 0x3000 && c <= 0x303f || c >= 0xfe30 && c <= 0xfe4f || c >= 0xff00 && c <= 0xff0f || c >= 0x1f000) return 32
  return c
}
/// The words of a sentence, folded: lists of code points. A run of digits is one '0'. At most 40 words of 24.
export function words(s) {
  const out = []; let w = [], n = 0
  for (const ch of s) {
    if (++n > 400) break
    const f = foldChar(ch.codePointAt(0))
    if (f === -1) continue
    if (f === 32) { if (w.length) out.push(w); w = []; continue }
    if (f === 48 && w.length && w[w.length - 1] === 48) continue
    if (w.length < 24) w.push(f)
  }
  if (w.length) out.push(w)
  return out.slice(0, 40)
}

const fnv = (h, c) => Math.imul(h ^ c, 16777619) >>> 0
const START = 2166136261
/// Buckets and how often each was hit: the word, its letters in twos to fours with a space at each end, and two words.
export function features(s, bits) {
  const mask = (1 << bits) - 1, out = new Map(), add = h => { const k = h & mask; out.set(k, (out.get(k) ?? 0) + 1) }
  const ws = words(s)
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i]
    add(w.reduce(fnv, fnv(START, 1)))
    const g = [32, ...w, 32]
    for (let n = 2; n <= 4; n++) for (let a = 0; a + n <= g.length; a++) { let h = fnv(START, 3); for (let k = a; k < a + n; k++) h = fnv(h, g[k]); add(h) }
    if (i + 1 < ws.length) { let h = fnv(START, 2); for (const c of w) h = fnv(h, c); h = fnv(h, 32); for (const c of ws[i + 1]) h = fnv(h, c); add(h) }
  }
  return out
}

export const isqrt = n => { if (n < 2) return n; let x = Math.floor(Math.sqrt(n)); while (x * x > n) x--; while ((x + 1) * (x + 1) <= n) x++; return x }
/// e^(-i/16) times 65536, until it is 0.
export const EXP = []
for (let i = 0; ; i++) { const v = Math.round(65536 * Math.exp(-i / 16)); if (!v) break; EXP.push(v) }
/// Logits in sixteenths of a nat to per mille, best first: [[meaning, per mille], ...].
export function softmax(L) {
  const top = Math.max(...L), e = L.map(l => top - l < EXP.length ? EXP[top - l] : 0), sum = e.reduce((a, b) => a + b, 0)
  return MEANINGS.map((m, c) => [m, Math.floor(e[c] * 1000 / sum)]).sort((a, b) => b[1] - a[1] || MEANINGS.indexOf(a[0]) - MEANINGS.indexOf(b[0]))
}

// Slips a person makes: a letter missing, two swapped, one twice, a word left out. As in lab/understand/ngram.mjs.
function slip(s, rnd) {
  const o = s.split(' ').map(x => {
    if (x.length < 4 || rnd() > 0.25) return x
    const a = [...x], i = 1 + Math.floor(rnd() * (a.length - 2)), k = rnd()
    if (k < 0.4) a.splice(i, 1); else if (k < 0.7) [a[i], a[i + 1]] = [a[i + 1] ?? a[i], a[i]]; else a.splice(i, 0, a[i])
    return a.join('')
  })
  if (o.length > 3 && rnd() < 0.2) o.splice(Math.floor(rnd() * o.length), 1)
  return o.join(' ')
}

/// The n-gram: a softmax layer over hashed features, trained in floats, then kept as bytes and pruned to `most` weights.
export function trainNgram(rows, { bits = 13, most = 24000, epochs = 20, slips = 2, tune = 8 } = {}) {
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
  const B = 1 << bits, data = []
  const vec = s => { const f = features(s, bits); const n = Math.sqrt([...f.values()].reduce((a, v) => a + v * v, 0)) || 1; return [...f].map(([k, v]) => [k, v / n]) }
  for (const r of rows) { const y = MEANINGS.indexOf(r.meant); if (y < 0) continue; data.push([vec(r.sentence), y]); for (let k = 0; k < slips; k++) data.push([vec(slip(r.sentence, rnd)), y]) }
  const W = new Float64Array(B * C), G = new Float64Array(B * C).fill(1e-6), bias = new Float64Array(C), lr = 0.4, l2 = 1e-6
  for (let e = 0; e < epochs; e++) {
    for (let i = data.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [data[i], data[j]] = [data[j], data[i]] }
    for (const [x, y] of data) {
      const z = Array.from(bias); for (const [k, v] of x) for (let c = 0; c < C; c++) z[c] += W[k * C + c] * v
      const m = Math.max(...z), ex = z.map(v => Math.exp(v - m)), sum = ex.reduce((a, b) => a + b, 0)
      for (let c = 0; c < C; c++) {
        const g = ex[c] / sum - (c === y ? 1 : 0)
        if (Math.abs(g) < 1e-4) continue
        bias[c] -= lr * 0.1 * g
        for (const [k, v] of x) { const at = k * C + c, gr = g * v + l2 * W[at]; G[at] += gr * gr; W[at] -= lr * gr / Math.sqrt(G[at]) }
      }
    }
  }
  // Only the largest weights stay, and those learn again for a while without the others.
  const all = []; for (let i = 0; i < W.length; i++) if (W[i]) all.push(i)
  all.sort((a, b) => Math.abs(W[b]) - Math.abs(W[a]) || a - b)
  const keep = all.slice(0, most).sort((a, b) => a - b), mine = Array.from({ length: B }, () => [])
  for (const i of keep) mine[Math.floor(i / C)].push(i % C)
  for (let e = 0; e < tune; e++) {
    for (let i = data.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [data[i], data[j]] = [data[j], data[i]] }
    for (const [x, y] of data) {
      const z = Array.from(bias); for (const [k, v] of x) for (const c of mine[k]) z[c] += W[k * C + c] * v
      const m = Math.max(...z), ex = z.map(v => Math.exp(v - m)), sum = ex.reduce((a, b) => a + b, 0), g = ex.map((v, c) => v / sum - (c === y ? 1 : 0))
      for (let c = 0; c < C; c++) bias[c] -= lr * 0.1 * g[c]
      for (const [k, v] of x) for (const c of mine[k]) { if (Math.abs(g[c]) < 1e-4) continue; const at = k * C + c, gr = g[c] * v + l2 * W[at]; G[at] += gr * gr; W[at] -= lr * gr / Math.sqrt(G[at]) }
    }
  }
  // Bytes, scaled so that the 1000th largest is near the top of a byte.
  const order = keep.slice().sort((a, b) => Math.abs(W[b]) - Math.abs(W[a]))
  const big = Math.abs(W[order[Math.min(order.length - 1, 1000)]] ?? 1), scale = 120 / big, q = i => Math.round(Math.max(-127, Math.min(127, W[i] * scale)))
  const start = new Array(B + 1).fill(0), cls = [], w = []
  for (const i of keep) { if (!q(i)) continue; start[Math.floor(i / C) + 1]++; cls.push(i % C); w.push(q(i)) }
  for (let b = 0; b < B; b++) start[b + 1] += start[b]
  return { bits, start, cls, w, bias: Array.from(bias, b => Math.round(16 * b)), k: Math.round(16 * 256 / scale) }
}

/// What the kernel computes for a sentence: per mille for each meaning, best first.
export function rankNgram(m, s) {
  const f = features(s, m.bits); let ss = 0
  for (const v of f.values()) ss += v * v
  const nrm = Math.max(1, isqrt(ss * 65536)), acc = new Array(C).fill(0)
  for (const [b, v] of f) for (let k = m.start[b]; k < m.start[b + 1]; k++) acc[m.cls[k]] += v * m.w[k]
  return softmax(acc.map((a, c) => m.bias[c] + Math.trunc(a * m.k / nrm)))
}

/// The head: e5-small's vector of a sentence, 384 numbers from -127 to 127, to Heme's meanings.
export const DIMS = 384
/// A vector of floats as a body sends it: each number times 400, as a whole number between -127 and 127.
export const quantVec = v => Array.from(v, x => Math.max(-127, Math.min(127, Math.round(x * 400))))
export function trainHead(rows, { epochs = 60 } = {}) {
  let seed = 11; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
  const data = rows.map(r => [r.vec.map(x => x / 127), MEANINGS.indexOf(r.meant)]).filter(r => r[1] >= 0)
  const W = new Float64Array(C * DIMS), bias = new Float64Array(C), lr = 0.05, l2 = 1e-4
  for (let e = 0; e < epochs; e++) {
    for (let i = data.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [data[i], data[j]] = [data[j], data[i]] }
    for (const [x, y] of data) {
      const z = Array.from(bias, (b, c) => { let s = b; for (let i = 0; i < DIMS; i++) s += W[c * DIMS + i] * x[i]; return s })
      const m = Math.max(...z), ex = z.map(v => Math.exp(v - m)), sum = ex.reduce((a, b) => a + b, 0)
      for (let c = 0; c < C; c++) {
        const g = ex[c] / sum - (c === y ? 1 : 0)
        bias[c] -= lr * g
        for (let i = 0; i < DIMS; i++) W[c * DIMS + i] -= lr * (g * x[i] + l2 * W[c * DIMS + i])
      }
    }
  }
  let most = 0; for (const v of W) most = Math.max(most, Math.abs(v))
  const scale = 127 / most
  // A logit in sixteenths: 16 * sum(W * x / 127) = sum(q * x) * 16 / (127 * scale).
  return { w: Array.from(W, v => Math.round(v * scale)), bias: Array.from(bias, b => Math.round(16 * b)), div: Math.round(127 * scale * 256 / 16) }
}
/// What the kernel computes for a vector a body sent.
export function rankHead(h, x) {
  const L = []
  for (let c = 0; c < C; c++) { let s = 0; for (let i = 0; i < DIMS; i++) s += h.w[c * DIMS + i] * x[i]; L.push(h.bias[c] + Math.trunc(s * 256 / h.div)) }
  return softmax(L)
}

export const readRows = f => fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(x => x && !x.startsWith('#')).map(x => { const [meant, sentence] = x.split('\t'); return { meant, sentence } }) : []
const LANGS = ['en', 'ar', 'de', 'fr', 'es', 'tr', 'hi', 'id']
// Heme's own everyday sentences (tools/said.py) with a thing put in for the star, and the names of kinds of things
// (tools/words.py), so that the n-gram knows the tables' own ways of saying a thing. Columns: en, ar, de, fr, es.
const SAID_MEANS = { where: 'show', show: 'show', away: 'hide', delete: 'delete', add: 'list_add', put: 'list_add', share: 'share', call: 'call', help: 'help',
  undo: 'undo', past: 'past', print: 'print', 'print.this': 'print', 'list.tick': 'list_tick', 'list.tick.on': 'list_tick', 'list.need': 'list_add', 'time.now': 'time' }
const THINGS = [['the clock', 'the shopping list'], ['الساعة', 'قائمة التسوق'], ['die Uhr', 'die Einkaufsliste'], ["l'horloge", 'la liste de courses'], ['el reloj', 'la lista de la compra']]
const ITEMS = [['milk', 'the list'], ['حليب', 'القائمة'], ['Milch', 'die Liste'], ['du lait', 'la liste'], ['leche', 'la lista']]
const PEOPLE = ['Sara', 'سارة', 'Sara', 'Sara', 'Sara']
const KIND_MEANS = { reminder: 'remind', clock: 'clock', weather: 'weather', timer: 'timer', shopping: 'list_new', counter: 'counter', countdown: 'countdown', breathe: 'breathing',
  'world-clock': 'world_clock', calendar: 'calendar', notes: 'note', 'to-do': 'list_new', calculator: 'calculator', stopwatch: 'stopwatch', currency: 'convert', converter: 'convert',
  split: 'split', dice: 'dice', habits: 'habit', snake: 'game', news: 'news', headlines: 'news' }
function heme_rows() {
  const py = `import json,re,sys\nsrc=open(sys.argv[1]).read();i=src.index('ROWS = [');ns={};exec(src[i:src.index('\\n]\\n',i)+3],ns);print(json.dumps(ns['ROWS']))`
  const said = JSON.parse(execFileSync('python3', ['-c', py, `${root}/tools/said.py`], { encoding: 'utf8' }))
  const out = []
  for (const [key, ...cols] of said) {
    const meant = SAID_MEANS[key]; if (!meant) continue
    cols.forEach((col, l) => col.split('|').slice(0, 12).forEach((way, k) => {
      const stars = (way.match(/\*/g) ?? []).length
      const fill = meant === 'list_add' || meant === 'list_tick' ? ITEMS[l] : meant === 'share' || meant === 'call' ? [THINGS[l][k % 2], PEOPLE[l]] : [THINGS[l][k % 2]]
      if (meant === 'call' && stars === 1) fill[0] = PEOPLE[l]
      let n = 0; out.push({ meant, sentence: way.replace(/\*/g, () => fill[n++] ?? fill[0]) })
    }))
  }
  for (const l of fs.readFileSync(`${root}/tools/words.py`, 'utf8').split('\n')) {
    const m = /^\s*\("kind\.([\w-]+)", (.*)\),\s*$/.exec(l); if (!m || !KIND_MEANS[m[1]]) continue
    for (const name of JSON.parse(`[${m[2]}]`)) out.push({ meant: KIND_MEANS[m[1]], sentence: name })
  }
  return out
}
/// What the n-gram learns from: the made-up sentences, Heme's own tables, and the sentences of Heme's own tests (lab/understand/said_dev).
export function trainingRows() {
  const out = LANGS.flatMap(l => readRows(`${lab}/seeds/${l}.tsv`).concat(readRows(`${lab}/more/${l}.tsv`))).concat(heme_rows())
  for (const l of fs.readFileSync(`${lab}/said_dev/tests.tsv`, 'utf8').split('\n')) { if (!l || l.startsWith('#')) continue; const f = l.split('\t'); out.push({ meant: f[1], sentence: f[4] }) }
  return out
}

/// What the tables alone did with each sentence: `--tables FILE`, a tools/understand.tsv from before the n-gram checked them
/// (git show a6e3a70:tools/understand.tsv), since the gate's own file now holds what came out with the check.
const tablesFile = () => { const i = process.argv.indexOf('--tables'); return i > 0 ? process.argv[i + 1] : `${root}/tools/understand.tsv` }

if (process.argv[1]?.endsWith('meaning.mjs') && process.argv.includes('--try')) {
  const { allSaid } = await import(`${lab}/said.mjs`)
  const { held } = await import('./understand_test.mjs')
  const ALSO = { timer: ['remind'], remind: ['event', 'timer'], event: ['remind'], counter: ['habit'], habit: ['counter'], quiz: ['flashcards'], world_clock: ['clock'], list_new: ['list_add'] }
  const RISKY = new Set(['delete', 'share', 'call', 'undo', 'remind', 'list_tick'])
  const tuned = allSaid(`${lab}/said`).filter(r => !held(r.id))
  const kept = new Map(fs.readFileSync(tablesFile(), 'utf8').split('\n').filter(l => l.startsWith('tables\t')).map(l => { const f = l.split('\t'); return [f[1], { v: f[2], how: f[3], label: f[4] }] }))
  const rows = trainingRows()
  const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? +process.argv[i + 1] : d }
  for (const bits of [arg('--bits', 13)]) for (const most of [arg('--most', 24000)]) {
    const t0 = performance.now(), m = trainNgram(rows, { bits, most })
    const bytes = 2 * m.cls.length + 2 * (m.start.length)
    let top1 = 0, keptRight = 0, lostRight = 0, keptWrong = 0, caught = 0, tap = 0, notN = 0
    for (const r of tuned) {
      const rk = rankNgram(m, r.sentence), best = rk[0][0], t = kept.get(r.id)
      if (best === r.meant || (ALSO[r.meant] ?? []).includes(best)) top1++
      if (t.how === 'act' && t.label && !t.label.includes(':')) {
        const pl = rk.filter(([a]) => a === t.label || (ALSO[t.label] ?? []).includes(a)).reduce((s, x) => s + x[1], 0), th = arg('--sure', 60)
        const agree = best === 'none' || best === t.label || (ALSO[t.label] ?? []).includes(best) || rk[0][1] < arg('--veto', 750) || pl >= th * (RISKY.has(t.label) ? 2 : 1)
        if (t.v === 'r') agree ? keptRight++ : lostRight++
        if (t.v === 'w') agree ? keptWrong++ : caught++
      } else if (t.how === 'not') { notN++; if (rk.slice(0, 2).some(x => x[0] === r.meant) && r.meant !== 'none') tap++ }
    }
    console.log(`bits ${bits} most ${most}: ${bytes} bytes, ${(performance.now() - t0 | 0)} ms; best guess right ${(100 * top1 / tuned.length).toFixed(1)}%; table deeds right kept ${keptRight} lost ${lostRight}, wrong kept ${keptWrong} caught ${caught}; not understood ${notN}, right on a button ${tap}`)
  }
}

if (process.argv[1]?.endsWith('meaning.mjs') && process.argv.includes('--deeds')) {
  const { allSaid } = await import(`${lab}/said.mjs`)
  const { held } = await import('./understand_test.mjs')
  const ALSO = { timer: ['remind'], remind: ['event', 'timer'], event: ['remind'], counter: ['habit'], habit: ['counter'], quiz: ['flashcards'], world_clock: ['clock'], list_new: ['list_add'] }
  const tuned = allSaid(`${lab}/said`).filter(r => !held(r.id))
  const kept = new Map(fs.readFileSync(tablesFile(), 'utf8').split('\n').filter(l => l.startsWith('tables\t')).map(l => { const f = l.split('\t'); return [f[1], { v: f[2], how: f[3], label: f[4] }] }))
  const m = trainNgram(trainingRows(), { bits: 12, most: 24000 })
  for (const r of tuned) {
    const t = kept.get(r.id); if (t.how !== 'act') continue
    const rk = rankNgram(m, r.sentence), pl = rk.filter(([a]) => a === t.label || (ALSO[t.label] ?? []).includes(a)).reduce((s, x) => s + x[1], 0)
    console.log(t.v, String(pl).padStart(4), t.label.padEnd(12), rk.slice(0, 2).map(x => x.join(' ')).join(', ').padEnd(28), r.sentence)
  }
}

/// What a meaning needs to be done from the sentence alone: the English line the tables do it with. Meanings without
/// one need a thing or a person named (delete, share, call...) or reach others; a model's word alone never does them.
export const LINES = { timer: 'a timer', clock: 'a clock', world_clock: 'a world clock', weather: 'the weather', list_new: 'a list', note: 'a note', countdown: 'a countdown',
  counter: 'a counter', habit: 'a habit tracker', convert: 'a converter', split: 'split the bill', calculator: 'a calculator', stopwatch: 'a stopwatch', breathing: 'breathe',
  dice: 'dice', news: 'the news', flashcards: 'flashcards', quiz: 'quiz me', prayer: 'prayer times', price_list: 'a price list', timetable: 'a timetable', write: 'write a letter',
  game: 'a game', larger: 'larger text', smaller: 'smaller text', dark: 'dark mode', light: 'light mode', help: 'help', time: 'what time is it', agenda: "what's on today",
  calendar: 'show my calendar', language: 'change the language', past: 'what happened', remind: 'a reminder', event: 'a calendar', undo: 'undo', print: 'print this' }
/// Offered as a button, never done on a model's word: a detail would be guessed, or it takes something back.
export const ONLY_OFFERED = new Set(['remind', 'event', 'undo', 'print', 'list_new', 'flashcards', 'counter', 'countdown', 'convert', 'world_clock', 'price_list', 'timetable', 'habit', 'note', 'split',
  // A model mixes up opposites: "make the writing smaller" lies close to "larger". The person picks one of the two.
  'larger', 'smaller', 'dark', 'light'])
export const ALSO = { timer: ['remind'], remind: ['event', 'timer'], event: ['remind'], counter: ['habit'], habit: ['counter'], quiz: ['flashcards'], world_clock: ['clock'], list_new: ['list_add'] }
export const RISKY = new Set(['delete', 'share', 'call', 'undo', 'remind', 'list_tick'])

if (process.argv[1]?.endsWith('meaning.mjs') && process.argv.includes('--cascade')) {
  const { allSaid } = await import(`${lab}/said.mjs`)
  const { judge } = await import(`${lab}/score.mjs`)
  const { held, vectors } = await import('./understand_test.mjs')
  const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? +process.argv[i + 1] : d }
  const part = allSaid(`${lab}/said`).filter(r => process.argv.includes('--held') ? held(r.id) : !held(r.id))
  const kept = new Map(fs.readFileSync(tablesFile(), 'utf8').split('\n').filter(l => l.startsWith('tables\t')).map(l => { const f = l.split('\t'); return [f[1], { v: f[2], how: f[3], label: f[4] }] }))
  const ng = trainNgram(trainingRows(), { bits: 12, most: 24000 })
  const rows = fs.readFileSync(`${root}/out/meaning/rows.jsonl`, 'utf8').split('\n').filter(Boolean).map(JSON.parse)
  const head = trainHead(rows, { epochs: arg('--epochs', 60) }), vecs = vectors()
  const SURE = 60, VETO = arg('--veto', 750), ACT = arg('--act', 600), MARGIN = arg('--margin', 200), group = (a, l) => a === l || (ALSO[l] ?? []).includes(a)
  const t = { right: 0, wrong: 0, asked: 0, tap: 0, top1: 0 }, wrongs = []
  for (const r of part) {
    const k = kept.get(r.id), N = rankNgram(ng, r.sentence), E = rankHead(head, Array.from(new Int8Array(vecs.get(r.sentence).buffer.slice(vecs.get(r.sentence).byteOffset, vecs.get(r.sentence).byteOffset + DIMS))))
    if (group(E[0][0], r.meant)) t.top1++
    let o = { how: k.how, label: k.label }, offer = []
    const known = k.how === 'act' && MEANINGS.includes(k.label)
    if (known) {
      const pl = N.filter(([a]) => group(a, k.label)).reduce((s, x) => s + x[1], 0)
      const agree = N[0][0] === 'none' || group(N[0][0], k.label) || N[0][1] < VETO || pl >= SURE * (RISKY.has(k.label) ? 2 : 1)
      if (!agree) { offer = [k.label, N[0][0]]; o = { how: 'ask', label: '' } }
    } else if (k.how === 'not') {
      const [[e1, p1], [, p2]] = E
      if (e1 !== 'none' && p1 >= ACT && p1 - p2 >= MARGIN && LINES[e1] && !ONLY_OFFERED.has(e1)) o = { how: ['help', 'time', 'agenda', 'calendar', 'language', 'past'].includes(e1) ? 'answer' : 'act', label: e1 }
      else offer = E.slice(0, 2).map(x => x[0]).filter(x => LINES[x])
    }
    const j = judge({ ...r, ...o }); t[j]++
    if (j === 'asked' && offer.includes(r.meant)) t.tap++
    if (j === 'wrong') wrongs.push(`${r.id} ${r.meant} -> ${o.how} ${o.label}: ${r.sentence}`)
  }
  const pct = a => (100 * a / part.length).toFixed(1)
  console.log(`act ${ACT} margin ${MARGIN}: ${part.length} sentences, e5 best guess ${pct(t.top1)}%; right ${pct(t.right)}% (${t.right}) wrong ${pct(t.wrong)}% (${t.wrong}) asked ${pct(t.asked)}%, right on a button ${pct(t.tap)}%`)
  if (process.argv.includes('--wrongs')) console.log(wrongs.join('\n'))
}

/// The thresholds of core/sense.blood, chosen on the tuned part (`--try`, `--cascade`): the n-gram stops a deed of the
/// tables only when its best guess is another meaning at VETO per mille or more and it gives the deed less than SURE
/// (twice as much for a risky one); the head acts alone from ACT, with MARGIN over the next.
export const SURE = 60, VETO = 750, ACT = 600, MARGIN = 200

function writeTables(ng, head, samples, headSample) {
  const arr = (type, a) => `[${type}; ${a.length}] = [${a.join(', ')}]`
  const fold = []; for (let c = 0xc0; c < 0x250; c++) { const f = foldChar(c); fold.push(f === c ? 0 : f) }
  const lines = MEANINGS.filter(m => LINES[m]).map(m => `${m}=${LINES[m]}`).join('|')
  const text = `/// Written by tools/meaning.mjs: the n-gram, trained on the study's made-up sentences and Heme's own (lab/understand), and the
/// head that reads e5-small's vectors. Change tools/meaning.mjs and run it again; core/sense.blood reads these.
namespace heme

const MEANING_NAMES: str = "${MEANINGS.join(' ')}"
/// What the tables do a meaning with, when nothing in the sentence is needed but the meaning itself.
const MEANING_LINES: str = "${lines.replace(/"/g, '\\"')}"
/// Meanings a model may only offer as a button.
const MEANING_OFFERED: str = "${[...ONLY_OFFERED].join(' ')}"
const MEANING_RISKY: str = "${[...RISKY].join(' ')}"
/// Deeds that do the same for the person: a reminder in 20 minutes is a timer of 20 minutes.
const MEANING_ALSO: str = "${Object.entries(ALSO).map(([k, v]) => `${k}=${v.join(',')}`).join(' ')}"
const MEANING_SURE: u64 = ${SURE}
const MEANING_VETO: u64 = ${VETO}
const MEANING_ACT: u64 = ${ACT}
const MEANING_MARGIN: u64 = ${MARGIN}
/// e^(-i/16) times 65536.
const MEANING_EXP: ${arr('u32', EXP)}
/// Letters from U+00C0 to U+024F without their marks, 0 where a letter stays as it is.
const MEANING_LATIN: ${arr('u16', fold)}
const NG_BITS: u64 = ${ng.bits}
const NG_K: i64 = ${ng.k}
const NG_BIAS: ${arr('i32', ng.bias)}
const NG_START: ${arr('u16', ng.start)}
const NG_CLASS: ${arr('u8', ng.cls)}
const NG_WEIGHT: ${arr('i8', ng.w)}
const HEAD_DIV: i64 = ${head.div}
const HEAD_BIAS: ${arr('i32', head.bias)}
const HEAD_W: ${arr('i8', head.w)}
/// For core/sense_tests.blood: sentences, the n-gram's best meaning and its per mille, as this file's maker computed them.
const MEANING_SAMPLES: str = "${samples.map(s => s.join('\\t')).join('\\n').replace(/"/g, '\\"')}"
const HEAD_SAMPLE: str = "${headSample.join('\\t')}"
`
  fs.writeFileSync(`${root}/core/sense_tables.blood`, text)
  return text.length
}

if (process.argv[1]?.endsWith('meaning.mjs') && !process.argv.slice(2).some(a => a.startsWith('--') && a !== '--write')) {
  const ng = trainNgram(trainingRows(), { bits: 12, most: 24000 })
  const rows = fs.readFileSync(`${root}/out/meaning/rows.jsonl`, 'utf8').split('\n').filter(Boolean).map(JSON.parse)
  const head = trainHead(rows)
  const said = ['a timer for 10 minutes', 'größere Schrift bitte', 'أين قائمة التسوق', "quel temps fait-il demain", 'borra el reloj', 'kaç derece', 'Über façade naïve', '', '!!!']
  const samples = said.map(s => { const r = rankNgram(ng, s); return [s, r[0][0], r[0][1], r[1][0], r[1][1]] })
  // A vector the head reads as a larger text without a doubt, for the kernel's tests of what follows from it.
  const big = rows.find(r => { const h = rankHead(head, r.vec); return h[0][0] === 'larger' && h[0][1] >= 900 })
  const hr = rankHead(head, big.vec)
  const n = writeTables(ng, head, samples, [big.vec.join(' '), hr[0][0], hr[0][1]])
  console.log(`core/sense_tables.blood: ${n} bytes of source; n-gram ${ng.cls.length} weights in ${1 << ng.bits} buckets, head ${head.w.length} weights`)
}
