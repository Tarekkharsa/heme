// What the picture costs: `node tools/look_cost.mjs` says how long a whole frame and a small change take to draw, and
// how often a body that sleeps as `heme_rest` says is woken and has to draw in a minute in which nothing happens.
// HEME_WASM=out/other.wasm measures another kernel. Not a test: the numbers are for a person to compare.
import { person } from './person.mjs'

const six = ['a clock', 'a timer for 10 minutes', 'shopping list with milk, bread and eggs', 'count my coffees', 'days until Christmas']
for (const [name, o] of [['phone 39x42 at 30', { cols: 39, rows: 42, cell: 30, body: 'browser', powers: 2 | 2048 | 8192 | 16384 }], ['laptop 144x45 at 20', { cols: 144, rows: 45, cell: 20, body: 'pc', powers: 2 | 8192 }], ['watch 19x11 at 20', { cols: 19, rows: 11, cell: 20, body: 'wear', powers: 2 }]]) {
  const p = await person(o), e = p.e, w = o.cols * o.cell, h = o.rows * 2 * o.cell, px = e.blood_alloc(w * h * 4, 16) >>> 0
  const paint = () => { const t = performance.now(); const r = e.heme_paint(p.h, px, w * h, w, o.cell, 1); return [performance.now() - t, r] }
  for (const s of six) { p.say(s); p.wait(900); p.key(121); p.wait(1500) }
  const cold = paint()[0]
  // The same picture again from nothing, with the letters already made.
  const whole = []
  for (let i = 0; i < 5; i++) { e.heme_resize(p.h, o.cols, o.rows - 1); p.tick(); paint(); e.heme_resize(p.h, o.cols, o.rows); p.tick(); whole.push(paint()[0]) }
  for (let i = 0; i < 8; i++) paint()
  // One letter typed: the usual small change.
  const small = []
  for (const c of 'hello') { p.key(c.codePointAt(0)); small.push(paint()[0]); for (let i = 0; i < 8; i++) paint() }
  for (let i = 0; i < 5; i++) p.key(8)
  p.wait(30000); for (let i = 0; i < 8; i++) paint()
  // A minute of nothing, slept through as the kernel allows.
  let now = 1_000_000, ticks = 0, frames = 0, rows = 0
  e.heme_tick(p.h, BigInt(now))
  for (const end = now + 60_000; now < end;) {
    now += Math.max(1, e.heme_rest(p.h)); ticks++
    if (e.heme_tick(p.h, BigInt(now)) & 8) for (;;) { const [, r] = paint(); if (!r) break; frames++; rows += (r & 0xffff) - (r >>> 16) }
  }
  const mid = a => a.sort((x, y) => x - y)[a.length >> 1].toFixed(1)
  console.log(`${name}: first frame ${cold.toFixed(1)} ms, whole frame ${mid(whole)} ms, a letter typed ${mid(small)} ms; idle minute: ${ticks} wake-ups, ${frames} frames, ${rows} rows drawn`)
}
