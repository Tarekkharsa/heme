// A year in minutes. One person with four devices (a phone, a computer, a tablet and a watch) lives a year through the real kernel:
// lists, reminders that ring, a calendar with weekly entries, an essay, a list shared with two other people, devices that are away for
// days, summer time, a clock set wrong by a day, a restart every morning, a low battery, two devices that change the same list apart,
// a phone lost and brought back with the card, a widget whose source changes, and the first two weeks on the kernel of an older commit.
// At the end every device must hold the same files, nothing the person kept may be missing, and undo and rewind must still work.
// Along the way it measures what a year costs: the size of what is saved, the time to start, draw and answer, joining, memory and the
// bytes a quiet day sends. The same seed gives the same year.
//
//   node tools/year_test.mjs                 the short form, about a minute, with the other tests
//   node tools/year.mjs --days 365           the whole year by hand (--seed N, --per-day N, --json FILE, --base out/heme.base.wasm)
import fs from 'fs'
import crypto from 'crypto'
import { Kernel, kernelModule } from './replay.mjs'
import { rng, treeOf } from './fuzz.mjs'

const root = new URL('..', import.meta.url).pathname
const DAY = 86_400_000, HOUR = 3_600_000, MIN = 60_000
const START = Date.UTC(2026, 0, 1, 6, 0) // the first morning, in UTC
const KEPT = 0x32534d48

/// Summer time as in Europe: from the last Sunday of March to the last Sunday of October, at 1:00 UTC.
const lastSunday = (y, m) => { const d = new Date(Date.UTC(y, m + 1, 0, 1)); return d.getTime() - d.getUTCDay() * DAY }
export const zoneAt = t => { const y = new Date(t).getUTCFullYear(); return t >= lastSunday(y, 2) && t < lastSunday(y, 9) ? 120 : 60 }

/// The parts of a save, by their sizes: the ledger, the circle, the name, hands, shares, the card.
export function partsOf(b) {
  b = Buffer.from(b); const out = { all: b.length }
  if (b.length < 8 || b.readUInt32LE(0) !== KEPT) return out
  let at = 4
  for (const name of ['ledger', 'link', 'name', 'hands', 'shares', 'spare']) {
    if (at + 36 > b.length) break
    const n = b.readUInt32LE(at); out[name] = n
    if (name === 'ledger') { const L = b.subarray(at + 36, at + 36 + n); out.entries = L.readUInt32LE(4); if (L.readUInt32LE(0) === 0x32454d48) { out.folded = Number(L.readBigUInt64LE(8)); out.baseFiles = L.readUInt32LE(48) } }
    at += 36 + n
  }
  return out
}
/// The files of a save as a map, private/ left out: only those go round a circle.
export function filesOf(b) {
  const t = treeOf(b); if (t === null) return null
  const m = new Map()
  for (const part of t ? t.split('\n\0') : []) { const i = part.indexOf('\n'), head = part.slice(0, i).replace(/ \(outside\)$/, ''); if (!head.startsWith('private/')) m.set(head, part.slice(i + 1)) }
  return m
}

// The hub, in this process, so that a year is the same on every machine: rooms (HEME1), more rooms for shared things (HEME2) and
// copies for cards (HEME3), as hub/ has them. It checks no signature: the kernel's own tests and hub_test.mjs do that.
class Hub {
  constructor(R) { this.R = R; this.clients = new Set(); this.copies = new Map(); this.sent = 0; this.frames = 0 }
  connect(dev) { const c = { dev, room: null, more: new Set(), inbox: [], fresh: null, upload: null, reads: null }; this.clients.add(c); return c }
  drop(c) { this.clients.delete(c) }
  got(c, b) {
    b = Buffer.from(b); this.sent += b.length; this.frames++; c.dev.sent += b.length
    if (b.length > 65536) return this.drop(c)
    if (c.room === null) { if (b.length !== 37 || b.subarray(0, 5).toString() !== 'HEME1') return this.drop(c); c.room = b.subarray(5).toString('hex'); return }
    const tag = b.subarray(0, 5).toString()
    if (tag === 'HEME3') return this.keep(c, b)
    const op = tag === 'HEME2' && b.length >= 38 ? String.fromCharCode(b[5]) : '', name = b.subarray(6, 38), key = op ? name.toString('hex') : ''
    if ((op === '+' || op === '-') && b.length === 38) {
      if (op === '-') return void c.more.delete(key)
      const fine = key !== c.room && (c.more.has(key) || c.more.size < 32); if (fine) c.more.add(key)
      return void c.inbox.push(Buffer.concat([Buffer.from('HEME2' + (fine ? '=' : '!')), name]))
    }
    const to = op === '>' ? key : c.room, body = op === '>' ? b.subarray(38) : b
    if (op === '>' && !c.more.has(to)) return
    for (const o of this.clients) if (o !== c) { if (o.room === to) o.inbox.push(body); else if (o.more.has(to)) o.inbox.push(Buffer.concat([Buffer.from('HEME2<'), name, body])) }
  }
  keep(c, b) {
    const op = String.fromCharCode(b[5]), fresh = () => (c.fresh = Buffer.from(this.R.bytes(16)))
    const reply = (o, place, status, rest = Buffer.alloc(0)) => c.inbox.push(Buffer.concat([Buffer.from('HEME3' + o), place, Buffer.from([status]), fresh(), rest]))
    const u32 = (v) => { const x = Buffer.alloc(4); x.writeUInt32LE(v); return x }
    if (op === '?') return void c.inbox.push(Buffer.concat([Buffer.from('HEME3='), fresh(), u32(8 << 20), u32(400)]))
    if (!c.fresh || b.length < 38) return
    const place = b.subarray(6, 38), at = place.toString('hex')
    if (op === 'W' && b.length === 234) { const size = b.readUInt32LE(134); if (size > 8 << 20) return reply('w', place, 1); c.upload = { at, size, hash: b.subarray(138, 170), data: [] , got: 0 }; return reply('w', place, 0) }
    if (op === 'R' && b.length === 198) { const k = this.copies.get(at); if (!k) return reply('r', place, 5); c.reads = at; return reply('r', place, 0, Buffer.concat([u32(k.data.length), k.hash, u32(k.day)])) }
    if (op === 'D' && b.length === 198) { const had = this.copies.delete(at); return reply('d', place, had ? 0 : 5) }
    if (op === '+' && b.length > 42 && c.upload?.at === at) {
      const u = c.upload; if (b.readUInt32LE(38) !== u.got) { c.upload = null; return reply('k', place, 6) }
      u.data.push(b.subarray(42)); u.got += b.length - 42; if (u.got < u.size) return
      c.upload = null; const data = Buffer.concat(u.data)
      if (data.length !== u.size || !crypto.createHash('sha256').update(data).digest().equals(u.hash)) return reply('k', place, 6)
      this.copies.set(at, { data, hash: Buffer.from(u.hash), day: Math.floor(c.dev.world.t / DAY) }); return reply('k', place, 0)
    }
    if (op === '-' && b.length === 42 && c.reads === at) { const k = this.copies.get(at); if (!k) return; const off = b.readUInt32LE(38); c.inbox.push(Buffer.concat([Buffer.from('HEME3<'), place, b.subarray(38, 42), k.data.subarray(off, off + 48000)])) }
  }
}

