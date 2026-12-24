// A call in the browser: the real page with the real kernel, served by the real hub, and Chrome's
// pretended microphone, which plays a made-up voice every few seconds. The computer that hears,
// thinks and speaks is the same kernel in Node, with stand-ins for the programs. Nothing here uses
// a real microphone or speaker: Chrome runs without a screen and without sound.
import { spawn } from 'child_process'
import fs from 'fs'
import net from 'net'
import os from 'os'
import path from 'path'

const root = path.resolve(import.meta.dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heme-call-web-'))
fs.mkdirSync(`${root}/out/shots`, { recursive: true })
const sleep = t => new Promise(r => setTimeout(r, t))
let bad = 0; const check = (n, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + n, ok ? '' : more); if (!ok) bad++ }
const until = async (f, t = 5000) => { const end = Date.now() + t; for (;;) { const r = await f(); if (r || Date.now() > end) return r; await sleep(25) } }

// Sound
function voice(seed, ms, rate, pitch, loud) {
  const out = [], dice = (a, b) => (seed = seed * 48271 % 2147483647, a + seed % (b - a + 1)), n = ms * rate / 1000
  while (out.length < n) {
    const long = dice(110, 240) * rate / 1000, top = loud * dice(60, 100) / 100
    for (let i = 0; i < long; i++) out.push(top * Math.min(1, i * 8 / long, (long - i) * 8 / long) * ((Math.floor(i * pitch * 2 / rate) % 2 ? .6 : -.6) + (Math.floor(i * pitch * 10 / rate) % 2 ? .4 : -.4)))
    for (let i = dice(20, 100) * rate / 1000; i > 0; i--) out.push(0)
  }
  return out.slice(0, n)
}
function wav(pcm, rate) {
  const b = Buffer.alloc(44 + pcm.length * 2); b.write('RIFF'); b.writeUInt32LE(36 + pcm.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(pcm.length * 2, 40)
  pcm.forEach((v, i) => b.writeInt16LE(Math.round(v), 44 + i * 2)); return b
}
const EVERY = 9000, room = Array.from({ length: 48 * EVERY }, () => Math.random() * 120 - 60)
voice(7, 1500, 48000, 125, 14000).forEach((v, i) => room[48 * 4000 + i] += v)
fs.writeFileSync(`${dir}/mic.wav`, wav(room, 48000))

// The computer
const port = await new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)) }) })
const hub = spawn(`${root}/out/heme-hub`, ['--port', port, '--page', `${root}/out/heme.html`, '--letters', 'none'], { stdio: 'ignore' }); await sleep(500)
const ears = [], spoken = [], asked = []
const answer = wav(voice(3, 1200, 24000, 190, 9000), 24000)
const pc = await (async () => {
  const e = (await WebAssembly.instantiate(fs.readFileSync(`${root}/out/heme.wasm`), {})).instance.exports; e.__wasm_call_ctors?.()
  const pass = (b, f) => { const p = e.blood_alloc(Math.max(16, b.length), 16) >>> 0; new Uint8Array(e.memory.buffer).set(b, p); return f(p, b.length) }
  let h; pass(Buffer.from('Linux test'), (p, n) => { h = e.heme_boot(100, 34, BigInt(Date.now()), 1 | 4 | 8, p, n) })
  pass(crypto.getRandomValues(new Uint8Array(32)), (p, n) => e.heme_seed(h, p, n)); pass(Buffer.from(`127.0.0.1:${port}`), (p, n) => e.heme_hub(h, p, n)); pass(new Uint8Array(0), (p, n) => e.heme_load(h, p, n, 0))
  const cap = 1 << 21, buf = e.blood_alloc(cap, 16) >>> 0, out = n => Buffer.from(new Uint8Array(e.memory.buffer, buf, n).slice()), t0 = performance.now()
  let ws = null, up = false, first = true, last = 0
  const dial = () => { const to = out(e.heme_dial(h, buf, cap)).toString(); if (!to) return; ws = new WebSocket(`ws://${to}/ws`); ws.binaryType = 'arraybuffer'; ws.onopen = () => { up = true; e.heme_linked(h, 1) }; ws.onmessage = m => pass(new Uint8Array(m.data), (p, n) => e.heme_link_in(h, p, n)); ws.onclose = () => { up = false } }
  const timer = setInterval(() => {
    last = Math.max(last + 1, Math.floor(performance.now() - t0) + 1000)
    const want = e.heme_tick(h, BigInt(last))
    if (want & 1) e.heme_save(h, buf, cap)
    if (want & 16 || first) { first = false; dial() }
    if (want & 2) { const n = e.heme_outbox(h, buf, cap); if (n) { asked.push(out(n).toString()); pass(Buffer.from('SAY I hear you well. What shall we do next?'), (p, k) => e.heme_reply(h, p, k)) } }
    if (want & 512) for (let n; (n = e.heme_job_out(h, buf, cap));) {
      const b = out(n), nl = b.indexOf(10), [id, kind] = b.toString('latin1', 0, nl).split(' '); let r = Buffer.alloc(0)
      // Whole seconds come while somebody still speaks, to show the words early. Those are not sentences.
      if (kind === 'ears') { const ms = (b.length - nl - 45) / 32; if (ms % 1000) ears.push({ at: Date.now(), ms }); r = Buffer.from('Good morning to you, how are things today?') }
      if (kind === 'voice') { spoken.push({ at: Date.now(), text: b.toString().split('\n').pop() }); r = answer }
      pass(r, (p, k) => e.heme_job_in(h, +id, 200, p, k))
    }
    if (up) for (let n; (n = e.heme_link_out(h, buf, cap));) ws.send(out(n))
  }, 20)
  const line = s => { for (const c of `${s}\r`) e.heme_key(h, c.charCodeAt(0), 0) }
  const text = () => out(e.heme_text(h, buf, cap)).toString()
  return { line, text, key: c => e.heme_key(h, c.charCodeAt(0), 0), stop() { clearInterval(timer); ws?.close() } }
})()

