// Lists what a way did wrongly: node lab/understand/wrong.mjs results/WAY.jsonl
import fs from 'fs'
import { judge } from './score.mjs'
for (const f of process.argv.slice(2)) {
  console.log('==', f)
  for (const l of fs.readFileSync(f, 'utf8').split('\n').filter(Boolean)) { const r = JSON.parse(l); if (judge(r) === 'wrong') console.log(r.meant.padEnd(11), (r.label || r.how).padEnd(11), r.sentence.slice(0, 45).padEnd(46), r.top ?? r.said?.slice(0, 60)) }
}
