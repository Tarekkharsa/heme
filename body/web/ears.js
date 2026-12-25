// What somebody said, written down on this device: Cohere Transcribe 2 Nano (CohereLabs/cohere-transcribe-2.0-nano,
// Apache-2.0, 450 million numbers) in ONNX Runtime Web, as the `ears` job of the kernel (docs/DESIGN.md, "Voice").
// It knows English, Arabic, German, French and Spanish among fourteen languages and finds out by itself which one is
// spoken; the kernel's language is a hint. Runs as a module worker in a page, and as a module in Node for the tools.
// Nothing is fetched before the person said yes on the device (the kernel asks, and only then sends `get`); every
// file is checked by its SHA-256 and kept on the device, in pieces, so that a fetch goes on where it broke off.
// The sound never leaves this worker.
//
// Jobs: `get` fetches or loads the files, tries a sentence and answers `ready MS`: how long this device takes for three
// seconds of speech. `hear` with a language and a WAV (16 kHz mono 16-bit) answers the words, or nothing for
// silence, noise and whatever the model isn't sure of. `ask` answers what it would fetch, without fetching. `stop` with
// the id of a `hear` that still waits takes it out of the row.

const HF = 'https://huggingface.co/onnx-community/cohere-transcribe-2.0-nano-ONNX/resolve/772ddbc4c50b683b944afd58dc48e1bbc9040797/'
const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/'
const RUNS = [
  { name: 'ort.webgpu.mjs', url: ORT + 'ort.webgpu.bundle.min.mjs', size: 122491, sha256: 'c90275ffcd0e74e8929f527840ce9339399bfd45f11a74887e4b81a893907b70' },
  { name: 'ort.asyncify.wasm', url: ORT + 'ort-wasm-simd-threaded.asyncify.wasm', size: 28747738, sha256: 'ca319e9539cd0f1e291cf56074760121eaf39650f5dbf84b6e52c07f4b2944ec' },
  { name: 'tokenizer.json', url: HF + 'tokenizer.json', size: 1816684, sha256: 'e1d0e811976d86979b8d4320d26b52c626b45588b1d9bb39846613bdb054fee5' },
]
/// What is fetched, from where, and what it must be. `half` is for a graphics chip that reckons with half-size numbers
/// (403,366,486 bytes together: "about 400 MB"), `whole` for every other device (574,495,408 bytes: "about 570 MB").
export const SETS = {
  half: [...RUNS,
    { name: 'encoder_model_q4f16.onnx', url: HF + 'onnx/encoder_model_q4f16.onnx', size: 1393159, sha256: '2ba39f89770b172014a910b8e4f13fc628ed9f054121652abb12ef208b48c798' },
    { name: 'encoder_model_q4f16.onnx_data', url: HF + 'onnx/encoder_model_q4f16.onnx_data', size: 290239210, sha256: '1b842e5a9edefae5767f213df14843905eb82339597979017364449dfe1120a9' },
    { name: 'decoder_model_merged_q4f16.onnx', url: HF + 'onnx/decoder_model_merged_q4f16.onnx', size: 306852, sha256: 'c11232d0faf9643a03a08d9626ca32458f9ffea1553b5df05d946b89d356e4ad' },
    { name: 'decoder_model_merged_q4f16.onnx_data', url: HF + 'onnx/decoder_model_merged_q4f16.onnx_data', size: 80740352, sha256: '474b1beb46251fb40f73445571130406609401a7573e04d6bbffb96778e30040' }],
  whole: [...RUNS,
    { name: 'encoder_model_q4.onnx', url: HF + 'onnx/encoder_model_q4.onnx', size: 963817, sha256: '785079b9d128be0c60875457f9d532d54a3877f9872a508618951c5806341030' },
    { name: 'encoder_model_q4.onnx_data', url: HF + 'onnx/encoder_model_q4.onnx_data', size: 423022036, sha256: '455bd3e0856f847048a851f46bdbd1ae1b4e270ba2b1f0e9268bfc94a5e4cfaa' },
    { name: 'decoder_model_merged_q4.onnx', url: HF + 'onnx/decoder_model_merged_q4.onnx', size: 231730, sha256: '4cfefda868de8c21a6dc61f1b02866fa9a6a2a6adc665f3fa2ed7d7d4aae2a87' },
    { name: 'decoder_model_merged_q4.onnx_data', url: HF + 'onnx/decoder_model_merged_q4.onnx_data', size: 119590912, sha256: 'f16753ba8f7be5743b85430768d2f956aee6cf88bd16ca858e2234488a385a67' }],
}
export const megabytes = set => Math.round(SETS[set].reduce((n, f) => n + f.size, 0) / 1e7) * 10
/// The languages Heme speaks, as the model names them.
const TONGUES = ['en', 'ar', 'de', 'fr', 'es']
const RATE = 16000, MELS = 128, NFFT = 512, WIN = 400, HOP = 160, BINS = NFFT / 2 + 1
/// A file is kept in pieces of this size, so that a fetch that broke off goes on after the last whole piece.
const PIECE = 4 << 20
/// A fetch from which nothing came for this long has broken off.
const STILL = 30000

