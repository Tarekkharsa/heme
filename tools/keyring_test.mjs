// The companion's half of the keys for services: a key goes to the one service it is for, over https, and nowhere else.
// The service is a pretend one on this computer with a certificate made for the test; the names of the internet are
// played too, so nothing leaves this computer. core/keyring_tests.blood tries the kernel's half.
// `node tools/keyring_test.mjs`
import { execFileSync, spawn } from 'child_process'
import fs from 'fs'
import https from 'https'
import net from 'net'
import os from 'os'
import path from 'path'

const root = path.resolve(import.meta.dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heme-keys-'))
let bad = 0; const check = (n, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + n); if (!ok) { bad++; console.log(String(more).slice(0, 2000)) } }
const home = `${dir}/home`; fs.mkdirSync(home, { mode: 0o700 })
const env = { PATH: process.env.PATH, HOME: home }
const run = (args, input = '') => new Promise(r => {
  const c = spawn(`${root}/companion/heme-companion`, args, { env }); let out = '', err = ''
  c.stdout.on('data', d => out += d); c.stderr.on('data', d => err += d); c.on('close', code => r({ code, out, err })); c.stdin.end(input)
})
const deed = (name, args = {}) => run(['do'], JSON.stringify({ id: 1, name, args }))
const KEY = 'sk-topsecret/0123+456789=', host = 'api.example.com'

// The keyring reads its folder when it is loaded, so the test's own folder is set first.
process.env.HOME = home; delete process.env.XDG_DATA_HOME; delete process.env.XDG_CONFIG_HOME
const keyring = await import(`${root}/companion/lib/keyring.js`)

