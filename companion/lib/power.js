// The power mode: power-profiles-daemon, TuneD's stand-in for it (tuned-ppd), or TuneD alone. All let the person at the computer do this without root.
import { Fail } from "./common.js"
import { v, withSystem } from "./dbus.js"

/** What each mode is called there. */
const daemons = [
  { kind: "ppd", name: "org.freedesktop.UPower.PowerProfiles", path: "/org/freedesktop/UPower/PowerProfiles" },
  { kind: "ppd", name: "net.hadess.PowerProfiles", path: "/net/hadess/PowerProfiles" },
  { kind: "tuned", name: "com.redhat.tuned", path: "/Tuned" }
]
const called = {
  ppd: { saver: "power-saver", balanced: "balanced", fast: "performance" },
  tuned: { saver: "powersave", balanced: "balanced", fast: "throughput-performance" }
}
export const modes = Object.keys(called.ppd)

/** The daemon that runs here, or nothing. `now`, `set` and `hold` use the daemon's own names, `raw` and `word` translate. */
export const daemon = async (bus) => {
  for (const { kind, name, path } of daemons) {
    if (!await bus.runs(name)) continue
    const words = called[kind], face = kind === "tuned" ? "com.redhat.tuned.control" : name
    const has = kind === "tuned" ? (await bus.call(name, path, face, "profiles"))[0] : (await bus.get(name, path, face, "Profiles")).map((one) => one.Profile)
    return {
      raw: (mode) => words[mode],
      word: (raw) => modes.find((mode) => words[mode] === raw) ?? raw,
      modes: modes.filter((mode) => has.includes(words[mode])),
      now: async () => kind === "tuned" ? (await bus.call(name, path, face, "active_profile"))[0] : bus.get(name, path, face, "ActiveProfile"),
      set: async (raw) => {
        if (kind === "ppd") return bus.set(name, path, face, "ActiveProfile", v("s", raw))
        const [ok, why] = (await bus.call(name, path, face, "switch_profile", "s", [raw], 30)).flat()
        if (ok !== true) throw new Fail("The power mode did not change.", why)
      },
      slowed: async () => kind === "ppd" ? bus.get(name, path, face, "PerformanceDegraded").catch(() => "") : "",
      /**
       * Asks for a mode only as long as this connection lives. When we crash, the daemon itself goes back to what was before.
       * It offers that for these two modes. `lost` is called when the person picks a mode by hand, which ends it.
       */
      hold: kind === "tuned" ? undefined : async (raw, why, lost) => {
        let cookie
        await bus.listen(`type='signal',interface='${face}',member='ProfileReleased'`, (head, [one]) => { if (head.member === "ProfileReleased" && one === cookie) lost() })
        ;[cookie] = await bus.call(name, path, face, "HoldProfile", "sss", [raw, why, "heme.companion"])
        return () => bus.call(name, path, face, "ReleaseProfile", "u", [cookie]).catch(() => {})
      },
      holds: ["power-saver", "performance"]
    }
  }
}
/** { modes, now } or nothing, for the list of what can be done here. */
export const look = () => withSystem(async (bus) => {
  const one = await daemon(bus)
  return one && { modes: one.modes, now: one.word(await one.now()) }
}).catch(() => undefined)

/** Puts back what was before. If somebody chose another mode since, that choice stays. */
export const putBack = (undo) => withSystem(async (bus) => {
  const one = await daemon(bus)
  if (one !== undefined && await one.now() === undo.set) await one.set(undo.was)
})
