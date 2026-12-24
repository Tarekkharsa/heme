// Messages between people who both have Heme, through the real hub: Tom in a browser on a computer, Anna in a
// browser on a phone, Eve with a watch and Layla with an Arabic phone as kernels in Node. Each person has a circle
// of their own. First Tom and Anna are never there together: he writes and closes his browser, she opens hers and
// has it, from the hub's letterbox. `node tools/letters_test.mjs` after tools/build-core.sh, build-hub.sh and build-web.py.
// Pictures go to out/shots/letters-*.png. Chrome runs without a screen and without sound.
import { spawn } from 'child_process'
import fs from 'fs'
import net from 'net'
import os from 'os'
import path from 'path'
import { png } from './person.mjs'

const root = path.resolve(import.meta.dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heme-letters-'))
const shots = `${root}/out/shots`; fs.mkdirSync(shots, { recursive: true })
const sleep = t => new Promise(r => setTimeout(r, t))
let bad = 0; const check = (n, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + n); if (!ok) { bad++; console.log(String(more).split('\n').filter(l => l.trim()).join('\n')) } }
const until = async (f, t = 8000) => { const end = Date.now() + t; for (;;) { const r = await f(); if (r || Date.now() > end) return r; await sleep(40) } }
/// A link on a card. A long one goes on in the rows below, from the same column.
const linkIn = (text, what = 'share-') => {
  const rows = text.split('\n')
  for (let i = 0; i < rows.length; i++) {
    const m = rows[i].match(new RegExp(`https?://[^\\s]*#${what}[0-9A-Za-z-]*`)); if (!m) continue
    let s = m[0]; const col = [...rows[i].slice(0, m.index)].length
    for (const more of rows.slice(i + 1)) { const n = [...more].slice(col).join('').match(/^([0-9A-Z-]+)(\s|$)/); if (!n) break; s += n[1] }
    return s
  }
  return ''
}

const port = await new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)) }) })
// The letterbox is a folder of this test, never the one a real hub of this user has.
const hub = spawn(`${root}/out/heme-hub`, ['--port', port, '--page', `${root}/out/heme.html`, '--letters', `${dir}/letters`], { stdio: 'ignore' }); await sleep(500)

/// A device as a kernel in Node, at the real hub, with its own randomness.
async function device(name, cols, rows, o = {}) {
  const e = (await WebAssembly.instantiate(fs.readFileSync(`${root}/out/heme.wasm`), {})).instance.exports; e.__wasm_call_ctors?.()
  const pass = (b, f) => { const p = e.blood_alloc(Math.max(16, b.length), 16) >>> 0; new Uint8Array(e.memory.buffer).set(b, p); return f(p, b.length) }
  let h; pass(Buffer.from(name), (p, n) => { h = e.heme_boot(cols, rows, BigInt(Date.now()), o.powers ?? 0, p, n) })
  pass(crypto.getRandomValues(new Uint8Array(32)), (p, n) => e.heme_seed(h, p, n)); pass(Buffer.from(`localhost:${port}`), (p, n) => e.heme_hub(h, p, n)); pass(new Uint8Array(0), (p, n) => e.heme_load(h, p, n, 0))
  if (o.round) e.heme_shape(h, 1)
  e.heme_zone(h, (o.zone ?? 0) + 1440)
  const cap = 1 << 21, buf = e.blood_alloc(cap, 16) >>> 0, out = n => Buffer.from(new Uint8Array(e.memory.buffer, buf, n).slice()), t0 = performance.now()
  let ws = null, up = false, last = 0, rings = ''
  const dial = () => { const to = out(e.heme_dial(h, buf, cap)).toString(); if (!to) return; ws = new WebSocket(`ws://${to}/ws`); ws.binaryType = 'arraybuffer'; ws.onopen = () => { up = true; e.heme_linked(h, 1) }; ws.onmessage = m => pass(new Uint8Array(m.data), (p, n) => e.heme_link_in(h, p, n)); ws.onclose = () => { up = false; e.heme_linked(h, 0) } }
  const timer = setInterval(() => {
    last = Math.max(last + 1, Math.floor(performance.now() - t0) + 1000)
    const want = e.heme_tick(h, BigInt(last))
    if (want & 1) e.heme_save(h, buf, cap)
    if (want & 16) dial()
    if (want & 8192) rings = out(e.heme_rings(h, buf, cap)).toString()
    if (up) for (let n; (n = e.heme_link_out(h, buf, cap));) ws.send(out(n))
  }, 20)
  const d = {
    key(c) { e.heme_key(h, c, 0) },
    line(s) { for (const c of `${s}\r`) e.heme_key(h, c === '\r' ? 13 : c.codePointAt(0), 0) },
    text: () => out(e.heme_text(h, buf, cap)).toString(),
    parts: () => out(e.heme_parts(h, buf, cap)).toString(),
    rings: () => rings,
    tap(x, y) { e.heme_pointer(h, 0, x, y); e.heme_pointer(h, 2, x, y) },
    shot(file, cell = 16) {
      const w = cols * cell, ht = rows * 2 * cell, px = e.blood_alloc(w * ht * 4, 16) >>> 0
      e.heme_paint(h, px, w * ht, w, cell, 1)
      fs.writeFileSync(file, png(new Uint8Array(e.memory.buffer, px, w * ht * 4), w, ht)); e.blood_free(px, w * ht * 4)
    },
    stop() { clearInterval(timer); ws?.close() },
  }
  return d
}

