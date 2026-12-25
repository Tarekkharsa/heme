// A person's own photos and sound on the real page in Chrome: `node tools/media_web_test.mjs` after tools/build-all.sh.
// The picture and the sounds are made here, none comes from the net. The photo carries hidden data (a place, a camera,
// a note) that must be gone from what is kept; what is kept is sealed; a file that is no picture does nothing; the music
// plays, pauses, goes on to the next and ends by itself. Pictures go to out/shots/media-*.png.
import { spawn } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'

const root = path.resolve(import.meta.dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heme-media-')), shots = `${root}/out/shots`
fs.mkdirSync(shots, { recursive: true })
const sleep = t => new Promise(r => setTimeout(r, t))
let bad = 0; const check = (n, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + n, ok ? '' : more); if (!ok) bad++ }
const until = async (f, t = 8000) => { const end = Date.now() + t; for (;;) { const r = await f(); if (r || Date.now() > end) return r; await sleep(40) } }

// Two short sounds: a file says nothing about itself here, so each is called by its name.
function wav(file, hz, seconds) {
  const rate = 8000, n = rate * seconds, b = Buffer.alloc(44 + n * 2)
  b.write('RIFF'); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22)
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(8000 * Math.sin(2 * Math.PI * hz * i / rate)), 44 + i * 2)
  fs.writeFileSync(file, b)
}
wav(`${dir}/Morning Song.wav`, 440, 3); wav(`${dir}/Evening Song.wav`, 330, 2)
fs.writeFileSync(`${dir}/not-a-picture.jpg`, '<html><script>window.owned = 1</script>this is no picture</html>')
fs.writeFileSync(`${dir}/not-a-sound.wav`, 'RIFF but nothing more than words')
// What a camera hides in a photo: where it was taken (Paris), with what, and a note.
function hidden() {
  const make = Buffer.from('HEME-TEST-CAMERA\0'), t = Buffer.alloc(164)
  const entry = (at, tag, type, count, value) => { t.writeUInt16LE(tag, at); t.writeUInt16LE(type, at + 2); t.writeUInt32LE(count, at + 4); t.writeUInt32LE(value, at + 8) }
  const rat = (at, v) => v.forEach(([n, d], i) => { t.writeUInt32LE(n, at + i * 8); t.writeUInt32LE(d, at + i * 8 + 4) })
  t.write('II', 0); t.writeUInt16LE(42, 2); t.writeUInt32LE(8, 4); t.writeUInt16LE(2, 8)
  entry(10, 0x010F, 2, make.length, 38); entry(22, 0x8825, 4, 1, 60); make.copy(t, 38)
  t.writeUInt16LE(4, 60); entry(62, 1, 2, 2, 0x4E); entry(74, 2, 5, 3, 116); entry(86, 3, 2, 2, 0x45); entry(98, 4, 5, 3, 140)
  rat(116, [[48, 1], [51, 1], [2399, 100]]); rat(140, [[2, 1], [21, 1], [803, 100]])
  const seg = (mark, body) => { const h = Buffer.alloc(4); h.writeUInt16BE(mark, 0); h.writeUInt16BE(body.length + 2, 2); return Buffer.concat([h, body]) }
  return Buffer.concat([seg(0xFFE1, Buffer.concat([Buffer.from('Exif\0\0'), t])), seg(0xFFFE, Buffer.from('HIDDEN-NOTE-TO-SELF'))])
}

