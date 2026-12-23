// The apps that are installed, from the same files the desktop's own menu reads.
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { dataHome, Fail, home, mac, oneLine } from "./common.js"

const terminals = /^(.*\.)?(konsole|yakuake|xterm|uxterm|kitty|alacritty|foot(client)?|ghostty|wezterm(-gui)?|ptyxis|tilix|terminator|guake|warp|console|gnome-terminal(-server)?|terminal|iterm2?|script editor|automator)$/i

const files = (dir, prefix = "", depth = 0) => {
  let found = []
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory() && depth < 3) found = found.concat(files(join(dir, entry.name), `${prefix}${entry.name}-`, depth + 1))
      else if (entry.name.endsWith(".desktop")) found.push([prefix + entry.name.slice(0, -8), join(dir, entry.name)])
    }
  } catch {}
  return found
}
const read = (id, file) => {
  let text
  try {
    if (statSync(file).size > 1_000_000) return
    text = readFileSync(file, "utf8")
  } catch { return }
  const own = {}
  let inside = false
  for (const line of text.split("\n")) {
    if (line.startsWith("[")) inside = line.trim() === "[Desktop Entry]"
    const at = line.indexOf("=")
    if (inside && at > 0 && !line.startsWith("#")) own[line.slice(0, at).trim()] ??= line.slice(at + 1).trim()
  }
  const lang = (process.env.LC_MESSAGES || process.env.LANG || "").split(/[._@]/)
  const names = [own[`Name[${lang[0]}_${lang[1]}]`], own[`Name[${lang[0]}]`], own.Name].filter(Boolean).map((name) => oneLine(name, 80))
  return {
    id, file, names,
    shown: own.Type === "Application" && own.NoDisplay !== "true" && own.Hidden !== "true" && names.length > 0,
    terminal: own.Terminal === "true" || /(^|;)TerminalEmulator(;|$)/.test(own.Categories ?? "") || terminals.test(id)
  }
}
const macApps = () => ["/Applications", "/System/Applications", "/System/Applications/Utilities", join(home, "Applications")].flatMap((dir) => {
  try {
    return readdirSync(dir).filter((name) => name.endsWith(".app")).map((name) => ({ id: name.slice(0, -4), file: join(dir, name), names: [name.slice(0, -4)], shown: true, terminal: terminals.test(name.slice(0, -4)) }))
  } catch { return [] }
})

/** Every app a person sees in the menu. The first file for a name wins, as in the menu, also when it hides the app. */
export const apps = () => {
  if (mac) return macApps()
  const dirs = [dataHome, ...(process.env.XDG_DATA_DIRS || "/usr/local/share:/usr/share").split(":"), join(home, ".local/share/flatpak/exports/share"), "/var/lib/flatpak/exports/share", "/var/lib/snapd/desktop"]
  const all = new Map()
  for (const dir of new Set(dirs.filter((dir) => dir.startsWith("/")))) {
    for (const [id, file] of files(join(dir, "applications"))) if (!all.has(id)) all.set(id, read(id, file))
  }
  return [...all.values()].filter((app) => app?.shown).sort((a, b) => a.names[0].localeCompare(b.names[0]))
}

/** The one app with exactly this name. A guess would open something nobody asked for. */
export const findApp = (wanted, allowed = []) => {
  const same = (text) => text.toLowerCase().normalize("NFC") === wanted.trim().toLowerCase().normalize("NFC")
  const all = apps(), found = all.filter((app) => same(app.id) || app.names.some(same))
  if (found.length === 0) {
    const near = all.filter((app) => app.names.some((name) => wanted.toLowerCase().split(/\s+/).some((word) => word.length > 2 && name.toLowerCase().includes(word)))).slice(0, 5)
    throw new Fail(`There is no app called "${oneLine(wanted, 80)}" here.${near.length > 0 ? ` Close: ${near.map((app) => app.names[0]).join(", ")}.` : ""}`)
  }
  if (found.length > 1) throw new Fail(`More than one app has that name. Use one of these: ${found.map((app) => app.id).join(", ")}.`)
  const [app] = found
  if (app.terminal && !allowed.includes(app.id)) throw new Fail(`${app.names[0]} is a terminal. Heme does not open those, because a terminal can run anything.`)
  return app
}
