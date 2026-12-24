// Reads the sentences: lang, meant, key, style, sentence, one per line, "#" for a comment.
import fs from 'fs'
import path from 'path'

export function readSaid(file) {
  const out = [], set = path.basename(file, '.tsv')
  let n = 0
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim() || line.startsWith('#')) continue
    const [lang, meant, key, style, sentence] = line.split('\t')
    out.push({ id: `${set}-${++n}`, lang, meant, key, style, sentence })
  }
  return out
}

export const allSaid = dir => fs.readdirSync(dir).filter(f => f.endsWith('.tsv')).sort().flatMap(f => readSaid(path.join(dir, f)))

// What a deed is: these change what the person has, or reach somebody. The rest only answer.
export const ANSWERS = new Set(['none', 'time', 'agenda', 'help', 'past', 'show', 'language', 'calendar', 'news', 'world_clock_answer'])
// Where a wrong deed hurts most: it removes, sends or reaches another person.
export const RISKY = new Set(['delete', 'share', 'call', 'undo', 'remind'])
