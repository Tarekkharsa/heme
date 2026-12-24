// Letting somebody see what one ticks, through the real hub: Amal in a browser on a phone lets Sara, in a browser on a
// computer, see whether she ticked her tablets; each has a circle of their own. Then both on the other screens and on
// a watch, and Amal stops it. `node tools/care_test.mjs` after tools/build-core.sh, build-hub.sh and build-web.py.
// Pictures go to out/shots/care-*.png. Chrome runs without a screen and without sound.
import { spawn } from 'child_process'
import fs from 'fs'
import net from 'net'
import os from 'os'
import path from 'path'

const root = path.resolve(import.meta.dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heme-care-'))
const shots = `${root}/out/shots`; fs.mkdirSync(shots, { recursive: true })
const sleep = t => new Promise(r => setTimeout(r, t))
let bad = 0; const check = (n, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + n); if (!ok) { bad++; console.log(String(more).split('\n').filter(l => l.trim()).join('\n')) } }
const until = async (f, t = 8000) => { const end = Date.now() + t; for (;;) { const r = await f(); if (r || Date.now() > end) return r; await sleep(40) } }
/// A link on a card. A long one goes on in the rows below, from the same column.
const linkIn = text => {
  const rows = text.split('\n')
  for (let i = 0; i < rows.length; i++) {
    const m = rows[i].match(/https?:\/\/[^\s]*#share-[0-9A-Za-z-]*/); if (!m) continue
    let s = m[0]; const col = [...rows[i].slice(0, m.index)].length
    for (const more of rows.slice(i + 1)) { const n = [...more].slice(col).join('').match(/^([0-9A-Z-]+)(\s|$)/); if (!n) break; s += n[1] }
    return s
  }
  return ''
}
/// The screen as sentences: frames and the breaks of lines taken out.
const flat = t => (t ?? '').replace(/[│╭╮╰╯─▐▌]/g, ' ').replace(/\s+/g, ' ')

const port = await new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)) }) })
const hub = spawn(`${root}/out/heme-hub`, ['--port', port, '--page', `${root}/out/heme.html`], { stdio: 'ignore' }); await sleep(500)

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
  let touch = false
  const p = {
    errors, js,
    view: (width, height, deviceScaleFactor, mobile) => { touch = mobile; return Promise.all([send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile }), send('Emulation.setTouchEmulationEnabled', { enabled: mobile })]) },
    go: async to => { await send('Page.navigate', { url: to }); await until(() => js('!!window.heme && !!heme.text()')) },
    text: async () => (await js('heme.text()')) ?? '',
    line: s => js(`for (const c of ${JSON.stringify(s + '\r')}) heme.key(c.codePointAt(0))`),
    key: c => js(`heme.key(${c})`),
    shot: async n => fs.writeFileSync(`${shots}/care-${n}.png`, Buffer.from((await send('Page.captureScreenshot')).result.data, 'base64')),
    /// Where words are on the screen, in pixels of the page.
    where: async re => {
      const all = (await p.text()).split('\n'), lines = all.slice(0, -1), y = lines.findIndex(l => re.test(l)); if (y < 0) return null
      const x = [...lines[y].slice(0, lines[y].search(re))].length, box = await js(`(r => [r.x, r.y, r.width, r.height])(document.querySelector('canvas').getBoundingClientRect())`)
      return [box[0] + (x + 1.5) * box[2] / [...lines[0]].length, box[1] + (y + 0.5) * box[3] / lines.length]
    },
    /// A finger or the mouse on some words. False when they aren't there.
    press: async re => {
      const at = await p.where(re); if (!at) return false
      if (touch) { await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at[0], y: at[1] }] }); await sleep(60); await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }) }
      else for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount: 1 })
      await sleep(300); return true
    },
    stop: () => { cdp.close(); chrome.kill() },
  }
  return p
}

