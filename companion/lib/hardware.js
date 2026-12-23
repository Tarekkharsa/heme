// What a device may ask about this computer's hardware, and do with it. The list in actions.js takes these in.
import { Fail, oneLine, which } from "./common.js"
import { withBus, withSystem } from "./dbus.js"
import { end, keep, kept } from "./keep.js"
import * as machine from "./machine.js"
import * as network from "./network.js"
import * as power from "./power.js"

const login = "org.freedesktop.login1", loginPath = "/org/freedesktop/login1", manager = `${login}.Manager`
const arg = (name, about, max, only) => ({ name, about, max, only })
const linux = (desk) => desk.mac ? { why: "Heme does this only on Linux so far" } : undefined
const gigabytes = (bytes) => Math.round(bytes / 1e8) / 10

// ------------------------------------------------------------------------------------------ time
const longest = 12 * 3600
const units = { s: 1, m: 60, h: 3600 }
/** "30", "30 minutes", "for 2 hours", "90 s". A bare number is minutes. */
export const readTime = (text) => {
  const found = /^(?:for )?(\d{1,4}(?:\.\d)?) ?(s|sec|seconds?|m|min|minutes?|h|hours?)?$/.exec(text.trim().toLowerCase())
  if (!found) return
  const seconds = Math.round(Number(found[1]) * units[found[2]?.[0] ?? "m"])
  if (seconds < 1 || seconds > longest) throw new Fail("It can be for at most 12 hours.")
  return seconds
}
const needTime = (text) => {
  const seconds = readTime(text)
  if (seconds === undefined) throw new Fail("Say for how long, such as 30 minutes or 2 hours.")
  return { seconds, until: Date.now() + seconds * 1000 }
}
const clock = (at) => { const time = new Date(at); return `${String(time.getHours()).padStart(2, "0")}:${String(time.getMinutes()).padStart(2, "0")}` }
const length = (minutes) => {
  const hours = Math.floor(minutes / 60), rest = minutes % 60, count = (n, what) => `${n} ${what}${n === 1 ? "" : "s"}`
  return [hours > 0 && count(hours, "hour"), (rest > 0 || hours === 0) && count(rest, "minute")].filter(Boolean).join(" ")
}
const ending = ({ seconds, until }) => seconds < 120 ? `for ${seconds} seconds` : `until ${clock(until)}`

// ------------------------------------------------------------------------------------------ looking
const hardware = async (desk) => {
  const [work, mode, net, share, left] = await Promise.all([machine.work(), desk.power(), desk.network(), desk.sharing(), timeLeft()])
  const cell = machine.battery(), { keyboard, screen } = machine.lights(), heat = machine.temperature(), memory = machine.memory(), disk = machine.disk()
  const minutes = left ?? cell?.minutes, say = (value) => value === undefined ? "unknown" : String(value)
  const radio = (name, type) => net[name] ? net[name].on ? "on" : "off" : machine.radio(type) ?? "none"
  const using = cell?.state === "discharging" ? cell.watts : undefined
  const words = [
    cell === undefined ? "This computer has no battery." : `The battery is at ${cell.percent} percent${cell.state === "charging" ? " and charging" : ""}${minutes === undefined || cell.state === "resting" ? "" : cell.state === "charging" ? `, full in about ${length(minutes)}` : `, for about ${length(minutes)}`}${using === undefined ? "" : `, and gives ${using.toFixed(1)} watts`}.`,
    mode && `The power mode is ${oneLine(mode.now, 40)}.`,
    work.percent !== undefined && `The processor is ${work.percent} percent busy${heat === undefined ? "" : ` at ${heat} degrees`}.`,
    work.top.length > 0 && `Most of it goes to ${oneLine(work.top[0].name, 40)}.`
  ]
  const timed = (kind) => { const note = kept(kind); return note ? clock(note.until) : "none" }
  const fields = {
    battery_percent: cell?.percent ?? "none", charging: cell === undefined ? "none" : cell.state === "charging" ? "yes" : "no",
    minutes_left: cell?.state === "discharging" ? say(minutes) : "none", minutes_to_full: cell?.state === "charging" ? say(minutes) : "none",
    watts: using === undefined ? "unknown" : using.toFixed(1),
    power_mode: say(mode && oneLine(mode.now, 40)), power_mode_until: timed("power"),
    brightness_percent: screen?.percent ?? "none", keyboard_light_percent: keyboard?.percent ?? "none",
    wifi: radio("wifi", "wlan"), bluetooth: radio("bluetooth", "bluetooth"),
    temperature_c: say(heat), processor_percent: say(work.percent),
    memory_free_gb: say(memory && gigabytes(memory.free)), memory_gb: say(memory && gigabytes(memory.whole)),
    disk_free_gb: say(disk && gigabytes(disk.free)), disk_gb: say(disk && gigabytes(disk.whole)),
    awake_until: timed("awake"), sharing_until: timed("share"),
    can_share_internet: kept("share") ? "it does now" : share.why ? `no, ${share.why}` : `yes, ${share.own}`
  }
  work.top.forEach((one, i) => { fields[`top_${i + 1}`] = `${oneLine(one.name, 60)} ${one.percent} percent` })
  return `${words.filter(Boolean).join(" ")}\n\n${Object.entries(fields).map(([name, value]) => `${name}: ${value}`).join("\n")}`
}
/** The system's own guess, which knows how the last hours were. Nothing when it has none. */
const timeLeft = () => withSystem(async (bus) => {
  if (!await bus.runs("org.freedesktop.UPower")) return
  const all = await bus.all("org.freedesktop.UPower", "/org/freedesktop/UPower/devices/DisplayDevice", "org.freedesktop.UPower.Device")
  const seconds = Number(all.State === 1 ? all.TimeToFull : all.State === 2 ? all.TimeToEmpty : 0)
  return seconds > 0 ? Math.round(seconds / 60) : undefined
}).catch(() => undefined)

