// The files of Heme's own ears, and sentences said aloud to try them with: what `node tools/ears_web_test.mjs real`
// needs. Not part of the normal round: it fetches about 1.3 GB, once.
//
//   node tools/ears_files.mjs
//
// Into out/ai/ears goes what body/web/ears.js would fetch for a person, both sets, each file checked by its SHA-256.
// Into out/ai/voices go five natural voices, one for each language Heme speaks (Piper voices, VITS in ONNX, from
// rhasspy/piper-voices on Hugging Face). They say the sentences below into out/ai/said as 16 kHz WAV files, run by the
// same ONNX Runtime the ears use. A voice is told the sounds of a sentence, not its letters: those are written here as
// espeak-ng 1.52 gives them (`espeak-ng -q --ipa -v VOICE "sentence"`), so nothing else has to be installed.
import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { spawnSync } from 'child_process'
import { SETS } from '../body/web/ears.js'

const root = path.resolve(import.meta.dirname, '..'), ears = `${root}/out/ai/ears`, voices = `${root}/out/ai/voices`, said = `${root}/out/ai/said`
const PIPER = 'https://huggingface.co/rhasspy/piper-voices/resolve/6f75de497640247e030d7607ac2a5fe335b6f8e9/'
const VOICES = {
  en: { name: 'en_US-lessac-medium', at: 'en/en_US/lessac/medium/', sha256: '5efe09e69902187827af646e1a6e9d269dee769f9877d17b16b1b46eeaaf019f', json: 'efe19c417bed055f2d69908248c6ba650fa135bc868b0e6abb3da181dab690a0' },
  ar: { name: 'ar_JO-kareem-medium', at: 'ar/ar_JO/kareem/medium/', sha256: '4b8adef5312e5fce20abb2b10a2426f423b83a662e1dbb32aa12127a4af38bca', json: '09f4f2134f392f7bd006708252bead7e0b836c51d368df0133dbd0f8efce3f22' },
  de: { name: 'de_DE-thorsten-medium', at: 'de/de_DE/thorsten/medium/', sha256: 'fd270eb3d1ebf91d763f8a0f949b1b1bebdfefaea18c3aaf8577dd34536e064f', json: 'e5bb7410dcbbcc0be6f4544f6bc66612b315ab5cb3099ec44bb46d860bc7cca9' },
  fr: { name: 'fr_FR-siwis-medium', at: 'fr/fr_FR/siwis/medium/', sha256: 'b1d946fd68d0347155fa59bce0a018924abbef3c1561181db45ca463d83963ef', json: '3b3efdbcdcae930c40d8255527170ec5c87bf05e510b67f53d75fd028df40f43' },
  es: { name: 'es_ES-davefx-medium', at: 'es/es_ES/davefx/medium/', sha256: 'd2c9224e122321aac3c33343957fff4d0f465226cb74c66b0f520ca3f8c0dd07', json: '7d82d069eccca0f87963bd23c33166fe1ef6d24a6b231543931bfe692397f256' },
}
/// What is said: the language, the sentence as Heme should read it, and its sounds.
export const SAID = [
  ['en', 'show me the clock', 'ʃˈoʊ mˌiː ðə klˈɑːk'],
  ['en', 'add butter to the shopping list', 'ˈæd bˈʌɾɚ tə ðə ʃˈɑːpɪŋ lˈɪst'],
  ['ar', 'أرني الساعة', 'ʔˈarinˌiː ʔasssˈaːʕatˌa'],
  ['ar', 'أضف الزبدة إلى قائمة التسوق', 'ʔˈadˤi.fˌi ʔazzˈuːbdatˌa ʔˈilaː qaːʔˈimatˌi ʔattːsaˈuuːqˌi'],
  ['de', 'zeig mir die Uhr', 'tsˈaɪk miːɾ diː ˈuːɾ'],
  ['de', 'füge Butter zur Einkaufsliste hinzu', 'fˈyːɡə bˈʊtɜ tsuːɾ ˈaɪnkaʊfslˌɪstə hɪntsˈuː'],
  ['fr', 'montre-moi l\'horloge', 'mˈɔ̃tʁmwˌa lɔʁlˈɔʒ'],
  ['fr', 'ajoute du beurre à la liste de courses', 'aʒˈut dy- bˈœʁ a la- lˈist də- kˈuʁs'],
  ['es', 'muéstrame el reloj', 'mwˈestɾame el relˈox'],
  ['es', 'añade mantequilla a la lista de la compra', 'aɲˈaðe mˌantekˈiʎa a la lˈista ðe la kˈompɾa'],
]

