// A family's home by words and touch, through the real hub: a computer in a terminal runs the real companion, set up
// against a pretend Home Assistant (tools/home_fake.mjs); a phone (Chrome with a touch screen) joins from the invitation
// and is let use the computer's hands. It says things in five languages, answers a card for a lock with a finger, and
// sees the home view, also on a computer screen and a watch. A round watch is the kernel in Node with its own companion.
// `node tools/home_people_test.mjs` after tools/build-core.sh, build-hub.sh, build-web.py and the Linux body.
// Pictures go to out/shots/home-*.png. Chrome runs without a screen and without sound. Nothing touches the real home folder.
import { spawn } from 'child_process'
import fs from 'fs'
import net from 'net'
import os from 'os'
import path from 'path'
import { startHome, homeIn } from './home_fake.mjs'
import { person } from './person.mjs'

const root = path.resolve(import.meta.dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heme-home-'))
const shots = `${root}/out/shots`; fs.mkdirSync(shots, { recursive: true })
const sleep = t => new Promise(r => setTimeout(r, t))
let bad = 0; const check = (n, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + n); if (!ok) { bad++; console.log(String(more).split('\n').filter(l => l.trim()).join('\n')) } }
const until = async (f, t = 8000) => { const end = Date.now() + t; for (;;) { const r = await f(); if (r || Date.now() > end) return r; await sleep(50) } }
const flat = t => (t ?? '').replace(/[│╭╮╰╯─▐▌]/g, ' ').replace(/\s+/g, ' ')
const free = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)) }) })

// The pretend home, and the companion set up for it in a home folder of the test's own.
const fake = await startHome()
const home = `${dir}/home`; fs.mkdirSync(home)
// The companion waits as long as it would at home: a view keeps a watch open for 25 seconds.
const env = { PATH: process.env.PATH, HOME: home }
// Run without blocking: the pretend home answers from this same process.
const run = (cmd, args, input, more = {}) => new Promise(r => {
  const c = spawn(cmd, args, { env, ...more }); let stdout = '', stderr = ''
  c.stdout.on('data', d => stdout += d); c.stderr.on('data', d => stderr += d); c.on('close', status => r({ status, stdout, stderr })); c.stdin.end(input)
})
const set = await run(`${root}/companion/heme-companion`, ['setup', 'home'], `y\n${fake.address}\n${fake.token}\ny\n`)
check('the companion is set up in plain words', /Home Assistant/.test(set.stdout) && set.status === 0, set.stdout + set.stderr)
const key = `${home}/.local/share/heme-companion/home-key.json`
check('its key is in a file only the person may read', fs.existsSync(key) && (fs.statSync(key).mode & 0o077) === 0, key)
const companion = `${dir}/companion`
fs.writeFileSync(companion, `#!/bin/sh\nHOME='${home}' exec '${root}/companion/heme-companion' "$@"\n`, { mode: 0o755 })
const calls = () => fake.calls.map(c => `${c.domain}.${c.service} ${JSON.stringify(c.target.entity_id ?? '')} ${JSON.stringify(c.data)}`)

const port = await free()
const hub = spawn(`${root}/out/heme-hub`, ['--port', port, '--page', `${root}/out/heme.html`, '--letters', 'none'], { stdio: 'ignore' })
const pcProcess = spawn('python3', [`${root}/tools/term_serve.py`, 110, 34, `${root}/out/heme-linux-x64`, '--ledger', `${dir}/pc`, '--companion', companion, '--hub', `127.0.0.1:${port}`, '--no-net'], { stdio: ['pipe', 'pipe', 'inherit'] })
let text = '', answers = []; pcProcess.stdout.on('data', d => { text += d; for (let i; (i = text.indexOf('\n')) >= 0; text = text.slice(i + 1)) answers.shift()(JSON.parse(text.slice(0, i))) })
const pc = o => new Promise(r => { answers.push(r); pcProcess.stdin.write(JSON.stringify(o) + '\n') })
const pcLine = s => pc({ send: ['\x1b', ...s, '\r'] })
const pcShows = async (re, t) => until(async () => re.exec(await pc({})), t)

