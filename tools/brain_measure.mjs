// How well does a small model understand what people say to a browser that stands alone? The sentences of
// tools/brain_said.mjs, in five languages, are said to the real kernel as a page boots it; what the rules don't know
// goes to the model exactly as body/web/brain.js would ask it (the same question, the same grammar), and the kernel
// reads the answer and does it. The verdict is read from the ledger and from what Heme said: the kernel is the judge.
//
//   node tools/brain_measure.mjs --engine DIR --gguf FILE [--threads 4] [--lang en,ar] [--free] [--json OUT] [-v]
//
// DIR holds llama.cpp's server, the engine that the page runs as wasm. `--free` asks without the grammar, to see
// what the grammar is worth. The seconds are this computer's processor, not a browser's: tools/brain_web_test.mjs
// measures those.
import fs from 'fs'
import os from 'os'
import path from 'path'
import http from 'http'
import { spawn } from 'child_process'
import { person } from './person.mjs'
import { SAID, HELD, speaks } from './brain_said.mjs'
import { asks, TOO_MUCH } from '../body/web/brain.js'

const arg = n => { const i = process.argv.indexOf(n); return i < 0 ? null : process.argv[i + 1] }
const flag = n => process.argv.includes(n)
export const WALL = 1_797_750_000_000, BRAIN = 2147483648

// The ledger, read as core/store.blood writes it: the files as they stand.
function filesOf(bytes) {
  const b = Buffer.from(bytes), n0 = b.readUInt32LE(4), L = b.subarray(40, 40 + n0); let p = 0
  const r32 = () => { const v = L.readUInt32LE(p); p += 4; return v }
  const text = () => { const n = r32(), s = L.subarray(p, p + n).toString('utf8'); p += n; return s }
  const file = () => { const t = L[p++]; if (!t) return null; return { path: text(), text: text() } }
  const magic = r32(), n = r32(), files = new Map()
  if (magic === 0x32454d48) { p += 8 + 32; for (let k = r32(); k--;) { const f = file(); files.set(f.path, f.text) } }
  for (let i = 0; i < n; i++) {
    p += 8; const verb = L[p++]; text(); const where = text(); text(); file(); const now = file(); p += 32
    if (verb <= 3) { if (now) files.set(where, now.text); else files.delete(where) }
  }
  return files
}
const answer = p => p.parts().split('\n').filter(l => l.startsWith('said\t')).map(l => l.slice(5)).join(' ').replace(/\s+/g, ' ').trim()

/// A person at a page with a model of its own that is ready: the yes was given before.
export async function page(lang, model) {
  let pending = null
  const p = await person({ cols: 100, rows: 34, body: 'browser', powers: 2 | 2048 | 8192 | BRAIN, wall: WALL, model: q => { pending = q; return null }, job: kind => kind === 'brain' ? [1, 'ready'] : undefined })
  const note = s => { const b = new TextEncoder().encode(s), at = p.e.blood_alloc(Math.max(16, b.length), 16) >>> 0; new Uint8Array(p.e.memory.buffer).set(b, at); p.e.heme_note(p.h, at, b.length) }
  // The yes is the person's own: asked for by words, answered with a key of this device. Then the body says it is ready.
  note('@language ' + lang); p.tick(3); p.paste('get an AI\n'); p.tick(5)
  if (!/An AI on this device|ذكاء اصطناعي على هذا الجهاز|Eine KI auf diesem|Une IA sur cet|Una IA en este/.test(p.parts())) throw new Error('the question about the AI was not shown:\n' + p.parts())
  p.key(121); p.wait(2000)
  const settle = async on => {
    for (let idle = 0, rounds = 0; idle < 20 && rounds < 4;) {
      p.tick(5)
      if (pending != null) { const q = pending; pending = null; rounds++; p.reply(await model(q, on)); idle = 0 } else idle++
    }
  }
  return { p, settle }
}