// Chrome
const chrome = spawn('google-chrome', ['--headless=new', '--password-store=basic', '--mute-audio', '--no-first-run', '--remote-debugging-port=0', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${dir}/mic.wav`, `--user-data-dir=${dir}/chrome`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
process.on('exit', () => chrome.kill()) // also when a test throws
const url = await new Promise(r => { let s = ''; chrome.stderr.on('data', d => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) r(m[0]) }) })
const cdp = new WebSocket(url); await new Promise(r => cdp.onopen = r)
let id = 0; const waiting = new Map(), errors = []
cdp.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { waiting.get(d.id)(d); waiting.delete(d.id) } else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description) }
const raw = (method, params = {}, sessionId) => new Promise(r => { waiting.set(++id, r); cdp.send(JSON.stringify({ id, method, params, sessionId })) })
const { result: { targetId } } = await raw('Target.createTarget', { url: 'about:blank' }), { result: { sessionId } } = await raw('Target.attachToTarget', { targetId, flatten: true })
const send = (m, p) => raw(m, p, sessionId), js = async x => (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true })).result?.result?.value
const shot = async n => fs.writeFileSync(`${root}/out/shots/web-${n}.png`, Buffer.from((await send('Page.captureScreenshot')).result.data, 'base64'))
const view = (width, height, deviceScaleFactor, mobile) => Promise.all([send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile }), send('Emulation.setTouchEmulationEnabled', { enabled: mobile })])
const text = () => js('heme.text()'), has = (s, t) => until(async () => (await text())?.includes(s), t)
/* Where a word stands on the screen, to touch it. The last of it, because the prompt is at the bottom. */
const spot = async (word, where = 'last') => js(`(() => { const rows = heme.text().replace(/\\n$/, '').split('\\n'), r = document.getElementById('c').getBoundingClientRect(); const hits = rows.map((l, y) => [l.indexOf(${JSON.stringify(word)}), y]).filter(h => h[0] >= 0); const [x, y] = ${where === 'last' ? 'hits.at(-1)' : 'hits[0]'} ?? [-1, 0]; return x < 0 ? null : [r.left + (x + ${word.length / 2}) * r.width / cols, r.top + (y + .5) * r.height / rows.length] })()`)
const tap = async at => { await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at[0], y: at[1] }] }); await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }) }
const open = () => js(`streams.filter(s => s.getTracks().some(t => t.readyState === 'live')).length`)

try {
  await raw('Browser.grantPermissions', { permissions: ['audioCapture'] })
  await send('Page.enable'); await send('Runtime.enable'); await view(390, 844, 3, true)
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.streams = []; window.wants = []; const get = navigator.mediaDevices?.getUserMedia; if (get) navigator.mediaDevices.getUserMedia = async function (o) { wants.push(JSON.stringify(o)); const s = await get.call(this, o); streams.push(s); return s }
    window.starts = []; const start = AudioBufferSourceNode.prototype.start; AudioBufferSourceNode.prototype.start = function (at) { starts.push(Date.now()); start.call(this, at) }
    const later = window.setTimeout; window.setTimeout = (f, t, ...a) => later(f, t === 30000 ? 1500 : t, ...a)` })
  pc.line('circle new'); const link = await until(() => pc.text().match(/https?:\/\/[^\s]*#[\w-]+/)?.[0])
  await send('Page.navigate', { url: `http://localhost:${port}/#${link.split('#')[1]}` }); await until(() => js('!!window.heme && !!heme.text()'))
  // The invitation alone lets nobody in: the person at the computer says yes to the phone.
  check('the computer asks whether to let the phone in', await until(() => /let this device in\?/.test(pc.text()), 8000), pc.text()); await sleep(900); pc.key('y')
  check('a phone joins the circle', await has('● linux-', 8000), await text()); await sleep(1500)
  check('a phone has the big button and a small one beside it, a chat and not a call', await has(' talk ') && /chat/.test(await text()) && !/\bcall\b/.test(await text()), await text()); await shot('call-before')

  const typed = () => js('document.activeElement === typing')
  await js('typing.blur()'); await tap([195, 300]); await sleep(300); check('a tap beside any text leaves the keyboard closed', !(await typed()))
  await tap(await spot('What do you')); check('a tap on the prompt opens it', await until(typed), await text()); await js('typing.blur()'); await sleep(300)

  const button = await spot(' talk '); await tap(button); await sleep(120); await tap(button)
  check('two taps on the talk button start a call', await has('hang up'), await text())
  check('the microphone is open, with the browser taking out the echo', await until(async () => await open() === 1) && (await js('wants[0]')).includes('"echoCancellation":true'), await js('wants'))
  check('a sentence is found in the open microphone', await until(() => ears.length === 1, 16000), await text())
  check('and only that sentence is sent', ears[0]?.ms > 1200 && ears[0]?.ms < 2600, ears)
  check('the answer is heard, sentence by sentence', await until(() => js('starts.length > 0')) && await until(() => spoken.length === 2) && spoken[0].text === 'I hear you well.', spoken)
  check('from the ears to the first sound', (await js('starts[0]')) - ears[0].at < 700, (await js('starts[0]')) - ears[0].at); console.log('     it took', (await js('starts[0]')) - ears[0].at, 'ms'); await shot('call-speaking')
  check('it listens on, with nobody pressing anything', await until(() => asked.length === 2, 14000) && await open() === 1 && asked[1].includes('you: I hear you well.'), await text()); await shot('call-phone')
  await tap(await spot('mute', 'first')); check('a tap mutes, and the microphone is closed', await has('unmute') && await until(async () => await open() === 0), await text()); await shot('call-muted')
  await tap(await spot('unmute', 'first')); check('another opens it', await until(async () => await open() === 1 && !(await text()).includes('unmute')))
  await tap(await spot('hang up', 'first')); check('and one ends the call', await until(async () => await open() === 0) && !(await text()).includes('mute'), await text())

  await view(1440, 900, 1, false); await sleep(400); await js(`for (const c of '\\x1bcall\\r') heme.key(c.charCodeAt(0))`); check('typed on a computer it starts too', await has('hang up') && await until(async () => await open() === 1), await text())
  await until(() => ears.length >= 3, 14000); await sleep(300); await shot('call-desk')
  await js(`Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange'))`); await sleep(700)
  check('looking away for a moment keeps the call', await open() === 1); check('a page that stays hidden hangs up', await until(async () => await open() === 0, 4000))
  check('nothing went wrong in the page', errors.length === 0 && await js('heme.restarts') === 0, errors)
} finally { pc.stop(); cdp.close(); chrome.kill(); hub.kill() }
await sleep(300); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); console.log('failed:', bad); process.exit(bad ? 1 : 0)
