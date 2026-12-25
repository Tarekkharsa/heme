// Heme's own ears in a browser (body/web/ears.js, core/ears.blood): the real page with the real kernel, served by the
// real hub. Nothing here uses a real microphone or speaker: the page's microphone is a sound the test plays.
//
//   node tools/ears_web_test.mjs        the normal round. Chrome without a window, and a stand-in for the model that
//                                       speaks its language: the question, the yes, the fetch and its break, the call
//                                       that begins when the ears are ready, a held sentence, a kept model. Before
//                                       that, in Node: the fetch in pieces that goes on where it broke off, and what
//                                       counts as nothing.
//   node tools/ears_web_test.mjs real   the real model in Chromium, Firefox and WebKit (Playwright's builds in a
//                                       container with no network, as tools/engines_test.mjs), hearing sentences said
//                                       in English, Arabic, German, French and Spanish by natural voices, silence and
//                                       noise. Needs `node tools/ears_files.mjs` once. ONLY=firefox tries one engine,
//                                       CPUS=4 gives the container that many cores.
//   node tools/ears_web_test.mjs chip   the same with Chrome on this computer's graphics chip, where it has one.
import { spawn, spawnSync } from 'child_process'
import fs from 'fs'
import http from 'http'
import net from 'net'
import path from 'path'
import crypto from 'crypto'
import { SETS, fetchFile, shelf, words, megabytes } from '../body/web/ears.js'

