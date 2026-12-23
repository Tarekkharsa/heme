// Drives out/heme.html in Chrome over the DevTools protocol, with no packages.
import { boot } from './probe.mjs'
import { spawn } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
const root = path.resolve(import.meta.dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heme-web-'))
fs.mkdirSync(`${root}/out/shots`, { recursive: true })
const chrome = spawn('google-chrome', ['--headless=new', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${dir}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
const url = await new Promise(r => { let s = ''; chrome.stderr.on('data', d => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) r(m[0]) }) })
const ws = new WebSocket(url); await new Promise(r => ws.onopen = r)
let id = 0; const waiting = new Map(), errors = []
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { waiting.get(d.id)(d); waiting.delete(d.id) } else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description) }
const raw = (method, params = {}, sessionId) => new Promise(r => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params, sessionId })) })
const sleep = t => new Promise(r => setTimeout(r, t))
let bad = 0; const check = (n, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + n, more); if (!ok) bad++ }
const { result: { targetId } } = await raw('Target.createTarget', { url: 'about:blank' })
const { result: { sessionId } } = await raw('Target.attachToTarget', { targetId, flatten: true })
const send = (m, p) => raw(m, p, sessionId)
const js = async x => (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result.result.value
const shot = async n => fs.writeFileSync(`${root}/out/shots/web-${n}.png`, Buffer.from((await send('Page.captureScreenshot')).result.data, 'base64'))
const special = { '\n': ['Enter', 'Enter', 13] }
const type = async s => { for (const c of s) { const [key, code] = special[c] ?? [c, '']; await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, text: c === '\n' ? '\r' : c }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code }) } await sleep(150) }
const view = (width, height, deviceScaleFactor, mobile) => Promise.all([send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile }), send('Emulation.setTouchEmulationEnabled', { enabled: mobile })])
const kept = () => js(`atob(localStorage.heme || '')`)
await send('Page.enable'); await send('Runtime.enable'); await view(1440, 900, 1, false)
await send('Page.navigate', { url: `file://${root}/out/heme.html` }); await sleep(600)
const want = BigInt.asUintN(64, (await boot(80, 24)).e.heme_selftest()).toString(16)
check('same self-test hash', (await js('heme.selftest()')) === want, await js('heme.selftest()'))
await type('\nwrite notes/web.txt kept in the browser\nrun life\n'); await sleep(900); await shot('desk')
check('saves to the browser', (await kept()).includes('kept in the browser'))
await js(`heme.key(0x10023)`); await type('crash\n'); await sleep(200)
check('restarts a crashed kernel', (await js('heme.restarts')) === 1); await shot('crash')
await send('Page.reload'); await sleep(600)
check('remembers after a reload', (await kept()).includes('kept in the browser'))
await js(`heme.model = async p => p.includes('Contents you asked for') ? 'WRITE notes/x.txt | from a model\\nDONE' : 'READ notes/web.txt'; heme.reboot()`)
await js(`heme.key(0x10024)`); await type('summarize\n'); await sleep(300); await type('y'); await sleep(200)
check('a model works in the browser', (await kept()).includes('from a model')); await shot('model')
await view(390, 844, 3, true); await send('Page.reload'); await sleep(700)
const tap = async (x, y) => { await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(200) }
await tap(195, 300); await shot('phone-launcher')
const lit = await js(`(() => { const c = document.getElementById('c'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let black = 0; for (let i = 0; i < d.length; i += 4) if (!d[i] && !d[i + 1] && !d[i + 2]) black++; return black })()`)
check('no unpainted part of the screen', lit === 0, lit)
await tap(100, 313) // the first row, terminal
await send('Input.insertText', { text: 'ls' }); await js(`heme.key(13)`); await sleep(200); await shot('phone')
check('no page errors', errors.length === 0, errors.join('\n')); check('no sideways scroll on a phone', await js('document.documentElement.scrollWidth <= innerWidth'))
ws.close(); chrome.kill(); await sleep(300); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); console.log('failed:', bad); process.exit(bad ? 1 : 0)
