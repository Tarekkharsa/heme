// Pictures of the same scenes on every kind of device, at the cells and pixels that device really has:
// `node tools/look_shots.mjs after` writes out/shots/look/after/DEVICE-SCENE.png, and where a picture of the
// same name stands in out/shots/look/before/ it writes both side by side to out/shots/look/DEVICE-SCENE.png.
// `--only phone,watch` and `--scene six` shoot less. `node tools/look_shots.mjs readme` makes the three pictures of
// the README in docs/img/ instead. Nothing here is a test: a person has to look.
import fs from 'fs'
import zlib from 'zlib'
import path from 'path'
import { person, png } from './person.mjs'

const root = path.resolve(import.meta.dirname, '..'), tag = process.argv[2] ?? 'after'
const arg = n => { const i = process.argv.indexOf(n); return i < 0 ? null : process.argv[i + 1].split(',') }
const only = arg('--only'), scenes = arg('--scene')
const dir = `${root}/out/shots/look/${tag}`
fs.mkdirSync(dir, { recursive: true })

const weather = url => url.includes('geocoding')
  ? JSON.stringify({ results: [{ name: 'Lyon', latitude: 45.7, longitude: 4.8 }] })
  : JSON.stringify({ utc_offset_seconds: 3600, current: { temperature_2m: 7.4, apparent_temperature: 5.1, relative_humidity_2m: 80, wind_speed_10m: 12, weather_code: 3 }, daily: { time: ['a', 'b', 'c', 'd'], temperature_2m_max: [9, 10, 11, 8], temperature_2m_min: [2, 3, 4, 1], precipitation_probability_max: [10, 20, 30, 40] } })

// The net, a share sheet, rings, a home screen, and ears and a voice of its own, as the page has in Chrome.
const HAND = 2 | 4 | 8 | 32 | 64 | 2048 | 8192 | 16384 | 262144 | 1048576
const DESK = 2 | 4 | 8 | 32 | 64 | 8192
// Cells and the width of one in pixels, as each body works them out: the page on a phone with three pixels to a
// point, an old small phone with two, a watch of 198 by 242 points, a round one, a tablet, a laptop of 1440 by
// 900 points with two pixels to each, a monitor of 2560 by 1440, and a television, which gets 27 rows whatever it is.
const DEVICES = {
  phone: { cols: 39, rows: 42, cell: 30, body: 'browser', powers: HAND, touch: true },
  old: { cols: 32, rows: 28, cell: 20, body: 'browser', powers: HAND, touch: true },
  watch: { cols: 19, rows: 11, cell: 20, body: 'wear', powers: HAND, touch: true },
  round: { cols: 22, rows: 11, cell: 16, body: 'wear', powers: HAND, touch: true, round: true },
  tablet: { cols: 82, rows: 59, cell: 20, body: 'browser', powers: HAND, touch: true },
  laptop: { cols: 144, rows: 45, cell: 20, body: 'pc', powers: DESK },
  monitor: { cols: 256, rows: 72, cell: 10, body: 'pc', powers: DESK },
  tv: { cols: 96, rows: 27, cell: 20, body: 'android', powers: DESK },
}

// Most things are kept by themselves: there a y would only be typed.
const yes = p => { if (/\by (keep|do it)|\bkeep\b/.test(p.text())) p.key(121); p.wait(1500) }
const make = (p, s) => { p.say(s); p.wait(900); yes(p) }
const six = p => { for (const s of ['a clock', 'a timer for 10 minutes', 'shopping list with milk, bread and eggs', 'count my coffees', 'days until Christmas', 'the weather in Lyon']) make(p, s); p.wait(3000) }
const SCENES = {
  empty: p => p.wait(15000),
  six,
  card: p => { p.say('a timer for 10 minutes'); p.wait(1500) },
  typing: p => { for (const c of 'a timer for 5 min') p.key(c.codePointAt(0)); p.wait(600) },
  call: p => { make(p, 'a clock'); p.say('call'); p.wait(2500) },
  arabic: p => { p.say('مؤقت لمدة 10 دقائق'); p.wait(900); yes(p); p.say('قائمة تسوق'); p.wait(900); yes(p); p.say('كم الساعة'); p.wait(2500) },
  light: p => { six(p); p.say('light mode'); p.wait(2500) },
  large: p => { six(p); p.say('large text'); p.wait(2500) },
  more: p => { p.press(/more things/, 0, 0, true); p.wait(1500) },
}

