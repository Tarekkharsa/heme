// What the hardware says about itself, read from /proc and /sys. Nothing here changes anything, and nothing needs root.
import { readdirSync, readFileSync, readlinkSync, statfsSync, statSync } from "node:fs"
import { basename, join } from "node:path"
import { home, me, sleep } from "./common.js"

/** Other places only for tests: a container shows the battery and the radios of the computer it runs on. */
export const proc = process.env.HEME_PROC ?? "/proc"
export const sys = process.env.HEME_SYS ?? "/sys"

const read = (...path) => { try { return readFileSync(join(...path), "utf8").trim() } catch {} }
const list = (...path) => { try { return readdirSync(join(...path)) } catch { return [] } }
const link = (...path) => { try { return basename(readlinkSync(join(...path)).replace(/ \(deleted\)$/, "")) } catch {} }
const number = (...path) => { const text = read(...path); return /^-?\d+$/.test(text ?? "") ? Number(text) : undefined }
const sum = (all) => all.reduce((a, b) => a + b, 0)

// ---------------------------------------------------------------------------------------- battery
/** The computer's own batteries as one, or nothing. The battery of a mouse is not one of them. */
export const battery = () => {
  const root = join(sys, "class/power_supply"), all = []
  for (const name of list(root)) {
    const dir = join(root, name)
    if (read(dir, "type") !== "Battery" || read(dir, "scope") === "Device" || read(dir, "present") === "0") continue
    // Some report energy and power, others charge and current. Both become watts and watt hours.
    const volts = (number(dir, "voltage_now") ?? 0) / 1e6
    const amount = (what) => number(dir, `energy_${what}`) !== undefined ? number(dir, `energy_${what}`) / 1e6 : (number(dir, `charge_${what}`) ?? NaN) / 1e6 * volts
    const watts = number(dir, "power_now") !== undefined ? number(dir, "power_now") / 1e6 : (number(dir, "current_now") ?? NaN) / 1e6 * volts
    all.push({ percent: number(dir, "capacity"), status: read(dir, "status"), now: amount("now"), full: amount("full"), watts: Math.abs(watts) })
  }
  if (all.length === 0) return
  const now = sum(all.map((one) => one.now)), full = sum(all.map((one) => one.full)), watts = sum(all.map((one) => one.watts))
  const state = ["Charging", "Discharging"].find((status) => all.some((one) => one.status === status))?.toLowerCase() ?? "resting"
  const percent = all.length === 1 && all[0].percent !== undefined ? all[0].percent : Math.round(100 * now / full)
  const hours = state === "charging" ? (full - now) / watts : state === "discharging" ? now / watts : NaN
  return { percent, state, watts: watts > 0 ? watts : undefined, minutes: Number.isFinite(hours) && hours < 100 ? Math.round(hours * 60) : undefined }
}

// ----------------------------------------------------------------------------------------- lights
/** The lights that can be set: { screen, keyboard }, each { subsystem, name, now, max }. */
export const lights = () => {
  const light = (subsystem, name) => {
    const dir = join(sys, "class", subsystem, name), now = number(dir, "brightness"), max = number(dir, "max_brightness")
    return now === undefined || !(max > 0) ? [] : [{ subsystem, name, now, max, percent: Math.round(100 * now / max) }]
  }
  // A laptop can list the same screen twice. The kernel's own order of trust, and then the graphics chip that drives a screen now.
  const order = (name) => ["firmware", "platform", "raw"].indexOf(read(sys, "class/backlight", name, "type")) * 2 + (read(sys, "class/backlight", name, "device/enabled") === "disabled" ? 1 : 0)
  const [screen] = list(sys, "class/backlight").sort((a, b) => order(a) - order(b)).flatMap((name) => light("backlight", name))
  const [keyboard] = list(sys, "class/leds").filter((name) => /kbd_backlight/.test(name)).sort().flatMap((name) => light("leds", name))
  return { screen, keyboard }
}

