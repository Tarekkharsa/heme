// How long the kernel's own tables take to answer one sentence: only the Enter key is timed, in WebAssembly, one thread.
import fs from 'fs'
import { person } from '../../tools/person.mjs'
import { allSaid } from './said.mjs'
const here = import.meta.dirname
const times = []
for (const r of allSaid(`${here}/said`).filter(r => !r.sentence.startsWith('note ')).slice(0, 200)) {
  const p = await person({ cols: 53, rows: 52, body: 'browser', powers: 2 | 2048 | 8192 | 16384 })
  for (const c of r.sentence) p.e.heme_key(p.h, c.codePointAt(0), 0)
  p.tick(2)
  const t = performance.now(); p.key(13); times.push(performance.now() - t)
}
times.sort((a, b) => a - b)
const info = { way: 'tables', runtime: 'kernel wasm in Node, 1 thread', medianMs: +times[times.length >> 1].toFixed(2), p90Ms: +times[Math.floor(times.length * 0.9)].toFixed(2), n: times.length, kernelWasmBytes: fs.statSync(`${here}/../../out/heme.wasm`).size, tableSourceBytes: ['said_table', 'near', 'everyday', 'calendar', 'calendar_change', 'list_words', 'ring_words', 'near_words', 'said', 'maker_words', 'share_words', 'paper_words'].map(f => fs.statSync(`${here}/../../core/${f}.blood`).size).reduce((a, b) => a + b, 0) }
fs.writeFileSync(`${here}/results/tables_time.info.json`, JSON.stringify(info, null, 1) + '\n')
console.log(info)
