// Deeds at home at a time: "turn on the hall light at sunset", "every weekday at 7 open the blinds". One computer keeps
// the plans and does them: the one whose companion holds the key of Home Assistant. A device only proposes a plan through
// hands; what is kept, when it is due and whether it was done is decided here, also while no phone is open.
// docs/HOME.md says why it is done this way.
//
// A deed is done at most once for each time it was meant for, also after a crash, a restart, a sleep, a clock that was set
// or summer time. So the claim on one time is a file that only one process can create, and it is on the disk before
// Home Assistant is asked; the result is written into it after. A time that passed while this computer was off or asleep
// is not done late: after GRACE it counts as missed, and that is said.
//
// Only what can safely happen twice is planned: an absolute state (on, off, 21 degrees, open), never a press that turns
// something the other way. Whatever opens or guards the house is refused here, whatever a device asks.
import { spawn } from "node:child_process"
import { closeSync, fsyncSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeSync } from "node:fs"
import { join } from "node:path"
import { dataDir, Fail, isObject, locked, privateDir, program, readJson, sleep } from "./common.js"
import { Broke, HomeSaid, key as homeKey, plain, plan as homePlan, readHome, withHome } from "./home.js"

export const planFile = join(dataDir, "home-plans.json")
const claimDir = join(dataDir, "home-plans")
const watchFile = join(dataDir, "home-plans.watch")

/** How late a deed may still be done, for a computer that woke up or a Home Assistant that was busy. Later it is missed. */
export const GRACE = 10 * 60_000
/** Plans in all, and of one device. */
const MOST = 30
const MOST_EACH = 10
/** How far back a runner looks for a time that nobody did. Older ones are not worth a line. */
const LOOK_BACK = 8 * 86_400_000
/** What was done is told for a day, and its file kept a little longer. */
const TOLD = 86_400_000
const KEPT = 9 * 86_400_000
/** So many of the newest stay in any case. */
const NEWEST = 300
/** A claim whose process ended, or that is older than any deed takes, is left behind. */
const STUCK = 90_000
const tick = () => Number(process.env.HEME_PLANS_TICK) || 20_000

const deviceId = /^([0-9a-f]{16}|here)$/
const planId = /^p[0-9a-f]{10}$/
const clock = /^([01]\d|2[0-3]):[0-5]\d$/
const sun = new Set(["sunset", "sunrise"])

/** Now, by the clock on the wall. Tests set a pretend clock: a file that holds milliseconds. */
export const now = () => {
  const file = process.env.HEME_CLOCK_FILE
  if (file) {
    try { const n = Number(readFileSync(file, "utf8").trim()); if (Number.isFinite(n) && n > 0) return n } catch {}
  }
  return Date.now()
}

// ------------------------------------------------------------------------------------- time at home
/** Whether a name is a time zone this computer knows, such as Europe/Berlin. */
const zoneOk = (zone) => {
  if (typeof zone !== "string" || zone.length > 64 || !/^[A-Za-z0-9_+/-]+$/.test(zone)) return false
  try { new Intl.DateTimeFormat("en-US", { timeZone: zone }); return true } catch { return false }
}
const formats = new Map()
/** The moment as the clock on the wall at home shows it, written as if that were UTC. */
const wallOf = (ms, zone) => {
  let f = formats.get(zone)
  if (f === undefined) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
    formats.set(zone, f)
  }
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((one) => [one.type, one.value]))
  return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour) % 24, Number(p.minute), Number(p.second))
}
const iso = (wall) => new Date(wall).toISOString()
/** The day at home, as 2026-12-25. */
export const dayOf = (ms, zone) => iso(wallOf(ms, zone)).slice(0, 10)
/** The day at home and the time, as 2026-12-25 16:31: what a device shows. */
export const wallText = (ms, zone) => iso(wallOf(ms, zone)).slice(0, 16).replace("T", " ")
const addDays = (day, n) => iso(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).slice(0, 10)
const weekday = (day) => new Date(`${day}T00:00:00Z`).getUTCDay()

