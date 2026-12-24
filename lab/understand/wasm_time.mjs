// How long one sentence takes in WebAssembly on ONE core, the way a page in a browser without WebGPU runs it.
//
//   node lab/understand/wasm_time.mjs e5|minilm|egemma|egemma2 [N]
import fs from 'fs'
import path from 'path'
import { allSaid } from './said.mjs'

const here = import.meta.dirname, root = path.resolve(here, '../..')
const which = process.argv[2] ?? 'e5', N = +(process.argv[3] ?? 100)
const FILE = { e5: 'onnx/model_quantized.onnx', minilm: 'onnx/model_quantized.onnx', egemma: 'onnx/model_q4.onnx', egemma2: 'onnx/model_q4.onnx', egemma2q8: 'onnx/model_quantized.onnx' }[which]
const PREFIX = { e5: 'query: ', minilm: '', egemma: 'task: classification | query: ', egemma2: 'task: classification | query: ', egemma2q8: 'task: classification | query: ' }[which]

// --native: the same on ONNX Runtime for the machine itself (an app on a phone), still one thread.
const NATIVE = process.argv.includes('--native')
const ort = NATIVE ? (await import(`${root}/out/ai/node/node_modules/onnxruntime-node/dist/index.js`)).default : await import(`${root}/out/ai/node/node_modules/onnxruntime-web/dist/ort.wasm.min.mjs`)
if (!NATIVE) { ort.env.wasm.numThreads = 1; ort.env.wasm.wasmPaths = `${root}/out/ai/node/node_modules/onnxruntime-web/dist/` }
const { AutoTokenizer, env } = await import(`${root}/out/ai/node/node_modules/@huggingface/transformers/dist/transformers.node.mjs`)
env.localModelPath = `${root}/out/ai/m/`; env.allowRemoteModels = false
const dir = { e5: 'e5', minilm: 'minilm', egemma: 'egemma', egemma2: 'egemma2', egemma2q8: 'egemma2' }[which]
const tok = await AutoTokenizer.from_pretrained(dir, { local_files_only: true })
const model = `${root}/out/ai/m/${dir}/${FILE}`
const opts = NATIVE ? { intraOpNumThreads: 1, interOpNumThreads: 1 } : { executionProviders: ['wasm'] }
if (!NATIVE && fs.existsSync(model + '_data')) opts.externalData = [{ path: path.basename(model) + '_data', data: fs.readFileSync(model + '_data') }]
const t0 = performance.now()
const session = NATIVE ? await ort.InferenceSession.create(model, opts) : await ort.InferenceSession.create(fs.readFileSync(model), opts)
const load = performance.now() - t0
const times = []
for (const r of allSaid(`${here}/said`).slice(0, N)) {
  const t = tok(PREFIX + r.sentence), ids = t.input_ids.data, n = ids.length
  const feed = { input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, n]), attention_mask: new ort.Tensor('int64', new BigInt64Array(n).fill(1n), [1, n]) }
  for (const k of session.inputNames) if (!feed[k]) feed[k] = k === 'token_type_ids' ? new ort.Tensor('int64', new BigInt64Array(n), [1, n]) : new ort.Tensor('float32', new Float32Array(0), [0, 512])
  const s = performance.now(); await session.run(feed); times.push(performance.now() - s)
}
times.sort((a, b) => a - b)
const info = { model: which, runtime: NATIVE ? 'onnxruntime native, 1 thread' : 'onnxruntime-web wasm, 1 thread', loadMs: Math.round(load), medianMs: +times[times.length >> 1].toFixed(1), p90Ms: +times[Math.floor(times.length * 0.9)].toFixed(1), n: times.length, rssMB: Math.round(process.memoryUsage().rss / 1e6) }
fs.mkdirSync(`${here}/results`, { recursive: true })
fs.writeFileSync(`${here}/results/${NATIVE ? 'native' : 'wasm'}_${which}.info.json`, JSON.stringify(info, null, 1) + '\n')
console.log(info)
