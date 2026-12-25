// One circle with every kind of body this machine can hold: a computer in a terminal, a phone (Chrome
// with a touch screen, opened from the invitation) and a PC that starts from bare metal in QEMU. All
// run the real kernel and talk through the real hub. Only the helper with ears and hands is played.
import { spawn } from 'child_process'
import net from 'net'
import fs from 'fs'
import os from 'os'
import path from 'path'
const root = path.resolve(import.meta.dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heme-world-')), shots = `${root}/out/shots`
fs.mkdirSync(shots, { recursive: true })
let bad = 0; const check = (n, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + n, ok ? '' : more); if (!ok) bad++ }
const sleep = t => new Promise(r => setTimeout(r, t))
const until = async (f, t = 8000) => { const end = Date.now() + t; for (;;) { const r = await f(); if (r || Date.now() > end) return r; await sleep(50) } }
const read = n => { try { return fs.readFileSync(`${dir}/${n}`, 'utf8') } catch { return '' } }
const put = (n, s, mode = 0o644) => { fs.writeFileSync(`${dir}/${n}`, s, { mode }); return `${dir}/${n}` }
const port = await new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)) }) })
const helper = put('helper', `#!/bin/sh
case $1 in
  ears) cat > ${dir}/sound.wav; cat ${dir}/words;;
  voice) cat > /dev/null; cat ${dir}/answer.wav;;
  offers) cat ${dir}/offers;;
  do) cat >> ${dir}/done; echo >> ${dir}/done; echo "It is open.";;
esac
`, 0o755)
put('offers', '{"name":"open_app","risk":"safe","about":"Opens a program","args":[{"name":"name","about":"its name","max":100}]}\n{"name":"open_url","risk":"ask","about":"Opens a page","args":[{"name":"url","about":"its address","max":500}]}\n')
const wave = (rate, seconds, f) => { const n = Math.round(rate * seconds), b = Buffer.alloc(44 + n * 2); b.write('RIFF'); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(f(i / rate) * 32000), 44 + i * 2); return b }
fs.writeFileSync(`${dir}/answer.wav`, wave(24000, 2, t => 0.3 * Math.sin(t * 2500)))
fs.writeFileSync(`${dir}/mic.wav`, wave(48000, 4, t => 0.5 * Math.sin(t * 2 * Math.PI * 220) * (0.4 + 0.6 * Math.abs(Math.sin(t * 9)))))

const hub = spawn(`${root}/out/heme-hub`, ['--port', port, '--page', `${root}/out/heme.html`, '--letters', 'none'], { stdio: 'ignore' })
const pcProcess = spawn('python3', [`${root}/tools/term_serve.py`, 110, 34, `${root}/out/heme-linux-x64`, '--ledger', `${dir}/pc`, '--companion', helper, '--hub', `127.0.0.1:${port}`, '--no-net'], { stdio: ['pipe', 'pipe', 'inherit'] })
let text = '', answers = []; pcProcess.stdout.on('data', d => { text += d; for (let i; (i = text.indexOf('\n')) >= 0; text = text.slice(i + 1)) answers.shift()(JSON.parse(text.slice(0, i))) })
const pc = o => new Promise(r => { answers.push(r); pcProcess.stdin.write(JSON.stringify(o) + '\n') })
const pcLine = s => pc({ send: ['\x1b', ...s, '\r'] })
const pcShows = async (re, t) => until(async () => re.exec(await pc({})), t)

