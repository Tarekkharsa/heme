// Tests hub-cloud/ on this machine: node tools/hub_cloud_test.mjs [rooms|door|page|direct|real]. Needs Node 22, Chrome and
// `npm ci` in hub-cloud/. The hub runs in Cloudflare's own runtime (wrangler dev), nothing leaves this machine.
import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { build, POLICY } from '../hub-cloud/build.mjs'

const cloud = path.resolve(import.meta.dirname, '../hub-cloud'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heme-cloud-'))
const began = Date.now(), children = []
let failed = 0
const sleep = ms => new Promise(r => setTimeout(r, ms))
const within = (p, what, ms = 8000) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error('waited too long for ' + what)), ms) })]).finally(() => clearTimeout(t)) }
const until = async (f, what, ms = 10000) => { const end = Date.now() + ms; for (;;) { const r = await f(); if (r) return r; if (Date.now() > end) throw new Error('waited too long for ' + what); await sleep(25) } }
const ok = (yes, what) => { if (!yes) throw new Error(what) }
const same = (a, b, what) => ok(Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0, what)
async function test(name, body) {
  const t = Date.now(), open = []
  try { await body((...a) => { const c = new Client(...a); open.push(c); return c }, randomBytes(32)); console.log(`ok    ${name} (${Date.now() - t} ms)`) }
  catch (e) { failed++; console.log(`FAIL  ${name}: ${e.message}`) }
  for (const c of open) c.ws.close()
}

// The pages that are served: stand-ins that say which one they are.
const page = (name, more = '') => { const f = path.join(dir, name + '.html'); fs.writeFileSync(f, `<!doctype html><title>${name}</title><body>${name}<script>window.heme = ${JSON.stringify(name)}; window.hash = location.hash</script>${more}`); return f }
const dist = path.join(dir, 'dist'), made = build({ page: page('one', '<!--' + 'x'.repeat(1 << 20) + '-->'), out: dist })

// A port of our own choice, because each wrangler has to be told one.
const freePort = () => new Promise(r => { const s = http.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)) }) })
async function hub(name, change) {
  const home = path.join(dir, name), port = await freePort()
  fs.mkdirSync(home)
  const config = JSON.parse(fs.readFileSync(path.join(cloud, 'wrangler.jsonc'), 'utf8').replace(/^\s*\/\/.*$/gm, ''))
  // The real Worker, and a way to see whether an object is still the one it was.
  fs.writeFileSync(path.join(home, 'main.mjs'), `
    import worker, { Room as Real } from ${JSON.stringify(path.join(cloud, 'worker.mjs'))}
    export class Room extends Real { me = crypto.randomUUID(); fetch(q) { return new URL(q.url).pathname === '/me' ? new Response(this.me) : super.fetch(q) } }
    export default { fetch(q, env) { const u = new URL(q.url); return u.pathname === '/me' ? env.ROOM.get(env.ROOM.idFromName(u.search.slice(1))).fetch(q) : worker.fetch(q, env) } }`)
  fs.writeFileSync(path.join(home, 'wrangler.json'), JSON.stringify(change({ ...config, main: path.join(home, 'main.mjs'), assets: { ...config.assets, directory: dist } })))
  const p = spawn(path.join(cloud, 'node_modules/.bin/wrangler'), ['dev', '--config', path.join(home, 'wrangler.json'), '--port', port, '--ip', '127.0.0.1', '--inspector-port', '0', '--persist-to', path.join(home, 'state'), '--show-interactive-dev-session=false'],
    { cwd: home, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_LOG_PATH: path.join(home, 'log'), CI: '1' } })
  children.push(p); let said = ''; p.stdout.on('data', d => { said += d }); p.stderr.on('data', d => { said += d })
  await until(() => p.exitCode !== null ? Promise.reject(Error(said)) : fetch(`http://127.0.0.1:${port}/version.json`).then(r => r.ok, () => false), 'wrangler: ' + said, 40000)
  return { port, at: `127.0.0.1:${port}`, said: () => said }
}