// ------------------------------------------------------------------------------------------ doing
const setPower = async (mode, length) => {
  const wanted = mode.trim().toLowerCase(), time = length.trim()
  if (wanted === "back") {
    if (!await end("power")) return "No power mode was set for a time, so nothing changed."
    return `The power mode is ${(await power.look())?.now ?? "as before"} again.`
  }
  if (!power.modes.includes(wanted)) throw new Fail(`Use one of these: ${power.modes.join(", ")}, back.`)
  if (!(await power.look())?.modes.includes(wanted)) throw new Fail(`This computer has no "${wanted}" mode.`)
  const slow = (more) => more ? ` The computer holds itself back now: ${oneLine(more, 60).replaceAll("-", " ")}.` : ""
  if (/^(always|from now on)$/i.test(time)) {
    // What was set for a time ends first. It would otherwise put an old mode back over this one.
    await end("power")
    return withSystem(async (bus) => {
      const one = await power.daemon(bus)
      await one.set(one.raw(wanted)).catch((error) => { throw new Fail("The power mode did not change.", error.detail) })
      return `The power mode is ${wanted}.${wanted === "fast" ? slow(await one.slowed()) : ""}`
    })
  }
  const program = /^while (.+?)(?: (?:runs|is running|is open))?$/i.exec(time)?.[1]
  const { seconds, until } = program ? { seconds: longest, until: Date.now() + longest * 1000 } : needTime(time)
  const { slowed } = await keep("power", { mode: wanted, program, until, why: `Heme: ${program ? `while ${program} runs` : `for ${time.replace(/^for /i, "")}`}` })
  return `The power mode is ${wanted} ${program ? `while ${program} runs, for at most 12 hours` : ending({ seconds, until })}. Then it goes back.${slow(slowed)}`
}

const setBrightness = async (what, percent) => {
  const light = machine.lights()[what.trim().toLowerCase()], wanted = percent.trim().toLowerCase().replace(/ ?(%|percent)$/, "")
  if (light === undefined) throw new Fail("Use screen or keyboard, whichever this computer has.")
  if (!/^(up|down|\d{1,3})$/.test(wanted)) throw new Fail("Use up, down, or a number from 5 to 100.")
  // Nobody finds the way back on a screen they cannot see. A keyboard may be dark.
  const least = light.subsystem === "backlight" ? 5 : 0
  const goal = Math.min(100, Math.max(least, wanted === "up" ? light.percent + 10 : wanted === "down" ? light.percent - 10 : Number(wanted)))
  // A keyboard often has only three steps, and "up" has to reach the next one.
  let level = Math.round(light.max * goal / 100)
  if (wanted === "up") level = Math.min(light.max, Math.max(level, light.now + 1))
  if (wanted === "down") level = Math.max(0, Math.min(level, light.now - 1))
  level = Math.max(Math.ceil(light.max * least / 100), level)
  await withSystem((bus) => bus.call(login, `${loginPath}/session/auto`, `${login}.Session`, "SetBrightness", "ssu", [light.subsystem, light.name, level]))
    .catch((error) => { throw new Fail("The brightness did not change. It works only while the person's own session is on the screen.", error.detail) })
  return `The ${least > 0 ? "screen" : "keyboard light"} is at ${Math.round(100 * level / light.max)} percent.${/^\d/.test(wanted) && Number(wanted) < least ? ` It does not go below ${least}.` : ""}`
}

