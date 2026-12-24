// Every word Heme's sentences are made of, typed as the beginning of one: "note ", "note x", "x note ". While a sentence
// is typed it is read again and again, half as it is, and "note " once stopped the kernel. Needs out/heme.wasm.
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
  const all = [...words], n = 8, bad = []
  let left = n
  for (let k = 0; k < n; k++) new Worker(new URL(import.meta.url), { workerData: all.filter((_, i) => i % n === k) }).on('message', m => bad.push(...m)).on('exit', () => {
    if (--left) return
    for (const b of bad) console.log('FAIL', JSON.stringify(b))
    console.log(`${all.length} words, ${bad.length} stopped Heme`); process.exit(bad.length ? 1 : 0)
  })
} else {
  const bad = [], fresh = () => person({ cols: 53, rows: 50, powers: 2048 | 8192 | 16384 })
  let p = await fresh()
  for (const w of workerData) for (const s of [`${w} `, `${w} x`, `x ${w} `]) {
    try { p.paste(s); p.wait(480); for (const _ of s) p.e.heme_key(p.h, 8, 0); p.tick() } catch { bad.push(s); p = await fresh() }
  }
  parentPort.postMessage(bad)
}
