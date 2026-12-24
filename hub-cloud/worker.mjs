// The blind hub on Cloudflare: one Durable Object per room passes sealed frames between the devices
// in it. The protocol is that of hub/. It stores nothing and writes no log, so it keeps no copies for
// cards either (hub/keep.blood), and says so to a device that asks.
import { DurableObject } from 'cloudflare:workers'
import { createHash } from 'node:crypto'

const FRAME = 65536, HELLO = 'HEME1', ROOM = 32
const CLIENTS = 16
const PATIENCE = 10000 // milliseconds to say which room
const SILENCE = 120000 // after this a client makes way when its room is full

// What one client may send, and what one room may pass on (each frame counts once per receiver).
// The first number may go out at once, the second comes back every second. A socket here doesn't say
// how much waits in it, so these also keep a slow receiver from filling the memory.
const CLIENT_FRAMES = [600, 200], CLIENT_BYTES = [8 << 20, 1 << 20], ROOM_BYTES = [32 << 20, 8 << 20]

const text = (status, words, more) => new Response(words + '\n', { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...more } })

/// The room that a first frame names, as it may stand in an address: a hash, because addresses end
/// up in logs and the name itself opens the room. '' when it is no such frame.
function roomOf(frame) {
  if (!(frame instanceof ArrayBuffer) || frame.byteLength !== HELLO.length + ROOM) return ''
  const b = Buffer.from(frame)
  if (b.toString('latin1', 0, HELLO.length) !== HELLO) return ''
  return createHash('sha256').update('heme room\n').update(b.subarray(HELLO.length)).digest('hex').slice(0, 32)
}

/// Codes that only a runtime may use can't be sent on.
const sayable = code => code === 1000 || (code >= 1001 && code <= 1003) || (code >= 1007 && code <= 1014) || (code >= 3000 && code <= 4999) ? code : 1001
const end = (ws, code) => { try { ws.close(sayable(code)) } catch {} } // it may be gone already

class Bucket {
  constructor([most, rate], now) { this.most = this.left = most; this.rate = rate; this.at = now }
  take(n, now) {
    this.left = Math.min(this.most, this.left + (now - this.at) / 1000 * this.rate); this.at = now
    if (n > this.left) return false
    this.left -= n; return true
  }
}

export class Room extends DurableObject {
  // All of this is forgotten when the object sleeps, which it only does after some quiet seconds.
  born = Date.now()
  known = new Map() // socket -> { frames, bytes, heard }
  whole = new Bucket(ROOM_BYTES, this.born)
  timer = 0

  fetch(request) {
    const { 0: theirs, 1: ours } = new WebSocketPair()
    this.ctx.acceptWebSocket(ours)
    // What must outlive a sleep stays with the socket.
    ours.serializeAttachment({ room: new URL(request.url).searchParams.get('r'), joined: false, since: Date.now() })
    this.reap()
    return new Response(null, { status: 101, webSocket: theirs })
  }

  sockets(joined) { return this.ctx.getWebSockets().filter(ws => ws.readyState === WebSocket.OPEN && ws.deserializeAttachment().joined === joined) }

  /// Closes who never named a room. The timer runs only while there are any, since it keeps the object awake.
  reap() {
    clearTimeout(this.timer); this.timer = 0
    const waiting = this.sockets(false).sort((a, b) => a.deserializeAttachment().since - b.deserializeAttachment().since), now = Date.now()
    const left = waiting.filter((ws, i) => {
      const late = now - ws.deserializeAttachment().since >= PATIENCE || i < waiting.length - CLIENTS
      if (late) end(ws, 1008)
      return !late
    })
    if (left.length) this.timer = setTimeout(() => this.reap(), left[0].deserializeAttachment().since + PATIENCE - now + 10)
  }

  of(ws, now) {
    let k = this.known.get(ws)
    if (!k) this.known.set(ws, k = { frames: new Bucket(CLIENT_FRAMES, now), bytes: new Bucket(CLIENT_BYTES, now), heard: this.born })
    return k
  }

