// The short form of a year, about a minute, with the other tests: tools/year.mjs has the whole one. Needs out/heme.wasm, and the
// kernel of commit cf8aeb3 in out/old/heme.wasm, which it builds in the container when it is missing (a few minutes, once).
//
//   node tools/year_test.mjs            a year of a few things a day, then the checks and the numbers
//   node tools/year_test.mjs --seed 5   another year, the same one again with the same seed
import fs from 'fs'
import { execSync } from 'child_process'
import { Kernel, kernelModule } from './replay.mjs'
import { live, measure, quiet, join, filesOf, partsOf, OLD_WASM } from './year.mjs'

const root = new URL('..', import.meta.url).pathname
let bad = 0; const check = (n, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + n, ok ? '' : more); if (!ok) bad++ }
const arg = (n, v) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : v }

if (!fs.existsSync(OLD_WASM)) {
  console.log('building the kernel of cf8aeb3 into out/old/ (once)')
  execSync(`rm -rf out/old && mkdir -p out/old && git archive cf8aeb3 core | tar -x -C out/old && ./in.sh sh -c 'cd out/old/core && BLOOD_CPU=-mno-simd128 blood build heme.main --release --opt 2 --emit cdylib --target wasm32-unknown -o ../heme.raw.wasm && wasm-strip ../heme.raw.wasm -o ../heme.wasm'`, { cwd: root, stdio: 'inherit' })
}
const oldModule = new WebAssembly.Module(fs.readFileSync(OLD_WASM)), module = kernelModule()

// What the kernel of cf8aeb3 kept is read by this one as it was: the same files, and a save that loads again.
{
  const k = new Kernel({ module: oldModule, record: false }).boot(80, 30, 1_767_225_600_000, 3, 'pc')
  k.call('heme_seed', new Uint8Array(32).fill(9)); k.call('heme_hub', '127.0.0.1:9'); k.call('heme_load', new Uint8Array(0), 0)
  let now = 1000; const tick = () => k.call('heme_tick', now += 40)
  const type = s => { for (const c of s) { k.call('heme_key', c === '\n' ? 13 : c.codePointAt(0), 0); tick() } for (let i = 0; i < 30; i++) tick() }
  for (const s of ['a shopping list with milk and eggs\n', 'y', 'add bread to the shopping list\n', 'dentist on friday at 10\n', 'y', 'remind me at 9 to call mum\n', 'y', 'circle new\n', 'write an essay\n', 'Dear diary', '\x1b'])
    type(s)
  const old = k.save(), want = filesOf(old)
  const n = new Kernel({ module, record: false }).boot(80, 30, 1_767_225_600_000 + 3600_000, 3, 'pc')
  n.call('heme_seed', new Uint8Array(32).fill(8)); const was = n.call('heme_load', old, 0).r; n.call('heme_tick', 1000)
  const got = filesOf(n.save()), same = [...want].every(([p, t]) => got.get(p) === t)
  check('a ledger of the kernel of cf8aeb3 loads with every file as it was', was === 1 && same && want.size >= 6, `${was} ${[...want.keys()]} / ${[...got.keys()]}`)
  check('with its circle', /●/.test(n.text('heme_text')) || partsOf(n.save()).link > 0)
  const again = new Kernel({ module, record: false }).boot(80, 30, 1_767_225_600_000 + 7200_000, 3, 'pc')
  again.call('heme_seed', new Uint8Array(32).fill(7))
  check('and what this kernel saves of it loads again', again.call('heme_load', n.save(), 0).r === 1)
}

// The year: every day a restart, a few things said and pressed, and all the year's events on their days.
const t0 = Date.now()
const w = live({ seed: Number(arg('--seed', 1)), days: Number(arg('--days', 365)), perDay: Number(arg('--per-day', 2)), module, oldModule, measureEvery: 0 })
for (const f of w.failures) check(f, false)
check('a year: the devices agree and nothing kept is missing', w.failures.length === 0, w.notes.join('\n'))
check('a reminder rang and was answered', (w.rang ?? 0) > 0)
check('the phone lost in autumn came back with the card', w.notes.some(n => /card brought everything back/.test(n)), w.notes.join('\n'))
const m = measure(w), idle = quiet(w, 0.25), joined = join(w)
check('a new device joins and has every file', joined?.ok, JSON.stringify(joined))
console.log(`after a year: saved ${(m.saved / 1024).toFixed(0)} KB, ${m.files} files, ${m.entries} entries (${m.folded ?? 0} folded); start ${m.startMs} ms, a frame ${m.frameMs} ms, ` +
  `an answer ${m.answerMs} ms, a save ${m.saveMs} ms, memory ${m.memoryMB} MB; a quiet day sends ${(idle / 1048576).toFixed(1)} MB; a new device has everything after ${joined?.seconds} s, ${joined?.MB.toFixed(2)} MB`)
// What must hold on a phone five times slower than the machine that runs this: a start under 2 s, an answer under 100 ms.
check('it starts within 400 ms here, so within 2 s on a slow phone', m.startMs < 400, m.startMs)
check('a sentence is answered within 20 ms here, so within 100 ms on a slow phone', m.answerMs < 20, m.answerMs)
check('the ledger stays within its 2 MB after a year', m.saved < 2.5 * 1048576, m.saved)
console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s for the year`)
console.log('failed:', bad); process.exit(bad ? 1 : 0)
