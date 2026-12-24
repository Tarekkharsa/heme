// A person makes a card for their things, loses the only browser profile they had, and gets everything back in
// a new one: by the address the picture on the card holds, and by typing its letters. `node tools/card_test.mjs`
// after tools/build-all.sh. The real page in Chrome, the real hub, and a folder of this test for its copies.
// Pictures go to out/shots/card-*.png: the card on a computer, a phone and a watch.
import { spawn } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'

const root = path.resolve(import.meta.dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heme-card-')), shots = `${root}/out/shots`
fs.mkdirSync(shots, { recursive: true })
const sleep = t => new Promise(r => setTimeout(r, t))
let bad = 0; const check = (n, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + n, ok ? '' : more); if (!ok) bad++ }
const until = async (f, t = 8000) => { const end = Date.now() + t; for (;;) { const r = await f(); if (r || Date.now() > end) return r; await sleep(40) } }

// The hub keeps its copies in a folder of this test, never in the one a real hub of this user has.
const copies = `${dir}/copies`
const hub = spawn(`${root}/out/heme-hub`, ['--port', '0', '--page', `${root}/out/heme.html`, '--copies', copies, '--letters', 'none'], { stdio: ['ignore', 'pipe', 'inherit'] })
const port = await new Promise(r => { let s = ''; hub.stdout.on('data', d => { s += d; const m = /127\.0\.0\.1:(\d+)/.exec(s); if (m) r(m[1]) }) })
const base = `http://127.0.0.1:${port}/`
const kept = () => fs.existsSync(copies) ? fs.readdirSync(copies).filter(n => n.endsWith('.copy')) : []

