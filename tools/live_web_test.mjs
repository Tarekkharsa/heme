// The person's own key and a live call, in the real page: node tools/live_web_test.mjs [page.html]
// OpenAI and Claude are stand-ins inside the page: they check what is sent, answer a real WebRTC offer with a real line,
// and send the events the services send. No key and no sound leaves this computer.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), page = path.resolve(process.argv[2] ?? `${root}/out/heme.html`)
const dir = fs.mkdtempSync('/tmp/heme-live-'), sleep = t => new Promise(r => setTimeout(r, t))
fs.mkdirSync(`${root}/out/shots`, { recursive: true })
let bad = 0; const check = (what, ok, more = '') => { console.log(ok ? 'ok  ' : 'FAIL', what, ok ? '' : more); if (!ok) bad++; return ok }
const until = async (f, t = 6000) => { for (const end = Date.now() + t; ;) { if (await f()) return true; if (Date.now() > end) return false; await sleep(80) } }

// A tone for a microphone, two seconds of it.
{ const n = 32000, w = Buffer.alloc(44 + 2 * n); w.write('RIFF', 0); w.writeUInt32LE(36 + 2 * n, 4); w.write('WAVEfmt ', 8); w.writeUInt32LE(16, 16); w.writeUInt16LE(1, 20); w.writeUInt16LE(1, 22); w.writeUInt32LE(16000, 24); w.writeUInt32LE(32000, 28); w.writeUInt16LE(2, 32); w.writeUInt16LE(16, 34); w.write('data', 36); w.writeUInt32LE(2 * n, 40)
  for (let i = 0; i < n; i++) w.writeInt16LE(Math.round(9000 * Math.sin(i / 16000 * 2 * Math.PI * 300)), 44 + 2 * i); fs.writeFileSync(`${dir}/mic.wav`, w) }

const FAKE = `(() => {
  const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getUserMedia = async o => { const s = await get(o); f.mine = s.getTracks()[0]; return s; };
  const real = window.fetch, f = window.fake = { asked: [], heard: [], live: null, limit: false };
  const json = (status, of) => new Response(JSON.stringify(of), { status, headers: { 'content-type': 'application/json' } });
  f.send = ev => f.line.send(JSON.stringify({ event_id: 'e' + Math.random(), ...ev }));
  f.says = (who, text, at) => { let t = at; for (const w of text.match(/\\S+\\s*/g)) { f.send({ type: 'session.' + who + '_transcript.delta', delta: w, start_ms: t, end_ms: t + 200 }); t += 200; } };
  window.fetch = async (url, o = {}) => {
    const u = String(url); if (!/^https:\\/\\/api\\.(openai|anthropic)\\.com\\//.test(u)) return real(url, o);
    const h = new Headers(o.headers), key = h.get('x-api-key') ?? h.get('authorization')?.replace('Bearer ', ''), body = o.body && JSON.parse(o.body);
    f.asked.push({ u, key, body, headers: Object.fromEntries(h) });
    if (/refused/.test(key)) return json(401, { error: { message: 'no' } });
    if (/\\/models\\//.test(u)) return json(200, {});
    if (/\\/responses$/.test(u)) return json(200, { output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: 'SAY The capital of France is Paris.' }] }] });
    if (/\\/messages$/.test(u)) return json(200, { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'SAY The capital of France is Paris.' }] });
    if (/\\/live\\/sessions$/.test(u)) {
      if (f.limit) return json(429, { error: { message: 'over', code: 'insufficient_quota' } });
      f.live = body.session;
      const p = f.peer = new RTCPeerConnection(), s = new AudioContext(), tone = s.createOscillator(), vol = f.vol = s.createGain(), out = s.createMediaStreamDestination();
      vol.gain.value = 0; tone.connect(vol).connect(out); tone.start(); s.resume();
      p.ontrack = ev => { f.mic = ev.track; };
      p.ondatachannel = ({ channel }) => { f.line = channel; f.name = channel.label; channel.onopen = () => f.send({ type: 'session.started', session: { id: 'live_1' } });
        channel.onmessage = ({ data }) => { const ev = JSON.parse(data); f.heard.push(ev); if (ev.type === 'session.close') { f.send({ type: 'session.closed', reason: 'close_requested' }); } }; };
      await p.setRemoteDescription({ type: 'offer', sdp: body.transport.sdp }); p.addTrack(out.stream.getAudioTracks()[0], out.stream);
      await p.setLocalDescription(await p.createAnswer());
      await new Promise(ok => { const l = () => p.iceGatheringState === 'complete' && ok(); p.onicegatheringstatechange = l; l(); setTimeout(ok, 1500); });
      return json(201, { session: { id: 'live_1' }, transport: { type: 'webrtc', sdp: p.localDescription.sdp } });
    }
    return json(404, {});
  };
})()`