// Two browsers, each with a profile of its own: two people.
async function browser(who) {
  const chrome = spawn('google-chrome', ['--headless=new', '--password-store=basic', '--mute-audio', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${dir}/${who}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
  process.on('exit', () => chrome.kill())
  const url = await new Promise(r => { let s = ''; chrome.stderr.on('data', d => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) r(m[0]) }) })
  const cdp = new WebSocket(url); await new Promise(r => cdp.onopen = r)
  let id = 0; const waiting = new Map(), errors = []
  cdp.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { waiting.get(d.id)(d); waiting.delete(d.id) } else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description) }
  const raw = (method, params = {}, sessionId) => new Promise(r => { waiting.set(++id, r); cdp.send(JSON.stringify({ id, method, params, sessionId })) })
  const { result: { targetId } } = await raw('Target.createTarget', { url: 'about:blank' }), { result: { sessionId } } = await raw('Target.attachToTarget', { targetId, flatten: true })
  const send = (m, p) => raw(m, p, sessionId), js = async x => (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true })).result?.result?.value
  await send('Page.enable'); await send('Runtime.enable')
  return {
    errors, js,
    view: (width, height, deviceScaleFactor, mobile) => Promise.all([send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile }), send('Emulation.setTouchEmulationEnabled', { enabled: mobile })]),
    go: async to => { await send('Page.navigate', { url: to }); await until(() => js('!!window.heme && !!heme.text()')) },
    text: () => js('heme.text()'),
    line: s => js(`for (const c of ${JSON.stringify(s + '\r')}) heme.key(c.codePointAt(0))`),
    key: c => js(`heme.key(${c})`),
    shot: async n => fs.writeFileSync(`${shots}/letters-${n}.png`, Buffer.from((await send('Page.captureScreenshot')).result.data, 'base64')),
    stop: () => { cdp.close(); chrome.kill() },
    // The person closes the browser: it ends as it does for them, and what the page saved is still in its folder.
    quit: async () => { const gone = new Promise(r => chrome.on('exit', r)); raw('Browser.close'); await Promise.race([gone, sleep(5000)]); chrome.kill() },
  }
}

