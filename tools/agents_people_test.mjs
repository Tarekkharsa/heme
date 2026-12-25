// Agents in hand, played by people: a computer whose real companion talks to a stand-in of T3 Code (tools/agents_fake.mjs),
// a phone and a round watch of the same circle, all three the real kernel in Node. The phone asks what the agents do in
// five languages, reads a question and answers it with a finger, sees a whole command it cannot approve, starts an agent
// with a pass after a card, and stops one. Frames go straight from one kernel to the others, as the hub would pass them.
// `node tools/agents_people_test.mjs` after tools/build-core.sh. Pictures go to out/shots/agents-*.png.
// Nothing touches the real home folder or the real T3 Code: the companion runs with a home folder of the test's own.
import { spawn } from 'child_process'
import crypto from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { png } from './person.mjs'
import { startAgents } from './agents_fake.mjs'

const root = path.resolve(import.meta.dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heme-agents-people-'))
const shots = `${root}/out/shots`; fs.mkdirSync(shots, { recursive: true })
const sleep = t => new Promise(r => setTimeout(r, t))
let bad = 0; const check = (n, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + n); if (!ok) { bad++; console.log(String(more).split('\n').filter(l => l.trim()).join('\n').slice(0, 4000)) } }
const until = async (f, t = 8000) => { const end = Date.now() + t; for (;;) { const r = await f(); if (r || Date.now() > end) return r; await sleep(40) } }
const flat = t => (t ?? '').replace(/[│╭╮╰╯─▐▌]/g, ' ').replace(/\s+/g, ' ')
/// Arabic stands on the screen in the order it is seen, from the right.
const seen = (text, s) => flat(text).includes(s) || flat(text).includes([...s].reverse().join(''))

// T3 Code, played: three agents, one asks, one wants to run a command, one works.
const fake = await startAgents()
fake.thread({ title: 'Fix the gate', items: [{ type: 'user_message', text: 'Fix the gate.' }, { type: 'assistant_message', text: 'I am reading gate.js now.' }] })
fake.thread({ title: 'Paint the fence', status: 'waiting', items: [{ type: 'assistant_message', text: 'Which colour?' }],
  pending: { requestId: 'req-1', questions: [{ id: 'q1', header: 'Colour', question: 'Which colour should the fence be?', options: [{ label: 'Green', description: '' }, { label: 'White', description: '' }] }] } })
fake.thread({ title: 'Clean up', status: 'waiting', projectId: 'proj-shop', items: [{ type: 'command', status: 'waiting', commandInput: 'rm -rf build && npm run deploy -- --prod --force' }], approval: { kind: 'command' } })
const toolCalls = name => fake.calls.filter(c => c.name === name)

// The companion's home folder: T3 Code's address, Heme's key from it, and the agents' actions allowed.
const home = `${dir}/home`
fs.mkdirSync(`${home}/.config/heme`, { recursive: true, mode: 0o700 })
fs.mkdirSync(`${home}/.local/share/heme-companion`, { recursive: true, mode: 0o700 })
const all = ['agents_look', 'agents_watch', 'agent_read', 'agent_answer', 'agent_stop', 'agent_send', 'agent_start']
fs.writeFileSync(`${home}/.config/heme/companion.json`, JSON.stringify({ t3: { url: fake.address }, needs: { t3: true } }), { mode: 0o600 })
fs.writeFileSync(`${home}/.config/heme/hands.json`, JSON.stringify({ actions: Object.fromEntries(all.map(n => [n, { on: true }])) }), { mode: 0o600 })
fs.writeFileSync(`${home}/.local/share/heme-companion/t3-key.json`, JSON.stringify({ url: fake.address, client: 'c', token: fake.token, until: Date.now() + 86400000 }), { mode: 0o600 })
const companion = (args, input) => new Promise(r => {
  const c = spawn(`${root}/companion/heme-companion`, args, { env: { PATH: process.env.PATH, HOME: home, HEME_T3_SECONDS: '5' } })
  const out = []; c.stdout.on('data', d => out.push(d)); c.stderr.on('data', () => {}); c.on('close', status => r({ status, out: Buffer.concat(out) })); c.stdin.end(input)
})