const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(fs.readFileSync(page)) }); await new Promise(r => server.listen(0, '127.0.0.1', r))
const home = `http://localhost:${server.address().port}/`
const chrome = spawn('google-chrome', ['--headless=new', '--password-store=basic', '--mute-audio', '--no-first-run', '--remote-debugging-port=0', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${dir}/mic.wav`, `--user-data-dir=${dir}/chrome`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
process.on('exit', () => chrome.kill())
const url = await new Promise(r => { let s = ''; chrome.stderr.on('data', d => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) r(m[0]) }) })
const cdp = new WebSocket(url); await new Promise(r => cdp.onopen = r)
let id = 0; const waiting = new Map(), errors = []
cdp.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { waiting.get(d.id)(d); waiting.delete(d.id) } else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description) }
const raw = (method, params = {}, sessionId) => new Promise(r => { waiting.set(++id, r); cdp.send(JSON.stringify({ id, method, params, sessionId })) })
const { result: { targetId } } = await raw('Target.createTarget', { url: 'about:blank' }), { result: { sessionId } } = await raw('Target.attachToTarget', { targetId, flatten: true })
const send = (m, p) => raw(m, p, sessionId), js = async x => { const r = (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true })).result; return r?.exceptionDetails ? `threw ${r.exceptionDetails.exception?.description}` : r?.result?.value }
const shot = async n => fs.writeFileSync(`${root}/out/shots/live-${n}.png`, Buffer.from((await send('Page.captureScreenshot')).result.data, 'base64'))
const text = async () => (await js('heme.text()')) ?? '', has = (w, t) => until(async () => (await text()).replace(/[│\s]+/g, ' ').includes(w), t)
const line = s => js(`for (const c of ${JSON.stringify(s + '\r')}) heme.key(c.codePointAt(0))`)
const open = async () => { await send('Page.navigate', { url: home }); return until(() => js('!!window.heme?.text?.()'), 9000) }
const tapOn = async word => { const at = await js(`(() => { const rows = heme.text().replace(/\\n$/, '').split('\\n'), r = document.getElementById('c').getBoundingClientRect(); const hits = rows.map((l, y) => [l.indexOf(${JSON.stringify(word)}), y]).filter(h => h[0] >= 0), n = Math.max(...rows.map(l => [...l].length)); const [x, y] = hits.at(-1) ?? [-1, 0]; return x < 0 ? null : [r.left + (x + ${word.length / 2}) * r.width / n, r.top + (y + .5) * r.height / rows.length] })()`)
  if (!at) return false; await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at[0], y: at[1] }] }); await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); return true }
const paste = async s => { await js(`(() => { const i = document.querySelector('#own input'); i.focus(); i.value = ''; })()`); await send('Input.insertText', { text: s }); await js(`document.querySelector('#own button.main').click()`) }
const told = () => js(`document.querySelector('#own .told')?.textContent ?? null`)
const KEY = 'sk-proj-0123456789abcdefWXYZ', CLAUDE = 'sk-ant-api03-0123456789abcdef7890'

try {
  await send('Page.enable'); await send('Runtime.enable'); await send('Page.addScriptToEvaluateOnNewDocument', { source: FAKE })
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await send('Emulation.setTouchEmulationEnabled', { enabled: true })
  check('the page starts', await open()); await sleep(800)
  // The page for the key.
  await line('use my own key'); check('a page of its own asks for the key', await until(() => js('!!document.querySelector("#own[open]")')), await text()); await sleep(300); await shot('key')
  check('it says what it costs, where the key stays, and leads to both services', await js(`(t => /5 US cents/.test(t) && /stays on this device/.test(t) && /monthly limit/.test(t))(document.getElementById('own').textContent) && [...document.querySelectorAll('#own a')].map(a => new URL(a.href).host).join() === 'platform.openai.com,platform.claude.com'`))
  check('and it fits a phone', await js(`(d => d.scrollWidth <= d.clientWidth && d.getBoundingClientRect().width <= innerWidth)(document.getElementById('own'))`))
  await paste('hello'); check('what is no key is refused with a reason', /sk-/.test(await told()), await told())
  await paste('sk-admin-0123456789abcdefWXYZ'); check('a key for the whole account too', /whole account/.test(await told()), await told())
  await paste('sk-refused-0123456789abcdef'); check('and one the service does not accept', await until(async () => /does not accept/.test(await told())), await told())
  const typedBefore = await text(); await js(`document.querySelector('#own input').focus()`)
  for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'q', code: 'KeyQ', text: type === 'keyDown' ? 'q' : undefined, windowsVirtualKeyCode: 81 })
  check('what is typed there never reaches Heme', (await text()).split('\n').at(-2) === typedBefore.split('\n').at(-2) && /q$/.test(await js(`document.querySelector('#own input').value`)))
  await paste(KEY); check('a good key is taken, and Heme says its end only', await until(() => js('!document.getElementById("own")')) && await has('WXYZ') && !(await text()).includes('0123456789'), await text())
  check('it went to OpenAI alone', await js(`fake.asked.at(-1).u === 'https://api.openai.com/v1/models/gpt-live-1.2' && fake.asked.at(-1).key === '${KEY}'`))
  check('it is kept, and not readable', await js(`(async () => { const db = await new Promise(r => { const q = indexedDB.open('heme-own'); q.onsuccess = () => r(q.result) }); const k = await new Promise(r => { const q = db.transaction('own').objectStore('own').get('key'); q.onsuccess = () => r(q.result) }); db.close(); return k.lock.extractable === false && !new TextDecoder().decode(k.shut).includes('0123456789') && !JSON.stringify(localStorage).includes('0123456789') })()`))
  // A question for the larger AI, typed.
  await sleep(400); await line('what is the capital of France?'); await has('Paris', 5000)
  check('a question goes to the larger AI, which keeps nothing', await js(`(a => !!a && a.body.model === 'gpt-6.2-sol' && a.body.store === false && a.key === '${KEY}')(fake.asked.find(a => /responses$/.test(a.u)))`), await js('JSON.stringify(fake.asked.map(a => a.u))'))
  // One tap.
  await open(); await sleep(900); check('after a new start the key is still there, and talk is offered', await has('talk', 4000), await text()); await shot('ready')
  check('one tap', await tapOn('talk')); check('the red row shows a call with OpenAI', await has('with OpenAI'), await text())
  check('the line stands, over the channel OpenAI expects', await until(() => js(`fake.line?.readyState === 'open' && fake.name === 'oai-events'`), 9000) && await has('listening'), await text())
  const s = await js('fake.live'); check('Heme hands over what is to be done, keeps nothing there, and tells nothing about the person', s?.model === 'gpt-live-1.2' && s.delegation.type === 'client' && s.store === false && /Hand over to Heme/.test(s.instructions), s)
  check('the microphone is on the line', await js(`fake.mic?.kind === 'audio'`))
  await js(`fake.says('input', 'Make me a shopping list with milk and bread. ', 1000)`); check('the words appear while they are said', await has('shopping list'), await text())
  await js(`fake.send({ type: 'session.delegation.created', offset_ms: 2500, delegation: { id: 'item_1', type: 'delegation', target: 'client' } })`)
  const answers = () => js(`fake.heard.filter(e => e.type === 'session.commentary.append')`)
  check('what was handed over is done here', await until(async () => (await answers()).some(a => a.delegation_id === 'item_1' && a.content), 6000) && await has('bread'), [await answers(), await text()])
  await js(`fake.vol.gain.value = .3; fake.says('output', 'Your list is there, with milk and bread. ', 5000)`); check('and the answer is heard and read', await has('speaking') && await has('Your list is there'), await text()); await shot('call')
  await js(`fake.vol.gain.value = 0`); await has('listening')
  check('mute closes the microphone', await tapOn('mute') && await has('unmute') && await until(() => js(`fake.heard.length > 0 && !heme.text().includes('● ')`)), await text())
  await tapOn('unmute'); await sleep(500)
  await js(`fake.says('input', 'Goodbye. ', 9000)`); check('"Goodbye" hangs up, here and there', await until(() => js(`fake.heard.at(-1)?.type === 'session.close'`), 6000) && await until(async () => !(await text()).includes('hang up'), 3000), await text())
  check('and the microphone is closed', await until(() => js(`fake.mine.readyState === 'ended'`), 3000))
  check('the list is still there', (await text()).includes('bread'), await text())
  // No credit.
  await js('fake.limit = true'); await sleep(6000); await tapOn('talk'); check('a key without credit is said in plain words', await has('credit of your key'), await text())
  // Claude, and away with it.
  await sleep(500); await line('use my claude key'); await until(() => js('!!document.querySelector("#own[open]")')); await js(`document.querySelector('#own input[value=cheap]').checked = true`); await paste(CLAUDE); await has('7890')
  await sleep(400); await line('what is the capital of Italy?'); await until(() => js(`fake.asked.some(a => /messages$/.test(a.u))`))
  check('a key from Claude thinks too, the cheap way when that was chosen', await js(`(a => a?.body.model === 'claude-haiku-5-5' && a.key === '${CLAUDE}' && a.headers['anthropic-dangerous-direct-browser-access'] === 'true')(fake.asked.find(a => /messages$/.test(a.u)))`), await js('JSON.stringify(fake.asked.at(-1))'))
  await line('forget my key'); check('and it is gone when the person says so', await has('gone from this device') && await js(`(async () => { const db = await new Promise(r => { const q = indexedDB.open('heme-own'); q.onsuccess = () => r(q.result) }); const n = await new Promise(r => { const q = db.transaction('own').objectStore('own').count(); q.onsuccess = () => r(q.result) }); db.close(); return n === 0 })()`), await text())
  check('no key ever came near what Heme keeps', await js(`!JSON.stringify(localStorage).includes('0123456789')`))
  check('nothing went wrong in the page', errors.length === 0, errors)
} finally { cdp.close(); chrome.kill(); server.close() }
await sleep(300); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); console.log('failed:', bad); process.exit(bad ? 1 : 0)
