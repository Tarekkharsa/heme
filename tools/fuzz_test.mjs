// The short check, about a minute: recordings play back to the same picture and ledger, a recording shrinks, and the
// fuzzer runs fixed seeds through the whole border. Needs out/heme.wasm. The long run is `node tools/fuzz.mjs --minutes 30`.
import { run } from './fuzz.mjs'
import { Kernel, toFile, fromFile, play, shrink } from './replay.mjs'

let bad = 0; const check = (n, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + n, ok ? '' : more); if (!ok) bad++ }

// A session as a person would have it, written down and played again.
const k = new Kernel().boot(80, 24, 1_750_000_000_000, 3, 'node')
k.call('heme_seed', new Uint8Array(32).fill(7)); k.call('heme_load', new Uint8Array(0), 0)
let now = 1000
for (const c of 'a shopping list with milk and eggs\rybread\r') { k.call('heme_key', c.codePointAt(0), 0); k.call('heme_tick', now += 40) }
for (let i = 0; i < 20; i++) k.call('heme_tick', now += 40)
k.call('heme_paint', 800 * 480, 800, 1, 1)
const end = k.ending(), { calls } = fromFile(toFile(k.calls, end))
const again = play(calls)
check('a recording plays back with the same answers', !again.trap && !again.differs, JSON.stringify(again.differs ?? again.trap))
check('to the same picture, words and ledger', JSON.stringify(again.k.ending()) === JSON.stringify(end), JSON.stringify([end, again.k.ending()]))

// Shrinking keeps what still shows the thing: here, that a list is kept.
const shows = c => { const p = play(c, { strict: false }); return !p.trap && p.k.text('heme_text').includes('Milk') }
const small = shrink(calls, shows, { budget: 20_000 })
check('a recording shrinks to what still shows it', shows(small) && small.length < calls.length / 3, `${calls.length} -> ${small.length}`)

// Fixed seeds, so that a failure here is a failure everywhere. `node tools/fuzz.mjs --seed N` looks at one again.
const t = Date.now()
for (let seed = 1; seed <= 40; seed++) {
  const f = run(seed, { steps: 400, record: false })
  check(`fuzz seed ${seed}`, !f, f && `${f.kind} at step ${f.step}: ${f.why}; node tools/fuzz.mjs --seed ${seed} writes it down`)
}
console.log(`${((Date.now() - t) / 1000).toFixed(0)} s of fuzzing`)
process.exit(bad ? 1 : 0)
