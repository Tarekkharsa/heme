// A widget from one person to another by a link: `node tools/gift_test.mjs` in headless Chrome with out/heme.html. Tom
// changes his list and gives a copy of it, Anna opens the link in a browser of her own, and later pastes another.
import fs from 'fs'
import http from 'http'
import path from 'path'
import { browser } from './page.mjs'
const root = path.resolve(import.meta.dirname, '..'), page = fs.readFileSync(`${root}/out/heme.html`)
let bad = 0
const check = (what, ok, more = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : ' ' + more}`); if (!ok) bad++ }
const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(page) })
await new Promise(r => server.listen(0, '127.0.0.1', r))
const here = `http://127.0.0.1:${server.address().port}/`
const start = async (name, at = here) => {
  const dir = `${root}/out/log/gift-${name}`; fs.rmSync(dir, { recursive: true, force: true })
  const b = await browser(dir); if (!b) { console.log('no google-chrome here'); process.exit(0) }
  const p = await b.open(at, 1100, 800, false, 'typeof running !== "undefined" && running')
  p.words = () => p.js(`document.getElementById('words').textContent`)
  p.until = async (re, ms = 8000) => { for (let t = 0; t < ms; t += 100) { if (re.test(await p.words())) return true; await p.wait(100) } return false }
  p.b = b; await p.wait(800); return p
}
const tom = await start('tom')
await tom.js(`navigator.clipboard.writeText = async t => { window.given = t }`)
await tom.say('shopping list with aspirin and milk'); await tom.until(/aspirin/)
await tom.say('make it blue'); await tom.wait(1500)
await tom.say('give a copy of my shopping list')
check('Tom is told what goes along', await tom.until(/copy of/i), await tom.words())
for (let k = 0; k < 2 && !await tom.js('window.given'); k++) { await tom.press('button', 'make the link') || await tom.press('button', 'y make the link'); await tom.press('button', 'copy it') || await tom.press('button', 'y copy it') }
const link = await tom.js('window.given') ?? ''
check('and has the link', /^https:\/\/tarekkharsa\.github\.io\/heme\/try\/#add[.-]/.test(link), link + ' | ' + await tom.words())
check('which holds nothing he wrote', !/aspirin/i.test(Buffer.from(link.split('#add.')[1] ?? '', 'base64url').toString('latin1')))
const anna = await start('anna', here + link.slice(link.indexOf('#')))
check('Anna sees it run, by somebody else, not kept yet', await anna.until(/Somebody else made this/) && /not kept yet/i.test(await anna.words()), await anna.words())
check('and empty', !/aspirin/.test(await anna.words()))
check('the link is gone from her address', await anna.js('!location.hash'))
await anna.press('button', 'keep'); await anna.wait(600); await anna.say('add bread')
check('kept, it is hers to fill', await anna.until(/bread/i), await anna.words())
check('and Tom sees nothing of it', !/bread/.test(await tom.words()))
// Pasted into the line, as from a message.
await anna.js(`(() => { const d = new DataTransfer(); d.setData('text/plain', 'https://tarekkharsa.github.io/heme/try/#add-dice'); (document.activeElement ?? document.body).dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })) })()`)
await anna.wait(500); await anna.key('Enter')
check('a pasted link opens too', await anna.until(/roll/), await anna.words())
await anna.js(`location.hash = '#add.AQIDBAUGBwg'`)
check('a broken one says so', await anna.until(/Part of this link/), await anna.words())
check('nothing was thrown', !tom.b.errors.length && !anna.b.errors.length, [...tom.b.errors, ...anna.b.errors].join('\n'))
tom.b.close(); anna.b.close(); server.close()
process.exit(bad ? 1 : 0)