// Three kernels in this process; what one sends, the others get.
const wasm = await WebAssembly.compile(fs.readFileSync(`${root}/out/heme.wasm`))
const devices = []
async function device(name, cols, rows, o = {}) {
  const e = (await WebAssembly.instantiate(wasm, {})).exports; e.__wasm_call_ctors?.()
  const pass = (b, f) => { const p = e.blood_alloc(Math.max(16, b.length), 16) >>> 0; new Uint8Array(e.memory.buffer).set(b, p); return f(p, b.length) }
  let h; pass(Buffer.from(o.body ?? 'pc'), (p, n) => { h = e.heme_boot(cols, rows, BigInt(Date.now()), o.powers ?? 0, p, n) })
  pass(crypto.getRandomValues(new Uint8Array(32)), (p, n) => e.heme_seed(h, p, n)); pass(Buffer.from('127.0.0.1:9'), (p, n) => e.heme_hub(h, p, n)); pass(new Uint8Array(0), (p, n) => e.heme_load(h, p, n, 0))
  if (o.round) e.heme_shape(h, 1)
  e.heme_zone(h, 1440)
  const cap = 1 << 21, buf = e.blood_alloc(cap, 16) >>> 0, out = n => Buffer.from(new Uint8Array(e.memory.buffer, buf, n).slice()), t0 = performance.now()
  let last = 0, up = false
  const d = { name, cols, rows, e, h, jobs: [] }
  d.tick = () => {
    last = Math.max(last + 1, Math.floor(performance.now() - t0) + 1000)
    const want = e.heme_tick(h, BigInt(last))
    if (want & 1) e.heme_save(h, buf, cap)
    if (want & 16) { e.heme_dial(h, buf, cap); up = true; e.heme_linked(h, 1) }
    if (up) for (let n; (n = e.heme_link_out(h, buf, cap));) { const f = out(n); for (const x of devices) if (x !== d) x.frame(f) }
    // A job of the body is the companion's: its answer comes when the companion is done, and the clock goes on meanwhile.
    if (want & 512) for (let n; (n = e.heme_job_out(h, buf, cap));) {
      const q = out(n), nl = q.indexOf(10), [id, kind] = q.subarray(0, nl).toString().split(' ')
      if (kind === 'stop') continue
      d.jobs.push(kind)
      companion([kind], q.subarray(nl + 1)).then(r => pass(r.out, (p, len) => e.heme_job_in(h, +id, r.status === 0 ? 1 : 0, p, len)))
    }
  }
  d.frame = f => pass(f, (p, n) => e.heme_link_in(h, p, n))
  d.key = c => e.heme_key(h, typeof c === 'string' ? c.codePointAt(0) : c, 0)
  d.line = s => { d.key(27); for (const c of s) d.key(c); d.key(13) }
  d.text = () => out(e.heme_text(h, buf, cap)).toString()
  d.resize = (c, r) => { d.cols = c; d.rows = r; e.heme_resize(h, c, r) }
  d.find = re => { const lines = d.text().split('\n'); for (let y = 0; y < lines.length; y++) { const m = re.exec(lines[y]); if (m) return [[...lines[y].slice(0, m.index)].length + Math.floor([...m[0]].length / 2), y] } return null }
  d.tap = async (re) => { const at = d.find(re); if (!at) return false; e.heme_pointer(h, 0, at[0], at[1]); await sleep(60); e.heme_pointer(h, 2, at[0], at[1]); await sleep(300); return true }
  d.shows = (s, t = 8000) => until(() => seen(d.text(), s), t)
  // The kernel paints only cells that changed, so a device keeps its one picture, as a screen does. What changes fades
  // from one frame to the next: a picture waits for the clock to go on before the last frame.
  let screen = null
  d.shot = async (file, cell = 12) => {
    const w = d.cols * cell, ht = d.rows * 2 * cell
    screen ??= { cell, px: e.blood_alloc(w * ht * 4, 16) >>> 0 }
    if (screen.cell !== cell) throw new Error('one size of picture for each device')
    for (let i = 0; i < 10; i++) { e.heme_paint(h, screen.px, w * ht, w, cell, 1); await sleep(60) }
    e.heme_paint(h, screen.px, w * ht, w, cell, 1)
    fs.writeFileSync(file, png(new Uint8Array(e.memory.buffer, screen.px, w * ht * 4), w, ht))
  }
  devices.push(d)
  return d
}
const pc = await device('pc', 110, 34, { body: 'pc', powers: 4 | 8 | 16 })
const phone = await device('android', 40, 36, { body: 'android' })
const watch = await device('wear', 22, 11, { body: 'wear', round: true })
const clock = setInterval(() => { for (const d of devices) d.tick() }, 20)

