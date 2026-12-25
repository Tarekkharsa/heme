// The model in the page with the real engine and a real model, in a browser of its own: the real page, kernel and
// worker (body/web/brain.js) under the hub's rules, the engine's and the model's own bytes from out/ai/brain
// (node tools/brain_get.mjs fetches them) through a server of this test, and no way out to the internet.
// It fetches after the person's yes, asks sentences in the five languages through the kernel, and says how long
// each took, how much memory the browser held, and that the memory came back after the rest.
//   node tools/brain_real_test.mjs [--gpu vulkan|swiftshader|off] [--rest]
// --gpu says how this Chrome gets a graphics card: the machine's own through Vulkan, one computed by the processor,
// or none (then the engine runs on the processor alone, on one thread, as on a page that is not isolated).
// The times are those of the machine this runs on; the last line names what the engine said it runs on.
import { spawn, execSync } from 'child_process'
import fs from 'fs'
import http from 'http'
import path from 'path'

const root = path.resolve(import.meta.dirname, '..'), files = `${root}/out/ai/brain`
const arg = (n, or) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : or }
const gpu = arg('--gpu', 'vulkan'), rests = process.argv.includes('--rest')
const SERVED = { 'index.min.js': 'wllama.js', 'wllama.wasm': 'wllama.wasm', 'gemma-4-E2B_q4_0-it.gguf': 'model.gguf' }
for (const f of Object.values(SERVED)) if (!fs.existsSync(`${files}/${f}`)) { console.log(`missing out/ai/brain/${f}: run node tools/brain_get.mjs first`); process.exit(2) }
if (!fs.existsSync(`${root}/out/heme.html`)) { console.log('missing out/heme.html: run python3 tools/build-web.py first'); process.exit(2) }
// Chrome's own folder is on the disk: the model kept in it is more than a gigabyte.
const dir = fs.mkdtempSync(`${root}/out/brain-real-`)
const sleep = t => new Promise(r => setTimeout(r, t))
let bad = 0; const check = (n, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + n, ok ? '' : JSON.stringify(more).replace(/(\\n)?\s{2,}/g, ' ').slice(0, 900)); if (!ok) bad++ }
const until = async (f, t = 5000, step = 100) => { const end = Date.now() + t; for (;;) { const r = await f(); if (r || Date.now() > end) return r; await sleep(step) } }

const asked = []
const server = http.createServer((q, r) => {
  if (q.url === '/') { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': policy }); return r.end(page) }
  const name = SERVED[path.basename(q.url)], [, from, to] = (q.headers.range ?? '').match(/^bytes=(\d+)-(\d+)$/) ?? []
  if (!name || from === undefined) { r.writeHead(404); return r.end() }
  asked.push(`${name} ${from}`)
  const all = fs.statSync(`${files}/${name}`).size, end = Math.min(+to, all - 1)
  r.writeHead(206, { 'access-control-allow-origin': '*', 'content-length': end - from + 1, 'content-range': `bytes ${from}-${end}/${all}` })
  fs.createReadStream(`${files}/${name}`, { start: +from, end }).pipe(r)
})
await new Promise(r => server.listen(0, '127.0.0.1', r)); const port = server.address().port

// The page as it is built, with the two servers' names changed to this test's, on a device that can carry the
// model whatever this machine is, and the engine's own log passed on so that the test can say what it ran on.
const built = fs.readFileSync(`${root}/out/heme.html`, 'utf8'), open = '<script type="text/plain" id="brain">', at = built.indexOf(open) + open.length, end = built.indexOf('</script>', at)
const swap = (text, from, to) => { const n = text.split(from).length - 1; if (n !== 1) { console.log('the page changed, this test must follow:', String(from).slice(0, 60), n); process.exit(2) } return text.replace(from, to) }
let worker = swap(built.slice(at, end), /const ENGINE = '[^']+', HF = '[^']+'/, `const ENGINE = 'http://127.0.0.1:${port}/', HF = 'http://127.0.0.1:${port}/'`)
worker = swap(worker, 'const quiet = () => {}', "const said = new BroadcastChannel('brain-log'), quiet = (...a) => said.postMessage(a.map(String).join(' '))")
worker = swap(worker, 'suppressNativeLog: true', 'suppressNativeLog: false')
// What the engine answered and how long it read and wrote, for the times below.
worker = swap(worker, 'r = await w.createChatCompletion({ ...wanted, abortSignal: limit })', "r = await w.createChatCompletion({ ...wanted, abortSignal: limit }); new BroadcastChannel('brain-log').postMessage('answered ' + JSON.stringify({ text: r.choices?.[0]?.message?.content, t: r.timings }))")
// On the processor alone a slow computer may need longer than the worker's two minutes. Here it gets a quarter of an hour, to say how long it is.
if (gpu === 'off') worker = swap(worker, 'AbortSignal.timeout?.(120_000)', 'AbortSignal.timeout?.(900_000)')
const page = built.slice(0, at) + worker + swap(built.slice(end), /return card && [^;]*;/, "return '1';")
const policy = fs.readFileSync(`${root}/hub/conn.blood`, 'utf8').match(/const POLICY: str = "([^"]+)"/)[1]