/**
 * The moment at which the wall at home shows that day and time. When summer time skips it (2:30 on the night the clocks go
 * forward) it is the moment as long after the jump as the time was meant after it, 3:30. When the clocks go back and 2:30
 * comes twice, it is the first.
 */
export const momentOf = (day, time, zone) => {
  const [y, m, d] = day.split("-").map(Number), [h, mi] = time.split(":").map(Number)
  const wall = Date.UTC(y, m - 1, d, h, mi)
  const before = wall - (wallOf(wall - 43_200_000, zone) - (wall - 43_200_000))
  const after = wall - (wallOf(wall + 43_200_000, zone) - (wall + 43_200_000))
  const fits = [before, after].filter((t) => wallOf(t, zone) === wall)
  return fits.length > 0 ? Math.min(...fits) : before
}

/**
 * Sunrise or sunset on a day at home, to the minute, from where Home Assistant says the home is. The usual formula of the sun
 * (the one Home Assistant's own sun uses too), with the sun's disc and the air's bending of light. Nothing on a day when the
 * sun doesn't set or rise there.
 */
export const sunOn = (day, which, place) => {
  const rad = Math.PI / 180
  const [y, m, d] = day.split("-").map(Number)
  const n = Date.UTC(y, m - 1, d, 12) / 86_400_000 + 2_440_587.5 - 2_451_545
  const mean = n - place.longitude / 360
  const anomaly = (357.5291 + 0.98560028 * mean) % 360
  const centre = 1.9148 * Math.sin(anomaly * rad) + 0.02 * Math.sin(2 * anomaly * rad) + 0.0003 * Math.sin(3 * anomaly * rad)
  const along = (anomaly + centre + 180 + 102.9372) % 360
  const noon = 2_451_545 + mean + 0.0053 * Math.sin(anomaly * rad) - 0.0069 * Math.sin(2 * along * rad)
  const tilt = Math.asin(Math.sin(along * rad) * Math.sin(23.4397 * rad))
  const cos = (Math.sin(-0.833 * rad) - Math.sin(place.latitude * rad) * Math.sin(tilt)) / (Math.cos(place.latitude * rad) * Math.cos(tilt))
  if (!(cos >= -1 && cos <= 1)) return undefined
  const half = Math.acos(cos) / rad / 360
  const julian = which === "sunset" ? noon + half : noon - half
  return Math.round((julian - 2_440_587.5) * 1440) * 60_000
}

/** Where the home is and its time zone, from Home Assistant's own settings. A zone it doesn't name is this computer's. */
export const placeOf = (config) => {
  const lat = Number(config?.latitude), lon = Number(config?.longitude)
  const zone = zoneOk(config?.time_zone) ? config.time_zone : Intl.DateTimeFormat().resolvedOptions().timeZone
  const known = Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0)
  return { zone, latitude: known ? lat : null, longitude: known ? lon : null }
}
const readPlace = (value) => {
  if (!isObject(value) || !zoneOk(value.zone)) return null
  const lat = typeof value.latitude === "number" && Math.abs(value.latitude) <= 90 ? value.latitude : null
  const lon = typeof value.longitude === "number" && Math.abs(value.longitude) <= 180 ? value.longitude : null
  return { zone: value.zone, latitude: lat === null || lon === null ? null : lat, longitude: lat === null || lon === null ? null : lon }
}

/** When a slot is due on a day: a time of the wall, or the sun. Nothing when the sun doesn't do it that day or the place isn't known. */
const dueOn = (day, slot, place) => {
  if (sun.has(slot)) return place.latitude === null ? undefined : sunOn(day, slot, place)
  return momentOf(day, slot, place.zone)
}

// ---------------------------------------------------------------------------------------- the plans
/**
 * A plan as it is kept. `when` is one of: `once DAY SLOT`, `days MASK SLOT` (Sunday is 1, Saturday 64, as in the rings), or
 * `at SECONDS`. A slot is HH:MM by the wall at home, or sunset or sunrise.
 */
