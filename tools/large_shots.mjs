// Pictures of the real page in Chrome on screens from a foldable phone to a television, with one, two, three
// and twelve things, to look at: out/shots/large/NAME-N.png, and all of them on one sheet, out/shots/sheet-large.png.
//   node tools/large_shots.mjs                    the page as it is built now
//   node tools/large_shots.mjs out/before/heme.html   an older page beside it, on the left of each pair
// `--only tv,laptop` shoots less. This checks nothing: a person looks at the sheet.
import { spawn } from 'child_process'
import fs from 'fs'
import path from 'path'

const root = path.resolve(import.meta.dirname, '..'), out = `${root}/out/shots/large`
const args = process.argv.slice(2), only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null
const before = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--only')
// Width and height as the browser says them, the pixels of the screen to one of those, and whether fingers are used.
// The television is the 96 by 27 cells its body gives: large letters, for somebody three metres away.
const SCREENS = {
  fold: [768, 840, 2, true], tablet: [820, 1180, 2, true], tabletwide: [1180, 820, 2, true], half: [960, 1080, 1, false],
  laptop: [1440, 900, 2, false], tv: [960, 540, 2, false], monitor: [2560, 1440, 1, false], ultrawide: [3440, 1440, 1, false],
}
const THINGS = ['a clock', 'a timer for 10 minutes', 'shopping list with milk, bread and eggs', 'count my coffees', 'days until Christmas', 'a calendar', 'a list of films', 'count my steps', 'a timer for 3 minutes', 'a list of books', 'count glasses of water', 'a list for the weekend']
const COUNTS = [0, 1, 2, 3, 12]

fs.mkdirSync(out, { recursive: true })
const dir = fs.mkdtempSync(`${root}/out/large-`)
const chrome = spawn('google-chrome', ['--headless=new', '--password-store=basic', '--no-first-run', '--remote-debugging-port=0', '--hide-scrollbars', '--allow-file-access-from-files', `--user-data-dir=${dir}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
process.on('exit', () => { chrome.kill(); fs.rmSync(dir, { recursive: true, force: true }) })
const url = await new Promise(r => { let s = ''; chrome.stderr.on('data', d => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) r(m[0]) }) })
const ws = new WebSocket(url); await new Promise(r => ws.onopen = r)
let id = 0; const waiting = new Map()
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { waiting.get(d.id)(d); waiting.delete(d.id) } }
const raw = (method, params = {}, sessionId) => new Promise(r => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params, sessionId })) })
const sleep = t => new Promise(r => setTimeout(r, t))
const until = async (f, t = 8000) => { const end = Date.now() + t; for (;;) { const r = await f(); if (r || Date.now() > end) return r; await sleep(50) } }

async function open(address, [width, height, deviceScaleFactor, mobile]) {
  const { result: { browserContextId } } = await raw('Target.createBrowserContext')
  const { result: { targetId } } = await raw('Target.createTarget', { url: 'about:blank', browserContextId })
  const { result: { sessionId } } = await raw('Target.attachToTarget', { targetId, flatten: true })
  const send = (m, p) => raw(m, p, sessionId)
  const js = async x => (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true })).result?.result?.value
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile })
  await send('Emulation.setTouchEmulationEnabled', { enabled: mobile })
  await send('Page.navigate', { url: address })
  return { js, send, shot: async file => fs.writeFileSync(file, Buffer.from((await send('Page.captureScreenshot')).result.data, 'base64')), close: () => raw('Target.disposeBrowserContext', { browserContextId }) }
}

// One page on one screen: what a person says, and a picture each time the count is one we want.
async function play(tag, address, name) {
  const p = await open(address, SCREENS[name])
  if (!await until(() => p.js('!!window.heme?.text?.()'))) { console.log(`${tag} ${name}: the page did not start`); await p.close(); return }
  await sleep(800)
  for (let n = 0; n <= THINGS.length; n++) {
    if (COUNTS.includes(n)) { await sleep(1500); await p.shot(`${out}/${tag}-${name}-${n}.png`) }
    if (n === THINGS.length) break
    await p.js(`for (const c of ${JSON.stringify(THINGS[n] + '\r')}) heme.key(c.charCodeAt(0))`)
    await sleep(700)
    // What is only tried so far is kept, as somebody who says yes would.
    if (/\bkeep\b/.test(await p.js('heme.text()') ?? '')) await p.js(`heme.key(121)`)
    await sleep(500)
  }
  await p.close()
}

const names = Object.keys(SCREENS).filter(n => !only || only.includes(n))
for (const name of names) {
  if (before) await play('before', `file://${path.resolve(before)}`, name)
  await play('after', `file://${root}/out/heme.html`, name)
  console.log(name)
}

// The sheet is a page of its own, and Chrome takes its picture: a row for each screen, a pair for each count.
const high = 300, pairs = before ? ['before', 'after'] : ['after']
const row = name => `<tr><th>${name}<br>${SCREENS[name][0]} × ${SCREENS[name][1]}</th>${COUNTS.map(n => `<td>${pairs.map(t => fs.existsSync(`${out}/${t}-${name}-${n}.png`) ? `<figure><img src="file://${out}/${t}-${name}-${n}.png" height="${high}"><figcaption>${t}, ${n}</figcaption></figure>` : '').join('')}</td>`).join('')}</tr>`
fs.writeFileSync(`${dir}/sheet.html`, `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#777;font:14px sans-serif;color:#fff}table{border-spacing:8px}td{white-space:nowrap;vertical-align:top}figure{display:inline-block;margin:0 4px 0 0}figcaption{background:#333;padding:2px 6px}img{display:block}th{text-align:left;font-weight:normal;vertical-align:top}</style><table>${names.map(row).join('')}</table>`)
const sheet = await open(`file://${dir}/sheet.html`, [1200, 800, 1, false])
await until(() => sheet.js(`document.readyState === 'complete' && [...document.images].every(i => i.complete)`), 30000)
const size = await sheet.js(`JSON.stringify([document.documentElement.scrollWidth, document.documentElement.scrollHeight])`)
const [w, h] = JSON.parse(size)
await sheet.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
await sleep(500)
await sheet.shot(`${root}/out/shots/sheet-large.png`)
console.log(`out/shots/sheet-large.png ${w} × ${h}`)
process.exit(0)