const hub = spawn(`${root}/out/heme-hub`, ['--port', '0', '--page', `${root}/out/heme.html`, '--copies', `${dir}/copies`, '--letters', 'none'], { stdio: ['ignore', 'pipe', 'inherit'] })
const port = await new Promise(r => { let s = ''; hub.stdout.on('data', d => { s += d; const m = /127\.0\.0\.1:(\d+)/.exec(s); if (m) r(m[1]) }) })
const chrome = spawn('google-chrome', ['--headless=new', '--password-store=basic', '--no-first-run', '--remote-debugging-port=0', '--autoplay-policy=no-user-gesture-required', '--mute-audio', `--user-data-dir=${dir}/chrome`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
process.on('exit', () => { chrome.kill(); hub.kill() })
const url = await new Promise(r => { let s = ''; chrome.stderr.on('data', d => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) r(m[0]) }) })
const ws = new WebSocket(url); await new Promise(r => ws.onopen = r)
let id = 0; const waiting = new Map(), errors = [], choosers = []
ws.onmessage = m => {
  const d = JSON.parse(m.data)
  if (d.id) { waiting.get(d.id)(d); waiting.delete(d.id) }
  else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description)
  else if (d.method === 'Page.fileChooserOpened') choosers.push(d.params)
}
const raw = (method, params = {}, sessionId) => new Promise(r => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params, sessionId })) })
const { result: { targetId } } = await raw('Target.createTarget', { url: 'about:blank' })
const { result: { sessionId } } = await raw('Target.attachToTarget', { targetId, flatten: true })
const send = (m, p) => raw(m, p, sessionId)
const js = async x => (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true })).result?.result?.value
const text = async () => (await js('window.heme?.text?.() ?? ""')) ?? ''
const shows = (re, t) => until(async () => re.exec((await text()).replace(/[│╭╮╰╯─]/g, ' ').replace(/\s+/g, ' ')), t)
const type = async s => { await js(`for (const c of ${JSON.stringify(s)}) heme.key(c === '\\n' ? 13 : c.codePointAt(0))`); await sleep(300) }
const key = c => js(`heme.key(${c})`)
// The screen without its pictures, for a failure's message.
const brief = t => t.split('\n').filter(l => l.trim() && !/[▀▄█]{8}/.test(l)).map(l => l.trimEnd().slice(0, 150)).join('\n')
const shot = async n => { await sleep(500); fs.writeFileSync(`${shots}/media-${n}.png`, Buffer.from((await send('Page.captureScreenshot')).result.data, 'base64')) }
const SIZES = { computer: [1440, 900, 1, false], phone: [390, 844, 3, true], watch: [200, 200, 2, true] }
const view = async name => { const [width, height, deviceScaleFactor, mobile] = SIZES[name]; await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile }); await sleep(900) }
// The chooser of the system, played by this test: the person picks these files.
const choose = async (files, many) => {
  const c = await until(() => choosers.shift(), 5000); if (!c) return false
  if (many !== undefined && (c.mode === 'selectMultiple') !== many) return false
  await send('DOM.setFileInputFiles', { files, backendNodeId: c.backendNodeId }); return true
}
// What the page keeps: the ids, a record as it lies in the database, and the bytes as the page opens them.
const kept = () => js(`new Promise(ok => { const r = indexedDB.open('heme-media'); r.onsuccess = () => { const q = r.result.transaction('about').objectStore('about').getAllKeys(); q.onsuccess = () => ok(q.result) } })`)
const atRest = k => js(`new Promise(ok => { const r = indexedDB.open('heme-media'); r.onsuccess = () => { const q = r.result.transaction('bytes').objectStore('bytes').get(${JSON.stringify(k)}); q.onsuccess = () => ok(btoa(String.fromCharCode(...new Uint8Array(q.result.data).subarray(0, 4000)))) } })`)
// How much of the screen is the pure colours of the generated picture: its small picture has blended them away.
const vivid = () => js(`(() => { const c = document.querySelector('canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] < 90 && d[i + 2] > 200 || d[i] < 90 && d[i + 1] > 200 && d[i + 2] < 90) n++; return n })()`)