const sha = f => new Promise((ok, bad) => { const h = crypto.createHash('sha256'); fs.createReadStream(f).on('data', d => h.update(d)).on('end', () => ok(h.digest('hex'))).on('error', bad) })
/// One file, by curl where there is one: it goes on where it broke off.
async function fetched(file, url, sha256) {
  if (fs.existsSync(file) && await sha(file) === sha256) return
  console.log('fetching', path.basename(file))
  if (spawnSync('curl', ['-L', '--fail', '-sS', '-C', '-', '-o', file + '.part', url], { stdio: 'inherit' }).status !== 0) {
    const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`)
    fs.writeFileSync(file + '.part', new Uint8Array(await r.arrayBuffer()))
  }
  if (await sha(file + '.part') !== sha256) { fs.rmSync(file + '.part'); throw new Error(`${path.basename(file)} is not the file that was asked for`) }
  fs.renameSync(file + '.part', file)
}

if (process.argv[1] === import.meta.filename) {
  for (const d of [ears, voices, said]) fs.mkdirSync(d, { recursive: true })
  for (const f of [...SETS.half, ...SETS.whole]) await fetched(`${ears}/${f.name}`, f.url, f.sha256)
  for (const v of Object.values(VOICES)) { await fetched(`${voices}/${v.name}.onnx`, `${PIPER}${v.at}${v.name}.onnx`, v.sha256); await fetched(`${voices}/${v.name}.onnx.json`, `${PIPER}${v.at}${v.name}.onnx.json`, v.json) }

  const got = await import(`${ears}/ort.webgpu.mjs`), ort = got.default ?? got
  ort.env.wasm.wasmBinary = fs.readFileSync(`${ears}/ort.asyncify.wasm`); ort.env.wasm.numThreads = 1
  // From the voice's 22,050 a second to the microphone's 16,000, through a windowed sinc.
  function to16k(x, rate) {
    const ratio = rate / 16000, n = Math.floor(x.length / ratio), y = new Float32Array(n), half = 16, cut = Math.min(1, 1 / ratio)
    for (let i = 0; i < n; i++) {
      const c = i * ratio; let s = 0, w = 0
      for (let j = Math.max(0, Math.ceil(c - half / cut)); j <= Math.min(x.length - 1, Math.floor(c + half / cut)); j++) { const t = (j - c) * cut, k = (t === 0 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t)) * (0.5 + 0.5 * Math.cos(Math.PI * t / half)); s += x[j] * k; w += k }
      y[i] = w ? s / w : 0
    }
    return y
  }
  const list = []
  for (const [lang, v] of Object.entries(VOICES)) {
    const cfg = JSON.parse(fs.readFileSync(`${voices}/${v.name}.onnx.json`)), map = cfg.phoneme_id_map
    const voice = await ort.InferenceSession.create(new Uint8Array(fs.readFileSync(`${voices}/${v.name}.onnx`)), { executionProviders: ['wasm'] })
    for (const [i, [, text, sounds]] of SAID.filter(s => s[0] === lang).entries()) {
      const ids = [...map['^'], ...map['_']]; for (const c of sounds.normalize('NFD')) if (map[c]) ids.push(...map[c], ...map['_']); ids.push(...map['$'])
      const out = await voice.run({ input: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]), input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
        scales: new ort.Tensor('float32', Float32Array.from([cfg.inference.noise_scale, cfg.inference.length_scale, cfg.inference.noise_w]), [3]) })
      const x = to16k(out.output.data, cfg.audio.sample_rate), b = Buffer.alloc(44 + x.length * 2), file = `${lang}-${i}.wav`
      b.write('RIFF'); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40)
      for (let k = 0; k < x.length; k++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(x[k] * 32767))), 44 + k * 2)
      fs.writeFileSync(`${said}/${file}`, b); list.push({ lang, file, text, seconds: +(x.length / 16000).toFixed(2), voice: v.name })
    }
    await voice.release()
  }
  fs.writeFileSync(`${said}/said.json`, JSON.stringify(list, null, 1))
  console.log(`${list.length} sentences said into out/ai/said`)
  process.exit(0)
}
