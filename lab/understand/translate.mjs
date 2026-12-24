// Made-up sentences for every language: the English seeds, said again by a local model the way a person types them.
// This is how a new language is added in a day: no person writes the rows, a model on the developer's computer does,
// once, before anything ships. Needs llama-server on 127.0.0.1:18431 (see README).
//
//   node lab/understand/translate.mjs ar de fr es tr hi id
import fs from 'fs'

const here = import.meta.dirname
const NAMES = { ar: 'Arabic (as people in Egypt, the Levant or the Gulf type it)', de: 'German', fr: 'French', es: 'Spanish', tr: 'Turkish', hi: 'Hindi (Devanagari, or Hinglish in Latin letters like people type)', id: 'Indonesian (casual, as people chat)' }
const seeds = fs.readFileSync(`${here}/seeds/en.tsv`, 'utf8').split('\n').filter(l => l && !l.startsWith('#')).map(l => l.split('\t'))

async function ask(text) {
  const r = await fetch('http://127.0.0.1:18431/v1/chat/completions', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: text }], max_tokens: 1500, temperature: 0.3, chat_template_kwargs: { enable_thinking: false } }),
  })
  return (await r.json()).choices[0].message.content
}

for (const lang of process.argv.slice(2)) {
  const out = [`# meant\tsentence: the English seeds said in ${lang} by gemma-4-E2B-it Q4_0, not checked by a person`]
  for (let i = 0; i < seeds.length; i += 20) {
    const part = seeds.slice(i, i + 20)
    const q = `Say each numbered line in ${NAMES[lang]}, the way an ordinary person would type it to a helper on their phone: short and casual. Keep names and numbers as they are. Answer with the same numbers, one line each, and nothing else.\n\n` + part.map((s, k) => `${k + 1}. ${s[1]}`).join('\n')
    const a = await ask(q)
    for (const line of a.split('\n')) {
      const m = /^\s*(\d+)[.)]\s*(.+)$/.exec(line); if (!m) continue
      const k = +m[1] - 1; if (k < 0 || k >= part.length) continue
      out.push(`${part[k][0]}\t${m[2].trim().replace(/\t/g, ' ')}`)
    }
    process.stdout.write(`${lang} ${Math.min(i + 20, seeds.length)}/${seeds.length}\r`)
  }
  fs.writeFileSync(`${here}/seeds/${lang}.tsv`, out.join('\n') + '\n')
  console.log(`${lang}: ${out.length - 1} sentences`)
}
