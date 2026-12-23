// A stand-in for the hub, for the bodies' tests: WebSocket and raw framing on one port, rooms,
// and a small web to read from. Everything that happens is told to `say` as an object.
// As a program it writes those as lines of JSON and takes the same orders as lines on stdin:
//   send TEXT | big SIZE | split TEXT | bogus | cut | refuse | accept
// With HUB_TIMES set it also says when, and when a connection came before anything was said on it.
import http from 'http'
import net from 'net'
import fs from 'fs'
import { createHash } from 'crypto'

const FRAME = 1 << 16
// Pages come with the real hub's rules about what they may do. What the page needs beyond them is
// added here and listed in `lacking`, which web_test.mjs prints until the hub allows it itself.
export const lacking = []
let policy = fs.readFileSync(new URL('../hub/conn.blood', import.meta.url), 'utf8').match(/POLICY: str = "(.*)"/)[1]
for (const [rule, source, why] of [['script-src', 'blob:', 'the microphone'], ['manifest-src', 'data:', 'installing as an app']]) {
  const have = policy.split('; ').find(r => r.startsWith(rule + ' '))
  if (have?.split(' ').includes(source)) continue
  lacking.push(`${rule} ${source} (${why})`)
  policy = have ? policy.replace(have, `${have} ${source}`) : `${policy}; ${rule} ${source}`
}

// The same sum the fake kernel writes down.
export const sum = b => { let h = 2166136261; for (const v of b) h = Math.imul(h ^ v, 16777619) >>> 0; return h }
export const pattern = (size, k = 0) => Buffer.from(Uint8Array.from({ length: size }, (_, i) => k * 7 + i * 31 + (i >> 8)))

