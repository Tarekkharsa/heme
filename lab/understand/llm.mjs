// Way D: a small generative model, held by a grammar so that it can only name one of Heme's meanings.
// Its certainty is the probability it gave to the words it chose. Needs llama-server (see README).
//
//   node lab/understand/llm.mjs --name llm_gemma4_e2b [--port 18431] [--limit N]
import fs from 'fs'
import { allSaid, readSaid } from './said.mjs'
import { MEANINGS, decide, choose } from './decide.mjs'

const here = import.meta.dirname
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d }
const NAME = arg('--name', 'llm'), PORT = arg('--port', '18431'), LIMIT = +arg('--limit', '100000')

const ABOUT = {
  timer: 'count down some minutes', remind: 'ring at a time with a message', event: 'put an appointment in the calendar', agenda: 'ask what is in the calendar',
  calendar: 'show the calendar', time: 'ask the time or date here', clock: 'a clock on the screen', world_clock: 'the time in another city',
  weather: 'weather or forecast', list_new: 'make a new list', list_add: 'put things on a list', list_tick: 'mark something on the list as bought or done',
  note: 'write down a note', countdown: 'days until a date', counter: 'count something with +', habit: 'track a daily habit', convert: 'money or units into others',
  split: 'divide a bill', calculator: 'a calculator', stopwatch: 'a stopwatch', breathing: 'a breathing exercise to calm down', dice: 'a dice or a random pick',
  news: 'the news', flashcards: 'make cards to learn', quiz: 'be asked the cards', prayer: 'Muslim prayer times', price_list: 'a list of prices',
  timetable: 'a school or week timetable', write: 'a page to write a text', game: 'a game', print: 'print on paper', larger: 'make text larger',
  smaller: 'make text smaller', dark: 'dark screen', light: 'light screen', undo: 'take back the last change', delete: 'delete something that is there',
  hide: 'put something away from the screen', show: 'find or show something that is there', share: 'share something with another person',
  call: 'phone somebody', help: 'how to use this, the person is lost', past: 'what happened or was done before', language: 'change the language of the screen',
  none: 'anything else: chat, questions of knowledge, things to buy or order, music, TV, messages, things not meant for this helper',
}
const seeds = fs.readFileSync(`${here}/seeds/en.tsv`, 'utf8').split('\n').filter(x => x && !x.startsWith('#')).map(x => x.split('\t'))
const examples = MEANINGS.map(m => seeds.filter(s => s[0] === m).slice(0, 2).map(s => `${s[1]} => ${m}`).join('\n')).join('\n')
const SYSTEM = `You sort what a person says to Heme, a helper on their screen, into one meaning. The person may write any language, with typing mistakes.
Meanings:
${MEANINGS.map(m => `${m}: ${ABOUT[m]}`).join('\n')}

Examples:
${examples}

Answer with the meaning only.`
const GRAMMAR = 'root ::= ' + MEANINGS.map(m => JSON.stringify(m)).join(' | ')

async function ask(sentence) {
  const r = await fetch(`http://127.0.0.1:${PORT}/v1/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
    messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: sentence }],
    grammar: GRAMMAR, max_tokens: 10, temperature: 0, logprobs: true, top_logprobs: 1, cache_prompt: true, chat_template_kwargs: { enable_thinking: false } }) })
  const d = await r.json(), c = d.choices[0]
  const label = c.message.content.trim()
  const lp = c.logprobs.content.filter(t => t.token.trim() !== '').reduce((a, t) => a + t.logprob, 0)
  return { label, p: Math.exp(lp), ms: d.timings.prompt_ms + d.timings.predicted_ms, promptN: d.timings.prompt_n }
}

if (process.argv[1]?.endsWith('llm.mjs')) {
  const devRows = readSaid(`${here}/said_dev/tests.tsv`)
  const dev = []
  for (const r of devRows) { const a = await ask(r.sentence); dev.push({ ...r, ranked: [[a.label, a.p]] }) }
  const best = choose(dev, { act: [0.3, 0.5, 0.6, 0.7, 0.8, 0.9], risky: [0.5, 0.7, 0.8, 0.9, 0.95, 0.99], ask: [0.1, 0.2, 0.3], margin: [0] })
  const rows = [], times = []
  for (const r of allSaid(`${here}/said`).slice(0, LIMIT)) {
    const a = await ask(r.sentence); times.push(a.ms)
    rows.push({ ...r, ...decide([[a.label, a.p]], best.t), top: `${a.label} ${a.p.toFixed(2)}` })
  }
  fs.writeFileSync(`${here}/results/${NAME}.jsonl`, rows.map(r => JSON.stringify(r)).join('\n') + '\n')
  times.sort((a, b) => a - b)
  const info = { name: NAME, thresholds: best.t, devNet: best.net, systemChars: SYSTEM.length, msMedian8Threads: Math.round(times[times.length >> 1]), n: rows.length }
  fs.writeFileSync(`${here}/results/${NAME}.info.json`, JSON.stringify(info, null, 1) + '\n')
  console.log(info)
}