export async function sha256(bytes) { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('') }

// Where the files stay: IndexedDB in a page; a Map in Node unless the caller gives a place.
export function shelf() {
  if (!globalThis.indexedDB) { const m = new Map(); return { get: async k => m.get(k), put: async (k, v) => { m.set(k, v) }, drop: async k => { m.delete(k) } } }
  const db = new Promise((ok, bad) => { const r = indexedDB.open('heme-ears', 1); r.onupgradeneeded = () => r.result.createObjectStore('files'); r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error) })
  const go = (mode, f) => db.then(d => new Promise((ok, bad) => { const t = d.transaction('files', mode), q = f(t.objectStore('files')); t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => bad(t.error) }))
  return { get: k => go('readonly', s => s.get(k)), put: (k, v) => go('readwrite', s => s.put(v, k)), drop: k => go('readwrite', s => s.delete(k)) }
}

// The sound as the model wants it

function fft(re, im) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang)
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0
      for (let k = 0; k < len / 2; k++) { const a = i + k, b = a + len / 2, xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr; re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t }
    }
  }
}
let bank = null, hann = null
function tables() {
  // The pitches a person hears as equally far apart (Slaney's scale), 128 of them up to 8,000 a second.
  const mel = f => f < 1000 ? f * 3 / 200 : 15 + Math.log(f / 1000) * 27 / Math.log(6.4), hz = m => m < 15 ? m * 200 / 3 : 1000 * Math.exp((m - 15) * Math.log(6.4) / 27)
  const pts = Array.from({ length: MELS + 2 }, (_, i) => hz(mel(RATE / 2) * i / (MELS + 1)))
  bank = Array.from({ length: MELS }, (_, m) => {
    const row = []
    for (let k = 0; k < BINS; k++) { const f = k * RATE / 2 / (BINS - 1), w = Math.min((f - pts[m]) / (pts[m + 1] - pts[m]), (pts[m + 2] - f) / (pts[m + 2] - pts[m + 1])); if (w > 0) row.push([k, w * 2 / (pts[m + 2] - pts[m])]) }
    return row
  })
  hann = new Float64Array(NFFT); for (let i = 0; i < WIN; i++) hann[(NFFT - WIN) / 2 + i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (WIN - 1))
}
/// How loud each pitch is, a hundred times a second: `frames` rows of 128, each pitch with mean 0 and spread 1 over
/// the sentence. The same reckoning as the model's own (its preprocessor_config.json), so it hears what it learned from.
export function features(pcm) {
  if (!bank) tables()
  const n = pcm.length, frames = Math.floor(n / HOP), x = new Float64Array(n + NFFT)
  // A hair of noise, so that digital silence has a logarithm, and the usual lift of the high notes.
  let seed = n >>> 0 || 1; const dice = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return ((seed >>> 0) + 0.5) / 4294967296 }
  for (let i = 0, before = 0; i < n; i++) { const v = pcm[i] + 1e-5 * Math.sqrt(-2 * Math.log(dice())) * Math.cos(2 * Math.PI * dice()); x[NFFT / 2 + i] = i ? v - 0.97 * before : v; before = v }
  const out = new Float32Array(frames * MELS), re = new Float64Array(NFFT), im = new Float64Array(NFFT), power = new Float64Array(BINS)
  for (let t = 0; t < frames; t++) {
    for (let i = 0; i < NFFT; i++) { re[i] = x[t * HOP + i] * hann[i]; im[i] = 0 }
    fft(re, im); for (let k = 0; k < BINS; k++) power[k] = re[k] * re[k] + im[k] * im[k]
    for (let m = 0; m < MELS; m++) { let s = 0; for (const [k, w] of bank[m]) s += power[k] * w; out[t * MELS + m] = Math.log(s + 2 ** -24) }
  }
  for (let m = 0; m < MELS; m++) {
    let s = 0, q = 0; for (let t = 0; t < frames; t++) { const v = out[t * MELS + m]; s += v; q += v * v }
    const mean = s / frames, spread = Math.sqrt(Math.max(0, (q - frames * mean * mean) / Math.max(1, frames - 1))) + 1e-5
    for (let t = 0; t < frames; t++) out[t * MELS + m] = (out[t * MELS + m] - mean) / spread
  }
  return { data: out, frames }
}