const canSleep = () => withSystem(async (bus) => await bus.runs(login) && (await bus.call(login, loginPath, manager, "CanSuspend"))[0] === "yes").catch(() => false)
const goToSleep = async () => {
  // What others hold stays, and the system would refuse without saying so to anybody.
  const [locks] = await withSystem((bus) => bus.call(login, loginPath, manager, "ListInhibitors")).catch(() => [[]])
  const held = locks.find(([what, who, , mode]) => who !== "Heme" && mode === "block" && what.split(":").includes("sleep"))
  if (held) throw new Fail(`${oneLine(held[1], 60)} keeps this computer awake: ${oneLine(held[2], 120)}`)
  await end("awake")
  await end("share")
  await keep("sleep", { until: Date.now() + 3000 })
  return "This computer goes to sleep now. Heme cannot reach it until somebody wakes it there."
}

const portalKeeps = () => withBus((bus) => bus.get("org.freedesktop.portal.Desktop", "/org/freedesktop/portal/desktop", "org.freedesktop.portal.Inhibit", "version")).then(() => true, () => false)

/** What stands in front of a result that the asking device shows as a picture for a camera. core/far.blood knows it too. */
export const codeMark = "heme-code: "
const share = async (time, own, desk) => {
  const now = await desk.sharing(), { seconds, until } = needTime(time)
  // What was on the card has to be what happens. The network may have changed since then.
  if (now.own !== own) throw new Fail(`That changed since you were asked. Now this computer ${now.own}. Ask again.`)
  const { band, channel, device, previous } = now, fresh = network.freshNetwork()
  await keep("share", { band, channel, device, previous, until, ...fresh })
  return `${codeMark}${network.wifiCode(fresh)}\nThis computer's internet is shared ${ending({ seconds, until })}.\n\nScan the code with the other device, or type it there.\nName: ${fresh.ssid}\nPassword: ${fresh.password}\nThis computer ${own}.`
}

