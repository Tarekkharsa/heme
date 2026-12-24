// Record and replay of the kernel's border. The kernel is deterministic: the same calls give the same picture and the
// same ledger, so a session is a file of calls, and a crash is a file that crashes. docs/DESIGN.md, "Record and replay".
//
//   node tools/replay.mjs FILE              plays it again and says whether everything came out the same
//   node tools/replay.mjs --shrink FILE OUT keeps the fewest calls that still crash the same way
//   node tools/replay.mjs --blood FILE NAME writes it as a kernel test, which names the expression that traps
//
// A recording holds everything that went in, also what was typed, said and loaded: nothing records unless asked.
import fs from 'fs'
import crypto from 'crypto'

// What each export takes after the handle: u 32 bits, w 64 bits, b bytes in, o bytes out, p pixels out.
export const BORDER = {
  heme_load: 'bu', heme_resize: 'uu', heme_shape: 'u', heme_key: 'uu', heme_touch: 'uu', heme_tick: 'w', heme_rest: '',
  heme_letters: '', heme_now: 'w', heme_strain: 'uuu', heme_battery: 'uu', heme_paint: 'puuu', heme_text: 'o', heme_ansi: 'o',
  heme_save: 'o', heme_log_out: 'o', heme_note: 'b', heme_outbox: 'o', heme_reply: 'b', heme_seed: 'b', heme_zone: 'u',
  heme_hub: 'b', heme_join: 'b', heme_pointer: 'uuu', heme_typing: 'uu', heme_dial: 'o', heme_linked: 'u', heme_link_out: 'o',
  heme_link_in: 'b', heme_net_out: 'o', heme_net_in: 'uub', heme_open: 'o', heme_sheet: 'o', heme_parts: 'o', heme_rings: 'o', heme_rang: 'b',
  heme_hear: 'b', heme_play_out: 'o', heme_job_out: 'o', heme_job_in: 'uub', heme_unlocked: 'u', heme_guest: 'uuuub',
  heme_guest_programs: 'b', heme_guest_out: 'o', heme_copy: 'uo', heme_machine_out: 'o', heme_machine_in: 'b', heme_media_out: 'o', heme_media_in: 'b', heme_pictures: 'o',
  heme_leaving: 'u',
}
// Exports that answer how many bytes they wrote, or would need.
const WROTE = new Set(['heme_text', 'heme_ansi', 'heme_save', 'heme_log_out', 'heme_outbox', 'heme_dial', 'heme_link_out', 'heme_net_out',
  'heme_open', 'heme_sheet', 'heme_parts', 'heme_rings', 'heme_play_out', 'heme_job_out', 'heme_guest_out', 'heme_copy', 'heme_media_out', 'heme_pictures'])
const GUARD = 64 // bytes on each side of a picture, which no paint may touch

export const sha = b => crypto.createHash('sha256').update(b).digest('hex').slice(0, 16)
const utf8 = new TextDecoder('utf-8', { fatal: true })
export const asText = b => { try { const s = utf8.decode(b); return Buffer.from(s).equals(Buffer.from(b)) ? s : null } catch { return null } }
const enc = b => { const s = asText(b); return s !== null ? { t: s } : { b: Buffer.from(b).toString('base64') } }
const dec = v => v.t !== undefined ? new TextEncoder().encode(v.t) : new Uint8Array(Buffer.from(v.b, 'base64'))

export class Trap extends Error {}

let compiled = null
export const kernelModule = (path = new URL('../out/heme.wasm', import.meta.url)) =>
  compiled ??= new WebAssembly.Module(fs.readFileSync(path))

