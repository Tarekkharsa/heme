// What Heme is doing follows the person: two devices of one circle, a computer and a phone, each the real page with the real
// kernel in a browser of its own, through a hub. `node tools/follows_test.mjs` after tools/build-core.sh and tools/build-web.py.
// Pictures go to out/shots/follows-*.png. Chrome runs without a screen; the AI is a function of this test.
import { startHub } from './fake_hub.mjs'
import { spawn } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'

const root = path.resolve(import.meta.dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heme-follows-'))
const shots = `${root}/out/shots`; fs.mkdirSync(shots, { recursive: true })
const sleep = t => new Promise(r => setTimeout(r, t))
let bad = 0; const check = (n, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + n); if (!ok) { bad++; console.log(String(more).split('\n').filter(l => l.trim()).join('\n')) } }
const until = async (f, t = 10000) => { const end = Date.now() + t; for (;;) { const r = await f(); if (r || Date.now() > end) return r; await sleep(50) } }

const hub = await startHub({ pages: { '/': `${root}/out/heme.html` } }), home = `http://heme.test:${hub.port}/`
const chrome = spawn('google-chrome', ['--headless=new', '--password-store=basic', '--no-first-run', '--mute-audio', '--remote-debugging-port=0', '--host-resolver-rules=MAP heme.test 127.0.0.1', `--user-data-dir=${dir}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
process.on('exit', () => { chrome.kill(); fs.rmSync(dir, { recursive: true, force: true }) })
const url = await new Promise(r => { let s = ''; chrome.stderr.on('data', d => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) r(m[0]) }) })
const ws = new WebSocket(url); await new Promise(r => ws.onopen = r)
let id = 0; const waiting = new Map(), errors = []
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { waiting.get(d.id)(d); waiting.delete(d.id) } else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description) }
const raw = (method, params = {}, sessionId) => new Promise(r => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params, sessionId })) })

/// A device: a page in a browser of its own, so that nothing is shared but the circle.
async function device(width, height, scale, mobile) {
  const ctx = (await raw('Target.createBrowserContext')).result.browserContextId
  const { result: { targetId } } = await raw('Target.createTarget', { url: 'about:blank', browserContextId: ctx })
  const { result: { sessionId } } = await raw('Target.attachToTarget', { targetId, flatten: true })
  const send = (m, p) => raw(m, p, sessionId)
  const p = {
    js: async x => (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true })).result?.result?.value,
    view: (w, h, s, m) => Promise.all([send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: s, mobile: m }), send('Emulation.setTouchEmulationEnabled', { enabled: m })]),
    type: async s => { for (const c of s) { const [key, code] = c === '\n' ? ['Enter', 'Enter'] : [c, '']; await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, text: c === '\n' ? '\r' : c }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code }) } },
    key: async name => { await send('Input.dispatchKeyEvent', { type: 'keyDown', key: name, code: name }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: name, code: name }) },
    text: async () => (await p.js('heme.text()')) ?? '',
    shows: (...s) => until(async () => { const t = await p.text(); return s.every(x => x instanceof RegExp ? x.test(t) : t.includes(x)) }),
    lacks: (...s) => until(async () => { const t = await p.text(); return s.every(x => !t.includes(x)) }),
    shot: async n => { await sleep(700); fs.writeFileSync(`${shots}/follows-${n}.png`, Buffer.from((await send('Page.captureScreenshot')).result.data, 'base64')) },
    /// A press on what a screen reader would press: the button with these words.
    press: words => p.js(`(() => { const x = [...document.querySelectorAll('#words button')].find(x => x.textContent === ${JSON.stringify(words)}); x?.click(); return !!x })()`),
    go: async to => { await send('Page.navigate', { url: to }); await until(() => p.js('!!window.heme?.text?.()')) },
    /// The screen goes dark or comes back, as a phone's does in a pocket: the page hears it as from the browser.
    hide: hidden => p.js(`Object.defineProperty(document, 'hidden', { get: () => ${hidden}, configurable: true }); document.dispatchEvent(new Event('visibilitychange'))`),
  }
  await send('Page.enable'); await send('Runtime.enable'); await p.view(width, height, scale, mobile)
  return p
}
const desk = await device(1280, 800, 1, false), phone = await device(390, 844, 3, true)
await desk.go(home); await phone.go(home)
// Both have an AI of their own, which answers when this test lets it.
for (const p of [desk, phone]) await p.js(`heme.model = q => new Promise(r => { window.asked = q; window.answer = x => { window.asked = ''; r(x) } }); heme.reboot()`)
await sleep(1500)
const asked = p => until(() => p.js('window.asked || ""'), 60000)

// One circle: the computer makes it, the phone opens its link, and a yes on each.
await desk.type('circle new\n'); await desk.shows('Others join with this link')
const link = (await desk.text()).match(/http:\/\/heme\.test:\d+\/#[0-9A-Z-]+/)?.[0] ?? ''
// A card takes no key in its first second: nobody says yes to what they have not read.
await phone.type(link + '\n'); await phone.shows('join this circle?'); await sleep(1500); await phone.type('y')
check('the computer asks before the phone comes in', await desk.shows('let this device in?'), await desk.text()); await sleep(1500); await desk.type('y')
check('they are one circle', await phone.shows('joined') && await desk.lacks('let this device in?'), await phone.text())
const name = async p => (await p.text()).match(/browser-[a-z]+/)?.[0] ?? '?'
const deskName = await name(phone), phoneName = await name(desk)
await sleep(2000); await desk.key('Escape'); await phone.key('Escape')

{ // Asked on the phone, which is then left alone. At the computer: it runs, and then its answer is there, once.
  await phone.type('who is the president of france\n')
  check('the phone asks its AI', (await asked(phone)).includes('who is the president of france'))
  check('the computer shows where it was asked, and that it runs', await desk.shows(`Asked on ${phoneName} at`, '“who is the president of france”', `${phoneName} is working on it.`, 'forget it'), await desk.text())
  await desk.shot('running-computer')
  await desk.view(390, 844, 3, true); await desk.shows('is working on it.'); await desk.shot('running-phone')
  await desk.view(200, 200, 2, true); await sleep(800); await desk.shot('running-watch')
  await desk.view(1280, 800, 1, false)
  // Twenty seconds without a touch: the phone is in no hand. The person sits down at the computer.
  await sleep(21000); await desk.key('Escape')
  await phone.js(`window.answer('SAY Emmanuel Macron, as far as I know.')`)
  check('the answer is on the computer, with where it was asked', await desk.shows(`Asked on ${phoneName} at`, 'Emmanuel Macron, as far as I know.'), await desk.text())
  check('the computer asked no AI for it', !(await desk.js('window.asked || ""')))
  await desk.shot('answer-computer')
  await desk.view(390, 844, 3, true); await desk.shows('Emmanuel Macron'); await desk.shot('answer-phone')
  await desk.view(200, 200, 2, true); await sleep(800); await desk.shot('answer-watch')
  await desk.view(1280, 800, 1, false); await sleep(500)
  await desk.type('what are you doing for me\n')
  check('asked what runs, it lists it as read', await desk.shows('What I am doing for you:', 'answered, and you read it'), await desk.text())
}
{ // The phone's screen goes dark in the middle of a question: the computer can do the same, and takes it.
  await phone.key('Escape'); await phone.type('what is the capital of peru\n')
  check('the phone asks its AI again', (await asked(phone)).includes('capital of peru'))
  await phone.hide(true)
  check('the computer takes the question over', (await asked(desk)).includes('capital of peru'))
  check('and says that it works on it', await desk.shows('“what is the capital of peru”', 'This device is working on it.'), await desk.text())
  await desk.key('Escape'); await desk.js(`window.answer('SAY Lima.')`)
  check('its answer is shown at the computer', await desk.shows('Lima.'), await desk.text())
  await phone.js(`window.answer('SAY Lima, in Peru.')`); await sleep(1500)
  check('and the phone\'s own late answer is no second one there', await desk.lacks('Lima, in Peru.'))
  await phone.hide(false)
}
{ // "Take this to my phone": the list that is in front goes there, and the computer hears that it arrived.
  await desk.type('a shopping list with milk and eggs\n'); await desk.shows('It is kept'); await sleep(1000)
  await desk.type('take this to my phone\n')
  check('the computer says where it sent what', await desk.shows(`Sent to ${phoneName}: Shopping`), await desk.text())
  // Somebody just used the phone and an answer stands on it: there it is offered, and opens at a press.
  check('the phone offers it with a button, and nothing opens by itself', await phone.shows(`From ${deskName}: Shopping`, 'open it') && !(await phone.text()).includes('Milk'), await phone.text())
  await phone.shot('offered-phone')
  check('the button is one a screen reader finds', await phone.press('open it'))
  check('it is in front on the phone, with where it came from', await phone.shows(`From ${deskName}: Shopping`, 'Milk', 'Eggs'), await phone.text())
  check('and the computer says that it arrived', await desk.shows(`It is on ${phoneName} now.`), await desk.text())
  await phone.shot('carried-phone')
  await phone.view(200, 200, 2, true); await sleep(800); await phone.shot('carried-watch'); await phone.view(390, 844, 3, true)
}
{ // "Carry on here": a text that is being written on the phone opens on the computer.
  await phone.key('Escape'); await phone.type('write a letter\n'); await sleep(800); await phone.type('Dear Anna, thank you for the cake.'); await sleep(4000)
  await desk.key('Escape'); await desk.type('carry on here\n')
  check('the text opens on the computer, to go on writing', await desk.shows('Dear Anna, thank you for the cake.'), await desk.text())
  await desk.shot('page-computer')
  await desk.key('Escape'); await sleep(500)
  check('and it said where it came from', await desk.shows(`From ${phoneName}: the text`), await desk.text())
  await desk.type('weiter auf dem Handy\n'); await sleep(800)
  check('a sentence in German finds the phone too', await desk.shows(phoneName), await desk.text())
}
check('no page threw an error', errors.length === 0, errors.join('\n'))
console.log(bad ? `${bad} failed` : 'the work followed')
chrome.kill(); hub.close?.(); process.exit(bad ? 1 : 0)
