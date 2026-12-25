// A browser with nothing beside it hears and speaks with its own speech: the real page with the real kernel,
// served by the real hub, and no computer in its circle. Chrome's ears and voice are pretended here, because
// a Chrome without a screen has neither: the pretended ears write down what the test says the person said,
// and the pretended voice says nothing and is done after a while. Chrome's pretended microphone plays a
// made-up voice. Nothing here uses a real microphone or speaker. docs/VOICE.md, "On a device alone".
import { spawn } from 'child_process'
import fs from 'fs'
import net from 'net'
import os from 'os'
import path from 'path'

const root = path.resolve(import.meta.dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heme-voice-web-'))
fs.mkdirSync(`${root}/out/shots`, { recursive: true })
const sleep = t => new Promise(r => setTimeout(r, t))
let bad = 0; const check = (n, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + n, ok ? '' : more); if (!ok) bad++ }
const until = async (f, t = 5000) => { const end = Date.now() + t; for (;;) { const r = await f(); if (r || Date.now() > end) return r; await sleep(25) } }

// A made-up voice for two seconds, and a second of quiet: the microphone plays it again and again.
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
fs.writeFileSync(`${dir}/mic.wav`, wav([...voice(5, 2000, 48000, 140, 14000), ...Array(48000).fill(0)], 48000))

// The pretended speech of the browser. What it was given is kept in window.spoken and window.written.
const PRETEND = (ears, voices) => `
  window.spoken = []; window.written = []; window.hears = [];
  ${voices ? `
  const voices = [{ name: 'Here', lang: 'en-US', localService: true, default: true }, { name: 'Hier', lang: 'de-DE', localService: true },
    { name: 'Ici', lang: 'fr-FR', localService: true }, { name: 'Away', lang: 'en-US', localService: false }];
  let now = null;
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text } };
  Object.defineProperty(window, 'speechSynthesis', { value: {
    getVoices: () => voices, addEventListener() {},
    speak(u) { spoken.push({ text: u.text, lang: u.lang, rate: u.rate, voice: u.voice?.name }); now = u; setTimeout(() => { if (now === u) { now = null; u.onend?.() } }, 60 * u.text.length) },
    cancel() { const u = now; now = null; if (u) setTimeout(() => u.onerror?.({ error: 'interrupted' })) } } })` : `delete window.speechSynthesis; delete window.SpeechSynthesisUtterance`};
  ${ears ? `
  // As Chrome's: one that listens along writes while the person speaks, and one that is given a recording when that ends.
  window.deaf = false;
  window.SpeechRecognition = class {
    static async available(o) { return 'available' }
    start(track) { this.track = track; this.along = this.interimResults; if (this.along) { this.results = []; this.quiet = 1e9; const c = this.ctx = new AudioContext(), a = this.level = c.createAnalyser(); c.createMediaStreamSource(new MediaStream([track])).connect(a); this.beat = setInterval(() => this.hear(), 50); return }
      written.push({ lang: this.lang, here: this.processLocally, track: track instanceof MediaStreamTrack, live: track?.readyState }) }
    // A sentence begins where there is sound after half a second without.
    hear() { const b = new Float32Array(2048); this.level.getFloatTimeDomainData(b); if (!b.some(x => Math.abs(x) > .05)) return void (this.quiet += 50)
      const begins = this.quiet >= 500; this.quiet = 0; if (deaf || !begins || !hears.length) return
      const said = hears.shift(); this.results.push([{ transcript: said }]); this.results.at(-1).isFinal = false; const i = this.results.length - 1
      written.push({ lang: this.lang, here: this.processLocally, track: this.track instanceof MediaStreamTrack, live: this.track?.readyState, along: true })
      const tell = () => this.onresult?.({ resultIndex: i, results: this.results }); setTimeout(tell, 300); setTimeout(() => { this.results[i].isFinal = true; tell() }, window.slow ?? 1900) }
    stop() { if (this.along) { clearInterval(this.beat); if (this.ctx.state !== 'closed') this.ctx.close(); return void setTimeout(() => this.onend?.(), 10) }
      const said = hears.shift() ?? ''; setTimeout(() => { this.onresult?.({ results: [[{ transcript: said }]] }); this.onend?.() }, window.slow ?? 20) }
    abort() { clearInterval(this.beat); if (this.ctx && this.ctx.state !== 'closed') this.ctx.close(); setTimeout(() => this.onend?.()) } }` : `delete window.SpeechRecognition; delete window.webkitSpeechRecognition`}`

