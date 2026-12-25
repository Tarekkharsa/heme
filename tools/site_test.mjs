// The website as somebody finds it: `node tools/site_test.mjs [SITE]` serves out/site under /heme/, as GitHub does, and
// opens it in headless Chrome. Every address in it leads somewhere, nothing is wider than the screen, Heme starts in the
// phone of the page and at /try/, and says in plain words where devices meet. Pictures go to out/shots/site/.
import fs from 'fs'
import http from 'http'
import path from 'path'
import { browser } from './page.mjs'
const root = path.resolve(import.meta.dirname, '..'), site = path.resolve(process.argv[2] ?? `${root}/out/site`), shots = `${root}/out/shots/site`
let bad = 0
const check = (what, ok, more = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : ' ' + more}`); if (!ok) bad++ }
const KIND = { html: 'text/html; charset=utf-8', css: 'text/css', png: 'image/png', woff2: 'font/woff2', txt: 'text/plain; charset=utf-8', sh: 'text/plain', js: 'text/javascript', webmanifest: 'application/manifest+json' }
const at = url => { let f = decodeURIComponent(new URL(url, 'http://x').pathname); if (!f.startsWith('/heme/')) return null; f = site + '/' + f.slice(6); if (f.endsWith('/')) f += 'index.html'; return fs.existsSync(f) && fs.statSync(f).isFile() ? f : null }
const server = http.createServer((q, r) => { const f = at(q.url); r.writeHead(f ? 200 : 404, { 'content-type': f ? KIND[f.split('.').pop()] ?? 'application/octet-stream' : 'text/plain' }); r.end(f ? fs.readFileSync(f) : 'not here') })
await new Promise(r => server.listen(0, '127.0.0.1', r))
const here = `http://127.0.0.1:${server.address().port}/heme/`

const LANGS = ['en', 'ar', 'de', 'fr', 'es'], page = l => l === 'en' ? '' : l + '/'
for (const l of LANGS) {
  const text = fs.readFileSync(`${site}/${page(l)}index.html`, 'utf8'), base = 'http://x/heme/' + page(l)
  const lost = [...text.matchAll(/(?:href|src)="([^"]+)"/g)].map(m => m[1]).filter(a => !/^(https:|#)/.test(a) && !at(new URL(a, base).href))
  check(`${l}: every address on the page is there`, !lost.length, lost.join(' '))
  const away = [...text.matchAll(/href="https:\/\/github\.com\/Tarekkharsa\/heme\/blob\/main\/([^"#]+)/g)].map(m => m[1]).filter(f => !fs.existsSync(`${root}/${f}`))
  check(`${l}: every document it names is in the repository`, !away.length, away.join(' '))
}
const LOADED = `document.readyState === 'complete'`
const b = await browser(`${root}/out/log/site-chrome`)
if (b) {
  fs.mkdirSync(shots, { recursive: true })
  for (const [l, name, w, h, mobile] of LANGS.flatMap(l => [[l, 'wide', 1360, 850, false], [l, 'phone', 390, 800, true]])) {
    const p = await b.open(here + page(l), w, h, mobile, LOADED)
    await p.wait(300)
    check(`${l} ${name}: nothing is wider than the screen`, await p.js('document.documentElement.scrollWidth <= innerWidth'), await p.js('document.documentElement.scrollWidth + " " + innerWidth'))
    await p.js(`document.querySelectorAll('img').forEach(i => i.loading = 'eager'); Promise.all([...document.images].map(i => i.decode()))`)
    check(`${l} ${name}: every picture can be seen`, await p.js('[...document.images].every(i => i.naturalWidth > 0)'))
    const written = l === 'en' && name === 'phone'
    await p.wait(written ? 6000 : 100)
    await p.shot(`${shots}/${l}-${name}.png`, true)
    if (written) check(`the wish is there when the sentence is written`, await p.js(`document.querySelector('#stage img.on') === document.querySelector('#stage img:last-child')`))
  }
  const p = await b.open(here, 1360, 850, false, LOADED); await p.wait(500)
  await p.js(`document.getElementById('try').click()`)
  const f = `document.querySelector('#stage iframe')?.contentWindow`
  const until = async (x, ms = 20000) => { for (let t = 0; t < ms; t += 200) { if (await p.js(x)) return true; await p.wait(200) } return false }
  check('Heme starts in the phone of the page', await until(`!!${f}?.eval('running') && !${f}.document.getElementById('coming')`))
  await p.wait(1500); await p.keys('a clock\n'); await p.wait(2500)
  check('and hears what is typed there at once', /clock/i.test(await p.js(`${f}.document.getElementById('words').textContent`)))
  await p.shot(`${shots}/try.png`)
  // The same button again: Heme on the whole screen, with what was made in the phone.
  await p.js(`document.getElementById('try').click()`)
  check('it opens on the whole screen', await until(`location.pathname.endsWith('/try/') && running`))
  await p.wait(1500); await p.keys('add a device\n'); await p.wait(2500)
  const said = await p.js(`document.getElementById('words').textContent`)
  check('without a hub it says where devices meet, and names no command', /computer at home/.test(said) && /stays on this device/.test(said) && !/HOST|circle new/.test(said), said)
  await p.shot(`${shots}/try-whole.png`)
  // Once it was open, it opens again without a network, with everything in it.
  check('it is kept for a time without a network', await until(`!!navigator.serviceWorker.controller`) && await p.js(`caches.open('heme-page').then(c => c.match('./')).then(r => r.text()).then(t => t.length > 1e6)`))
  server.closeAllConnections(); await new Promise(r => server.close(r))
  await p.js(`setTimeout(() => location.reload(), 50)`); await p.wait(1500)
  check('and opens then, with what was made', await until(`running`) && await until(`/clock/i.test(document.getElementById('words').textContent)`))
  check('no page threw anything', !b.errors.length, b.errors.join('\n'))
  b.close()
}
server.close()
process.exit(bad ? 1 : 0)