const whenOk = (when) => {
  if (typeof when !== "string" || when.length > 40) return false
  const p = when.split(" ")
  if (p[0] === "at") return p.length === 2 && /^\d{9,11}$/.test(p[1])
  if (p.length !== 3 || !(clock.test(p[2]) || sun.has(p[2]))) return false
  if (p[0] === "once") return /^\d{4}-\d\d-\d\d$/.test(p[1]) && !Number.isNaN(Date.parse(`${p[1]}T00:00:00Z`))
  if (p[0] === "days") return /^\d{1,3}$/.test(p[1]) && Number(p[1]) >= 1 && Number(p[1]) <= 127
  return false
}
const thingOk = (thing) => typeof thing === "string" && (/^[a-z][a-z0-9_]{0,30}\.[a-z0-9_]{1,60}$/.test(thing) || /^lights:([a-z0-9_]{1,48}|all)$/.test(thing))
const toOk = (to) => typeof to === "string" && /^(on|off|open|close|\d{1,3}(\.\d)?)$/.test(to)
const readPlan = (one) => {
  if (!isObject(one) || !planId.test(one.id) || !deviceId.test(one.by) || !thingOk(one.thing) || !toOk(one.to) || !whenOk(one.when)) return undefined
  if (typeof one.called !== "string" || plain(one.called, 48) !== one.called || one.called === "" || !Number.isFinite(one.made)) return undefined
  return { id: one.id, by: one.by, thing: one.thing, called: one.called, to: one.to, when: one.when, made: one.made }
}

/** What is kept: the plans, who may still have them done, and where the home is. Only this user can read or write it. */
export const readPlans = () => {
  const found = readJson(planFile)
  const out = { who: null, place: null, plans: [] }
  if (found === undefined) return out
  out.who = Array.isArray(found.who) ? found.who.filter((one) => typeof one === "string" && deviceId.test(one)).slice(0, 64) : null
  out.place = readPlace(found.place)
  const seen = new Set()
  for (const one of Array.isArray(found.plans) ? found.plans : []) {
    const p = readPlan(one)
    if (p !== undefined && !seen.has(p.id) && out.plans.length < MOST) { seen.add(p.id); out.plans.push(p) }
  }
  return out
}

/** Whole or not at all, and on the disk before it counts: a power cut leaves the old file or the new one. */
const syncDir = (dir) => { try { const fd = openSync(dir, "r"); try { fsyncSync(fd) } finally { closeSync(fd) } } catch {} }
const durable = (file, text) => {
  const next = `${file}.${process.pid}.new`
  rmSync(next, { force: true })
  const fd = openSync(next, "wx", 0o600)
  try { writeSync(fd, text); fsyncSync(fd) } finally { closeSync(fd) }
  renameSync(next, file)
  syncDir(join(file, ".."))
}
/** Changes the plans while no other process of Heme does. */
const change = (work) => {
  privateDir(dataDir)
  return locked(planFile, () => {
    const all = readPlans()
    const out = work(all)
    durable(planFile, JSON.stringify({ v: 1, who: all.who, place: all.place, plans: all.plans }, null, 2) + "\n")
    return out
  })
}

/**
 * Who may still have plans done: the devices that a person allowed at this computer to act, and the computer itself. The
 * Heme device here says so whenever it changes, by a field of a deed that only it writes. A device that is not in it any
 * more loses its plans at once.
 */
export const setWho = (text) => {
  if (typeof text !== "string" || text.length > 2000) return
  const ids = [...new Set(text.split(" ").filter((one) => deviceId.test(one)))].slice(0, 64)
  change((all) => {
    all.who = ids
    all.plans = all.plans.filter((p) => ids.includes(p.by))
  })
}