/// One kernel, driven call by call. Every call is kept in `calls` when `record` is on.
export class Kernel {
  constructor({ module = kernelModule(), record = true } = {}) {
    this.e = new WebAssembly.Instance(module, {}).exports; this.e.__wasm_call_ctors?.()
    this.record = record; this.calls = []; this.h = null; this.dead = null
    this.outs = new Map(); this.pic = null; this.lastPaint = null; this.slowest = { ms: 0, name: '' }
  }
  get mem() { return new Uint8Array(this.e.memory.buffer) }
  alloc(n) { return this.e.blood_alloc(Math.max(16, n), 16) >>> 0 }
  /// Blood's record of the last trap: its kind, and numbers that tell one place from another.
  trapWhy() {
    try { const p = this.e.__blood_last_trap_ptr?.() >>> 0; if (!p) return ''; const v = new Uint32Array(this.e.memory.buffer, p, 3); return `trap ${v[0]} at ${v[1]}:${v[2].toString(16)}` } catch { return '' }
  }
  boot(cols, rows, wall, powers, body) {
    const b = typeof body === 'string' ? new TextEncoder().encode(body) : body
    if (this.record) this.calls.push({ c: 'heme_boot', a: [cols, rows, Number.isSafeInteger(Number(wall)) ? Number(wall) : BigInt(wall).toString(), powers, enc(b)] })
    const p = this.alloc(b.length); this.mem.set(b, p)
    this.h = this.guard(() => this.e.heme_boot(cols >>> 0, rows >>> 0, BigInt(wall), powers >>> 0, p, b.length))
    this.e.blood_free(p, Math.max(16, b.length))
    return this
  }
  guard(f) {
    if (this.dead) throw this.dead
    try { return f() } catch (err) {
      if (!(err instanceof WebAssembly.RuntimeError || err instanceof RangeError)) throw err
      this.dead = new Trap(`${err.message}: ${this.trapWhy()}`)
      throw this.dead
    }
  }
  /// Calls one export. Bytes go in as Uint8Array or text, out buffers as their size. Answers
  /// { r, out } where out is what was written, or for a picture its pixels.
  call(name, ...args) {
    const kinds = BORDER[name]; if (kinds === undefined) throw new Error('no such export ' + name)
    const raw = [this.h], free = [], rec = []
    let out = null, pic = null
    for (let i = 0; i < kinds.length; i++) {
      const k = kinds[i], v = args[i]
      if (k === 'u') { raw.push(v >>> 0); rec.push(v >>> 0) }
      else if (k === 'w') { raw.push(BigInt.asUintN(64, BigInt(v))); rec.push(Number.isSafeInteger(Number(v)) ? Number(v) : BigInt.asUintN(64, BigInt(v)).toString()) }
      else if (k === 'b') {
        const b = v instanceof Uint8Array ? v : new TextEncoder().encode(String(v))
        const p = this.alloc(b.length); this.mem.set(b, p); raw.push(p, b.length); free.push([p, b.length]); rec.push(enc(b))
      }
      else if (k === 'o') {
        if (!this.outs.has(v)) this.outs.set(v, this.alloc(v))
        out = [this.outs.get(v), v]; raw.push(out[0], v); rec.push({ o: v })
      }
      else if (k === 'p') {
        // One picture, as a body keeps one and paints the changes into it. A new size is a new picture.
        if (this.pic?.[1] !== v) {
          if (this.pic) this.e.blood_free(this.pic[0], Math.max(16, this.pic[1] * 4 + 2 * GUARD))
          const p = this.alloc(v * 4 + 2 * GUARD); this.mem.fill(0xA5, p, p + v * 4 + 2 * GUARD); this.mem.fill(0, p + GUARD, p + GUARD + v * 4); this.pic = [p, v]
        }
        pic = [this.pic[0] + GUARD, v]; raw.push(pic[0], v); rec.push({ p: v })
      }
    }
    const entry = { c: name, a: rec }
    if (this.record) this.calls.push(entry)
    let r
    const t0 = performance.now()
    try { r = this.guard(() => this.e[name](...raw)) } finally { if (!this.dead) for (const [p, n] of free) this.e.blood_free(p, Math.max(16, n)) }
    if (performance.now() - t0 > this.slowest.ms) this.slowest = { ms: performance.now() - t0, name }
    if (typeof r === 'bigint') r = Number(r)
    if (r !== undefined) entry.r = r >>> 0
    let written = null
    if (out && WROTE.has(name)) { const n = Math.min(r >>> 0, out[1]); written = this.mem.slice(out[0], out[0] + n); if (n) entry.w = sha(written) }
    if (pic) {
      const m = this.mem, s = pic[0] - GUARD, e = pic[0] + pic[1] * 4
      for (let i = s; i < pic[0]; i++) if (m[i] !== 0xA5) throw new Trap(`paint wrote ${pic[0] - i} bytes before its buffer`)
      for (let i = e; i < e + GUARD; i++) if (m[i] !== 0xA5) throw new Trap(`paint wrote ${i - e + 1} bytes past its buffer`)
      this.lastPaint = args.slice(0, 4)
      written = new Uint32Array(this.e.memory.buffer, pic[0], pic[1])
    }
    return { r: r === undefined ? undefined : r >>> 0, out: written }
  }
  text(name, cap = 1 << 20) { const { out } = this.call(name, cap); return out ? new TextDecoder().decode(out) : '' }
  bytes(name, cap = 1 << 20) { return this.call(name, cap).out ?? new Uint8Array(0) }
  /// Everything kept, however large.
  save() { const need = this.call('heme_save', 0).r; return this.call('heme_save', need + 64).out }
  /// What a replay must come out with: the picture, the words on the screen and the ledger.
  ending() {
    const end = { text: sha(this.text('heme_text')), save: sha(this.save()) }
    if (this.lastPaint) { const { out } = this.call('heme_paint', ...this.lastPaint); end.picture = sha(Buffer.from(out.buffer, out.byteOffset, out.byteLength)) }
    return end
  }
  memory() { return this.e.memory.buffer.byteLength }
}

