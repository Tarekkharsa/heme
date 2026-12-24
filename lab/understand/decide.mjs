// One rule for every way that gives a score to each meaning: act only when sure, ask with buttons when half sure,
// else say it wasn't understood. Deeds that remove, send or reach somebody need more certainty.
import { ANSWERS, RISKY, tally } from './score.mjs'

export const MEANINGS = ['timer', 'remind', 'event', 'agenda', 'calendar', 'time', 'clock', 'world_clock', 'weather', 'list_new', 'list_add',
  'list_tick', 'note', 'countdown', 'counter', 'habit', 'convert', 'split', 'calculator', 'stopwatch', 'breathing', 'dice', 'news', 'flashcards',
  'quiz', 'prayer', 'price_list', 'timetable', 'write', 'game', 'print', 'larger', 'smaller', 'dark', 'light', 'undo', 'delete', 'hide', 'show',
  'share', 'call', 'help', 'past', 'language', 'none']

/// `ranked`: [[meaning, score], ...] best first. Scores are probabilities or similarities; `t` the thresholds.
export function decide(ranked, t) {
  const [[a, p1], [b, p2] = ['', 0]] = ranked
  const need = RISKY.has(a) ? t.risky : t.act
  if (a === 'none') return p1 >= t.ask ? { how: 'answer', label: 'none' } : { how: 'not', label: '' }
  if (p1 >= need && p1 - p2 >= t.margin) return ANSWERS.has(a) ? { how: 'answer', label: a } : { how: 'act', label: a }
  if (p1 >= t.ask) return { how: 'ask', label: '', offer: [a, b] }
  return { how: 'not', label: '' }
}

/// Thresholds that give the most on the dev sentences, where a wrong deed costs ten.
export function choose(dev, grid) {
  let best = null
  for (const act of grid.act) for (const risky of grid.risky) for (const ask of grid.ask) for (const margin of grid.margin) {
    if (risky < act || ask > act) continue
    const t = { act, risky, ask, margin }
    const s = tally(dev.map(r => ({ ...r, ...decide(r.ranked, t) })))
    if (!best || s.net > best.net || s.net === best.net && s.right > best.s.right) best = { t, net: s.net, s }
  }
  return best
}