  webSocketMessage(ws, frame) {
    const now = Date.now(), about = ws.deserializeAttachment()
    if (ws.readyState !== WebSocket.OPEN) return
    if (typeof frame === 'string') return end(ws, 1003)
    if (frame.byteLength > FRAME) return end(ws, 1009)
    if (!about.joined) {
      if (roomOf(frame) !== about.room) return end(ws, 1008)
      const inside = this.sockets(true)
      if (inside.length >= CLIENTS) {
        const quiet = inside.map(s => [this.of(s, now).heard, s]).sort((a, b) => a[0] - b[0])[0]
        if (now - quiet[0] < SILENCE) return end(ws, 1013)
        end(quiet[1], 1001)
      }
      ws.serializeAttachment({ ...about, joined: true })
      this.of(ws, now).heard = now
      return this.reap()
    }
    const me = this.of(ws, now); me.heard = now
    const others = this.sockets(true).filter(s => s !== ws)
    // A frame about the copy for a card (HEME3) or about the letterbox of shared rooms (HEME4) is for the hub
    // itself. This one keeps neither: it answers the question with that at once, so that the person is told
    // instead of waiting, and passes nothing of it on. What a letterbox here would take: docs/SHARING.md.
    const kind = frame.byteLength > 5 ? Buffer.from(frame, 0, 5).toString('latin1') : ''
    if (kind === 'HEME3' || kind === 'HEME4') {
      if (!me.frames.take(1, now)) return end(ws, 1013)
      if (frame.byteLength === 6 && new Uint8Array(frame)[5] === 0x3f) try { ws.send(Buffer.from(kind + '!')) } catch {} // it just left
      return
    }
    if (!me.frames.take(1, now) || !me.bytes.take(frame.byteLength, now) || !this.whole.take(frame.byteLength * others.length, now)) return end(ws, 1013)
    for (const s of others) try { s.send(frame) } catch {} // it just left
  }

  // Saying goodbye back is needed: without it the other side waits for ten seconds.
  webSocketClose(ws, code) { this.known.delete(ws); end(ws, code) }
  webSocketError(ws) { this.known.delete(ws) }
}

/// For a client that doesn't say which room it wants: takes its first frame, connects it there and
/// passes everything on. This works, but such a connection lasts only as long as this Worker does.
function introduce(env) {
  const { 0: theirs, 1: ours } = new WebSocketPair()
  ours.binaryType = 'arraybuffer'; ours.accept()
  let inner = null, held = [], size = 0, over = false
  const timer = setTimeout(() => stop(1008), PATIENCE)
  const stop = code => { over = true; clearTimeout(timer); end(ours, code); if (inner) end(inner, code) }
  const start = async first => {
    const room = roomOf(first)
    if (!room) return stop(1008)
    clearTimeout(timer)
    try {
      const w = (await enter(env, room)).webSocket
      if (!w || over) return stop(1013)
      w.binaryType = 'arraybuffer'; w.accept()
      w.addEventListener('message', m => { try { ours.send(m.data) } catch {} })
      w.addEventListener('close', e => stop(e.code)); w.addEventListener('error', () => stop(1011))
      inner = w
      for (const f of held) w.send(f)
      held = null
    } catch { stop(1011) }
  }
  ours.addEventListener('message', m => {
    if (over) return
    if (typeof m.data === 'string') return stop(1003)
    if (m.data.byteLength > FRAME) return stop(1009)
    if (inner) { try { inner.send(m.data) } catch { stop(1011) } return }
    size += m.data.byteLength
    if (size > 4 << 20) return stop(1013)
    if (held.push(m.data) === 1) start(m.data)
  })
  ours.addEventListener('close', e => stop(e.code)); ours.addEventListener('error', () => stop(1011))
  return new Response(null, { status: 101, webSocket: theirs })
}

const enter = (env, room) => env.ROOM.get(env.ROOM.idFromName(room)).fetch(`https://room/ws?r=${room}`, { headers: { Upgrade: 'websocket' } })

/// One home has a whole /64 of IPv6 addresses.
const home = address => address.includes(':') ? address.split(':').slice(0, 4).join(':') : address

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname !== '/ws') return text(404, 'nothing here')
    if (request.method !== 'GET') return text(405, 'GET only', { Allow: 'GET' })
    // Any web page may connect: a frame means nothing without the circle's key, a room needs its
    // 32-byte name, and there is no cookie or right here that a browser could bring along.
    const origin = request.headers.get('Origin') ?? ''
    if (!/^($|null$|https?:\/\/)/.test(origin)) return text(403, 'origin refused')
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return text(426, 'a WebSocket lives here', { Upgrade: 'websocket' })
    const room = url.searchParams.get('r')
    if (room !== null && !/^[0-9a-f]{32}$/.test(room)) return text(400, 'bad room')
    const full = async key => env.DOOR && !(await env.DOOR.limit({ key })).success
    if (await full('address ' + home(request.headers.get('CF-Connecting-IP') ?? '')) || room && await full('room ' + room)) return text(429, 'too many connections, try again in a minute', { 'Retry-After': '60' })
    return room ? enter(env, room) : introduce(env)
  },
}