// Chrome
const port = await new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)) }) })
const hub = spawn(`${root}/out/heme-hub`, ['--port', port, '--page', `${root}/out/heme.html`, '--letters', 'none'], { stdio: 'ignore' }); await sleep(500)
const chrome = spawn('google-chrome', ['--headless=new', '--password-store=basic', '--mute-audio', '--no-first-run', '--remote-debugging-port=0', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${dir}/mic.wav`, '--autoplay-policy=no-user-gesture-required', `--user-data-dir=${dir}/chrome`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
process.on('exit', () => chrome.kill())
const url = await new Promise(r => { let s = ''; chrome.stderr.on('data', d => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) r(m[0]) }) })
const cdp = new WebSocket(url); await new Promise(r => cdp.onopen = r)
let id = 0; const waiting = new Map(), errors = []
cdp.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { waiting.get(d.id)(d); waiting.delete(d.id) } else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description) }
const raw = (method, params = {}, sessionId) => new Promise(r => { waiting.set(++id, r); cdp.send(JSON.stringify({ id, method, params, sessionId })) })

/* A new tab with a fresh page: nothing kept from before, the first start. */
async function tab(ears, voices) {
  // A browser of its own each time, so nothing is shared with the tab before.
  const { result: { browserContextId } } = await raw('Target.createBrowserContext')
  await raw('Browser.grantPermissions', { permissions: ['audioCapture'], browserContextId, origin: `http://localhost:${port}` })
  const { result: { targetId } } = await raw('Target.createTarget', { url: 'about:blank', browserContextId }), { result: { sessionId } } = await raw('Target.attachToTarget', { targetId, flatten: true })
  const send = (m, p) => raw(m, p, sessionId), js = async x => (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true })).result?.result?.value
  await send('Page.enable'); await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true }); await send('Emulation.setTouchEmulationEnabled', { enabled: true })
  await send('Page.addScriptToEvaluateOnNewDocument', { source: PRETEND(ears, voices) })
  await send('Page.navigate', { url: `http://localhost:${port}/` }); await until(() => js('!!window.heme && !!heme.text()'), 8000)
  const text = async () => (await js('heme.text()')) ?? ''
  const spot = async (word, where = 'last') => js(`(() => { const rows = heme.text().replace(/\\n$/, '').split('\\n'), r = document.getElementById('c').getBoundingClientRect(); const hits = rows.map((l, y) => [l.indexOf(${JSON.stringify(word)}), y]).filter(h => h[0] >= 0); const [x, y] = ${where === 'last' ? 'hits.at(-1)' : 'hits[0]'} ?? [-1, 0]; return x < 0 ? null : [r.left + (x + ${word.length / 2}) * r.width / cols, r.top + (y + .5) * r.height / rows.length] })()`)
  const touch = (type, at) => send('Input.dispatchTouchEvent', { type, touchPoints: at ? [{ x: at[0], y: at[1] }] : [] })
  const tap = async at => { await touch('touchStart', at); await touch('touchEnd') }
  /* Holds the talk button while the microphone plays, and lets go: what the ears will write down is `said`. */
  const say = async (said, button = ' talk ') => { await js(`hears.push(${JSON.stringify(said)})`); const at = await spot(button); if (!at) return false; await touch('touchStart', at); await sleep(2300); await touch('touchEnd'); return true }
  const shot = async n => fs.writeFileSync(`${root}/out/shots/voice-${n}.png`, Buffer.from((await send('Page.captureScreenshot')).result.data, 'base64'))
  return { send, js, text, spot, tap, say, shot, close: async () => { await raw('Target.closeTarget', { targetId }); await raw('Target.disposeBrowserContext', { browserContextId }) } }
}