/// A device of the circle is let use the computer's hands, at a level: 2 answers, 3 also starts and tells.
async function pair(d, level) {
  d.line(`use desk`)
  const b = (await until(() => /\b\d{3} ?\d{3}\b/.exec(pc.text()), 10000))?.[0]
  // On a watch the digits come after a scroll through the card's words.
  if (d.cols < 30) for (let i = 0; i < 8 && !d.text().replace(/\s/g, '').includes(b?.replace(/\s/g, '')); i++) { d.key(0x10002); await sleep(150) }
  const a = (await until(() => /\b\d{3} ?\d{3}\b/.exec(d.text()), 4000))?.[0]
  check(`${d.name}: the same six digits on both`, b && (a === b || (d.cols < 30 && /digits/.test(d.text()))), `${a} ${b}\n${d.text()}`)
  // A small screen's yes counts only once the card was read to its end.
  for (let i = 0; i < 12 && /↓ more/.test(d.text()); i++) { d.key(0x10002); await sleep(150) }
  await sleep(900); d.key('y'); await sleep(500); pc.key(String(level)); await sleep(3000)
}

try {
  // The computer starts a circle, the phone and the watch join it.
  await sleep(1500); pc.line('name desk'); await sleep(300); pc.line('circle new 127.0.0.1:9')
  const link = (await until(() => /http:\/\/127\.0\.0\.1:9\/#[\w-]+/.exec(pc.text()), 10000))?.[0]
  check('the computer starts a circle', link, pc.text())
  const inside = [pc]
  for (const d of [phone, watch]) {
    const b = Buffer.from(link), p = d.e.blood_alloc(Math.max(16, b.length), 16) >>> 0; new Uint8Array(d.e.memory.buffer).set(b, p); d.e.heme_join(d.h, p, b.length)
    await until(() => d.find(/\bjoin {3}/) || inside.some(x => /let this device in/.test(x.text())), 10000); if (d.find(/\bjoin {3}/)) d.key('y')
    // A device already inside is asked whether this one may come in, with numbers this one shows too; a watch has them
    // further down its card.
    const asked = await until(() => inside.find(x => /let this device in/.test(x.text())), 20000)
    const n = asked && /\b\d{3} \d{3}\b/.exec(asked.text())?.[0]
    check(`${d.name}: comes into the circle, asked on a device already in it`, n && (d.cols < 30 || d.text().includes(n)), `${n}\n${asked?.text()}\n${d.text()}`)
    await sleep(900); asked?.key('y'); await sleep(2500)
    inside.push(d)
  }
  pc.line('hands on'); await sleep(1500)
  await pair(phone, 3)
  await pair(watch, 2)
  // Two questions wait: the watch shows one quiet line for both, and makes no sound.
  check('the watch has a quiet mark for the two questions, one line for both', await watch.shows('2 agents ask you something', 20000), watch.text())
  await watch.shot(`${shots}/agents-mark-watch.png`, 14)

  // What are my agents doing?
  phone.line('What are my agents doing?')
  check('"What are my agents doing?" shows them, from T3 Code through the computer', await phone.shows('Paint the fence', 20000) && await phone.shows('One is working, 2 ask you something.'), phone.text())
  check('the list came by the sealed way, and the companion asked T3 Code', toolCalls('t3_thread_list').length > 0 && pc.jobs.includes('do'), pc.jobs)
  await sleep(1200); await phone.shot(`${shots}/agents-view-phone.png`)

  // A question, read to its end, answered with a finger.
  await phone.tap(/Paint the fence/)
  check('a tap shows the question under the agent\'s name, in its own words', await phone.shows('“Which colour should the fence be?”') && seen(phone.text(), 'asks, in its own'), phone.text())
  await sleep(1000); await phone.shot(`${shots}/agents-question-phone.png`)
  await sleep(800)
  await phone.tap(/→ “Green”/)
  check('a finger on "Green" answers that question, by its id', await until(() => fake.find('thr-2').answered?.q1 === 'Green', 15000), JSON.stringify(fake.find('thr-2')) + '\n' + phone.text())
  check('and the phone says so', await phone.shows('Answered “Green”.', 10000), phone.text())

  // A command it wants to run: all of it, and only T3 Code on the computer can say yes.
  phone.key(27); await sleep(500); phone.line('show my agents'); await phone.shows('Clean up', 15000); await sleep(1000)
  await phone.tap(/Clean up/)
  check('a command is shown whole, with no yes, and "No: stop it"', await phone.shows('--prod --force') && await phone.shows('Only T3 Code on desk can say yes') && seen(phone.text(), 'No: stop it'), phone.text())
  await sleep(1000); await phone.shot(`${shots}/agents-command-phone.png`)

  // Starting one asks for the place, the task, the pass, and a card: it costs money.
  phone.key(27); await sleep(500); phone.line('start an agent in garden')
  check('"start an agent in garden" asks what it should do', await phone.shows('“garden”', 10000), phone.text())
  phone.line('Plant tomatoes along the south fence')
  check('the pass in a sentence a person understands', await phone.shows('It may work in “garden” for 2 hours, and asks before it runs commands or changes files.', 10000), phone.text())
  await sleep(1000); await phone.shot(`${shots}/agents-pass-phone.png`)
  await sleep(800); await phone.tap(/Start it/)
  check('a card says what it may do and that it costs money, and nothing started yet', await phone.shows('This costs money', 10000) && toolCalls('t3_thread_launch').length === 0, phone.text())
  await sleep(1000); await phone.shot(`${shots}/agents-card-phone.png`)
  await sleep(900); phone.key('y')
  check('yes starts it in garden, asking before commands', await until(() => toolCalls('t3_thread_launch').length === 1, 20000) && fake.threads.at(-1).runtimeMode === 'approval-required' && fake.threads.at(-1).projectId === 'proj-garden', JSON.stringify(fake.calls.slice(-3)) + '\n' + phone.text())
  const passes = JSON.parse(fs.readFileSync(`${home}/.local/share/heme-companion/agent-passes.json`, 'utf8') || '[]')
  const kept = passes.passes ?? []
  check('the computer keeps its pass, ending in two hours', kept.length === 1 && Math.abs(kept[0].until - Date.now() - 2 * 3600_000) < 120_000, JSON.stringify(passes))

  // One tap stops it.
  phone.key(27); await sleep(500); phone.line('show my agents'); await phone.shows('Plant tomatoes', 20000); await sleep(1000)
  await phone.tap(/Plant tomatoes/)
  check('its pass is said in words', await phone.shows('Its pass: it may work in “garden” until', 8000), phone.text())
  await sleep(1000); await phone.shot(`${shots}/agents-pass-seen-phone.png`)
  await sleep(800); await phone.tap(/Stop it/)
  check('one tap stops it', await until(() => toolCalls('t3_thread_interrupt').length === 1, 15000), JSON.stringify(fake.calls.slice(-3)))

  // The watch, which may only answer: it sees the same in a few words.
  watch.line('show my agents')
  check('a round watch shows them', await watch.shows('ask', 20000), watch.text())
  await sleep(1200); await watch.shot(`${shots}/agents-view-watch.png`, 14)

  // The computer itself.
  pc.key(27); await sleep(300); pc.line('show my agents')
  check('the computer shows them too', await pc.shows('Fix the gate', 20000), pc.text())
  await sleep(1200); await pc.shot(`${shots}/agents-view-computer.png`, 10)
  pc.key(27)

  // Four more languages on the phone.
  for (const [lang, word, said, sum] of [
    ['de', 'Deutsch', 'Was machen meine Agenten?', 'fragen Sie etwas'],
    ['fr', 'français', 'que font mes agents', 'vous posent une question'],
    ['es', 'español', '¿Qué hacen mis agentes?', 'le preguntan algo'],
    ['ar', 'العربية', 'ماذا يفعل وكلائي', 'يسألونك شيئاً'],
  ]) {
    phone.key(27); await sleep(300); phone.line(word); await sleep(3000)
    phone.line(said)
    check(`${lang}: "${said}" shows them, in ${word}`, await phone.shows(sum, 20000) || (fake.threads.filter(t => t.pending || t.approval).length < 2 && await phone.shows('Clean up', 1000)), phone.text())
    await sleep(1000); await phone.shot(`${shots}/agents-view-${lang}-phone.png`)
  }
  phone.key(27); phone.line('English'); await sleep(2000)
} finally {
  clearInterval(clock)
  await fake.close().catch(() => {})
  // A pass left the companion's watcher behind: it is this test's own.
  for (const p of fs.readdirSync('/proc').filter(p => /^\d+$/.test(p))) try {
    if (fs.readFileSync(`/proc/${p}/cmdline`, 'utf8').includes('heme-companion\0passes') && fs.readFileSync(`/proc/${p}/environ`, 'utf8').includes(`HOME=${dir}`)) process.kill(Number(p))
  } catch {}
  await sleep(400); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
}
console.log('failed:', bad)
process.exit(bad ? 1 : 0)