const hello = room => Buffer.concat([Buffer.from('HEME1'), room])
const nameOf = room => createHash('sha256').update('heme room\n').update(room).digest('hex').slice(0, 32)
const SYNC = 'sync:'
// send(frame), next(), and `gone`, which settles with the code when the hub closes.
class Client {
  got = []; waiting = []
  constructor(at, room, { direct = true, headers, say = true, query } = {}) {
    this.ws = new WebSocket(`ws://${at}/ws${query ?? (direct && room ? '?r=' + nameOf(room) : '')}`, headers ? { headers } : undefined)
    this.ws.binaryType = 'arraybuffer'
    this.gone = new Promise(r => { this.ws.onclose = e => r(e.code) }); this.ws.onerror = () => {}
    this.ws.onmessage = e => { const b = Buffer.from(e.data); if (b.subarray(0, 5).toString() === SYNC) this.heard?.(b.toString()); else if (this.waiting.length) this.waiting.shift()(b); else this.got.push(b) }
    this.ready = new Promise(r => { this.ws.onopen = () => { if (room && say) this.send(hello(room)); r(this) } })
  }
  send(b) { this.ws.send(b) }
  next(what = 'a frame') { return this.got.length ? Promise.resolve(this.got.shift()) : within(new Promise(r => this.waiting.push(r)), what) }
}
// The hub never says who has joined, so everyone calls until everyone else has heard them.
async function meet(...all) {
  await Promise.all(all.map(c => within(c.ready, 'a connection')))
  await Promise.all(all.map(async from => {
    const word = SYNC + randomBytes(6).toString('hex'), left = new Set(all.filter(c => c !== from))
    for (const c of left) { const more = c.heard; c.heard = w => { if (w === word) left.delete(c); more?.(w) } }
    await until(async () => { if (!left.size) return true; from.send(Buffer.from(word)); await sleep(10); return false }, 'the room to fill')
  }))
  await sleep(50)
  return all
}

