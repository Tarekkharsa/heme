// The page in a real browser, for tests that ask what a screen reader is given: headless Chrome over the DevTools
// protocol, with no packages. `browser(dir)` gives null when there is no google-chrome here.
import fs from 'fs'
import { spawn, execFileSync } from 'child_process'

export async function browser(dir) {
  try { execFileSync('google-chrome', ['--version'], { stdio: 'ignore' }) } catch { return null }
  fs.mkdirSync(dir, { recursive: true })
  const chrome = spawn('google-chrome', ['--headless=new', '--no-first-run', '--password-store=basic', '--remote-debugging-port=0', '--force-renderer-accessibility', `--user-data-dir=${dir}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
  process.on('exit', () => chrome.kill())
  const url = await new Promise(r => { let s = ''; chrome.stderr.on('data', d => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) r(m[0]) }) })
  const cdp = new WebSocket(url); await new Promise(r => cdp.onopen = r)
  let id = 0; const waiting = new Map(), errors = []
  cdp.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { waiting.get(d.id)(d); waiting.delete(d.id) } else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text) }
  const raw = (method, params = {}, sessionId) => new Promise(r => { waiting.set(++id, r); cdp.send(JSON.stringify({ id, method, params, sessionId })) })
  const sleep = t => new Promise(r => setTimeout(r, t))
  return {
    /// What a page threw: a page whose script fails shows nothing, and says so only here.
    errors,
    close() { chrome.kill() },
    /// A page of this size, as a phone when `mobile`. Its kernel is `heme` in the page; another page is there when `ready` is true.
    async open(address, width, height, mobile, ready = '!!window.heme') {
      const { result: { targetId } } = await raw('Target.createTarget', { url: 'about:blank' }), { result: { sessionId } } = await raw('Target.attachToTarget', { targetId, flatten: true })
      const send = (m, p) => raw(m, p, sessionId)
      const p = {
        wait: sleep,
        js: async x => (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true })).result?.result?.value,
        /// Keys as the browser gives them to the page, which wakes it as a person's do. A line end is Enter.
        keys: async s => { for (const c of s) { const [key, code] = c === '\n' ? ['Enter', 'Enter'] : [c, '']; await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, text: c === '\n' ? '\r' : c }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code }) } await sleep(500) },
        /// A key by its name: Escape, Tab, ArrowDown.
        key: async name => { await send('Input.dispatchKeyEvent', { type: 'keyDown', key: name, code: name }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: name, code: name }); await sleep(400) },
        /// A sentence, typed and sent.
        say: async s => { await p.keys(s + '\n'); await sleep(400) },
        /// A press on the thing a screen reader would press: the first one of this kind with these words.
        press: async (kind, words) => { const ok = await p.js(`(() => { const x = [...document.querySelectorAll('#words ' + ${JSON.stringify(kind)})].find(x => x.textContent === ${JSON.stringify(words)}); x?.click(); return !!x })()`); await sleep(700); return ok },
        shot: async (file, whole = false) => fs.writeFileSync(file, Buffer.from((await send('Page.captureScreenshot', { captureBeyondViewport: whole, ...(whole && { clip: { x: 0, y: 0, width, height: await p.js('document.documentElement.scrollHeight'), scale: 1 } }) })).result.data, 'base64')),
        /// What a screen reader is given: each thing that isn't left out, with what it is, what it is called and what it holds.
        tree: async () => {
          const { result } = await send('Accessibility.getFullAXTree')
          const prop = (n, k) => n.properties?.find(x => x.name === k)?.value?.value
          return (result?.nodes ?? []).filter(n => !n.ignored && !['none', 'generic', 'InlineTextBox', 'RootWebArea', 'LineBreak'].includes(n.role?.value))
            .map(n => ({ role: n.role?.value ?? '', name: n.name?.value ?? '', value: n.value?.value ?? '', checked: prop(n, 'checked'), focused: prop(n, 'focused') === true, multiline: prop(n, 'multiline') === true, live: prop(n, 'live') ?? '' }))
        },
      }
      await send('Page.enable'); await send('Runtime.enable'); await send('Accessibility.enable')
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile }); await send('Emulation.setTouchEmulationEnabled', { enabled: mobile })
      await send('Page.navigate', { url: address })
      for (let k = 0; k < 400 && !await p.js(ready); k++) await sleep(25)
      return p
    },
  }
}
