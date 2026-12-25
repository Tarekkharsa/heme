// Heme's page in Firefox and in WebKit, Safari's engine, beside Chromium: `node tools/engines_test.mjs` after tools/build-all.sh.
// The engines are Playwright's builds, without a window, in a container of their own (tools/engines_test.Dockerfile) with no
// network: nothing is installed on this computer or into the repository. Without docker or that image the test says so and is
// skipped. Pictures and what a screen reader finds go to out/shots/engines/. ONLY=firefox (or webkit, chromium) tries one engine.
import fs from 'fs'
import path from 'path'
import zlib from 'zlib'
import { spawn, spawnSync } from 'child_process'

const root = path.resolve(import.meta.dirname, '..'), shots = `${root}/out/shots/engines`
const BASE = 'mcr.microsoft.com/playwright:v1.65.2-noble', IMAGE = 'heme-engines', DRIVER = '/opt/engines/node_modules/playwright-core/index.mjs'

if (!fs.existsSync(DRIVER)) {
  // Out here: start the container, run this file inside it, and take only that container away again.
  const skip = why => { console.log(`skipped: ${why}`); process.exit(0) }
  const docker = (...a) => spawnSync('docker', a, { stdio: 'ignore' }).status === 0
  if (!docker('version')) skip('there is no docker here')
  if (!docker('image', 'inspect', IMAGE)) {
    if (!docker('image', 'inspect', BASE)) skip(`the image ${BASE} isn't here (docker pull ${BASE})`)
    console.log(`making the image ${IMAGE} (once)`)
    const made = spawnSync('docker', ['build', '-q', '-t', IMAGE, '-'], { input: fs.readFileSync(`${root}/tools/engines_test.Dockerfile`), stdio: ['pipe', 'ignore', 'inherit'] })
    if (made.status !== 0) skip(`the image ${IMAGE} could not be made`)
  }
  for (const f of ['heme.html', 'heme.wasm', 'heme-hub']) if (!fs.existsSync(`${root}/out/${f}`)) { console.log(`FAIL out/${f} is missing: run tools/build-all.sh`); process.exit(1) }
  fs.mkdirSync(shots, { recursive: true })
  const name = `heme-engines-${process.pid}`, gone = () => spawnSync('docker', ['rm', '-f', name], { stdio: 'ignore' })
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { gone(); process.exit(130) })
  // heme.test is this container, but the engines don't know: like a hub at home, it is plain http from a stranger.
  const run = spawn('docker', ['run', '--rm', '--init', '--name', name, '--network', 'none', '--add-host', 'heme.test:127.0.0.1', '--shm-size', '1g',
    '-u', `${process.getuid()}:${process.getgid()}`, '-e', 'HOME=/tmp', '-e', `ONLY=${process.env.ONLY ?? ''}`,
    '-v', `${root}:${root}:ro`, '-v', `${shots}:${shots}`, '-w', root, IMAGE, 'node', 'tools/engines_test.mjs'], { stdio: 'inherit' })
  run.on('exit', code => { gone(); process.exit(code ?? 1) })
} else await inside()