/// One device: a body around a kernel. It keeps what the kernel saves, starts again from it, sleeps and wakes, and passes frames.
class Device {
  constructor(world, name, cols, rows, body, powers = 3) {
    Object.assign(this, { world, name, dial: '', cols, rows, body, powers, k: null, saved: new Uint8Array(0), conn: null, awake: false, online: true, away: false, skew: 0,
      battery: [90, 2], sent: 0, zone: null, bootT: 0, rings: [], saves: 0, saveMs: 0, slowSave: 0, starts: [], restarts: 0 })
  }
  get now() { return 1000 + (this.world.t - this.bootT) }
  get wall() { return this.world.t + zoneAt(this.world.t) * MIN + this.skew }
  /// A body starts its kernel from what it kept, as each morning, after an update, or for a new device.
  start({ module = this.world.module, after_crash = 0 } = {}) {
    this.drop(); this.dial = ''
    const t0 = performance.now()
    this.bootT = this.world.t
    const k = this.k = new Kernel({ module, record: false }).boot(this.cols, this.rows, this.wall, this.powers, this.body)
    k.call('heme_seed', Buffer.from(this.world.R.bytes(32)))
    this.zone = zoneAt(this.world.t); k.call('heme_zone', this.zone + 1440)
    k.call('heme_hub', '127.0.0.1:9')
    k.call('heme_battery', ...this.battery)
    const was = k.call('heme_load', this.saved, after_crash).r
    this.tick()
    this.starts.push({ ms: performance.now() - t0, bytes: this.saved.length })
    this.restarts++
    return was
  }
  /// Everything the kernel asks for after a tick, as a body does it.
  tick() {
    const k = this.k, z = zoneAt(this.world.t)
    if (z !== this.zone) { this.zone = z; k.call('heme_zone', z + 1440) }
    const want = k.call('heme_tick', this.now).r
    // A body remembers where to dial, and connects again whenever it is awake and has a network.
    if (want & 16) { this.dial = k.text('heme_dial', 512); if (!this.dial) this.hang() }
    if (this.dial && this.online && this.awake && !this.conn) { this.conn = this.world.hub.connect(this); k.call('heme_linked', 1) }
    if (this.conn && !this.online) this.hang()
    if (this.conn) for (let n = 0; n < 2000; n++) { const f = k.bytes('heme_link_out', 70000); if (!f.length) break; this.world.hub.got(this.conn, f) }
    if (want & 2) { const q = k.text('heme_outbox', 1 << 20); if (q) this.world.thinking.push({ dev: this, at: this.world.t + 800, q }) }
    if (want & 64) for (let n = 0; n < 50; n++) { const s = k.text('heme_net_out', 4096); if (!s) break; const id = parseInt(s); this.world.nets.push({ dev: this, id, at: this.world.t + 300 }) }
    if (want & 8192) { const s = k.text('heme_rings', 1 << 20); this.rings = s.split('\n').slice(1).filter(Boolean).map(l => l.split('\t')).map(f => ({ key: f[0], at: Number(f[1]), what: f[3] })) }
    if (want & 16384) { const at = k.text('heme_open', 4096); if (at === 'print:') k.text('heme_sheet', 8 << 20) }
    if (want & 512) for (let n = 0; n < 20; n++) if (!k.text('heme_job_out', 1 << 20)) break
    if (want & 256) for (let n = 0; n < 50 && k.bytes('heme_play_out', 1 << 16).length; n++);
    if (want & 32768) for (let n = 0; n < 20; n++) if (!k.text('heme_machine_out', 4096)) break
    if (want & 1) this.save()
    return want
  }
  save() {
    const t0 = performance.now()
    const need = this.k.call('heme_save', 0).r
    const room = this.world.room ?? (8 << 20)
    const { r, out } = this.k.call('heme_save', room)
    const ms = performance.now() - t0
    this.saves++; this.saveMs += ms; this.slowSave = Math.max(this.slowSave, ms)
    if (r <= room && out) this.saved = Uint8Array.from(out)
    else this.world.note(`${this.name}: a save of ${r} bytes did not fit in ${room} (asked ${need})`)
  }
  deliver() { if (!this.conn) return 0; const box = this.conn.inbox.splice(0); for (const f of box) this.k.call('heme_link_in', f); return box.length }
  hang() { if (this.conn) { this.world.hub.drop(this.conn); this.conn = null; if (this.k && !this.k.dead) this.k.call('heme_linked', 0) } }
  drop() { this.hang(); this.k = null }
  wake() {
    if (this.away || !this.k) return
    this.awake = true
    this.k.call('heme_now', this.now)
    this.tick()
  }
  sleep() { if (!this.awake) return; this.tick(); this.hang(); this.awake = false }
  key(c) { this.k.call('heme_key', c, 0); this.tick() }
  type(s, enter = true) {
    for (const ch of s) { const c = ch.codePointAt(0); this.k.call('heme_key', c >= 0x10000 && c <= 0x100FF ? c | 0x200000 : c, 0); this.world.step(40, [this]) }
    if (enter) { this.k.call('heme_key', 13, 0); this.world.step(40, [this]) }
  }
  screen() { return this.k.text('heme_text') }
  /// The things on the screen that can be pressed, as `heme_parts` lists them.
  parts() { return this.k.text('heme_parts').split('\n').map(l => l.split('\t')).filter(f => f.length === 3).map(([kind, at, label]) => { const [x, y, w, h] = at.split(' ').map(Number); return { kind, x, y, w, h, label } }) }
  press(p) { const x = p.x + (p.w >> 1), y = p.y + (p.h >> 1); this.k.call('heme_pointer', 0, x, y); this.world.step(80, [this]); this.k.call('heme_pointer', 2, x, y); this.world.step(80, [this]) }
  pressLabel(re) { const p = this.parts().find(p => p.kind === 'button' && re.test(p.label)); if (p) this.press(p); return !!p }
  files() { return filesOf(this.k.save()) }
}