const chrome = spawn('google-chrome', ['--headless=new', '--password-store=basic', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${dir}/chrome`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
process.on('exit', () => { chrome.kill(); hub.kill() }) // also when a test throws
const url = await new Promise(r => { let s = ''; chrome.stderr.on('data', d => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) r(m[0]) }) })
const ws = new WebSocket(url); await new Promise(r => ws.onopen = r)
let id = 0; const waiting = new Map(), errors = []
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { waiting.get(d.id)(d); waiting.delete(d.id) } else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description) }
const raw = (method, params = {}, sessionId) => new Promise(r => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params, sessionId })) })

const SIZES = { computer: [1440, 900, 1, false], phone: [390, 844, 3, true], watch: [200, 200, 2, true] }
/// A browser profile of its own: nothing of another one is in it. `gone()` throws it away, with all it kept.
async function profile(size, address = base) {
  const { result: { browserContextId } } = await raw('Target.createBrowserContext')
  const { result: { targetId } } = await raw('Target.createTarget', { url: 'about:blank', browserContextId })
  const { result: { sessionId } } = await raw('Target.attachToTarget', { targetId, flatten: true })
  const send = (m, p) => raw(m, p, sessionId)
  const p = {
    js: async x => (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true })).result?.result?.value,
    text: async () => (await p.js('window.heme?.text?.() ?? ""')) ?? '',
    shows: (re, t) => until(async () => re.exec(await p.text()), t),
    /// The same for a sentence that may be broken over lines of a frame.
    says: (re, t) => until(async () => re.exec((await p.text()).replace(/[│╭╮╰╯─]/g, ' ').replace(/\s+/g, ' ')), t),
    shot: async n => fs.writeFileSync(`${shots}/card-${n}.png`, Buffer.from((await send('Page.captureScreenshot')).result.data, 'base64')),
    view: async name => { const [width, height, deviceScaleFactor, mobile] = SIZES[name]; await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile }); await send('Emulation.setTouchEmulationEnabled', { enabled: mobile }) },
    go: async to => { await p.js('window.old = true'); await send('Page.navigate', { url: to }); await until(() => p.js('!window.old && !!window.heme && heme.text().length > 0')); await sleep(400) },
    key: c => p.js(`heme.key(${typeof c === 'number' ? c : c.codePointAt(0)})`),
    type: async s => { await p.js(`for (const c of ${JSON.stringify(s)}) heme.key(c === '\\n' ? 13 : c.codePointAt(0))`); await sleep(250) },
    /// Where words are on the screen, in pixels of the page.
    where: async re => {
      const all = (await p.text()).split('\n'), lines = all.slice(0, -1), y = lines.findIndex(l => re.test(l)); if (y < 0) return null
      const x = [...lines[y].slice(0, lines[y].search(re))].length, box = await p.js(`(r => [r.x, r.y, r.width, r.height])(document.querySelector('canvas').getBoundingClientRect())`)
      return [box[0] + (x + 1.5) * box[2] / [...lines[0]].length, box[1] + (y + 0.5) * box[3] / lines.length]
    },
    /// A finger on some words. False when they aren't there.
    tap: async re => { const at = await p.where(re); if (!at) return false; await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at[0], y: at[1] }] }); await sleep(60); await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(200); return true },
    gone: () => raw('Target.disposeBrowserContext', { browserContextId }),
  }
  await send('Page.enable'); await send('Runtime.enable'); await p.view(size)
  if (address) await p.go(address)
  return p
}
const GROUP = /(?<![0-9A-Z])[0-9A-HJKMNP-TV-Z]{8}(?![0-9A-Z])/g
/// The groups of letters on the screen, in the order they stand there.
const groups = async p => (await p.text()).match(GROUP) ?? []
/// The picture to scan is some twenty rows of blocks, wider than any drawing of a widget.
const pictured = async p => ((await p.text()).match(/[▀▄█]{20,}/g) ?? []).length >= 10

try {
  // A computer, with a list on it.
  const a = await profile('computer')
  await a.type('a shopping list with milk and eggs\n')
  check('a list is made and kept', await a.shows(/Milk/i) && await a.shows(/It is kept/), await a.text()); await sleep(800)
  await a.type('make me a card\n')
  check('Heme says what will happen and asks', await a.shows(/Keep a copy of your things\?/) && await a.shows(new RegExp(`127\\.0\\.0\\.1:${port}`)) && await a.shows(/Only a card opens it/), await a.text())
  await a.shot('ask'); await sleep(1500)
  check('nothing left the device before the yes', kept().length === 0 && !fs.existsSync(copies))
  await a.key('y')
  check('the card comes up once the copy is kept', await a.shows(/Your card/, 15000) && (await groups(a)).length === 8, await a.text())
  check('with a picture to scan beside the letters', await pictured(a), await a.text())
  const letters = await groups(a), code = letters.join('-')
  await a.shot('computer')
  const files = kept(), sealed = files.length === 1 ? fs.readFileSync(`${copies}/${files[0]}`).toString('latin1') : ''
  check('the hub holds one copy', files.length === 1, files.join())
  check('and can read nothing in it', sealed.length > 500 && !/milk|eggs|shopping|127\.0\.0\.1/i.test(sealed) && !letters.some(g => sealed.includes(g)), sealed.length)
  await a.key('y')
  await a.type('how old is my copy\n')
  check('how old the copy is can be asked', await a.shows(/Your copy is from .*copy number 1/s), await a.text())

  // The same card on a phone and on a watch: every letter can be read there too. A watch has no keys for a
  // sentence and a voice only gets a question (a kernel test says so), so the sentence is typed while the page
  // is larger and sent once it is as small as a watch.
  for (const size of ['phone', 'watch']) {
    await a.view('phone'); await a.go(base); await a.type('show my card')
    if (size === 'watch') { await a.view(size); await sleep(900) }
    await a.key(13); await a.shows(/Your card/)
    const seen = new Set(await groups(a)); await a.shot(size)
    for (let turn = 0; turn < 12 && seen.size < 8 && /more/.test(await a.text()); turn++) { await a.key('y'); await sleep(250); for (const g of await groups(a)) seen.add(g); if (turn === 0) await a.shot(size + '-2') }
    check(`on a ${size} every group of the card can be read`, letters.every(g => seen.has(g)), [...seen].join(' ') + '\n' + await a.text())
    for (let i = 0; i < 12 && /Your card|[0-9A-Z]{8}/.test(await a.text()); i++) await a.key(27)
  }
  // And in two other languages, one of them from the right (the screen holds its letters joined, as they are drawn).
  await a.view('computer'); await a.go(base)
  await a.type('auf Deutsch\n'); await a.type('zeig meine Karte\n')
  check('the card in German', await a.shows(/Ihre Karte/) && (await groups(a)).length === 8, await a.text()); await a.shot('german'); await a.key('y')
  await a.type('بالعربية\n'); await a.type('أرني بطاقتي\n')
  check('the card in Arabic', await until(async () => (await groups(a)).length === 8 && !/Ihre Karte|Your card/.test(await a.text())) && /[\ufe70-\ufeff]{4}/.test(await a.text()), await a.text()); await a.shot('arabic'); await a.key('y')

  // The only profile is thrown away, with everything that was kept in it.
  await a.gone()
  const b = await profile('phone')
  check('a new profile has nothing', !/Milk/i.test(await b.text()), await b.text())
  // The address in the picture: the page, and the letters after #.
  await b.go(`${base}#card-${letters.join('')}`)
  check('the address on the card finds the copy and says whose it is and from when', await b.shows(/Put these things here\?/, 15000) && await b.says(/A copy from browser-\w+, made .* It is copy number 1\./), await b.text())
  check('nothing is taken before the yes', !/Milk/i.test(await b.text()), await b.text())
  check('the letters are gone from the address', !(await b.js('location.href')).includes('card'), await b.js('location.href'))
  await b.shot('take-phone')
  check('a finger says yes', await b.tap(/take them/), await b.text())
  check('everything is back', await b.shows(/Your things are here/, 15000) && await b.shows(/Milk/i), await b.text())
  // The circle lets nobody in by the card alone: the device says where the yes has to come from, and waiting is one touch.
  // The numbers come from a device inside. The only one is gone, so there are none, and the device says what would bring them.
  check('the device says that it waits for a yes on another one, and that none of them is on', await b.shows(/say yes on your other device/, 15000) && await b.says(/Turn on a device that is in the circle\./) && !/numbers: \d/.test(await b.text()) && await b.says(/Say yes on one of your other devices/), await b.text())
  await sleep(900); await b.shot('door-phone'); await b.view('watch'); await sleep(500); await b.shot('door-watch'); await b.view('phone'); await sleep(500)
  check('a finger on "wait" puts the question away', await b.tap(/\bwait\b/) && await until(async () => !/say yes on your other device/.test(await b.text())), await b.text())
  check('and the device the copy came from can be taken out', await b.says(/browser-\w+ is still in your circle\. If it is lost, take it out\./) && await b.shows(/take the lost device out/), await b.text())
  await sleep(600); await b.shot('back-phone')

  // By typed letters, with one of them wrong at first.
  const c = await profile('computer')
  await c.type('put my things here\n')
  check('Heme asks for the letters', await c.shows(/Type the letters of your card/), await c.text())
  const last = code.at(-1), slip = code.slice(0, -1) + (last === '7' ? '8' : '7')
  await c.type(slip.toLowerCase() + '\n')
  check('a wrong letter is found and its group named', await c.shows(/Group 8 has a wrong letter/), await c.text()); await c.shot('slip')
  await c.key(8); await c.type(last.toLowerCase() + '\n')
  check('mended in the line, the letters find the copy', await c.shows(/Put these things here\?/, 15000), await c.text())
  await c.key('y')
  check('everything is back on the third device too', await c.shows(/Your things are here/, 15000) && await c.shows(/Milk/i), await c.text()); await sleep(600); await c.shot('back-computer')
  check('nothing of the card went into what is remembered', !(await c.js('JSON.stringify(Object.entries(localStorage))')).includes(letters[0]), '')

  // Forgotten on one device: the copy is gone from the hub, and the paper opens nothing.
  await c.type('forget the card\n')
  check('forgetting asks first', await c.shows(/Forget the card\?/), await c.text()); await c.shot('forget')
  await c.key('y')
  check('the copy at the hub is gone', await c.shows(/the card is useless now/, 15000) && await until(() => kept().length === 0), kept().join())
  const d = await profile('phone')
  await d.type(code + '\n')
  check('the old card opens nothing', await d.shows(/There is no copy for this card/, 15000), await d.text()); await d.shot('useless')
  check('no page errors', errors.length === 0, errors.join('\n'))
} finally { ws.close(); chrome.kill(); hub.kill(); await sleep(400); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) }
console.log('failed:', bad); process.exit(bad ? 1 : 0)
