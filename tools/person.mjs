// One person at one device, for tests that play somebody: the real kernel in Node, with typed sentences,
// taps beside things, a held finger, a pretended web and AI, the screen as text and as a picture.
import fs from 'fs'
import zlib from 'zlib'
import path from 'path'
const root = path.resolve(import.meta.dirname, '..')
// HEME_WASM names another kernel, to compare two.
const bytes = fs.readFileSync(process.env.HEME_WASM ?? `${root}/out/heme.wasm`)
const utf8 = new TextEncoder(), plain = new TextDecoder()
// Compiled once: many tests start hundreds of people.
let compiled = null

const crcs = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0 })
const crc = b => { let c = ~0; for (const x of b) c = crcs[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0 }
const chunk = (kind, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length); b.write(kind, 4); data.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + data.length)), 8 + data.length); return b }
/// A PNG from pixels as the kernel paints them: red, green, blue and one byte more.
export function png(px, w, h) {
  const rows = Buffer.alloc((w * 4 + 1) * h)
  for (let y = 0; y < h; y++) { Buffer.from(px.buffer, px.byteOffset + y * w * 4, w * 4).copy(rows, y * (w * 4 + 1) + 1); for (let x = 0; x < w; x++) rows[y * (w * 4 + 1) + 4 + x * 4] = 255 }
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head.set([8, 6, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}

/// `o`: cols, rows, body ("browser", "android", "wear", "pc"), powers, zone (minutes east), round, wall (ms),
/// web (address -> text, or nothing for a net that fails), model (question -> answer), saved (what `save` gave, to start again from it).
export async function person(o = {}) {
  const { cols = 100, rows = 34, body = 'pc', powers = 0, zone = 0, round = false, wall = 1_797_750_000_000 } = o
  const instance = await WebAssembly.instantiate(compiled ??= await WebAssembly.compile(bytes), {})
  const e = instance.exports; e.__wasm_call_ctors?.()
  const give = b => { const p = e.blood_alloc(Math.max(16, b.length), 16) >>> 0; new Uint8Array(e.memory.buffer).set(b, p); return p }
  const name = utf8.encode(body)
  const h = e.heme_boot(cols, rows, BigInt(wall), powers, give(name), name.length)
  const seed = Uint8Array.from({ length: 32 }, (_, i) => i * 7 + 3); e.heme_seed(h, give(seed), 32)
  const saved = o.saved ?? new Uint8Array(0)
  e.heme_load(h, give(saved), saved.length, 0); e.heme_zone(h, zone + 1440)
  if (round) e.heme_shape(h, 1)
  const cap = 1 << 20, buf = e.blood_alloc(cap, 16) >>> 0
  const outBytes = f => { const n = f(h, buf, cap); return Uint8Array.from(new Uint8Array(e.memory.buffer, buf, n)) }
  const out = f => plain.decode(outBytes(f))
  let now = 1000
  const shots = {}
  const p = {
    e, h, cols, rows, asked: [], fetched: [], opened: [], sheets: [],
    /// Lets time pass, and answers what the kernel asks of the web and of an AI meanwhile.
    tick(n = 1) {
      let r = 0
      while (n-- > 0) {
        now += 40; r = e.heme_tick(h, BigInt(now))
        // A model that answers nothing yet (null) is one that takes its time: `reply` hands the answer in later.
        if (r & 2) { const q = out(e.heme_outbox); if (q) { p.asked.push(q); const said = o.model ? o.model(q) : 'FAIL no AI here'; if (said != null) p.reply(said) } }
        if (r & 64) for (let q; (q = out(e.heme_net_out));) {
          const at = q.indexOf('\n'), id = +q.slice(0, at), url = q.slice(at + 1); p.fetched.push(url)
          const a = o.web?.(url), b = utf8.encode(a ?? 'no connection'); e.heme_net_in(h, id, a == null ? 0 : 200, give(b), b.length)
        }
        // A helper of the body, such as `meaning`: o.job(kind, bytes, id) gives [status, answer], or nothing for none,
        // or null for one that answers later through e.heme_job_in with that id.
        if (r & 512 && o.job) for (let q; (q = outBytes(e.heme_job_out)).length;) {
          const nl = q.indexOf(10), [id, kind] = plain.decode(q.subarray(0, nl)).split(' '), got = kind === 'stop' ? null : o.job?.(kind, q.subarray(nl + 1), +id), a = got === null ? null : got ?? [0, 'no helper here']
          if (a) { const b = typeof a[1] === 'string' ? utf8.encode(a[1]) : a[1]; e.heme_job_in(h, +id, a[0], give(b), b.length) }
        }
        // An address to open; "print:" means a sheet waits, which a body hands to its printing.
        if (r & 16384) { const at = out(e.heme_open); if (at === 'print:') p.sheets.push(out(e.heme_sheet)); else if (at) p.opened.push(at) }
      }
      return r
    },
    reply(said) { const a = utf8.encode(said); e.heme_reply(h, give(a), a.length) },
    wait(ms) { return p.tick(Math.ceil(ms / 40)) },
    key(c, mods = 0) { e.heme_key(h, c, mods); return p.tick() },
    type(s) { for (const c of s) p.key(c === '\n' ? 13 : c.codePointAt(0)); p.tick(3); return p },
    say(s) { return p.type(s + '\n') },
    /// Text as a body pastes it: every letter at once, and only then the clock.
    paste(s) { for (const c of s) e.heme_key(h, c === '\n' ? 13 : c.codePointAt(0), 0); return p.tick(3) },
    text() { return out(e.heme_text) },
    parts() { return out(e.heme_parts) },
    /// Where words are: the cell of their first letter, or nothing.
    find(re, last = false) { const lines = p.text().split('\n'); for (let k = 0; k < lines.length; k++) { const y = last ? lines.length - 1 - k : k, m = re.exec(lines[y]); if (m) return [[...lines[y].slice(0, m.index)].length, y, [...m[0]].length] } return null },
    down(x, y) { e.heme_pointer(h, 0, x, y); p.tick() }, up(x, y) { e.heme_pointer(h, 2, x, y); p.tick(2) },
    move(x, y) { e.heme_pointer(h, 1, x, y); p.tick() },
    tap(x, y) { p.down(x, y); p.up(x, y); return p },
    // A finger that lands, slides a cell and lets go a little later: somebody whose hand shakes.
    shaky(x, y, sx = 1, sy = 0, ms = 250) { p.down(x, y); p.wait(ms / 2); p.move(Math.max(0, x + sx), Math.max(0, y + sy)); p.wait(ms / 2); p.up(Math.max(0, x + sx), Math.max(0, y + sy)); return p },
    /// A finger on the middle of some words, or `dx`, `dy` cells beside it. False when they aren't there.
    press(re, dx = 0, dy = 0, last = false) { const at = p.find(re, last); if (!at) return false; p.tap(Math.max(0, at[0] + Math.floor(at[2] / 2) + dx), Math.max(0, at[1] + dy)); return true },
    hold(x, y, ms = 900) { p.down(x, y); p.wait(ms); p.up(x, y); return p },
    shows(re) { return re.test(p.text()) },
    /// What a body would keep on its disk, to start the same person again: a reload.
    save() {
      const need = e.heme_save(h, buf, 0), at = e.blood_alloc(need + 64, 16) >>> 0, n = e.heme_save(h, at, need + 64)
      const b = Uint8Array.from(new Uint8Array(e.memory.buffer, at, n)); e.blood_free(at, need + 64); return b
    },
    /// A link opened on the device: an invitation, something shared, or a widget.
    join(link) { const b = utf8.encode(link); e.heme_join(h, give(b), b.length); return p.tick(3) },
    /// A picture of the screen, as a body would show it, with `cell` pixels to a column. `only` is the first row of it and the one after the last.
    shot(file, cell = 10, only = [0, rows]) {
      // The same pixels for every picture of one size, as a body keeps them: the kernel paints only what changed.
      const w = cols * cell, ht = rows * 2 * cell, px = (shots[cell] ??= e.blood_alloc(w * ht * 4, 16) >>> 0)
      // What changes fades from one frame to the next, so a single frame would show the middle of it.
      const frame = () => e.heme_paint(h, px, w * ht, w, cell < 10 ? 1 : cell, 1)
      for (let i = 0; i < 10; i++) { frame(); p.tick(3) }
      frame()
      fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, png(new Uint8Array(e.memory.buffer, px + only[0] * 2 * cell * w * 4, w * (only[1] - only[0]) * 2 * cell * 4), w, (only[1] - only[0]) * 2 * cell))
    },
  }
  p.tick(3)
  return p
}