let tom = await browser('tom'), anna = null
const errors = [], restarts = async p => (await p.js('heme.restarts')) ?? 0
let restarted = 0
const eve = await device('wear', 22, 11, { round: true }), layla = await device('android', 53, 52, { powers: 2048 })
/// Arabic stands on the screen in the order it is seen, from the right.
const seen = (text, s) => text.includes(s) || text.includes([...s].reverse().join(''))
const has = (p, s, t) => until(async () => seen((await p.text()) ?? '', s), t)
try {
  await tom.view(1280, 800, 1, false)
  await tom.go(`http://localhost:${port}/`)
  await tom.line('circle new')
  for (const d of [eve, layla]) d.line('circle new')
  await sleep(2000)

  // The first time: Tom says it, is asked what he is called, and gets a link to give to Anna in any way.
  await tom.line("write to Anna: I'm late")
  check('the first message asks what he is called', await has(tom, 'What'), await tom.text())
  await tom.line('Tom')
  check('then what a link means, with his words', await has(tom, 'Write to Anna with Heme') && (await tom.text()).includes("I'm late"), await tom.text())
  await tom.key('y'.codePointAt(0))
  const link = await until(async () => linkIn(await tom.text()))
  check('a link to give to Anna', link.includes('#share-'), await tom.text())
  await tom.key('y'.codePointAt(0))

  // Anna's browser was never open. His words lie in the hub's letterbox, and that is all he is told.
  await tom.key(27); await tom.line('open the conversation with Anna')
  check('with nobody of Anna there it says: in the letterbox', await has(tom, 'in the letterbox', 15000), await tom.text())
  check('and that this device needn\'t stay on', (await tom.text()).includes('waits in the letterbox'), await tom.text())
  check('never sent, arrived or read', !/\b(sent|arrived|read)\b/.test((await tom.text()).split('\n').filter(l => l.includes('letterbox')).join(' ')), await tom.text())
  await sleep(1000); await tom.shot('letterbox-tom')
  const boxes = () => fs.existsSync(`${dir}/letters`) ? fs.readdirSync(`${dir}/letters`).map(f => fs.readFileSync(`${dir}/letters/${f}`)) : []
  check('the hub holds sealed boxes, and none of his words', boxes().length === 1 && !boxes()[0].includes("I'm late") && !boxes()[0].includes('Tom'), boxes().length)
  // Tom closes his browser. Only now does Anna open hers.
  errors.push(...tom.errors); restarted += await restarts(tom); await tom.quit()
  anna = await browser('anna'); await anna.view(390, 844, 3, true); await anna.go(`http://localhost:${port}/`)
  await anna.line('circle new'); await sleep(2000)

  // Anna opens it on her phone: who wants to write, and that it is text from outside.
  await anna.line(link)
  check('Anna is asked, plainly', await has(anna, 'Tom wants to write with you', 12000) && (await anna.text()).includes('never does'), await anna.text())
  await anna.key('y'.codePointAt(0))
  check('the conversation opens with his words', await has(anna, "I'm late", 12000), await anna.text())
  await sleep(1500); await anna.shot('phone')

  // She answers in the field, and closes her browser when it lies in the letterbox. Then Tom opens his: her
  // answer is there, and that his own words were read, which her phone wrote into the conversation.
  await anna.line('on my way, 10 minutes')
  check('her answer lies in the letterbox too', await has(anna, 'in the letterbox', 15000), await anna.text())
  await sleep(1000); await anna.shot('letterbox-anna')
  errors.push(...anna.errors); restarted += await restarts(anna); await anna.quit()
  tom = await browser('tom'); await tom.view(1280, 800, 1, false); await tom.go(`http://localhost:${port}/`)
  await tom.line('open the conversation with Anna')
  check("Tom's computer has her answer", await has(tom, 'on my way, 10 minutes', 12000), await tom.text())
  check('and says what is known of his own', await has(tom, 'read', 12000), await tom.text())
  await sleep(1000); await tom.shot('computer')
  await tom.key(27)
  // From here on both are there.
  anna = await browser('anna'); await anna.view(390, 844, 3, true); await anna.go(`http://localhost:${port}/`)

  // A sentence is enough now, both ways. Her conversation is open: what a page says when it starts doesn't hide it.
  await anna.line('open the conversation with Tom'); await has(anna, 'on my way, 10 minutes', 12000)
  await tom.line('tell Anna dinner is at 8')
  check('a sentence goes at once', await has(anna, 'dinner is at 8', 12000), await anna.text())

  // A conversation of four, from one link: Eve on her watch and Layla in Arabic take it too.
  await tom.line('a group chat called Dinner')
  await has(tom, 'Dinner'); await tom.key('y'.codePointAt(0))
  const group = await until(async () => linkIn(await tom.text()))
  await tom.key('y'.codePointAt(0))
  check('one link for the group', group.includes('#share-') && group !== link, await tom.text())
  eve.line(group); layla.line(group)
  await until(() => /Tom/.test(eve.text()) && /Tom/.test(layla.text()), 12000)
  eve.key('y'.codePointAt(0)); layla.key('y'.codePointAt(0))
  await sleep(2500); eve.key(27); layla.key(27)
  layla.line('اكتب لDinner: سأحضر الخبز')
  // While Heme isn't looked at on the watch, what came is told to the body, to ring while Heme is closed.
  check('a new message is told to the body', await until(() => /\nletter-[0-9a-f]+\t\d+\t0\t[^\n]*الخبز/.test(eve.rings()), 12000), eve.rings())
  await tom.line('open the conversation with Dinner')
  check('Layla writes in Arabic, and Tom has it, from her', await until(async () => /android-\w+/.test(await tom.text()) && /[\uFE70-\uFEFF]/.test(await tom.text()), 15000), await tom.text())
  check('the sentence was understood, not sent as it was said', !(await tom.text()).includes('Dinner:'), await tom.text())
  eve.line('open the conversation with Dinner')
  check('the watch has it too', await until(() => eve.parts().includes('الخبز'), 12000), eve.parts())
  layla.line('open the conversation with Dinner')
  check('so has the Arabic phone, from the right', await until(() => layla.parts().includes('الخبز'), 12000), layla.parts())
  await sleep(1500)
  eve.shot(`${shots}/letters-watch.png`, 20); layla.shot(`${shots}/letters-arabic.png`, 16); await tom.shot('group')
  errors.push(...tom.errors, ...anna.errors); restarted += await restarts(tom) + await restarts(anna)
  check('nothing went wrong in the pages', errors.length === 0 && restarted === 0, [...errors, `restarts: ${restarted}`])
} finally { tom.stop(); anna?.stop(); eve.stop(); layla.stop(); hub.kill() }
await sleep(300); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); console.log('failed:', bad); process.exit(bad ? 1 : 0)
