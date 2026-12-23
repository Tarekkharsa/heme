// What has to end by itself: a power mode for half an hour, a computer that stays awake, a shared connection.
//
// A deed is over when its answer is given, so a small process of its own stays behind and ends the thing in time. Wherever the
// system offers it, the system ties the thing to that process: when it crashes, the power mode, the lock against sleep and the
// hotspot go with it. The one thing no system ties to a process has a note on the disk that says what to put back. Whoever of us runs
// next, at the latest when Heme asks for the list of actions again, finds the note without its process and does that.
import { spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { existsSync, linkSync, mkdirSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { dataDir, Fail, home, isObject, privateDir, program, readInput, readJson, Reader, sleep, track, which, within, writeJson } from "./common.js"
import { Bus, v, withSystem } from "./dbus.js"
import { battery, follow, processOf } from "./machine.js"
import { openHotspot } from "./network.js"
import * as power from "./power.js"

const folder = join(dataDir, "keep"), fileOf = (kind) => join(folder, `${kind}.json`)
/** The real /proc, also in tests: this is about our own processes. */
const born = (pid) => processOf(pid, "/proc")?.born
const boot = () => { try { return readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim() } catch { return "" } }
const noteOf = (kind) => { try { return readJson(fileOf(kind)) } catch { return undefined } }
/** Numbers of processes come again, so the moment it began has to fit too. */
const alive = (note) => note !== undefined && note.boot === boot() && note.born !== undefined && born(note.pid) === note.born

// ------------------------------------------------------------------------------- what can be kept
const portal = "org.freedesktop.portal.Desktop", portalPath = "/org/freedesktop/portal/desktop", inhibit = "org.freedesktop.portal.Inhibit"
/** Each starts its thing and gives { undo, over, more }. `over` is asked every few seconds, `stop` ends it at once, `more` goes to whoever asked. */
const kinds = {
  power: async ({ mode, program: name, why }, { note, stop }) => {
    const watched = name === undefined ? undefined : follow(name)
    if (watched && !watched.there) throw new Fail(`No program called "${name}" runs here.`)
    const over = watched && (() => !watched.still())
    const bus = await Bus.open(true), one = await power.daemon(bus)
    if (one === undefined || !one.modes.includes(mode)) throw new Fail("This computer has no such power mode now.")
    const raw = one.raw(mode)
    if (one.hold && one.holds.includes(raw)) {
      const release = await one.hold(raw, why, stop)
      if (await one.now() !== raw) { await release(); throw new Fail("Another program asks for the saver mode now, and that goes first.") }
      return { undo: release, over, more: { slowed: raw === "performance" ? await one.slowed() : "" } }
    }
    const undo = { was: await one.now(), set: raw }
    // The note comes first. A crash between the two then costs nothing.
    note({ undo })
    await one.set(raw)
    return { undo: () => power.putBack(undo), over }
  },
  awake: async ({ why }) => {
    let screen = false
    const session = await Bus.open().catch(() => undefined)
    if (session !== undefined) {
      // 4 is sleep, 8 is the dark screen. It ends when this connection does.
      screen = await session.call(portal, portalPath, inhibit, "Inhibit", "sua{sv}", ["", 12, { reason: v("s", `Heme: ${why}`), handle_token: v("s", `heme${randomBytes(8).toString("hex")}`) }]).then(() => true, () => false)
    }
    const lock = await lockSleep(why)
    if (!screen && !lock) throw new Fail("This computer does not let Heme keep it awake.")
    // An empty battery would end more than the wait it was kept awake for.
    return { undo: () => { lock?.kill("SIGKILL"); session?.close() }, over: () => { const now = battery(); return now?.state === "discharging" && now.percent <= 10 }, more: { screen } }
  },
  share: async (spec) => {
    const bus = await Bus.open(true), { close, open } = await openHotspot(bus, spec)
    return { undo: close, over: async () => !await open() }
  },
  // Not at once, so that the device that asked still gets its answer.
  sleep: async () => ({ undo: (why) => why === "time" ? withSystem((bus) => bus.call("org.freedesktop.login1", "/org/freedesktop/login1", "org.freedesktop.login1.Manager", "Suspend", "b", [false])) : undefined })
}
/**
 * systemd-inhibit holds the lock while the program behind it runs. That is `cat`, which ends when we do, because its input closes then.
 * It repeats a line once the lock is there, so there is no guessing.
 */
const lockSleep = async (why) => {
  if (which("systemd-inhibit") === undefined || which("cat") === undefined) return
  const child = track(spawn(which("systemd-inhibit"), ["--what=idle:sleep", "--who=Heme", `--why=${why}`, "--mode=block", which("cat")], { stdio: ["pipe", "pipe", "ignore"], detached: true }))
  child.on("error", () => {})
  child.stdin.on("error", () => {})
  child.stdin.write("held\n")
  return within(new Reader(child.stdout).line(), 5, "").then(() => ({ kill: () => { try { process.kill(-child.pid, "SIGKILL") } catch {} } }), () => { child.kill("SIGKILL") })
}

// ------------------------------------------------------------------------------ the other process
export const main = async () => {
  let spec
  try { spec = JSON.parse((await readInput(8000, 10)).toString()) } catch {}
  if (!isObject(spec) || !Object.hasOwn(kinds, spec.kind) || !Number.isFinite(spec.until)) throw new Fail("Only Heme's own actions start this.")
  const file = fileOf(spec.kind)
  let stopped, ended
  const stop = () => stopped("stop")
  const asked = new Promise((resolve) => { stopped = resolve })
  for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"]) process.removeAllListeners(signal).on(signal, stop)

  privateDir(dataDir)
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const about = { pid: process.pid, born: born(process.pid), boot: boot(), until: spec.until, label: spec.label }
  // A link is made only when nothing has that name, so there is one of each kind. And nobody ever reads half a note.
  const draft = `${file}.${process.pid}`
  writeJson(draft, about)
  try { linkSync(draft, file) } catch (error) { throw new Fail("Another device changes the same thing right now. Try again in a moment.", error.message) } finally { rmSync(draft, { force: true }) }
  try {
    const { more = {}, over, undo } = await kinds[spec.kind](spec, { stop, note: (part) => writeJson(file, { ...about, ...part }) })
    process.stdout.write(JSON.stringify(more) + "\n")
    // The clock is looked at every few seconds, because a timer stands still while a computer sleeps.
    while (ended === undefined) {
      const left = spec.until - Date.now()
      if (left <= 0) ended = "time"
      else if (await over?.()) ended = "over"
      else ended = await Promise.race([asked, sleep(Math.min(left, 5000))])
    }
    await undo(ended)
  } finally {
    rmSync(file, { force: true })
  }
}

// -------------------------------------------------------------------------------- from the deeds
/** The note of what is kept now, or nothing. */
export const kept = (kind) => { const note = noteOf(kind); return alive(note) ? note : undefined }

/** Puts right what a crash or a power cut left behind. */
export const recover = async (kind) => {
  for (const one of kind ? [kind] : Object.keys(kinds)) {
    const note = noteOf(one)
    if (!existsSync(fileOf(one)) || alive(note)) continue
    if (isObject(note?.undo)) await power.putBack(note.undo)
    // Meanwhile a new one may have begun.
    if (!alive(noteOf(one))) rmSync(fileOf(one), { force: true })
  }
}
/** Ends what is kept and waits until everything is as before. True when there was something. */
export const end = async (kind) => {
  const note = kept(kind)
  if (note !== undefined) {
    try { process.kill(note.pid, "SIGTERM") } catch {}
    for (let i = 0; i < 150 && alive(note); i++) await sleep(100)
    if (alive(note)) try { process.kill(note.pid, "SIGKILL") } catch {}
    for (let i = 0; i < 20 && alive(note); i++) await sleep(100)
  }
  await recover(kind)
  return note !== undefined
}
/** Starts a process that keeps `kind` until the time in `spec`, and waits until the thing is really so. */
export const keep = async (kind, spec) => {
  await end(kind)
  const child = spawn(process.execPath, [program, "keep"], { cwd: home, detached: true, stdio: ["pipe", "pipe", "ignore"] })
  child.on("error", () => {})
  child.stdin.on("error", () => {})
  child.stdin.end(JSON.stringify({ ...spec, kind }))
  const line = await within(new Reader(child.stdout).line(), 60, "It took too long, so it was stopped.").catch((error) => { child.kill("SIGTERM"); throw error.late ? error : new Fail("It did not work.", error.message) })
  child.stdout.destroy()
  child.unref()
  if (line.startsWith("{")) return JSON.parse(line)
  throw new Fail(line)
}
