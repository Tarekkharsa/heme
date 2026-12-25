// The model in the page, in a browser: the real page with the real kernel and the real worker (body/web/brain.js),
// under the hub's rules about what a page may reach. The engine and the model are stand-ins of a few hundred
// kilobytes, so this runs in the normal round; tools/brain_real_test.mjs does the same with the real ones.
// It checks that nothing is fetched before the person's yes, that a broken fetch goes on where it stopped, that a
// wrong piece is thrown away, that a question is answered through the kernel without a request to anywhere, that
// the model is never loaded twice and leaves the memory when it rests, and that it can be taken away again.
import { spawn } from 'child_process'
import crypto from 'crypto'
import fs from 'fs'
import http from 'http'
import path from 'path'

const root = path.resolve(import.meta.dirname, '..'), PIECE = 1 << 16
if (!fs.existsSync(`${root}/out/heme.html`)) { console.log('missing out/heme.html: run python3 tools/build-web.py first'); process.exit(2) }
const dir = fs.mkdtempSync(`${root}/out/brain-web-`)
fs.mkdirSync(`${root}/out/shots`, { recursive: true })
const sleep = t => new Promise(r => setTimeout(r, t))
let bad = 0; const check = (n, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + n, ok ? '' : JSON.stringify(more).replace(/(\\n)?\s{2,}/g, ' ').slice(0, 900)); if (!ok) bad++ }
const until = async (f, t = 5000) => { const end = Date.now() + t; for (;;) { const r = await f(); if (r || Date.now() > end) return r; await sleep(50) } }

// An engine that answers from a list and tells how often it was loaded and sent away, in the same worker.
const ENGINE = `const S = globalThis.standIn ??= { loads: 0, exits: 0, here: 0, most: 0 }
export class Wllama {
  setCompat(c) { S.compat = c }
  async loadModel(blobs, wants) { S.loads++; S.here++; S.most = Math.max(S.most, S.here); S.bytes = blobs[0].size; S.wasm = (await (await fetch('https://brain.invalid/wllama.wasm')).arrayBuffer()).byteLength; await new Promise(r => setTimeout(r, 200)) }
  async createChatCompletion(o) {
    const said = o.messages.at(-1).content, m = o.messages
    const text = /quux/.test(said) ? 'SAY loaded ' + S.loads + ', left ' + S.exits + ', at once ' + S.most + ', turns ' + m.length + ', first ' + m[0].role + ', form ' + o.grammar.startsWith('root ::= ("SAY"') + ', model ' + S.bytes + ', wasm ' + S.wasm + ', other build ' + S.compat + '.'
      : /pasta/.test(said) ? 'MAKE a timer for 11 minutes called Pasta' : 'SAY Serendipity is a happy find by chance.'
    return { choices: [{ message: { content: text } }] }
  }
  async exit() { S.exits++; S.here-- }
}
`
const made = { 'wllama.js': Buffer.from(ENGINE), 'wllama.wasm': crypto.randomBytes(1000), 'model.gguf': crypto.randomBytes(3 * PIECE + 3392) }
const sum = b => crypto.createHash('sha256').update(b).digest('hex')
const row = name => { const b = made[name], pieces = []; for (let at = 0; at < b.length; at += PIECE) pieces.push(sum(b.subarray(at, at + PIECE))); return `{ name: '${name}', url: 'http://127.0.0.1:PORT/${name}', size: ${b.length}, pieces: ${JSON.stringify(pieces)} }` }
// The page as it is built, with the stand-ins' table, small pieces and a short rest, on a device that can carry
// the model whatever this machine is.
const built = fs.readFileSync(`${root}/out/heme.html`, 'utf8'), open = '<script type="text/plain" id="brain">', at = built.indexOf(open) + open.length, end = built.indexOf('</script>', at)
const swap = (text, from, to) => { const n = text.split(from).length - 1; if (n !== 1) { console.log('the page changed, this test must follow:', String(from).slice(0, 60), n); process.exit(2) } return text.replace(from, to) }
let worker = built.slice(at, end)
worker = swap(worker, /\/\*FILES\*\/[\s\S]*?\/\*END\*\//, `export const FILES = { engine: [${row('wllama.js')}, ${row('wllama.wasm')}], model: [${row('model.gguf')}] }`)
worker = swap(worker, 'export const PIECE = 16 << 20', `export const PIECE = ${PIECE}`)
const workerOf = port => worker.replaceAll('127.0.0.1:PORT', `127.0.0.1:${port}`)
worker = swap(worker, 'helper(m => postMessage(m))', 'helper(m => postMessage(m), 1500)')
const pageOf = port => built.slice(0, at) + workerOf(port) + swap(built.slice(end), /return card && [^;]*;/, "return '1';")
const policy = fs.readFileSync(`${root}/hub/conn.blood`, 'utf8').match(/const POLICY: str = "([^"]+)"/)[1]