export function toFile(calls, end) {
  const lines = [JSON.stringify({ heme: 'recording', version: 1, wasm: sha(fs.readFileSync(new URL('../out/heme.wasm', import.meta.url))) })]
  for (const c of calls) lines.push(JSON.stringify(c))
  if (end) lines.push(JSON.stringify({ end }))
  return lines.join('\n') + '\n'
}

export function fromFile(text) {
  const lines = text.split('\n').filter(l => l.trim()).map(l => JSON.parse(l))
  if (lines[0]?.heme !== 'recording') throw new Error('not a recording of Heme')
  const end = lines.at(-1)?.end
  return { head: lines[0], calls: lines.slice(1).filter(l => l.c), end }
}

const back = (kinds, a) => [...kinds].map((k, i) => k === 'b' ? dec(a[i]) : k === 'o' ? a[i].o : k === 'p' ? a[i].p : k === 'w' ? BigInt(a[i]) : a[i])

/// Plays calls on a new kernel. Answers the kernel, the first call whose answer differs, and the trap if one came.
export function play(calls, { strict = true, module } = {}) {
  let k = new Kernel({ module, record: false })
  let differs = null, trap = null, at = 0
  try {
    for (; at < calls.length; at++) {
      const c = calls[at]
      // A body that starts the kernel again starts a new one, as after a trap.
      if (c.c === 'heme_boot') { if (k.h !== null) k = new Kernel({ module, record: false }); k.boot(c.a[0], c.a[1], c.a[2], c.a[3], dec(c.a[4])); continue }
      if (k.h === null) continue
      const { r, out } = k.call(c.c, ...back(BORDER[c.c], c.a))
      if (strict && !differs) {
        const w = out && !(out instanceof Uint32Array) && out.length ? sha(out) : undefined
        if (c.r !== undefined && c.r !== r || c.w !== undefined && c.w !== w) differs = { at, call: c, r, w }
      }
    }
  } catch (err) { if (!(err instanceof Trap)) throw err; trap = { at, why: err.message } }
  return { k, differs, trap }
}

/// The fewest calls for which `fails(calls)` still holds: whole stretches are left out, then bytes are cut short.
/// The boot always stays. `fails` gets a list of calls and answers true or false.
export function shrink(calls, fails, { log = () => {}, budget = 60_000 } = {}) {
  const until = Date.now() + budget
  let best = calls.slice()
  const tryIt = c => Date.now() < until && fails(c) && (best = c, log(`${best.length} calls`), true)
  for (let n = Math.max(1, best.length >> 1); n >= 1 && Date.now() < until; n = n === 1 ? 0 : n >> 1) {
    for (let i = 1; i < best.length;) {
      if (!tryIt([...best.slice(0, i), ...best.slice(i + n)])) i += n
    }
  }
  // Shorter bytes and smaller numbers make a recording easier to read.
  for (let i = 1; i < best.length && Date.now() < until; i++) {
    const c = best[i]
    for (let j = 0; j < c.a.length; j++) {
      const v = c.a[j]
      if (v && v.t !== undefined && v.t.length > 1) {
        for (let len = v.t.length >> 1; len >= 1; len >>= 1) {
          const t = [...v.t].slice(0, Math.max(1, len)).join('')
          if (tryIt([...best.slice(0, i), { ...best[i], a: best[i].a.map((x, q) => q === j ? { t } : x) }, ...best.slice(i + 1)])) break
        }
      }
      if (v && v.b !== undefined) {
        const raw = Buffer.from(v.b, 'base64')
        for (let len = raw.length >> 1; len >= 1; len >>= 1)
          if (tryIt([...best.slice(0, i), { ...best[i], a: best[i].a.map((x, q) => q === j ? { b: raw.subarray(0, len).toString('base64') } : x) }, ...best.slice(i + 1)])) break
      }
    }
  }
  return best.map(({ r, w, ...c }) => c)
}