// ------------------------------------------------------------------------------------ the actions
export const actions = [
  {
    name: "hardware", risk: "look", on: true, args: [], about: "Battery, power use, power mode, brightness, radios, heat, load, memory, disk, and the programs that use most",
    why: "Only reads. The names of the five busiest programs are in it.",
    missing: linux,
    run: async (_, { desk }) => hardware(desk)
  },
  {
    name: "power_mode", risk: "safe", on: true, about: "Save battery or go faster, always or for a time",
    args: [arg("mode", "saver, balanced, fast, or back to end one that was set for a time", 20), arg("for", "always, a time such as 30 minutes, or while PROGRAM runs. With back: always", 100)],
    why: "At worst the computer is slower or its fan louder. A mode for a time goes back by itself.",
    missing: async (desk) => linux(desk) ?? ((await desk.power())?.modes.length > 1 ? undefined : { why: "neither power-profiles-daemon nor TuneD runs here" }),
    run: async (values) => setPower(values.mode, values.for)
  },
  {
    name: "brightness", risk: "safe", on: true, about: "Change how bright the screen or the keyboard is",
    args: [arg("what", "screen or keyboard", 10), arg("percent", "5 to 100, up or down", 12)],
    why: "Easy to undo. The screen never goes below 5 percent, so it can always be read.",
    missing: async (desk) => {
      const { keyboard, screen } = machine.lights()
      return linux(desk) ?? (screen || keyboard ? await withSystem((bus) => bus.runs(login)).catch(() => false) ? undefined : { why: "logind does not run here" } : { why: "this computer has no light that can be set" })
    },
    now: () => { const all = machine.lights(); return { args: [arg("what", "Which light", 10, ["screen", "keyboard"].filter((name) => all[name])), arg("percent", "5 to 100, up or down", 12)] } },
    run: async ({ what, percent }) => setBrightness(what, percent)
  },
  {
    name: "radio", risk: "ask", on: true, about: "Switch Wi-Fi or Bluetooth on or off",
    args: [arg("which", "wifi or bluetooth", 10, ["wifi", "bluetooth"]), arg("state", "on or off", 3, ["on", "off"])],
    why: "It can cut off a keyboard, headphones or a download. It never switches off the connection that Heme itself uses.",
    missing: async (desk) => linux(desk) ?? (network.radios(await desk.network()).length > 0 ? undefined : { why: "neither NetworkManager nor BlueZ lets this user switch a radio" }),
    now: async (desk) => ({ args: [arg("which", "Which radio", 10, network.radios(await desk.network())), arg("state", "What it should be", 3, ["on", "off"])] }),
    run: async ({ state, which: name }) => {
      if (name === "wifi" && state === "off" && kept("share")) throw new Fail("This computer shares its internet over Wi-Fi now. Use stop_sharing first.")
      return network.setRadio(name, state === "on")
    }
  },
  {
    name: "keep_awake", risk: "safe", on: true, about: "Keep this computer from going to sleep for a time",
    args: [arg("for", "A time such as 30 minutes, at most 12 hours, or off to end it", 20), arg("why", "The reason, which the desktop can show", 100)],
    why: "It costs some battery, ends by itself, and ends when the battery is nearly empty.",
    missing: async (desk) => linux(desk) ?? (which("systemd-inhibit") || await portalKeeps() ? undefined : { why: "neither logind nor the desktop portal can keep it awake" }),
    run: async (values) => {
      if (/^(off|stop)$/i.test(values.for.trim())) return await end("awake") ? "This computer may go to sleep again." : "Heme did not keep it awake."
      const time = needTime(values.for), { screen } = await keep("awake", { until: time.until, why: values.why })
      return `This computer stays awake ${ending(time)}: ${values.why}. ${screen ? "Its screen stays on too." : "Its screen may still go dark."}${machine.battery() ? " Closing the lid can still send it to sleep." : ""}`
    }
  },
  {
    name: "sleep", risk: "ask", on: true, args: [], about: "Send this computer to sleep",
    why: "Work and downloads pause, and nobody can wake it from another device.",
    missing: async (desk) => linux(desk) ?? (await canSleep() ? undefined : { why: "this computer cannot sleep, or this user may not send it to sleep" }),
    run: goToSleep
  },
  {
    name: "share_internet", risk: "ask", on: false, code: true, about: "Open a Wi-Fi network for a time, so that a phone can use this computer's internet",
    args: [arg("for", "A time such as 1 hour, at most 12 hours", 20), arg("this_computer", "What happens to its own connection", 60, [network.stays, network.leaves])],
    why: "Whoever has the new password is on your internet, and can reach your home network through this computer.",
    missing: async (desk) => {
      const open = kept("share")
      if (open) return { why: `the internet is shared already, until ${clock(open.until)}. Use stop_sharing first` }
      const now = linux(desk) ?? await desk.sharing()
      return now.why === undefined ? undefined : now
    },
    now: async (desk) => {
      const now = await desk.sharing()
      return now.why ? undefined : { about: `Open a Wi-Fi network for a time, so a phone can use this internet. ${now.fact}`, args: [arg("for", "A time such as 1 hour, at most 12 hours", 20), arg("this_computer", "What happens to its own connection now", 60, [now.own])] }
    },
    run: async (values, { desk }) => share(values.for, values.this_computer, desk)
  },
  {
    name: "stop_sharing", risk: "safe", on: true, args: [], about: "Close the Wi-Fi network that shares this computer's internet",
    why: "Only ends what share_internet began. At worst a phone is offline.",
    missing: async (desk) => linux(desk) ?? (kept("share") || (await desk.sharing()).why === undefined ? undefined : { why: "nothing is shared, and nothing can be" }),
    run: async () => await end("share") ? "The internet is not shared any more." : "Nothing was shared."
  }
]
