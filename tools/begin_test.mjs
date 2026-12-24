// Every word Heme's sentences are made of, typed as the beginning of one: "note ", "note x", "x note ". While a sentence
// is typed it is read again and again, half as it is, and "note " once stopped the kernel. Then every word and every
// sentence of Heme's own tests is sent with Enter on a computer whose clock lost its battery: it starts in 1970, and
// "what" once stopped it there. Needs out/heme.wasm.
import fs from 'node:fs'
import path from 'node:path'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import { person } from './person.mjs'

const root = path.resolve(import.meta.dirname, '..')
if (isMainThread) {
  const words = new Set()
  // Whatever stands in quotes in the kernel's tables of sentences.
  for (const f of ['said_table', 'everyday', 'tongues', 'answers', 'easy', 'plain', 'near', 'maker', 'maker_words', 'calendar', 'media_words'])
    for (const m of fs.readFileSync(`${root}/core/${f}.blood`, 'utf8').matchAll(/"((?:[^"\\]|\\.)*)"/g)) for (const w of m[1].split(/[\s|;,*{}$=\\]+/)) if (w && w.length < 24) words.add(w)
  const whole = new Set(words)
  // "a timer => makes timer", "says x | english | arabic ...": what a person says stands before the arrow or between the bars.
  for (const m of fs.readFileSync(`${root}/core/sentences_tests.blood`, 'utf8').matchAll(/const SENTENCES\w*: str = "((?:[^"\\]|\\.)*)"/g))
    for (const l of m[1].replace(/\\"/g, '"').split('\n')) for (const s of l.split(' => ')[0].split(' | ')) if (s.trim()) whole.add(s.replace(/^\?/, '').trim())
  const all = [...words], sent = [...whole], n = 8, bad = []
  let left = n
  for (let k = 0; k < n; k++) new Worker(new URL(import.meta.url), { workerData: [all, sent].map(l => l.filter((_, i) => i % n === k)) }).on('message', m => bad.push(...m)).on('exit', () => {
    if (--left) return
    for (const b of bad) console.log('FAIL', JSON.stringify(b))
    console.log(`${all.length} words begun, ${sent.length} sentences sent in 1970, ${bad.length} stopped Heme`); process.exit(bad.length ? 1 : 0)
  })
} else {
  const bad = [], fresh = () => person({ cols: 53, rows: 50, powers: 2048 | 8192 | 16384 })
  let p = await fresh()
  for (const w of workerData[0]) for (const s of [`${w} `, `${w} x`, `x ${w} `]) {
    try { p.paste(s); p.wait(480); for (const _ of s) p.e.heme_key(p.h, 8, 0); p.tick() } catch { bad.push(s); p = await fresh() }
  }
  // The first day of all, also west of Greenwich, where it is still the day before.
  for (const zone of [0, -720]) {
    const first = () => person({ cols: 53, rows: 50, powers: 2048 | 8192 | 16384, wall: 1, zone })
    p = await first()
    let k = 0
    for (const s of workerData[1]) {
      if (++k % 40 === 0) p = await first()
      try { p.paste(s); p.e.heme_key(p.h, 13, 0); p.wait(120); p.e.heme_key(p.h, 27, 0); p.tick() } catch (e) { bad.push(`${s} (sent in 1970, ${zone}): ${String(e.message).slice(0, 90)}`); p = await first() }
    }
  }
  parentPort.postMessage(bad)
}
