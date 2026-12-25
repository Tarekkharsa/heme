// Drives the page in Chrome over the DevTools protocol, with no packages. One half runs the real
// kernel from a file. The other runs a fake kernel (fake_kernel.c) that writes down what the page
// does, against a fake hub and a small web, so it doesn't depend on any screen.
import { boot } from './probe.mjs'
import { play, fromFile } from './replay.mjs'
import { startHub, pattern, sum, lacking } from './fake_hub.mjs'
import { spawn } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'

// What the kernel shows and expects. Change this table when its screens change.
const SCREEN = {
  shell: '\n',                                              // what opens a shell on the first screen
  anywhere: `heme.key(0x10023)`,                            // and from anywhere
  agent: `heme.key(0x10024)`, ask: 'summarize\n', apply: 'y', // the agent, a question, and yes to its proposal
  show: 'run life\n',                                       // something moving for the picture
  phone: [[195, 300, 'phone-launcher'], [100, 313, null]],  // taps that lead to a shell on a phone
}

const root = path.resolve(import.meta.dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heme-web-'))
fs.mkdirSync(`${root}/out/shots`, { recursive: true })
// heme.test is this machine, but Chrome doesn't know: like a hub at home, it is plain http from a stranger.
const tone = (hz, rate, n, loud = 0.5) => Float32Array.from({ length: n }, (_, i) => loud * Math.sin(2 * Math.PI * hz * i / rate))
{ // what the pretended microphone hears: 440 Hz, and a whistle that is too high for 16,000 a second
  const n = 96000, wav = Buffer.alloc(44 + n * 2), low = tone(440, 48000, n), high = tone(11000, 48000, n, 0.3)
  wav.write('RIFF'); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(48000, 24); wav.writeUInt32LE(96000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) wav.writeInt16LE(Math.round((low[i] + high[i]) * 32767), 44 + i * 2)
  fs.writeFileSync(`${dir}/mic.wav`, wav)
}
const chrome = spawn('google-chrome', ['--headless=new', '--password-store=basic', '--no-first-run', '--remote-debugging-port=0', '--host-resolver-rules=MAP heme.test 127.0.0.1', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${dir}/mic.wav`, `--user-data-dir=${dir}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
process.on('exit', () => chrome.kill()) // also when a test throws
const url = await new Promise(r => { let s = ''; chrome.stderr.on('data', d => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) r(m[0]) }) })
const ws = new WebSocket(url); await new Promise(r => ws.onopen = r)
let id = 0; const waiting = new Map(), errors = []
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { waiting.get(d.id)(d); waiting.delete(d.id) } else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description) }
const raw = (method, params = {}, sessionId) => new Promise(r => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params, sessionId })) })
const sleep = t => new Promise(r => setTimeout(r, t))
let bad = 0; const check = (n, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + n, ok ? '' : more); if (!ok) bad++ }
const until = async (f, t = 5000) => { const end = Date.now() + t; for (;;) { const r = await f(); if (r || Date.now() > end) return r; await sleep(25) } }

async function openPage(browserContextId, address) {
  const { result: { targetId } } = await raw('Target.createTarget', { url: 'about:blank', browserContextId })
  const { result: { sessionId } } = await raw('Target.attachToTarget', { targetId, flatten: true })
  const send = (m, p) => raw(m, p, sessionId)
  const p = {
    send, targetId,
    js: async x => (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true })).result?.result?.value,
    shot: async n => fs.writeFileSync(`${root}/out/shots/web-${n}.png`, Buffer.from((await send('Page.captureScreenshot')).result.data, 'base64')),
    type: async s => { for (const c of s) { const [key, code] = c === '\n' ? ['Enter', 'Enter'] : [c, '']; await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, text: c === '\n' ? '\r' : c }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code }) } await sleep(100) },
    view: (width, height, deviceScaleFactor, mobile) => Promise.all([send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile }), send('Emulation.setTouchEmulationEnabled', { enabled: mobile })]),
    kept: async () => await p.js(`window.heme?.kept ? heme.kept() : atob(localStorage.heme || '')`) ?? '', // opened, if sealed
    tap: async (x, y) => { await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }) },
    go: async to => { await send('Page.navigate', { url: to }); await p.ready() },
    reload: async () => { await p.js('window.old = true'); await send('Page.reload'); await p.ready() },
    ready: () => until(() => p.js('!window.old && !!window.heme?.text?.()')),
    // The fake kernel's list: the matches of a pattern, once there are that many.
    log: async (re, times = 1, t = 5000) => { let m; await until(async () => (m = [...(await p.kept()).matchAll(new RegExp(re, 'gm'))]).length >= times, t); return m },
    order: line => p.js(`for (const c of ${JSON.stringify(line + '\r')}) heme.key(c.charCodeAt(0))`),
    notice: () => p.js(`document.getElementById('notice').hidden ? '' : document.getElementById('notice').innerText`),
  }
  await send('Page.enable'); await send('Runtime.enable'); await p.view(1440, 900, 1, false)
  if (address) await p.go(address)
  return p
}
const context = async () => (await raw('Target.createBrowserContext')).result.browserContextId