// ------------------------------------------------------------------------------------ temperature
export const temperature = () => {
  const found = []
  for (const name of list(sys, "class/hwmon")) {
    const dir = join(sys, "class/hwmon", name)
    if (/^(coretemp|k10temp|zenpower|cpu_thermal)$/.test(read(dir, "name") ?? "")) found.push(number(dir, "temp1_input"))
  }
  if (found.length === 0) for (const name of list(sys, "class/thermal")) {
    const dir = join(sys, "class/thermal", name)
    if (/x86_pkg_temp|cpu|soc/i.test(read(dir, "type") ?? "")) found.push(number(dir, "temp"))
  }
  const real = found.filter((one) => one > 0 && one < 150_000)
  return real.length > 0 ? Math.round(Math.max(...real) / 1000) : undefined
}

// ----------------------------------------------------------------------------------------- radios
/** "on", "off" or nothing, for `wlan` or `bluetooth`, when no service can say it. */
export const radio = (type) => {
  const all = list(sys, "class/rfkill").map((name) => join(sys, "class/rfkill", name)).filter((dir) => read(dir, "type") === type)
  if (all.length > 0) return all.some((dir) => read(dir, "soft") === "0" && read(dir, "hard") === "0") ? "on" : "off"
}
/** Which card an interface belongs to. Two interfaces of one card share its radio. */
export const card = (name) => link(sys, "class/net", name, "phy80211")

// -------------------------------------------------------------------------------------- processes
/** One process: its number, its parent, the processor time it used and when it began. A dead one that nobody buried is none. */
export const processOf = (pid, root = proc) => {
  const text = read(root, String(pid), "stat")
  if (text === undefined) return
  // The name stands in brackets and can hold brackets itself.
  const end = text.lastIndexOf(")"), rest = text.slice(end + 2).split(" ")
  if (rest[0] === "Z") return
  return { pid: Number(pid), name: text.slice(text.indexOf("(") + 1, end), parent: Number(rest[1]), ticks: Number(rest[11]) + Number(rest[12]), born: rest[19] }
}
const interpreters = /^(node|nodejs|bun|deno|python[\d.]*|perl[\d.]*|ruby[\d.]*|java|gjs(-console)?|(ba|da|z|fi|k)?sh|env)$/
/** Every name a person could mean, the best one first. */
const names = (one) => {
  const exe = link(proc, String(one.pid), "exe"), argv = (read(proc, String(one.pid), "cmdline") ?? "").split("\0")
  const script = argv.slice(1).find((word) => word !== "" && !word.startsWith("-"))
  const first = exe !== undefined && interpreters.test(exe) && script !== undefined ? basename(script) : exe
  return [first, one.name, exe, argv[0] && basename(argv[0])].filter(Boolean)
}
const processes = () => list(proc).filter((name) => /^\d+$/.test(name)).map((pid) => processOf(pid)).filter(Boolean)

/** How busy the processor is, and the five programs that use most of it, over a short moment. */
export const work = async (ms = 1000) => {
  const clock = () => {
    const all = (/^cpu +(.*)$/m.exec(read(proc, "stat") ?? "")?.[1] ?? "").split(" ").slice(0, 8).map(Number)
    return { whole: sum(all), idle: all[3] + (all[4] ?? 0) }
  }
  const before = clock(), old = new Map(processes().map((one) => [`${one.pid} ${one.born}`, one.ticks]))
  await sleep(ms)
  const after = clock(), whole = after.whole - before.whole
  if (!(whole > 0)) return { top: [] }
  const used = new Map()
  for (const one of processes()) {
    const spent = one.ticks - (old.get(`${one.pid} ${one.born}`) ?? 0)
    if (spent <= 0 || one.pid === process.pid) continue
    const [name] = names(one)
    used.set(name, (used.get(name) ?? 0) + spent)
  }
  const share = (ticks) => Math.min(100, Math.round(1000 * ticks / whole) / 10)
  return {
    percent: Math.round(100 * (whole - (after.idle - before.idle)) / whole),
    top: [...used].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, ticks]) => ({ name, percent: share(ticks) }))
  }
}