export function startHub({ pages = {}, say = () => {}, old = false } = {}) {
  const clients = new Set(), sockets = new Set(); let refusing = false, count = 0
  const join = (kind, write, end) => {
    const c = { id: ++count, kind, room: null, more: new Set(), write, end }
    clients.add(c); say({ open: c.id, kind }); return c
  }
  const gone = c => { if (clients.delete(c)) say({ close: c.id }) }
  const got = (c, b) => {
    say({ frame: c.id, size: b.length, sum: sum(b), text: b.subarray(0, 60).toString('latin1') })
    if (b.length > FRAME) return c.end()
    if (c.room === null) { if (b.length !== 37 || b.subarray(0, 5).toString() !== 'HEME1') return c.end(); c.room = b.toString('hex'); return }
    // Other rooms on the same connection, as the real hub has them: docs/SHARING.md. `old` makes this the hub of before.
    const op = !old && b.length >= 38 && b.subarray(0, 5).toString() === 'HEME2' ? String.fromCharCode(b[5]) : '', name = b.subarray(6, 38)
    const room = 'HEME1' + name.toString('latin1'), also = (o, r) => Buffer.concat([Buffer.from('HEME2' + o), r])
    if ((op === '+' || op === '-') && b.length === 38) {
      const key = Buffer.from(room, 'latin1').toString('hex')
      if (op === '-') return void c.more.delete(key)
      const fine = key !== c.room && (c.more.has(key) || c.more.size < 32)
      if (fine) c.more.add(key)
      return c.write(also(fine ? '=' : '!', name))
    }
    const to = op === '>' ? Buffer.from(room, 'latin1').toString('hex') : c.room, body = op === '>' ? b.subarray(38) : b
    if (op === '>' && !c.more.has(to)) return
    for (const o of clients) if (o !== c) { if (o.room === to) o.write(body); else if (o.more.has(to)) o.write(Buffer.concat([also('<', name), body])) }
  }

  const raw = socket => {
    const c = join('raw', b => { const n = Buffer.alloc(4); n.writeUInt32LE(b.length); socket.write(Buffer.concat([n, b])) }, () => socket.destroy())
    c.socket = socket
    let held = Buffer.alloc(0)
    socket.on('close', () => gone(c))
    return b => { held = Buffer.concat([held, b]); while (held.length >= 4 && held.length >= 4 + held.readUInt32LE(0)) { const n = held.readUInt32LE(0); got(c, held.subarray(4, 4 + n)); held = held.subarray(4 + n) } }
  }

  const web = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x'), open = { 'access-control-allow-origin': '*' }
    say({ http: q.url, method: q.method, headers: q.headers })
    if (pages[u.pathname]) { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': policy }); return r.end(fs.readFileSync(pages[u.pathname])) }
    if (u.pathname === '/hello') { r.writeHead(200, { ...open, 'set-cookie': 'spy=1' }); return r.end('{"hello": "world"}') }
    if (u.pathname === '/closed') return r.end('no other pages')
    if (u.pathname === '/teapot') { r.writeHead(418, open); return r.end('short\nand stout') }
    if (u.pathname === '/moved') { r.writeHead(302, { ...open, location: '/hello?after-redirect' }); return r.end() }
    if (u.pathname === '/full') { r.writeHead(200, open); return r.end('x'.repeat(1 << 18)) }
    if (u.pathname === '/big') { r.writeHead(200, open); let n = 0; const more = () => { while (n++ < 400) if (!r.write('x'.repeat(1024))) return r.once('drain', more); r.end() }; return more() } // no length given
    if (u.pathname === '/slow') { r.writeHead(200, open); r.write('wait'); return }
    r.writeHead(404, open); r.end('nothing here')
  })
  web.on('upgrade', (q, socket, first) => {
    if (q.url !== '/ws') return socket.destroy()
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + createHash('sha1').update(q.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64') + '\r\n\r\n')
    const c = join('ws', b => {
      const h = b.length < 126 ? Buffer.from([0x82, b.length]) : b.length < 65536 ? Buffer.from([0x82, 126, b.length >> 8, b.length & 255]) : Buffer.from([0x82, 127, 0, 0, 0, 0, b.length >>> 24, b.length >> 16 & 255, b.length >> 8 & 255, b.length & 255])
      socket.write(Buffer.concat([h, b]))
    }, () => socket.destroy())
    let held = Buffer.alloc(0), parts = []
    const read = b => {
      held = Buffer.concat([held, b])
      for (;;) {
        if (held.length < 6) return
        let n = held[1] & 127, at = 2
        if (n === 126) { n = held.readUInt16BE(2); at = 4 } else if (n === 127) { if (held.length < 14) return; n = held.readUInt32BE(6); at = 10 }
        if (held.length < at + 4 + n) return
        const mask = held.subarray(at, at + 4), body = Buffer.from(held.subarray(at + 4, at + 4 + n)).map((v, i) => v ^ mask[i & 3]), op = held[0] & 15, last = held[0] & 128
        held = held.subarray(at + 4 + n)
        if (op === 8) return socket.end(Buffer.from([0x88, 0]))
        if (op > 2) continue
        parts.push(body); if (last) { const whole = Buffer.concat(parts); parts = []; got(c, whole) }
      }
    }
    socket.on('data', read); socket.on('close', () => gone(c)); if (first.length) read(first)
  })

  const server = net.createServer(socket => {
    if (refusing) return socket.destroy()
    if (process.env.HUB_TIMES) say({ taken: socket.remotePort })
    sockets.add(socket); socket.on('error', () => {}); socket.on('close', () => sockets.delete(socket))
    let head = Buffer.alloc(0)
    const sniff = b => {
      head = Buffer.concat([head, b])
      const want = Buffer.from('HEME1\n'), n = Math.min(6, head.length)
      if (head.subarray(0, n).equals(want.subarray(0, n))) {
        if (n < 6) return
        socket.off('data', sniff); const read = raw(socket); socket.on('data', read); if (head.length > 6) read(head.subarray(6))
        return
      }
      socket.off('data', sniff); socket.pause(); web.emit('connection', socket); socket.unshift(head); socket.resume()
    }
    socket.on('data', sniff)
  })
  const hub = {
    send: b => { for (const c of clients) c.write(Buffer.from(b)) },
    split: b => { for (const c of clients) if (c.kind === 'raw') { const n = Buffer.alloc(4); n.writeUInt32LE(b.length); [...Buffer.concat([n, Buffer.from(b)])].forEach((v, i) => setTimeout(() => c.socket.write(Buffer.from([v])), i * 5)) } },
    bogus: () => { for (const c of clients) if (c.kind === 'raw') c.socket.write(Buffer.from([255, 255, 255, 127, 1, 2, 3])) },
    cut: () => { for (const c of [...clients]) c.end() },
    refuse: v => { refusing = v },
    close: () => { server.close(); for (const s of sockets) s.destroy() },
  }
  return new Promise(done => server.listen(0, '127.0.0.1', () => { hub.port = server.address().port; say({ port: hub.port }); done(hub) }))
}

if (process.argv[1]?.endsWith('fake_hub.mjs')) {
  const hub = await startHub({ say: o => console.log(JSON.stringify(o.port || !process.env.HUB_TIMES ? o : { ...o, ms: Math.round(performance.now()) })) })
  let held = ''
  process.stdin.on('data', d => {
    held += d; const lines = held.split('\n'); held = lines.pop()
    for (const l of lines) {
      const [what] = l.split(' ', 1), rest = l.slice(what.length + 1)
      if (what === 'send') hub.send(rest); else if (what === 'big') hub.send(pattern(Number(rest))); else if (what === 'split') hub.split(rest)
      else if (what === 'bogus') hub.bogus(); else if (what === 'cut') hub.cut(); else if (what === 'refuse') hub.refuse(true); else if (what === 'accept') hub.refuse(false)
    }
  }).on('end', () => process.exit(0))
}
