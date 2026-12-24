// A family, through the real hub and on the real page: Mum on a phone makes Lina's evening with one sentence and puts
// it on Lina's tablet; Lina asks "May I?" with one tap and Mum answers with one; then Mum and Sam, who lives somewhere
// else and has a circle of his own, walk together. Each of the three is a browser with a circle of their own.
// `node tools/family_test.mjs` after tools/build-core.sh, build-hub.sh and build-web.py.
// Pictures go to out/shots/family-*.png. Chrome runs without a screen and without sound.
import { spawn } from 'child_process'
import fs from 'fs'
import net from 'net'
import os from 'os'
import path from 'path'

const root = path.resolve(import.meta.dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heme-family-'))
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
    shot: async n => fs.writeFileSync(`${shots}/family-${n}.png`, Buffer.from((await send('Page.captureScreenshot')).result.data, 'base64')),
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

const PHONE = [390, 844, 3, true], TABLET = [820, 1180, 2, true], COMPUTER = [1280, 800, 1, false], WATCH = [200, 200, 2, true]
const mum = await browser('mum'), lina = await browser('lina'), sam = await browser('sam')
/// Heme offers a helper for understanding on a first day: not now, it is not what is tested here.
const calm = async p => { if (flat(await p.text()).includes('Understand you better?')) await p.press(/not now/) }
const has = (p, s, t) => until(async () => { await calm(p); return flat(await p.text()).includes(s) }, t)
const y = 'y'.codePointAt(0)
/// Says yes to a card when one is open, and gives the link on the next one.
const linked = async p => { await p.key(y); const link = await until(async () => linkIn(await p.text())); await p.key(y); return link }
/// A watch shows one thing after another: on to the one with these words.
const turnTo = async (p, s) => { for (let i = 0; i < 12 && !flat(await p.text()).includes(s); i++) { await p.key(0x10008); await sleep(400) } return flat(await p.text()).includes(s) }
try {
  await mum.view(...PHONE); await lina.view(...TABLET); await sam.view(...COMPUTER)
  for (const p of [mum, lina, sam]) await p.go(`http://localhost:${port}/`)
  for (const p of [mum, lina, sam]) await p.line('circle new')
  await sleep(2000)

  // A. Lina's evening, made by Mum in one sentence.
  await mum.line("Lina's evening: pyjamas, teeth, story, light off at 8"); await sleep(800)
  if (/\bkeep\b/.test(await mum.text())) { await mum.key(y); await sleep(800) }
  check('one sentence makes the routine, one step at a time', await has(mum, 'Pyjamas') && flat(await mum.text()).includes('then: Teeth'), await mum.text())
  await sleep(500); await mum.shot('routine-phone')
  check('it offers to put it on her device', await mum.press(/(?<=undo\s+)put it on Lina's device/), await mum.text())
  check('Mum is asked what she is called first', await has(mum, 'What is your name'), await mum.text())
  await mum.line('Mum')
  check('the card says what Lina will see', await has(mum, 'Lina'), await mum.text())
  const link = await linked(mum)
  check('a link to give to Lina', link.includes('#share-'), await mum.text())
  await lina.line(link)
  check('Lina is asked before anything shows', await has(lina, 'Mum', 12000), await lina.text())
  await lina.key(y)
  check('her tablet shows the step, and that Mum sees it', await has(lina, 'Pyjamas', 15000) && await has(lina, 'Mum sees this'), await lina.text())
  await sleep(800); await lina.shot('routine-tablet')
  check('one tap says done', await lina.press(/▐ done ▌/), await lina.text())
  check('the next step is on her tablet', await has(lina, 'then: Story'), await lina.text())
  check("and Mum's phone shows the same step, with Lina's name beside it", await has(mum, 'then: Story', 15000) && flat(await mum.text()).includes('Lina sees this'), await mum.text())
  await sleep(500); await mum.shot('routine-shared-phone')
  check('read to me puts the words on her tablet only', await lina.press(/read to me/) && await has(lina, 'Teeth') && !flat(await mum.text()).includes('read to me Teeth'), await lina.text())
  await lina.view(...WATCH); await sleep(1500)
  check('the same routine on a watch', await turnTo(lina, 'Teeth') && flat(await lina.text()).includes('done'), await lina.text())
  await lina.shot('routine-watch')
  await lina.view(...TABLET); await sleep(1500)

  // "May I?": Mum makes it, Lina takes it and asks with one tap.
  await mum.line('Lina may ask me')
  check('the card says what a yes is and what Heme cannot do', await has(mum, 'Let Lina ask you?') && flat(await mum.text()).includes('Only your own devices can answer') && flat(await mum.text()).includes("Heme can't lock or unlock"), await mum.text())
  await sleep(500); await mum.shot('mayi-card-phone')
  const ask = await linked(mum)
  check('a link of its own for it', ask.includes('#share-') && ask !== link, await mum.text())
  await lina.line(ask)
  check('Lina reads who sees what she asks, before she takes it', await has(lina, 'Ask Mum here?', 12000) && flat(await lina.text()).includes('Mum sees what you ask here, and nothing else on this device'), await lina.text())
  await sleep(500); await lina.shot('mayi-take-tablet')
  await lina.key(y)
  check('three ready questions and her own words', await has(lina, 'More time', 15000) && flat(await lina.text()).includes('A video') && flat(await lina.text()).includes('Visit a friend'), await lina.text())
  check('one tap asks', await lina.press(/A video/) && await has(lina, 'You asked Mum'), await lina.text())
  await sleep(500); await lina.shot('mayi-waiting-tablet')
  check("Mum's phone shows the exact question", await has(mum, 'Lina asks', 15000) && flat(await mum.text()).includes('A video?'), await mum.text())
  await sleep(500); await mum.shot('mayi-asked-phone')
  // A child's device can't give itself a yes: her words are no answer.
  await lina.line('yes'); await sleep(1500)
  check("Lina's own yes answers nothing", !flat(await lina.text()).includes('Mum says') && flat(await mum.text()).includes('not now'), await lina.text())
  check('Mum answers with one tap', await mum.press(/(?<=\s)yes(?=\s+not now)/), await mum.text())
  check('Lina sees the answer', await has(lina, 'Mum says: yes', 15000), await lina.text())
  await sleep(500); await lina.shot('mayi-yes-tablet')
  check('and Mum sees that it arrived', await has(mum, 'Lina has seen it', 15000), await mum.text())
  // On a watch: the question and its answers.
  await lina.press(/ask something else/); await sleep(800)
  await mum.view(...WATCH); await sleep(1500)
  check('Lina asks for more time', await lina.press(/More time/) && await has(lina, 'You asked Mum'), await lina.text())
  check("Mum's watch shows it", await turnTo(mum, 'More time?') || await has(mum, 'More time?', 15000), await mum.text())
  await sleep(500); await mum.shot('mayi-watch')
  // An answer counts once the question has stood there to be read.
  await sleep(1500)
  await mum.line('tell Lina not now')
  check('a word at her own device is an answer too', await has(lina, 'Mum says: not now', 15000), await lina.text())
  await mum.view(...PHONE); await sleep(1500)

  // B. Mum and Sam, in two homes, walk every evening.
  await mum.line('walk every evening together with Sam'); await sleep(800)
  if (/\bkeep\b/.test(await mum.text())) { await mum.key(y); await sleep(800) }
  check('one sentence makes it, with both on it', await has(mum, 'Walk every evening') && flat(await mum.text()).includes('○ Mum') && flat(await mum.text()).includes('○ Sam'), await mum.text())
  check('it offers to share it with Sam', await mum.press(/share it with Sam/), await mum.text())
  const walk = await linked(mum)
  check('a link to give to Sam', walk.includes('#share-'), await mum.text())
  await sam.line(walk)
  await until(async () => /\by\b/.test(await sam.text()), 12000); await sam.key(y)
  check('Sam has it in his own home', await has(sam, 'Walk every evening', 15000) && flat(await sam.text()).includes('○ Sam'), await sam.text())
  await mum.line('I walked')
  check('Mum says she walked', await has(mum, 'Mum did it today'), await mum.text())
  check("Sam sees Mum's tick", await has(sam, '✓ Mum', 15000), await sam.text())
  // Sam's Heme doesn't know who he is: it asks, with a button for each.
  await sam.line('I am ill')
  check('Heme asks which one he is, and never guesses', await has(sam, 'Which one are you?'), await sam.text())
  check('one press answers', await sam.press(/▐ Sam ▌|\bSam\b(?=\s*$)/m) || await sam.press(/Sam is ill/), await sam.text())
  check('a kind word, and nothing about what is owed', await has(sam, 'Sam rests today') && flat(await sam.text()).includes('nothing is counted'), await sam.text())
  await sleep(800); await sam.shot('together-computer')
  check("Mum's phone shows that Sam is not walking today, without a reproach", await has(mum, 'not today', 15000) && !/missed|streak|behind/i.test(await mum.text()), await mum.text())
  await sleep(500); await mum.shot('together-phone')
  await mum.view(...WATCH); await sleep(1500)
  check('the same on a watch', await turnTo(mum, 'Sam'), await mum.text())
  await mum.shot('together-watch')
  await mum.view(...TABLET); await sleep(1500); await mum.shot('together-tablet')
  for (const p of [mum, lina, sam]) check(`no errors on the page`, p.errors.length === 0, p.errors.join('\n'))
} finally { for (const p of [mum, lina, sam]) p.stop(); hub.kill(); fs.rmSync(dir, { recursive: true, force: true }) }
console.log(bad ? `${bad} failed` : 'family: all ok')
process.exit(bad ? 1 : 0)