// --------------------------------------------------------------------------------- times of a plan
/** The times a plan is meant for, from after `from` up to and with `to`: a key that names each, and its moment. */
export const timesOf = (p, place, from, to) => {
  const out = []
  const parts = p.when.split(" ")
  const add = (key, due) => { if (due !== undefined && due > from && due <= to) out.push({ key: `${p.id}.${key}`, due }) }
  if (parts[0] === "at") add(`at${parts[1]}`, Number(parts[1]) * 1000)
  else if (parts[0] === "once") add(`${parts[1]}.${parts[2].replace(":", "")}`, dueOn(parts[1], parts[2], place))
  else {
    const mask = Number(parts[1])
    // A day too many on each side: the sun and summer time move a time across midnight in UTC, never by more.
    for (let day = dayOf(from - 86_400_000, place.zone), last = dayOf(to + 86_400_000, place.zone); day <= last; day = addDays(day, 1)) {
      if ((mask >> weekday(day) & 1) === 1) add(`${day}.${parts[2].replace(":", "")}`, dueOn(day, parts[2], place))
    }
  }
  return out.sort((a, b) => a.due - b.due)
}
/** The next time a plan is meant for, within a year, or nothing. */
export const nextOf = (p, place, at = now()) => {
  for (let from = at; from < at + 370 * 86_400_000; from += 30 * 86_400_000) {
    const found = timesOf(p, place, from, from + 30 * 86_400_000)
    if (found.length > 0) return found[0]
  }
  return undefined
}

/**
 * The time a device proposed, as it is kept: `next 22:00`, `day 1 07:00` (tomorrow), `in 20` (minutes), `days 62 07:00`,
 * each with sunset or sunrise in place of the hour. A time that comes once is fixed to its day now, so that a second
 * device that proposes it, or a retry, is the same plan.
 */
export const fixWhen = (said, place, at = now()) => {
  const p = typeof said === "string" ? said.trim().split(" ") : []
  const slotOk = (slot) => clock.test(slot) || sun.has(slot) && place.latitude !== null
  const noSun = (slot) => sun.has(slot) && place.latitude === null
  const why = (slot) => noSun(slot) ? new Fail("Home Assistant doesn't say where the home is, so sunset and sunrise are not known. In Home Assistant: Settings, System, General, Location.") : new Fail("That time is not one Heme understands.")
  const once = (from, slot) => {
    for (let k = 0; k < 370; k++) {
      const day = addDays(from, k), due = dueOn(day, slot, place)
      if (due !== undefined && due > at + 30_000) return `once ${day} ${slot}`
    }
    throw new Fail("The sun doesn't do that at home in the coming year.")
  }
  if (p[0] === "next" && p.length === 2) {
    if (!slotOk(p[1])) throw why(p[1])
    return once(dayOf(at, place.zone), p[1])
  }
  if (p[0] === "day" && p.length === 3 && /^\d{1,2}$/.test(p[1]) && Number(p[1]) <= 13) {
    if (!slotOk(p[2])) throw why(p[2])
    const day = addDays(dayOf(at, place.zone), Number(p[1])), due = dueOn(day, p[2], place)
    if (due === undefined) throw new Fail("The sun doesn't do that at home on that day.")
    if (due <= at + 30_000) throw new Fail("That time has passed already.")
    return `once ${day} ${p[2]}`
  }
  if (p[0] === "in" && p.length === 2 && /^\d{1,4}$/.test(p[1]) && Number(p[1]) >= 1 && Number(p[1]) <= 1440) return `at ${Math.floor((at + Number(p[1]) * 60_000) / 1000)}`
  if (p[0] === "days" && p.length === 3 && /^\d{1,3}$/.test(p[1]) && Number(p[1]) >= 1 && Number(p[1]) <= 127) {
    if (!slotOk(p[2])) throw why(p[2])
    return `days ${Number(p[1])} ${p[2]}`
  }
  throw new Fail("That time is not one Heme understands.")
}

// ------------------------------------------------------------------------------------------- claims
const claimPath = (key) => join(claimDir, key)
const bootId = () => { try { return readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim() } catch { return "" } }
const readClaim = (file) => { try { const v = JSON.parse(readFileSync(file, "utf8")); return isObject(v) ? v : {} } catch { return undefined } }
/** Takes one time for this process: true when nobody had it. The file is on the disk before anything is done. */
const take = (file, record) => {
  privateDir(claimDir)
  let fd
  try { fd = openSync(file, "wx", 0o600) } catch (error) {
    if (error.code === "EEXIST") return false
    throw error
  }
  try { writeSync(fd, JSON.stringify(record)); fsyncSync(fd) } finally { closeSync(fd) }
  syncDir(claimDir)
  return true
}
const settle = (file, record) => durable(file, JSON.stringify(record))
/** Whether the process that took a time can still be working on it. */
const working = (file, record) => {
  let age = STUCK
  try { age = Math.abs(Date.now() - statSync(file).mtimeMs) } catch {}
  if (age >= STUCK || !record || record.boot !== bootId() || !Number.isInteger(record.pid)) return false
  try { process.kill(record.pid, 0); return true } catch { return false }
}

