// Deeds at home at a time, against the pretend Home Assistant of tools/home_fake.mjs and a pretend clock: a plan is done
// once, and only once, also after a crash between the claim and the deed, a restart, a time that passed while the computer
// was off, a clock set back or forward, summer time, two devices that propose the same, a device that lost its right, a thing
// that was renamed, and a hundred runners that look at the same minute. Each runner is a process of its own, as after a restart.
// `node tools/home_plan_test.mjs`
import { spawn } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { startHome } from './home_fake.mjs'

const root = path.resolve(import.meta.dirname, '..')
let bad = 0; const check = (n, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + n); if (!ok) { bad++; console.log(String(more).slice(0, 3000)) } }
const dirs = []
const A = 'aaaaaaaaaaaaaaaa', B = 'bbbbbbbbbbbbbbbb'
const at = iso => Date.parse(iso)

/** A computer of its own: a home folder, the key of the pretend Home Assistant, and a clock in a file. */
const computer = async (fake) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'heme-plan-')); dirs.push(home)
  const h = { home, clock: path.join(home, 'clock') }
  h.set = ms => fs.writeFileSync(h.clock, String(ms))
  h.set(at('2026-12-25T20:00:00Z'))
  h.run = (args, input = '', more = {}) => new Promise(r => {
    const c = spawn(`${root}/companion/heme-companion`, args, { env: { PATH: process.env.PATH, HOME: home, HEME_HOME_SECONDS: '4', HEME_CLOCK_FILE: h.clock, HEME_PLANS_RUNNER: 'no', ...more } })
    let out = '', err = ''; c.stdout.on('data', d => out += d); c.stderr.on('data', d => err += d)
    c.on('close', (code, signal) => r({ code, signal, out, err })); c.stdin.end(input)
  })
  /** A deed as Heme on this computer passes it on: who asked, and who may still have plans done. */
  h.deed = (name, args = {}, extra = { by: A, who: `${A} ${B} here` }) => h.run(['do'], JSON.stringify({ id: 1, name, args, ...extra }))
  h.plan = (thing, called, to, when, by = A) => h.deed('home_plan', { thing, called, to, when }, { by, who: `${A} ${B} here` })
  h.pass = (more = {}) => h.run(['plans', '--once'], '', more)
  h.look = async () => (await h.deed('home_look', {}, {})).out.trim().split('\n').map(l => l.split('¦'))
  h.plans = async () => (await h.look()).filter(l => l[0] === 'plan')
  h.did = async () => (await h.look()).filter(l => l[0] === 'did')
  h.file = path.join(home, '.local/share/heme-companion/home-plans.json')
  h.claims = path.join(home, '.local/share/heme-companion/home-plans')
  const r = await h.run(['setup', 'home'], `y\n${fake.address}\n${fake.token}\ny\n`)
  if (!/Kept in/.test(r.out)) throw new Error(r.out)
  return h
}
const callsOf = (fake, service, id) => fake.calls.filter(c => c.service === service && [].concat(c.target.entity_id).includes(id)).length
const state = (fake, id) => fake.home.states.find(s => s.entity_id === id)

