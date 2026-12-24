// The meaning of a sentence, found on this device: e5-small (intfloat/multilingual-e5-small, MIT) in ONNX Runtime Web,
// as a `meaning` job of the kernel (docs/DESIGN.md, "Meaning"). Runs as a module worker in a page and in Android's
// WebView, and as a module in Node for the tools. Nothing is fetched before the person said yes on the device (the
// kernel asks, and only then sends `get`); every file is checked by its SHA-256 and kept on the device.
//
// Jobs: `get` fetches or loads the files and answers `ready`; `find` and a sentence answer its vector: 384 whole numbers
// from -127 to 127, the normalized mean of the model's last layer times 400. The kernel turns that into Heme's
// meanings with its own weights and decides; the answer is never trusted to be more than numbers.

const HF = 'https://huggingface.co/intfloat/multilingual-e5-small/resolve/614241f622f53c4eeff9890bdc4f31cfecc418b3/onnx/'
const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/'
/// What is fetched, from where, and what it must be. 150,355,430 bytes together: "about 150 MB".
export const FILES = [
  { name: 'ort.mjs', url: ORT + 'ort.wasm.bundle.min.mjs', size: 77024, sha256: '51bd7168175767324ab0acfcfc4ca94a096a3826e3ebac9ccc4f195eb865f8dd' },
  { name: 'ort.wasm', url: ORT + 'ort-wasm-simd-threaded.wasm', size: 14848852, sha256: '4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d' },
  { name: 'tokenizer.json', url: HF + 'tokenizer.json', size: 17082730, sha256: '0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39' },
  { name: 'model.onnx', url: HF + 'model_qint8_avx512_vnni.onnx', size: 118346824, sha256: 'dd476dd0c2514e9b9be83aeb3853fac0763e0bdf4a71645407587d77c48a2d88' },
]
const MOST_TOKENS = 128

// SHA-256, for pages that aren't a secure context (a hub at home over plain http), where crypto.subtle is missing.
const K = new Uint32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d,
  0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2])
function sha256js(bytes) {
  const n = bytes.length, total = Math.ceil((n + 9) / 64) * 64, h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19])
  const w = new Uint32Array(64), tail = new Uint8Array(total - Math.floor(n / 64) * 64)
  tail.set(bytes.subarray(Math.floor(n / 64) * 64)); tail[n % 64] = 0x80
  const dv = new DataView(tail.buffer); dv.setUint32(tail.length - 8, Math.floor(n / 0x20000000)); dv.setUint32(tail.length - 4, (n * 8) >>> 0)
  const r = (x, k) => (x >>> k) | (x << (32 - k))
  const block = (src, at) => {
    for (let i = 0; i < 16; i++) w[i] = (src[at + 4 * i] << 24) | (src[at + 4 * i + 1] << 16) | (src[at + 4 * i + 2] << 8) | src[at + 4 * i + 3]
    for (let i = 16; i < 64; i++) { const a = w[i - 15], b = w[i - 2]; w[i] = (w[i - 16] + (r(a, 7) ^ r(a, 18) ^ (a >>> 3)) + w[i - 7] + (r(b, 17) ^ r(b, 19) ^ (b >>> 10))) | 0 }
    let [a, b, c, d, e, f, g, hh] = h
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0, t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0
      hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh
  }
  for (let at = 0; at + 64 <= n; at += 64) block(bytes, at)
  for (let at = 0; at < tail.length; at += 64) block(tail, at)
  return Array.from(h, x => x.toString(16).padStart(8, '0')).join('')
}
export async function sha256(bytes) {
  if (globalThis.crypto?.subtle) return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('')
  return sha256js(bytes)
}

// Where the files stay: IndexedDB in a page or a WebView; a Map in Node unless the caller gives a place.
function shelf() {
  if (!globalThis.indexedDB) { const m = new Map(); return { get: async k => m.get(k), put: async (k, v) => { m.set(k, v) } } }
  const db = new Promise((ok, bad) => { const r = indexedDB.open('heme-meaning', 1); r.onupgradeneeded = () => r.result.createObjectStore('files'); r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error) })
  const go = (mode, f) => db.then(d => new Promise((ok, bad) => { const t = d.transaction('files', mode), q = f(t.objectStore('files')); t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => bad(t.error) }))
  return { get: k => go('readonly', s => s.get(k)), put: (k, v) => go('readwrite', s => s.put(v, k)) }
}