// One server for the page and for the files. In the mode `cut` it breaks off at the third piece of the model, in
// `bad` it changes a byte in it.
const asked = []
let mode = 'good', page = ''
const server = http.createServer((q, r) => {
  if (q.url === '/') { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': policy }); return r.end(page) }
  const name = q.url.slice(1), [, from, to] = (q.headers.range ?? '').match(/^bytes=(\d+)-(\d+)$/) ?? []
  if (!made[name]) { r.writeHead(404); return r.end() }
  asked.push(`${mode}/${name} ${from ?? ''}`)
  if (from === undefined) { r.writeHead(200, { 'access-control-allow-origin': '*' }); return r.end(made[name]) }
  if (mode === 'cut' && name === 'model.gguf' && +from >= 2 * PIECE) return q.socket.destroy()
  let b = Buffer.from(made[name].subarray(+from, +to + 1))
  if (mode === 'bad' && name === 'model.gguf' && +from === 2 * PIECE) b[7] ^= 1
  r.writeHead(206, { 'access-control-allow-origin': '*', 'content-range': `bytes ${from}-${to}/${made[name].length}` }); r.end(b)
})
await new Promise(r => server.listen(0, '127.0.0.1', r)); const port = server.address().port; page = pageOf(port)

const chrome = spawn('google-chrome', ['--headless=new', '--password-store=basic', '--mute-audio', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${dir}/chrome`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
process.on('exit', () => chrome.kill())
const url = await new Promise(r => { let s = ''; chrome.stderr.on('data', d => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) r(m[0]) }) })
const cdp = new WebSocket(url); await new Promise(r => cdp.onopen = r)
let id = 0; const waiting = new Map(), errors = []
cdp.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { waiting.get(d.id)(d); waiting.delete(d.id) } else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description) }
const raw = (method, params = {}, sessionId) => new Promise(r => { waiting.set(++id, r); cdp.send(JSON.stringify({ id, method, params, sessionId })) })

/* A tab, with the server in the mode `how`. `context` keeps a browser between tabs: what it stored stays. */
async function tab(how, context) {
  mode = how
  const browserContextId = context ?? (await raw('Target.createBrowserContext')).result.browserContextId
  const { result: { targetId } } = await raw('Target.createTarget', { url: 'about:blank', browserContextId }), { result: { sessionId } } = await raw('Target.attachToTarget', { targetId, flatten: true })
  const send = (m, p) => raw(m, p, sessionId), js = async x => (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true })).result?.result?.value
  await send('Page.enable'); await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 800, deviceScaleFactor: 1, mobile: false })
  await send('Page.navigate', { url: `http://localhost:${port}/` }); await until(() => js('!!window.heme && !!heme.text()'), 8000)
  const text = async () => ((await js('heme.text()')) ?? '').replace(/\s+/g, ' ')
  const type = s => js(`for (const c of ${JSON.stringify(s + '\r')}) heme.key(c.charCodeAt(0))`)
  const shot = async n => fs.writeFileSync(`${root}/out/shots/brain-${n}.png`, Buffer.from((await send('Page.captureScreenshot')).result.data, 'base64'))
  // What this site keeps of the model on the device: each file's name and size.
  const keeps = () => js(`navigator.storage.getDirectory().then(async d => { const out = []; try { const b = await d.getDirectoryHandle('heme-brain'); for await (const [n, f] of b.entries()) out.push(n + ' ' + (await f.getFile()).size) } catch {} return out.sort().join(', ') })`)
  return { browserContextId, js, text, type, shot, keeps, close: async keep => { await raw('Target.closeTarget', { targetId }); if (!keep) await raw('Target.disposeBrowserContext', { browserContextId }) } }
}

try {
  let kept
  { // The first time: a sentence Heme can't answer offers the model; nothing is fetched before the yes; a break is said.
    const t = await tab('cut'); await sleep(1200)
    check('the page finds that this device can carry the model', await t.js('(() => { try { return canThink } catch { return null } })()') === '1')
    await t.type('what does serendipity mean'); await sleep(800)
    let s = await t.text()
    check('a question Heme can\'t answer shows the card about the AI, with its size in plain words', /An AI on this device\?/.test(s) && / GB/.test(s) && /never leaves it/.test(s), s); await t.shot('card')
    check('nothing is fetched before the yes, and nothing is kept', asked.length === 0 && await t.keeps() === '', [asked, await t.keeps()])
    await t.js('heme.key(121)') // y: the card's yes
    check('after the yes Heme says that it fetches', await until(async () => /Fetching the AI/.test(await t.text()), 5000), await t.text())
    check('a connection that breaks is said in plain words', await until(async () => /No connection\. Heme will try again later/.test(await t.text()), 20000), [asked, await t.text()]); await t.shot('break')
    check('the pieces that came whole are kept, the broken one is not', await t.keeps() === `model.gguf ${2 * PIECE}, wllama.js ${made['wllama.js'].length}, wllama.wasm 1000`, await t.keeps())
    await t.type('a timer for 5 minutes'); await sleep(800)
    check('and Heme works as before', /Timer|5:00|4:5/i.test(await t.text()), await t.text())
    kept = t.browserContextId; await t.close(true)
  }
  { // The same browser later: it goes on where it stopped, without asking again.
    const n = asked.length, t = await tab('good', kept)
    check('after a break the fetching goes on by itself and Heme says when the AI is here', await until(async () => /The AI is here/.test(await t.text()), 20000), [asked.slice(n), await t.text()]); await t.shot('ready')
    check('only the two pieces that were missing are fetched', asked.slice(n).join(', ') === `good/model.gguf ${2 * PIECE}, good/model.gguf ${3 * PIECE}`, asked.slice(n))
    const m = asked.length
    await t.type('what does serendipity mean')
    check('a question is answered by the model, through the kernel', await until(async () => /Serendipity is a happy find by chance/.test(await t.text()), 8000), await t.text()); await t.shot('answer')
    await t.type('the pasta wants eleven minutes of boiling')
    check('and a wish it understood is made by the kernel as any other', await until(async () => /11 minutes|11:00|10:5/.test(await t.text()), 8000), await t.text())
    await t.type('what does quux mean')
    let s = await until(async () => (await t.text()).match(/loaded (\d+), left (\d+), at once (\d+), turns (\d+), first (\w+), form (\w+), model (\d+), wasm (\d+), other build (\w+)\./), 8000)
    check('the model was loaded once for all of them', s?.[1] === '1' && s?.[2] === '0' && s?.[3] === '1', s?.[0] ?? await t.text())
    check('it is asked the rules, then the examples as a conversation, and held to the form of an answer', +s?.[4] > 20 && s?.[5] === 'system' && s?.[6] === 'true', s?.[0])
    check('it gets the checked bytes from the device, and never the engine\'s other build', s?.[7] === String(made['model.gguf'].length) && s?.[8] === '1000' && s?.[9] === 'null', s?.[0])
    await sleep(3000)
    await t.type('tell me what quux means')
    s = await until(async () => (await t.text()).match(/loaded 2, left 1, at once 1,/), 8000)
    check('after a rest the model left the memory, and the next question loads it again, never two at once', !!s, await t.text())
    check('no question went anywhere', asked.length === m, asked.slice(m))
    kept = t.browserContextId; await t.close(true)
  }
  { // The same browser again: the model is here at once, and it can be taken away.
    const n = asked.length, t = await tab('good', kept); await sleep(1500)
    await t.type('what does serendipity mean')
    check('a kept model answers without any fetching and without a card', await until(async () => /Serendipity is a happy find by chance/.test(await t.text()), 8000) && asked.length === n, [asked.slice(n), await t.text()])
    await t.type('take the AI away')
    check('taken away, Heme says it is gone', await until(async () => /The AI is gone from this device/.test(await t.text()), 8000), await t.text()); await t.shot('gone')
    check('and nothing of it is left on the device', await until(async () => await t.keeps() === '', 3000), await t.keeps())
    await t.type('what does serendipity mean'); await sleep(1500)
    const s = await t.text()
    check('then Heme answers by itself again and does not ask a second time', !/Serendipity is a happy find/.test(s) && !/An AI on this device\?/.test(s) && asked.length === n, s)
    await t.close()
  }
  { // A piece that is not what was pinned is thrown away, said in plain words, and never reaches the engine.
    const t = await tab('bad'); await sleep(1200)
    await t.type('get an AI'); await sleep(800)
    check('asking for it by words shows the card', /An AI on this device\?/.test(await t.text()), await t.text())
    await t.js('heme.key(121)')
    check('a changed piece is thrown away and said so', await until(async () => /was not what Heme asked for/.test(await t.text()), 20000), [asked, await t.text()])
    check('and only the pieces before it are kept', (await t.keeps()).startsWith(`model.gguf ${2 * PIECE},`), await t.keeps())
    await t.type('what does serendipity mean'); await sleep(1500)
    check('so no model answers', !/Serendipity is a happy find/.test(await t.text()), await t.text())
    await t.close()
  }
  check('nothing went wrong in the page', errors.length === 0, errors)
} finally { cdp.close(); chrome.kill(); server.close() }
await sleep(500); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); console.log('failed:', bad); process.exit(bad ? 1 : 0)