const fake = await startHome({})
try {
  let h = await computer(fake)
  let r

  // Proposing.
  r = await h.deed('home_plan', { thing: 'light.hall', called: 'Hall light', to: 'on', when: 'next 22:00' }, {})
  check('only Heme on this computer can plan: a deed without who asked is refused', r.code === 1 && /Only Heme on this computer/.test(r.out), r.out)
  r = await h.plan('light.hall', 'Hall light', 'on', 'next 22:00')
  const planned = r.out.trim().split('¦')
  check('the hall light at 22:00 is planned, fixed to its day at home', r.code === 0 && planned[0] === 'home planned' && planned[2] === 'new' && planned[3] === 'once 2026-12-25 22:00' && planned[4] === '2026-12-25 22:00', r.out + r.err)
  const id = planned[1]
  const kept = fs.statSync(h.file)
  check('the plans are in a file only the person can read, in a folder only they can open', (kept.mode & 0o777) === 0o600 && (fs.statSync(path.dirname(h.file)).mode & 0o077) === 0, kept.mode.toString(8))
  r = await h.plan('light.hall', 'Hall light', 'on', 'next 22:00', B)
  check('a second device that proposes the same gets the same plan', r.code === 0 && r.out.split('¦')[1] === id && r.out.split('¦')[2] === 'same', r.out)
  let plans = await h.plans()
  check('home_look lists it with its next time, once', plans.length === 1 && plans[0][1] === id && plans[0][5] === '2026-12-25 22:00' && plans[0][6] === 'Hall light', JSON.stringify(plans))

  // What may not be planned.
  for (const [thing, called, to] of [['lock.front_door', 'Front door', 'close'], ['switch.kettle', 'Kettle plug', 'on'], ['cover.garage', 'Garage door', 'close'], ['scene.morning', 'Good morning', 'on'], ['valve.garden', 'Garden water', 'close'], ['alarm_control_panel.house', 'House alarm', 'on']]) {
    r = await h.plan(thing, called, to, 'next 23:00')
    check(`${called} opens or guards the house: refused in words, nothing kept`, r.code === 1 && /opens or guards the house|asks first/.test(r.out) && (await h.plans()).length === 1, r.out)
  }
  r = await h.plan('light.hall', 'Hall light', 'toggle', 'next 23:00')
  check('a press that turns it the other way is never planned', r.code === 1 && /absolute state/.test(r.out), r.out)
  r = await h.plan('cover.living_room', 'Living room blinds', 'stop', 'next 23:00')
  check('nor a stop', r.code === 1 && /absolute state/.test(r.out), r.out)
  r = await h.plan('light.hall', 'Porch light', 'on', 'next 23:00')
  check('a name the thing does not have any more plans nothing', r.code === 1 && /called “Hall light” now. Nothing was planned/.test(r.out), r.out)
  r = await h.plan('light.hall', 'Hall light', 'on', 'yesterday')
  check('a time that is no time is refused', r.code === 1 && /not one Heme understands/.test(r.out), r.out)
  r = await h.plan('light.hall', 'Hall light', 'on', 'day 0 07:00')
  check('a time that has passed today is said so', r.code === 1 && /passed already/.test(r.out), r.out)
  r = await h.plan('switch.router', 'Router power', 'off', 'next 23:00')
  check('what Heme may not use cannot be planned either', r.code === 1 && /may not use that/.test(r.out), r.out)

  // The time comes.
  fake.calls.length = 0
  h.set(at('2026-12-25T20:59:00Z'))
  await h.pass()
  check('a minute before, nothing', fake.calls.length === 0, JSON.stringify(fake.calls))
  h.set(at('2026-12-25T21:00:20Z'))
  r = await h.pass()
  check('at 22:00 at home the hall light goes on, once', r.code === 0 && callsOf(fake, 'turn_on', 'light.hall') === 1 && state(fake, 'light.hall').state === 'on', r.out + r.err + JSON.stringify(fake.calls))
  let did = await h.did()
  check('it is told as done, quietly, and the plan that came once is over', did.length === 1 && did[0][1] === id && did[0][2] === 'done' && did[0][3] === '2026-12-25 22:00' && (await h.plans()).length === 0, JSON.stringify(did))
  await h.pass()
  h.set(at('2026-12-25T20:30:00Z'))
  await h.pass()
  h.set(at('2026-12-25T21:00:30Z'))
  await h.pass()
  check('the clock set back over it, and forward again: still once', callsOf(fake, 'turn_on', 'light.hall') === 1, JSON.stringify(fake.calls))
  // The clock of the whole computer is wrong for a while, by years and in both directions, as with an empty battery.
  const wrong = path.join(h.home, 'clock.mjs')
  fs.writeFileSync(wrong, "import fs from 'fs'\nDate.now = () => Number(fs.readFileSync(process.env.HEME_CLOCK_FILE, 'utf8'))\n")
  for (const year of ['2036', '1999']) {
    h.set(at(`${year}-01-01T00:00:00Z`))
    await h.pass({ NODE_OPTIONS: `--import=${wrong}` })
    h.set(at('2026-12-25T21:00:40Z'))
    await h.pass({ NODE_OPTIONS: `--import=${wrong}` })
  }
  check('a clock that was years ahead and years behind: still once', callsOf(fake, 'turn_on', 'light.hall') === 1, JSON.stringify(fake.calls))
  fake.set('light.hall', 'off')

  // Turned off at this computer after a plan was made.
  h = await computer(fake)
  r = await h.plan('light.hall', 'Hall light', 'on', 'next 22:00')
  const rights = path.join(h.home, '.config/heme/hands.json'), allowed = JSON.parse(fs.readFileSync(rights, 'utf8'))
  allowed.actions.home_plan.on = false
  fs.writeFileSync(rights, JSON.stringify(allowed), { mode: 0o600 })
  fake.calls.length = 0
  h.set(at('2026-12-25T21:00:10Z')); await h.pass()
  check('deeds at a time are turned off at this computer: a plan from before is not done', r.code === 0 && fake.calls.length === 0 && (await h.did())[0]?.[2] === 'gone', JSON.stringify(fake.calls) + JSON.stringify(await h.did()))

  // A hundred runners look at the same minute: one does it.
  h = await computer(fake)
  r = await h.plan('cover.living_room', 'Living room blinds', 'open', 'days 62 07:00')
  check('every weekday at 7 the blinds open: kept as it was said', r.code === 0 && r.out.split('¦')[3] === 'days 62 07:00' && r.out.split('¦')[4] === '2026-12-28 07:00', r.out)
  fake.calls.length = 0
  h.set(at('2026-12-28T06:00:10Z'))
  let runs = []
  for (let wave = 0; wave < 5; wave++) runs = runs.concat(await Promise.all(Array.from({ length: 20 }, () => h.pass())))
  check('100 runners for the same minute open the blinds once', callsOf(fake, 'open_cover', 'cover.living_room') === 1 && runs.every(x => x.code === 0), JSON.stringify(fake.calls) + runs.filter(x => x.code).map(x => x.out).join())
  check('and it stays planned for the next weekday', (await h.plans())[0]?.[5] === '2026-12-29 07:00', JSON.stringify(await h.plans()))
  // The weekend is no weekday.
  h.set(at('2027-01-02T06:00:10Z'))
  await h.pass()
  check('not on Saturday', callsOf(fake, 'open_cover', 'cover.living_room') === 1, JSON.stringify(fake.calls))

  // A crash between the claim and the deed, then a restart: done once.
  h = await computer(fake)
  r = await h.plan('climate.bedroom', 'Bedroom heating', '21', 'days 127 08:00')
  fake.calls.length = 0
  h.set(at('2026-12-26T07:00:05Z'))
  r = await h.pass({ HEME_PLANS_CRASH: 'after-claim' })
  check('a runner that dies right after its claim did nothing', r.signal === 'SIGKILL' && fake.calls.length === 0, `${r.signal} ${JSON.stringify(fake.calls)}`)
  h.set(at('2026-12-26T07:02:00Z'))
  await h.pass()
  check('the next runner sees the claim left behind and does it, once', callsOf(fake, 'set_temperature', 'climate.bedroom') === 1 && state(fake, 'climate.bedroom').attributes.temperature === 21, JSON.stringify(fake.calls))
  await h.pass(); await h.pass()
  check('and not again', callsOf(fake, 'set_temperature', 'climate.bedroom') === 1, JSON.stringify(fake.calls))
  check('it is told as done', (await h.did())[0]?.[2] === 'done', JSON.stringify(await h.did()))

  // A crash after Home Assistant was asked, before the result was written: it is there already, so not again.
  h = await computer(fake)
  state(fake, 'light.kitchen_lamp').state = 'off'
  r = await h.plan('light.kitchen_lamp', 'Kitchen lamp', 'on', 'days 127 09:00')
  fake.calls.length = 0
  h.set(at('2026-12-26T08:00:05Z'))
  r = await h.pass({ HEME_PLANS_CRASH: 'after-call' })
  check('a runner that dies after asking Home Assistant', r.signal === 'SIGKILL' && callsOf(fake, 'turn_on', 'light.kitchen_lamp') === 1, `${r.signal} ${JSON.stringify(fake.calls)}`)
  await h.pass()
  check('the next one sees the lamp is on already and asks nothing more', callsOf(fake, 'turn_on', 'light.kitchen_lamp') === 1 && (await h.did())[0]?.[2] === 'done', JSON.stringify(fake.calls) + JSON.stringify(await h.did()))

  // The computer was off at the time: missed, said so, and the next day on time.
  h = await computer(fake)
  r = await h.plan('cover.living_room', 'Living room blinds', 'close', 'days 127 10:00')
  fake.calls.length = 0
  h.set(at('2026-12-26T09:30:00Z'))
  await h.pass()
  did = await h.did()
  check('half an hour late is not done late: it is missed, and said so', fake.calls.length === 0 && did.length === 1 && did[0][2] === 'missed', JSON.stringify(fake.calls) + JSON.stringify(did))
  h.set(at('2026-12-27T09:05:00Z'))
  await h.pass()
  check('five minutes late, after a sleep, it is still done', callsOf(fake, 'close_cover', 'cover.living_room') === 1, JSON.stringify(fake.calls))
  // Off for three days: one line, not three.
  h.set(at('2026-12-31T08:00:00Z'))
  await h.pass()
  did = await h.did()
  check('three days off are one missed line, nothing is done', callsOf(fake, 'close_cover', 'cover.living_room') === 1 && did.filter(l => l[2] === 'missed').length === 1, JSON.stringify(did))

  // The clock jumps forward over a time: missed, not done.
  h = await computer(fake)
  r = await h.plan('light.kids', 'Kids light', 'on', 'next 23:30')
  fake.calls.length = 0
  h.set(at('2026-12-25T22:20:00Z'))
  await h.pass()
  h.set(at('2026-12-26T01:00:00Z'))
  await h.pass()
  check('a clock set two hours forward over the time: missed, the light stays off', fake.calls.length === 0 && (await h.did())[0]?.[2] === 'missed' && (await h.plans()).length === 0, JSON.stringify(fake.calls))

  // Summer time.
  h = await computer(fake)
  r = await h.plan('light.kids', 'Kids light', 'on', 'days 127 02:30')
  fake.calls.length = 0
  h.set(at('2027-03-28T00:31:00Z')); await h.pass()
  check('the night the clocks go forward, 2:30 does not come yet at 1:31', callsOf(fake, 'turn_on', 'light.kids') === 0, JSON.stringify(fake.calls))
  h.set(at('2027-03-28T01:30:30Z')); await h.pass()
  h.set(at('2027-03-28T01:35:00Z')); await h.pass()
  check('it comes at 3:30, which is as long after the jump, once', callsOf(fake, 'turn_on', 'light.kids') === 1, JSON.stringify(fake.calls))
  fake.set('light.kids', 'off')
  h.set(at('2027-10-31T00:30:30Z')); await h.pass()
  fake.set('light.kids', 'off')
  h.set(at('2027-10-31T01:30:30Z')); await h.pass()
  check('the night the clocks go back, 2:30 comes twice and is done once', callsOf(fake, 'turn_on', 'light.kids') === 2, JSON.stringify(fake.calls))

  // A device loses its right: its plans go at once, and a plan whose device is not allowed is not done.
  h = await computer(fake)
  r = await h.plan('light.bedroom', 'Bedroom light', 'off', 'days 127 18:00', B)
  check('a second device plans the bedroom light', r.code === 0 && (await h.plans()).length === 1, r.out)
  await h.deed('home_look', {}, { who: `${A} here` })
  check('the computer says it is not allowed any more: its plan goes at once', (await h.plans()).length === 0, JSON.stringify(await h.plans()))
  // Also when what brings that word can't be done, because looking at the home is turned off.
  r = await h.plan('light.bedroom', 'Bedroom light', 'off', 'days 127 18:00', B)
  const file = path.join(h.home, '.config/heme/hands.json'), was = fs.readFileSync(file, 'utf8'), off = JSON.parse(was)
  off.actions.home_look.on = false
  fs.writeFileSync(file, JSON.stringify(off), { mode: 0o600 })
  await h.deed('home_look', {}, { who: `${A} here` })
  fs.writeFileSync(file, was, { mode: 0o600 })
  check('also when looking at the home is turned off', r.code === 0 && (await h.plans()).length === 0, JSON.stringify(await h.plans()))
  r = await h.plan('light.bedroom', 'Bedroom light', 'off', 'days 127 18:00', A)
  const kept2 = JSON.parse(fs.readFileSync(h.file, 'utf8'))
  kept2.who = ['here']
  fs.writeFileSync(h.file, JSON.stringify(kept2), { mode: 0o600 })
  fake.calls.length = 0
  h.set(at('2026-12-26T17:00:10Z')); await h.pass()
  check('a plan of a device that is not allowed when its time comes is not done, and it goes', fake.calls.length === 0 && (await h.did())[0]?.[2] === 'gone' && (await h.plans()).length === 0, JSON.stringify(await h.did()))

  // Renamed between the plan and its time.
  h = await computer(fake)
  r = await h.plan('light.living_room', 'Living room light', 'off', 'days 127 19:00')
  state(fake, 'light.living_room').attributes.friendly_name = 'Reading lamp'
  fake.calls.length = 0
  h.set(at('2026-12-26T18:00:10Z')); await h.pass()
  did = await h.did()
  check('a thing with another name now: nothing is done, it is said, and the plan goes', fake.calls.length === 0 && did[0]?.[2] === 'renamed' && (await h.plans()).length === 0, JSON.stringify(did))
  state(fake, 'light.living_room').attributes.friendly_name = 'Living room light'

  // Home Assistant that is off at the time and back within the grace; and one that dies in the middle.
  h = await computer(fake)
  r = await h.plan('fan.desk', 'Desk fan', 'on', 'days 127 20:00')
  fake.calls.length = 0
  fake.mode = 'wrongkey'
  h.set(at('2026-12-26T19:00:10Z')); await h.pass()
  check('Home Assistant does not let it in at the time: nothing is done yet', fake.calls.length === 0 && (await h.did()).length === 0, JSON.stringify(await h.did()))
  fake.mode = 'good'
  h.set(at('2026-12-26T19:04:00Z')); await h.pass()
  check('back four minutes later: done then, once', callsOf(fake, 'turn_on', 'fan.desk') === 1, JSON.stringify(fake.calls))
  fake.set('fan.desk', 'off')
  fake.mode = 'dies'
  h.set(at('2026-12-27T19:00:10Z')); await h.pass()
  fake.mode = 'good'
  check('one that dies after it was asked: said as not known', callsOf(fake, 'turn_on', 'fan.desk') === 2 && (await h.did())[0]?.[2] === 'unknown', JSON.stringify(await h.did()))
  h.set(at('2026-12-27T19:02:00Z')); await h.pass()
  check('and not asked again', callsOf(fake, 'turn_on', 'fan.desk') === 2, JSON.stringify(fake.calls))

  // Sunset, and in 20 minutes.
  h = await computer(fake)
  h.set(at('2026-12-25T12:00:00Z'))
  r = await h.plan('light.hall', 'Hall light', 'on', 'next sunset')
  check('at sunset: today at 15:56 at home, from where Home Assistant says the home is', r.code === 0 && r.out.split('¦')[3] === 'once 2026-12-25 sunset' && r.out.split('¦')[4] === '2026-12-25 15:56', r.out)
  r = await h.plan('light.kitchen_lamp', 'Kitchen lamp', 'off', 'in 20')
  check('in 20 minutes', r.code === 0 && r.out.split('¦')[3] === `at ${at('2026-12-25T12:20:00Z') / 1000}` && r.out.split('¦')[4] === '2026-12-25 13:20', r.out)
  r = await h.plan('light.kitchen_lamp', 'Kitchen lamp', 'off', 'in 21', B)
  check('the same a minute later from another device is the same plan', r.out.split('¦')[2] === 'same', r.out)
  fake.calls.length = 0
  fake.set('light.hall', 'off')
  h.set(at('2026-12-25T14:56:30Z')); await h.pass()
  check('the hall light goes on at sunset', callsOf(fake, 'turn_on', 'light.hall') === 1, JSON.stringify(fake.calls))
  fake.zone = 'Not/AZone'; fake.latitude = undefined
  r = await h.plan('light.hall', 'Hall light', 'on', 'next sunset')
  check('a Home Assistant that does not say where the home is: no sunset, and where to set it', r.code === 1 && /Location/.test(r.out), r.out)
  fake.zone = 'Europe/Berlin'; fake.latitude = 52.52

  // Taking away, and limits.
  await h.plan('light.hall', 'Hall light', 'off', 'days 127 23:00')
  plans = await h.plans()
  r = await h.deed('home_unplan', { plan: plans[0][1] })
  check('a plan is taken away', r.code === 0 && r.out.startsWith('home unplanned¦') && (await h.plans()).length === plans.length - 1, r.out)
  r = await h.deed('home_unplan', { plan: plans[0][1] })
  check('twice: it is not there any more', r.code === 1 && /not there any more/.test(r.out), r.out)
  h = await computer(fake)
  for (let i = 0; i < 10; i++) await h.plan('light.hall', 'Hall light', i % 2 ? 'on' : 'off', `days ${i + 1} 0${i}:15`)
  r = await h.plan('light.hall', 'Hall light', 'on', 'days 127 11:15')
  check('ten plans of one device, then it is said', r.code === 1 && /10 plans/.test(r.out) && (await h.plans()).length === 10, r.out)
  fs.chmodSync(h.file, 0o666)
  r = await h.plan('light.hall', 'Hall light', 'on', 'days 127 12:15', B)
  check('plans that others could have written are not used', r.code === 1 && /Other people can change/.test(r.out), r.out)
  fs.chmodSync(h.file, 0o600)

  // The runner itself: started with a plan, it does it and ends when nothing is left.
  h = await computer(fake)
  h.set(at('2026-12-25T20:00:00Z'))
  r = await h.plan('light.kids', 'Kids light', 'on', 'in 1')
  fake.calls.length = 0
  fake.set('light.kids', 'off')
  const runner = h.run(['plans'], '', { HEME_PLANS_TICK: '300' })
  await new Promise(res => setTimeout(res, 1500))
  h.set(at('2026-12-25T20:01:05Z'))
  const t0 = Date.now()
  r = await Promise.race([runner, new Promise(res => setTimeout(() => res({ code: 'late' }), 15000))])
  check('the runner does the plan when the clock gets there, and ends when no plan is left', r.code === 0 && callsOf(fake, 'turn_on', 'light.kids') === 1 && Date.now() - t0 < 15000, JSON.stringify(r) + JSON.stringify(fake.calls))

  // Forgetting Home Assistant forgets its plans.
  r = await h.plan('light.kids', 'Kids light', 'off', 'days 127 06:00')
  r = await h.run(['setup', 'home'], 'y\n')
  check('setup home that forgets the key forgets the plans too', /Forgotten/.test(r.out) && !fs.existsSync(h.file), r.out)
} finally {
  await fake.close().catch(() => {})
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true })
}
console.log('failed:', bad)
process.exit(bad ? 1 : 0)