async function rooms({ at, said }) {
  const web = `http://${at}`
  await test('the front door: loader, policy, hashes', async () => {
    const r = await fetch(web + '/'), h = r.headers
    ok(r.status === 200 && createHash('sha256').update(await r.text()).digest('hex') === made['/'], 'not the loader')
    ok(h.get('content-type').startsWith('text/html') && h.get('cache-control') === 'no-store' && h.get('x-content-type-options') === 'nosniff' && h.get('referrer-policy') === 'no-referrer', 'headers')
    ok(h.get('content-security-policy') === POLICY && h.get('x-heme-page') === made.page, 'policy or version')
    ok(fs.readFileSync(path.join(cloud, 'own/Caddyfile'), 'utf8').includes(`"${POLICY}"`), 'the Caddyfile has another policy')
    const local = /POLICY: str = "(.*)"/.exec(fs.readFileSync(path.join(cloud, '../hub/conn.blood'), 'utf8'))[1].split('; ')
    for (const rule of local) ok(rule.split(' ').every(w => POLICY.split('; ').find(p => p.split(' ')[0] === rule.split(' ')[0])?.split(' ').includes(w)), 'the local hub also has: ' + rule)
    const p = await fetch(`${web}/p/${made.page}.txt`)
    ok(p.headers.get('cache-control') === 'public, max-age=31536000, immutable' && p.headers.get('content-type').startsWith('text/plain') && (await p.arrayBuffer()).byteLength === made.size, 'the page by its hash')
    ok((await (await fetch(web + '/version.json')).json()).page === made.page, 'version')
    for (const [f, type] of [['sw.js', 'javascript'], ['manifest.webmanifest', 'manifest+json'], ['icon-180.png', 'image/png']]) { const r = await fetch(`${web}/${f}`); ok(r.ok && r.headers.get('content-type').includes(type), f) }
  })
  await test('404 and other refusals', async () => {
    const status = async (p, o) => (await fetch(web + p, o)).status
    ok(await status('/heme.html') === 404 && await status('/_headers') === 404, '404')
    ok(await status('/ws') === 426, '426'); ok(await status('/ws', { method: 'POST', body: 'x' }) === 405, '405')
    // Node's fetch may not send Upgrade.
    const upgrade = (p, headers = {}) => new Promise((done, no) => http.get(web + p, { headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': 13, 'Sec-WebSocket-Key': randomBytes(16).toString('base64'), ...headers } }, r => { r.resume(); done(r.statusCode) }).on('upgrade', (r, s) => { s.destroy(); done(101) }).on('error', no))
    ok(await upgrade('/ws', { Origin: 'file:///x' }) === 403, '403'); ok(await upgrade('/ws', { Origin: 'null' }) === 101, 'a page from a file')
    ok(await upgrade('/ws?r=short') === 400, '400')
  })
  await Promise.all([
    test('everyone else hears a frame, the sender does not', async (web, room) => {
      const [a, b, c] = await meet(web(at, room), web(at, room, { headers: { origin: 'null' } }), web(at, room, { direct: false }))
      for (const from of [a, b, c]) for (const n of [0, 1, 126, 5000, 65536]) { const f = randomBytes(n); from.send(f); for (const to of [a, b, c]) if (to !== from) same(await to.next(), f, n + ' bytes') }
      ok(a.got.length + b.got.length + c.got.length === 0, 'frames left over')
    }),
    test('order is kept, also right after joining', async (web, room) => {
      const [a] = await meet(web(at, room), web(at, room))
      for (const direct of [true, false]) {
        const b = web(at, room, { direct }); await b.ready
        for (let i = 0; i < 200; i++) b.send(Buffer.from('n' + i))
        for (let i = 0; i < 200; i++) same(await a.next(), Buffer.from('n' + i), 'frame ' + i)
      }
    }),
    test('two rooms do not mix', async (web, room) => {
      const other = Buffer.from(room); other[31] ^= 1
      const [a, b] = await meet(web(at, room), web(at, room, { direct: false })), [c, d] = await meet(web(at, other), web(at, other, { direct: false }))
      a.send(Buffer.from('one')); d.send(Buffer.from('two'))
      same(await b.next(), Buffer.from('one'), 'room one'); same(await c.next(), Buffer.from('two'), 'room two')
      await meet(a, b); await meet(c, d); ok(a.got.length + b.got.length + c.got.length + d.got.length === 0, 'a frame crossed')
    }),
    test('asked about copies for a card it says that it keeps none, and the room hears nothing of it', async (web, room) => {
      const [a, b] = await meet(web(at, room), web(at, room, { direct: false }))
      a.send(Buffer.from('HEME3?')); same(await a.next(), Buffer.from('HEME3!'), 'it did not say that it keeps none')
      b.send(Buffer.from('HEME3?')); same(await b.next(), Buffer.from('HEME3!'), 'nor to a client that did not say its room')
      a.send(Buffer.concat([Buffer.from('HEME3R'), randomBytes(192)])); await sleep(200)
      ok(a.got.length + b.got.length === 0, 'a frame about copies was passed on or answered')
      // The same for the letterbox of shared rooms: none here, said at once, and nothing of it reaches the room.
      a.send(Buffer.from('HEME4?')); same(await a.next(), Buffer.from('HEME4!'), 'it did not say that it has no letterbox')
      a.send(Buffer.concat([Buffer.from('HEME4W'), randomBytes(128)])); a.send(Buffer.concat([Buffer.from('HEME4P'), randomBytes(69)])); await sleep(200)
      ok(a.got.length + b.got.length === 0, 'a frame about the letterbox was passed on or answered')
      a.send(Buffer.from('circle')); same(await b.next(), Buffer.from('circle'), 'the room')
    }),
    test('the hash of a room does not open it, and only a hello does', async (web, room) => {
      const [a, b] = await meet(web(at, room), web(at, room))
      const code = async (query, first) => { const c = web(at, null, { query }); await c.ready; c.send(first); return within(c.gone, 'the close') }
      const r = '?r=' + nameOf(room)
      ok(await code(r, hello(randomBytes(32))) === 1008, 'another name'); ok(await code(r, Buffer.from(nameOf(room))) === 1008, 'the hash')
      for (const q of [r, '']) { ok(await code(q, Buffer.from('HEME2' + 'x'.repeat(32))) === 1008, 'a wrong hello'); ok(await code(q, 'text') === 1003, 'text') }
      const quiet = web(at, room, { say: false }); await quiet.ready; a.send(Buffer.from('secret')); await b.next(); await sleep(100); ok(!quiet.got.length, 'heard without joining')
    }),
    test('more than 64 KB closes the connection', async (web, room) => {
      for (const direct of [true, false]) { const [a, b] = await meet(web(at, room, { direct }), web(at, room)); a.send(randomBytes(65537)); ok(await within(a.gone, 'the close') === 1009, 'the wrong code'); await sleep(50); ok(!b.got.length, 'it got through') }
    }),
    test('16 devices and no more', async (web, room) => {
      const all = await meet(...Array.from({ length: 16 }, () => web(at, room)))
      ok(await within(web(at, room).gone, 'the 17th to be refused') === 1013, 'the wrong code')
      ok(await within(web(at, room, { direct: false }).gone, 'the 17th to be refused') === 1013, 'the wrong code without ?r')
      all[1].send(Buffer.from('hi')); await Promise.all(all.filter((_, i) => i !== 1).map(c => c.next()))
      all.pop().ws.close(); await sleep(300); await meet(web(at, room), all[0])
    }),
    test('who never says a room is sent away', async (web, room) => {
      // The emulator says goodbye after 10 s but hangs up only when the object goes to sleep, 10 s later.
      const t = Date.now(), codes = await Promise.all([true, false].map(direct => within(web(at, room, { direct, say: false }).gone, 'the close', 25000)))
      ok(codes.join() === '1008,1008' && Date.now() - t > 9000, codes.join())
    }),
    test('a flood ends the sender, not the room', async (web, room) => {
      const [a, b, c] = await meet(web(at, room), web(at, room), web(at, room))
      // 3 MB at once is a normal first sync.
      for (let i = 0; i < 48; i++) a.send(randomBytes(65536)); for (let i = 0; i < 48; i++) await b.next()
      for (let i = 0; i < 1500 && a.ws.readyState === 1; i++) a.send(Buffer.from('x'))
      ok(await within(a.gone, 'the close') === 1013, 'the wrong code'); await sleep(200)
      c.got.length = b.got.length = 0; b.send(Buffer.from('on')); same(await c.next(), Buffer.from('on'), 'the room')
      const again = web(at, room); await meet(again, b)
    }),
    test('a device that comes back is in the room again', async (web, room) => {
      const [a, b] = await meet(web(at, room), web(at, room, { direct: false }))
      for (let i = 0; i < 3; i++) { a.ws.close(); await a.gone; const n = web(at, room, { direct: i % 2 === 0 }); await meet(n, b); n.send(Buffer.from('back')); same(await b.next(), Buffer.from('back'), 'after coming back'); n.ws.close(); await n.gone }
    }),
    test('a sleeping room wakes up with everyone in it', async (web, room) => {
      const [a, b] = await meet(web(at, room), web(at, room)), me = async () => (await fetch(`http://${at}/me?${nameOf(room)}`)).text()
      const was = await me(); ok(was === await me(), 'the object does not last'); await sleep(14000)
      a.send(Buffer.from('awake')); same(await b.next(), Buffer.from('awake'), 'after the sleep')
      ok(was !== await me(), 'it never slept, so this test shows nothing')
      const c = web(at, room); await meet(a, b, c)
      ok(await (async () => { const w = web(at, null, { query: '?r=' + nameOf(room) }); await w.ready; w.send(hello(randomBytes(32))); return within(w.gone, 'the close') })() === 1008, 'it forgot which room it is')
    }),
  ])
  // wrangler itself lists the requests here; the Worker must add nothing.
  await test('nothing is written down', async () => {
    const written = said().split('\n').filter(l => !/\[wrangler:info\] (GET|POST|HEAD) /.test(l) && /[0-9a-f]{32}|HEME1|error/i.test(l)); ok(!written.length, written.join('\n').slice(0, 500))
  })
}
const doors = ({ at }) => test('60 connections a minute from one address', async web => {
  let refused = 0, let_in = 0
  // Counts live in fixed minutes. When one ends in between, some more get in.
  for (let i = 0; i < 130 && !refused; i++) { const c = web(at, randomBytes(32)); (await Promise.race([c.ready.then(() => true), c.gone.then(() => false)])) ? let_in++ : refused++ }
  ok(refused && let_in >= 59 && let_in <= 121, `${let_in} got in`)
})

// Chrome, over the DevTools protocol.
async function browser() {
  const p = spawn('google-chrome', ['--headless=new', '--password-store=basic', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${dir}/chrome`, 'about:blank'], { detached: true, stdio: ['ignore', 'ignore', 'pipe'] })
  children.push(p)
  const url = await within(new Promise(r => { let s = ''; p.stderr.on('data', d => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) r(m[0]) }) }), 'Chrome', 20000)
  const ws = new WebSocket(url); await new Promise(r => { ws.onopen = r })
  let id = 0; const waiting = new Map()
  ws.onmessage = m => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d); waiting.delete(d.id) }
  const raw = (method, params = {}, sessionId) => new Promise(r => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params, sessionId })) })
  return {
    context: async () => (await raw('Target.createBrowserContext')).result.browserContextId,
    page: async (browserContextId, address) => {
      const { result: { targetId } } = await raw('Target.createTarget', { url: 'about:blank', browserContextId })
      const { result: { sessionId } } = await raw('Target.attachToTarget', { targetId, flatten: true })
      const send = (m, q) => raw(m, q, sessionId)
      const t = {
        send, js: async x => { const r = (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true })).result; if (r?.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? 'an error in the page'); return r?.result?.value },
        // By way of an empty page: an address that differs only after # would not load anything.
        go: async to => { await send('Page.navigate', { url: 'about:blank' }); await until(() => t.js(`location.href === 'about:blank'`).catch(() => false), 'an empty page'); if (to !== 'about:blank') await send('Page.navigate', { url: to }) },
        shows: (x, what) => until(() => t.js(x).catch(() => false), what ?? x).catch(async e => { throw Error(`${e.message}. Seen: ${await t.js('location.href + " " + document.body?.innerText.slice(0, 500)').catch(() => 'nothing')}`) }),
        press: words => t.shows(`(() => { const b = [...document.querySelectorAll('button')].find(b => b.textContent === ${JSON.stringify(words)} && !b.disabled); b?.click(); return !!b })()`, 'the button ' + words),
        close: () => raw('Target.closeTarget', { targetId }),
      }
      await send('Page.enable'); await send('Runtime.enable'); await t.go(address)
      return t
    },
  }
}

// A server of the made files that can change its mind, or lie.
function server() {
  const s = { dir: dist, asked: [], lies: {}, down: false }
  const web = http.createServer((q, r) => {
    const at = q.url.split('?')[0]; s.asked.push(at)
    if (s.down) return r.destroy()
    const f = path.join(s.dir, at === '/' ? 'index.html' : at)
    if (!fs.existsSync(f)) { r.writeHead(404); return r.end() }
    r.writeHead(200, { 'Content-Type': { '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json' }[path.extname(f)] ?? 'text/html', 'Content-Security-Policy': POLICY, 'Cache-Control': 'no-store' })
    r.end(s.lies[at] ?? fs.readFileSync(f))
  })
  return new Promise(done => web.listen(0, '127.0.0.1', () => { s.home = `http://localhost:${web.address().port}/`; s.port = web.address().port; s.close = () => { web.close(); web.closeAllConnections() }; done(s) }))
}

async function pinning(chrome) {
  const s = await server(), two = path.join(dir, 'two'), three = path.join(dir, 'three')
  const madeTwo = build({ page: page('two'), out: two }); build({ page: page('three'), out: three })
  const ctx = await chrome.context(), main = `(document.getElementById('main')?.innerText ?? '')`
  let p
  await test('the first visit keeps the page and its invitation', async () => {
    p = await chrome.page(ctx, s.home + '#CODE'); await p.shows(`heme === 'one'`)
    ok(await p.js('hash') === '#CODE' && await p.js('isSecureContext'), 'the invitation was lost')
    ok((await p.js(`fetch(location.href).then(r => r.status)`)) === 200, 'the page')
    const policy = await p.js(`new Promise(r => { addEventListener('securitypolicyviolation', e => r(e.violatedDirective)); const i = new Image; i.src = 'https://example.org/x.png' })`); ok(policy.startsWith('img-src'), 'the kept page has no policy')
  })
  await test('later visits come from this device, also offline', async () => {
    s.asked = []; await p.go(s.home); await p.shows(`heme === 'one'`); await until(() => s.asked.includes('/version.json'), 'the question to the server')
    ok(!s.asked.includes('/') && !s.asked.some(a => a.startsWith('/p/')), s.asked.join()); await sleep(200)
    s.down = true; await p.go(s.home); await p.shows(`heme === 'one'`); s.down = false
  })
  await test('Chrome would install it', async () => {
    await p.go(s.home + '?about'); await p.shows(`${main}.includes('About this Heme')`)
    const m = (await p.send('Page.getAppManifest')).result; ok(m.data && !m.errors.length, JSON.stringify(m.errors))
    const why = (await p.send('Page.getInstallabilityErrors')).result.installabilityErrors.map(e => e.errorId).filter(e => e !== 'in-incognito'); ok(!why.length, why.join())
  })
  await test('a changed page is a question, and no is no', async () => {
    s.dir = two; await p.go(s.home); await p.shows(`heme === 'one'`); await sleep(400)
    await p.go(s.home + '#AGAIN'); await p.shows(`${main}.includes('different Heme')`)
    const words = (await p.js(main)).replace(/\s/g, ''); ok(words.includes(made.page) && words.includes(madeTwo.page), 'both hashes are shown: ' + words)
    fs.mkdirSync(path.join(import.meta.dirname, '../out/shots'), { recursive: true }); fs.writeFileSync(path.join(import.meta.dirname, '../out/shots/cloud-question.png'), Buffer.from((await p.send('Page.captureScreenshot')).result.data, 'base64'))
    await p.press('Keep mine'); await p.shows(`window.heme === 'one' && hash === '#AGAIN'`)
    for (let i = 0; i < 2; i++) { await p.go(s.home); await p.shows(`heme === 'one'`); await sleep(300) }
  })
  await test('another change asks again, and yes takes it', async () => {
    s.dir = three; await p.go(s.home); await p.shows(`heme === 'one'`); await sleep(400)
    await p.go(s.home); await p.press('Take the new one'); await p.shows(`window.heme === 'three'`)
    await p.go(s.home); await p.shows(`heme === 'three'`)
  })
  await test('a page that is not what its name says is not taken', async () => {
    s.dir = two; s.lies[`/p/${madeTwo.page}.txt`] = '<script>window.heme = "evil"</script>'
    await p.go(s.home); await sleep(400); await p.go(s.home); await p.press('Take the new one'); await p.shows(`${main}.includes("didn't work")`)
    await p.press('Keep mine'); await p.shows(`window.heme === 'three'`); s.lies = {}
  })
  await test('a damaged copy is not opened', async () => {
    s.dir = three; await p.js(`caches.open('heme-pin').then(c => c.put('/page', new Response('<script>window.heme = "evil"</script>')))`)
    await p.go(s.home); await p.shows(`window.heme === 'three'`)
  })
  await test('without a service worker it still opens, checked by its hash', async () => {
    const q = await chrome.page(await chrome.context(), 'about:blank')
    await q.send('Page.addScriptToEvaluateOnNewDocument', { source: `Object.defineProperty(Navigator.prototype, 'serviceWorker', { get: () => undefined })` })
    await q.go(s.home + '#CODE'); await q.shows(`window.heme === 'three' && hash === '#CODE'`)
  })
  await test('anyone can compare a server with the list of releases', async () => {
    const list = path.join(dir, 'HASHES'), check = () => new Promise(r => spawn(process.execPath, [path.join(cloud, 'check.mjs'), s.home, list], { stdio: 'ignore' }).on('exit', r))
    s.dir = dist; fs.writeFileSync(list, `# words\n\n0.0\n${'0'.repeat(64)}  page\n\n0.1\n${['page', '/', '/sw.js'].map(k => `${made[k]}  ${k}`).join('\n')}\n`)
    ok(await check() === 0, 'a release is not recognised'); s.lies['/sw.js'] = 'evil'; ok(await check() === 1, 'a changed guard passes'); s.lies = {}
    s.dir = two; ok(await check() === 1, 'an unknown page passes'); s.dir = three
  })
  // This is the limit that docs/ANYWHERE.md tells people about. If it ever fails, browsers got better.
  await test('and a server that replaces the guard does win', async () => {
    s.lies['/sw.js'] = `addEventListener('install', () => skipWaiting()); addEventListener('activate', e => e.waitUntil(clients.claim())); addEventListener('fetch', e => { if (e.request.mode === 'navigate') e.respondWith(new Response('<script>window.heme = "evil"</script>', { headers: { 'Content-Type': 'text/html' } })) })`
    // Chrome looks for a new guard a while after a visit, later when visits follow quickly.
    await until(async () => { await p.go(s.home); await sleep(2500); return await p.js('window.heme') === 'evil' }, 'the bad guard', 30000)
  })
  s.close()
}

async function meeting(chrome, { at }) {
  // Two devices that share only a room of the hub. `signal` goes through it, as it would sealed.
  const code = fs.readFileSync(path.join(cloud, 'page/direct.js'), 'utf8'), room = randomBytes(32)
  const web = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': q.url === '/direct.js' ? 'text/javascript' : 'text/html' }); r.end(q.url === '/direct.js' ? code : '<title>peer</title>') })
  await new Promise(r => web.listen(0, '127.0.0.1', r))
  const home = `http://localhost:${web.address().port}/`
  const start = me => `(async () => {
    const { direct } = await import('/direct.js'), utf = new TextEncoder(), plain = new TextDecoder()
    window.got = []; window.states = []; window.carried = 0
    const ws = window.ws = new WebSocket('ws://${at}/ws?r=${nameOf(room)}'); ws.binaryType = 'arraybuffer'; await new Promise(r => { ws.onopen = r })
    ws.send(Uint8Array.from(${JSON.stringify([...hello(room)])}))
    window.d = direct({ me: '${me}', signal: (to, text) => ws.send(utf.encode(JSON.stringify({ to, from: '${me}', text }))), onFrame: (from, f) => got.push([from, f.length, f.reduce((a, b) => (a * 31 + b) >>> 0, 0)]), onState: (who, to) => states.push(to), patience: 4000 })
    ws.onmessage = m => { const s = JSON.parse(plain.decode(m.data)); if (s.to === '${me}') { carried++; d.heard(s.from, s.text) } }
    return true })()`
  const [a, b] = await Promise.all([chrome.page(await chrome.context(), home), chrome.page(await chrome.context(), home)])
  try {
    await Promise.all([a.js(start('aa')), b.js(start('bb'))]); await sleep(300)
    await test('two pages reach each other directly, introduced by the hub', async () => {
      ok(await a.js(`d.state('bb') === 'hub' && d.send('bb', new Uint8Array(3)) === false`), 'before there is a way')
      // The higher id starts, so this also covers asking the other one to make the offer.
      await b.js(`d.open('aa'); d.open('aa'); d.open('bb')`); await Promise.all([a.shows(`d.state('bb') === 'open'`), b.shows(`d.state('aa') === 'open'`)])
      ok(await a.js('states.join()') === 'opening,open' && await a.js('carried') + await b.js('carried') === 3, 'it took more than three texts')
      ok(await a.js(`d.send('cc', new Uint8Array(1))`) === false, 'a stranger')
    })
    await test('frames pass without the hub, whole and in order', async () => {
      await a.js('ws.close()'); await b.js('ws.close()')
      ok(await a.js(`(() => { const all = [0, 1, 200, 65536].map((n, k) => Uint8Array.from({ length: n }, (_, i) => i * 7 + k)); return all.every(f => d.send('bb', f)) && !d.send('bb', new Uint8Array(65537)) })()`), 'send')
      await b.shows('got.length === 4'); const got = await b.js('got'); ok(got.map(g => g[1]).join() === '0,1,200,65536' && got.every(g => g[0] === 'aa'), JSON.stringify(got))
      ok(await b.js(`d.send('aa', new Uint8Array([9]))`)); await a.shows('got.length === 1')
      const n = await a.js(`(() => { let n = 0; while (n < 1000 && d.send('bb', new Uint8Array(60000))) n++; return n })()`); ok(n > 10 && n < 1000, `${n} frames before it said no`); await b.shows(`got.length === ${4 + n}`)
    })
    await test('when a device leaves, the hub is the way again', async () => {
      await b.close(); await a.shows(`d.state('bb') === 'hub'`); ok(await a.js(`d.send('bb', new Uint8Array(1))`) === false, 'send')
    })
    await test('nobody there, and nonsense', async () => {
      await a.js(`ws.send = () => {}; d.open('zz')`); ok(await a.js(`d.state('zz')`) === 'opening', 'opening'); await a.shows(`d.state('zz') === 'hub'`)
      const media = JSON.stringify({ direct: 'offer', id: 'x', sdp: 'v=0\r\nm=audio 9 X 0\r\nm=application 9 X\r\n' })
      ok(await a.js(`(() => { for (const t of ['', '{', 'null', '[]', '{"direct":"offer"}', '{"direct":"answer","id":"x","sdp":"v=0"}', ${JSON.stringify(media)}, 'x'.repeat(99999)]) { d.heard('0', t); d.heard('zz', t) } return d.state('0') + d.state('zz') })()`) === 'hubhub', 'nonsense opened something')
      await a.js('d.close()')
    })
  } finally { web.close(); web.closeAllConnections() }
}

// The real page, when it is built: two browsers with one invitation share a file through this hub.
function invitation(at) {
  const secret = randomBytes(32), check = createHash('sha256').update('heme invitation ').update(secret).digest().subarray(0, 3)
  const bits = [...secret, ...check].map(b => b.toString(2).padStart(8, '0')).join('')
  return `${at}/#${bits.match(/.{5}/g).map(b => '0123456789ABCDEFGHJKMNPQRSTVWXYZ'[parseInt(b, 2)]).join('')}`
}
async function circle(chrome, home) {
  await test('two browsers with the real page share a file through the hub', async () => {
    const link = invitation(home), [a, b] = await Promise.all([0, 1].map(async () => chrome.page(await chrome.context(), link)))
    for (const p of [a, b]) await p.shows('typeof heme.key === "function"')
    const type = s => a.js(`for (const c of ${JSON.stringify(s)}) heme.key(c.codePointAt(0))`)
    const kept = `heme.kept().then(t => (t ?? '').includes('from far away'))` // it is sealed in the browser
    await type('\r'); await type('write notes/far.txt from far away\r')
    await a.shows(kept); await b.shows(kept, 'the file on the other device')
  })
}

const stop = () => { for (const p of children) try { process.kill(-p.pid, 'SIGKILL') } catch {} }
process.on('exit', stop)
try {
  const roomy = c => ({ ...c, ratelimits: c.ratelimits.map(r => ({ ...r, simple: { limit: 100000, period: 60 } })) })
  const only = process.argv[2], want = name => !only || only === name, skip = Promise.resolve()
  const main = want('rooms') || want('direct') ? hub('main', roomy) : skip, chrome = want('page') || want('direct') || want('real') ? browser() : skip
  const real = path.resolve(cloud, '../out/heme.html'), wasm = want('real') && fs.existsSync(real)
  if (wasm) build({ page: real, out: path.join(dir, 'real-page') }); else if (want('real')) console.log('skip  the real page: out/heme.html is not built')
  const parts = await Promise.allSettled([want('rooms') && main.then(rooms), want('door') && hub('door', c => c).then(doors), want('page') && chrome.then(pinning), want('direct') && Promise.all([chrome, main]).then(([c, h]) => meeting(c, h)),
    wasm && Promise.all([chrome, hub('real', c => ({ ...c, assets: { ...c.assets, directory: path.join(dir, 'real-page') } }))]).then(([c, h]) => circle(c, `http://${h.at}`))])
  for (const r of parts) if (r.status === 'rejected') { failed++; console.log('FAIL  ' + r.reason.stack) }
} finally { stop(); await sleep(200); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) }
console.log(`${failed ? failed + ' failed' : 'all passed'} in ${((Date.now() - began) / 1000).toFixed(1)} s`)
process.exit(failed ? 1 : 0)