async function inside() {
  const pw = await import(DRIVER), { boot } = await import('./probe.mjs')
  const sleep = t => new Promise(r => setTimeout(r, t))
  const until = async (f, t = 8000) => { const end = Date.now() + t; for (;;) { const r = await f().catch(() => null); if (r || Date.now() > end) return r; await sleep(50) } }
  let bad = 0; const table = {}
  const check = (engine, n, ok, more = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${engine}: ${n}`, ok ? '' : String(more).slice(0, 1500)); if (!ok) bad++; (table[n] ??= {})[engine] = ok ? 'yes' : 'NO' }
  const note = (engine, n, v) => { console.log(`     ${engine}: ${n}: ${v}`); (table[n] ??= {})[engine] = String(v) }
  const want = BigInt.asUintN(64, (await boot(80, 24)).e.heme_selftest()).toString(16)

  // The real hub, with its copies for cards in this container's own folder.
  const hub = spawn(`${root}/out/heme-hub`, ['--port', '0', '--page', `${root}/out/heme.html`, '--copies', '/tmp/copies', '--letters', 'none'], { stdio: ['ignore', 'pipe', 'inherit'] })
  process.on('exit', () => hub.kill())
  const port = await new Promise(r => { let s = ''; hub.stdout.on('data', d => { s += d; const m = /127\.0\.0\.1:(\d+)/.exec(s); if (m) r(m[1]) }) })
  const here = `http://127.0.0.1:${port}/`, home = `http://heme.test:${port}/`, file = `file://${root}/out/heme.html`

  // What each engine is, at the size of a computer and of a phone. Phones say what they are, as a real one does.
  const UA = {
    chromium: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36',
    firefox: 'Mozilla/5.0 (Android 15; Mobile; rv:159.0) Gecko/159.0 Firefox/159.0',
    webkit: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Mobile/15E148 Safari/604.1',
  }
  const SIZES = {
    computer: () => ({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }),
    sharp: () => ({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 }),
    phone: e => ({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: e !== 'firefox', userAgent: UA[e] }),
  }
  const engines = ['chromium', 'firefox', 'webkit'].filter(e => !process.env.ONLY || process.env.ONLY.split(',').includes(e))
  const browsers = {}
  const browser = async e => browsers[e] ??= await pw[e].launch({ // Firefox asks the person whether a page may keep its things for good; here the answer is no.
    firefox: { firefoxUserPrefs: { 'media.navigator.streams.fake': true, 'media.navigator.permission.disabled': true, 'dom.storageManager.prompt.testing': true, 'dom.storageManager.prompt.testing.allow': false } },
    chromium: { channel: 'chromium', args: ['--use-fake-device-for-media-stream', '--disable-gpu', '--renderer-process-limit=2'] } }[e]) // Chromium's old headless shell, the default, crashes on a page this large

  /// A browser profile of its own, as a private window is: nothing of another one is in it.
  async function open(e, size, address, more = {}) {
    const ctx = await (await browser(e)).newContext({ ...SIZES[size](e), ...more }), page = await ctx.newPage(), errors = []
    page.on('pageerror', err => errors.push(err.message))
    if (more.script) await ctx.addInitScript(more.script)
    const p = {
      e, ctx, page, errors,
      js: (f, a) => page.evaluate(f, a),
      text: async () => (await page.evaluate(() => window.heme?.text?.() ?? '').catch(() => '')) ?? '',
      kept: async () => new TextDecoder().decode(Uint8Array.from((await page.evaluate(() => window.heme?.kept?.()).catch(() => '')) ?? '', c => c.charCodeAt(0))),
      shows: (re, t) => until(async () => re.exec(await p.text()), t),
      keeps: (s, t) => until(async () => (await p.kept()).includes(s), t),
      notice: () => page.evaluate(() => document.getElementById('notice').hidden ? '' : document.getElementById('notice').innerText),
      /// Words as the kernel takes them, without the engine's keyboard: for what isn't about typing.
      say: async s => { await page.evaluate(s => { for (const c of s) heme.key(c === '\n' ? 13 : c.codePointAt(0)) }, s); await sleep(300) },
      shot: async n => page.screenshot({ path: `${shots}/${e}-${n}.png` }),
      go: async to => { await page.goto(to, { timeout: 90000 }); await until(() => page.evaluate(() => !!window.heme && heme.text().length > 0)); await sleep(300) },
      where: async re => { // where some words are, in points of the page
        const all = (await p.text()).split('\n'), lines = all.slice(0, -1), y = lines.findIndex(l => re.test(l)); if (y < 0) return null
        const x = [...lines[y].slice(0, lines[y].search(re))].length, b = await page.locator('canvas').boundingBox()
        return [b.x + (x + 1.5) * b.width / [...lines[0]].length, b.y + (y + 0.5) * b.height / lines.length]
      },
      close: () => ctx.close(),
    }
    if (address) await p.go(address)
    return p
  }

  /// A PNG of the engine's own screenshot, as pixels: what the person sees, after the engine scaled and coloured it.
  function png(b) {
    let at = 8, w = 0, h = 0, data = []
    while (at < b.length) { const n = b.readUInt32BE(at), kind = b.toString('latin1', at + 4, at + 8), d = b.subarray(at + 8, at + 8 + n); if (kind === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); if (d[8] !== 8 || ![2, 6].includes(d[9])) throw Error('an unusual PNG') } if (kind === 'IDAT') data.push(d); at += 12 + n }
    const ch = b[25] === 6 ? 4 : 3, raw = zlib.inflateSync(Buffer.concat(data)), stride = w * ch, out = Buffer.alloc(w * h * 4)
    let prev = Buffer.alloc(stride)
    for (let y = 0; y < h; y++) {
      const f = raw[y * (stride + 1)], line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)))
      for (let i = 0; i < stride; i++) {
        const a = i >= ch ? line[i - ch] : 0, up = prev[i], c = i >= ch ? prev[i - ch] : 0
        const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c)
        line[i] = (line[i] + [0, a, up, (a + up) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? up : c][f]) & 255
      }
      for (let x = 0; x < w; x++) for (let k = 0; k < 4; k++) out[(y * w + x) * 4 + k] = k < ch ? line[x * ch + k] : 255
      prev = line
    }
    return { w, h, px: out }
  }
  /// How much of the screen is not exactly what the kernel drew: blur from scaling, or colours the engine changed.
  async function sharp(p) {
    const look = () => p.page.evaluate(() => { // every third pixel each way, as base64
      const c = document.getElementById('c'), r = c.getBoundingClientRect(), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, out = []
      for (let y = 0; y < c.height; y += 3) for (let x = 0; x < c.width; x += 3) { const i = (y * c.width + x) * 4; out.push(d[i], d[i + 1], d[i + 2]) }
      let s = ''; for (let i = 0; i < out.length; i += 30000) s += String.fromCharCode(...out.slice(i, i + 30000))
      return { x: r.x, y: r.y, w: c.width, h: c.height, css: r.width, dpr: devicePixelRatio, px: btoa(s) }
    })
    // What moves (the turning cell, the clock) is left out: only pixels that were the same before and after the screenshot count.
    const got = await look(), s = png(await p.page.screenshot({ scale: 'device', animations: 'disabled' })), after = Buffer.from((await look()).px, 'base64')
    const x0 = Math.round(got.x * got.dpr), y0 = Math.round(got.y * got.dpr), px = Buffer.from(got.px, 'base64')
    let off = 0, n = 0, i = -3
    for (let y = 0; y < got.h; y += 3) for (let x = 0; x < got.w; x += 3) {
      i += 3; const j = ((y0 + y) * s.w + x0 + x) * 4
      if (px[i] !== after[i] || px[i + 1] !== after[i + 1] || px[i + 2] !== after[i + 2]) continue
      n++; if (Math.abs(px[i] - s.px[j]) + Math.abs(px[i + 1] - s.px[j + 1]) + Math.abs(px[i + 2] - s.px[j + 2]) > 12) off++
    }
    return { share: off / n, oneToOne: Math.abs(got.css * got.dpr - got.w) < 0.01, shot: [s.w, s.h], canvas: [got.w, got.h, got.dpr] }
  }
  /// CPU time of everything in this container but this test itself, over some seconds: what an idle Heme costs.
  const ticks = () => fs.readdirSync('/proc').filter(d => /^\d+$/.test(d) && +d !== process.pid).reduce((t, d) => { try { const f = fs.readFileSync(`/proc/${d}/stat`, 'utf8').split(') ')[1].split(' '); return t + +f[11] + +f[12] } catch { return t } }, 0)
  async function idle(seconds) { const a = ticks(), t = Date.now(); await sleep(seconds * 1000); return (ticks() - a) * 10 / (Date.now() - t) } // share of one processor

  try {
    // One engine at a time, closed afterwards: the container shares its memory with others, and an engine that crashed for want of it
    // gets two more goes.
    const twice = async (what, f) => { const was = bad; for (let go = 1; ; go++) try { return await f() } catch (err) { if (!/crashed|closed/i.test(err.message)) throw err; bad = was; console.log(`     ${what} crashed (${err.message.split('\n')[0]})${go < 3 ? ': once more' : ''}`); for (const [k, b] of Object.entries(browsers)) { await b.close().catch(() => {}); delete browsers[k] } if (go === 3) return check(what, 'runs to the end without the engine crashing', false, err.message) } }
    for (const e of engines) await twice(e, async () => {
      console.log(`--- ${e} ${(await browser(e)).version()}`)

      // A computer, from a file: the first start, keys, words that are composed, saving, starting again.
      const c = await open(e, 'computer', file, { script: `window.frames2 = 0; { const r = requestAnimationFrame; window.requestAnimationFrame = f => r(t => { frames2++; f(t) }) }` })
      check(e, 'starts from a file, with the same kernel', await c.js(() => heme.selftest()) === want && !(await c.notice()), await c.notice())
      await c.shot('first')
      await c.page.keyboard.type('\nwrite notes/keys.txt typed with keys\n')
      check(e, 'typing with keys', await c.keeps('typed with keys'), await c.text())
      await c.page.keyboard.type('write notes/more.txt café naïve مرحبا بكم\n')
      check(e, 'letters a keyboard composes, and Arabic', await c.keeps('café naïve مرحبا بكم'), await c.kept())
      // An input method and a dead key as the engines send them: the word changes in the page's own field until it is accepted.
      // Engines without a window have no input method, so these are the events a real one gives (Safari on a Mac: a dead key too).
      await c.say('write notes/ime.txt ')
      await c.js(() => {
        const t = document.getElementById('type'); t.focus()
        const fire = (kind, data, more = {}) => t.dispatchEvent(kind === 'key' ? new KeyboardEvent('keydown', { key: data, isComposing: true, bubbles: true, cancelable: true, ...more }) : kind === 'input' ? new InputEvent('beforeinput', { inputType: 'insertCompositionText', data, bubbles: true, cancelable: true }) : new CompositionEvent(kind, { data, bubbles: true }))
        fire('compositionstart', ''); for (const s of ['に', 'にほ', 'にほん']) { fire('key', 'Process'); fire('compositionupdate', s); fire('input', s) } fire('compositionend', '日本')
        fire('key', 'Dead', { isComposing: false }); fire('compositionstart', ''); fire('compositionupdate', '´'); fire('input', '´'); fire('key', 'e'); fire('compositionend', 'é')
      })
      await c.say('\n')
      check(e, 'an input method and a dead key give their word once', await c.keeps('日本é'), (await c.kept()).match(/ime\.txt.{0,40}/s)?.[0])
      await c.page.mouse.wheel(0, 300); await c.page.mouse.click(700, 450, { button: 'right' }); await sleep(200)
      check(e, 'the page itself never scrolls', await c.js(() => scrollY === 0 && document.documentElement.scrollWidth <= innerWidth))
      const sealed = await c.js(() => (localStorage.heme || '').startsWith('HEMESEAL1:'))
      await c.page.reload(); await until(() => c.page.evaluate(() => !!window.heme && heme.text().length > 0))
      check(e, 'saves, sealed, and remembers after starting again', sealed && await c.keeps('typed with keys'), sealed)
      // Started again with something to lose: at the next press the browser is asked to keep it, and if Safari won't, Heme says so.
      // The others only clear up when the disk is full, so there nobody is worried by it.
      await c.page.keyboard.press('Escape')
      const kept = await c.js(() => navigator.storage.persisted()), told = await c.shows(/seven days without a visit/, 4000)
      check(e, 'Safari, which may throw things away, says so, and no other', kept || !!told === (e === 'webkit'), await c.text())
      note(e, 'the browser keeps a page\'s things for good', kept ? 'yes' : told ? 'no: Heme says so' : 'no, and Heme said nothing')
      await c.page.goto('about:blank'); await c.page.goBack(); await until(() => c.page.evaluate(() => !!window.heme && heme.text().length > 0))
      check(e, 'the back button: away and back again, everything is there', !(await c.notice()) && await c.keeps('typed with keys'), await c.notice())
      await c.page.keyboard.press('Escape'); await sleep(1500)
      const f0 = await c.js(() => frames2), cpu = await idle(4), frames = (await c.js(() => frames2)) - f0
      note(e, 'processor on the first screen, whose cell turns', `${Math.round(cpu * 100)}% of one, ${frames} frames in 4 s`)
      await c.say('a clock\n'); await sleep(1500)
      const f1 = await c.js(() => frames2), still = await idle(4)
      note(e, 'processor with a clock that changes once a second', `${Math.round(still * 100)}% of one, ${(await c.js(() => frames2)) - f1} frames in 4 s`)
      const tree = await c.page.locator('#screen').ariaSnapshot()
      fs.writeFileSync(`${shots}/${e}-reader.txt`, tree + '\n')
      check(e, 'a screen reader finds the screen as text and buttons', /region "Heme"/.test(tree) && /button "take Clock away"/.test(tree) && /textbox "Say what you want, write here"/.test(tree), tree)
      await c.close()

      // Printing: the sheet the kernel makes, laid out by the engine for paper.
      const pr = await open(e, 'computer', file, { script: `window.printed = 0; window.print = () => { window.top.printed++ }` })
      await pr.say('a shopping list with milk and eggs\n'); await pr.shows(/It is kept/); await sleep(300)
      await pr.say('print my shopping list\n'); await pr.page.mouse.click(700, 450)
      const html = await until(() => pr.page.evaluate(() => document.querySelector('iframe[title=Sheet]')?.srcdoc))
      check(e, 'a sheet goes to the print dialog', !!html && await until(() => pr.js(() => window.printed > 0), 3000), html?.slice(0, 200))
      if (html) {
        const sheet = await (await (await browser(e)).newContext({ viewport: { width: 794, height: 1123 } })).newPage()
        await sheet.setContent(html); await sheet.emulateMedia({ media: 'print' })
        await sheet.screenshot({ path: `${shots}/${e}-sheet.png`, fullPage: true })
        if (e === 'chromium') await sheet.pdf({ path: `${shots}/${e}-sheet.pdf`, preferCSSPageSize: true })
        await sheet.context().close()
      }
      await pr.close()

      // Letters, colours and sharpness: the engine shows exactly the kernel's pixels, at two and three pixels to a point.
      for (const size of ['sharp', 'phone']) {
        const s = await open(e, size, here); await sleep(500)
        const r = await sharp(s)
        check(e, `sharp at ${size === 'sharp' ? 2 : 3} pixels to a point`, r.oneToOne && r.share < 0.01, JSON.stringify(r))
        if (size === 'sharp') await s.shot('computer-2x')
        await s.close()
      }

      // A phone with a finger: taps that lead to a shell, words from the phone's keyboard, a long press, the keyboard
      // making the screen smaller.
      const ph = await open(e, 'phone', here, { script: `window.went = []; window.open = at => { went.push(at); return null }` })
      await ph.js(() => { heme.leave = at => went.push(at) })
      check(e, 'starts on a phone, with nothing unpainted', await ph.js(() => { const c = document.getElementById('c'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 0; i < d.length; i += 4) if (!d[i] && !d[i + 1] && !d[i + 2]) return false; return true }))
      await ph.shot('phone')
      const tap = async re => { const at = await ph.where(re); if (at) await ph.page.touchscreen.tap(...at); await sleep(300); return !!at }
      check(e, 'a tap on the line to write in brings the keyboard', await tap(/What do you want/) && await ph.js(() => document.activeElement?.id === 'type'))
      await ph.page.keyboard.insertText('a timer for 10 minutes'); await ph.page.keyboard.press('Enter')
      check(e, 'words from a phone keyboard', await ph.shows(/Timer is running/), await ph.text()); await ph.shot('phone-typed')
      check(e, 'a tap on a button presses it', await tap(/^ *undo /) && await until(async () => !/─ Timer/.test(await ph.text())) && await tap(/a clock/) && await ph.shows(/─ Clock/), await ph.text())
      await tap(/\bdrop\b/); await tap(/What do you want|Say it/); await ph.page.keyboard.insertText('directions to Paris'); await ph.page.keyboard.press('Enter')
      const map = e === 'webkit' ? 'https://maps.apple.com/?q=Paris' : 'geo:0,0?q=Paris'
      check(e, 'a link opens the phone\'s own map', await until(() => ph.js(() => went.length)) && (await ph.js(() => went[0])) === map, JSON.stringify(await ph.js(() => went)) + ph.errors.join('\n') + await ph.text())
      const before = await ph.text(), at = await ph.where(/\S/)
      await ph.js(([x, y]) => { const c = document.getElementById('c'), o = { clientX: x, clientY: y, pointerId: 7, pointerType: 'touch', isPrimary: true, bubbles: true, button: 0 }; c.dispatchEvent(new PointerEvent('pointerdown', o)); setTimeout(() => c.dispatchEvent(new PointerEvent('pointerup', o)), 900) }, at); await sleep(1300)
      check(e, 'a long press is no menu of the engine', !ph.errors.length && before.length > 0, ph.errors.join('\n'))
      const rows = async () => (await ph.text()).split('\n').length
      const tall = await rows(); await ph.page.setViewportSize({ width: 390, height: 460 }); await sleep(500)
      check(e, 'a keyboard that makes the page smaller makes the screen smaller', await rows() < tall && await ph.js(() => document.getElementById('c').getBoundingClientRect().bottom <= innerHeight + 1), [tall, await rows()])
      await ph.shot('phone-keyboard')
      await ph.close()

      // Storage that is refused, as old private windows did, and storage that the engine threw away.
      const no = await open(e, 'computer', file, { script: `Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('refused', 'SecurityError') } })` })
      check(e, 'storage refused: it works and says that nothing is kept', await no.shows(/keeps nothing for this page/, 4000), await no.text())
      await no.shot('refused'); await no.close()
      const wiped = await open(e, 'computer', file)
      await wiped.say('\nwrite notes/x.txt kept a while\n'); await wiped.keeps('kept a while')
      await wiped.js(() => new Promise(r => { const q = indexedDB.deleteDatabase('heme'); q.onsuccess = q.onerror = q.onblocked = r }))
      await wiped.page.reload(); await sleep(800)
      check(e, 'its key thrown away: it says so and writes nothing', /locked/.test(await wiped.notice()), await wiped.notice())
      await wiped.close()

      // What the engine offers a page: the microphone through the page's own path, voices, and the rest by asking.
      const ab = await open(e, 'phone', here, e === 'firefox' ? {} : { permissions: ['microphone'] })
      const can = await ab.js(async () => {
        const out = {}
        try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }), a = new AudioContext(); await a.audioWorklet.addModule(URL.createObjectURL(new Blob(['registerProcessor("x", class extends AudioWorkletProcessor { process() { return true } })'], { type: 'text/javascript' }))); new AudioWorkletNode(a, 'x'); s.getTracks().forEach(t => t.stop()); a.close(); out.microphone = 'yes' } catch (err) { out.microphone = err.name }
        out.voices = (speechSynthesis?.getVoices() || []).filter(v => v.localService).length
        out.ears = !!window.SpeechRecognition ? 'yes' : window.webkitSpeechRecognition ? 'prefixed only' : 'no'
        out.notices = typeof Notification === 'function' ? 'yes' : 'no'
        out.share = !!navigator.share; out.copy = !!navigator.clipboard?.writeText; out.vibrate = !!navigator.vibrate; out.fullscreen = !!document.fullscreenEnabled
        out.persist = navigator.storage?.persisted ? await navigator.storage.persisted() : 'no'
        out.camera = !!navigator.mediaDevices?.getUserMedia; out.barcode = 'BarcodeDetector' in window
        return out
      })
      for (const [k, v] of Object.entries(can)) note(e, `on a phone: ${k}`, v)
      await ab.close()
      await (await browser(e)).close(); delete browsers[e]
    })


    // A circle through the hub: Chromium starts it, Firefox and WebKit join from its link, and what one writes reaches the others.
    if (engines.length > 1) await twice('the circle', async () => {
      const all = {}
      all.chromium = await open('chromium', 'computer', here)
      await all.chromium.say('\nname desk\n'); await all.chromium.say('circle new\n')
      const link = (await all.chromium.shows(/http:\/\/127\.0\.0\.1:\d+\/#[\w-]+/, 10000))?.[0]
      check('chromium', 'starts a circle with a link', !!link, await all.chromium.text())
      for (const e of engines.filter(e => e !== 'chromium')) {
        all[e] = await open(e, 'phone', link)
        // The invitation alone lets nobody in: a person says yes, at the one device inside that asks.
        const inside = Object.entries(all).filter(([o]) => o !== e).map(([, p]) => p); let asks
        for (let t = 0; t < 40 && !asks; t++) for (const p of inside) if (!asks && await p.shows(/let this device in\?/, 300)) asks = p
        if (asks) { await sleep(900); await asks.say('y') }
        // A phone's first line has room for one name: with three inside it may be another one, and "+1" is the rest.
        check(e, 'joins a circle from the link', await all[e].shows(/● desk|\+1 ● /, 15000), await all[e].text())
      }
      await sleep(2000)
      for (const [e, p] of Object.entries(all)) await p.say(`\nwrite notes/from-${e}.txt written in ${e}\n`)
      for (const [e, p] of Object.entries(all)) for (const other of Object.keys(all).filter(o => o !== e)) {
        check(e, `gets what ${other} wrote`, await p.keeps(`written in ${other}`, 20000), (await p.kept()).match(/notes\/from[^\n]*/g))
      }
      for (const [e, p] of Object.entries(all)) await p.shot('circle')

      // The card: a copy at the hub, the profile thrown away, and everything back in a new one from the card's address.
      for (const e of engines.filter(e => e !== 'chromium')) {
        const a = all[e]
        await a.say('\x1b\x1bmake me a card\n'); await a.shows(/Keep a copy of your things\?/, 10000); await a.say('y')
        const letters = (await a.shows(/Your card/, 15000)) && ((await a.text()).match(/(?<![0-9A-Z])[0-9A-HJKMNP-TV-Z]{8}(?![0-9A-Z])/g) ?? [])
        check(e, 'makes a card', letters?.length === 8, await a.text()); await sleep(1200); await a.shot('card')
        await a.close(); delete all[e]
        if (letters?.length !== 8) continue
        const b = await open(e, 'phone', `${here}#card-${letters.join('')}`)
        await b.shows(/Put these things here\?/, 15000); await b.say('y')
        check(e, 'a new profile gets everything back from the card', await b.shows(/Your things are here/, 15000) && await b.keeps(`written in ${e}`), await b.text())
        await b.shot('card-back'); await b.close()
      }
      for (const p of Object.values(all)) await p.close()
    })
  } finally { for (const b of Object.values(browsers)) await b.close().catch(() => {}); hub.kill() }

  // The table for the report: one row a thing, one column an engine.
  const lines = [`| | ${engines.join(' | ')} |`, `|---|${engines.map(() => '---').join('|')}|`, ...Object.entries(table).map(([n, r]) => `| ${n} | ${engines.map(e => r[e] ?? '').join(' | ')} |`)]
  fs.writeFileSync(`${shots}/table.md`, lines.join('\n') + '\n')
  console.log(lines.join('\n'))
  console.log('failed:', bad); process.exit(bad ? 1 : 0)
}
