// e5-small's vectors, the way a body finds them (body/web/meaning.js), for what tools/meaning.mjs trains the head on
// (out/meaning/rows.jsonl) and for the gate's recorded answers (lab/understand/results/e5_669.b64).
//
//   node tools/meaning_e5.mjs DIR     # DIR has the four files of body/web/meaning.js FILES, by name, and node_modules/onnxruntime-web
//
// Needs the model, so it isn't part of any test. Prints the time one sentence takes on one core in WebAssembly.
import fs from 'fs'
import path from 'path'
import { createRequire } from 'module'
import { FILES, meaner, sha256 } from '../body/web/meaning.js'
import { trainingRows } from './meaning.mjs'

const root = path.resolve(import.meta.dirname, '..'), dir = path.resolve(process.argv[2] ?? `${root}/out/ai/meaning`)
const files = {}
for (const f of FILES) {
  const b = new Uint8Array(fs.readFileSync(`${dir}/${f.name}`))
  if (await sha256(b) !== f.sha256) throw new Error(`${f.name} is not the file body/web/meaning.js asks for`)
  files[f.name] = b
}
const ort = await import(createRequire(`${dir}/`).resolve('onnxruntime-web'))
const find = await meaner(ort.default ?? ort, files)
const { allSaid } = await import(`${root}/lab/understand/said.mjs`)
fs.mkdirSync(`${root}/out/meaning`, { recursive: true })
const rows = trainingRows(), out = fs.createWriteStream(`${root}/out/meaning/rows.jsonl`)
let t0 = performance.now()
for (const r of rows) out.write(JSON.stringify({ ...r, vec: await find(r.sentence) }) + '\n')
out.end()
const each = (performance.now() - t0) / rows.length
const test = allSaid(`${root}/lab/understand/said`), lines = []
for (const r of test) lines.push(`${r.sentence}\t${Buffer.from(Int8Array.from(await find(r.sentence)).buffer).toString('base64')}`)
fs.writeFileSync(`${root}/lab/understand/results/e5_669.b64`, [...new Set(lines)].join('\n') + '\n')
console.log(`${rows.length} rows and ${test.length} sentences; ${each.toFixed(1)} ms a sentence on one core in WebAssembly`)