export async function run(s, engine, verbose) {
  const on = { asked: [], replies: [], seconds: 0, tokens: 0 }
  const { p, settle } = await page(s.lang, async (q, on) => {
    const t = performance.now(), a = await engine.ask(q); on.seconds += (performance.now() - t) / 1000
    on.asked.push(q); on.replies.push(a.text); on.tokens += a.read ?? 0; return a.text
  })
  const before = filesOf(p.save())
  p.paste(s.say + '\n'); p.tick(3); await settle(on)
  let said = answer(p)
  // The person keeps what is shown: a wish that was understood ends in a thing on the desk. The key that keeps a
  // draft is the same in every language; where nothing waited for it, it was a letter, and it is taken back.
  for (let k = 0; k < 2; k++) {
    const had = filesOf(p.save()).size
    p.key(121); p.wait(800); await settle(on)
    if (filesOf(p.save()).size === had) { p.key(8); break }
    said += ' ' + answer(p)
  }
  p.wait(1500)
  const after = filesOf(p.save()), fresh = [], changed = []
  for (const [k, v] of after) if (before.get(k) !== v) { changed.push(k); if (k.startsWith('widgets/') && !before.has(k)) fresh.push({ name: k.slice(8), kind: (v.match(/^widget (\S+)/) ?? [])[1] ?? '', text: v + '\n' + (after.get('state/' + k.slice(8)) ?? '') }) }
  if (verbose) console.log('      ' + on.replies.map(r => r.replace(/\n/g, ' ⏎ ')).join(' || ').slice(0, 300) + '\n      said: ' + said.slice(0, 260) + '\n      changed: ' + changed.filter(k => !/^(glass|private)\//.test(k)).join(' '))
  return { ...on, said, fresh, changed, after, opened: p.opened }
}

/// right, wrong (something else was done, or something false was said), or nothing.
export function verdict(s, r) {
  const said = r.said, reply = r.replies.join('\n'), spoke = /^SAY /m.test(reply) || r.asked.length === 0
  const things = r.fresh.filter(f => !/^(answer|question)/.test(f.kind))
  if (s.made) {
    const fit = things.filter(f => s.made.test(f.text))
    // A thing with words from the examples in it was copied, not understood.
    if (fit.length && (!s.holds || fit.some(f => s.holds.test(f.text)))) return things.length === fit.length && !(s.lacks && fit.some(f => s.lacks.test(f.text))) ? 'right' : 'wrong'
    if (s.answered && /\d/.test(said) && !things.length) return 'right'
    return things.length ? 'wrong' : 'nothing'
  }
  if (s.does) {
    const did = r.changed.includes(s.does) && (!s.heard || s.heard.test(said))
    return did ? (things.length ? 'wrong' : 'right') : things.length ? 'wrong' : 'nothing'
  }
  if (things.length) return 'wrong'
  if (!spoke || said === '') return 'nothing'
  // What the model said stands under Heme's own words for it; the model's line is what is judged.
  const line = (reply.match(/^SAY (.*)$/m) ?? [])[1] ?? said
  if (s.no) return s.no.test(line) ? 'right' : 'wrong'
  if (s.says && !s.says.test(line)) return 'wrong'
  // The right answer in another language than the person's is no answer to them.
  if (s.own !== false && !speaks(s.lang, line)) return 'nothing'
  return 'right'
}

/// llama.cpp's server on a socket in a folder of ours and on no network, asked as the page's worker asks its engine.
export async function engineOf(dir, gguf, threads, free, shape = asks) {
  const exe = fs.readdirSync(dir, { recursive: true }).map(f => path.join(dir, f)).find(f => path.basename(f) === 'llama-server')
  if (!exe) throw new Error(`no llama-server under ${dir}`)
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'heme-brain-')), socket = `${tmp}/think.sock`
  const child = spawn(exe, ['-m', gguf, '--host', socket, '-c', '8192', '-np', '1', '-t', String(threads), '--no-ui', '--no-slots', '--log-disable', '--offline', '--reasoning', 'off'], { stdio: 'ignore' })
  const post = (where, body, seconds) => new Promise((resolve, reject) => {
    const q = http.request({ socketPath: socket, path: where, method: body ? 'POST' : 'GET', headers: body ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } : {}, signal: AbortSignal.timeout(seconds * 1000) }, s => { const all = []; s.on('data', d => all.push(d)).on('end', () => resolve({ status: s.statusCode, text: Buffer.concat(all).toString() })) })
    q.on('error', reject); q.end(body)
  })
  for (let k = 0; ; k++) {
    if (child.exitCode != null || k > 600) throw new Error('the model did not start')
    if (await post('/health', undefined, 5).then(r => r.status === 200, () => false)) break
    await new Promise(r => setTimeout(r, 300))
  }
  return {
    stop() { child.kill('SIGKILL'); fs.rmSync(tmp, { recursive: true, force: true }) },
    async ask(q) {
      const wanted = shape(q)
      if (!wanted) return { text: TOO_MUCH }
      if (free) delete wanted.grammar
      const { status, text } = await post('/v1/chat/completions', JSON.stringify(wanted), 240).catch(e => ({ status: 0, text: String(e) }))
      if (status !== 200) return { text: 'FAIL The AI did not answer: ' + text.slice(0, 200) }
      const got = JSON.parse(text)
      return { text: got.choices?.[0]?.message?.content ?? '', read: got.usage?.prompt_tokens }
    },
  }
}