const cards = { vulkan: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=vulkan', '--ignore-gpu-blocklist'], swiftshader: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan'], off: ['--disable-gpu', '--disable-features=WebGPU'] }[gpu]
const chrome = spawn('google-chrome', ['--headless=new', '--password-store=basic', '--mute-audio', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${dir}/chrome`,
  // Nothing but this test's server can be reached.
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', ...cards, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
process.on('exit', () => chrome.kill())
const url = await new Promise(r => { let s = ''; chrome.stderr.on('data', d => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) r(m[0]) }) })
const cdp = new WebSocket(url); await new Promise(r => cdp.onopen = r)
let id = 0; const waiting = new Map(), errors = []
cdp.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { waiting.get(d.id)(d); waiting.delete(d.id) } else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description) }
const raw = (method, params = {}, sessionId) => new Promise(r => { waiting.set(++id, r); cdp.send(JSON.stringify({ id, method, params, sessionId })) })
// What all of this browser's programs hold in memory, in megabytes.
const held = () => { try { return Math.round(execSync(`ps -eo rss=,args= | grep -F -- '--user-data-dir=${dir}/chrome' | grep -v grep | awk '{ n += $1 } END { print n }'`).toString() / 1024) } catch { return 0 } }

try {
  const { result: { targetId } } = await raw('Target.createTarget', { url: 'about:blank' }), { result: { sessionId } } = await raw('Target.attachToTarget', { targetId, flatten: true })
  const send = (m, p) => raw(m, p, sessionId), js = async x => (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true })).result?.result?.value
  await send('Page.enable'); await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 800, deviceScaleFactor: 1, mobile: false })
  await send('Page.navigate', { url: `http://localhost:${port}/` }); await until(() => js('!!window.heme && !!heme.text()'), 8000)
  await js(`{ window.brainLog = []; new BroadcastChannel('brain-log').onmessage = ev => brainLog.push(ev.data) }`)
  const text = async () => ((await js('heme.text()')) ?? '').replace(/\s+/g, ' ')
  const type = s => js(`for (const c of ${JSON.stringify(s + '\r')}) heme.key(c.charCodeAt(0))`)
  console.log(`chrome ${(await raw('Browser.getVersion')).result.product}, graphics card: ${await js(`(async () => { const a = await navigator.gpu?.requestAdapter().catch(() => null); return a ? [a.info?.vendor, a.info?.architecture, a.info?.description].filter(Boolean).join(' ') || 'yes' : 'none' })()`)}, isolated: ${await js('crossOriginIsolated')}`)
  const empty = held()

  await sleep(1000); await type('get an AI'); await sleep(800)
  check('asking for it shows the card with the size of the model', /3\.4 GB/.test(await text()), await text())
  check('nothing is fetched before the yes', asked.length === 0, asked)
  let t = Date.now(); await js('heme.key(121)')
  const shown = new Set()
  check('the model is fetched, checked piece by piece, and Heme says when it is here', await until(async () => { const s = await text(), m = s.match(/Fetching the AI[^.]*\.|No connection[^.]*\.|[^.]*not what Heme asked for[^.]*\.|[^.]*not enough room[^.]*\.|The AI could not start[^.]*\./); if (m && !shown.has(m[0])) { shown.add(m[0]); console.log(`      ${((Date.now() - t) / 1000).toFixed(0)} s: ${m[0]}`) } return /The AI is here/.test(s) || shown.size > 0 && /No connection|not what Heme asked|not enough room|could not start/.test([...shown].join(' ')) }, 1_800_000, 300) && /The AI is here/.test(await text()), [await text(), asked.slice(-3)])
  const all = Object.values(SERVED).reduce((n, f) => n + fs.statSync(`${files}/${f}`).size, 0)
  console.log(`fetched and checked ${Math.round(all / 1e6)} MB in ${((Date.now() - t) / 1000).toFixed(0)} s from a server on this machine, in ${asked.length} pieces`)
  const n = asked.length

  // A deed, an answer and an honest no; then one sentence in each of the other languages.
  const said = [
    ['en', 'how many legs does a horse have', /\bfour\b|\b4 legs/i], ['en', 'the pasta needs 11 minutes', /11 minutes|11:00|10:5\d/], ['en', 'who won the football match last night', /can.t know|cannot know|don.t know|no news/i],
    ['ar', 'ترجم صباح الخير إلى الفرنسية', /bonjour/i], ['de', 'was sind 80 Dollar in Euro', /USD|EUR/], ['fr', "quelle est la capitale de l'Australie", /Canberra/i], ['es', 'cuántas patas tiene un caballo', /cuatro/i],
  ]
  const times = [], answers = async () => JSON.parse(await js('JSON.stringify(brainLog.filter(l => l.startsWith("answered ")).map(l => JSON.parse(l.slice(9))))'))
  for (const [lang, say, want] of gpu === 'off' ? said.slice(0, 2) : said) {
    const had = (await answers()).length; t = Date.now(); await type(say)
    // An answer, or Heme's word that there is none.
    const got = await until(async () => (await answers())[had] ?? (/could not start|gave up on this one|larger AI/.test(await text()) ? { text: 'no answer: ' + ((await text()).match(/[^.]*(could not start|gave up)[^.]*\./) ?? [''])[0] } : null), 1_000_000, 200), took = (Date.now() - t) / 1000
    await sleep(700)
    const right = !!got && want.test((await text()).replace(say, ''))
    times.push(took)
    const e = got?.t ?? {}
    console.log(`${right ? 'ok   ' : 'miss '} ${lang} ${took.toFixed(1).padStart(6)} s  ${say}  =>  ${String(got?.text).slice(0, 90)}   [read ${e.prompt_n ?? '?'} tokens in ${((e.prompt_ms ?? 0) / 1000).toFixed(1)} s, kept ${e.cache_n ?? '?'}, wrote ${e.predicted_n ?? '?'} in ${((e.predicted_ms ?? 0) / 1000).toFixed(1)} s]`)
    // A draft is kept, so the next sentence starts from a quiet screen.
    await sleep(300); if (/Keep it, change it or drop it|behalten|garder|guardar/.test(await text())) { await js('heme.key(121)'); await sleep(500) }
  }
  const log = (await js('brainLog.join("\\n")')) ?? '', on = (log.match(/[^\n]*(offloaded \d+\/\d+ layers|WebGPU|webgpu)[^\n]*/gi) ?? []).slice(0, 4)
  // All the engine said, for somebody who wants to know why it was slow or where it ran.
  fs.writeFileSync(`${root}/out/brain-real-${gpu}.log`, log)
  check('the first answer came', times[0] < 600, times)
  check('no question went anywhere: nothing more was fetched', asked.length === n, asked.slice(n))
  const loaded = held()
  console.log(`first answer after ${times[0].toFixed(1)} s (the engine starts, loads the model and reads the rules), then ${times.slice(1).map(x => x.toFixed(1)).join(', ')} s`)
  console.log(`memory of the whole browser: ${empty} MB before, ${loaded} MB with the model loaded`)
  if (rests) {
    await sleep(200_000)
    const after = held()
    check('after three minutes of rest the memory is given back', after < empty + (loaded - empty) / 3, { empty, loaded, after })
    console.log(`after the rest: ${after} MB`)
    t = Date.now(); await type('what is the capital of Australia')
    check('and the next question loads it again', await until(async () => /Canberra|Sydney/.test(await text()), 600_000, 200), await text())
    console.log(`the first answer after a rest took ${((Date.now() - t) / 1000).toFixed(1)} s`)
  }
  check('nothing went wrong in the page', errors.length === 0, errors)
  console.log('the engine said: ' + (on.join(' | ') || log.split('\n').filter(l => /backend|device|gpu|thread/i.test(l)).slice(0, 6).join(' | ') || '(nothing about where it runs)'))
} finally { cdp.close(); chrome.kill(); server.close() }
await sleep(500); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); console.log('failed:', bad); process.exit(bad ? 1 : 0)