let server, evil
try {
  // Off until the person turns it on.
  let r = await deed('service_keys')
  check('nothing is kept or asked before setup', r.code === 1 && /turned off/.test(r.out), r.out + r.err)
  r = await run(['setup', 'keys'], 'y\n')
  check('setup turns it on after a yes', /On\. In Heme/.test(r.out), r.out + r.err)
  r = await run(['offers'])
  check('no other device is ever offered these actions', !/service_/.test(r.out), r.out)

  // Keeping.
  for (const [bad, why] of [['localhost', 'a name at home'], ['127.0.0.1', 'an address'], ['api.example.com:8443', 'a port'], ['API.example.com', 'capitals'], ['a..b.com', 'an empty part']]) {
    r = await deed('service_key_keep', { host: bad, key: KEY }); check(`a key is not kept for ${why}`, r.code === 1 && !r.out.includes('topsecret'), r.out)
  }
  r = await deed('service_key_keep', { host, key: 'two words of it' })
  check('a key with spaces is refused, and not repeated', r.code === 1 && !r.out.includes('two words'), r.out)
  r = await deed('service_key_keep', { host, key: KEY })
  check('a key is kept, and only the service is named', r.code === 0 && r.out.trim() === host, r.out + r.err)
  const st = fs.statSync(keyring.keysFile)
  check('only the person can read the file', (st.mode & 0o777) === 0o600 && (fs.statSync(path.dirname(keyring.keysFile)).mode & 0o077) === 0, st.mode.toString(8))
  r = await deed('service_keys')
  check('the list has the service and not the key', r.out.trim() === host, r.out)

  // Which addresses are out on the internet.
  for (const a of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fc00::1', 'fd12::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:db8::1', '2001:0:1::1', 'ff02::1', 'fe80::1%eth0', 'x', ''])
    check(`${a || 'nothing'} is no address on the internet`, !keyring.isPublic(a))
  for (const a of ['93.184.215.14', '1.1.1.1', '2606:4700:4700::1111', '2a00:1450:4001:80b::200e']) check(`${a} is one`, keyring.isPublic(a))

  // The pretend service.
  const file = n => path.join(dir, n)
  execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '2', '-subj', `/CN=${host}`, '-addext', `subjectAltName=DNS:${host}`, '-keyout', file('key.pem'), '-out', file('cert.pem')], { stdio: 'ignore' })
  const cert = fs.readFileSync(file('cert.pem')), seen = []
  let evilSaw = 0
  evil = net.createServer(s => { evilSaw++; s.destroy() }).listen(0, '127.0.0.1')
  await new Promise(done => evil.once('listening', done))
  server = https.createServer({ key: fs.readFileSync(file('key.pem')), cert }, (q, a) => {
    seen.push({ url: q.url, method: q.method, headers: q.headers })
    if (q.url.startsWith('/away')) return a.writeHead(302, { location: `http://127.0.0.1:${evil.address().port}/` }).end()
    if (q.url.startsWith('/echo')) return a.end(JSON.stringify({ sent: q.headers.authorization, url: q.url, twice: Buffer.from(KEY).toString('base64') }))
    if (q.url.startsWith('/no')) return a.writeHead(401).end('bad key ' + q.headers.authorization)
    if (q.url.startsWith('/big')) return a.end('x'.repeat(300_000))
    if (q.url.startsWith('/gone')) return q.socket.destroy()
    a.end('{"name":"seven open"}')
  }).listen(0, '127.0.0.1')
  await new Promise(done => server.once('listening', done))
  let asked = 0
  const names = address => async () => { asked++; return [{ address, family: address.includes(':') ? 6 : 4 }] }
  // What the names say is checked as in the real thing. Only the last step leads here instead of out.
  const played = { lookup: names('93.184.215.14'), connect: { ca: cert, port: server.address().port, lookup: (_, o, back) => o.all ? back(null, [{ address: '127.0.0.1', family: 4 }]) : back(null, '127.0.0.1', 4) } }
  const unescapeAll = t => t.replace(/%([0-9a-f]{2})|\\u00([0-9a-f]{2})|\\x([0-9a-f]{2})|&#x([0-9a-f]{2});/gi, (_, a, b, c, d) => String.fromCharCode(parseInt(a ?? b ?? c ?? d, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)).replace(/\\(.)/g, '$1')
  const get = (url, how = 'bearer', more = {}) => keyring.get(url, how, { ...played, ...more }).then(v => ({ v }), e => ({ e }))

  r = await get(`https://${host}/user/repos?page=2`)
  check('the service gets the key and the answer comes back', r.v?.status === 200 && r.v.body.includes('seven open') && seen.at(-1).headers.authorization === `Bearer ${KEY}` && seen.at(-1).url === '/user/repos?page=2', r.e)
  await get(`https://${host}/a`, 'header X-Api-Key')
  check('in a header of its own', seen.at(-1).headers['x-api-key'] === KEY && !seen.at(-1).headers.authorization)
  r = await get(`https://${host}/echo?q=1`, 'query appid')
  check('in the address, encoded', seen.at(-1).url === `/echo?q=1&appid=${encodeURIComponent(KEY)}` && !seen.at(-1).headers.authorization, seen.at(-1).url)
  check('a service that repeats the address gives no key away', r.v && !r.v.body.includes('topsecret'), r.v?.body)
  r = await get(`https://${host}/echo`)
  check('nor one that repeats the header, plain or encoded', r.v && !r.v.body.includes('topsecret') && !r.v.body.includes(Buffer.from(KEY).toString('base64').slice(0, -1)), r.v?.body)
  const KEY2 = 'sk~topsecret/0123+456789=', { without } = keyring, pct = t => encodeURIComponent(t).replace('~', '%7E')
  const written = [['as it is', KEY2], ['in an address', pct(KEY2)], ['in small letters', pct(KEY2).toLowerCase()], ['twice encoded', encodeURIComponent(pct(KEY2))], ['PHP', JSON.stringify(KEY2).replaceAll('/', '\\/')],
    ['Gson', KEY2.replaceAll('=', '\\u003d').replaceAll('+', '\\u002b')], ['a page', KEY2.replaceAll('+', '&#43;').replaceAll('/', '&#x2F;').replaceAll('=', '&equals;')], ['a script', KEY2.replaceAll('/', '\\x2f')],
    ['only its beginning', KEY2.slice(0, 20) + '...'], ['only its end', '...' + KEY2.slice(-12)], ['every letter in its code', [...KEY2].map(c => '%' + c.charCodeAt(0).toString(16)).join('')],
    ['base64', Buffer.from(KEY2).toString('base64')], ['base64 behind a name', Buffer.from('user:' + KEY2).toString('base64')], ['base64 behind another', Buffer.from('user1:' + KEY2).toString('base64')], ['base64 for addresses', Buffer.from('Bearer ' + KEY2).toString('base64url')],
    ['hexadecimal', Buffer.from(KEY2).toString('hex').toUpperCase()]]
  for (const [how, body] of written) {
    const left = without(`{"before":1,"sent":"${body}","after":"seven open"}`, KEY2)
    let whole = left; for (let k = 0; k < 3; k++) whole += '\n' + unescapeAll(whole)
    check(`the key is blotted out: ${how}`, left.startsWith('{"before":1,"sent":"') && left.endsWith('","after":"seven open"}') && left.includes('•••') && !/topsec|456789/i.test(whole) && !left.includes(Buffer.from('topsecret/012').toString('base64').slice(2, 12)), left)
  }
  const plainly = JSON.stringify({ name: 'secret santa', link: 'https://example.com/a%20b?x=1&amp;y=2', text: 'line\nline \u00e9 “…”' })
  check('and nothing else is touched', without(plainly, KEY2) === plainly, without(plainly, KEY2))
  const t0 = performance.now(); without('%41\\u0042x&amp;'.repeat(18_000), KEY2)
  check('also in the longest answer, quickly', performance.now() - t0 < 5000, performance.now() - t0)
  r = await get(`https://${host}/no`)
  check('a key the service refuses is said, without what the service wrote', r.v?.status === 401 && r.v.body === `${host} does not accept this key.`, r.v?.body)
  r = await get(`https://${host}/away`)
  check('a redirect is not followed', r.e && /somewhere else/.test(r.e.message) && evilSaw === 0, r.e)
  r = await get(`https://${host}/big`); check('an answer without end is cut off', r.e && /more than/.test(r.e.message), r.e)
  r = await get(`https://${host}/gone`); check('a broken connection is said without the request', r.e && !r.e.message.includes('topsecret') && r.e.message === `${host} does not answer.`, r.e)

  const before = seen.length
  for (const [url, why] of [[`http://${host}/`, 'without https'], [`https://${host}:8443/`, 'another port'], [`https://x@${host}/`, 'a name in front'], ['https://evil.example/', 'another service'], [`https://${host}.evil.example/`, 'a longer name'], [`https://sub.${host}/`, 'a name below'], [`https://${host}./`, 'a dot at the end'], ['https://127.0.0.1/', 'an address'], ['nonsense', 'no address']]) {
    r = await get(url); check(`nothing is sent: ${why}`, r.e && seen.length === before, r.v?.body)
  }
  r = await get(`https://${host}/?AppId=mine`, 'query appid'); check('nothing is sent: the place of the key is taken', r.e && seen.length === before)
  for (const how of ['header Host', 'header Cookie', 'header Content-Length', 'header Transfer-Encoding', 'header X:Y', 'header X\r\nY', 'query a&b', 'cookie x', '', 'Bearer']) {
    r = await get(`https://${host}/`, how); check(`nothing is sent: a key as ${JSON.stringify(how)}`, r.e && seen.length === before)
  }
  for (const a of ['127.0.0.1', '192.168.1.1', '169.254.169.254', '::1', '::ffff:10.0.0.1']) {
    r = await get(`https://${host}/`, 'bearer', { lookup: names(a) }); check(`nothing is sent: the name leads to ${a}`, r.e && /into this network/.test(r.e.message) && seen.length === before, r.e)
  }
  r = await get(`https://${host}/`, 'bearer', { lookup: async () => [{ address: '93.184.215.14', family: 4 }, { address: '10.0.0.1', family: 4 }] })
  check('nothing is sent: one of several addresses is at home', r.e && seen.length === before)
  asked = 0; await get(`https://${host}/once`); check('a name is looked up once, so its second answer counts for nothing', asked === 1, asked)
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'
  r = await get(`https://${host}/`, 'bearer', { connect: { ...played.connect, ca: undefined } })
  delete process.env.NODE_TLS_REJECT_UNAUTHORIZED
  check('nothing is sent to a service whose certificate nobody signed, whatever the surroundings say', r.e && /certificate/.test(r.e.message) && !seen.slice(before + 1).length, r.e)

  // The real way, with names of this computer: the program itself refuses.
  r = await deed('service_get', { url: 'https://localhost/', how: 'bearer' }); check('the program refuses this computer', r.code === 1 && !r.out.includes('topsecret'), r.out)
  r = await deed('service_get', { url: `https://other.example/`, how: 'bearer' }); check('and a service without a key', r.code === 1 && /There is no key/.test(r.out), r.out)

  // Forgetting.
  r = await deed('service_key_forget', { host }); check('a key is forgotten', r.code === 0 && r.out.trim() === '' && !fs.readFileSync(keyring.keysFile, 'utf8').includes('topsecret'), r.out)
  await deed('service_key_keep', { host, key: KEY })

  // One person, from the wish to the widget: the real kernel and the real companion. The service's name ends in "invalid",
  // which no computer ever finds, so the last step is that the companion looked for it and said so.
  {
    const { person } = await import('./person.mjs')
    const there = 'tasks.heme-test.invalid', widget = `widget tasks\nabout My open tasks\nsize 60 8\nneeds key ${there}\nget now every 15m "https://${there}/v1"\n\nshow\n  if now.ready\n    text now.name\n  else\n    dim now.why\n`
    const did = []; let p
    p = await person({
      powers: 1 | 2 | 16, model: q => q.includes('TOP LEVEL') ? widget : 'MAKE show my open tasks',
      job: (kind, body, id) => {
        did.push(kind === 'do' ? JSON.parse(Buffer.from(body)).name : kind)
        run([kind], Buffer.from(body)).then(({ code, out }) => { const b = Buffer.from(out), at = p.e.blood_alloc(Math.max(16, b.length), 16) >>> 0; new Uint8Array(p.e.memory.buffer).set(b, at); p.e.heme_job_in(p.h, id, code === 0 ? 1 : 0, at, b.length) })
        return null
      }
    })
    const until = async re => { for (let k = 0; k < 200 && !p.shows(re); k++) { p.tick(); await new Promise(r => setTimeout(r, 30)) } return p.shows(re) }
    p.key(27); p.say('show my open tasks from my task service'); p.wait(1500)
    check('the person reads before keeping it that it uses a key and never sees it', p.shows(/with your key/) && p.shows(/sees the key/), p.text())
    p.type('y')
    check('the widget says that it needs a key, and for what', await until(/Needs your key for tasks/), p.text())
    p.key(27); p.say('what needs me'); p.wait(900)
    check('and it stands under what needs the person', p.press(/needs your key for/), p.text()); p.wait(900)
    p.press(/Give the key/); p.wait(200); p.paste(KEY)
    check('the key shows as dots', p.shows(/•••••/) && !p.text().includes('topsecret'), p.text())
    p.key(13)
    check('the companion keeps it', await until(/The key is kept/) && JSON.parse(fs.readFileSync(keyring.keysFile)).keys[there].key === KEY, p.text())
    check('and nothing was asked of the service yet', !did.includes('service_get'), did)
    p.wait(900); p.press(/Let it use the key/); p.wait(1000)
    check('a card names the widget and the service', p.shows(/use your key for tasks\.heme-test\.invalid/), p.text())
    p.key('y'.charCodeAt(0)); p.wait(200); p.key(27)
    check('after the yes the companion looks for the service', await until(/cannot be found/) && did.includes('service_get'), p.text() + did)
    const everything = Buffer.concat([Buffer.from(p.save()), Buffer.from(p.text()), Buffer.from(p.asked.join())])
    check('the key is in nothing Heme saves, shows or tells an AI, and nothing went out without it', p.asked.length > 0 && !everything.includes('topsecret') && p.fetched.length === 0, p.fetched)
  }

  r = await run(['setup', 'keys'], 'y\n'); check('turned off, no key is left', /Off\./.test(r.out) && !fs.existsSync(keyring.keysFile), r.out)
  r = await deed('service_keys'); check('and nothing is answered', r.code === 1)
} finally {
  server?.closeAllConnections(); server?.close(); evil?.close(); fs.rmSync(dir, { recursive: true, force: true })
}
console.log('failed', bad); process.exit(bad ? 1 : 0)