/// The sound of a WAV file as numbers from -1 to 1 at 16,000 a second. Whatever isn't such a file is no sound.
export function sound(wav) {
  if (!wav || wav.byteLength < 46) return new Float32Array(0)
  const v = new DataView(wav.buffer, wav.byteOffset, wav.byteLength), rate = v.getUint32(24, true), n = (wav.byteLength - 44) >> 1, x = new Float32Array(n)
  for (let i = 0; i < n; i++) x[i] = v.getInt16(44 + 2 * i, true) / 32768
  if (rate === RATE || rate < 4000 || rate > 192000) return x
  const m = Math.floor(n * RATE / rate), y = new Float32Array(m)
  for (let i = 0; i < m; i++) { const at = i * rate / RATE, a = Math.floor(at), b = Math.min(n - 1, a + 1); y[i] = x[a] + (x[b] - x[a]) * (at - a) }
  return y
}

/// The part of the model's tokenizer that reads what it wrote: pieces of words by number, and bytes for the rest.
export function reader(json) {
  const t = typeof json === 'string' ? JSON.parse(json) : json, piece = [], ids = new Map()
  for (const [p, i] of Object.entries(t.model.vocab)) { piece[i] = p; ids.set(p, i) }
  const marks = new Set(t.added_tokens.filter(a => a.special).map(a => a.id)), enc = new TextEncoder(), dec = new TextDecoder()
  return {
    id: p => ids.get(p),
    text(seq) {
      const bytes = []
      for (const i of seq) { if (marks.has(i)) continue; const p = piece[i] ?? '', m = /^<0x([0-9A-F]{2})>$/.exec(p); if (m) bytes.push(parseInt(m[1], 16)); else bytes.push(...enc.encode(p)) }
      return dec.decode(new Uint8Array(bytes)).replaceAll('▁', ' ').replace(/\s+/g, ' ').trim()
    },
  }
}

const half = h => { const e = (h >> 10) & 31, f = h & 1023, s = h & 32768 ? -1 : 1; return e === 0 ? s * f * 2 ** -24 : e === 31 ? (f ? NaN : s * Infinity) : s * (1 + f / 1024) * 2 ** (e - 15) }

/// How sure the model has to be of what it wrote, as the mean of the logarithms of its words' chances. Below this
/// it was noise, a cough, or speech too unclear to act on, and the answer is nothing. Measured: tools/ears_web_test.mjs.
/// At -0.3 it would keep 3 more of 120 sentences that were written down right, 8 more that were mostly wrong, and take
/// two laughs and a bark out of 70 noises for words.
export const SURE = -0.2
/// Writing that none of Heme's five languages uses is believed only when the model is very sure: a snore or a bark
/// comes out as a word of a far-away language more often than a person says one.
const SURE_ELSE = -0.05
/// Left to itself the model finds the language and is as good as when it is told the right one, and far better than
/// when it is told a wrong one: somebody may speak another language than the screen shows. So it is asked once, by
/// itself. Only when it is less sure than this is it asked again with the person's language, and that answer counts
/// when it is surer by HINT_AHEAD. One sentence in ten is asked twice.
const UNSURE = -0.1, HINT_AHEAD = 0.05