// One browser: one person's phone, which is also shown as a computer screen and a watch.
const chrome = spawn('google-chrome', ['--headless=new', '--password-store=basic', '--mute-audio', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${dir}/chrome`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
process.on('exit', () => chrome.kill())
const url = await new Promise(r => { let s = ''; chrome.stderr.on('data', d => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) r(m[0]) }) })
const ws = new WebSocket(url); await new Promise(r => ws.onopen = r)
let id = 0; const waiting = new Map(), errors = []
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { waiting.get(d.id)(d); waiting.delete(d.id) } else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description) }
const raw = (method, params = {}, sessionId) => new Promise(r => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params, sessionId })) })
const { result: { targetId } } = await raw('Target.createTarget', { url: 'about:blank' })
const { result: { sessionId } } = await raw('Target.attachToTarget', { targetId, flatten: true })
const send = (m, p) => raw(m, p, sessionId)
await send('Page.enable'); await send('Runtime.enable')
const js = async x => (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true })).result?.result?.value
let touching = true
const view = async ([width, height, deviceScaleFactor, mobile]) => { touching = mobile; await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile }); await send('Emulation.setTouchEmulationEnabled', { enabled: mobile }); await sleep(1500) }
const shot = async n => fs.writeFileSync(`${shots}/home-${n}.png`, Buffer.from((await send('Page.captureScreenshot')).result.data, 'base64'))
const phone = async () => (await js('window.heme?.text?.() ?? ""')) ?? ''
const shows = (s, t) => until(async () => flat(await phone()).includes(s), t)
const where = async (re, last = false) => {
  const all = (await phone()).split('\n'), lines = all.slice(0, -1), y = last ? lines.findLastIndex(l => re.test(l)) : lines.findIndex(l => re.test(l)); if (y < 0) return null
  const x = [...lines[y].slice(0, lines[y].search(re))].length, box = await js(`(r => [r.x, r.y, r.width, r.height])(document.querySelector('canvas').getBoundingClientRect())`)
  return [box[0] + (x + 1.5) * box[2] / [...lines[0]].length, box[1] + (y + 0.5) * box[3] / lines.length]
}
const tap = async (re, last = false) => {
  const at = await where(re, last); if (!at) return false
  if (touching) { await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at[0], y: at[1] }] }); await sleep(60); await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }) }
  else for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount: 1 })
  await sleep(300); return true
}
const type = async s => { await js(`heme.key(27)`); for (const c of s) await js(`heme.key(${c === '\n' ? 13 : c.codePointAt(0)})`); await js('heme.key(13)') }
const done = n => until(() => fake.calls.length >= n, 15000)
const PHONE = [390, 844, 3, true], COMPUTER = [1280, 800, 1, false], WATCH = [200, 200, 2, true]

try {
  // The computer starts a circle; the phone joins from the link and may use the computer's hands, asking first.
  await pc({ wait: ['Nothing here yet'] }); await pcLine('name desk'); await pcLine('circle new')
  const link = (await pcShows(/http:\/\/127\.0\.0\.1:\d+\/#[\w-]+/))?.[0]; check('the computer starts a circle', link)
  await view(PHONE)
  await send('Page.navigate', { url: link }); await until(() => js('!!window.heme'))
  await sleep(1500); if (await where(/\bjoin {3}/)) await tap(/\bjoin {3}/)
  // The link alone lets nobody in: the computer asks, and a key there says yes.
  check('the computer asks whether to let the phone in', await pcShows(/let this device in\?/), await pc({}))
  // The y counts when nothing comes right after it: it could be the first letter of a sentence.
  await sleep(1000); await pc({ send: ['y'] }); await sleep(1000)
  check('the phone is in the circle after a yes at the computer', await pcShows(/joined|● /), await pc({}))
  await pcLine('hands on'); await sleep(1500); await type('use desk')
  const a = (await until(async () => /\b\d{3} ?\d{3}\b/.exec(await phone())))?.[0], b = (await pcShows(/\b\d{3} ?\d{3}\b/))?.[0]
  check('the same six digits on both', a && a === b, `${a} ${b}\n${await phone()}`)
  await sleep(900); await tap(/the same   /); await pc({ send: ['3'] }); await sleep(3500)

  // The home, as a view: rooms and things, from the computer's companion.
  await type('show my home')
  check('"show my home" shows rooms and things', await shows('Kitchen ceiling', 20000) && flat(await phone()).includes('Bedroom light'), await phone())
  check('what is not exposed is not there', !flat(await phone()).includes('Router'), await phone())
  await sleep(1200); await shot('view-phone')

  // Sentences.
  const before = calls().length
  await type('turn off the light in the kitchen')
  await sleep(4000); console.log('NOTE', flat(await phone()).slice(0, 600))
  await shot('kitchen-phone')
  if (await where(/Kitchen ceiling/) && calls().length === before) {
    check('two lights in the kitchen: it asks, with buttons, and guesses nothing', calls().length === before, calls())
    // The buttons stand below the question, which names both too.
    await tap(/Kitchen ceiling/, true)
  }
  check('the kitchen light goes off in the home', await done(before + 1) && calls().at(-1).includes('light.turn_off') && calls().at(-1).includes('kitchen'), calls())

  await type('is the front door locked')
  check('"is the front door locked" is answered in words', await shows('locked', 15000), await phone())
  await sleep(500); await shot('door-phone')

  let n = calls().length
  await type('make it 21 degrees in the bedroom')
  check('21 degrees in the bedroom sets the heating', await done(n + 1) && /climate\.set_temperature.*bedroom.*21/.test(calls().at(-1)), calls())

  n = calls().length
  await type('unlock the front door')
  check('unlocking is a card on the phone, and nothing is done yet', await shows('Front door', 15000) && /\bdo it {3}/.test(await phone()) && calls().length === n, await phone())
  await sleep(900); await shot('card-phone')
  await tap(/\bdo it {3}/)
  check('a finger on yes unlocks it', await done(n + 1) && calls().at(-1).includes('lock.unlock'), calls() + '\n' + await phone())

  await type('what is still on')
  check('"what is still on" names what is on', await shows('Living room light', 15000), await phone())
  await sleep(500); await shot('still-on-phone')

  n = calls().length
  await type('turn the hall light on at sunset')
  check('a deed for sunset is planned, and not done now', await shows('Planned: turn on', 15000) && /at sunset \(\d\d?:\d\d\)/.test(flat(await phone())) && calls().length === n, await phone())
  await shot('later-phone')
  await type('what is planned at home')
  check('the plan is in the list', await shows('Hall light', 15000) && /sunset/.test(flat(await phone())), await phone())
  await type('stop turning on the hall light'); await sleep(3000); await type('what is planned at home')
  check('and one sentence takes it away', await until(async () => !/sunset/.test(flat(await phone())), 15000) && calls().length === n, await phone())

  n = calls().length
  await type('all lights off')
  check('"all lights off"', await done(n + 1) && calls().at(-1).includes('light.turn_off'), calls())

  // Four more languages: the family's home is named in theirs, and the device speaks it.
  for (const [lang, word, said, re, show] of [
    ['de', 'Deutsch', 'Licht im Flur an', /light\.turn_on.*light\.hall/, 'Flurlicht'],
    ['fr', 'français', "allume la lumière de l'entrée", /light\.turn_on.*light\.hall/, 'Lumière entrée'],
    ['es', 'español', 'apaga la luz del salón', /light\.turn_off.*light\.living_room/, 'Luz salón'],
    ['ar', 'العربية', 'أطفئ ضوء غرفة النوم', /light\.turn_off.*light\.bedroom/, 'ضوء غرفة النوم'],
  ]) {
    // Another family, whose home is named in their language: a while passes before they speak, as it would.
    fake.home = homeIn(lang)
    await type(word); await sleep(9000)
    n = calls().length
    await type(said)
    check(`${lang}: "${said}"`, await done(n + 1) && re.test(calls().at(-1)), calls().slice(-2) + '\n' + flat(await phone()).slice(0, 400))
    await sleep(1500); await shot(`said-${lang}-phone`)
  }
  fake.home = homeIn('en')
  await type('English'); await sleep(9000)

  // The view on a computer screen and a square watch, and honest when the home is away.
  await type('show my home'); await shows('Kitchen', 30000)
  await view(COMPUTER); check('the view on a computer', flat(await phone()).includes('Kitchen'), await phone()); await shot('view-computer')
  await view(WATCH); check('the view on a watch', flat(await phone()).length > 0, await phone()); await shot('view-watch')
  await view(PHONE)
  fake.mode = 'stall'; for (const s of fake.sockets) s.destroy()
  check('when the home cannot be reached, the view says so', await until(async () => /reach|old|off/i.test(flat(await phone())), 120000), await phone())
  await shot('away-phone')
  fake.mode = 'good'
  check('nothing went wrong in the page', errors.length === 0 && await js('heme.restarts') === 0, errors)
} finally { ws.close(); chrome.kill(); hub.kill(); pcProcess.stdin.end() }

// A round watch: the kernel in Node with the watch's shape, its own companion answering its jobs.
{
  // A job is answered when the companion is done, as a body does it: meanwhile the kernel's clock goes on.
  let w
  const answer = async (jid, kind, bytes) => {
    const r = await run(companion, [kind], Buffer.from(bytes)), b = Buffer.from(r.stdout), at = w.e.blood_alloc(Math.max(16, b.length), 16) >>> 0
    new Uint8Array(w.e.memory.buffer).set(b, at); w.e.heme_job_in(w.h, jid, r.status === 0 ? 1 : 0, at, b.length)
  }
  w = await person({ cols: 22, rows: 11, body: 'wear', round: true, powers: 16, job: (kind, bytes, jid) => { answer(jid, kind, Uint8Array.from(bytes)); return null } })
  const live = async ms => { for (let t = 0; t < ms; t += 200) { w.wait(200); await sleep(20) } }
  await live(3000); w.say('show my home'); await live(6000)
  check('a round watch shows the home', /Kitchen|Bedroom|Hall/.test(w.text()), w.text())
  w.shot(`${shots}/home-view-round-watch.png`, 12)
  w.key(27); w.say('turn on the hall light'); await live(5000)
  check('and does it from a sentence', /light\.turn_on.*light\.hall/.test(calls().at(-1)), calls().slice(-2) + '\n' + w.text())
  w.shot(`${shots}/home-said-round-watch.png`, 12)
}
fake.close?.()
await sleep(400); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); console.log('failed:', bad); process.exit(bad ? 1 : 0)
