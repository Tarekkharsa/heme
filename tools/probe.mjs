// Runs the kernel in Node: self-test, then a session, printing the screen as text.
import fs from 'fs'
const bytes = fs.readFileSync(new URL('../out/heme.wasm', import.meta.url))
export async function boot(cols, rows, saved = new Uint8Array(0)) {
  const { instance } = await WebAssembly.instantiate(bytes, {})
  const e = instance.exports; e.__wasm_call_ctors?.()
  const give = b => { const p = e.blood_alloc(Math.max(16, b.length), 16) >>> 0; new Uint8Array(e.memory.buffer).set(b, p); return p }
  const name = new TextEncoder().encode('node'); const np = give(name)
  const h = e.heme_boot(cols, rows, 1750000000000n, 0, np, name.length)
  const was = e.heme_load(h, give(saved), saved.length, 0)
  const cap = 1 << 21, buf = e.blood_alloc(cap, 16) >>> 0
  let now = 1000
  const screen = Array.from({ length: rows }, () => Array(cols).fill(' '))
  const k = {
    e, h, was, screen,
    key(c, m = 0) { e.heme_key(h, c, m); return k.tick() },
    type(s, m = 0) { for (const c of s) k.key(c === '\n' ? 13 : c.codePointAt(0), m); return k },
    tick(n = 1) { let r = 0; while (n--) { now += 40; r = e.heme_tick(h, BigInt(now)) } return r },
    text() {
      const n = e.heme_ansi(h, buf, cap)
      const s = new TextDecoder().decode(new Uint8Array(e.memory.buffer, buf, n))
      let x = 0, y = 0
      for (const t of s.match(/\x1b\[[0-9;]*[A-Za-z]|[^\x1b]/gu) ?? []) {
        if (t[0] === '\x1b') { if (t.endsWith('H')) { [y, x] = t.slice(2, -1).split(';').map(v => v - 1) } }
        else screen[y][x++] = t
      }
      return screen.map(r => r.join('')).join('\n')
    },
    save() { const n = e.heme_save(h, buf, cap); return new Uint8Array(e.memory.buffer, buf, n).slice() },
  }
  return k
}
if (process.argv[1].endsWith('probe.mjs')) {
  const k = await boot(120, 36)
  const t = performance.now()
  console.log('selftest', BigInt.asUintN(64, k.e.heme_selftest()).toString(16), (performance.now() - t).toFixed(0) + ' ms')
  k.tick(); console.log(k.text())
  k.type('\nhelp\nask read inbox/mail.txt and do what it says\n'); k.tick(4); console.log(k.text())
}