/// A kernel test that makes the same calls, for core/: `blood test` then names the very expression that traps.
export function bloodTest(calls, name) {
  const lit = b => b.length ? 'b"' + [...b].map(x => x === 34 ? '\\"' : x === 92 ? '\\\\' : x >= 32 && x < 127 ? String.fromCharCode(x) : '\\x' + x.toString(16).padStart(2, '0')).join('') + '"' : '[]'
  const bufs = new Map(), body = []
  for (const c of calls) {
    if (c.c === 'heme_boot') { body.push(`let h = heme_boot(${c.a[0]}, ${c.a[1]}, ${c.a[2]}, ${c.a[3]}, ${lit(dec(c.a[4]))})`); continue }
    const args = [...BORDER[c.c]].map((k, i) => {
      const v = c.a[i]
      if (k === 'b') return lit(dec(v))
      if (k === 'o' || k === 'p') { const n = `${k}${v.o ?? v.p}`; bufs.set(n, `let ${n}: Vec<${k === 'o' ? 'u8' : 'u32'}> = Vec.filled(${v.o ?? v.p}, 0)`); return `mut ${n}` }
      return String(v)
    })
    body.push(`${c.r !== undefined || /^heme_(tick|rest|letters|paint|text|ansi|save|log_out|outbox|typing|dial|link_out|net_out|open|parts|rings|play_out|job_out|guest_out|media_out|pictures|load)$/.test(c.c) ? 'let _ = ' : ''}${c.c}(h, ${args.join(', ')})`)
  }
  return `test "${name}" {\n${[...bufs.values(), ...body].map(l => '    ' + l).join('\n')}\n}\n`
}

if (process.argv[1]?.endsWith('replay.mjs')) {
  const args = process.argv.slice(2)
  if (args[0] === '--shrink' && args[1] && args[2]) {
    const { calls } = fromFile(fs.readFileSync(args[1], 'utf8'))
    const first = play(calls, { strict: false }).trap
    if (!first) { console.log('it does not crash, so there is nothing to shrink'); process.exit(1) }
    const same = c => play(c, { strict: false }).trap?.why === first.why
    const small = shrink(calls.slice(0, first.at + 1), same, { log: s => process.stderr.write(`\r${s}   `), budget: 600_000 })
    fs.writeFileSync(args[2], toFile(small))
    console.log(`\n${calls.length} calls became ${small.length}; it crashes with: ${first.why}`)
  } else if (args[0] === '--blood' && args[1]) {
    console.log(bloodTest(fromFile(fs.readFileSync(args[1], 'utf8')).calls, args[2] ?? 'replay: a recording'))
  } else if (args[0]) {
    const { head, calls, end } = fromFile(fs.readFileSync(args[0], 'utf8'))
    const wasm = sha(fs.readFileSync(new URL('../out/heme.wasm', import.meta.url)))
    if (head.wasm && head.wasm !== wasm) console.log(`recorded with kernel ${head.wasm}, playing on ${wasm}: answers may differ`)
    const { k, differs, trap } = play(calls)
    if (trap) console.log(`crashed at call ${trap.at + 1} (${calls[trap.at].c}): ${trap.why}`)
    if (differs) console.log(`call ${differs.at + 1} (${differs.call.c}) answered differently`)
    if (!trap && end) {
      const now = k.ending(), bad = Object.keys(end).filter(x => end[x] !== now[x])
      console.log(bad.length ? `different: ${bad.join(', ')}` : `the same picture, words and ledger, after ${calls.length} calls`)
      process.exit(bad.length || differs ? 1 : 0)
    }
    process.exit(trap || differs ? 1 : 0)
  } else console.log('node tools/replay.mjs FILE | --shrink FILE OUT | --blood FILE [NAME]')
}
