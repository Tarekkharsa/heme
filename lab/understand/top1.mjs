// How often a way's best guess is the meant meaning, before any rule about certainty: what it understands at all.
import fs from 'fs'
import path from 'path'
const ALSO = { timer: ['remind'], remind: ['event', 'timer'], event: ['remind'], counter: ['habit'], habit: ['counter'], quiz: ['flashcards'], world_clock: ['clock'] }
const HEME = new Set(['en', 'ar', 'de', 'fr', 'es'])
for (const f of process.argv.slice(2)) {
  const rows = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map(JSON.parse)
  const ok = r => { const b = (r.top ?? '').split(', ')[0].split(' ')[0]; return b === r.meant || (ALSO[r.meant] ?? []).includes(b) }
  const p = rs => Math.round(100 * rs.filter(ok).length / rs.length) + '%'
  console.log(path.basename(f, '.jsonl').padEnd(16), 'all', p(rows), 'heme5', p(rows.filter(r => HEME.has(r.lang))), 'new3', p(rows.filter(r => !HEME.has(r.lang))))
}