const PHONE = [390, 844, 3, true], COMPUTER = [1280, 800, 1, false], WATCH = [200, 200, 2, true]
const amal = await browser('amal'), sara = await browser('sara')
const has = (p, s, t) => until(async () => flat(await p.text()).includes(s), t)
const y = 'y'.codePointAt(0)
try {
  await amal.view(...PHONE); await sara.view(...COMPUTER)
  await amal.go(`http://localhost:${port}/`); await sara.go(`http://localhost:${port}/`)
  for (const p of [amal, sara]) await p.line('circle new')
  await sleep(2000)

  // Amal has her medicine times, and says it once.
  await amal.line('medicine times'); await sleep(800)
  if (/\bkeep\b/.test(await amal.text())) { await amal.key(y); await sleep(800) }
  await amal.line('Sara may see that I took my tablets')
  check('she is asked what she is called first', await has(amal, 'What'), await amal.text())
  await amal.line('Amal')
  check('then the card says what Sara will see and what not', await has(amal, 'Let Sara see what you tick?') && flat(await amal.text()).includes('Tablets at 8:00, 20:00'), await amal.text())
  check('and that it is no medical device', flat(await amal.text()).includes('not a medical device'), await amal.text())
  await sleep(500); await amal.shot('card-phone')
  await amal.key(y)
  const link = await until(async () => linkIn(await amal.text()))
  check('a link to give to Sara', link.includes('#share-'), await amal.text())
  await amal.key(y)

  // Sara opens it on her computer: what she will see, and what it means.
  await sara.line(link)
  check('Sara is told what she will see, honestly', await has(sara, 'Amal lets you see what is ticked', 12000) && flat(await sara.text()).includes("doesn't mean not taken"), await sara.text())
  await sleep(500); await sara.shot('take-computer')
  await sara.key(y)
  check("Sara sees Amal's tablets, without their names", await has(sara, 'Tablets 8:00:', 12000) && !(await sara.text()).includes('Morning pills'), await sara.text())
  check('and when Amal\'s Heme last had news', await has(sara, "Last news from Amal's Heme"), await sara.text())

  // Amal ticks the morning ones with a finger; Sara sees the minute.
  check('Amal sees who sees what', await has(amal, 'Sara sees whether you ticked:', 12000), await amal.text())
  const ticked = await amal.press(/8:00 Morning pills/)
  check('the morning tablets can be ticked by touch', ticked, await amal.text())
  check('Sara sees "ticked at"', await has(sara, 'Tablets 8:00: ticked at', 15000), await sara.text())
  // She says she is fine; Sara presses "I saw it".
  await amal.line("I'm fine")
  check("Sara sees that Amal is fine", await has(sara, "Amal: I'm fine", 15000), await sara.text())
  await sleep(800); await sara.shot('computer')
  check('"I saw it" is one press', await sara.press(/I saw it/), await sara.text())
  await amal.line('who sees my tablets')
  check('Amal can always ask who sees what', await has(amal, 'Sara sees: Tablets at 8:00, 20:00', 12000), await amal.text())
  await amal.key(27); await sleep(300)
  check('and she sees that Sara saw it', await has(amal, 'Sara saw it', 15000), await amal.text())
  await sleep(800); await amal.shot('phone')

  // The other screens: Sara on a phone and a watch, Amal on a computer and a watch.
  await sara.view(...PHONE); await sleep(1500)
  check('Sara on a phone', flat(await sara.text()).includes('Tablets 8:00: ticked at'), await sara.text())
  await sara.shot('sara-phone')
  await sara.view(...WATCH); await sleep(1500)
  check('Sara on a watch', flat(await sara.text()).includes('Tablets 8:00'), await sara.text())
  await sara.shot('sara-watch')
  await amal.view(...COMPUTER); await sleep(1500)
  check('Amal on a computer', flat(await amal.text()).includes('Sara sees whether you ticked'), await amal.text())
  await amal.shot('amal-computer')
  await amal.view(...WATCH); await sleep(1500)
  // A watch shows one thing after another: the next is further down.
  for (let i = 0; i < 12 && !flat(await amal.text()).includes('stop'); i++) { await amal.key(0x10008); await sleep(400) }
  check('Amal on a watch, with stop', flat(await amal.text()).includes('stop'), await amal.text())
  await amal.shot('amal-watch')
  await amal.view(...PHONE); await sara.view(...COMPUTER); await sleep(1500)

  // Amal stops it with a sentence: at once on her side, and nothing on Sara's says so.
  await amal.line('stop Sara seeing my tablets')
  check('stopped at once, and she is told Sara is not told', await has(amal, 'Sara no longer sees what you tick', 8000) && flat(await amal.text()).includes("isn't told"), await amal.text())
  await sleep(6000)
  const after = flat(await sara.text())
  check("Sara's screen says nothing of a stop", !/stopped|ended|no longer/.test(after) && after.includes('Tablets 8:00: ticked at'), after)
  await sara.shot('after-stop')
  check('nothing went wrong in the pages', amal.errors.length === 0 && sara.errors.length === 0 && await amal.js('heme.restarts') === 0 && await sara.js('heme.restarts') === 0, [...amal.errors, ...sara.errors])
} finally { amal.stop(); sara.stop(); hub.kill() }
await sleep(300); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); console.log('failed:', bad); process.exit(bad ? 1 : 0)