for (const [name, d] of Object.entries(DEVICES)) {
  if (tag === 'readme') break
  if (only && !only.includes(name)) continue
  for (const [scene, play] of Object.entries(SCENES)) {
    if (scenes && !scenes.includes(scene)) continue
    let o = d
    // Larger letters are fewer cells of more pixels, as a body gives them after `heme_letters`.
    if (scene === 'large') { const cell = Math.min(60, Math.round(d.cell * 1.25), Math.floor(d.cols * d.cell / 30)); o = { ...d, cell, cols: Math.floor(d.cols * d.cell / cell), rows: Math.floor(d.rows * d.cell / cell) } }
    const p = await person({ ...o, web: weather })
    // Somebody who touches is shown what a finger needs.
    if (o.touch && o.rows > 20) p.tap(o.cols - 1, 4)
    try { play(p) } catch (err) { console.log(`${name}-${scene}: ${err.message}`) }
    p.shot(`${dir}/${name}-${scene}.png`, o.cell)
    fs.writeFileSync(`${dir}/${name}-${scene}.txt`, p.text())
    pair(`${name}-${scene}`)
  }
}

/// The pixels of a picture this folder made: eight bits, four to a pixel, rows as they are.
function read(file) {
  const b = fs.readFileSync(file), w = b.readUInt32BE(16), h = b.readUInt32BE(20), parts = []
  for (let at = 8; at < b.length;) { const n = b.readUInt32BE(at); if (b.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(b.subarray(at + 8, at + 8 + n)); at += 12 + n }
  const rows = zlib.inflateSync(Buffer.concat(parts)), px = Buffer.alloc(w * h * 4)
  for (let y = 0; y < h; y++) rows.copy(px, y * w * 4, y * (w * 4 + 1) + 1, (y + 1) * (w * 4 + 1))
  return { w, h, px }
}

/// Before on the left and after on the right, with a grey gap between them.
function pair(name) {
  if (tag !== 'after' || !fs.existsSync(`${root}/out/shots/look/before/${name}.png`)) return
  const a = read(`${root}/out/shots/look/before/${name}.png`), b = read(`${dir}/${name}.png`), gap = 24
  const w = a.w + gap + b.w, h = Math.max(a.h, b.h), px = Buffer.alloc(w * h * 4, 0x80)
  for (let y = 0; y < a.h; y++) a.px.copy(px, y * w * 4, y * a.w * 4, (y + 1) * a.w * 4)
  for (let y = 0; y < b.h; y++) b.px.copy(px, (y * w + a.w + gap) * 4, y * b.w * 4, (y + 1) * b.w * 4)
  fs.writeFileSync(`${root}/out/shots/look/${name}.png`, png(new Uint8Array(px.buffer, px.byteOffset, px.length), w, h))
}

/// Pictures beside each other, with a gap in the colour of the ground.
function beside(files, out, gap = 12) {
  const all = files.map(read), w = all.reduce((n, a) => n + a.w + gap, -gap), h = Math.max(...all.map(a => a.h)), px = Buffer.alloc(w * h * 4, 0x0a)
  let x = 0
  for (const a of all) { for (let y = 0; y < a.h; y++) a.px.copy(px, (y * w + x) * 4, y * a.w * 4, (y + 1) * a.w * 4); x += a.w + gap }
  fs.writeFileSync(out, png(new Uint8Array(px.buffer, px.byteOffset, px.length), w, h))
}

if (tag === 'readme') {
  const shoot = async (name, o, play, cell) => { const p = await person({ ...o, web: weather }); if (o.touch && o.rows > 20) p.tap(o.cols - 1, 4); play(p); p.shot(`${dir}/${name}.png`, cell); return `${dir}/${name}.png` }
  const phone = DEVICES.phone, watch = DEVICES.watch
  beside([
    await shoot('phone-1', phone, SCENES.empty, 10),
    await shoot('phone-2', phone, SCENES.typing, 10),
    await shoot('phone-3', phone, SCENES.card, 10),
    await shoot('phone-4', phone, p => { for (const s of ['a timer for 10 minutes', 'shopping list with milk, bread and eggs', 'the weather in Lyon']) make(p, s); p.wait(3000) }, 10),
  ], `${root}/docs/img/phone.png`)
  // What a new device asks on its first day is answered with "not now" as often as it asks, so that the picture is of an ordinary day.
  await shoot('computer', { ...DEVICES.laptop }, p => { for (const s of ['a clock', 'the weather in Lyon', 'a timer for 10 minutes', 'shopping list with milk, bread and eggs']) make(p, s); for (let k = 0; k < 12; k++) { p.wait(4000); p.press(/Not now/, 0, 0, true) } p.wait(5000) }, 10)
  fs.copyFileSync(`${dir}/computer.png`, `${root}/docs/img/computer.png`)
  beside([
    await shoot('watch-1', watch, SCENES.empty, 20),
    await shoot('watch-2', watch, SCENES.card, 20),
    await shoot('watch-3', watch, p => { p.say('a timer for 10 minutes'); p.wait(900); p.press(/keep/, 0, 0, true); p.wait(2500) }, 20),
    await shoot('watch-4', watch, p => { p.say('call'); p.wait(2500) }, 20),
  ], `${root}/docs/img/watch.png`, 24)
}