/** This user's processes of a program, by its exact name. */
export const running = (wanted) => {
  const same = (name) => name.toLowerCase() === wanted.trim().toLowerCase()
  const mine = (pid) => { try { return statSync(join(proc, String(pid))).uid === me } catch { return false } }
  return processes().filter((one) => one.pid !== process.pid && mine(one.pid) && names(one).some(same))
}
/** Says each time it is asked whether the program is still there. It looks at the processes it knows, and at all of them only when those are gone. */
export const follow = (wanted) => {
  let known = running(wanted), missed = 0
  return {
    there: known.length > 0,
    still: () => {
      if (known.some((one) => processOf(one.pid)?.born === one.born)) return true
      known = running(wanted)
      // A program that restarts itself is gone for a moment.
      missed = known.length > 0 ? 0 : missed + 1
      return missed < 2
    }
  }
}

// --------------------------------------------------------------------------------- memory and disk
export const memory = () => {
  const text = read(proc, "meminfo") ?? "", kilobytes = (name) => Number(new RegExp(`^${name}: +(\\d+) kB`, "m").exec(text)?.[1])
  const whole = kilobytes("MemTotal"), free = kilobytes("MemAvailable")
  if (Number.isFinite(whole) && Number.isFinite(free)) return { whole: whole * 1024, free: free * 1024 }
}
export const disk = () => {
  try {
    const { bavail, blocks, bsize } = statfsSync(home)
    return { free: bavail * bsize, whole: blocks * bsize }
  } catch {}
}

// ----------------------------------------------------------------------------- Heme's own connection
/** An address as /proc/net/tcp writes it: each 32-bit word backwards. IPv4 inside IPv6 becomes plain IPv4. */
const address = (hex) => {
  const bytes = Buffer.from(hex, "hex")
  for (let i = 0; i < bytes.length; i += 4) bytes.subarray(i, i + 4).reverse()
  const four = bytes.length === 4 ? bytes : /^0{20}f{4}/.test(bytes.toString("hex")) ? bytes.subarray(12) : undefined
  return four ? [...four].join(".") : plain(bytes.toString("hex").replace(/(.{4})(?!$)/g, "$1:"))
}
/** One spelling for each address. */
export const plain = (text) => {
  if (!text.includes(":")) return text
  try { return new URL(`http://[${text.split("%")[0]}]`).hostname.slice(1, -1) } catch { return text }
}
const loopback = (text) => text.startsWith("127.") || text === "::1"

/**
 * This computer's own addresses at the ends of Heme's connections. Heme is among the programs that started this one. When it
 * talks to a hub on this same computer, the way to the other devices is the hub's, so those connections count.
 */
export const circleAddresses = () => {
  const lines = ["tcp", "tcp6"].flatMap((name) => (read(proc, "net", name) ?? "").split("\n").slice(1)).map((line) => line.trim().split(/\s+/)).filter((all) => all[3] === "01")
  const sockets = lines.map(([, here, there, , , , , , , inode]) => {
    const [local, port] = here.split(":"), [remote, theirs] = there.split(":")
    return { local: address(local), port, remote: address(remote), theirs, inode }
  })
  const mine = new Set()
  for (let pid = process.ppid, i = 0; pid > 1 && i < 8; i++) {
    for (const fd of list(proc, String(pid), "fd")) {
      const inode = /^socket:\[(\d+)\]$/.exec(link(proc, String(pid), "fd", fd) ?? "")?.[1]
      if (inode) mine.add(inode)
    }
    pid = processOf(pid)?.parent ?? 0
  }
  const found = new Set()
  for (const one of sockets.filter(({ inode }) => mine.has(inode))) {
    if (!loopback(one.remote)) found.add(one.local)
    else for (const hub of sockets) if (hub.port === one.theirs && !loopback(hub.remote)) found.add(hub.local)
  }
  return found
}
/** The interfaces that lead to the internet: the best route for each kind of address. */
export const wayOut = () => {
  const best = (all) => all.sort((a, b) => a.metric - b.metric)[0]?.name
  const four = (read(proc, "net/route") ?? "").split("\n").slice(1).map((line) => line.split(/\s+/)).filter((all) => all[1] === "00000000" && all[7] === "00000000").map((all) => ({ name: all[0], metric: Number(all[6]) }))
  const six = (read(proc, "net/ipv6_route") ?? "").split("\n").map((line) => line.split(/\s+/)).filter((all) => /^0{32}$/.test(all[0]) && all[1] === "00" && all[9] !== "lo").map((all) => ({ name: all[9], metric: Number.parseInt(all[5], 16) }))
  return new Set([best(four), best(six)].filter(Boolean))
}
