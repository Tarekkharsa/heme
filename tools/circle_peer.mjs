// A device of a circle written from docs/CIRCLE.md and core/link_wire.blood, for tests that need a member who lies:
// it holds the secret, so whatever it seals is believed as far as the protocol allows.
import crypto from 'crypto'

const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest()
const u64 = n => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt.asUintN(64, BigInt(n))); return b }

/// The letters of an invitation for this secret.
export function code(secret) {
  const all = Buffer.concat([secret, crypto.createHash('sha256').update(Buffer.concat([Buffer.from('heme invitation '), secret])).digest().subarray(0, 3)])
  let out = '', bits = 0, held = 0, n = 0
  for (const b of all) {
    held = (held << 8) | b; bits += 8
    while (bits >= 5) { bits -= 5; if (n && n % 8 === 0) out += '-'; out += LETTERS[(held >> bits) & 31]; n++ }
    held &= 31
  }
  return out
}

export const rootOf = secret => hmac(Buffer.from('heme circle'), secret)
export const keyOf = (root, label, more = Buffer.alloc(0)) => hmac(root, Buffer.concat([Buffer.from('heme circle 1 ' + label), more, Buffer.from([1])]))
export const sendKey = (root, dev, salt) => keyOf(root, 'send', Buffer.concat([u64(dev), salt]))
const nonce = count => Buffer.concat([Buffer.alloc(4), u64(count)])

export function seal(key, dev, salt, count, body) {
  const head = Buffer.concat([Buffer.from([1]), u64(dev), salt, u64(count)])
  const c = crypto.createCipheriv('chacha20-poly1305', key, nonce(count), { authTagLength: 16 }); c.setAAD(head)
  return Buffer.concat([head, c.update(body), c.final(), c.getAuthTag()])
}

/// The body of a frame sealed by anyone in the circle, or null.
export function open(root, frame) {
  frame = Buffer.from(frame)
  if (frame.length <= 49 || frame[0] !== 1) return null
  const dev = frame.readBigUInt64LE(1), salt = frame.subarray(9, 25), count = frame.readBigUInt64LE(25)
  try {
    const d = crypto.createDecipheriv('chacha20-poly1305', sendKey(root, dev, salt), nonce(count), { authTagLength: 16 })
    d.setAAD(frame.subarray(0, 33)); d.setAuthTag(frame.subarray(frame.length - 16))
    return { dev, salt, count, body: Buffer.concat([d.update(frame.subarray(33, frame.length - 16)), d.final()]) }
  } catch { return null }
}

const short = s => { const b = Buffer.from(s).subarray(0, 255); return Buffer.concat([Buffer.from([b.length]), b]) }

/// One device. `random` gives numbers below its argument, so that everything it does follows from a seed.
export class Peer {
  constructor(secret, random, name = 'peer') {
    this.root = rootOf(secret); this.random = random; this.name = name
    this.dev = BigInt(1 + random(2 ** 31)) * 4096n + BigInt(random(4096)); this.salt = Buffer.from(Array.from({ length: 16 }, () => random(256)))
    this.count = 0n; this.heard = new Map() // salt hex of the others -> { salt, clock, dev }
  }
  seal(body) { this.count += 1n; return seal(sendKey(this.root, this.dev, this.salt), this.dev, this.salt, this.count, body) }
  /// Remembers who said what, so that its hellos say their salts and clocks back: the proof that makes it believed.
  hear(frame) {
    const o = open(this.root, frame); if (!o || o.dev === this.dev) return o
    if (o.body[0] === 1 && o.body.length >= 9) this.heard.set(o.salt.toString('hex'), { salt: Buffer.from(o.salt), clock: o.body.readBigUInt64LE(1), dev: o.dev })
    return o
  }
  hello(now, { cols = 80, rows = 24, powers = 3, state = 0x10000, marks = [] } = {}) {
    const parts = [Buffer.from([1]), u64(now), short(this.name)]
    for (const v of [cols, rows, powers, state]) { const b = Buffer.alloc(4); b.writeUInt32LE(v >>> 0); parts.push(b) }
    for (let i = 0; i < 16; i++) parts.push(u64(marks[i] ?? 0))
    parts.push(Buffer.alloc(32, 7))
    for (const h of this.heard.values()) parts.push(h.salt, u64(h.clock))
    return this.seal(Buffer.concat(parts))
  }
  /// The start of a message for one device: its salt and its clock, said back.
  to(kind, them) { return Buffer.concat([Buffer.from([kind]), them.salt, u64(them.clock)]) }
  said({ them, what = 0, id = 1n, status = 0, kind = 'model', k = 0, total = 1, data = Buffer.alloc(0), story = [1n, 2n, 3n] }) {
    const parts = [this.to(6, them), Buffer.from([what]), u64(id), Buffer.from(new Uint32Array([status >>> 0]).buffer), short(kind)]
    if (what === 0) parts.push(u64(story[0]), u64(story[1]), u64(story[2]))
    parts.push(Buffer.from([k, total]), Buffer.from(data))
    return Buffer.concat(parts)
  }
}