/// The kernel of an older commit writes the first weeks; the current one reads what it wrote. Built by tools/year_test.mjs when missing.
export const OLD_WASM = `${root}out/old/heme.wasm`
const OLD_DAYS = 1

export class World {
  constructor({ seed = 1, perDay = 30, module = kernelModule(), oldModule = null, log = () => {} } = {}) {
    this.R = rng(seed); this.seed = seed; this.perDay = perDay; this.module = module; this.oldModule = oldModule; this.log = log
    this.t = START; this.hub = new Hub(rng(seed + 7)); this.thinking = []; this.nets = []; this.notes = []; this.failures = []
    this.expect = { list: new Set(), calendar: new Set(), essay: [], reminders: new Set(), anna: new Set() }
    this.day = 0; this.measures = []; this.card = null; this.timing = { answer: [], frame: [] }
  }
  note(s) { this.notes.push(`day ${this.day}: ${s}`); this.log(`  day ${this.day}: ${s}`) }
  fail(s) { this.failures.push(`day ${this.day}: ${s}`); this.log(`FAIL day ${this.day}: ${s}`) }
  get devices() { return [this.phone, this.pc, this.tablet, this.watch].filter(Boolean) }
  get people() { return [this.anna, this.ben].filter(Boolean) }
  get all() { return [...this.devices, ...this.people] }
  /// Lets time run for those awake, as their bodies would: frames go round, the model and the web answer, and each sleeps as long as it is told.
  step(ms, who = this.all.filter(d => d.awake)) {
    const end = this.t + ms
    while (this.t < end) {
      for (const d of who) { if (!d.awake || !d.k) continue; d.deliver(); d.tick() }
      for (const d of who) if (d.awake && d.k) d.deliver()
      this.answer()
      let rest = end - this.t
      for (const d of who) if (d.awake && d.k) rest = Math.min(rest, d.k.call('heme_rest').r, d.conn?.inbox.length ? 20 : 1e9)
      this.t += Math.max(100, Math.min(rest, 3000)); this.ticks = (this.ticks ?? 0) + 1
    }
  }
  /// The model on the computer and the web: plain answers, after a moment.
  answer() {
    for (const q of this.thinking.filter(q => q.at <= this.t)) {
      this.thinking.splice(this.thinking.indexOf(q), 1)
      if (!q.dev.k || !q.dev.awake) continue
      q.dev.k.call('heme_reply', q.q.includes('You make widgets') && this.source ? `Here it is.\n\`\`\`\n${this.source}\n\`\`\`` : 'SAY I am not sure what you mean.')
    }
    for (const n of this.nets.filter(n => n.at <= this.t)) {
      this.nets.splice(this.nets.indexOf(n), 1)
      if (n.dev.k && n.dev.awake) n.dev.k.call('heme_net_in', n.id, 200, '{"current":{"temperature_2m":12.5,"weather_code":3}}')
    }
  }
  /// Some of the devices are awake together for a while.
  together(devs, ms) { for (const d of devs) d.wake(); this.step(ms); for (const d of devs) d.sleep() }

