// The website as somebody finds it: `node tools/site_test.mjs [SITE]` serves out/site under /heme/, as GitHub does, and
// opens it in headless Chrome. Every address in it leads somewhere, nothing is wider than the screen, Heme starts in the
// phone of the page and at /try/, a widget of the gallery opens there and is kept with one press, and Heme says in plain words where devices meet. Pictures go to out/shots/site/.
import fs from 'fs'
import http from 'http'
import path from 'path'
import { execFileSync } from 'child_process'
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
const catalogue = JSON.parse(execFileSync('python3', [`${root}/site/gallery.py`], { encoding: 'utf8' }))
for (const [l, where] of LANGS.flatMap(l => [[l, ''], [l, 'gallery/']])) {
  const text = fs.readFileSync(`${site}/${page(l)}${where}index.html`, 'utf8'), base = 'http://x/heme/' + page(l) + where
  const lost = [...text.matchAll(/(?:href|src)="([^"]+)"/g)].map(m => m[1]).filter(a => !/^(https:|#)/.test(a) && !at(new URL(a, base).href))
  check(`${l} ${where}: every address on the page is there`, !lost.length, lost.join(' '))
  const away = [...text.matchAll(/href="https:\/\/github\.com\/Tarekkharsa\/heme\/blob\/main\/([^"#]+)/g)].map(m => m[1]).filter(f => !fs.existsSync(`${root}/${f}`))
  check(`${l} ${where}: every document it names is in the repository`, !away.length, away.join(' '))
  if (where) check(`${l} ${where}: every widget has its link and its source`, catalogue.every(n => text.includes(`try/#add-${n}"`) && text.includes(`<code>widget ${n}\n`)))
}
setTimeout(() => { console.log('FAIL it took longer than three minutes'); process.exit(1) }, 180000).unref()
const LOADED = `document.readyState === 'complete'`
const b = await browser(`${root}/out/log/site-chrome`)
if (b) {
  fs.mkdirSync(shots, { recursive: true })
  // A browser for each language, all at once: a page that isn't in front of its browser never draws its pictures.
  const looks = LANGS.map(async l => { const own = await browser(`${root}/out/log/site-chrome-${l}`); for (const [name, w, h, mobile] of [['wide', 1360, 850, false], ['phone', 390, 800, true], ['gallery-wide', 1360, 850, false], ['gallery-phone', 390, 800, true]]) {
    const p = await own.open(here + page(l) + (name.startsWith('gallery') ? 'gallery/' : ''), w, h, mobile, LOADED)
    await p.wait(300)
    check(`${l} ${name}: nothing is wider than the screen`, await p.js('document.documentElement.scrollWidth <= innerWidth'), await p.js('document.documentElement.scrollWidth + " " + innerWidth'))
    await p.js(`document.querySelectorAll('img').forEach(i => i.loading = 'eager'); Promise.all([...document.images].map(i => i.decode()))`)
    check(`${l} ${name}: every picture can be seen`, await p.js('[...document.images].every(i => i.naturalWidth > 0)'))
    const written = l === 'en' && name === 'phone'
    await p.wait(written ? 6000 : 100)
    await p.shot(`${shots}/${l}-${name}.png`, true)
    if (written) check(`the wish is there when the sentence is written`, await p.js(`document.querySelector('#stage img.on') === document.querySelector('#stage img:last-child')`))
  } b.errors.push(...own.errors); own.close() })
  // The gallery first, in a browser that has never seen Heme: a press shows the widget running, and a second one keeps it.
  looks.push((async () => {
    const own = await browser(`${root}/out/log/site-chrome-gallery`), g = await own.open(here + 'gallery/', 1360, 850, false, LOADED), f = `document.querySelector('dialog iframe')?.contentWindow`
    const until = async (x, ms = 20000) => { for (let t = 0; t < ms; t += 200) { if (await g.js(x)) return true; await g.wait(200) } return false }
    const words = `(${f}?.document.getElementById('words')?.textContent ?? '')`, click = n => g.js(`document.querySelector('#${n} .key.loud').click()`)
    const press = w => g.js(`(() => { const x = [...${f}.document.querySelectorAll('#words button')].find(x => x.textContent.trim() === ${JSON.stringify(w)}); x?.click(); return !!x })()`)
    await click('dice')
    check('a widget of the gallery opens in the phone, and waits for a yes', await until(`/roll/.test(${words}) && /It is yours when you keep it/.test(${words})`), await g.js(words))
    await g.shot(`${shots}/gallery-look.png`)
    await g.js(`document.getElementById('close').click()`); await click('clock')
    check('the next one takes its place, and no page is loaded for it', await until(`/Tuesday|day/.test(${words}) && !/roll/.test(${words})`), await g.js(words))
    check('one press keeps it', await press('keep') && await until(`/Kept|undo/.test(${words})`), await g.js(words))
    check('the link is not left in the address', await g.js(`!${f}.location.hash`))
    await g.js(`document.getElementById('whole').click()`); await g.wait(500)
    check('and it is there on the whole screen', await until(`location.pathname.endsWith('/try/') && running && /clock/i.test(document.getElementById('words').textContent)`))
    b.errors.push(...own.errors); own.close()
  })())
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
  await Promise.all(looks)
  server.closeAllConnections(); await new Promise(r => server.close(r))
  await p.js(`setTimeout(() => location.reload(), 50)`); await p.wait(1500)
  check('and opens then, with what was made', await until(`running`) && await until(`/clock/i.test(document.getElementById('words').textContent)`))
  check('no page threw anything', !b.errors.length, b.errors.join('\n'))
  b.close()
}
server.close()
process.exit(bad ? 1 : 0)
