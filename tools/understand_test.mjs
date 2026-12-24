// The 669 sentences of the study of understanding (lab/understand/said) go to the real kernel, typed on a phone, and
// what Heme did is judged as the study judges it (lab/understand/score.mjs). Fails when fewer are right or more are
// wrongly done than tools/understand.tsv says, in either part, or when one traps. No model and nothing to download:
// the meaning job is answered with the vectors that e5-small gave for these sentences (lab/understand/results/e5_669.b64).
//
//   node tools/understand_test.mjs              # both ways: without a model, and with the meaning job
//   node tools/understand_test.mjs --update     # keep the new numbers, after looking at what changed
//   node tools/understand_test.mjs --held       # also name the held-out sentences that changed
//   node tools/understand_test.mjs --wrong      # name what was wrongly done in the tuned part
//
// A third of the sentences is held out (`held`): whoever changes rows or weights looks only at the others, and the
// held-out part says honestly whether it helped. Both are counted and must not get worse.
import { Worker, isMainThread, parentPort, workerData } from 'worker_threads'
import fs from 'fs'
import os from 'os'
import path from 'path'

const root = path.resolve(import.meta.dirname, '..'), lab = `${root}/lab/understand`
const KEPT = `${root}/tools/understand.tsv`, VECTORS = `${lab}/results/e5_669.b64`
/// The power bit of a body that can find the meaning of a sentence with a model of its own (core/meaning.blood).
export const MEANING_POWER = 134217728

const fnv = s => { let h = 2166136261; for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619) >>> 0 } return h }
/// The held-out third, by the sentence's id: the same on every machine and for every change.
export const held = id => fnv(id) % 3 === 0

/// The vectors e5-small gave, by sentence: 384 numbers from -127 to 127 each.
export function vectors() {
  if (!fs.existsSync(VECTORS)) return null
  const lines = fs.readFileSync(VECTORS, 'utf8').split('\n').filter(Boolean), out = new Map()
  for (const l of lines) { const [s, b] = l.split('\t'); out.set(s, Buffer.from(b, 'base64')) }
  return out
}
/// The answer of a body to a `meaning` job, from a vector: the numbers as text, one line.
export const answerOf = v => Array.from(new Int8Array(v.buffer, v.byteOffset, v.length)).join(' ')