/** For tests: where a runner stops dead, as a power cut would. */
const crash = (where) => { if (process.env.HEME_PLANS_CRASH === where) process.kill(process.pid, "SIGKILL") }

// ----------------------------------------------------------------------------------------- doing it
/** Whether a thing is as the plan wants it already. Nothing when that can't be read, as of a scene. */
const there = (target, to, states) => {
  for (const one of target) {
    const s = states.find((x) => x.entity_id === one.id)
    if (!isObject(s)) return undefined
    const a = isObject(s.attributes) ? s.attributes : {}
    const n = Number(to)
    if (one.kind === "scene") return undefined
    if (to === "on" || to === "off") {
      if (["heat", "water", "media"].includes(one.kind)) { if ((s.state === "off" || s.state === "standby") !== (to === "off")) return false; continue }
      if (s.state !== to) return false
    } else if (to === "open" || to === "close") {
      if (s.state !== (to === "open" ? "open" : "closed")) return false
    } else if (one.kind === "heat" || one.kind === "water") {
      if (Number(a.temperature) !== n) return false
    } else if (one.kind === "light") {
      if (n === 0 ? s.state !== "off" : s.state !== "on" || Math.abs(Number(a.brightness) / 2.55 - n) > 1) return false
    } else if (one.kind === "cover") {
      if (Number(a.current_position) !== n) return false
    } else if (one.kind === "media") {
      if (Math.abs(Number(a.volume_level) * 100 - n) > 0.5) return false
    } else return undefined
  }
  return true
}

/** What a plan names at home now, as a deed of home_set would: refused when renamed, risky or gone. */
const targetOf = (look, p) => {
  const room = /^lights:([a-z0-9_]{1,48}|all)$/.exec(p.thing)
  if (room) {
    const area = room[1] === "all" ? "" : room[1]
    const named = look.rooms.find((one) => one.id === area)
    if (area && named === undefined) return { state: "renamed", why: "That room is not in Home Assistant any more." }
    if (named && p.called !== named.name) return { state: "renamed", why: `That room is called “${named.name}” now.`, now: named.name }
    const lights = look.things.filter((one) => one.kind === "light" && (area === "" || one.room === area))
    if (lights.length === 0) return { state: "renamed", why: "There is no light there that Heme may use." }
    if (p.to !== "on" && p.to !== "off") return { state: "refused", why: "All the lights go on or off together, nothing else." }
    return { target: lights, calls: [{ domain: "light", service: `turn_${p.to}`, data: {}, target: { entity_id: lights.map((one) => one.id) }, expect: p.to }] }
  }
  const one = look.things.find((t) => t.id === p.thing)
  if (one === undefined) return { state: "renamed", why: "Heme may not use that, or it is not in Home Assistant any more." }
  if (one.name !== p.called) return { state: "renamed", why: `That one is called “${one.name}” now.`, now: one.name }
  if (one.risky) return { state: "refused", why: `${one.name} opens or guards the house, so Heme never does it at a set time.` }
  try {
    const step = homePlan(one, p.to)
    return { target: [one], calls: [step] }
  } catch (error) {
    if (error instanceof Fail) return { state: "refused", why: error.message }
    throw error
  }
}

/** What one time of a plan came to, written into its claim. A plan that can never work again goes. */
const finish = (file, record, state, why = "") => {
  settle(file, { ...record, state, at: now(), ...(why ? { why: plain(why, 160) } : {}) })
  if (["renamed", "refused", "gone"].includes(state)) change((all) => { all.plans = all.plans.filter((one) => one.id !== record.plan) })
}