const root = path.resolve(import.meta.dirname, '..'), mode = process.argv[2] ?? 'fast', files = `${root}/out/ai/ears`, saidDir = `${root}/out/ai/said`
const IMAGE = 'heme-engines', DRIVER = '/opt/engines/node_modules/playwright-core/index.mjs', inside = fs.existsSync(DRIVER)
const sleep = t => new Promise(r => setTimeout(r, t))
let bad = 0; const check = (n, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + n, ok ? '' : JSON.stringify(more).replace(/(\\n)?\s{2,}/g, ' ').slice(0, 1200)); if (!ok) bad++ }
const until = async (f, t = 5000) => { const end = Date.now() + t; for (;;) { const r = await f().catch(() => null); if (r || Date.now() > end) return r; await sleep(50) } }
const free = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)) }) })
const wav = (pcm, rate = 16000) => { const b = Buffer.alloc(44 + pcm.length * 2); b.write('RIFF'); b.writeUInt32LE(36 + pcm.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(pcm.length * 2, 40); pcm.forEach((v, i) => b.writeInt16LE(Math.round(v), 44 + i * 2)); return b }
// A made-up voice, as tools/voice_web_test.mjs has it: loud enough and uneven enough to be taken for somebody talking.
function voice(seed, ms, rate, pitch, loud) {
  const out = [], dice = (a, b) => (seed = seed * 48271 % 2147483647, a + seed % (b - a + 1)), n = ms * rate / 1000
  while (out.length < n) {
    const long = dice(110, 240) * rate / 1000, top = loud * dice(60, 100) / 100
    for (let i = 0; i < long; i++) out.push(top * Math.min(1, i * 8 / long, (long - i) * 8 / long) * ((Math.floor(i * pitch * 2 / rate) % 2 ? .6 : -.6) + (Math.floor(i * pitch * 10 / rate) % 2 ? .4 : -.4)))
    for (let i = dice(20, 100) * rate / 1000; i > 0; i--) out.push(0)
  }
  return out.slice(0, n)
}
const MADE = wav(voice(5, 2000, 16000, 140, 14000)).toString('base64')
const HISS = (() => { let s = 9; return wav(Array.from({ length: 32000 }, () => (s = s * 48271 % 2147483647, (s % 6000) - 3000))).toString('base64') })()

// The page's microphone: whatever the test plays with micSay, and silence otherwise. Each time the page opens the
// microphone it gets a new line, as from a real one. Where a browser has no sound card to run on (Firefox in the
// container), no sound flows through a page at all: there the test hands the kernel the same pieces the page's own
// sound worklet would hand it, 640 samples at 16 kHz at a time, silence between the words.
const MIC = `(() => {
  let ctx = null, out = null, runs = false, feed = null, queue = []; window.micLog = []
  // On what all of them share: WebKit forgets what was put on navigator.mediaDevices itself when it tidies up.
  MediaDevices.prototype.getUserMedia = async () => {
    micLog.push('asked'); ctx ??= new AudioContext(); runs = await Promise.race([ctx.resume().then(() => true), new Promise(r => setTimeout(r, 1500, false))]); out = ctx.createMediaStreamDestination()
    if (!runs) { clearInterval(feed); queue = []; const mine = out, began = performance.now(); let given = 0
      feed = setInterval(() => { if (!mine.stream.getAudioTracks().some(t => t.readyState === 'live')) return clearInterval(feed)
        for (; given < (performance.now() - began) / 40; given++) { const piece = queue.shift() ?? new Int16Array(640); if (running) pass(new Uint8Array(piece.buffer), (p, n) => e.heme_hear(h, p, n)) } }, 20) }
    return out.stream }
  window.micOpen = () => !!out && out.stream.getAudioTracks().some(t => t.readyState === 'live')
  window.micRuns = () => runs
  window.micSay = b64 => { const raw = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), v = new DataView(raw.buffer), n = (raw.length - 44) >> 1, rate = v.getUint32(24, true), at = i => v.getInt16(44 + 2 * Math.min(n - 1, Math.max(0, i)), true)
    if (!runs) { // to 16 kHz: smoothed over what a slower rate can't carry, then taken between the two nearest samples
      const wide = Math.max(1, Math.round(rate / 16000)), soft = i => { let x = 0; for (let k = 0; k < wide; k++) x += at(i + k); return x / wide }, m = Math.floor(n * 16000 / rate)
      for (let i = 0; i < m; i += 640) { const piece = new Int16Array(640); for (let j = 0; j < 640 && i + j < m; j++) { const x = (i + j) * rate / 16000, f = Math.floor(x); piece[j] = soft(f) + (soft(f + 1) - soft(f)) * (x - f) } queue.push(piece) }
      return n / rate }
    const b = ctx.createBuffer(1, n, rate), to = b.getChannelData(0)
    for (let i = 0; i < n; i++) to[i] = at(i) / 32768
    const s = ctx.createBufferSource(); s.buffer = b; s.connect(out); s.start(); return n / rate }
})()`
// What the worker and the page tell each other, kept for the test: `earsSeen` what the stand-in was given, `earsHeard`
// every answer to a sentence, `earsReady` every answer to a `get`.
const WATCH = `window.earsSeen = []; window.earsHeard = []; window.earsReady = []; { const heard = listen; window.listen = on => { window.micLog?.push('listen ' + on); return heard(on) } } { const was = earer.onmessage; earer.onmessage = ev => { const m = ev.data; if (m.seen) return void earsSeen.push(m.seen); if (Array.isArray(m.id) && !m.of) (m.id[2] ? earsReady : earsHeard).push({ ok: m.ok, text: m.text, at: Date.now() }); was(ev) } }`

// A server for the model's files, by the names of body/web/ears.js, giving parts when asked. Under /cut/ the first
// answer for the largest file breaks off after a third, as a line does.
function shelfServer() {
  const asked = [], cut = new Set()
  const server = http.createServer((q, r) => {
    const [, how, name] = q.url.match(/^\/(whole|cut)\/([\w.]+)$/) ?? [], file = `${files}/${name}`
    if (!name || !fs.existsSync(file)) { r.writeHead(404); return r.end() }
    const size = fs.statSync(file).size, from = +(/bytes=(\d+)-/.exec(q.headers.range ?? '')?.[1] ?? 0)
    asked.push({ name, from })
    r.writeHead(from ? 206 : 200, { 'access-control-allow-origin': '*', 'content-length': size - from, ...(from ? { 'content-range': `bytes ${from}-${size - 1}/${size}` } : {}) })
    const breaks = how === 'cut' && size > 2e8 && !cut.has(name), stream = fs.createReadStream(file, { start: from, ...(breaks ? { end: Math.floor(size / 3) } : {}) })
    if (breaks) { cut.add(name); stream.on('end', () => r.destroy()); stream.pipe(r, { end: false }) } else stream.pipe(r)
  })
  return { server, asked }
}

const norm = s => s.normalize('NFKC').toLowerCase().replace(/[\u064b-\u065f\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim()

/// What a browser gives the test, whoever drives it: `js` reckons in the page, `key` presses and lets go.
function person(t) {
  const seen = [], began = Date.now()
  // What the screen said on the way, shortly: a failure is read from that.
  const text = async () => { const s = ((await t.js('window.heme?.text?.() ?? ""')) ?? '').replace(/\s+/g, ' '), said = s.replace(/\d\d:\d\d/, '').replace(/[─│╭╮╰╯]+/g, '|'); if (seen.at(-1)?.[1] !== said) { seen.push([Math.round((Date.now() - began) / 1000), said]); if (seen.length > 30) seen.shift() } return s }
  const type = s => t.js(`(() => { for (const c of ${JSON.stringify(s + '\r')}) heme.key(c.charCodeAt(0)) })()`)
  // F9 is the page's talk key: a tap begins a call, held it takes one sentence.
  const tap = async () => { await t.key('down', 'F9'); await sleep(80); await t.key('up', 'F9') }
  const hold = async (sound, more = 500) => {
    await t.key('down', 'F9')
    const open = await until(() => t.js('micOpen()'), 8000); await sleep(400)
    const secs = sound ? await t.js(`micSay(${JSON.stringify(sound)})`) : 1.2
    await sleep(secs * 1000 + more); await t.key('up', 'F9'); return open
  }
  return { ...t, text, type, tap, hold, seen }
}

// In Node: the fetch, and what is nothing

async function alone() {
  const big = crypto.randomBytes(10 << 20), f = { name: 'big.bin', url: '', size: big.length, sha256: crypto.createHash('sha256').update(big).digest('hex') }
  const asked = []; let breaks = 0, parts = true, wrong = false, short = false
  const server = http.createServer((q, r) => {
    const from = parts ? +(/bytes=(\d+)-/.exec(q.headers.range ?? '')?.[1] ?? 0) : 0; asked.push(q.headers.range ?? '')
    let b = big.subarray(from); if (wrong) { b = Buffer.from(b); b[b.length - 5] ^= 1 }
    if (short) { short = false; r.writeHead(from ? 206 : 200); return r.end(b.subarray(0, 5 << 20)) }
    r.writeHead(from ? 206 : 200, { 'content-length': b.length })
    if (breaks) { breaks--; r.write(b.subarray(0, 5 << 20), () => r.destroy()) } else r.end(b)
  })
  const port = await free(); await new Promise(r => server.listen(port, '127.0.0.1', r))
  const from = `http://127.0.0.1:${port}/`, place = shelf(), why = async p => { try { await p; return '' } catch (e) { return e.message } }
  breaks = 1
  check('a fetch that breaks off says so in plain words', await why(fetchFile(place, f, from)) === 'The connection broke off. Heme will go on from there later.')
  const steps = []; let got = await fetchFile(place, f, from, n => steps.push(n))
  check('the next one asks only for what is missing after the last whole piece', asked.at(-1) === `bytes=${4 << 20}-`, asked)
  check('and gives the whole file, checked', Buffer.compare(Buffer.from(got), big) === 0 && steps[0] === 4 << 20 && steps.at(-1) === big.length, steps)
  const n = asked.length; got = await fetchFile(place, f, from)
  check('a kept file is not asked for again', asked.length === n && Buffer.compare(Buffer.from(got), big) === 0)
  const other = shelf(); wrong = true
  check('a file that is not what was asked for is thrown away, and said so', await why(fetchFile(other, f, from)) === 'What came was not what Heme asked for, so it was thrown away.' && await other.get('big.bin#0') === undefined)
  wrong = false; breaks = 1; parts = false; await why(fetchFile(other, f, from)); got = await fetchFile(other, f, from)
  check('a server that gives no parts gives all of it again', asked.at(-1) === `bytes=${4 << 20}-` && Buffer.compare(Buffer.from(got), big) === 0)
  const third = shelf(); parts = true; short = true
  check('a line that ends early without a word counts as broken, and the whole pieces stay', await why(fetchFile(third, f, from)) === 'The connection broke off. Heme will go on from there later.' && (await third.get('big.bin#0'))?.byteLength === 4 << 20)
  server.close(); server.closeAllConnections()
  check('no connection is said in plain words', await why(fetchFile(shelf(), f, from)) === 'No connection. Heme will try again later.')

  // What the model wrote is believed only when it was sure, and silence is never given to it.
  let calls = 0; const model = (text, sure) => async () => { calls++; return { text, sure } }, loud = Float32Array.from({ length: 16000 }, (_, i) => 0.2 * Math.sin(i / 7)), quiet = new Float32Array(16000)
  check('silence and a click are nothing, and the model is not asked', await words(model('Hello.', 0), quiet, 'en') === '' && await words(model('Hello.', 0), loud.subarray(0, 2000), 'en') === '' && calls === 0)
  check('what the model is sure of are the words', await words(model('Show me the clock.', -0.02), loud, 'en') === 'Show me the clock.' && await words(model('أرني الساعة', -0.1), loud, 'en') === 'أرني الساعة')
  check('what it is not sure of is nothing', await words(model('I would like to come to town.', -0.3), loud, 'en') === '' && await words(model('', 0), loud, 'en') === '' && await words(model('...', 0), loud, 'en') === '')
  check('a word of a far-away language, as a snore gives, is nothing unless it is very sure', await words(model('うん。', -0.17), loud, 'en') === '' && await words(model('こんにちは', -0.01), loud, 'en') === 'こんにちは')
  check('the sizes told to the person are the files\' own', megabytes('half') === 400 && megabytes('whole') === 570 && SETS.half.every(f => /^[0-9a-f]{64}$/.test(f.sha256) && f.url.startsWith('https://')))
}

// The stand-in: a worker that speaks as body/web/ears.js does and reckons nothing.

const STAND = `
const plan = { size: 400, gpu: 1, parts: [10, 35, 60, 100], gap: 150, fail: '', ms: 900, hear: 100 }, said = []
const sleep = t => new Promise(r => setTimeout(r, t))
self.onmessage = async ev => {
  const m = ev.data
  if (m.plan) return void Object.assign(plan, m.plan)
  if (m.said) return void said.push(...m.said)
  if (m.kind === 'stop') return
  if (m.kind === 'ask') return postMessage({ id: m.id, ok: true, text: plan.size + ' ' + plan.gpu })
  if (m.kind === 'get') {
    postMessage({ seen: { get: true } })
    for (const p of plan.parts) { await sleep(plan.gap); postMessage({ id: m.id, part: p, of: 100 }); if (plan.fail && p >= 35) { const why = plan.fail; plan.fail = ''; return postMessage({ id: m.id, ok: false, text: why }) } }
    await sleep(plan.gap); return postMessage({ id: m.id, ok: true, text: 'ready ' + plan.ms })
  }
  const v = new DataView(m.wav.buffer, m.wav.byteOffset, m.wav.byteLength)
  postMessage({ seen: { lang: m.lang, bytes: m.wav.byteLength, riff: String.fromCharCode(...m.wav.subarray(0, 4)), rate: v.getUint32(24, true) } })
  await sleep(plan.hear); postMessage({ id: m.id, ok: true, text: said.shift() ?? '' })
}`

/// Chrome on this computer, without a window, steered over its own protocol. `tab(port, script, context)` opens a page.
async function chromeHere(dir, more = []) {
  const chrome = spawn('google-chrome', ['--headless=new', '--password-store=basic', '--mute-audio', '--no-first-run', '--remote-debugging-port=0', '--autoplay-policy=no-user-gesture-required', `--user-data-dir=${dir}/chrome`, ...more, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
  process.on('exit', () => chrome.kill())
  const url = await new Promise(r => { let s = ''; chrome.stderr.on('data', d => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) r(m[0]) }) })
  const cdp = new WebSocket(url); await new Promise(r => cdp.onopen = r)
  let id = 0; const waiting = new Map(), errors = []
  cdp.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { waiting.get(d.id)(d); waiting.delete(d.id) } else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description) }
  const raw = (method, params = {}, sessionId) => new Promise(r => { waiting.set(++id, r); cdp.send(JSON.stringify({ id, method, params, sessionId })) })
  async function tab(port, { script = '', context, phone = true } = {}) {
    const browserContextId = context ?? (await raw('Target.createBrowserContext')).result.browserContextId
    const { result: { targetId } } = await raw('Target.createTarget', { url: 'about:blank', browserContextId }), { result: { sessionId } } = await raw('Target.attachToTarget', { targetId, flatten: true })
    const send = (m, p) => raw(m, p, sessionId), js = async x => (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true })).result?.result?.value
    await send('Page.enable'); await send('Runtime.enable')
    await send('Emulation.setDeviceMetricsOverride', phone ? { width: 390, height: 844, deviceScaleFactor: 3, mobile: true } : { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })
    await send('Page.addScriptToEvaluateOnNewDocument', { source: MIC + ';\ndelete window.SpeechRecognition; delete window.webkitSpeechRecognition;\n' + script })
    await send('Page.navigate', { url: `http://localhost:${port}/` }); await until(() => js('!!window.heme && !!heme.text()'), 15000)
    await until(() => js('typeof earer === "object" && !!earer'), 5000); await js(WATCH)
    const key = (how, k) => send('Input.dispatchKeyEvent', { type: how === 'down' ? 'rawKeyDown' : 'keyUp', key: k, code: k, windowsVirtualKeyCode: 120, nativeVirtualKeyCode: 120 })
    const shot = async n => { fs.mkdirSync(`${root}/out/shots`, { recursive: true }); fs.writeFileSync(`${root}/out/shots/ears-${n}.png`, Buffer.from((await send('Page.captureScreenshot')).result.data, 'base64')) }
    return person({ browserContextId, js, key, shot, close: async keep => { await raw('Target.closeTarget', { targetId }); if (!keep) await raw('Target.disposeBrowserContext', { browserContextId }) } })
  }
  return { tab, errors, close: () => { cdp.close(); chrome.kill() } }
}