async function real() {
  const p = await openPage(await context(), `file://${root}/out/heme.html`)
  const want = BigInt.asUintN(64, (await boot(80, 24)).e.heme_selftest()).toString(16)
  check('same self-test hash', (await p.js('heme.selftest()')) === want, await p.js('heme.selftest()'))
  const keeps = s => until(async () => (await p.kept()).includes(s))
  await p.type(SCREEN.shell + 'write notes/web.txt kept in the browser\n')
  check('saves to the browser', await keeps('kept in the browser'))
  await p.type(SCREEN.show); await sleep(500); await p.shot('desk')
  await p.js(SCREEN.anywhere); await p.type('crash\n')
  check('restarts a crashed kernel', await until(() => p.js('heme.restarts === 1'))); await p.shot('crash')
  await p.reload()
  check('remembers after a reload', await keeps('kept in the browser'))
  // A browser whose storage is full: what was kept stays, and the person reads what to do.
  await p.js(`window.realSet = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === 'heme') throw new DOMException('full', 'QuotaExceededError'); return realSet.call(this, k, v) }`)
  await p.type('write notes/full.txt one more\n')
  check('a full browser says so in plain words, and keeps what it had', await until(async () => (await p.js('heme.text()')).includes('no room left')) && (await p.kept()).includes('kept in the browser'), await p.js('heme.text()'))
  await p.js('Storage.prototype.setItem = realSet')
  await p.js('heme.record(true)'); await p.type('write notes/rec.txt a recorded line\n'); await sleep(300)
  const tape = await p.js(`new Promise(r => { const o = URL.createObjectURL; URL.createObjectURL = b => { URL.createObjectURL = o; b.text().then(r); return o(b) }; heme.record(false) })`)
  const again = play(fromFile(tape).calls)
  check('a recording of the page plays back the same in node', !again.trap && !again.differs && again.k.text('heme_text').includes('recorded line'), JSON.stringify(again.differs ?? again.trap))
  await p.js(`heme.model = async p => p.includes('Contents you asked for') ? 'WRITE notes/x.txt | from a model\\nDONE' : 'READ notes/web.txt'; heme.reboot(); window.toldLog = []; console.debug = l => toldLog.push(l); heme.log(true)`)
  await p.js(SCREEN.agent); await p.type(SCREEN.ask); await sleep(300); await p.type(SCREEN.apply)
  check('a model works in the browser', await keeps('from a model')); await p.shot('model')
  const log = JSON.parse(await p.js('JSON.stringify(toldLog)')); check('the page tells its log when asked, without the words', log.length > 1 && log.every(l => JSON.parse(l).msg) && !log.join().includes('from a model'), log)
  await p.view(1000, 700, 1.5, false); await sleep(300); const half = await p.js(`(() => { const c = document.getElementById('c'); return [c.width % 15, c.height % 30, c.width > 1450, parseFloat(c.style.width) <= 1000].join() })()`)
  check('a screen between the sizes gets letters between the sizes', half === '0,0,true,true', half); await p.shot('between')
  await p.view(390, 844, 3, true); await p.reload(); await sleep(300)
  for (const [x, y, name] of SCREEN.phone) {
    await p.tap(x, y); await sleep(200); if (name) await p.shot(name)
    if (!name) continue
    const lit = await p.js(`(() => { const c = document.getElementById('c'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let black = 0; for (let i = 0; i < d.length; i += 4) if (!d[i] && !d[i + 1] && !d[i + 2]) black++; return black })()`)
    check('no unpainted part of the screen', lit === 0, lit)
  }
  await p.send('Input.insertText', { text: 'ls' }); await p.js(`heme.key(13)`); await sleep(200); await p.shot('phone')
  check('no sideways scroll on a phone', await p.js('document.documentElement.scrollWidth <= innerWidth'))
  const wide = () => p.js(`heme.text().split('\\n').reduce((n, l) => Math.max(n, [...l].length), 0)`), line = l => p.js(`for (const c of ${JSON.stringify(l + '\r')}) heme.key(c.codePointAt(0))`)
  await p.view(390, 844, 3, true); await p.reload(); await sleep(300); const usual = await wide()
  await line('larger text'); const large = await until(async () => { const n = await wide(); return n < usual && n }); await p.shot('large')
  check('letters get larger when somebody asks, and stay on a phone', large >= 30 && large < usual, [usual, large])
  await line('normal text'); check('and as they were again', await until(async () => await wide() === usual), usual)
}

// A reminder with the real kernel. The page's clock is moved, as after a sleep of the computer.
async function reminder() {
  const p = await openPage(await context())
  await p.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.later = 0; const now = Date.now; Date.now = () => now() + later; window.sounds2 = 0; const start = AudioBufferSourceNode.prototype.start; AudioBufferSourceNode.prototype.start = function (at) { if (this.buffer.getChannelData(0).some(v => v)) sounds2++; start.call(this, at) }` })
  await p.go(`file://${root}/out/heme.html`)
  const shows = s => until(async () => ((await p.js('heme.text()')) ?? '').includes(s))
  await p.type('remind me to water the plants in 1 minute\n'); check('a reminder is repeated back', await shows('Reminds you in 1 minute'), await p.js('heme.text()'))
  check('it is kept at once, and says that a closed page is silent', await shows('It is kept') && await shows('ring only while Heme is open') && await p.js('sounds2') === 0 && !(await p.js('heme.text()')).includes('in 10 minutes'), await p.js('heme.text()'))
  await p.js('later = 65000'); check('it rings when it is due, also after a sleep', await shows('in 10 minutes') && await shows('Water the plants'), await p.js('heme.text()'))
  check('aloud, and in the name of the tab', await until(() => p.js('sounds2')) > 0 && await p.js('document.title') === '● Water the plants', await p.js('document.title')); await p.shot('rings')
  await sleep(1000); await p.js(`heme.key(9)`); await p.js(`heme.key(13)`); check('done ends it', await until(async () => await p.js('document.title') === 'Heme' && !(await p.js('heme.text()')).includes('in 10 minutes')), await p.js('heme.text()'))
}