/// The model's two halves as ONNX Runtime sessions: `gpu` to reckon on the graphics chip.
export async function sessions(ort, bytes, set, gpu) {
  ort.env.wasm.wasmBinary = bytes['ort.asyncify.wasm']; ort.env.wasm.proxy = false
  // More than one thread needs a page that is shut off from others (COOP and COEP), which most places Heme is served from can't say.
  ort.env.wasm.numThreads = globalThis.crossOriginIsolated ? Math.min(4, globalThis.navigator?.hardwareConcurrency ?? 1) : 1
  const names = SETS[set].map(f => f.name).filter(n => n.endsWith('.onnx'))
  const make = (name, keep) => ort.InferenceSession.create(bytes[name], { executionProviders: [gpu ? 'webgpu' : 'wasm'], graphOptimizationLevel: 'all', externalData: [{ path: name + '_data', data: bytes[name + '_data'] }], ...(gpu ? { preferredOutputLocation: keep } : {}) })
  const enc = await make(names[0], { last_hidden_state: 'gpu-buffer' })
  // What the second half remembers stays on the chip from one word to the next.
  const dec = await make(names[1], Object.fromEntries(SLOTS.map(s => ['present.' + s, 'gpu-buffer'])))
  return { enc, dec }
}
const SLOTS = [0, 1, 2, 3].flatMap(l => ['decoder', 'encoder'].flatMap(side => ['key', 'value'].map(k => `${l}.${side}.${k}`)))

/// The model, ready to write down speech. `ort` is ONNX Runtime (Web, or Node in the tools), `enc` and `dec` its two
/// halves, `tok` a `reader`, `f16` when it reckons with half-size numbers. `hear(pcm, lang)` gives `{ text, sure }`;
/// with `trial` it writes that many words whatever it hears, to find out how long this device takes.
export function hearer(ort, enc, dec, tok, f16) {
  const kind = f16 ? 'float16' : 'float32', none = heads => new ort.Tensor(kind, f16 ? new Uint16Array(0) : new Float32Array(0), [1, heads, 0, 128])
  const ID = n => tok.id(n), END = ID('<|endoftext|>'), SILENT = ID('<|nospeech|>')
  /// Writes down what the sound in `states` says, told that it is `lang`, or left to find out when lang is ''.
  async function write(states, lang, most, trial) {
    let ids = ['▁', '<|startofcontext|>', '<|startoftranscript|>', '<|pnc|>', '<|clean|>', `<|${lang || 'unklang'}|>`].map(ID), sum = 0
    const past = {}, seq = []
    for (const s of SLOTS) past['past_key_values.' + s] = none(s.includes('.decoder.') ? 4 : 8)
    try {
      for (let step = 0; step < most; step++) {
        const out = await dec.run({ input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]), encoder_hidden_states: states, ...past })
        const lg = out.logits, V = lg.dims[2], at = (lg.dims[1] - 1) * V, raw = lg.data, val = raw instanceof Uint16Array ? i => half(raw[at + i]) : i => raw[at + i]
        let best = 0, top = -Infinity, all = 0
        for (let i = 0; i < V; i++) { const v = val(i); if (v > top) { top = v; best = i } }
        for (let i = 0; i < V; i++) all += Math.exp(val(i) - top)
        sum -= Math.log(all)
        // What it remembers of the sentence so far is new at each step; what it remembers of the sound stays from the first.
        for (const s of SLOTS) {
          const now = out['present.' + s]
          if (s.includes('.encoder.') && step > 0) { now?.dispose?.(); continue }
          past['past_key_values.' + s].dispose?.()
          past['past_key_values.' + s] = now
        }
        if (best === END && !trial) break
        seq.push(best); ids = [best]
      }
    } finally { for (const s of SLOTS) past['past_key_values.' + s]?.dispose?.() }
    return { text: seq.includes(SILENT) ? '' : tok.text(seq), sure: sum / (seq.length + 1) }
  }
  return async (pcm, lang, trial = 0) => {
    const f = features(pcm), most = trial || 16 + Math.ceil(pcm.length / RATE * 12)
    const states = (await enc.run({ input_features: new ort.Tensor('float32', f.data, [1, f.frames, MELS]) }, ['last_hidden_state'])).last_hidden_state
    try {
      const free = await write(states, '', most, trial)
      if (trial || free.sure >= UNSURE || !TONGUES.includes(lang)) return free
      const told = await write(states, lang, most)
      return told.text && (told.sure >= free.sure + HINT_AHEAD || !free.text) ? told : free
    } finally { states.dispose?.() }
  }
}