async function fast() {
  await alone()
  for (const f of ['heme.html', 'heme-hub']) if (!fs.existsSync(`${root}/out/${f}`)) { console.log(`FAIL out/${f} is missing: run tools/build-all.sh`); process.exit(1) }
  const dir = fs.mkdtempSync(`${root}/out/ears-web-`), page = fs.readFileSync(`${root}/out/heme.html`, 'utf8'), at = page.indexOf('<script type="text/plain" id="ears">'), end = page.indexOf('</script>', at)
  fs.writeFileSync(`${dir}/heme.html`, page.slice(0, page.indexOf('>', at) + 1) + STAND + page.slice(end))
  const port = await free(), hub = spawn(`${root}/out/heme-hub`, ['--port', port, '--page', `${dir}/heme.html`, '--letters', 'none'], { stdio: 'ignore' }); await sleep(500)
  const chrome = await chromeHere(dir)
  try {
    let kept
    { // The first time on a phone: talk is there, one tap asks, nothing is fetched before the yes.
      const t = await chrome.tab(port); await sleep(1200)
      let s = await t.text()
      check('a browser alone has talk, though nothing hears yet', / talk /.test(s), s)
      await t.tap(); await sleep(600); s = await t.text()
      check('a tap on talk asks one question, with the size in plain words', /To hear you, Heme fetches a helper once/.test(s) && /about 400 MB, as much as a film/.test(s) && /never leaves it/.test(s), s)
      check('with both ways as buttons: these ears, and the person\'s own key', /Hear me here/.test(s) && /Use your own key/.test(s), s); await t.shot('question')
      check('nothing is fetched before the yes, and no microphone is opened', (await t.js('earsSeen.length')) === 0 && !(await t.js('micOpen()')), await t.js('earsSeen'))
      await t.type('not now'); await sleep(500)
      check('"not now" takes the question away and fetches nothing', !/To hear you/.test(await t.text()) && (await t.js('earsSeen.length')) === 0, await t.text())
      await t.tap(); await sleep(500); await t.js(`earer.postMessage({ plan: { gap: 700 } })`)
      await t.type('hear me here')
      check('after the yes the helper is fetched, and how far it is stands on the screen', await until(async () => /on its way: \d+ of 100 parts are here|Fetching the helper/.test(await t.text()), 5000) && await until(async () => /on its way: \d+ of 100/.test(await t.text()), 5000), await t.text()); await t.shot('fetching')
      await t.js(`earer.postMessage({ said: ['a clock'] })`)
      check('when it is here the call begins by itself, for whoever just asked for it', await until(async () => /hang up/.test(await t.text()), 8000) && (await t.js('earsReady.length')) === 1, await t.text())
      await until(() => t.js('micOpen()'), 5000); await sleep(500); await t.js(`micSay(${JSON.stringify(MADE)})`)
      check('a sentence in the call goes to the helper as a WAV with the person\'s language before it', await until(() => t.js('earsSeen.some(x => x.lang)'), 12000), await t.js('earsSeen'))
      const w = await t.js('earsSeen.find(x => x.lang)')
      check('16,000 a second, English, more than a second of it', w?.riff === 'RIFF' && w.rate === 16000 && w.lang === 'en' && w.bytes > 32000, w)
      check('and what the helper wrote is done', await until(async () => /clock/i.test(await t.text()), 6000), await t.text()); await t.shot('call')
      kept = t.browserContextId; await t.close(true)
    }
    { // The same browser again: no question, the kept helper is woken, and a held button takes one sentence.
      const t = await chrome.tab(port, { context: kept })
      check('a kept yes wakes the helper at the start, without a question', await until(() => t.js('earsReady.length === 1'), 6000) && !/To hear you|Hear me here/.test(await t.text()), await t.text())
      await sleep(300); await t.js(`earer.postMessage({ said: ['a shopping list with milk and bread'] })`)
      check('holding talk opens the microphone', await t.hold(MADE), await t.text())
      check('and the sentence is written down and done', await until(async () => /milk/i.test(await t.text()), 8000), [await t.js('earsSeen'), await t.text()])
      await t.js(`earer.postMessage({ said: [''] })`); const n = await t.js('earsHeard.length'); await t.hold(MADE)
      check('what the helper takes for nothing stays nothing', await until(() => t.js(`earsHeard.length > ${n}`), 8000) && (await t.js('earsHeard.at(-1).text')) === '' && !/undefined|\[object/.test(await t.text()), await t.text())
      await t.close()
    }
    { // A line that breaks: said in plain words, taken up again at the next press, and then it works.
      const t = await chrome.tab(port); await sleep(1000)
      await t.js(`earer.postMessage({ plan: { fail: 'The connection broke off. Heme will go on from there later.', size: 570 } })`)
      await t.tap(); await sleep(500)
      await t.type('hear me here')
      check('a fetch that broke off is said in plain words', await until(async () => /The connection broke off\. Heme will go on from there later\./.test(await t.text()), 6000), await t.text()); await t.shot('broke')
      await sleep(4500); await t.tap()
      check('the next press takes it up again, and then Heme hears', await until(() => t.js('earsReady.some(r => r.ok)'), 8000) && (await t.js('earsSeen.filter(x => x.get).length')) === 2, [await t.js('[earsSeen, earsReady]'), await t.text()])
      await t.close()
    }
    { // In German, on a device that is slow at it: the question in German, and an honest word about the time.
      const t = await chrome.tab(port, { phone: false }); await sleep(1000)
      await t.type('auf deutsch'); await sleep(1000); await t.js(`earer.postMessage({ plan: { ms: 6300 } })`)
      await t.tap(); await sleep(600)
      const s = await t.text()
      check('in German the question is German, with Sie', /Um Sie zu hören, holt Heme einmal einen Helfer/.test(s) && /Hier zuhören/.test(s) && /400 MB/.test(s), s)
      check('and where there is room, "not now" is a button too', /Ihren eigenen Schlüssel benutzen/.test(s) && /jetzt nicht/.test(s), s); await t.shot('de')
      await t.type('hear me here')
      check('a device that needs six seconds for a sentence is told so', await until(async () => /braucht etwa 6 Sekunden/.test(await t.text()), 8000) && !/auflegen/.test(await t.text()), await t.text())
      await t.close()
    }
    { // A browser whose own ears would send the sound away: never used, never asked about, while Heme can have its own.
      const away = `window.written = []; window.SpeechRecognition = class { static async available(o) { return o.processLocally ? 'unavailable' : 'available' } start() { written.push(1) } stop() {} abort() {} }`
      const t = await chrome.tab(port, { script: away }); await sleep(1200)
      await t.tap(); await sleep(600)
      const s = await t.text()
      check('ears that would send the sound away are not offered where Heme can fetch its own', /To hear you, Heme fetches a helper once/.test(s) && !/Where your voice goes/.test(s) && (await t.js('written.length')) === 0, s)
      await t.close()
    }
    { // Chrome can fetch a small pack of its own that stays on the device: one press, no question, nothing of 400 MB, and
      // the words stand on the screen while they are spoken.
      const own = `window.written = []; window.got = 0; window.heardNow = null; window.SpeechRecognition = class {
        static async available(o) { return o.processLocally && !got ? 'downloadable' : 'available' }
        static async install() { await new Promise(r => setTimeout(r, 1500)); got = 1; return true }
        start(track) { this.results = []; written.push({ lang: this.lang, here: this.processLocally, along: this.interimResults, track: track instanceof MediaStreamTrack }); if (this.interimResults) window.heardNow = (text, done) => { const i = this.results.findIndex(r => !r.isFinal), at = i < 0 ? this.results.length : i; this.results[at] = [{ transcript: text }]; this.results[at].isFinal = !!done; this.onresult?.({ resultIndex: at, results: this.results }) } }
        stop() { setTimeout(() => this.onend?.()) } abort() { this.stop() } }`
      const t = await chrome.tab(port, { script: own, phone: false }); await sleep(1200)
      await t.tap(); await sleep(500)
      check('where the browser can get ears of its own, a tap gets them, and says so without a question', /getting ready to hear you/.test(await t.text()) && !/Hear me here|400 MB/.test(await t.text()), await t.text()); await t.shot('near')
      check('then the call begins by itself', await until(async () => /hang up/.test(await t.text()), 8000), await t.text())
      check('nothing large was fetched', (await t.js('earsSeen.length')) === 0, await t.js('earsSeen'))
      await until(() => t.js('micOpen() && !!heardNow'), 5000); await sleep(500)
      await t.js(`micSay(${JSON.stringify(MADE)})`); await sleep(700); await t.js(`heardNow('a shopping list with')`)
      check('the words are there while they are spoken', await until(async () => /a shopping list with…/.test(await t.text()), 2000), await t.text()); await t.shot('along')
      await sleep(900); await t.js(`heardNow('a shopping list with milk and bread', true)`)
      check('and done soon after the last one', await until(async () => /milk/i.test(await t.text()) && /bread/i.test(await t.text()) && /starts with/.test(await t.text()), 4000), await t.text())
      check('all of it was heard on this device, and only once', (await t.js('written.length')) === 1 && (await t.js('written[0].here && written[0].along && written[0].track')), await t.js('written'))
      await t.close()
    }
    check('nothing went wrong in the page', chrome.errors.length === 0, chrome.errors)
  } finally { chrome.close(); hub.kill() }
  await sleep(300); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
}

// The real model

/// Everything a person does with the real ears in one browser. `t` is a `person`, `asked` what the files' server saw.
async function real(name, open, asked) {
  const said = JSON.parse(fs.readFileSync(`${saidDir}/said.json`)), ok = (n, good, more) => check(`${name}: ${n}`, good, more), told = []
  let t = await open(); await sleep(1500)
  const size = await until(() => t.js('earSize || 0'), 10000)
  ok('the browser can have ears of its own, and says how large', size === 400 || size === 570, size)
  await t.tap(); await sleep(800)
  ok('the question names that size, and nothing is fetched yet', new RegExp(`about ${size} MB`).test(await t.text()) && asked.length === 0, [await t.text(), asked])
  const t0 = Date.now(); await t.type('hear me here')
  // The first line breaks off in the middle of the largest file. A fast browser is there before the first tenth
  // was told, so the two are looked for together, in whichever order they come. A press of talk takes it up from there.
  let parts = false, broke = false
  const look = async () => { const s = await t.text(); parts ||= /on its way: \d+ of 100/.test(s); broke ||= /The connection broke off/.test(s) }
  await until(async () => { await look(); return broke }, 180000)
  ok('a line that broke off is said', broke, await t.js('earsReady')); if (!broke) console.log('     the screen on the way:', JSON.stringify(t.seen.map(([at, x]) => [at, x.replace(/^.*10 minutes /, '').replace(/F9 to talk.*$/, '')])))
  await sleep(1000); await t.tap()
  const ready = await until(async () => { await look(); return t.js('earsReady.find(r => r.ok)?.text') }, 900000)
  ok('the fetch is told on the screen as it goes', parts, t.seen.slice(-6))
  ok('after the next press it goes on, and the model is ready', /^ready \d+$/.test(ready ?? ''), [ready, await t.js('earsReady'), await t.text()])
  const again = asked.filter(a => a.from > 0)
  ok('it went on where it broke off, in whole pieces, and fetched no file twice', again.length === 1 && again[0].from % (4 << 20) === 0 && new Set(asked.map(a => a.name)).size === asked.length - 1, asked)
  told.push(`${name}: about ${size} MB, ${await t.js('navigator.gpu ? "a graphics chip may be there" : "no graphics chip for pages"')}; fetched, checked and loaded in ${Math.round((Date.now() - t0) / 1000)} s; ${ready}: ${ready?.split(' ')[1]} ms for three seconds of sound and twelve words`)
  if (await until(async () => /hang up/.test(await t.text()), 3000)) { await t.key('down', 'Escape'); await t.key('up', 'Escape'); await sleep(500) }
  let right = 0, lost = 0; const times = []
  for (const s of said) {
    const n = await t.js('earsHeard.length'); await t.hold(fs.readFileSync(`${saidDir}/${s.file}`).toString('base64'), 400); const let_go = Date.now()
    const got = await until(() => t.js(`earsHeard.length > ${n} ? earsHeard.at(-1) : null`), 40000), ms = (got?.at ?? Date.now()) - let_go, good = norm(got?.text ?? '') === norm(s.text)
    if (good) right++; times.push(ms)
    console.log(`     ${name} ${s.lang} ${String(s.seconds).padEnd(4)} s said, ${String(ms).padStart(5)} ms after the button: ${good ? 'right' : 'NOT'}  ${JSON.stringify(got?.text)}${good ? '' : '  for  ' + JSON.stringify(s.text)}`)
    if (!got && !lost++) console.log('     no answer came. The screen on the way, and the microphone:', JSON.stringify([t.seen.slice(-5), await t.js('[...new Set(window.micLog)]'), await t.js('[earReady, earGen, running, canSpeak, canWrite, !!saying, speechSynthesis.speaking, speechSynthesis.pending, speechSynthesis.getVoices().length]')]))
    if (lost >= 3) break
    if (s.text === 'show me the clock') ok('"show me the clock", said, shows a clock', await until(async () => /clock/i.test(await t.text()), 8000), await t.text())
    await sleep(1200)
  }
  ok(`at least 8 of the ${said.length} sentences in five languages are written down right (${right})`, right >= 8, right)
  if (!(await t.js('micRuns()'))) told.push(`${name}: no sound card here, so the test gave the kernel the pieces the page's microphone would have given`)
  times.sort((a, b) => a - b); told.push(`${name}: ${right} of ${said.length} sentences right; after the button was let go, half were written down within ${times[times.length >> 1]} ms, the slowest took ${times.at(-1)} ms`)
  for (const [what, sound] of [['silence', ''], ['noise', HISS]]) {
    const n = await t.js('earsHeard.length'); await t.hold(sound, 400)
    const got = await until(() => t.js(`earsHeard.length > ${n} ? earsHeard.at(-1) : null`), 60000)
    // Silence may never reach the ears at all: the kernel throws away a recording with nobody in it.
    ok(`${what} is written down as nothing`, (got?.text ?? '') === '', got)
  }
  const fetched = asked.length; await t.close(true); t = await open(true)
  const woke = Date.now(), second = await until(() => t.js('earsReady.find(r => r.ok)?.text'), 600000)
  ok('opened again, the kept model is woken and nothing is fetched', /^ready \d+$/.test(second ?? '') && asked.length === fetched, [second, asked.slice(fetched)])
  told.push(`${name}: opened again, ready after ${Math.round((Date.now() - woke) / 1000)} s`)
  ok('nothing went wrong in the page', t.errors().length === 0, t.errors())
  await t.close()
  return told
}

async function realAll() {
  for (const f of [...SETS.half, ...SETS.whole]) if (!fs.existsSync(`${files}/${f.name}`)) { console.log(`skipped: out/ai/ears/${f.name} is missing (node tools/ears_files.mjs)`); process.exit(0) }
  if (!fs.existsSync(`${saidDir}/said.json`)) { console.log('skipped: out/ai/said is missing (node tools/ears_files.mjs)'); process.exit(0) }
  const told = [], port = await free(), shelfPort = await free(), hub = spawn(`${root}/out/heme-hub`, ['--port', port, '--page', `${root}/out/heme.html`, '--letters', 'none', ...(inside ? ['--copies', '/tmp/copies'] : [])], { stdio: 'ignore' })
  process.on('exit', () => hub.kill()); await sleep(600)
  const from = `window.addEventListener('DOMContentLoaded', () => { const set = () => window.heme ? heme.earsFrom = 'http://127.0.0.1:${shelfPort}/cut/' : setTimeout(set, 5); set() });`
  if (mode === 'chip') {
    const dir = fs.mkdtempSync(`${root}/out/ears-web-`), chrome = await chromeHere(dir, ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--use-angle=vulkan'])
    const { server, asked } = shelfServer(); await new Promise(r => server.listen(shelfPort, '127.0.0.1', r))
    let context
    try { told.push(...await real('chrome with its chip', async again => { const t = await chrome.tab(port, { script: from, context: again ? context : undefined, phone: false }); context = t.browserContextId; return { ...t, errors: () => chrome.errors } }, asked)) }
    finally { chrome.close(); server.close(); server.closeAllConnections(); await sleep(300); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) }
  } else {
    const pw = await import(DRIVER)
    for (const e of ['chromium', 'firefox', 'webkit'].filter(e => !process.env.ONLY || process.env.ONLY.split(',').includes(e))) {
      const { server, asked } = shelfServer(); await new Promise(r => server.listen(shelfPort, '127.0.0.1', r))
      const browser = await pw[e].launch({ firefox: { firefoxUserPrefs: { 'media.autoplay.default': 0, 'media.autoplay.blocking_policy': 0 } }, chromium: { channel: 'chromium', args: ['--disable-gpu', '--autoplay-policy=no-user-gesture-required'] } }[e])
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } }), errors = []
      await ctx.addInitScript(MIC + ';\n' + from)
      try {
        told.push(...await real(e, async () => {
          const page = await ctx.newPage(); page.on('pageerror', err => errors.push(err.message))
          await page.goto(`http://127.0.0.1:${port}/`); await until(() => page.evaluate('!!window.heme && !!heme.text()'), 30000)
          await until(() => page.evaluate('typeof earer === "object" && !!earer'), 5000); await page.evaluate(WATCH)
          return person({ js: x => page.evaluate(x), key: (how, k) => how === 'down' ? page.keyboard.down(k) : page.keyboard.up(k), errors: () => errors, close: () => page.close() })
        }, asked))
      } catch (err) { check(`${e}: the test itself ran through`, false, String(err?.stack ?? err)) }
      finally { await browser.close().catch(() => {}); server.close(); server.closeAllConnections() }
    }
  }
  hub.kill()
  console.log('\nWhat was measured:'); for (const l of told) console.log('  ' + l)
}

