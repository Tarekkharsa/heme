// Two of one person's devices tick Medicine while one of them is offline, and both come together: no tick is lost.
// `node tools/merge_test.mjs` after tools/build-all.sh. The real page twice in Chrome (two profiles) and the real hub.
// Pictures go to out/shots/merge-*.png.
import { spawn } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'

const root = path.resolve(import.meta.dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heme-merge-')), shots = `${root}/out/shots`
fs.mkdirSync(shots, { recursive: true })
const sleep = t => new Promise(r => setTimeout(r, t))
let bad = 0; const check = (n, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + n, ok ? '' : more); if (!ok) bad++ }
const until = async (f, t = 8000) => { const end = Date.now() + t; for (;;) { const r = await f(); if (r || Date.now() > end) return r; await sleep(40) } }

const hub = spawn(`${root}/out/heme-hub`, ['--port', '0', '--page', `${root}/out/heme.html`, '--copies', 'none'], { stdio: ['ignore', 'pipe', 'inherit'] })
const port = await new Promise(r => { let s = ''; hub.stdout.on('data', d => { s += d; const m = /127\.0\.0\.1:(\d+)/.exec(s); if (m) r(m[1]) }) })
const base = `http://127.0.0.1:${port}/`

const chrome = spawn('google-chrome', ['--headless=new', '--password-store=basic', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${dir}/chrome`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
process.on('exit', () => { chrome.kill(); hub.kill() }) // also when a test throws
const url = await new Promise(r => { let s = ''; chrome.stderr.on('data', d => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) r(m[0]) }) })
const ws = new WebSocket(url); await new Promise(r => ws.onopen = r)
let id = 0; const waiting = new Map(), errors = []
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { waiting.get(d.id)(d); waiting.delete(d.id) } else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description) }
const raw = (method, params = {}, sessionId) => new Promise(r => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params, sessionId })) })

// The page's connection to the hub can be cut and given back, as when a phone loses its network: a socket that is
// cut closes, and a new one can't be made until the network is back.
const NET = `(() => { const W = WebSocket; window.cut = false; window.sockets = [];
  window.WebSocket = function (u, p) { if (window.cut) throw Error('offline'); const w = new W(u, p); sockets.push(w); return w };
  window.WebSocket.prototype = W.prototype; })()`

/// A browser profile of its own, as a phone of its own would be.
async function device(name, width, height, mobile) {
  const { result: { browserContextId } } = await raw('Target.createBrowserContext')
  const { result: { targetId } } = await raw('Target.createTarget', { url: 'about:blank', browserContextId })
  const { result: { sessionId } } = await raw('Target.attachToTarget', { targetId, flatten: true })
  const send = (m, p) => raw(m, p, sessionId)
  const p = {
    js: async x => (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true })).result?.result?.value,
    text: async () => (await p.js('window.heme?.text?.() ?? ""')) ?? '',
    shows: (re, t) => until(async () => re.exec(await p.text()), t),
    says: (re, t) => until(async () => re.exec((await p.text()).replace(/[│╭╮╰╯─]/g, ' ').replace(/\s+/g, ' ')), t),
    shot: async n => fs.writeFileSync(`${shots}/merge-${name}-${n}.png`, Buffer.from((await send('Page.captureScreenshot')).result.data, 'base64')),
    go: async to => { await p.js('window.old = true'); await send('Page.navigate', { url: to }); await until(() => p.js('!window.old && !!window.heme && heme.text().length > 0')); await sleep(400) },
    key: c => p.js(`heme.key(${typeof c === 'number' ? c : c.codePointAt(0)})`),
    type: async s => { await p.js(`for (const c of ${JSON.stringify(s)}) heme.key(c === '\\n' ? 13 : c.codePointAt(0))`); await sleep(300) },
    where: async re => {
      const all = (await p.text()).split('\n'), lines = all.slice(0, -1), y = lines.findIndex(l => re.test(l)); if (y < 0) return null
      const x = [...lines[y].slice(0, lines[y].search(re))].length, box = await p.js(`(r => [r.x, r.y, r.width, r.height])(document.querySelector('canvas').getBoundingClientRect())`)
      return [box[0] + (x + 0.5) * box[2] / [...lines[0]].length, box[1] + (y + 0.5) * box[3] / lines.length]
    },
    tap: async re => { const at = await p.where(re); if (!at) return false; await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at[0], y: at[1] }] }); await sleep(60); await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(250); return true },
    off: () => p.js('window.cut = true; for (const w of sockets) w.close(); true'),
    on: () => p.js('window.cut = false; dispatchEvent(new Event("online")); true'),
  }
  await send('Page.enable'); await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', { source: NET })
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 3 : 1, mobile }); await send('Emulation.setTouchEmulationEnabled', { enabled: true })
  return p
}
/// What a page says when asked whether the tablets were taken, on one line.
const asked = async p => { await p.key(27); await p.type('did I take my tablets today\n'); await sleep(700); return (await p.text()).replace(/[│╭╮╰╯─]/g, ' ').replace(/\s+/g, ' ') }

try {
  const tablet = await device('tablet', 1024, 768, false), phone = await device('phone', 390, 844, true)
  await tablet.go(base)
  await tablet.type('name tablet\n'); await tablet.type('circle new\n')
  const link = (await tablet.shows(/http:\/\/127\.0\.0\.1:\d+\/#[\w-]+/))?.[0]; check('the tablet starts a circle', link, await tablet.text())
  await tablet.key(27)
  await tablet.type('medicine times\n'); await tablet.type('keep\n')
  check('Medicine is on the tablet', await tablet.shows(/Morning pills/) && await tablet.shows(/Evening pills/), await tablet.text())
  await phone.go(link); await sleep(1500)
  if (await phone.where(/\bjoin {3}/)) await phone.tap(/\bjoin {3}/)
  // A circle that lets nobody in by the link alone asks at the tablet.
  await sleep(1500); if (await tablet.where(/y let .* in|let it in/)) await tablet.key('y')
  check('the phone has Medicine from the circle', await until(async () => (await asked(phone)).includes('Morning pills: not ticked today'), 20000), await phone.text())
  await phone.key(27); await sleep(300)
  await phone.shot('together')

  // The phone loses its network. On it the morning is ticked, on the tablet the evening.
  await phone.off(); await sleep(1500)
  await phone.type('medicine\n'); await sleep(400)
  check('a tick on the offline phone', await phone.tap(/○ 8:00 Morning/) && (await asked(phone)).includes('Morning pills: taken today'), await phone.text())
  await tablet.key(27); await sleep(300)
  check('a tick on the tablet', await tablet.tap(/○ 20:00 Evening/) && (await asked(tablet)).includes('Evening pills: taken today'), await tablet.text())
  await sleep(3000)
  check('the phone was really apart', (await asked(tablet)).includes('Morning pills: not ticked today'), await tablet.text())
  await tablet.shot('apart'); await phone.shot('apart')

  // The network comes back: both ticks are on both, and nobody had to answer anything.
  await phone.on()
  const both = async p => { const t = await asked(p); return t.includes('Morning pills: taken today') && t.includes('Evening pills: taken today') }
  check('both ticks on the tablet', await until(() => both(tablet), 30000), await tablet.text())
  check('both ticks on the phone', await until(() => both(phone), 30000), await phone.text())
  await tablet.key(27); await phone.key(27); await sleep(500)
  check('nothing to answer about it', !/changed on|[Cc]lash|from-/.test(await tablet.text() + await phone.text()), await tablet.text() + await phone.text())
  await tablet.shot('after'); await phone.shot('after')
  check('no page errors', errors.length === 0, errors)
} finally { ws.close(); chrome.kill(); hub.kill(); await sleep(400); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) }
console.log('failed:', bad); process.exit(bad ? 1 : 0)