/// Words, or nothing: silence, sound too short to be a word, and whatever the model wasn't sure of are nothing.
export async function words(hear, pcm, lang) {
  if (pcm.length < RATE / 4) return ''
  let loud = 0; for (let i = 0; i < pcm.length; i++) loud += pcm[i] * pcm[i]
  if (Math.sqrt(loud / pcm.length) < 0.0015) return ''
  const got = await hear(pcm, lang)
  if (!got.text || !/\p{L}|\p{N}/u.test(got.text)) return ''
  const ours = !/[^\p{Script=Latin}\p{Script=Arabic}\p{N}\p{P}\p{Z}\p{S}\p{M}]/u.test(got.text)
  return got.sure >= (ours ? SURE : SURE_ELSE) ? got.text : ''
}

// Fetching

const all = async (place, f) => {
  const out = new Uint8Array(f.size)
  for (let at = 0, i = 0; at < f.size; i++) { const b = await place.get(`${f.name}#${i}`); if (!b || at + b.byteLength > f.size) return null; out.set(new Uint8Array(b), at); at += b.byteLength }
  return out
}
const forget = async (place, f) => { await place.drop(f.name).catch(() => {}); for (let i = 0; i <= f.size / PIECE; i++) await place.drop(`${f.name}#${i}`).catch(() => {}) }
/// One file, `{ name, url, size, sha256 }`: what is kept of it in `place`, then the rest from where it broke off, piece
/// by piece. `said(bytes)` hears of each step.
export async function fetchFile(place, f, from, said = () => {}) {
  if (await place.get(f.name).catch(() => null) === f.size) { const b = await all(place, f); if (b) { said(f.size); return b } }
  let have = 0, pieces = 0
  for (; ; pieces++) { const b = await place.get(`${f.name}#${pieces}`).catch(() => null); if (!b || b.byteLength !== PIECE) break; have += PIECE }
  // A line that gives nothing for a while has broken off, though nobody said so.
  const stop = new AbortController(); let still = null; const alive = () => { clearTimeout(still); still = setTimeout(() => stop.abort(), STILL) }
  const url = from ? from + f.name : f.url, ask = range => fetch(url, { redirect: 'follow', cache: 'no-store', signal: stop.signal, ...(range ? { headers: { Range: `bytes=${have}-` } } : {}) }).catch(() => null)
  alive()
  let r = have ? await ask(true) : null
  // A server that doesn't give a part gives all of it again.
  if (r?.status !== 206) { have = 0; pieces = 0; if (r?.status !== 200) r = await ask(false) }
  if (!r || !r.ok) { clearTimeout(still); throw new Error('No connection. Heme will try again later.') }
  said(have)
  const from_ = r.body.getReader(); let buf = new Uint8Array(PIECE), fill = 0
  const keep = async n => { try { await place.put(`${f.name}#${pieces++}`, buf.slice(0, n).buffer) } catch { throw new Error('There is not enough room on this device.') } have += n; fill = 0 }
  for (;;) {
    let step; try { step = await from_.read() } catch { clearTimeout(still); throw new Error('The connection broke off. Heme will go on from there later.') }
    alive()
    if (step.done) break
    for (let at = 0; at < step.value.length;) {
      const n = Math.min(PIECE - fill, step.value.length - at); buf.set(step.value.subarray(at, at + n), fill); fill += n; at += n
      if (fill === PIECE) await keep(PIECE)
    }
    said(have + fill)
    if (have + fill > f.size) break
  }
  clearTimeout(still)
  // Some lines end early without saying that they broke. The whole pieces stay, the rest comes next time.
  if (have + fill < f.size) throw new Error('The connection broke off. Heme will go on from there later.')
  if (fill) await keep(fill)
  buf = null
  const b = have === f.size ? await all(place, f) : null
  if (!b || await sha256(b) !== f.sha256) { await forget(place, f); throw new Error('What came was not what Heme asked for, so it was thrown away.') }
  await place.put(f.name, f.size)
  return b
}
/// Fetches what is missing of a set, checks each file, keeps it. `from` replaces the addresses in tests: the same
/// names under it. `said(done, of)` hears how many bytes are here.
export async function fetchAll(place, set, from, said = () => {}) {
  const out = {}, of = SETS[set].reduce((n, f) => n + f.size, 0); let before = 0
  for (const f of SETS[set]) { out[f.name] = await fetchFile(place, f, from, n => said(before + n, of)); before += f.size }
  return out
}