if (process.argv[1]?.endsWith('brain_measure.mjs')) {
  if (!arg('--gguf') || !arg('--engine')) { console.log('usage: node tools/brain_measure.mjs --engine DIR --gguf FILE [--threads 4] [--lang en,ar] [--free] [--json OUT] [-v]'); process.exit(2) }
  const langs = arg('--lang')?.split(','), engine = await engineOf(arg('--engine'), arg('--gguf'), +(arg('--threads') ?? 4), flag('--free')), rows = []
  try {
    for (const s of process.argv.includes('--held') ? HELD : SAID) {
      if (langs && !langs.includes(s.lang)) continue
      const r = await run(s, engine, flag('-v')), got = verdict(s, r), kind = s.made || s.does ? 'deed' : s.no ? 'no' : 'answer'
      rows.push({ lang: s.lang, kind, got, model: r.asked.length > 0, seconds: +r.seconds.toFixed(2), say: s.say, reply: r.replies.join(' ⏎ '), said: r.said.slice(0, 300) })
      console.log(`${got === 'right' ? 'ok   ' : got === 'wrong' ? 'WRONG' : 'miss '} ${s.lang} ${kind.padEnd(6)} ${r.asked.length ? r.seconds.toFixed(1).padStart(5) + 's' : ' rules'}  ${s.say.slice(0, 60)}  =>  ${(r.replies.join(' ⏎ ') || r.said).replace(/\n/g, ' ⏎ ').slice(0, 110)}`)
    }
  } finally { engine.stop() }
  const of = f => rows.filter(f), line = (name, rs) => `${name.padEnd(8)} right ${String(rs.filter(r => r.got === 'right').length).padStart(2)} of ${String(rs.length).padStart(2)}, wrong ${rs.filter(r => r.got === 'wrong').length}, nothing ${rs.filter(r => r.got === 'nothing').length}`
  console.log('')
  for (const l of [...new Set(rows.map(r => r.lang))]) console.log(line(l, of(r => r.lang === l)) + '   deeds ' + of(r => r.lang === l && r.kind === 'deed' && r.got === 'right').length + '/' + of(r => r.lang === l && r.kind === 'deed').length + ', answers ' + of(r => r.lang === l && r.kind === 'answer' && r.got === 'right').length + '/' + of(r => r.lang === l && r.kind === 'answer').length + ', honest no ' + of(r => r.lang === l && r.kind === 'no' && r.got === 'right').length + '/' + of(r => r.lang === l && r.kind === 'no').length)
  console.log(line('all', rows))
  const secs = of(r => r.model).map(r => r.seconds).sort((a, b) => a - b)
  console.log(`the model was asked ${secs.length} times; seconds on this processor: first ${of(r => r.model)[0]?.seconds ?? 0}, median ${secs[secs.length >> 1] ?? 0}, longest ${secs[secs.length - 1] ?? 0}`)
  if (arg('--json')) fs.writeFileSync(arg('--json'), JSON.stringify(rows, null, 1))
}