/**
 * Does one time of a plan that this process took. `again` when an earlier process took it and ended without a result:
 * then it is done only if the thing isn't as wanted yet, which an absolute state allows.
 */
const perform = async (p, time, file, record, again) => {
  // Turned off by the person at this computer, a plan made before does nothing either.
  // Loaded here, because the list of actions holds the ones of this file.
  const { hands } = await import("./hands.js")
  if (hands().find((one) => one.name === "home_plan")?.on !== true) return finish(file, record, "gone", "Deeds at a set time are turned off on this computer.")
  const all = readPlans()
  if (all.who === null || !all.who.includes(p.by)) return finish(file, record, "gone", "The device that planned it may not act at home any more.")
  if (homeKey() === undefined) return finish(file, record, "failed", "Home Assistant is not connected to this computer any more.")
  let sent = false
  try {
    await withHome(async (session) => {
      const look = await readHome(session)
      const it = targetOf(look, p)
      if (it.state) return finish(file, record, it.state, it.why)
      if (again) {
        const was = there(it.target, p.to, await session.ask("get_states"))
        if (was === true) return finish(file, record, "done", "")
        if (was === undefined) return finish(file, record, "unknown", "")
      }
      crash("before-call")
      sent = true
      for (const call of it.calls) await session.ask("call_service", { domain: call.domain, service: call.service, service_data: call.data, target: call.target })
      crash("after-call")
      let ok = false
      for (let i = 0; i < 4 && !ok; i++) {
        if (i > 0) await sleep(700)
        ok = there(it.target, p.to, await session.ask("get_states")) !== false
      }
      return finish(file, record, ok ? "done" : "notyet")
    }, 25)
  } catch (error) {
    if (!(error instanceof Fail)) throw error
    if (sent) return finish(file, record, error instanceof HomeSaid ? "failed" : "unknown", error instanceof Broke ? "" : error.message)
    // Nothing went out: while there is time left, another runner or the next turn tries again.
    if (now() + tick() < time.due + GRACE) { rmSync(file, { force: true }); return }
    return finish(file, record, "failed", error.message)
  }
}

/** One look at every plan: what is due is done, what was left behind is settled, what passed unseen is missed. */
export const pass = async (at = now()) => {
  const all = readPlans()
  if (all.place === null || all.plans.length === 0) { tidy(at); return }
  const gone = []
  for (const p of all.plans) {
    const times = timesOf(p, all.place, Math.max(p.made, at - LOOK_BACK), at)
    const once = !p.when.startsWith("days")
    const missed = []
    for (const time of times) {
      const file = claimPath(time.key), had = readClaim(file)
      const record = { plan: p.id, due: time.due, thing: p.thing, called: p.called, to: p.to, by: p.by, claimed: at, pid: process.pid, boot: bootId() }
      if (had === undefined) {
        if (at - time.due > GRACE) { missed.push({ file, record }); continue }
        if (!take(file, record)) continue
        crash("after-claim")
        await perform(p, time, file, record, false)
      } else if (had.state === undefined && !working(file, had)) {
        // Left behind by a process that ended. One process looks again, and only once.
        const again = `${file}.again`
        if (!take(again, record)) { if (!working(again, readClaim(again))) finish(file, { ...had, ...record }, "unknown", "") }
        else {
          if (at - time.due > GRACE) finish(file, { ...had, ...record }, "unknown", "")
          else await perform(p, time, file, { ...had, ...record }, true)
          rmSync(again, { force: true })
        }
      }
      // A time that comes once is over when it has a result; one that failed before anything went out is tried again.
      if (once && readClaim(file)?.state !== undefined) gone.push(p.id)
    }
    // Of times that passed unseen, only the last is told, as with a missed reminder. The others are only marked.
    missed.forEach(({ file, record }, i) => { if (take(file, record)) settle(file, { ...record, state: i === missed.length - 1 ? "missed" : "passed", at }) })
    if (once && missed.length > 0) gone.push(p.id)
  }
  if (gone.length > 0) change((one) => { one.plans = one.plans.filter((p) => !gone.includes(p.id)) })
  tidy(at)
}

