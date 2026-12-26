// The pictures of the website: `node tools/site_shots.mjs OUT [LANG...]` plays the sentences of site/scenes.json on the
// real kernel, out/heme.wasm, and writes OUT/LANG/SCENE.png, and the first wish letter by letter as OUT/LANG/form-N.png.
// The widgets of the gallery (site/gallery.py) are opened by their link, kept and written to OUT/LANG/w/NAME.png, with
// what Heme calls them in names.json. Fails when a sentence or a link gives nothing, so that the page never shows what
// Heme doesn't do. Without a LANG every language is made at once, each in a process of its own.
import fs from 'fs'
import { execFileSync, spawn } from 'child_process'
import { fileURLToPath } from 'url'
import { person } from './person.mjs'

const { speak: SPEAK, scenes: SCENES } = JSON.parse(fs.readFileSync(new URL('../site/scenes.json', import.meta.url)))
const [out, ...only] = process.argv.slice(2)
if (!only.length) {
  const codes = await Promise.all(Object.keys(SPEAK).map(l => new Promise(r => spawn(process.execPath, [fileURLToPath(import.meta.url), out, l], { stdio: 'inherit' }).on('exit', r))))
  process.exit(codes.some(c => c !== 0) ? 1 : 0)
}
const GALLERY = JSON.parse(execFileSync('python3', [fileURLToPath(new URL('../site/gallery.py', import.meta.url))], { encoding: 'utf8' }))
const HAND = 2 | 4 | 8 | 32 | 64 | 2048 | 8192 | 16384 | 262144 | 1048576
const DEVICES = {
  // Higher than any phone, so that the tallest widget stands on it whole. Only the widget is cut out of the picture.
  shelf: { cols: 39, rows: 52, cell: 14, body: 'browser', powers: HAND },
  phone: { cols: 39, rows: 38, cell: 20, body: 'browser', powers: HAND },
  tablet: { cols: 82, rows: 36, cell: 10, body: 'browser', powers: HAND },
  watch: { cols: 19, rows: 11, cell: 20, body: 'wear', powers: HAND },
  laptop: { cols: 128, rows: 40, cell: 10, body: 'pc', powers: 2 | 4 | 8 | 32 | 64 | 8192 },
}
const weather = url => url.includes('geocoding')
  ? JSON.stringify({ results: [{ name: 'Lyon', latitude: 45.7, longitude: 4.8 }] })
  : url.includes('frankfurter') ? JSON.stringify({ date: '2027-01-12', base: 'USD', quote: 'EUR', rate: 0.86 })
  : JSON.stringify({ utc_offset_seconds: 3600, current: { temperature_2m: 7.4, apparent_temperature: 5.1, relative_humidity_2m: 80, wind_speed_10m: 12, weather_code: 3 }, daily: { time: ['a', 'b', 'c', 'd'], temperature_2m_max: [9, 10, 11, 8], temperature_2m_min: [2, 3, 4, 1], precipitation_probability_max: [10, 20, 30, 40] } })
const LATER = ['Not now', 'Jetzt nicht', 'Pas maintenant', 'Ahora no', 'ليس الآن'], KEEP = ['keep', 'behalten', 'garder', 'guardar', 'احتفظ']
/// Presses what a screen reader finds by its name. False when it isn't there.
const press = (p, kinds, names) => {
  for (const one of p.parts().split('\n')) {
    const [kind, at, label = ''] = one.split('\t'), [x, y, w, h] = at?.split(' ').map(Number) ?? []
    if (kinds.includes(kind) && names.some(n => label.toLowerCase().includes(n.toLowerCase()))) { p.tap(x + (w >> 1), y + (h >> 1)); return true }
  }
  return false
}
let bad = 0

for (const l of only) {
  const start = async d => { const p = await person({ ...DEVICES[d], web: weather, zone: 60, wall: 1_799_746_800_000 }); p.say(SPEAK[l]); p.wait(1500); return p }
  const say = (p, s) => { p.say(s); p.wait(1200); press(p, ['button'], KEEP); p.wait(1500) }
  for (const [name, s] of Object.entries(SCENES)) {
    const p = await start(s.device), { cell } = DEVICES[s.device]
    for (const one of s.more?.[l] ?? []) say(p, one)
    const before = p.save().length
    say(p, s.say[l])
    if (s.then?.[l]) say(p, s.then[l])
    if (p.save().length - before < 60) { bad++; console.error(`${l} ${name}: "${s.say[l]}" gave nothing`) }
    if (s.tick && !press(p, ['off'], [s.tick[l]])) { bad++; console.error(`${l} ${name}: no "${s.tick[l]}" to tick`) }
    // What a new device asks on its first day is for that day, not for a picture.
    for (let k = 0; k < 6; k++) { p.wait(3000); if (!press(p, ['button'], LATER)) break }
    p.wait(1500)
    p.shot(`${out}/${l}/${name}.png`, cell); fs.writeFileSync(`${out}/${l}/${name}.txt`, p.text())
  }
  // The first wish as it is typed: the thing is there before the sentence ends.
  const p = await start('phone'), words = [...SCENES.shop.say[l]], at = []
  p.wait(15000); p.shot(`${out}/${l}/form-0.png`, DEVICES.phone.cell)
  for (let k = 0; k < words.length; k++) {
    p.key(words[k].codePointAt(0)); p.wait(40)
    if (words[k + 1] === ' ' || k === words.length - 1) { p.wait(700); at.push(k + 1); p.shot(`${out}/${l}/form-${at.length}.png`, DEVICES.phone.cell) }
  }
  fs.writeFileSync(`${out}/${l}/form.json`, JSON.stringify(at))
  const names = {}
  for (const n of GALLERY) {
    const p = await start('shelf')
    // The weather is of a town, which somebody says.
    if (n === 'weather') p.say(SCENES.desk.more[l][1])
    else p.join(`https://x.example/#add-${n}`)
    p.wait(1200); press(p, ['button'], KEEP); p.wait(6000)
    const rows = p.text().split('\n'), top = rows.findIndex(r => r.includes('╭')), end = rows.findIndex(r => r.includes('╰'))
    const name = p.parts().split('\n').find(x => x.startsWith('head\t'))?.split('\t')[2]
    if (top < 0 || end < top || !name || n === 'weather' && !p.fetched.length) { bad++; console.error(`${l} ${n}: the link gave nothing`); continue }
    names[n] = name
    p.shot(`${out}/${l}/w/${n}.png`, DEVICES.shelf.cell, [top + 1, end])
  }
  fs.writeFileSync(`${out}/${l}/names.json`, JSON.stringify(names))
}
process.exit(bad ? 1 : 0)
