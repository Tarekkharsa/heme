// Way C: a small multilingual sentence model turns each sentence into numbers; the meaning is that of the nearest
// made-up sentences. It runs in ONNX Runtime, the same engine a browser page uses through WebAssembly.
// The person's own words become more examples, on the device: nothing is trained, a row is added.
//
//   node lab/understand/embed.mjs --model e5|minilm|egemma [--langs en,ar,de,fr,es] [--name ...] [--threads 1]
import fs from 'fs'
import path from 'path'
import { allSaid, readSaid } from './said.mjs'
import { MEANINGS, decide, choose } from './decide.mjs'
import { rank } from './rank.mjs'

const here = import.meta.dirname
const root = path.resolve(here, '../..')
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d }
const MODEL = arg('--model', 'e5'), LANGS = arg('--langs', 'en,ar,de,fr,es').split(','), NAME = arg('--name', `embed_${MODEL}`)
const THREADS = +arg('--threads', '8')
const MODELS = {
  e5: { dir: 'e5', dtype: 'q8', prefix: 'query: ', pool: 'mean' },
  minilm: { dir: 'minilm', dtype: 'q8', prefix: '', pool: 'mean' },
  egemma2: { dir: 'egemma2', dtype: 'q4', prefix: 'task: classification | query: ', raw: 'onnx/model_q4.onnx' },
  egemma2q8: { dir: 'egemma2', dtype: 'q8', prefix: 'task: classification | query: ', raw: 'onnx/model_quantized.onnx' },
  egemma: { dir: 'egemma', dtype: 'q4', prefix: 'task: classification | query: ', pool: 'mean' },
}
const M = MODELS[MODEL]

const { pipeline, env } = await import(`${root}/out/ai/node/node_modules/@huggingface/transformers/dist/transformers.node.mjs`)
env.localModelPath = `${root}/out/ai/m/`; env.allowRemoteModels = false
let embed
if (M.raw) {
  // A model that also takes pictures and sound: only its text part is fed, straight to ONNX Runtime.
  const { AutoTokenizer } = await import(`${root}/out/ai/node/node_modules/@huggingface/transformers/dist/transformers.node.mjs`)
  const ort = (await import(`${root}/out/ai/node/node_modules/onnxruntime-node/dist/index.js`)).default
  const tok = await AutoTokenizer.from_pretrained(M.dir, { local_files_only: true })
  const session = await ort.InferenceSession.create(`${root}/out/ai/m/${M.dir}/${M.raw}`, { intraOpNumThreads: THREADS, interOpNumThreads: 1 })
  const none = new ort.Tensor('float32', new Float32Array(0), [0, 512])
  embed = async texts => {
    const out = []
    for (const s of texts) {
      const t = tok(M.prefix + s), ids = t.input_ids.data, n = ids.length
      const feed = { input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, n]), attention_mask: new ort.Tensor('int64', new BigInt64Array(n).fill(1n), [1, n]) }
      for (const k of session.inputNames) if (!feed[k]) feed[k] = none
      const r = await session.run(feed), v = Array.from(r.sentence_embedding.data), len = Math.hypot(...v)
      out.push(v.map(x => x / len))
    }
    return out
  }
} else {
  const embedder = await pipeline('feature-extraction', M.dir, { dtype: M.dtype, local_files_only: true, session_options: { intraOpNumThreads: THREADS, interOpNumThreads: 1 } })
  embed = async texts => { const out = []; for (let i = 0; i < texts.length; i += 32) { const t = await embedder(texts.slice(i, i + 32).map(s => M.prefix + s), { pooling: M.pool, normalize: true }); out.push(...t.tolist()) } return out }
}

if (process.argv[1]?.endsWith('embed.mjs')) {
  const rowsOf = f => fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(x => x && !x.startsWith('#')).map(x => { const [meant, sentence] = x.split('\t'); return { meant, sentence } }) : []
  const seeds = LANGS.flatMap(l => rowsOf(`${here}/seeds/${l}.tsv`).concat(process.argv.includes('--more') ? rowsOf(`${here}/more/${l}.tsv`) : [])).filter(s => MEANINGS.includes(s.meant) && s.sentence)
  const vs = await embed(seeds.map(s => s.sentence))
  const bank = seeds.map((s, i) => ({ meant: s.meant, v: vs[i] }))
  const devRows = readSaid(`${here}/said_dev/tests.tsv`), devV = await embed(devRows.map(r => r.sentence))
  const dev = devRows.map((r, i) => ({ ...r, ranked: rank(bank, devV[i]) }))
  const best = choose(dev, { act: [0.8, 0.82, 0.84, 0.86, 0.88, 0.9], risky: [0.84, 0.86, 0.88, 0.9, 0.92, 0.94], ask: [0.75, 0.78, 0.8, 0.82], margin: [0, 0.01, 0.02, 0.04] })
  const test = allSaid(`${here}/said`)
  const t1 = performance.now(), tv = []
  for (const r of test) tv.push((await embed([r.sentence]))[0])   // one at a time, as a person types them
  const ms = (performance.now() - t1) / test.length
  const rows = test.map((r, i) => { const ranked = rank(bank, tv[i]); return { ...r, ...decide(ranked, best.t), top: ranked.slice(0, 2).map(([a, p]) => `${a} ${p.toFixed(3)}`).join(', ') } })
  fs.mkdirSync(`${here}/results`, { recursive: true })
  fs.mkdirSync(`${root}/out/ai/cache`, { recursive: true })
  fs.writeFileSync(`${root}/out/ai/cache/${NAME}.json`, JSON.stringify({ thresholds: best.t, bank, dev: devRows.map((r, i) => ({ ...r, v: devV[i] })), test: test.map((r, i) => ({ id: r.id, v: tv[i] })) }))
  fs.writeFileSync(`${here}/results/${NAME}.jsonl`, rows.map(r => JSON.stringify(r)).join('\n') + '\n')
  const files = fs.readdirSync(`${root}/out/ai/m/${M.dir}/onnx`).filter(f => f.startsWith(M.raw ? path.basename(M.raw) : 'model')).map(f => fs.statSync(`${root}/out/ai/m/${M.dir}/onnx/${f}`).size).reduce((a, b) => a + b, 0) + fs.statSync(`${root}/out/ai/m/${M.dir}/tokenizer.json`).size
  const info = { name: NAME, model: MODEL, langs: LANGS, seeds: seeds.length, thresholds: best.t, devNet: best.net, downloadBytes: files, bankBytes: bank.length * bank[0].v.length * 4, threads: THREADS, msPerSentence: +ms.toFixed(1), rssMB: Math.round(process.memoryUsage().rss / 1e6) }
  fs.writeFileSync(`${here}/results/${NAME}.info.json`, JSON.stringify(info, null, 1) + '\n')
  console.log(info)
}