/**
 * Old results go. A claim is what keeps a deed from being done twice, so a clock that is wrong for a while must not take
 * one away: before the time of a claim nothing of it is old, and the newest ones stay whatever the clock says.
 */
const tidy = (at) => {
  let names = []
  try { names = readdirSync(claimDir) } catch { return }
  if (names.length <= NEWEST) return
  const claims = names.map((name) => {
    const file = claimPath(name)
    let made = 0
    try { made = statSync(file).mtimeMs } catch {}
    let due
    try { due = readClaim(file)?.due } catch {}
    return { file, made, due: Number.isFinite(due) ? due : made }
  }).sort((a, b) => b.made - a.made)
  for (const { file, due } of claims.slice(NEWEST)) if (at - due > KEPT) rmSync(file, { force: true })
}

// ----------------------------------------------------------------------------------------- the runner
/** Whether a runner is there: one process, which touches its file every turn. */
const watched = () => {
  try {
    if (Math.abs(Date.now() - statSync(watchFile).mtimeMs) > Math.max(120_000, tick() * 4)) return false
    const pid = Number(readFileSync(watchFile, "utf8"))
    process.kill(pid, 0)
    return pid !== process.pid
  } catch { return false }
}
/** Starts the runner when there are plans and nobody does them. After a restart Heme's first look at this computer does it. */
export const wakePlans = () => {
  if (process.env.HEME_PLANS_RUNNER === "no") return
  try { if (readPlans().plans.length === 0 || watched()) return } catch { return }
  try { spawn(process.execPath, [program, "plans"], { detached: true, stdio: "ignore", env: process.env }).unref() } catch {}
}
/** `heme-companion plans`: does the plans while there are any. `--once` looks once, for tests and by hand. */
export const main = async (args = []) => {
  privateDir(dataDir)
  if (args.includes("--once")) { await pass(); return "" }
  if (watched()) return ""
  for (;;) {
    durable(watchFile, String(process.pid))
    await pass().catch((error) => console.error(error.message))
    if (readPlans().plans.length === 0) break
    // A timer runs late after a sleep, so every turn reads the clock on the wall anew.
    await sleep(tick())
  }
  try { if (readFileSync(watchFile, "utf8") === String(process.pid)) rmSync(watchFile, { force: true }) } catch {}
  return ""
}

// ------------------------------------------------------------------------------------ for a device
/**
 * Lines for the list a device reads: each plan with its next time by the wall at home, then what came of the times of the
 * last day, the newest first. Names are as the plan keeps them, cleaned like every name from the home.
 */
export const planLines = (at = now()) => {
  let all
  try { all = readPlans() } catch { return [] }
  const lines = []
  const zone = all.place?.zone
  for (const p of all.plans) {
    const next = all.place ? nextOf(p, all.place, at) : undefined
    lines.push(["plan", p.id, p.thing, p.to, p.when, next && zone ? wallText(next.due, zone) : "", p.called].join("¦"))
  }
  let names = []
  try { names = readdirSync(claimDir).filter((name) => /^p[0-9a-f]{10}\.[0-9a-z.-]+$/.test(name) && !name.endsWith(".again") && !name.includes(".new")) } catch {}
  const told = []
  for (const name of names) {
    const r = readClaim(claimPath(name))
    if (!r || typeof r.state !== "string" || r.state === "passed" || !Number.isFinite(r.due) || at - r.due > TOLD || r.due > at + 60_000) continue
    if (!planId.test(r.plan) || !thingOk(r.thing) || !toOk(r.to) || typeof r.called !== "string") continue
    told.push(r)
  }
  told.sort((a, b) => b.due - a.due)
  for (const r of told.slice(0, 8)) lines.push(["did", r.plan, r.state, zone ? wallText(r.due, zone) : "", r.thing, r.to, plain(r.called, 48)].join("¦"))
  return lines
}