// Tomorrow, on a computer and on a phone.
async function tomorrow() {
  const p = await openPage(await context(), `file://${root}/out/heme.html`), shows = (...s) => until(async () => { const t = (await p.js('heme.text()')) ?? ''; return s.every(x => t.includes(x)) })
  for (const l of ['remind me to take my pills every day at 9 am', 'remind me to call the dentist tomorrow at 9:10 am', 'remind me to feed the cat every day at 18:00', 'a clock']) { await p.type(l + '\n'); await shows('It is kept'); await sleep(300); await p.js('heme.key(27)'); await until(async () => !(await p.js('heme.text()')).includes('It is kept')) }
  await p.type('show me tomorrow\n'); check('tomorrow shows what rings, and what comes close together', await shows('Tomorrow', '9:10 Call the dentist', 'come close', 'later →'), await p.js('heme.text()')); await sleep(1200); await p.shot('tomorrow')
  await p.js('heme.key(27)'); await p.view(390, 844, 3, true); await sleep(500)
  await p.type('show me tomorrow\n'); check('also on a phone', await shows('Tomorrow', '9:10 Call the dentist', 'next day'), await p.js('heme.text()')); await sleep(1200); await p.shot('tomorrow-phone')
  await p.view(200, 200, 2, true); await sleep(1500); await p.shot('tomorrow-watch')
}
// One list shared between two people, each in a browser of their own with the real kernel, through a hub.
async function shared() {
  const hub = await startHub({ pages: { '/': `${root}/out/heme.html` } }), home = `http://heme.test:${hub.port}/`
  const text = async p => (await p.js('heme.text()')) ?? '', shows = (p, ...s) => until(async () => { const t = await text(p); return s.every(x => t.includes(x)) }, 10000)
  const tom = await openPage(await context(), home), anna = await openPage(await context(), home)
  await tom.type('a shopping list with milk and eggs\n'); check('a plain list is kept at once', await shows(tom, 'It is kept'), await text(tom)); await sleep(300)
  await tom.type('share my shopping list with Anna\n'); check('it asks what the person is called', await shows(tom, 'What is your name?', 'Anna sees it'), await text(tom)); await tom.type('Tom\n'); check('sharing one thing asks first', await shows(tom, 'share Shopping with Anna?', 'Nothing else of yours'), await text(tom)); await sleep(600); await tom.shot('share-ask')
  await tom.type('y'); check('and gives a link with its picture', await shows(tom, 'the link for Anna', '#share-', '▀'.repeat(20)), await text(tom)); await sleep(800); await tom.shot('share-link')
  // The link is broken over rows, with the picture beside it.
  const rows = (await text(tom)).split('\n'), at = rows.findIndex(r => r.includes('#share-')), from = rows[at]?.indexOf('http') ?? 0
  let link = rows[at]?.slice(from).match(/^\S+/)?.[0] ?? ''
  for (const r of rows.slice(at + 1)) { const m = r.slice(from).match(/^([0-9A-Z-]+)(\s|$)/); if (!m) break; link += m[1] }
  await tom.type('y')
  await anna.type(link + '\n'); check('the other person reads who shares what before it is theirs', await shows(anna, 'take shopping?', 'shares it with you', 'Nothing else of yours'), await text(anna)); await sleep(800); await anna.shot('share-take')
  await anna.type('y'); check('a yes puts it on their page, with the sign that it is shared', await shows(anna, 'Milk', 'Eggs', '∞'), await text(anna)); await sleep(1000); await anna.shot('shared')
  await tom.type('who sees my shopping list\n'); check('who sees this', await shows(tom, 'You share it with Anna.', 'on now'), await text(tom)); await sleep(600); await tom.shot('share-who'); await tom.type('n')
  await anna.view(390, 844, 3, true); check('on a phone', await shows(anna, 'Milk', '∞'), await text(anna)); await sleep(1000); await anna.shot('shared-phone')
  await anna.view(200, 200, 2, true); await sleep(1500); await anna.shot('shared-watch')
  await tom.type('stop sharing the shopping list\n'); check('stopping says what it cannot undo', await shows(tom, 'stop sharing Shopping?', 'stays there'), await text(tom)); await sleep(600); await tom.shot('share-stop')
  await tom.type('y'); check('and the sign is gone', await until(async () => !(await text(tom)).includes('∞')), await text(tom))
  hub.close?.()
}
async function served() {
  const events = [], hub = await startHub({ pages: { '/': `${root}/out/fake/heme.html` }, say: e => events.push(e) })
  const other = await startHub({ say: e => events.push(e) }) // another origin
  const home = `http://heme.test:${hub.port}/`, web = `http://heme.test:${other.port}`, ctx = await context()
  const frames = f => events.filter(e => e.frame && f(e))
  let p = await openPage(ctx, home + '#secret-code')
  check('a page from a hub has no secure context, like at home', await p.js('isSecureContext') === false)
  await p.log('^join'); let out = await p.kept()
  check('the kernel gets its seed, zone, hub and invitation, in order', (out.match(/^(boot|seed|zone|hub|load|join)\b/gm) ?? []).join() === 'boot,seed,zone,hub,load,join', out)
  check('the hub is where the page came from', out.includes(`\nhub heme.test:${hub.port}\n`) && / powers=142616642 /.test(out), out) // 134217728 of that: the meaning job, also over plain http
  check('the invitation arrives whole', out.includes(`\njoin ${home}#secret-code\n`), out)
  const history = (await p.send('Page.getNavigationHistory')).result.entries.map(e => e.url)
  check('and leaves the address and the history', await p.js('location.href') === home && !history.some(u => u.includes('secret')), history)
  await p.js(`location.hash = 'second'`); check('an invitation opened in the same tab counts too', (await p.log('^join .*#second')).length === 1 && await p.js('location.hash') === '')

  // Pointer, wheel, paste.
  const cell = await p.js(`(() => { const r = document.getElementById('c').getBoundingClientRect(); return [r.left, r.top] })()`), at = (x, y) => ({ x: cell[0] + x * 10 + 5, y: cell[1] + y * 20 + 10 })
  const mouse = (type, x, y, more = {}) => p.send('Input.dispatchMouseEvent', { type, ...at(x, y), button: 'left', buttons: 1, clickCount: 1, ...more })
  await mouse('mousePressed', 4, 6); await mouse('mouseMoved', 5, 6); await mouse('mouseMoved', 5, 6); await mouse('mouseMoved', 9, 8); await mouse('mouseReleased', 9, 8, { buttons: 0 }); await mouse('mouseMoved', 20, 20, { buttons: 0 })
  const moves = async n => (await p.log('^pointer .*$', n)).map(m => m[0]).join()
  check('a drag is down, moves, up, and says that it is a mouse', await moves(4) === 'pointer 8 4 6,pointer 9 5 6,pointer 9 9 8,pointer 10 9 8', await moves(4))
  await mouse('mousePressed', 3, 2, { button: 'right', buttons: 2 }); await mouse('mouseReleased', 3, 2, { button: 'right', buttons: 0 })
  check('the right button asks for the menu', (await moves(5)).endsWith(',pointer 12 3 2'), await moves(5))
  await p.send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...at(5, 5), deltaX: 0, deltaY: -120 }); await p.send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...at(5, 5), deltaX: 0, deltaY: 120 }); await p.send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...at(5, 5), deltaX: 0, deltaY: 100 })
  const wheel = (await p.log('^key 6554[34] 0$', 3)).map(m => m[0].slice(4, 9)).join(); check('the wheel turns pages', wheel === '65543,65544,65544', wheel)
  let had = (await p.kept()).length
  await p.js(`(() => { const d = new DataTransfer(); d.setData('text/plain', 'a\\r\\nb\\tc\\u0003é\\n'); dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, cancelable: true })) })()`)
  await p.log('^key 233 '); const pasted = (await p.kept()).slice(had).match(/^key \d+/gm).map(k => k.slice(4)).join()
  check('pasted text is only text', pasted === '97,13,98,32,32,99,233', pasted); await p.order(''); await p.log('^cmd b  c')

  // Input methods: a text that changes until it is accepted. Only then the kernel gets it, once.
  const typed = async f => { had = (await p.kept()).length; await f(); await p.js('heme.key(1)'); await p.log('^key 1 0'); await until(async () => /^key 1 0/m.test((await p.kept()).slice(had))); return (await p.kept()).slice(had).match(/^key \d+/gm).slice(0, -1).map(k => +k.slice(4)) }
  const compose = text => p.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length }), accept = text => p.send('Input.insertText', { text })
  const field = () => p.js(`getComputedStyle(document.getElementById('type')).opacity + document.getElementById('type').value`), points = s => [...s].map(c => c.codePointAt(0)).join()
  let shown = '', got = await typed(async () => { for (const s of ['k', 'か', 'かn', 'かん', 'かんj', 'かんじ', '漢字']) await compose(s); shown = await field(); await accept('漢字') })
  check('Japanese arrives once, when it is accepted', got.join() === points('漢字') && shown === '1漢字' && await field() === '0', { got, shown })
  got = await typed(async () => { for (const s of ['ㅎ', '하', '한']) await compose(s); await accept('한'); for (const s of ['ㄱ', '그', '글']) await compose(s); await accept('글') }); check('Korean, one syllable after the other', got.join() === points('한글'), got)
  got = await typed(async () => { await compose('ab'); await compose('') }); check('what is taken back was never typed', got.length === 0, got)
  got = await typed(async () => { await compose('wor'); await p.js(`[...document.querySelectorAll('#keys button')].find(b => b.textContent === '⏎').click()`) }); check('a button finishes the word first', got.join() === points('wor') + ',13', got)
  got = await typed(async () => { await accept('é🙂𐁁'); await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'x', text: 'x' }) }); check('other text comes as it is, and never as a key', got.join() === [0xE9, 0x1F642, 0x210041, 120].join(), got); await p.order('') // an empty line for what follows

  // The hub.
  await p.order(`dial heme.test:${hub.port}`)
  check('dials the hub', (await p.log('^linked 1')).length === 1 && events.some(e => e.kind === 'ws'), events)
  check("the first frame is the kernel's", await until(() => frames(e => e.text === 'HEME1' + 'r'.repeat(32)).length === 1))
  await p.order('send hello hub'); check('frames go out', await until(() => frames(e => e.text === 'hello hub').length))
  hub.send(pattern(65536)); check('the largest frame comes in whole', (await p.log('^in size=65536 sum=(\\d+)'))[0]?.[1] === String(sum(pattern(65536))))
  await p.order('burst 60 65536'); await until(() => frames(e => e.size === 65536).length === 60)
  const sums = frames(e => e.size === 65536).map(e => e.sum); check('4 MB go out whole and in order', sums.length === 60 && sums[59] === sum(pattern(65536, 59)), sums.length)
  hub.cut(); const links = (await p.log('^linked ([01])', 3)).map(m => m[1]).join(); check('a cut is noticed and mended', links === '1,0,1', links)
  await p.order('trap'); check('a restarted kernel is connected again', (await p.log('^load .*crashed=1\\n(?:.*\\n)*?linked 1')).length === 1 && await p.js('heme.restarts') === 1, await p.kept())
  const seeds = (await p.log('^seed size=32 sum=(\\d+)', 2)).map(m => m[1]); check('and gets a new seed', seeds.length === 2 && seeds[0] !== seeds[1], seeds)
  await p.order('dial '); let down = (await p.log('^linked 0', 2)).length; await sleep(700); check('an empty address hangs up and stays so', down === 2 && events.filter(e => e.open).length === events.filter(e => e.close).length, events.slice(-4))
  hub.refuse(true); await p.order(`dial heme.test:${hub.port}`); await sleep(300); hub.refuse(false); check('keeps trying a hub that is not there yet', (await p.log('^linked 1', 4)).length === 4)
  await p.order('dial nonsense/x'); check('says what is not an address', (await p.log('^note .*not HOST:PORT')).length === 1)

  // The web. Numbers go on after the crash from 1.
  const net = async (address, n) => { await p.order('get ' + address); return (await p.log(`^net ${n} (\\d+) size=(\\d+) (.*)`))[0]?.slice(1).join(' ') ?? 'nothing' }
  let a = await net(`${web}/hello`, 1); check('reads a page', a === '200 18 {"hello": "world"}', a)
  a = await net(`${web}/teapot`, 2); check('other answers keep their status', a === '418 15 short~and stout', a)
  a = await net(`${web}/moved`, 3); check('a redirect is refused, in words', /^0 .*sends readers on/.test(a) && !events.some(e => e.http?.includes('after-redirect')), a)
  a = await net(`${web}/closed`, 4); check('a page that refuses others is explained', /^0 .*did not let Heme read heme.test/.test(a), a)
  a = await net(`${web}/big`, 5); check('a big answer is refused', /^0 .*larger than 256 KB/.test(a), a)
  a = await net(`${web}/full`, 6); check('256 KB is allowed', a.startsWith('200 262144 x'), a)
  a = await net('file:///etc/passwd', 7); check('only web addresses', /^0 .*not a web address/.test(a), a)
  const sent = events.filter(e => e.http?.startsWith('/hello') || e.http === '/full').map(e => e.headers); check('no cookies, no referrer', sent.length === 2 && sent.every(h => !h.cookie && !h.referer), sent)
  const slow = p.order(`get ${web}/slow`).then(async () => { const t = Date.now(); const m = await p.log('^net 8 0 .*within 15 seconds', 1, 20000); return m.length === 1 && Date.now() - t > 14000 })

  // A second tab, in the meantime.
  const q = await openPage(ctx, home); await until(q.notice)
  check('a second tab says so and leaves the ledger alone', /already open in another tab/.test(await q.notice()) && !(await p.notice()) && (await p.kept()).match(/^load /gm).length === 2, await q.notice()); await q.shot('second-tab')
  await sleep(1500); had = (await p.kept()).length; await p.order('while hidden'); check('the first tab goes on in the background', await p.js('document.hidden') && await until(async () => (await p.kept()).length > had, 3000))
  check('gives up after 15 seconds', await slow)
  await q.js(`document.getElementById('here').click()`)
  check('the second can take over', await until(async () => /moved to another tab/.test(await p.notice()) && !(await q.notice()))); await q.log('^load ', 3); out = await q.kept()
  check('and has all of it', out.match(/^load /gm).length === 3 && out.includes('cmd while hidden') && out.includes('cmd dial nonsense'), out.slice(-300))
  had = out.length; await p.js(`heme.key(90)`); await q.order('mine'); await q.log('^cmd mine'); check('the first writes nothing more', !/^key 90 /m.test((await q.kept()).slice(had)))
  await q.reload(); check('a reload starts at once', !(await q.notice()) && (await q.log('^load ', 4, 400)).length === 4)

  // On a phone, and as an app.
  await q.view(390, 844, 3, true); await q.reload(); await q.shot('phone-bar')
  // The keys are there only beside the phone's own keyboard, and only in a tool. The fake kernel has no tools.
  const bar = () => q.js(`getComputedStyle(document.querySelector('#keys button')).display !== 'none' && document.getElementById('keys').offsetHeight > 0`); check('a phone at rest shows no keys', !await bar())
  await q.js(`typing.focus(); document.body.classList.add('tool')`); check('in a tool they come with the keyboard', await bar())
  const keys = await q.js(`[...document.querySelectorAll('#keys button')].map(b => b.textContent).join()`); check('the key bar', keys.startsWith('open,keep,drop,next,go back,close,↑,↓,←,→,⏎') && keys.endsWith('full screen'), keys)
  had = (await q.kept()).length; const spot = JSON.parse(await q.js(`(() => { const r = document.querySelectorAll('#keys button')[1].getBoundingClientRect(); return JSON.stringify([r.x + 9, r.y + 9]) })()`))
  const touch = (type, x, y) => q.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
  await touch('touchStart', ...spot); for (let i = 1; i < 6; i++) await touch('touchMove', spot[0] - i * 12, spot[1]); await touch('touchEnd'); await sleep(200)
  check('sliding the bar presses nothing', !/^key /m.test((await q.kept()).slice(had)))
  await q.js(`document.getElementById('keys').scrollLeft = 0`); await sleep(100); await q.tap(...spot); check('a tap on it does', (await q.log('^key 121 0')).length >= 1)
  had = (await q.kept()).length; await touch('touchStart', 100, 500); for (let i = 1; i < 6; i++) await touch('touchMove', 100, 500 - i * 40); await touch('touchEnd'); await sleep(200)
  const drag = (await q.kept()).slice(had).match(/^pointer \d/gm)?.join('').replace(/pointer /g, ''); check('a finger drags, and the page stays put', /^01+2$/.test(drag) && await q.js('scrollY + document.documentElement.scrollTop') === 0, drag)
  await q.js(`[...document.querySelectorAll('#keys button')].at(-1).click()`); check('full screen works over plain http', await until(() => q.js('!!document.fullscreenElement')))
  await q.order(''); await q.order('listen on'); check('over plain http the microphone is explained', (await q.log('^note .*tailscale serve')).length === 1, (await q.kept()).slice(-300)); await q.order('listen off')
  await q.order('unlock'); check('and the lock proves nothing', (await q.log('^unlocked 0')).length === 1)
  await q.order('job do'); check('a browser has no helpers', (await q.log('^job 1 0 .*no helper')).length === 1)
  check('over plain http nothing keeps the screen awake', await q.js(`'wakeLock' in navigator`) === false)
  await Promise.all([trusted(home.replace('heme.test', 'localhost')), sealedPage(home.replace('heme.test', '127.0.0.1')), calls(home.replace('heme.test', 'localhost')), leaves(home), told(home)])
  hub.close(); other.close()
}
// Sealed at rest (docs/DESIGN.md), which needs a secure context too. /closed is a page of the same site without Heme.
async function sealedPage(local) {
  const p = await openPage(await context(), local); await p.log('^load')
  await until(async () => (await p.js('localStorage.heme') ?? '').startsWith('HEMESEAL1:'))
  const stored = await p.js('localStorage.heme') ?? ''
  check('on a secure page the ledger is sealed', stored.startsWith('HEMESEAL1:') && !atob(stored.slice(10)).includes('load '), stored.slice(0, 40))
  const key = `(async () => { const db = await new Promise(r => { const q = indexedDB.open('heme'); q.onsuccess = () => r(q.result) }); const k = await new Promise(r => { const q = db.transaction('keys').objectStore('keys').get('ledger'); q.onsuccess = () => r(q.result) }); db.close(); try { await crypto.subtle.exportKey('raw', k); return 'it came out' } catch { return k.extractable === false && k.algorithm.name === 'AES-GCM' && k.algorithm.length === 256 } })()`
  check('with a key the page can use but never take out', await p.js(key) === true, await p.js(key))
  const away = async f => { await p.go(local + 'closed'); await p.js(f); await p.send('Page.navigate', { url: local }); await p.ready() }
  await away(`localStorage.heme = btoa('note an old ledger\\n'); localStorage.removeItem('heme-owner')`)
  check('an older, unsealed ledger opens', (await p.log('^note an old ledger')).length === 1, await p.kept())
  check('and is sealed at the next save', await until(async () => (await p.js('localStorage.heme') ?? '').startsWith('HEMESEAL1:') && (await p.kept()).includes('note an old ledger')))
  await away(`new Promise(r => { const q = indexedDB.deleteDatabase('heme'); q.onsuccess = q.onerror = r })`)
  const locked = await p.js('localStorage.heme')
  check('without its key: a clear sentence', await until(async () => /key that opens them is gone/.test(await p.notice()) && /another of your devices/.test(await p.notice())), await p.notice()); await p.shot('sealed-no-key')
  await sleep(1500); check('and nothing is written over it', await p.js('localStorage.heme') === locked && await p.js('running') === false)
  await p.js(`document.getElementById('over').click()`)
  check('starting over keeps it aside', await until(async () => !(await p.notice()) && await p.js(`Object.keys(localStorage).some(k => k.startsWith('heme-locked-') && localStorage[k] === ${JSON.stringify(locked)})`)))
  check('and begins a new one, sealed with a new key', await until(async () => (await p.js('localStorage.heme') ?? '') !== locked && (await p.js('localStorage.heme') ?? '').startsWith('HEMESEAL1:') && (await p.kept()).startsWith('boot')), await p.kept())
}
// The things that need a secure context: https, or this machine.
async function trusted(local) {
  const ctx = await context(), p = await openPage(ctx)
  await raw('Browser.grantPermissions', { permissions: ['wakeLockScreen', 'audioCapture'], browserContextId: ctx })
  await p.send('WebAuthn.enable')
  const { authenticatorId } = (await p.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } })).result
  await p.send('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.streams = []; const get = navigator.mediaDevices?.getUserMedia; if (get) navigator.mediaDevices.getUserMedia = async function (o) { const s = await get.call(this, o); streams.push(s); return s }
    window.starts = []; const start = AudioBufferSourceNode.prototype.start; AudioBufferSourceNode.prototype.start = function (at) { const d = this.buffer.getChannelData(0); starts.push([at, d.length, Math.round(d[1] * 32768), this.context.sampleRate]); start.call(this, at) }` })
  await p.go(local)
  const m = (await p.send('Page.getAppManifest')).result, seen = m.data ? JSON.parse(m.data) : {}
  check('Chrome reads the manifest', !m.errors.length && seen.start_url === local && seen.icons[0].src.startsWith('data:image/png'), m.errors)
  const why = (await p.send('Page.getInstallabilityErrors')).result.installabilityErrors.map(e => e.errorId).filter(e => e !== 'in-incognito'); check('Chrome would install it', why.length === 0, why)
  check('the screen can be kept awake', await until(() => p.js(`awake !== null && typeof awake === 'object' && !awake.released`)), await p.js('String(awake)'))
  await p.log('^load'); check('microphone, speaker and screen lock are powers', ((+(await p.kept()).match(/ powers=(\d+) /)?.[1]) & 141538) === 141538, (await p.kept()).slice(0, 200))

  const f9 = (type, more) => p.send('Input.dispatchKeyEvent', { type, key: 'F9', code: 'F9', windowsVirtualKeyCode: 120, ...more })
  const heard = async n => (await p.log('^heard size=(\\d+) most=(\\d+) rises=(\\d+) peak=(\\d+) jump=(\\d+)', n))[n - 1]?.slice(1).map(Number) ?? []
  const closed = () => p.js(`streams.length > 0 && streams.every(s => s.getTracks().every(t => t.readyState === 'ended')) && !ear`)
  check('the microphone is off until asked for', await p.js('streams.length') === 0)
  await f9('rawKeyDown'); await f9('rawKeyDown', { autoRepeat: true }); await until(() => p.js('streams.length')); await sleep(1500); await f9('keyUp')
  // Chrome's pretended microphone skips a few times a second by itself, so this is not exact; filter() is.
  const [size, most, rises, peak] = await heard(1), hz = rises / (size / 32000)
  check('a held F9 brings the tone at 16,000 a second', size > 25000 && most === 1280 && Math.abs(hz - 440) < 20 && peak > 15000 && peak < 18500 && !(await p.kept()).includes('BAD SOUND'), { size, most, hz, peak, kept: (await p.kept()).slice(-300) })
  const talk = (await p.log('^key 65(577|609) 0$', 2)).map(m => m[1]).join(); check('F9 goes down once and up once', talk === '577,609', talk)
  check('and the microphone is closed', await until(closed))
  await f9('rawKeyDown'); await until(() => p.js('streams.length === 2')); await p.js(`dispatchEvent(new Event('blur'))`); check('leaving the window lets go', (await heard(2)).length === 5 && await until(closed)); await f9('keyUp')
  await f9('rawKeyDown'); await f9('keyUp'); check('a short press leaves nothing open', (await heard(3)).length === 5 && await until(async () => await p.js('streams.length') === 3 && await closed()))
  await p.view(390, 844, 3, true); await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 100, y: 300 }] }); await p.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] })
  const touch = (await p.log('^pointer (\\d)', 2)).map(m => m[1]).join(); check('a touch the system takes away is let go, and presses nothing', touch === '0,3', touch); await p.view(1440, 900, 1, false)
  await raw('Browser.setPermission', { permission: { name: 'microphone' }, setting: 'denied', browserContextId: ctx }); await p.order('listen on')
  check('a refusal is explained', (await p.log('^note .*Allow it in the settings')).length === 1, (await p.kept()).slice(-300)); await p.order('listen off')

  await p.order('play 10 4800'); await until(() => p.js('starts.length === 10')); let starts = await p.js('starts')
  check('sound plays without gaps', starts.length === 10 && starts.every((s, i) => s[3] === 24000 && s[1] === 2400 && (!i || Math.abs(s[0] - starts[i - 1][0] - 0.1) < 1e-6)), starts)
  check('and as it was given', starts[0]?.[2] === -7200, starts[0])
  await until(() => p.js('sounds.size === 0')); await p.js('starts.length = 0'); await p.order('play 100 4800'); await sleep(600); await p.order('hush'); await sleep(200); starts = await p.js('starts')
  check('and falls silent soon after the kernel does', starts.length >= 5 && starts.length <= 11 && await until(() => p.js('sounds.size === 0'), 500), starts.length)
  await p.order('play 100 4800'); await until(() => p.js('sounds.size')); await p.order('trap'); check('a crash is silent at once', await until(() => p.js('sounds.size === 0'), 100))

  await p.order('unlock'); check('the screen lock proves who it is', (await p.log('^unlocked 1')).length === 1, (await p.kept()).slice(-200))
  await p.order('unlock'); check('and again, with the same key', (await p.log('^unlocked 1', 2)).length === 2 && (await p.send('WebAuthn.getCredentials', { authenticatorId })).result.credentials.length === 1)
  await p.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false }); await p.order('unlock'); check('a stranger is refused', (await p.log('^unlocked 0')).length === 1, (await p.kept()).slice(-200))
}
// What rings, for somebody who looks at another page. The notices are pretended.
async function calls(home) {
  const ctx = await context(), p = await openPage(ctx)
  const list = (...l) => p.order('rings words^Reminder^done^in 10 minutes^why^no|' + l.join('|'))
  await p.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.notices = []; window.answer = 'denied'; window.asks = 0
    window.Notification = class { static permission = 'default'; static async requestPermission() { asks++; return Notification.permission = answer } constructor(title, o) { this.title = title; this.body = o.body; this.open = true; notices.push(this) } close() { this.open = false } }` })
  await p.go(home); await p.log('^load')
  const at = Date.now() + 3000, notices = () => p.js('notices.map(n => [n.title, n.body, n.open].join())')
  check('nobody is asked before there is a reminder', await p.js('asks') === 0)
  await list(`7^${at}^0^Take pills`); check('then why, the question, and what a no means', (await p.log('^rang (why|no)$', 2)).map(m => m[1]).join() === 'why,no', (await p.kept()).slice(-300))
  await list(`7^${at}^0^Take pills`, `8^${at + 9e6}^0^Call`); await sleep(200); check('it asks once', await p.js('asks') === 1)
  await p.js(`Notification.permission = 'granted'`); await p.order('ringing on'); await sleep(200); check('a page in sight needs no notice', (await notices()).length === 0 && await p.js('document.title') === '● Take pills', await p.js('document.title'))
  await p.order('ringing off'); await sleep(200); check('and gets its name back', await p.js('document.title') === 'Heme')
  const q = await openPage(ctx); await until(() => p.js('document.hidden')); await p.order('ringing on')
  check('one in the background gives a notice, once', await until(async () => (await notices()).length) && (await sleep(1500), (await notices()).join('|')) === 'Reminder,Take pills,true', await notices())
  await p.order('ringing off'); await list(`8^${at + 9e6}^0^Call`); check('which goes away when it was answered', await until(async () => (await notices()).join('|') === 'Reminder,Take pills,false', 3000), await notices())
}
// Other apps and other pages. Whatever would leave the page is written down instead.
async function leaves(home) {
  const p = await openPage(await context())
  await p.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.left = []; window.open = (...a) => { left.push(a.join(' ')); return null }` })
  await p.go(home); await p.log('^load'); await p.js(`heme.leave = at => { left.push(at) }`)
  const left = async n => { await until(() => p.js(`left.length >= ${n}`), 3000); return p.js('left') }
  await p.order('open https://example.org/a?b=c'); check('a page opens in another tab, which learns nothing of this one', (await left(1))[0] === 'https://example.org/a?b=c _blank noopener,noreferrer', await p.js('left'))
  await p.order('open tel:+971501234567'); await left(2); await p.order('open mailto:a@b.example?body=hi%20there'); check('a call and a letter go to their apps', (await left(3)).slice(1).join() === 'tel:+971501234567,mailto:a@b.example?body=hi%20there', await p.js('left'))
  for (const bad of ['javascript:left.push(1)', 'file:///etc/hosts', 'http://example.org/', 'data:text/html,x', 'camera:', 'https://a b']) { await p.order('open ' + bad); await sleep(60) }
  await sleep(300); check('and nothing else does', (await p.js('left.length')) === 3, await p.js('left'))
  // Paper: the sheet goes to the browser's print dialog from a frame of its own that runs nothing, under the hub's rules for pages.
  await p.order('open print:')
  const sheet = () => p.js(`(() => { const f = document.querySelector('iframe[title=Sheet]'), d = f?.contentDocument; return [heme.sheets, f?.getAttribute('sandbox'), d?.body?.textContent, d && getComputedStyle(d.querySelector('p')).color].join() })()`)
  check('a sheet is printed from a frame that runs nothing, with its own style', await until(async () => await sheet() === '1,allow-same-origin allow-modals,A sheet,rgb(18, 52, 86)', 3000) && (await p.js('left.length')) === 3, await sheet())
  await p.js(`Object.defineProperty(navigator, 'clipboard', { value: { writeText: async t => { left.push('copied ' + t) } } })`); await p.order('open copy:https%3A%2F%2Fa.example%2F%23b'); check('a text goes into the clipboard as it was meant', (await left(4))[3] === 'copied https://a.example/#b', await p.js('left')); await p.js('left.pop()')
  // Asked without a gesture, or the question itself would count as a press.
  await until(async () => (await p.send('Runtime.evaluate', { expression: 'navigator.userActivation.isActive', returnByValue: true })).result?.result?.value === false, 20000)
  await p.send('Runtime.evaluate', { expression: `(() => { const s = 'open https://late.example/'; for (const c of s) heme.key(c.charCodeAt(0)); heme.key(13) })()` })
  check('what was only spoken waits for a press', (await p.log('^note Press once more')).length === 1 && (await p.js('left.length')) === 3, await p.js('left'))
  await p.tap(200, 200); check('and then opens', (await left(4))[3]?.startsWith('https://late.example/'), await p.js('left'))
}
// What a screen reader gets: elements it can go to and press, and words that are read out.
async function told(home) {
  const all = p => p.js(`[...document.querySelectorAll('#words > *')].map(x => [x.localName, x.getAttribute('role') ?? '', x.getAttribute('aria-checked') ?? '', x.textContent].join()).join('|')`)
  const p = await openPage(await context(), home); await p.log('^load')
  check('each thing has its words and what it is', await until(async () => await all(p) === 'h2,,,the box|button,,,press me|button,checkbox,true,done already|button,checkbox,false,still to do|button,,,write here'), await all(p))
  await p.js(`document.querySelectorAll('#words button')[0].click()`); check('pressing it is a click in its middle', (await p.log('^pointer [02] 7 4', 2)).length === 2, await p.kept())
  await p.order('say the tea is ready'); check('what is new is read out', await until(async () => (await p.js(`document.getElementById('say').textContent`)).includes('the tea is ready')), await p.js(`document.getElementById('say').textContent`))
  const q = await openPage(await context(), `file://${root}/out/heme.html`), idea = `[...document.querySelectorAll('#words button')].find(x => x.textContent === 'a timer for 10 minutes')`
  check('the ideas of an empty screen are buttons', await until(() => q.js(`!!${idea}`)), await all(q))
  await q.js(`window.aloud = []; new MutationObserver(() => aloud.push(document.getElementById('say').textContent)).observe(document.getElementById('say'), { childList: true }); ${idea}.click()`)
  check('and making one is told', await until(() => q.js(`aloud.join().toLowerCase().includes('it is kept')`)), [await q.js('aloud'), await all(q)])
  check('with its name as a heading', await until(async () => /h2,,,[^|]*timer/i.test(await all(q))), await all(q))
}
// The filter in front of the microphone, without a browser.
function filter() {
  const source = fs.readFileSync(`${root}/body/web/index.html`, 'utf8').match(/const EAR = `([\s\S]*?)`;/)[1]
  const run = (rate, x) => {
    let Ear; const out = []
    new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', source)(class { port = { postMessage: p => out.push(...p) } }, (_, c) => { Ear = c }, rate)
    const ear = new Ear(); for (let i = 0; i + 128 <= x.length; i += 128) ear.process([[x.subarray(i, i + 128)]]); return out
  }
  const loud = x => Math.sqrt(x.slice(1000).reduce((a, v) => a + v * v, 0) / (x.length - 1000)) / (16384 / Math.SQRT2)
  for (const rate of [16000, 44100, 48000, 96000]) {
    const good = run(rate, tone(1000, rate, rate)), want = tone(1000, 16000, good.length), edge = loud(run(rate, tone(5000, rate, rate))), high = rate > 16000 ? loud(run(rate, tone(9500, rate, rate))) : 0
    const off = Math.max(...good.slice(1000).map((v, i) => Math.abs(v / 32768 - want[i + 1000])))
    check(`${rate} a second becomes 16000: speech stays, the rest goes`, Math.abs(good.length - 16000) < 700 && off < 0.002 && Math.abs(edge - 1) < 0.02 && high < 0.001, { n: good.length, off, edge, high })
  }
}

