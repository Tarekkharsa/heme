// Fetches what the model in the page is made of into out/ai/brain, checks each file against its SHA-256, and with
// --pin writes the table of pieces into body/web/brain.js: the page then takes nothing but exactly these bytes.
// The tests and the measuring read the files from out/ai/brain, so nothing is fetched twice.
//   node tools/brain_get.mjs [--pin] [--only engine,model] [--have DIR]
// --have names a folder with files that are here already (by their name below); one with the right bytes is used.
import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { fileURLToPath } from 'url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), OUT = path.join(ROOT, 'out/ai/brain'), PIECE = 16 << 20
const ENGINE = 'https://cdn.jsdelivr.net/npm/@wllama/wllama@4.1.0/esm/', HF = 'https://huggingface.co/'
/// Each file with the release it belongs to; the engine's two are those of the npm package @wllama/wllama 4.1.0. A new model or engine is a new line here, a run with --pin, and the
/// measuring of tools/brain_measure.mjs before it goes out.
export const WANTED = {
  engine: [
    { name: 'wllama.js', url: ENGINE + 'index.min.js', size: 117737, sha256: '2ecbe275d43cfcfb853d431dc4a988bfb39252410b4d647f51db867aa7d117c7' },
    { name: 'wllama.wasm', url: ENGINE + 'wasm/wllama.wasm', size: 10126184, sha256: '4479bbad00e1d88b434c846313ceac3e47b4fb96107e691546e78ea3d99f62f5' },
  ],
  model: [{ name: 'model.gguf', url: HF + 'google/gemma-4-E2B-it-qat-q4_0-gguf/resolve/675cff42a74c774d6cb76f76d8eacb49b48c9b93/gemma-4-E2B_q4_0-it.gguf', size: 3349516256, sha256: 'fa401b55b07ee70a54c6dae3903c783a6e65064312529ea57175cb5f8dec6634' }],
}
/// The sums of a file: all of it, and each piece of 16 MiB.
export function sums(file) {
  const fd = fs.openSync(file, 'r'), all = crypto.createHash('sha256'), pieces = [], buf = Buffer.alloc(PIECE)
  try { for (let n; (n = fs.readSync(fd, buf, 0, PIECE)) > 0;) { all.update(buf.subarray(0, n)); pieces.push(crypto.createHash('sha256').update(buf.subarray(0, n)).digest('hex')) } } finally { fs.closeSync(fd) }
  return { sha256: all.digest('hex'), pieces }
}
const right = (file, f) => fs.existsSync(file) && fs.statSync(file).size === f.size && sums(file).sha256 === f.sha256

async function fetched(f, have) {
  const to = path.join(OUT, f.name)
  if (right(to, f)) return to
  if (have && right(path.join(have, f.name), f)) { const from = fs.realpathSync(path.join(have, f.name)); fs.rmSync(to, { force: true }); try { fs.linkSync(from, to) } catch { fs.copyFileSync(from, to) } return to }
  // Goes on where a broken fetch stopped, as the page does.
  let at = fs.existsSync(to + '.part') ? fs.statSync(to + '.part').size : 0
  if (at > f.size) { fs.rmSync(to + '.part'); at = 0 }
  while (at < f.size) {
    const r = await fetch(f.url, { headers: { Range: `bytes=${at}-${Math.min(f.size, at + (64 << 20)) - 1}` } })
    if (r.status !== 206 && !(r.status === 200 && at === 0)) throw new Error(`${f.name}: the server said ${r.status}`)
    const b = Buffer.from(await r.arrayBuffer())
    fs.appendFileSync(to + '.part', b); at += b.length
    process.stdout.write(`\r${f.name}: ${Math.floor(100 * at / f.size)} of 100`)
  }
  process.stdout.write('\n')
  if (!right(to + '.part', f)) { fs.rmSync(to + '.part'); throw new Error(`${f.name}: what came is not what was pinned`) }
  fs.renameSync(to + '.part', to)
  return to
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = n => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : '' }
  const only = (arg('--only') || 'engine,model').split(','), have = arg('--have')
  fs.mkdirSync(OUT, { recursive: true })
  const table = {}
  for (const group of Object.keys(WANTED)) {
    table[group] = []
    for (const f of WANTED[group]) {
      const there = path.join(OUT, f.name)
      if (only.includes(group)) await fetched(f, have)
      // A group that isn't fetched keeps the pieces it has in the page.
      table[group].push(fs.existsSync(there) && right(there, f) ? { name: f.name, url: f.url, size: f.size, pieces: sums(there).pieces } : null)
      console.log(`${f.name}: ${table[group].at(-1) ? 'here, ' + Math.round(f.size / 1e6) + ' MB' : 'not here'}`)
    }
  }
  if (process.argv.includes('--pin')) {
    const file = path.join(ROOT, 'body/web/brain.js'), src = fs.readFileSync(file, 'utf8'), a = src.indexOf('/*FILES*/'), b = src.indexOf('/*END*/')
    const old = (await import(file)).FILES
    const row = f => `{ name: '${f.name}', url: '${f.url.replace(ENGINE, "' + ENGINE + '").replace(HF, "' + HF + '")}', size: ${f.size}, pieces: '${f.pieces.join(' ')}'.split(' ') }`.replace("'' + ", '')
    const lines = Object.keys(table).map(g => `  ${g}: [\n${table[g].map((f, i) => '    ' + row(f ?? old[g][i]) + ',').join('\n')}\n  ],`)
    fs.writeFileSync(file, src.slice(0, a) + `/*FILES*/\nexport const FILES = {\n${lines.join('\n')}\n}\n` + src.slice(b))
    console.log('body/web/brain.js: the table is written')
  }
}