/// Which set this device takes, and whether its graphics chip does the reckoning.
export async function choose() {
  let chip = null
  try { chip = await globalThis.navigator?.gpu?.requestAdapter() } catch { }
  return { gpu: !!chip, set: chip?.features?.has('shader-f16') ? 'half' : 'whole' }
}

/// The jobs, one at a time in the order they came: `handle({id, kind, lang, wav, from})` answers through
/// `answer({id, ok, text})`, and says how far a fetch is through `answer({id, part, of})`. A test may say which set it
/// `want`s, as `{ set, gpu }`.
export function helper(answer) {
  let ready = null, chain = Promise.resolve()
  const place = shelf()
  const get = (id, from, want) => ready ??= (async () => {
    const { gpu, set } = want ?? await choose(); let last = 0
    const bytes = await fetchAll(place, set, from, (part, of) => { const now = Date.now(); if (now - last > 400 || part === of) { last = now; answer({ id, part, of }) } })
    try {
      const url = URL.createObjectURL(new Blob([bytes['ort.webgpu.mjs']], { type: 'text/javascript' }))
      const got = await import(/* @vite-ignore */ url), ort = got.default ?? got, { enc, dec } = await sessions(ort, bytes, set, gpu)
      const hear = hearer(ort, enc, dec, reader(new TextDecoder().decode(bytes['tokenizer.json'])), set === 'half')
      // Three seconds of sound and twelve words, as a short sentence has: the first time the graphics chip is taught its work, the second is how long it takes.
      const tone = Float32Array.from({ length: 3 * RATE }, (_, i) => 0.2 * Math.sin(i * (0.05 + 0.03 * Math.sin(i / 2500))) * Math.sin(i / 1500) ** 2)
      await hear(tone, '', 12); const t = Date.now(); await hear(tone, '', 12)
      return { hear, ms: Date.now() - t }
    } catch { throw new Error("This device can't run the helper that hears. Typing always works.") }
  })().catch(e => { ready = null; throw e })
  // Several sentences may wait, as in a call: each is answered in its turn. One the kernel no longer wants is
  // answered with nothing, and costs no reckoning.
  const dropped = new Set()
  return ({ id, kind, lang, wav, from, want }) => {
    if (kind === 'stop') { dropped.add(String(id)); return }
    chain = chain.then(async () => {
      try {
        if (dropped.delete(String(id))) return answer({ id, ok: false, text: '' })
        if (kind === 'ask') { const { gpu, set } = await choose(); return answer({ id, ok: true, text: `${megabytes(set)} ${gpu ? 1 : 0}` }) }
        if (kind === 'get') { const { ms } = await get(id, from, want); return answer({ id, ok: true, text: `ready ${ms}` }) }
        if (!ready) return answer({ id, ok: false, text: 'The helper is not here yet.' })
        const { hear } = await ready
        answer({ id, ok: true, text: await words(hear, sound(wav), lang) })
      } catch (e) { answer({ id, ok: false, text: String(e.message || e).slice(0, 200) }) }
    })
  }
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  const handle = helper(m => postMessage(m))
  self.onmessage = ev => handle(ev.data)
}