if (mode === 'fast') await fast()
else if (mode === 'chip' || inside) await realAll()
else {
  // Out here: start the container, run this file inside it, and take only that container away again.
  const skip = why => { console.log(`skipped: ${why}`); process.exit(0) }
  const docker = (...a) => spawnSync('docker', a, { stdio: 'ignore' }).status === 0
  if (!docker('version')) skip('there is no docker here')
  if (!docker('image', 'inspect', IMAGE)) skip(`the image ${IMAGE} isn't here: node tools/engines_test.mjs makes it`)
  const name = `heme-ears-${process.pid}`, gone = () => spawnSync('docker', ['rm', '-f', name], { stdio: 'ignore' })
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { gone(); process.exit(130) })
  const run = spawn('docker', ['run', '--rm', '--init', '--name', name, '--network', 'none', '--shm-size', '2g', '-u', `${process.getuid()}:${process.getgid()}`, '-e', 'HOME=/tmp', '-e', `ONLY=${process.env.ONLY ?? ''}`,
    ...(process.env.CPUS ? ['--cpus', process.env.CPUS] : []), '-v', `${root}:${root}:ro`, '-w', root, IMAGE, 'node', 'tools/ears_web_test.mjs', 'real'], { stdio: 'inherit' })
  await new Promise(r => run.on('exit', code => { gone(); if (code) bad++; r() }))
}
console.log('failed:', bad); process.exit(bad ? 1 : 0)