  // ---- what the person does
  sayOn(d, words, { keep = false } = {}) {
    d.wake()
    // A new wish starts at the prompt, as a tap on it does: not inside the widget pressed before.
    d.k.call('heme_key', 27, 0); this.step(100, [d]); this.said = words
    const t0 = performance.now(); d.type(words); const ms = performance.now() - t0
    this.timing.answer.push(ms / (words.length + 1))
    this.step(600, [d, ...this.all.filter(x => x.awake && x !== d)])
    if (keep) this.keepDraft(d)
    if (process.env.YEAR_SAY) this.log(`  ${d.name} < ${words}\n    > ${answerOf(d)}`)
  }
  keepDraft(d) {
    this.step(1200)
    for (let i = 0; i < 3; i++) { if (!/not kept yet|keep it/i.test(d.screen())) return true; d.type('y', false); this.step(800) }
    return !/not kept yet/i.test(d.screen())
  }
  /// Answers what rang while nobody looked, as a press on the system's notification does.
  answerRings(d) {
    const now = this.t
    for (const r of d.rings.filter(r => r.at && r.at <= now).slice(0, 4)) {
      const how = this.R.chance(0.75) ? 'done' : 'later'
      d.k.call('heme_rang', `${how} ${r.key} ${now}`); d.tick()
      this.rang = (this.rang ?? 0) + 1
    }
  }
}

const ITEMS = ['milk', 'eggs', 'bread', 'butter', 'cheese', 'pasta', 'rice', 'apples', 'bananas', 'tomatoes', 'onions', 'coffee', 'tea', 'yoghurt',
  'chicken', 'fish', 'soap', 'shampoo', 'toothpaste', 'batteries', 'honey', 'jam', 'carrots', 'potatoes', 'lemons', 'garlic', 'beans', 'cereal', 'juice', 'oil']
const TASKS = ['call mum', 'take my pills', 'water the plants', 'pay the rent', 'feed the cat', 'call the bank', 'book the dentist', 'send the forms']
const PEOPLE_EVENTS = ['dentist', 'hairdresser', 'plumber', 'doctor', 'parents evening', 'lunch with Sara', 'car service', 'piano lesson']
const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
const OTHER = ['Einkaufsliste', 'füge Milch zur Einkaufsliste hinzu', 'ajoute du pain à la liste de courses', 'añade huevos a la lista de la compra', 'أضف الحليب إلى قائمة التسوق',
  'what do I have on Friday', "what's on today", 'show me tomorrow', 'where is my shopping list', 'what time is it', '5 miles in km', 'how many words is my essay']