/// The tokenizer of XLM-RoBERTa, as tokenizer.json describes it: NFKC (the closest to its own table of folds), a
/// "▁" before each word, and the most likely pieces of each word by their scores (Unigram, Viterbi).
export function tokenizer(json) {
  const t = typeof json === 'string' ? JSON.parse(json) : json, vocab = t.model.vocab, ids = new Map(), score = new Float64Array(vocab.length)
  let least = 0, longest = 1
  vocab.forEach(([p, s], i) => { ids.set(p, i); score[i] = s; if (s < least) least = s; longest = Math.max(longest, [...p].length) })
  const unk = t.model.unk_id ?? 3, unkScore = least - 10
  const word = w => {
    const cs = [...w], n = cs.length, best = new Float64Array(n + 1).fill(-Infinity), from = new Int32Array(n + 1), tok = new Int32Array(n + 1)
    best[0] = 0
    for (let i = 0; i < n; i++) {
      if (best[i] === -Infinity) continue
      let piece = ''
      for (let j = i; j < Math.min(n, i + longest); j++) {
        piece += cs[j]
        const id = ids.get(piece)
        if (id !== undefined && id > 3 && best[i] + score[id] > best[j + 1]) { best[j + 1] = best[i] + score[id]; from[j + 1] = i; tok[j + 1] = id }
      }
      if (best[i] + unkScore > best[i + 1] && !ids.has(cs[i])) { best[i + 1] = best[i] + unkScore; from[i + 1] = i; tok[i + 1] = unk }
    }
    const out = []
    for (let at = n; at > 0; at = from[at]) { if (!(tok[at] === unk && out[out.length - 1] === unk)) out.push(tok[at]) }
    return out.reverse()
  }
  return s => {
    const text = s.normalize('NFKC').replace(/\s+/g, ' ').trim(), out = [0]
    for (const w of text.split(' ')) { if (w) for (const id of word('▁' + w)) out.push(id) }
    return out.slice(0, MOST_TOKENS - 1).concat([2])
  }
}

/// The model, ready to give vectors. `ort` is ONNX Runtime Web; `files` the bytes by name.
export async function meaner(ort, files) {
  ort.env.wasm.wasmBinary = files['ort.wasm']; ort.env.wasm.numThreads = 1; ort.env.wasm.proxy = false
  const tok = tokenizer(new TextDecoder().decode(files['tokenizer.json']))
  const session = await ort.InferenceSession.create(files['model.onnx'], { executionProviders: ['wasm'], graphOptimizationLevel: 'all' })
  return async sentence => {
    const ids = tok('query: ' + sentence), n = ids.length, feeds = {}
    const tensor = a => new ort.Tensor('int64', BigInt64Array.from(a, BigInt), [1, n])
    feeds.input_ids = tensor(ids); feeds.attention_mask = tensor(ids.map(() => 1))
    if (session.inputNames.includes('token_type_ids')) feeds.token_type_ids = tensor(ids.map(() => 0))
    const out = await session.run(feeds), last = out.last_hidden_state ?? out[session.outputNames[0]], d = last.dims[2], v = new Float64Array(d)
    for (let i = 0; i < n; i++) for (let k = 0; k < d; k++) v[k] += last.data[i * d + k] / n
    const len = Math.hypot(...v) || 1
    return Array.from(v, x => Math.max(-127, Math.min(127, Math.round(x / len * 400))))
  }
}

/// Fetches what is missing, checks each file, keeps it. `from` replaces the addresses in tests: the same names under it.
export async function fetchAll(place, from, said = () => {}) {
  const out = {}
  for (const f of FILES) {
    let b = await place.get(f.name).catch(() => null)
    if (b && b.byteLength === f.size) { out[f.name] = new Uint8Array(b); continue }
    const r = await fetch(from ? from + f.name : f.url, { redirect: 'follow', cache: 'no-store' }).catch(() => null)
    if (!r || !r.ok) throw new Error('No connection. Heme will try again later.')
    b = new Uint8Array(await r.arrayBuffer())
    if (b.length !== f.size || await sha256(b) !== f.sha256) throw new Error('What came was not what Heme asked for, so it was thrown away.')
    try { await place.put(f.name, b.buffer) } catch { throw new Error('There is not enough room on this device.') }
    out[f.name] = b; said(f.name)
  }
  return out
}

/// The jobs, one at a time in the order they came: `handle({id, kind, text, from})` answers through `answer({id, ok, text})`.
/// A page's worker and Android's hidden WebView both use it.
export function helper(answer) {
  let ready = null, chain = Promise.resolve()
  const place = shelf()
  const get = from => ready ??= (async () => {
    const files = await fetchAll(place, from)
    const url = URL.createObjectURL(new Blob([files['ort.mjs']], { type: 'text/javascript' }))
    const ort = await import(url)
    return meaner(ort.default ?? ort, files)
  })().catch(e => { ready = null; throw e })
  return ({ id, kind, text, from }) => {
    chain = chain.then(async () => {
      try {
        if (kind === 'get') { await get(from); return answer({ id, ok: true, text: 'ready' }) }
        if (!ready) return answer({ id, ok: false, text: 'The helper is not here yet.' })
        const find = await ready
        answer({ id, ok: true, text: (await find(text)).join(' ') })
      } catch (e) { answer({ id, ok: false, text: String(e.message || e).slice(0, 200) }) }
    })
  }
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  const handle = helper(m => postMessage(m))
  self.onmessage = ev => handle(ev.data)
}