const chrome = spawn('google-chrome', ['--headless=new', '--password-store=basic', '--no-first-run', '--remote-debugging-port=0', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${dir}/mic.wav`, '--autoplay-policy=no-user-gesture-required', `--user-data-dir=${dir}/chrome`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
process.on('exit', () => chrome.kill()) // also when a test throws
const url = await new Promise(r => { let s = ''; chrome.stderr.on('data', d => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) r(m[0]) }) })
const ws = new WebSocket(url); await new Promise(r => ws.onopen = r)
let id = 0; const waiting = new Map(), errors = []
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { waiting.get(d.id)(d); waiting.delete(d.id) } else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description) }
const raw = (method, params = {}, sessionId) => new Promise(r => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params, sessionId })) })
const { result: { targetId } } = await raw('Target.createTarget', { url: 'about:blank' })
const { result: { sessionId } } = await raw('Target.attachToTarget', { targetId, flatten: true })
const send = (m, p) => raw(m, p, sessionId)
await send('Page.enable'); await send('Runtime.enable')
await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 892, deviceScaleFactor: 2.6, mobile: true }); await send('Emulation.setTouchEmulationEnabled', { enabled: true })
const js = async x => (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true })).result?.result?.value
const shot = async n => fs.writeFileSync(`${shots}/world-${n}.png`, Buffer.from((await send('Page.captureScreenshot')).result.data, 'base64'))
const phone = () => js('window.heme.text?.() ?? ""')
const phoneShows = (re, t) => until(async () => re.exec(await phone()), t)
/// Where words are on the phone's screen, in pixels of the page.
const where = async re => { const lines = (await phone()).trimEnd().split('\n'), all = (await phone()).split('\n').length - 1, y = lines.findIndex(l => re.test(l)); if (y < 0) return null; const x = [...lines[y].slice(0, lines[y].search(re))].length; const box = await js(`(r => [r.x, r.y, r.width, r.height])(document.querySelector('canvas').getBoundingClientRect())`); return [box[0] + (x + 1.5) * box[2] / [...lines[0]].length, box[1] + (y + 0.5) * box[3] / all] }
const touch = (type, p) => send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p[0], y: p[1] }] : [] })
const tap = async re => { const p = await where(re); if (!p) return false; await touch('touchStart', p); await sleep(60); await touch('touchEnd'); await sleep(150); return true }
const type = async s => { for (const c of s) await js(`heme.key(${c === '\n' ? 13 : c.codePointAt(0)})`) }
const say = async words => { put('words', words); const p = await where(/\btalk\b\W*$/); if (!p) return false; await touch('touchStart', p); await sleep(1800); await shot('listening'); await touch('touchEnd'); return true }

try {
  await pc({ wait: ['Nothing here yet'] }); await pcLine('name desk'); await pcLine('circle new')
  const link = (await pcShows(/http:\/\/127\.0\.0\.1:\d+\/#[\w-]+/))?.[0]; check('the computer starts a circle', link)
  await send('Page.navigate', { url: link }); await until(() => js('!!window.heme'))
  await sleep(1500); if (await where(/\bjoin {3}/)) await tap(/\bjoin {3}/)
  // The link alone lets nobody in: the computer asks, and a key there says yes.
  check('the computer asks whether to let the phone in', await pcShows(/let this device in\?/), await pc({}))
  await sleep(1000); await pc({ send: ['y'] })
  check('the phone is in the circle after a yes at the computer', await pcShows(/joined|● /), await pc({}))
  await shot('phone-start')
  // Bare metal, started with the same invitation on its disk.
  const vm = spawn('python3', [`${root}/tools/vm.py`, '--patience=100', '--net', `--join=${link.replace('127.0.0.1', '10.0.2.2')}`, 'x64', shots, 'serial=HEME desktop up', 'wait=45', 'shot=world-metal', 'type=off\n', 'off'], { stdio: ['ignore', 'pipe', 'pipe'] })
  let metal = ''; vm.stdout.on('data', d => metal += d); vm.stderr.on('data', d => metal += d); const ended = new Promise(r => vm.on('exit', r))
  await type('a shopping list with milk and eggs\n'); await phoneShows(/It is kept/); await shot('phone-made')
  check('a widget made on the phone', await phoneShows(/[Kk]ept|─ .* ×/), await phone())
  await pcLine('hands on'); await sleep(1500); await type('use desk\n')
  const a = (await phoneShows(/\b\d{3} ?\d{3}\b/))?.[0], b = (await pcShows(/\b\d{3} ?\d{3}\b/))?.[0]; check('the same six digits on both', a && a === b, `${a} ${b}\n${await phone()}`)
  await shot('phone-digits'); await sleep(900); await tap(/the same   /); await pc({ send: ['3'] }); await sleep(3500)
  // It asks at the door like any device, and a key at the computer says yes. Esc would be a no, so the question is looked for first.
  // Its card lies on one screen, the phone's or the computer's, until somebody answers, so that comes before anything else is tried.
  check('the computer lets in and sees the PC that runs on bare metal', await until(async () => {
    if (/let this device in\?/.test(await pc({}))) { await sleep(1000); await pc({ send: ['y'] }); await sleep(2000) }
    else if (/let this device in\?/.test(await phone())) { await sleep(1000); await type('y'); await sleep(2000) } else await pcLine('circle')
    const t = await pc({}); return !/let this device in\?/.test(t) && /machine-\w+/.exec(t) }, 180000), await pc({}) + metal)
  check('the question is gone from the phone too', await until(async () => !/let this device in\?/.test(await phone())), await phone())
  check('the phone has a talk button', await phoneShows(/\btalk\b\W*$/m), await phone()); await shot('phone-ready')
  await say('Open Firefox on my computer.')
  check('a sentence held into the phone opens a program on the computer', await until(() => read('done').includes('"open_app"'), 15000), await phone())
  check('the answer is on the phone', await phoneShows(/It is open/), await phone()); await shot('phone-answer')
  await sleep(2500); await tap(/It is open/); await type('open example.com on desk\n')
  check('a risky wish is a card', await phoneShows(/example\.com[^]*do it/), await phone()); await shot('phone-card'); await sleep(900)
  check('and nothing happened yet', !read('done').includes('example.com')); await tap(/do it   /)
  check('a touch on it does it', await until(() => read('done').includes('example.com')), await phone())
  await pc({ send: ['\x1b'] }); await ended; console.log(metal.split('\n').slice(-4).join('\n'))
  check('no page errors', errors.length === 0, errors)
} finally { ws.close(); chrome.kill(); hub.kill(); pcProcess.stdin.end(); await sleep(400); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) }
console.log('failed:', bad); process.exit(bad ? 1 : 0)