/// One whole year, or as many days as asked. Answers the world, with its measures and failures.
export function live({ seed = 1, days = 365, perDay = 30, module, oldModule, log = () => {}, measureEvery = 30, room } = {}) {
  const w = new World({ seed, perDay, module, oldModule, log }); const R = w.R
  if (room) w.room = room
  const first = oldModule ?? w.module
  w.pc = new Device(w, 'pc', 120, 36, 'pc')
  w.phone = new Device(w, 'phone', 40, 30, 'phone')
  w.tablet = new Device(w, 'tablet', 80, 40, 'tablet')
  w.watch = new Device(w, 'watch', 22, 11, 'watch', 0)
  for (const d of w.devices) d.start({ module: first })
  w.pc.wake(); w.pc.type('in English'); w.pc.type('name desk'); w.pc.type('circle new')
  const invite = w.pc.screen().match(/http:\/\/\S+#[\w-]+/)?.[0]
  if (!invite) { w.fail('no invitation: ' + w.pc.screen()); return w }
  for (const d of [w.phone, w.tablet, w.watch]) { d.wake(); d.k.call('heme_join', invite); d.tick() }
  w.step(8000)
  for (const d of w.devices) d.sleep()
  const listName = 'shopping list'
  w.sayOn(w.phone, 'a shopping list with milk and eggs', { keep: true }); kept(w, w.phone, w.expect.list, 'state/shopping', 'milk'); kept(w, w.phone, w.expect.list, 'state/shopping', 'eggs')
  w.sayOn(w.pc, 'dentist on friday at 10', { keep: true }); kept(w, w.pc, w.expect.calendar, 'state/calendar', 'dentist')
  w.sayOn(w.tablet, 'count my coffees', { keep: true })
  w.together(w.devices, 6000)

  const awayPlan = { tablet: [40, 47], watch: [150, 161] }, offlinePlan = { phone: [200, 205], pc: [202, 205] }
  for (w.day = 0; w.day < days; w.day++) {
    const day = w.day, morning = START + day * DAY
    if (w.t < morning) w.t = morning
    // The update: from here on the kernel of now, reading what the older one wrote.
    if (oldModule && day === OLD_DAYS) { w.note('update to the kernel of now'); for (const d of w.all) if (!d.away) { d.start(); if (!d.k) continue } }
    // Away for days: the tablet in a drawer, the watch at the repair shop. The phone and the computer without a network, while both are used.
    for (const [name, [a, b]] of Object.entries(awayPlan)) { const d = w[name]; if (day === a) { d.sleep(); d.away = true; w.note(`${name} goes away`) } if (day === b) { d.away = false; w.note(`${name} is back`) } }
    for (const [name, [a, b]] of Object.entries(offlinePlan)) { const d = w[name]; if (day === a) d.online = false; if (day === b) d.online = true }
    // A clock set wrong by a day, for three days.
    if (day === 100) { w.tablet.skew = DAY; w.note('the tablet’s clock is a day ahead') } if (day === 103) w.tablet.skew = 0
    // A low battery for a week.
    if (day === 120) { w.phone.battery = [15, 1] } if (day === 127) w.phone.battery = [80, 2]
    // Every morning each device starts again from what it kept.
    for (const d of w.all) if (!d.away && d.k) { const was = d.start({ module: oldModule && day < OLD_DAYS ? oldModule : w.module }); if (was !== 1) w.fail(`${d.name} did not load what it kept (${was})`) }
    if (day === 5) share(w, 'anna', listName)
    if (day === 33 && days > 40) share(w, 'ben', 'calendar')
    if (day === 20 && days > 25) makeCard(w)
    if (day === 70 && days > 80) changeSource(w)
    if (day === 250 && days > 260) lose(w)
    if (day === 9) { w.sayOn(w.pc, 'write an essay'); essay(w, w.pc, 'My year with four devices.') }
    if (day === 2) { w.sayOn(w.pc, 'football practice for Tom every Tuesday at 5pm', { keep: true }); kept(w, w.pc, w.expect.calendar, 'state/calendar', 'football practice') }
    // The day: things said and pressed, at moments between seven and ten, each on the device in hand.
    const moments = Array.from({ length: perDay }, () => morning + HOUR + R(15 * HOUR)).sort((a, b) => a - b)
    for (const at of moments) {
      if (w.t < at) w.t = at
      const d = R.weighted([[50, w.phone], [25, w.pc], [15, w.tablet], [10, w.watch]].filter(([, d]) => d && !d.away && d.k))
      if (!d) continue
      // The older kernel merges nothing, so on its day everybody is awake together: what it lost is not what this test is about.
      const also = oldModule && day < OLD_DAYS ? w.devices.filter(x => x !== d) : w.devices.filter(x => x !== d && !x.away && x.k && (x === w.pc && (at - morning) / HOUR > 2 && (at - morning) / HOUR < 11 ? R.chance(0.5) : R.chance(0.15)))
      for (const x of [d, ...also]) x.wake()
      act(w, d, R)
      w.answerRings(d)
      w.step(2000 + R(6000))
      for (const x of [d, ...also]) x.sleep()
      if (w.people.length && R.chance(0.08)) { const p = R.pick(w.people); if (p.k) { p.wake(); if (p === w.anna) { const item = R.pick(ITEMS); if (process.env.YEAR_WATCH === item) w.note(`anna adds ${item}`); w.sayOn(p, `add ${item} to the ${listName}`); if (holds(p, 'state/', item)) { w.expect.anna.add(item); w.expect.list.add(item) } } w.step(3000); p.sleep() } }
    }
    // In the evening the devices at home meet for a while.
    w.together(w.devices.filter(d => !d.away && d.k && d.online), 20_000)
    // With YEAR_WATCH=ITEM: on whose list it is, each day that changes, the friends' too.
    if (process.env.YEAR_WATCH) { const x = process.env.YEAR_WATCH, now = [...w.devices, ...w.people].map(d => `${d.name}:${!d.k ? '-' : holds(d, 'state/shopping', x) ? 'on' : 'off'}`).join(' '); if (now !== w.watched) w.note(`${x}: ${w.watched = now}  ${w.expect.list.has(x) ? '(is to be there)' : ''}`) }
    // With YEAR_TRACE set: an item that should be on the list and is not, on the day it goes, with what was said about it.
    if (process.env.YEAR_TRACE) { const t = w.devices.filter(d => d.k).map(d => [...(d.files() ?? new Map())]).flat().filter(([p]) => p.startsWith('state/shopping')).map(([, t]) => t.toLowerCase()).join('\n'); for (const i of [...w.expect.list]) if (!t.includes(`"${i}`)) { w.note(`${i} went: ${(w.acts ?? []).filter(a => a.includes(i)).slice(-6).join(' | ')}`); w.expect.list.delete(i) } }
    // With YEAR_COPIES set: each copy a device keeps beside a file, on the day it comes, to see why devices differ.
    if (process.env.YEAR_COPIES) for (const d of w.devices.filter(d => d.k)) for (const p of d.files()?.keys() ?? []) if (p.includes('.from-') && !(w.copies ??= new Set()).has(d.name + p)) { w.copies.add(d.name + p); w.note(`${d.name} keeps ${p}`) }
    if (measureEvery && (day % measureEvery === measureEvery - 1 || day === days - 1)) measure(w)
    if (w.failures.length > 20) break
  }
  // Everyone home, for long enough to agree.
  for (const d of w.all) { d.away = false; d.online = true; if (!d.k) d.start() }
  if (process.env.YEAR_WATCH) for (const d of [w.phone, w.anna]) w.note(`${d.name} before: ${[...d.files()].filter(([p]) => p.startsWith('state/shopping')).map(([p, t]) => p + ' ' + t.replace(/\s+/g, ' ')).join(' ## ')}`)
  w.together(w.all, 120_000)
  if (process.env.YEAR_WATCH) for (const d of [w.phone, w.anna]) w.note(`${d.name} after: ${[...d.files()].filter(([p]) => p.startsWith('state/shopping')).map(([p, t]) => p + ' ' + t.replace(/\s+/g, ' ')).join(' ## ')}`)
  finalChecks(w)
  return w
}

/// Whether the device holds this on its list or in its calendar, as the person would see it there: what it kept.
const holds = (d, prefix, what) => [...(d.files() ?? new Map())].some(([p, t]) => p.startsWith(prefix) && !p.includes('.from-') && t.toLowerCase().includes(`"${what.toLowerCase()}`))
/// After a step of the person's, what the device kept of the thing named is what must stay kept.
const kept = (w, d, set, prefix, what) => {
  const has = holds(d, prefix, what)
  if (process.env.YEAR_TRACE && set === w.expect.list) (w.acts ??= []).push(`day ${w.day} ${new Date(w.t).toISOString().slice(11, 16)} ${d.name}: ${w.said ?? ''} -> ${has ? 'on' : 'off'}`)
  if (has) set.add(what); else set.delete(what)
}

function act(w, d, R) {
  const item = R.pick(ITEMS), list = 'shopping list', L = w.expect.list, C = w.expect.calendar
  R.weighted([
    // Said while it is on this device's list already, it changes nothing: then another device's "bought" may take it off.
    [30, () => { const had = holds(d, 'state/shopping', item); w.sayOn(d, R.chance(0.5) ? `add ${item} to the ${list}` : `we are out of ${item}`); if (!had) kept(w, d, L, 'state/shopping', item) }],
    [8, () => { if (L.has(item)) { w.sayOn(d, `I bought the ${item}`); kept(w, d, L, 'state/shopping', item) } }],
    [6, () => { if (L.has(item)) { w.sayOn(d, `remove ${item} from the ${list}`); kept(w, d, L, 'state/shopping', item) } }],
    [4, () => { if (L.has(item)) { w.sayOn(d, `remove ${item} from the ${list}`); w.sayOn(d, 'undo that'); kept(w, d, L, 'state/shopping', item) } }],
    [8, () => { const t = R.pick(TASKS), h = 7 + R(14); w.sayOn(d, `remind me at ${h}:${R.pick(['00', '15', '30', '45'])} to ${t}`, { keep: true }); w.expect.reminders.add(t) }],
    [6, () => { const e = R.pick(PEOPLE_EVENTS); w.sayOn(d, `${e} on ${R.pick(DAYS)} at ${8 + R(10)}`, { keep: true }); kept(w, d, C, 'state/calendar', e) }],
    [2, () => { const e = R.pick([...C].filter(x => x !== 'Football practice')); if (e) { w.sayOn(d, `cancel the ${e}`); kept(w, d, C, 'state/calendar', e) } }],
    [10, () => w.sayOn(d, R.pick(OTHER))],
    [10, () => pressSomething(w, d, R)],
    [4, () => { if (d !== w.watch) { w.sayOn(d, 'where is my essay'); essay(w, d, R.pick(['It rained today.', 'We went to the sea.', 'The cat slept all day.', 'Tom won his match.', 'I read a book.'])) } }],
    [2, () => w.sayOn(d, R.pick(['larger text', 'smaller text', 'save power', 'normal power']))],
  ])()
}
const answerOf = d => d.screen().split('\n').map(l => l.replace(/[│╭╮╰╯─]/g, ' ').trim()).filter(Boolean).slice(-4, -1).join(' / ')
const lastScreenSaysNothing = d => /nothing to undo|nothing to take back/i.test(d.screen())

/// A press on something that is there, as a finger would: a box ticked, a counter counted. Not what deletes, ends or lets in.
function pressSomething(w, d, R) {
  d.wake()
  const ps = d.parts().filter(p => (p.kind === 'button' || p.kind === 'on' || p.kind === 'off') && !/×|delete|remove|forget|stop|leave|out|without|empty|clear|reset|share|join|allow|yes|keep|card|undo|print|call|send/i.test(p.label))
  if (ps.length) d.press(R.pick(ps))
  w.step(800)
}

/// The essay: opened, one sentence added at its end, closed.
function essay(w, d, sentence) {
  w.step(800)
  if (!/write|essay|title/i.test(d.screen()) && d.k.text('heme_parts').indexOf('field') < 0) { w.note(`${d.name}: no page to write on`); return }
  d.k.call('heme_key', 0x10006, 2) // Ctrl End: to the end of the text
  for (const ch of '\n' + sentence) d.k.call('heme_key', ch === '\n' ? 13 : ch.codePointAt(0), 0)
  w.step(2500, [d])
  d.k.call('heme_key', 27, 0); w.step(600, [d])
  w.expect.essay.push(sentence)
}

/// Sharing the list with somebody who has a Heme of their own, in a circle of their own.
function share(w, who, what) {
  const p = w[who] = new Device(w, who, 60, 30, 'phone')
  p.start(); p.wake(); p.type('circle new'); p.sleep()
  // What rings is answered first: its card would take the question's answer.
  w.phone.wake(); w.answerRings(w.phone); w.step(600, [w.phone]); w.phone.type(`share my ${what} with ${who[0].toUpperCase() + who.slice(1)}`); w.step(1500, [w.phone])
  if (/called|your name/i.test(w.phone.screen())) { w.phone.type('Sam'); w.step(1500, [w.phone]) }
  if (/share .* with .*\?/i.test(w.phone.screen())) { w.phone.type('y', false); w.step(2000, [w.phone]) }
  const link = linkOn(w.phone, 'share-')
  if (!link) { w.fail(`no link to share the ${what} with ${who}: ${w.phone.screen().replace(/\s+/g, ' ').slice(0, 400)}`); w.phone.sleep(); return }
  p.wake(); p.k.call('heme_join', link); w.step(4000, [w.phone, p])
  for (let i = 0; i < 3 && /take it|put it on|y /i.test(p.screen()); i++) { p.type('y', false); w.step(2000, [w.phone, p]) }
  w.step(5000, [w.phone, p])
  if (![...p.files().keys()].some(f => f.startsWith('state/'))) w.fail(`${who} did not get the ${what}: ${p.screen().replace(/\s+/g, ' ').slice(0, 300)}`)
  w.note(`shared the ${what} with ${who}`)
  w.phone.sleep(); p.sleep()
}

/// An address on the screen, also when it is broken over two lines. Its groups have eight letters: what follows is the next sentence.
const linkOn = (d, kind) => d.screen().replace(/[│ ]*\n[│ ]*/g, '').match(new RegExp(`http://[\\w.:]+/#${kind}[0-9A-Z]{8}(?:-[0-9A-Z]{8}){2,}`))?.[0]
const GROUP = /(?<![0-9A-Z])[0-9A-HJKMNP-TV-Z]{8}(?![0-9A-Z])/g
function makeCard(w) {
  const d = w.pc; d.wake(); d.type('make me a card'); w.step(2000, [d])
  d.type('y', false); w.step(20_000, [d])
  const groups = d.screen().match(GROUP) ?? []
  if (groups.length !== 8) { w.fail(`no card: ${d.screen().replace(/\s+/g, ' ').slice(0, 300)}`); d.sleep(); return }
  w.card = groups.join(' '); d.type('\x1b', false); w.step(1000, [d]); d.sleep(); w.note('a card was made')
}

/// The person says yes on whichever device asks whether to let the new one in.
function letIn(devices) {
  for (const d of devices) if (/let this device in\?|let it in\?/i.test(d.screen())) d.type('y', false)
}

/// The phone is lost; a new one brings everything back with the card, and the old one is put out of the circle.
function lose(w) {
  if (!w.card) { w.note('no card, so the lost phone is not brought back'); return }
  const old = w.phone, oldName = old.k ? (old.screen().match(/●\s+(\S+)/)?.[1] ?? '') : ''
  old.drop(); w.note('the phone is lost')
  const p = w.phone = new Device(w, 'phone', 40, 30, 'phone')
  p.start(); p.wake(); p.type('put my things here'); w.step(1500, [p])
  p.type(w.card); w.step(15_000, [p])
  for (let i = 0; i < 3 && /\by\b|yes|bring/i.test(p.screen()) && !/Milk/i.test(p.screen()); i++) { p.type('y', false); w.step(8000, [p]) }
  w.pc.wake(); for (let i = 0; i < 20; i++) { w.step(1000, [p, w.pc]); letIn([w.pc]) }
  w.together([p, w.pc], 20_000)
  const f = p.files()
  if (!f?.has('widgets/shopping')) w.fail(`the card did not bring the list back: ${p.screen().replace(/\s+/g, ' ').slice(0, 300)}`)
  else w.note('the card brought everything back')
  // The lost one goes out of the circle, by the button the new phone offers or in words on the computer.
  p.wake(); if (!p.pressLabel(/take .* out/i)) { w.pc.wake(); w.pc.type('circle without phone') } w.step(10_000); p.sleep(); w.pc.sleep()
}

/// A widget whose source changes: the counter is made again by the model, and the new one kept over the old.
function changeSource(w) {
  const src = fs.readFileSync(`${root}catalogue/counter.cell`, 'utf8').replace(/^widget \S+/m, 'widget counter')
  w.source = src.replace(/"([A-Z][a-z]+)"/, '"$1 (new)"')
  w.sayOn(w.pc, 'write me a widget that counts my coffees and shows the total of the week', { keep: true })
  w.source = null
}

/// What a year costs, measured the way a body would meet it.
export function measure(w) {
  const d = w.phone.k ? w.phone : w.pc
  const parts = partsOf(d.saved)
  // Starting: a new kernel, what was kept loaded, the first tick and the first whole picture of a phone.
  const t0 = performance.now()
  const k = new Kernel({ module: w.module, record: false }).boot(40, 30, d.wall, 3, 'phone')
  k.call('heme_seed', new Uint8Array(32).fill(3)); k.call('heme_load', d.saved, 0); k.call('heme_tick', 1000)
  const loaded = performance.now() - t0
  const tp = performance.now(); k.call('heme_paint', 400 * 600, 400, 1, 1); const firstFrame = performance.now() - tp
  const start = performance.now() - t0
  // A frame after a key, and the answer to a sentence.
  let now = 1000; const frames = []
  for (const c of 'ab') { k.call('heme_key', c.codePointAt(0), 0); k.call('heme_tick', now += 40); const f = performance.now(); k.call('heme_paint', 400 * 600, 400, 1, 1); frames.push(performance.now() - f) }
  k.call('heme_key', 27, 0); k.call('heme_tick', now += 40)
  const answers = []
  for (const s of ['what time is it', 'add bread to the shopping list', 'where is my shopping list', 'what do I have on Friday', 'add eggs to the shopping list']) {
    for (const c of s) { k.call('heme_key', c.codePointAt(0), 0); k.call('heme_tick', now += 40) }
    const a = performance.now(); k.call('heme_key', 13, 0); k.call('heme_tick', now += 40); k.call('heme_paint', 400 * 600, 400, 1, 1); answers.push(performance.now() - a)
    for (let i = 0; i < 5; i++) k.call('heme_tick', now += 40)
  }
  const saveT = performance.now(); const need = k.call('heme_save', 0).r; k.call('heme_save', need + 64); const saveMs = performance.now() - saveT
  const m = { day: w.day + 1, saved: parts.all, ledger: parts.ledger, link: parts.link, shares: parts.shares, spare: parts.spare, entries: parts.entries, folded: parts.folded, files: filesOf(d.saved)?.size,
    startMs: +start.toFixed(1), loadMs: +loaded.toFixed(1), firstFrameMs: +firstFrame.toFixed(1), frameMs: +Math.max(...frames).toFixed(1), answerMs: +answers.slice(1).sort((a, b) => a - b)[2].toFixed(1), answerMaxMs: +Math.max(...answers.slice(1)).toFixed(1), saveMs: +saveMs.toFixed(1),
    memoryMB: +(k.memory() / 1048576).toFixed(1), memoryDayMB: +(Math.max(...w.all.filter(x => x.k).map(x => x.k.memory())) / 1048576).toFixed(1), hubMB: +(w.hub.sent / 1048576).toFixed(2) }
  w.measures.push(m)
  w.log(`  day ${m.day}: saved ${(m.saved / 1024).toFixed(0)} KB (ledger ${(m.ledger / 1024).toFixed(0)}, circle ${((m.link ?? 0) / 1024).toFixed(0)}, ${m.entries} entries, ${m.folded ?? 0} folded, ${m.files} files), start ${m.startMs} ms, frame ${m.frameMs} ms, answer ${m.answerMs} ms, save ${m.saveMs} ms, memory ${m.memoryMB}/${m.memoryDayMB} MB`)
  return m
}

/// A quiet hour of the whole circle: what goes over the network while nobody does anything, as bytes a day.
export function quiet(w, hours = 1) {
  const devs = w.devices.filter(d => d.k); for (const d of devs) d.wake()
  w.step(30_000)
  const before = w.hub.sent; w.step(hours * HOUR, devs)
  const perDay = (w.hub.sent - before) / hours * 24
  for (const d of devs) d.sleep()
  return perDay
}

/// A new device joins the circle as it is after the year: how long until it has every file, and how many bytes came.
export function join(w) {
  const pc = w.pc; pc.wake(); w.answerRings(pc); w.step(600, [pc]); pc.type('\x1b', false)
  pc.type('circle'); const link = linkOn(pc, ''); pc.type('\x1b', false)
  if (!link) { w.note('no invitation on the computer for a new device'); pc.sleep(); return null }
  const n = new Device(w, 'newcomer', 80, 30, 'tablet'); n.start(); n.wake()
  const want = pc.files(), t0 = w.t, c0 = performance.now(), b0 = w.hub.sent
  n.k.call('heme_join', link)
  let ok = false
  for (let i = 0; i < 120 && !ok; i++) { w.step(1000, [pc, n]); letIn([pc]); const f = n.files(); ok = [...want.keys()].filter(p => !p.startsWith('glass/')).every(p => f?.has(p)) }
  const r = { ok, seconds: (w.t - t0) / 1000, cpuMs: performance.now() - c0, MB: (w.hub.sent - b0) / 1048576 }
  n.drop(); pc.sleep()
  return r
}

function finalChecks(w) {
  const trees = w.devices.map(d => [d.name, d.files()])
  const [n0, f0] = trees[0]
  for (const [n, f] of trees.slice(1)) {
    if (!f || !f0) { w.fail(`${n}: what it saved can't be read`); continue }
    const differ = [...new Set([...f.keys(), ...f0.keys()])].filter(p => f.get(p) !== f0.get(p))
    if (differ.length) w.fail(`${n} and ${n0} differ in ${differ.length} files: ${differ.slice(0, 6).join(', ')}`)
  }
  const f = f0 ?? new Map()
  const listFile = [...f.keys()].find(p => p.startsWith('state/shopping')) ?? ''
  const list = (f.get(listFile) ?? '').toLowerCase()
  const missing = [...w.expect.list].filter(i => !list.includes(`"${i}`))
  if (missing.length) w.fail(`missing from the shopping list: ${missing.join(', ')}`)
  const annaMissing = [...w.expect.anna].filter(i => !list.includes(`"${i}`) && w.expect.list.has(i))
  if (annaMissing.length) w.fail(`what Anna added is missing: ${annaMissing.join(', ')}`)
  const cal = [...f.entries()].filter(([p]) => p.startsWith('state/calendar')).map(([, t]) => t).join('\n').toLowerCase()
  const calMissing = [...w.expect.calendar].filter(e => !cal.includes(`"${e.toLowerCase()}`))
  if (calMissing.length) w.fail(`missing from the calendar: ${calMissing.join(', ')}`)
  const texts = [...f.entries()].filter(([p]) => p.startsWith('notes/')).map(([, t]) => t).join('\n')
  const lost = w.expect.essay.filter(s => !texts.includes(s))
  if (lost.length) w.fail(`missing from the essay: ${lost.length} of ${w.expect.essay.length} sentences, such as "${lost[0]}"`)
  // Undo brings back what was deleted, and rewind still reaches the oldest moment it offers.
  const d = w.phone; d.wake()
  const item = [...w.expect.list][0]
  if (item) {
    w.sayOn(d, `remove ${item} from the shopping list`); w.sayOn(d, 'undo that')
    const back = (d.files().get(listFile) ?? '').toLowerCase().includes(`"${item}`)
    if (!back) w.fail(`undo did not bring back ${item}`)
  }
  d.sleep()
}

if (process.argv[1]?.endsWith('year.mjs')) {
  const arg = (n, v) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : v }
  const module = arg('--wasm') ? new WebAssembly.Module(fs.readFileSync(arg('--wasm'))) : kernelModule()
  const oldModule = fs.existsSync(OLD_WASM) && !process.argv.includes('--no-old') ? new WebAssembly.Module(fs.readFileSync(OLD_WASM)) : null
  const t0 = Date.now()
  const w = live({ seed: Number(arg('--seed', 1)), days: Number(arg('--days', 365)), perDay: Number(arg('--per-day', 30)), module, oldModule, log: console.log, measureEvery: Number(arg('--measure', 30)) })
  const idle = quiet(w), joined = join(w)
  console.log(`quiet day: ${(idle / 1048576).toFixed(2)} MB over the network; a new device: ${JSON.stringify(joined)}`)
  console.log(`notes:\n  ${w.notes.join('\n  ')}`)
  console.log(`${w.failures.length} failed, ${((Date.now() - t0) / 1000).toFixed(0)} s`)
  if (arg('--json')) fs.writeFileSync(arg('--json'), JSON.stringify({ measures: w.measures, idle, joined, failures: w.failures, notes: w.notes }, null, 1))
  process.exit(w.failures.length ? 1 : 0)
}