try {
  await send('Page.enable'); await send('Runtime.enable'); await send('DOM.enable'); await send('Page.setInterceptFileChooserDialog', { enabled: true }); await view('computer')
  // The picture: squares of two pure colours, finer than any preview of 32 dots can show, with a white band across.
  const made = await js(`(() => { const c = Object.assign(document.createElement('canvas'), { width: 640, height: 480 }), g = c.getContext('2d'); for (let y = 0; y < 30; y++) for (let x = 0; x < 40; x++) { g.fillStyle = (x + y) % 2 ? '#ff00ff' : '#00ff00'; g.fillRect(x * 16, y * 16, 16, 16) } g.fillStyle = '#fff'; g.fillRect(0, 200, 640, 80); return c.toDataURL('image/jpeg', 0.95).split(',')[1] })()`)
  const plain = Buffer.from(made, 'base64'), source = Buffer.concat([plain.subarray(0, 2), hidden(), plain.subarray(2)])
  fs.writeFileSync(`${dir}/lake.jpg`, source)
  check('the test photo carries a place, a camera and a note', source.includes('Exif\0\0') && source.includes('HEME-TEST-CAMERA') && source.includes('HIDDEN-NOTE-TO-SELF'))
  await js('window.old = true'); await send('Page.navigate', { url: `http://127.0.0.1:${port}/` }); await until(() => js('!window.old && !!window.heme && heme.text().length > 0')); await sleep(500)

  // A file that is no picture does nothing.
  await type('add a picture\n')
  check('the chooser of the system opens for pictures', await choose([`${dir}/not-a-picture.jpg`], true))
  check('a file that is no picture is not kept, and Heme says so', !!await shows(/can't read that file/) && (await kept()).length === 0 && await js('window.owned === undefined'), brief(await text()))

  // A photo is added, shown, named and kept sealed, without what it hid.
  await type('add a picture\n'); await choose([`${dir}/lake.jpg`])
  check('the photo is shown, and Heme asks who or what it is', !!await shows(/Who or what is it\? Write its name here/, 10000), brief(await text()))
  const ids = await kept()
  check('one photo is kept', ids.length === 1 && /^[0-9a-f]{12}$/.test(ids[0]), JSON.stringify(ids))
  const now = Buffer.from(await js(`heme.media(${JSON.stringify(ids[0])})`) ?? '', 'base64')
  check('what is kept is a picture again', now[0] === 0xFF && now[1] === 0xD8 && now.length > 1000)
  check('the place, the camera and the note are gone from it', !now.includes('Exif') && !now.includes('HEME-TEST-CAMERA') && !now.includes('HIDDEN-NOTE-TO-SELF') && !now.includes(Buffer.from([0xFF, 0xE1])))
  const rest = Buffer.from(await atRest(ids[0]), 'base64')
  check('at rest it is sealed: no picture can be read from the database', rest.length > 1000 && !(rest[0] === 0xFF && rest[1] === 0xD8) && !rest.includes('JFIF'))
  check('the real picture is on the screen, not only its small one', await until(async () => await vivid() > 20000, 5000), String(await vivid()))
  await type('Lina at the lake\n')
  check('a name typed under it is kept', !!await shows(/^\s*● heme[^▀]*Lina at the lake +×/), brief(await text()))
  await shot('viewer-computer')
  check('a screen reader hears its name', await until(() => js(`[...document.querySelectorAll('#words *')].some(el => el.textContent === 'Lina at the lake')`), 4000))
  await key(27)

  // A frame on the glass.
  await type('a picture frame\n'); await shows(/not kept yet/); await sleep(1200); await key('y'.codePointAt(0))
  check('the frame shows the photo', await until(async () => await vivid() > 5000, 6000), String(await vivid()))
  await shot('frame-computer')
  await type('show the photo of lina\n')
  check('it is found by its name', !!await shows(/Who or what is it|Lina at the lake/) && await until(async () => await vivid() > 20000, 4000))
  await type('delete this photo\n')
  check('it can be deleted', !!await shows(/Deleted\. For 7 days/) && await until(async () => await vivid() < 500, 4000), (await vivid()) + '\n' + brief(await text()))
  check('its bytes wait for undo', (await kept()).length === 1)
  await type('undo\n')
  check('undo brings it back, picture and all', await until(async () => await vivid() > 5000, 6000), String(await vivid()))

  // On a page, and on paper.
  await type('show my photos\n'); await shows(/on a page/)
  const where = (await text()).split('\n'); const row = where.findIndex(l => /on a page/.test(l)), col = [...where[row].slice(0, where[row].search(/on a page/))].length
  const box = await js(`(r => [r.x, r.y, r.width, r.height])(document.querySelector('canvas').getBoundingClientRect())`)
  const at = { x: box[0] + (col + 2) * box[2] / [...where[0]].length, y: box[1] + (row + 0.5) * box[3] / (where.length - 1) }
  for (const t of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type: t, ...at, button: 'left', clickCount: 1 })
  check('the photo stands on a page', await until(async () => /Lina at the lake/.test(await text()) && await vivid() > 5000, 5000), brief(await text()))
  await type('By the water, in May.'); await shot('page-computer')
  await key(27); await sleep(700); await type('print lina at the lake\n')
  const sheet = await until(() => js(`document.querySelector('iframe[title=Sheet]')?.srcdoc ?? ''`), 6000)
  check('the sheet prints the real photo, named', /<figure><img data-photo="[0-9a-f]{12}" src="data:image\/jpeg;base64,\/9j\//.test(sheet) && sheet.includes('Lina at the lake'), String(sheet).slice(0, 300))
  await sleep(600)

  // Sound.
  await type('add music\n')
  check('the chooser opens for sound, for many files', await choose([`${dir}/not-a-sound.wav`], true))
  check('a file that is no sound is not kept', !!await shows(/can't read that file/) && (await kept()).length === 1)
  await type('add music\n'); await choose([`${dir}/Morning Song.wav`, `${dir}/Evening Song.wav`])
  check('two songs are in Heme, called by their names', !!await shows(/“(Morning|Evening) Song” is in Heme now/, 10000) && await until(async () => (await kept()).length === 3, 5000), brief(await text()))
  await type('play my music\n')
  check('it plays', !!await shows(/Playing “Morning Song”/) && await until(() => js('heme.tune().at === 0 && !heme.tune().paused && heme.tune().time > 0.2'), 6000), JSON.stringify(await js('heme.tune()')))
  check('the system is told what plays', await js(`navigator.mediaSession.metadata?.title === 'Morning Song' && navigator.mediaSession.playbackState === 'playing'`))
  await type('pause\n')
  check('pause stops it where it is', await until(() => js('heme.tune().paused'), 3000))
  await type('louder\n')
  check('louder is louder', await until(() => js('Math.abs(heme.tune().volume - 0.85) < 0.01'), 3000), JSON.stringify(await js('heme.tune()')))
  await type('a music player\n'); await shows(/not kept yet/); await sleep(1200); await key('y'.codePointAt(0)); await sleep(800)
  check('the player lists the songs', !!await shows(/Morning Song/) && !!await shows(/Evening Song/), brief(await text()))
  await type('next\n')
  check('next is the next one', await until(() => js('heme.tune().at === 1 && !heme.tune().paused'), 4000), JSON.stringify(await js('heme.tune()')))
  await sleep(600); await shot('player-computer')
  check('the list ends by itself, and then nothing plays', await until(() => js('heme.tune().at === -1 && heme.tune().paused'), 8000), JSON.stringify(await js('heme.tune()')))
  await type('play my music\n'); await type('stop in 20 minutes\n')
  check('a time to stop is said back', !!await shows(/stops by itself in 20 minutes/), brief(await text()))
  await type('stop the music\n')

  // The same on a phone and a watch, and in Arabic.
  await view('phone'); await type('show my photos\n'); await shot('viewer-phone'); await key(27)
  // Both stand on the glass already, so asking for one leads to it.
  await type('a picture frame\n'); await sleep(800); await shot('frame-phone')
  await type('a music player\n'); await sleep(800); await shot('player-phone')
  await view('watch'); await sleep(600); await shot('player-watch')
  await type('a picture frame\n'); await sleep(800); await shot('frame-watch')
  check('on a phone and a watch nothing is asked twice', !/not kept yet/i.test(await text()), brief(await text()))
  // A thing keeps the language it was made in, so for Arabic both are made anew.
  await view('phone'); await type('delete the player\n'); await sleep(500); console.log('NOTE', brief(await text()))
  await type('delete the picture frame\n'); await sleep(500); console.log('NOTE', brief(await text()))
  await type('بالعربية\n'); await sleep(800)
  await type('مشغل الموسيقى\n'); await sleep(1200); await key('y'.codePointAt(0)); await sleep(800); await shot('player-arabic')
  await type('إطار صور\n'); await sleep(1200); await key('y'.codePointAt(0)); await sleep(800); await shot('frame-arabic')
  await type('صوري\n'); await sleep(800); await shot('viewer-arabic')
  check('no error in the page', errors.length === 0, errors.join('\n'))
} catch (err) { console.log('FAIL', err); bad++ }
console.log(bad ? `${bad} failed` : 'all ok')
fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); process.exit(bad ? 1 : 0)
