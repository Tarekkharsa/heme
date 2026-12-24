// The `meaning` job in a browser: the real page with the real kernel, served by the real hub, and the real model
// (body/web/meaning.js running e5-small in ONNX Runtime Web) in a worker. The model's files come from a server of this
// test instead of the internet: the same names and bytes, from out/ai/meaning (tools/meaning_e5.mjs says how to get
// them). It checks that nothing is fetched before the person's yes, that the tables' answer shows at once, that the
// model's answer only improves on it, that a kept model is not fetched again, and that a wrong file is thrown away.
import { spawn } from 'child_process'
import fs from 'fs'
import http from 'http'
import net from 'net'
import path from 'path'
import { FILES } from '../body/web/meaning.js'

const root = path.resolve(import.meta.dirname, '..'), files = `${root}/out/ai/meaning`
for (const f of FILES) if (!fs.existsSync(`${files}/${f.name}`)) { console.log(`missing ${files}/${f.name}: run node tools/meaning_e5.mjs first`); process.exit(2) }
// Chrome's own folder is on the disk: the model kept in it is 150 MB.
const dir = fs.mkdtempSync(`${root}/out/meaning-web-`)
fs.mkdirSync(`${root}/out/shots`, { recursive: true })
const sleep = t => new Promise(r => setTimeout(r, t))
let bad = 0; const check = (n, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + n, ok ? '' : JSON.stringify(more).replace(/(\\n)?\s{2,}/g, ' ').slice(0, 900)); if (!ok) bad++ }
const until = async (f, t = 5000) => { const end = Date.now() + t; for (;;) { const r = await f(); if (r || Date.now() > end) return r; await sleep(50) } }
const free = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)) }) })

// The model's server. /bad/ gives a first file of the right size with one byte changed.
const asked = []
const shelf = http.createServer((q, r) => {
  asked.push(q.url)
  const [, part, name] = q.url.match(/^\/(good|bad)\/([\w.]+)$/) ?? []
  if (!FILES.some(f => f.name === name)) { r.writeHead(404); return r.end() }
  let b = fs.readFileSync(`${files}/${name}`)
  if (part === 'bad') { b = Buffer.from(b); b[100] ^= 1 }
  r.writeHead(200, { 'access-control-allow-origin': '*', 'content-length': b.length }); r.end(b)
})
const shelfPort = await free(); await new Promise(r => shelf.listen(shelfPort, '127.0.0.1', r))