// ------------------------------------------------------------------------------------------ actions
const arg = (name, about, max) => ({ name, about, max })
const notSet = () => homeKey() === undefined ? { why: "Home Assistant is not connected", fix: "heme-companion setup home" } : undefined

/** home_plan: a device proposes; this computer checks the thing, fixes the time and keeps it, or says why not. */
const propose = async ({ thing, called, to, when }, { by, who } = {}) => {
  if (typeof by !== "string" || !deviceId.test(by)) throw new Fail("Only Heme on this computer can plan deeds at home.")
  if (typeof who === "string") setWho(who)
  if (!toOk(to)) throw new Fail("Only an absolute state can be planned: on, off, open, close or a number. Never a press that turns it the other way.")
  if (!thingOk(thing)) throw new Fail("Heme may not use that, or it is not in Home Assistant any more. Look again.")
  return withHome(async (session) => {
    const [look, config] = await Promise.all([readHome(session), session.ask("get_config").catch(() => ({}))])
    const p = { id: "", by, thing, called: plain(called, 48), to, when: "", made: now() }
    const it = targetOf(look, p)
    if (it.state === "renamed") throw new Fail(`${it.why} Nothing was planned: look again first.`)
    if (it.state) throw new Fail(it.why)
    const place = placeOf(config)
    p.when = fixWhen(when, place, p.made)
    const out = change((all) => {
      if (all.who !== null && !all.who.includes(by)) throw new Fail("This device may not act at home any more.")
      all.place = place
      // The same plan from a second device, or a retry, is the one that is there.
      const same = all.plans.find((one) => one.thing === p.thing && one.to === p.to && (one.when === p.when || one.when.startsWith("at ") && p.when.startsWith("at ") && Math.abs(Number(one.when.slice(3)) - Number(p.when.slice(3))) <= 120))
      if (same) return { p: same, kind: "same" }
      if (all.plans.length >= MOST) throw new Fail(`There are ${MOST} plans at home already. Take one away first.`)
      if (all.plans.filter((one) => one.by === by).length >= MOST_EACH) throw new Fail(`This device has ${MOST_EACH} plans at home already. Take one away first.`)
      p.id = "p" + Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => b.toString(16).padStart(2, "0")).join("")
      all.plans.push(p)
      return { p, kind: "new" }
    })
    wakePlans()
    const next = nextOf(out.p, place, now())
    return ["home planned", out.p.id, out.kind, out.p.when, next ? wallText(next.due, place.zone) : "", out.p.thing, out.p.to, out.p.called].join("¦")
  }, 25)
}

const takeAway = async ({ plan }) => {
  if (!planId.test(plan)) throw new Fail("That plan is not there any more.")
  const gone = change((all) => {
    const one = all.plans.find((p) => p.id === plan)
    all.plans = all.plans.filter((p) => p.id !== plan)
    return one
  })
  if (gone === undefined) throw new Fail("That plan is not there any more.")
  return ["home unplanned", gone.id, gone.thing, gone.to, gone.when, gone.called].join("¦")
}

/** Forgetting Home Assistant forgets its plans: nobody could do them. */
export const forgetPlans = () => { try { rmSync(planFile, { force: true }) } catch {} }

export const actions = [
  {
    name: "home_plan", risk: "safe", on: false,
    args: [arg("thing", "Which thing, as home_look names it", 64), arg("called", "Its name, as home_look shows it", 48), arg("to", "on, off, open, close or a number", 8), arg("when", "next 22:00, day 1 07:00, in 20, days 62 07:00, or sunset or sunrise for the hour", 40)],
    about: "Plan something at home for a time: lights, plugs, heating, blinds, calm scenes. This computer does it then, once",
    why: "Only what is easy to undo and safe to do twice. Whatever opens or guards the house is refused.",
    missing: notSet, setup: "home",
    run: async (values, context) => propose(values, context)
  },
  {
    name: "home_unplan", risk: "safe", on: false, args: [arg("plan", "Which plan, as home_look lists it", 16)],
    about: "Take a plan at home away",
    why: "It only takes away what was planned.",
    missing: notSet, setup: "home",
    run: async (values) => takeAway(values)
  }
]