// Somebody whose browser speaks German, at the very first screen.
async function german() {
  const p = await openPage(await context())
  await p.send('Emulation.setLocaleOverride', { locale: 'de-DE' }); await p.send('Network.setUserAgentOverride', { userAgent: 'Mozilla/5.0', acceptLanguage: 'de-DE' })
  await p.go(`file://${root}/out/heme.html`)
  const keys = () => p.js(`[...document.querySelectorAll('#keys [data-word]')].map(b => b.textContent).join()`)
  check('a German browser gets German from the first screen, its row of keys too', await until(async () => await keys() === 'öffnen,behalten,verwerfen,weiter,zurück,schließen' && await p.js('document.documentElement.lang') === 'de' && !(await p.js('heme.text()')).includes('Nothing here yet')), [await keys(), await p.js('document.documentElement.lang'), (await p.js('heme.text()')).slice(0, 200)])
  await p.view(390, 844, 3, true); await sleep(1200); await p.shot('german-phone')
}

filter()
for (const [i, r] of (await Promise.allSettled([real(), reminder(), served(), tomorrow(), shared(), german()])).entries()) if (r.status === 'rejected') check(['real', 'reminder', 'served', 'tomorrow', 'shared', 'german'][i], false, r.reason.stack)
check('no page errors', errors.length === 0, errors.join('\n'))
ws.close(); chrome.kill(); await sleep(300); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); if (lacking.length) console.log('note: the policy in hub/conn.blood still lacks', lacking.join(' and ')); console.log('failed:', bad); process.exit(bad ? 1 : 0)