const port = await free()
const hub = spawn(`${root}/out/heme-hub`, ['--port', port, '--page', `${root}/out/heme.html`], { stdio: 'ignore' }); await sleep(500)
const chrome = spawn('google-chrome', ['--headless=new', '--password-store=basic', '--mute-audio', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${dir}/chrome`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
process.on('exit', () => chrome.kill())
const url = await new Promise(r => { let s = ''; chrome.stderr.on('data', d => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) r(m[0]) }) })
const cdp = new WebSocket(url); await new Promise(r => cdp.onopen = r)
let id = 0; const waiting = new Map(), errors = []
cdp.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { waiting.get(d.id)(d); waiting.delete(d.id) } else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description) }
const raw = (method, params = {}, sessionId) => new Promise(r => { waiting.set(++id, r); cdp.send(JSON.stringify({ id, method, params, sessionId })) })

/* A tab whose page takes the model's files from `from`. `context` keeps a browser between tabs: what it stored stays. */
async function tab(from, context) {
  const browserContextId = context ?? (await raw('Target.createBrowserContext')).result.browserContextId
  const { result: { targetId } } = await raw('Target.createTarget', { url: 'about:blank', browserContextId }), { result: { sessionId } } = await raw('Target.attachToTarget', { targetId, flatten: true })
  const send = (m, p) => raw(m, p, sessionId), js = async x => (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true })).result?.result?.value
  await send('Page.enable'); await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true })
  await send('Page.navigate', { url: `http://localhost:${port}/` }); await until(() => js('!!window.heme && !!heme.text()'), 8000)
  await js(`heme.meaningFrom = ${JSON.stringify(`http://127.0.0.1:${shelfPort}/${from}/`)}`)
  // The screen's words with its lines joined: a sentence may wrap.
  const text = async () => ((await js('heme.text()')) ?? '').replace(/\s+/g, ' ')
  const type = s => js(`for (const c of ${JSON.stringify(s + '\r')}) heme.key(c.charCodeAt(0))`)
  const shot = async n => fs.writeFileSync(`${root}/out/shots/meaning-${n}.png`, Buffer.from((await send('Page.captureScreenshot')).result.data, 'base64'))
  return { browserContextId, js, text, type, shot, close: async keep => { await raw('Target.closeTarget', { targetId }); if (!keep) await raw('Target.disposeBrowserContext', { browserContextId }) } }
}

try {
  let kept
  { // The first time: a sentence the tables don't know offers the helper; nothing is fetched before the yes.
    const t = await tab('good'); await sleep(1200)
    check('the page offers the meaning power', await t.js('(() => { try { return canMean } catch { return null } })()') !== false)
    await t.type('zorp the blarg'); await sleep(800)
    let s = await t.text()
    check('a sentence nobody knows shows the card about the helper, with its size in plain words', /Understand you better\?/.test(s) && /150 MB/.test(s), s)
    check('nothing is fetched before the yes', asked.length === 0, asked); await t.shot('card')
    await t.js('heme.key(121)') // y: the card's yes
    check('after the yes the four files are fetched from where the page says, each once', await until(() => asked.length === 4, 60000) && asked.every(u => u.startsWith('/good/')), asked)
    check('and Heme says the helper is here', await until(async () => /The helper is here/.test(await t.text()), 60000), await t.text()); await t.shot('ready')
    // One of the study's sentences (en-53) that the tables alone don't do, and that the model reads as a stopwatch.
    // The model answers in a few hundredths of a second here; held back for a second and a half, it shows that the
    // tables' answer is drawn without waiting for it.
    await t.js(`{ const send = Worker.prototype.postMessage; Worker.prototype.postMessage = function (m) { if (m?.kind === 'find') setTimeout(() => send.call(this, m), 1500); else send.call(this, m) } }`)
    const before = await t.text()
    await t.type('start a stopwatch'); await sleep(700)
    s = await t.text()
    check('the tables\' answer shows at once, before the model answers', s !== before && /Did you mean one of these\?/.test(s) && !/I read that as/.test(s), s); await t.shot('tables')
    check('the model\'s answer makes it a deed a moment later', await until(async () => /I read that as “A stopwatch”/.test(await t.text()), 6000), await t.text()); await t.shot('deed')
    kept = t.browserContextId; await t.close(true)
  }
  { // The same browser again: the model is kept on the device and not fetched again.
    const n = asked.length, t = await tab('good', kept); await sleep(1500)
    await t.type('zorp the blarg'); await sleep(2000)
    check('a kept model is not fetched again, and no card asks again', asked.length === n && !/Understand you better\?/.test(await t.text()), [asked.slice(n), await t.text()])
    await t.close()
  }
  { // A file that is not what was asked for is thrown away, said in plain words, and Heme works as before.
    const t = await tab('bad'); await sleep(1200)
    await t.type('understand me better'); await sleep(800)
    await t.js('heme.key(121)')
    check('a changed file is thrown away and said so', await until(async () => /was not what Heme asked for/.test(await t.text()), 30000), [asked, await t.text()])
    await t.type('a timer for 5 minutes'); await sleep(800)
    check('and the tables still work', /Timer|5:00|4:5/i.test(await t.text()), await t.text()); await t.shot('bad')
    await t.close()
  }
  check('nothing went wrong in the page', errors.length === 0, errors)
} finally { cdp.close(); chrome.kill(); hub.kill(); shelf.close() }
await sleep(500); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); console.log('failed:', bad); process.exit(bad ? 1 : 0)