try {
  { // Neither ears nor voice: talk says what would help, and nothing says to join a computer first.
    const t = await tab(false, false); await sleep(1200)
    const s = await t.text()
    check('talk is there, and nobody is told to join a computer', / talk /.test(s) && !/Join your computer/.test(s), s)
    await t.tap(await t.spot(' talk ')); await sleep(600)
    check('where nothing hears, a tap offers both ways in one question', /Hear me here/.test(await t.text()) && /Use your own key/.test(await t.text()), await t.text())
    await t.shot('none'); await t.close()
  }
  { // A voice but no ears: "read to me" works, there is still no talk.
    const t = await tab(false, true); await sleep(1200)
    await t.js(`for (const c of 'a shopping list with milk and bread\\r') heme.key(c.charCodeAt(0))`); await sleep(800)
    await t.js(`for (const c of 'read the screen\\r') heme.key(c.charCodeAt(0))`)
    check('typed "read the screen" is read by the browser\'s own voice', await until(() => t.js(`spoken.some(s => /milk/i.test(s.text))`), 4000), await t.js('spoken'))
    check('with a voice that lives on this device', await t.js(`spoken.every(s => s.voice === 'Here')`), await t.js('spoken'))
    await t.close()
  }
  { // Somebody who can't see, on the first start, with ears and a voice: a list made and heard back by voice alone.
    const t = await tab(true, true); await sleep(1500)
    const s = await t.text()
    check('a browser alone has one button to talk with', / talk /.test(s) && !/\bchat\b|\bcall\b/.test(s) && !/Join your computer/.test(s), s); await t.shot('alone')
    check('holding talk opens the microphone and the browser writes it down here', await t.say('a shopping list with milk and bread') && await until(() => t.js('written.length === 1'), 6000), await t.text())
    const w = await t.js('written[0]')
    check('the browser got the sound as a track, in English, kept on the device', w?.track && w.here === true && w.lang.startsWith('en'), w)
    check('the list is made, and said aloud', await until(async () => /milk/i.test(await t.text()), 4000) && await until(() => t.js('spoken.length > 0'), 4000), await t.text()); await t.shot('list')
    await sleep(1500)
    await t.say('Keep it.')
    check('"Keep it.", said, keeps the list', await until(async () => !/NOT KEPT/i.test(await t.text()), 6000), await t.text())
    await t.say('read the screen')
    check('"read the screen", said, reads the list back', await until(() => t.js(`spoken.some(s => /milk/i.test(s.text) && s === spoken.at(-1))`), 6000), await t.js('spoken.map(s => s.text)'))
    await sleep(300); await t.say('slower')
    check('"slower" makes the voice slower', await until(() => t.js('spoken.at(-1).rate < 1'), 6000), await t.js('spoken.at(-1)'))
    await t.shot('read'); await t.close()
  }
  { // In German, held and then as a call: one tap, two sentences, and nothing is held.
    const t = await tab(true, true); await sleep(1200)
    await t.js(`for (const c of 'auf deutsch\\r') heme.key(c.charCodeAt(0))`); await sleep(1200)
    check('in German the button says so', / sprechen /.test(await t.text()), await t.text())
    await t.say('lies den Bildschirm vor', ' sprechen ')
    check('German is written down and said in German', await until(() => t.js(`written.at(-1)?.lang.startsWith('de') && spoken.at(-1)?.voice === 'Hier'`), 6000), await t.js('[written, spoken]'))
    await t.shot('de'); await t.close()
  }
  { // A call, hands free, with ears that need longer than the person: the second sentence waits, and none is lost.
    const t = await tab(true, true); await sleep(1200); await t.js(`window.slow = 2500; hears.push('a clock', 'a shopping list with milk and bread')`)
    await t.tap(await t.spot(' talk '))
    check('one tap begins a call with the ears of the browser', await until(async () => /hang up/.test(await t.text()), 4000), await t.text())
    check('two sentences soon after each other are both done', await until(async () => /milk/i.test(await t.text()) && await t.js(`heme.text().length > 0 && written.length >= 2`), 20000), [await t.js('[hears, written.length]'), await t.text()]); await t.shot('call')
    await t.js(`for (const c of 'have I a clock?\r') heme.key(c.charCodeAt(0))`); await sleep(500); check('the first one too', /clock/i.test(await t.text()), await t.text())
    await t.close()
  }
  check('nothing went wrong in the page', errors.length === 0, errors)
} finally { cdp.close(); chrome.kill(); hub.kill() }
await sleep(300); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); console.log('failed:', bad); process.exit(bad ? 1 : 0)