if (isMainThread && process.argv[1]?.endsWith('understand_test.mjs')) {
  const { allSaid } = await import(`${lab}/said.mjs`)
  const { judge } = await import(`${lab}/score.mjs`)
  const { desk, phone } = await import(`${lab}/tables.mjs`)
  const update = process.argv.includes('--update'), showHeld = process.argv.includes('--held')
  const rows = allSaid(`${lab}/said`), vecs = vectors()
  const ways = [['tables', phone.powers]].concat(vecs ? [['meaning', phone.powers | MEANING_POWER]] : [])
  const kept = new Map()
  if (fs.existsSync(KEPT)) for (const l of fs.readFileSync(KEPT, 'utf8').split('\n')) { if (!l || l.startsWith('#')) continue; const [way, id, v, how, label] = l.split('\t'); kept.set(`${way} ${id}`, { v, how, label }) }
  const n = Math.max(1, Math.min(8, os.availableParallelism() - 1, Math.ceil(rows.length / 40)))
  const t0 = performance.now()
  const out = []
  for (const [way, powers] of ways) {
    let base = await desk({ powers, job: way === 'meaning' ? meaningJob(vecs) : undefined })
    if (way === 'meaning') base = await agreed(base, powers, meaningJob(vecs))
    const parts = Array.from({ length: n }, (_, k) => rows.filter((_, i) => i % n === k))
    const done = await Promise.all(parts.map(part => new Promise((res, rej) => {
      const w = new Worker(new URL(import.meta.url), { workerData: { part, base, powers, way } })
      w.on('message', res); w.on('error', rej)
    })))
    for (const r of done.flat()) out.push({ ...r, way, verdict: judge(r) })
  }
  const secs = (performance.now() - t0) / 1000
  let bad = 0
  const V = { right: 'r', wrong: 'w', asked: 'a' }
  for (const [way] of ways) {
    const mine = out.filter(r => r.way === way)
    for (const [part, keep] of [['tuned', r => !held(r.id)], ['held', r => held(r.id)]]) {
      const rs = mine.filter(keep), was = rs.map(r => kept.get(`${way} ${r.id}`)).filter(Boolean)
      const count = (list, v) => list.filter(x => (x.verdict ?? x.v) === v).length
      const now = { right: count(rs, 'right'), wrong: count(rs, 'wrong') }, then = { right: count(was, 'r'), wrong: count(was, 'w') }
      const pct = (a, b) => (100 * a / Math.max(1, b)).toFixed(1).padStart(5)
      const worse = was.length && (now.right < then.right || now.wrong > then.wrong)
      console.log(`${worse ? 'FAIL' : 'ok  '} ${way.padEnd(8)} ${part.padEnd(6)} ${String(rs.length).padStart(4)} sentences: right ${pct(now.right, rs.length)}% (${now.right}${was.length ? `, was ${then.right}` : ''})  wrongly done ${pct(now.wrong, rs.length)}% (${now.wrong}${was.length ? `, was ${then.wrong}` : ''})`)
      if (worse) bad++
      if (part === 'held' && !showHeld) continue
      if (process.argv.includes('--wrong')) for (const r of rs.filter(r => r.verdict === 'wrong')) console.log(`       wrong ${r.id} ${r.meant} -> ${r.how} ${r.label}: ${r.sentence}  [${r.said.slice(0, 90)}]`)
      for (const r of rs) {
        const k = kept.get(`${way} ${r.id}`)
        if (!k || k.v === V[r.verdict]) continue
        console.log(`       ${k.v}>${V[r.verdict]} ${r.id} ${r.meant} -> ${r.how} ${r.label}: ${r.sentence}  [${r.said.slice(0, 90)}]`)
      }
    }
  }
  const traps = out.filter(r => r.how === 'trap')
  for (const r of traps) { console.log(`FAIL trap ${r.way} ${r.id}: ${r.sentence} ${r.said}`); bad++ }
  const ms = out.reduce((a, r) => a + r.ms, 0) / Math.max(1, out.length)
  console.log(`${out.length} sentences in ${secs.toFixed(0)} s on ${n} workers, ${ms.toFixed(0)} ms each with a fresh kernel`)
  if (update) {
    fs.writeFileSync(KEPT, '# way\tsentence\tr right, w wrongly done, a asked or not done\thow\tlabel: written by node tools/understand_test.mjs --update\n' +
      out.map(r => [r.way, r.id, V[r.verdict], r.how, r.label].join('\t')).join('\n') + '\n')
    console.log('kept in tools/understand.tsv')
  } else if (bad) process.exit(1)
}

/// The same desk after its person said yes, by touch, to fetching the model: asked by words, answered with the key of yes.
async function agreed(saved, powers, job) {
  const { person } = await import('./person.mjs'), { phone } = await import(`${lab}/tables.mjs`)
  const p = await person({ ...phone, powers, job, saved })
  p.say('understand me better'); p.wait(800); p.key(121); p.wait(800)
  if (!/meaning/.test(new TextDecoder().decode(p.save()))) throw new Error('the yes to the meaning model was not kept')
  return p.save()
}

/// A body whose meaning model gives the recorded vector of each sentence, and fails for any other.
function meaningJob(vecs) {
  return (kind, bytes) => {
    if (kind !== 'meaning') return undefined
    const text = new TextDecoder().decode(bytes), nl = text.indexOf('\n'), sentence = text.slice(nl + 1)
    if (text.slice(0, nl) === 'get') return [1, 'ready']
    const v = vecs.get(sentence)
    return v ? [1, answerOf(v)] : [0, 'not one of the recorded sentences']
  }
}

if (!isMainThread) {
  const { outcome } = await import(`${lab}/tables.mjs`)
  const { part, base, powers, way } = workerData, vecs = way === 'meaning' ? vectors() : null
  const res = []
  for (const s of part) {
    const t = performance.now()
    let o
    try { o = await outcome(base, s.sentence, { powers, job: vecs ? meaningJob(vecs) : undefined }) } catch (e) { o = { how: 'trap', label: '', said: String(e).slice(0, 200) } }
    res.push({ ...s, ...o, ms: performance.now() - t })
  }
  parentPort.postMessage(res)
}
