// More made-up sentences: two other ways to say each seed, in the same language, written by the local model.
// Writes more/LANG.tsv. Needs llama-server (see README).
//
//   node lab/understand/paraphrase.mjs en ar de ...
import fs from 'fs'

const here = import.meta.dirname
const NAMES = { en: 'English', ar: 'Arabic (any dialect)', de: 'German', fr: 'French', es: 'Spanish', tr: 'Turkish', hi: 'Hindi (Devanagari or Hinglish)', id: 'Indonesian' }

async function ask(text) {
  const r = await fetch('http://127.0.0.1:18431/v1/chat/completions', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: text }], max_tokens: 2000, temperature: 0.8, chat_template_kwargs: { enable_thinking: false } }),
  })
  return (await r.json()).choices[0].message.content
}

fs.mkdirSync(`${here}/more`, { recursive: true })
for (const lang of process.argv.slice(2)) {
  const seeds = fs.readFileSync(`${here}/seeds/${lang}.tsv`, 'utf8').split('\n').filter(l => l && !l.startsWith('#')).map(l => l.split('\t'))
  // Written as it goes, so that a stopped run goes on where it was.
  const file = `${here}/more/${lang}.tsv`
  if (!fs.existsSync(file)) fs.writeFileSync(file, `# meant\tsentence: two other ways to say each seed in ${lang}, by gemma-4-E2B-it Q4_0, not checked by a person\n# done 0\n`)
  const done = Math.max(0, ...fs.readFileSync(file, 'utf8').split('\n').filter(l => l.startsWith('# done ')).map(l => +l.slice(7)))
  for (let i = done; i < seeds.length; i += 15) {
    const out = []
    const part = seeds.slice(i, i + 15)
    const q = `Each numbered line is something a person types to a helper app, in ${NAMES[lang]}. For each line write TWO different ways the same person could say the same wish in ${NAMES[lang]}: other words, sometimes shorter, sometimes a small typing mistake. Keep the meaning exactly. Answer as "N. first way | second way", one line per number, nothing else.\n\n` + part.map((s, k) => `${k + 1}. ${s[1]}`).join('\n')
    const a = await ask(q)
    for (const line of a.split('\n')) {
      const m = /^\s*(\d+)[.)]\s*(.+)$/.exec(line); if (!m) continue
      const k = +m[1] - 1; if (k < 0 || k >= part.length) continue
      for (const way of m[2].split('|').map(x => x.trim().replace(/\t/g, ' ')).filter(Boolean).slice(0, 2)) out.push(`${part[k][0]}\t${way}`)
    }
    fs.appendFileSync(file, out.map(l => l + '\n').join('') + `# done ${i + 15}\n`)
    process.stdout.write(`${lang} ${Math.min(i + 15, seeds.length)}/${seeds.length}\r`)
  }
  console.log(`${lang}: done`)
}
