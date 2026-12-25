// Everything a device may ask of this computer. Nothing outside this list exists.
//
// Each action has a risk, which the device that asks cannot change:
//   look  tells something, changes nothing
//   safe  changes something small that is easy to undo, whatever a misheard word or a confused model makes of it
//   ask   a person reads the exact words on a card and touches yes. All that types, runs, sends or deletes
// `why` is the reason. `lowest` is how far the person at this computer may lower it in hands.json. Raising always works.
import { randomUUID } from "node:crypto"
import { existsSync, lstatSync, readdirSync, realpathSync, rmSync, statSync } from "node:fs"
import { basename, extname, isAbsolute, join, relative, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { apps, findApp } from "./apps.js"
import { clean, dropTemp, Fail, fill, home, isWords, launch, must, oneLine, run, sleep, tempDir, which } from "./common.js"
import { v, withBus } from "./dbus.js"
import { install } from "./desktop.js"
import { actions as hardware } from "./hardware.js"
import { actions as house } from "./home.js"
import { actions as agents } from "./agents.js"
import { actions as plans } from "./plans.js"
import { actions as door } from "./door.js"
import { actions as keyring } from "./keyring.js"
import { harmless, readKeys } from "./keys.js"
import * as portal from "./portal.js"
import * as t3 from "./t3.js"

/** Runs AppleScript. Values go in as arguments of the script and never become part of its text. */
const apple = (lines, values = []) => must(["osascript", ...lines.flatMap((line) => ["-e", line]), "--", ...values], { seconds: 15 }, "macOS did not allow that. Look in System Settings, Privacy & Security, Accessibility.")
const quiet = { more: { LC_ALL: "C" } }
const noDesktop = (desk) => desk.session === "none" ? { why: "there is no desktop session here" } : undefined

// ------------------------------------------------------------------------------------- web pages
/** Addresses inside the house: a router or a program on this computer may act on nothing more than a visit. */
const inside = (name) => {
  const host = name.replace(/\.$/, "") // "localhost." is localhost too.
  if (/^\[/.test(host)) return true // Nobody says an IPv6 address out loud.
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    const [a, b] = host.split(".").map(Number)
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b < 128)
  }
  return !host.includes(".") || /\.(local|localhost|internal|lan|home|home\.arpa|test)$/.test(host)
}
export const readUrl = (text) => {
  let url
  try { url = new URL(text) } catch { throw new Fail("That is not a web address. It must start with https:// or http://") }
  if (!["https:", "http:"].includes(url.protocol)) throw new Fail("Only web addresses open here: https:// or http://")
  if (/[\s\\]/.test(text)) throw new Fail("That web address has characters that do not belong there.")
  if (url.username || url.password) throw new Fail("That web address hides a name in front of the real site, so it is not opened.")
  if (inside(url.hostname)) throw new Fail("That address is inside your own network or computer, so it is not opened from another device.")
  return url
}
const openPage = (desk, url) => launch([desk.mac ? "open" : "xdg-open", url.href], "The browser did not open.")
const opener = (desk) => noDesktop(desk) ?? (desk.mac || desk.has("xdg-open") ? undefined : { why: "xdg-open is not installed", fix: install("xdg-utils") })

// ----------------------------------------------------------------------------------------- files
/** Kinds of files that only get shown. Scripts, programs, app launchers, web pages and documents with macros are not here. */
const kinds = new Set("pdf txt md csv tsv log rtf doc docx odt xls xlsx ods ppt pptx odp pages numbers key epub png jpg jpeg gif webp heic avif bmp tif tiff mp3 m4a ogg oga opus flac wav mp4 m4v mov mkv webm avi srt".split(" "))
const showable = (name) => kinds.has(extname(name).slice(1).toLowerCase())
const expand = (path) => path === "~" ? home : path.startsWith("~/") ? join(home, path.slice(2)) : path
export const folders = (settings) => (Array.isArray(settings.folders) ? settings.folders : []).filter((one) => typeof one === "string").map(expand).filter(isAbsolute).flatMap((dir) => {
  try { return [realpathSync(dir)] } catch { return [] }
})
export const readPath = (text, settings, isMac) => {
  const roots = folders(settings), asked = expand(text)
  if (text.split("/").includes("..")) throw new Fail("A path with .. in it is not opened.")
  const refuse = new Fail(`Heme may not open "${oneLine(text, 200)}". It must exist, in a folder you listed on this computer.`)
  // The real place counts, so a link cannot lead out of a listed folder.
  for (const one of isAbsolute(asked) ? [asked] : roots.map((dir) => join(dir, asked))) {
    let real, at
    try { real = realpathSync(one); at = statSync(real) } catch { continue }
    const root = roots.find((dir) => real === dir || real.startsWith(dir === sep ? sep : dir + sep))
    if (root === undefined) continue
    if (relative(root, real).split(sep).some((part) => part.startsWith("."))) throw new Fail("Hidden files are not opened.")
    if (at.isDirectory()) {
      if (isMac && basename(real).includes(".")) throw new Fail("On a Mac that folder can be a program, so it is not opened.")
      return real
    }
    if (!at.isFile()) continue
    if (!showable(real)) throw new Fail(`Heme only opens documents, pictures, sound and film, not "${oneLine(extname(real) || basename(real), 40)}" files, because some kinds can run something.`)
    return real
  }
  throw refuse
}
const short = (path) => path.startsWith(home + sep) ? "~" + path.slice(home.length) : path
const search = (words, settings) => {
  const wanted = words.toLowerCase().normalize("NFC").split(/\s+/).filter(Boolean), until = Date.now() + 3000
  const found = []
  let left = 50_000
  const walk = (dir, depth) => {
    let entries
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      if (left-- <= 0 || Date.now() > until) return
      if (entry.name.startsWith(".") || entry.name === "node_modules" || /\p{Cc}/u.test(entry.name)) continue
      const path = join(dir, entry.name), name = entry.name.toLowerCase().normalize("NFC")
      if (entry.isDirectory()) { if (depth < 8) walk(path, depth + 1) }
      else if (entry.isFile() && showable(name) && wanted.every((word) => name.includes(word))) found.push([lstatSync(path).mtimeMs, path])
    }
  }
  for (const dir of folders(settings)) walk(dir, 0)
  return found.sort((a, b) => b[0] - a[0]).slice(0, 20).map(([, path]) => short(path))
}
const listed = (desk, settings) => folders(settings).length > 0 ? undefined : { why: "you listed no folder yet", fix: "heme-companion setup hands" }

// --------------------------------------------------------------------------------- sound and media
const loudness = async (desk) => {
  if (desk.mac) {
    const [level, muted] = (await apple(["set now to get volume settings", "return ((output volume of now) as text) & \" \" & ((output muted of now) as text)"])).trim().split(" ")
    return { level: Number(level), muted: muted === "true" }
  }
  if (desk.has("wpctl")) {
    const text = await must(["wpctl", "get-volume", "@DEFAULT_AUDIO_SINK@"], quiet, "The volume cannot be read.")
    return { level: Math.round(100 * Number(/([\d.]+)/.exec(text)?.[1])), muted: text.includes("MUTED") }
  }
  const text = await must(["pactl", "get-sink-volume", "@DEFAULT_SINK@"], quiet, "The volume cannot be read.")
  return { level: Number(/(\d+)%/.exec(text)?.[1]), muted: (await must(["pactl", "get-sink-mute", "@DEFAULT_SINK@"], quiet, "The volume cannot be read.")).includes("yes") }
}
const setLevel = (desk, level) => desk.mac ? apple(["on run argv", "set volume output volume ((item 1 of argv) as integer)", "end run"], [String(level)])
  : must(desk.has("wpctl") ? ["wpctl", "set-volume", "@DEFAULT_AUDIO_SINK@", `${level}%`] : ["pactl", "set-sink-volume", "@DEFAULT_SINK@", `${level}%`], quiet, "The volume did not change.")
const setMute = (desk, on) => desk.mac ? apple([`set volume output muted ${on}`])
  : must(desk.has("wpctl") ? ["wpctl", "set-mute", "@DEFAULT_AUDIO_SINK@", on ? "1" : "0"] : ["pactl", "set-sink-mute", "@DEFAULT_SINK@", on ? "1" : "0"], quiet, "The volume did not change.")
const step = 20

const mediaWords = { play: "Play", pause: "Pause", "play-pause": "PlayPause", stop: "Stop", next: "Next", previous: "Previous" }
const player = "org.mpris.MediaPlayer2"
const media = async (what) => withBus(async (bus) => {
  const [names] = await bus.call("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", "ListNames")
  const found = await Promise.all(names.filter((name) => name.startsWith(`${player}.`)).map(async (name) => ({
    name, status: await bus.get(name, "/org/mpris/MediaPlayer2", `${player}.Player`, "PlaybackStatus").catch(() => "")
  })))
  const one = ["Playing", "Paused", "Stopped"].map((status) => found.find((p) => p.status === status)).find(Boolean)
  if (one === undefined) throw new Fail("No app that plays music or film is open.")
  await bus.call(one.name, "/org/mpris/MediaPlayer2", `${player}.Player`, mediaWords[what])
  return `${{ play: "Playing", pause: "Paused", "play-pause": "Pressed play or pause in", stop: "Stopped", next: "Next in", previous: "Previous in" }[what]} ${oneLine(one.name.slice(player.length + 1).split(".")[0], 40)}.`
})

// --------------------------------------------------------------------------------------- windows
const windows = async (desk) => {
  if (desk.mac) {
    const text = await apple(["set out to \"\"", "tell application \"System Events\"", "repeat with p in (every process whose background only is false)", "repeat with w in (every window of p)", "set out to out & (name of p) & \" - \" & (name of w) & linefeed", "end repeat", "end repeat", "end tell", "return out"])
    return text.split("\n").filter(Boolean).map((title) => ({ title }))
  }
  if (desk.sway) {
    const found = []
    const walk = (node) => {
      if (Number.isInteger(node.id) && node.pid && ["con", "floating_con"].includes(node.type)) found.push({ id: node.id, title: `${node.app_id ?? node.window_properties?.class ?? ""} - ${node.name ?? ""}` })
      for (const next of [...(node.nodes ?? []), ...(node.floating_nodes ?? [])]) walk(next)
    }
    walk(JSON.parse((await run(["swaymsg", "-t", "get_tree", "-r"], { max: 4_000_000 })).out.toString() || "{}"))
    return found
  }
  const text = await must(["wmctrl", "-l"], quiet, "The windows cannot be listed.")
  return text.split("\n").map((line) => /^(0x[0-9a-f]+)\s+(-?\d+)\s+\S+ (.*)$/.exec(line)).filter((found) => found && found[2] !== "-1").map(([, id, , title]) => ({ id, title }))
}
const windowTools = (desk) => noDesktop(desk) ?? (desk.mac || desk.sway ? undefined
  : desk.session === "x11" ? desk.has("wmctrl") ? undefined : { why: "wmctrl is not installed", fix: install("wmctrl") }
  : { why: `${desk.name} on Wayland tells no other program about its windows, and nothing changes that. open_app brings most open apps to the front` })

// ------------------------------------------------------------------------------------------ keys
const type = async (desk, text) => {
  const { way } = await desk.typing()
  // On stdin, because arguments are visible to every program on this computer.
  // For a letter that is on no key, xdotool puts it on one for a moment, and a busy app needs longer to notice.
  const delay = /^[ -~]*$/.test(text) ? "12" : "60"
  if (way === "xdotool") await must(["xdotool", "type", "--clearmodifiers", "--delay", delay, "--file", "-"], { input: text, seconds: 90 }, "The text could not be typed.")
  else if (way === "wtype") await must(["wtype", "-"], { input: text, seconds: 60 }, "The text could not be typed.")
  else if (way === "ydotool") await must(["ydotool", "type", "--file", "-"], { input: text, seconds: 60 }, "The text could not be typed.")
  else if (way === "mac") await apple(["on run argv", "tell application \"System Events\" to keystroke (item 1 of argv)", "end run"], [text])
  else await portal.typeText(text)
}
const press = async (desk, { key, held }) => {
  const { way } = await desk.typing(), failed = "The keys could not be pressed."
  if (way === "xdotool") await must(["xdotool", "key", "--clearmodifiers", [...held.map((h) => h[0]), key[0]].join("+")], {}, failed)
  // Its keyboard is gone right after the key. A window that has not learned of it by then loses the key.
  else if (way === "wtype") await must(["wtype", "-s", "60", ...held.flatMap((h) => ["-M", h[3]]), "-k", key[0], ...held.flatMap((h) => ["-m", h[3]]), "-s", "60"], {}, failed)
  else if (way === "ydotool") {
    const codes = [...held.map((h) => h[2]), key[2]]
    await must(["ydotool", "key", ...codes.map((c) => `${c}:1`), ...codes.toReversed().map((c) => `${c}:0`)], {}, failed)
  } else if (way === "mac") await apple([`tell application "System Events" to key code ${key[3]}${held.length > 0 ? ` using {${held.map((h) => h[4]).join(", ")}}` : ""}`])
  else await portal.pressKeys([...held.map((h) => h[1]), key[1]])
}
const typing = async (desk) => { const at = await desk.typing(); return at.way === undefined ? at : undefined }

// -------------------------------------------------------------------------------------- the rest
const lock = async (desk) => {
  if (desk.mac) {
    const old = "/System/Library/CoreServices/Menu Extras/User.menu/Contents/Resources/CGSession"
    if (existsSync(old)) await must([old, "-suspend"], {}, "The screen was not locked.")
    else await must(["pmset", "displaysleepnow"], {}, "The screen was not locked.")
    return existsSync(old) ? "The screen is locked." : "The screen is off. It is locked if your Mac asks for the password at once after sleep."
  }
  const savers = [["org.gnome.ScreenSaver", "/org/gnome/ScreenSaver"], ["org.freedesktop.ScreenSaver", "/org/freedesktop/ScreenSaver"]]
  const locked = await withBus(async (bus) => {
    const [names] = await bus.call("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", "ListNames")
    for (const [name, path] of savers) {
      if (!names.includes(name)) continue
      // Some desktops answer only when the screen is unlocked again, so what counts is whether it is locked now.
      bus.call(name, path, name, "Lock").catch(() => {})
      for (let i = 0; i < 15; i++) {
        await sleep(200)
        if (await bus.get(name, path, name, "Active").catch(() => bus.call(name, path, name, "GetActive").then(([on]) => on)).catch(() => false)) return true
      }
    }
    return false
  }).catch(() => false)
  if (locked) return "The screen is locked."
  const session = /^[A-Za-z0-9]{1,20}$/.test(process.env.XDG_SESSION_ID ?? "") ? [process.env.XDG_SESSION_ID] : []
  await must(["loginctl", "lock-session", ...session], {}, "The screen was not locked.")
  return "This computer was told to lock its screen. It does not say whether it did."
}
const notify = async (desk, text) => {
  if (desk.mac) return apple(["on run argv", "display notification (item 1 of argv) with title \"Heme\"", "end run"], [text])
  // Some desktops read tags in this text, and a link in it should not work.
  const plain = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  await withBus((bus) => bus.call("org.freedesktop.Notifications", "/org/freedesktop/Notifications", "org.freedesktop.Notifications", "Notify", "susssasa{sv}i", ["Heme", 0, "", "Heme", plain, [], { urgency: v("y", 1) }, -1]))
    .catch((error) => { throw new Fail("This desktop shows no messages.", error.detail ?? error.message) })
}
const shoot = async (desk, file) => {
  const { way } = await desk.shooting(), failed = "The picture of the screen did not work."
  if (way === "portal") {
    const theirs = fileURLToPath(await portal.screenshot())
    return { image: theirs, drop: () => rmSync(theirs, { force: true }) }
  }
  await must({ mac: ["screencapture", "-x", file], maim: ["maim", file], scrot: ["scrot", file], grim: ["grim", file] }[way], {}, failed)
  return { image: file, drop: () => {} }
}
/** Words the way a person writes them: quotes keep spaces. What only a shell understands is refused, not passed on as if it worked. */
export const splitWords = (text) => {
  const words = []
  let now, quote
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quote !== undefined) {
      if (c === quote) quote = undefined
      else if (c === "\\" && quote === "\"" && "\"\\".includes(text[i + 1])) now += text[++i]
      else now += c
    } else if (c === "'" || c === "\"") { quote = c; now ??= "" }
    else if (c === "\\" && i + 1 < text.length) now = (now ?? "") + text[++i]
    else if (/\s/.test(c)) { if (now !== undefined) words.push(now); now = undefined }
    else if ("|&;<>()$`*?{}#".includes(c)) throw new Fail(`This runs one program, not a shell, so "${c}" has no meaning here. Put quotes around it if you mean the character.`)
    else now = (now ?? "") + c
  }
  if (quote !== undefined) throw new Fail("A quote is open in that command.")
  if (now !== undefined) words.push(now)
  if (words.length === 0 || words[0] === "") throw new Fail("There is no command.")
  return words
}
const said = (result) => clean(`${result.out}${result.err === "" ? "" : `\n${result.err}`}`.trim()) + (result.cut ? "\n… (the rest is cut)" : "")

// ------------------------------------------------------------------------------------ the actions
const arg = (name, about, max) => ({ name, about, max })
export const builtIn = [
  {
    name: "list_apps", risk: "look", on: true, args: [], about: "The apps that can be opened here",
    why: "Tells which apps are installed. Changes nothing.",
    run: async () => apps().filter((app) => !app.terminal).map((app) => app.names[0]).join("\n") || "No apps."
  },
  {
    name: "open_app", risk: "safe", on: true, args: [arg("name", "The app's exact name, as in list_apps", 100)], about: "Open an app, or bring it to the front",
    why: "The worst mistake opens an app nobody wanted. Only an exact name counts, no arguments go along, and terminals stay closed because they can run anything.",
    missing: (desk) => noDesktop(desk) ?? (desk.mac || desk.has("gio") || desk.has("gtk-launch") ? undefined : { why: "gio is not installed", fix: install("libglib2.0-bin") }),
    run: async ({ name }, { desk, settings }) => {
      const app = findApp(name, Array.isArray(settings.also) ? settings.also : [])
      await launch(desk.mac ? ["open", app.file] : desk.has("gio") ? ["gio", "launch", app.file] : ["gtk-launch", app.id.replace(/^-+/, "")], `${app.names[0]} did not open.`)
      return `Opened ${app.names[0]}.`
    }
  },
  {
    name: "find_files", risk: "look", on: true, args: [arg("words", "Words in the file's name", 200)], about: "Find documents by name, in the folders the person listed",
    why: "Tells names of files, only inside listed folders. Opens and changes nothing.",
    missing: listed,
    run: async ({ words }, { settings }) => search(words, settings).join("\n") || "No document has that name."
  },
  {
    name: "open_file", risk: "safe", on: true, args: [arg("path", "A path from find_files", 1000)], about: "Open a document, picture, song or film on this computer's screen",
    why: "Only shows a file, only from listed folders, and only kinds that cannot run something.",
    missing: (desk, settings) => opener(desk) ?? listed(desk, settings),
    run: async ({ path }, { desk, settings }) => {
      const file = readPath(path, settings, desk.mac)
      await launch([desk.mac ? "open" : "xdg-open", file], "The file did not open.")
      return `Opened ${short(file)}.`
    }
  },
  {
    name: "open_url", risk: "ask", lowest: "safe", on: true, args: [arg("url", "A full address with https://", 2000)], about: "Open a web page in this computer's browser",
    why: "A visit sends the address to a site, signed in as you. A model that was tricked could put private words in it.",
    missing: opener,
    run: async ({ url }, { desk }) => {
      const page = readUrl(url)
      await openPage(desk, page)
      return `Opened ${page.hostname}.`
    }
  },
  {
    name: "web_search", risk: "ask", lowest: "safe", on: true, args: [arg("words", "What to search for", 300)], about: "Search the web in this computer's browser",
    why: "Sends the words to a search engine, and a misheard sentence can hold something private.",
    missing: opener,
    run: async ({ words }, { desk, settings }) => {
      const page = readUrl(fill([typeof settings.url === "string" ? settings.url : "https://duckduckgo.com/?q={words}"], { words: encodeURIComponent(words) })[0])
      await openPage(desk, page)
      return `Searched for "${words}".`
    }
  },
  {
    name: "media", risk: "safe", on: true, args: [arg("what", Object.keys(mediaWords).join(", "), 20)], about: "Control the music or film that plays here",
    why: "The worst mistake is a pause or the wrong song.",
    missing: (desk) => desk.mac ? undefined : noDesktop(desk),
    run: async ({ what }, { desk }) => {
      const wanted = what.trim().toLowerCase()
      if (!Object.hasOwn(mediaWords, wanted)) throw new Fail(`Use one of these: ${Object.keys(mediaWords).join(", ")}.`)
      if (!desk.mac) return media(wanted)
      const words = { play: "play", pause: "pause", "play-pause": "playpause", stop: "pause", next: "next track", previous: "previous track" }[wanted]
      const answer = await apple(["repeat with a in {\"Spotify\", \"Music\"}", "if application a is running then", `if (a as text) is "Spotify" then`, `tell application "Spotify" to ${words}`, "else", `tell application "Music" to ${words}`, "end if", "return a as text", "end if", "end repeat", "return \"\""])
      if (answer.trim() === "") throw new Fail("Neither Music nor Spotify is open.")
      return `Done in ${answer.trim()}.`
    }
  },
  {
    name: "volume", risk: "safe", on: true, args: [arg("change", "up, down, mute, unmute, or a number from 0 to 100", 10)], about: "Change how loud this computer is",
    why: `Easy to undo. It gets louder by at most ${step} points at a time, so "ten" heard as "hundred" hurts nobody's ears.`,
    missing: (desk) => desk.mac || desk.has("wpctl") || desk.has("pactl") ? undefined : { why: "neither wpctl nor pactl is installed", fix: install("wireplumber") },
    run: async ({ change }, { desk }) => {
      const wanted = change.trim().toLowerCase()
      if (wanted === "mute" || wanted === "unmute") { await setMute(desk, wanted === "mute"); return wanted === "mute" ? "The sound is off." : "The sound is on." }
      if (!/^(up|down|\d{1,3}%?)$/.test(wanted)) throw new Fail("Use up, down, mute, unmute, or a number from 0 to 100.")
      const { level } = await loudness(desk)
      if (!Number.isFinite(level)) throw new Fail("The volume cannot be read.")
      const goal = Math.min(100, wanted === "up" ? level + 10 : wanted === "down" ? Math.max(0, level - 10) : Number.parseInt(wanted, 10))
      const next = goal > level ? Math.min(goal, level + step) : goal
      await setLevel(desk, next)
      return next < goal ? `The volume is ${next}. It goes up ${step} at a time, so ask again for more.` : `The volume is ${next}.`
    }
  },
  {
    name: "type_text", risk: "ask", on: true, args: [arg("text", "The exact text, one line", 1000)], about: "Type text into the window in front on this computer",
    why: "Nobody can be sure which window is in front: a chat, a form or a terminal. It never presses Enter.",
    missing: typing,
    run: async ({ text }, { desk }) => { await type(desk, text); return `Typed ${[...text].length} characters.` }
  },
  {
    name: "press_keys", risk: "safe", on: true, args: [arg("keys", `One of: ${harmless.join(", ")}`, 40)], about: "Press a key that only moves around",
    why: "Only a fixed list that moves the view, the text cursor, a slide, the tab or the window. Everything else is in press_other_keys.",
    missing: typing,
    run: async ({ keys }, { desk }) => {
      const wanted = readKeys(keys)
      if (!harmless.includes(wanted.name)) throw new Fail(`${wanted.name} is not one of the harmless keys. Use press_other_keys, which asks first.`)
      await press(desk, wanted)
      return `Pressed ${wanted.name}.`
    }
  },
  {
    name: "press_other_keys", risk: "ask", on: false, args: [arg("keys", "Such as enter or ctrl+s", 40)], about: "Press any key or combination of keys",
    why: "Enter can send a message or run a command, and others close windows, delete, or log out.",
    missing: typing,
    run: async ({ keys }, { desk }) => { const wanted = readKeys(keys); await press(desk, wanted); return `Pressed ${wanted.name}.` }
  },
  {
    name: "list_windows", risk: "look", on: true, args: [], about: "The windows that are open here",
    why: "Tells the titles of windows, which can hold names or subjects. Changes nothing.",
    missing: windowTools,
    run: async (_, { desk }) => (await windows(desk)).map(({ title }) => oneLine(title, 200)).join("\n") || "No window is open."
  },
  {
    name: "focus_window", risk: "safe", on: true, args: [arg("title", "Words from the window's title, as in list_windows", 200)], about: "Bring a window to the front",
    why: "Only changes which window is in front. It does nothing when more than one window fits.",
    missing: windowTools,
    run: async ({ title }, { desk }) => {
      const all = await windows(desk), wanted = title.trim().toLowerCase()
      const exact = all.filter((one) => oneLine(one.title, 200).toLowerCase() === wanted), found = exact.length > 0 ? exact : all.filter((one) => one.title.toLowerCase().includes(wanted))
      if (found.length !== 1) throw new Fail(found.length === 0 ? "No window has that title." : `${found.length} windows fit: ${found.slice(0, 5).map((one) => oneLine(one.title, 80)).join("; ")}. Say more of the title.`)
      const [one] = found
      if (desk.mac) await apple(["on run argv", "tell application \"System Events\"", "repeat with p in (every process whose background only is false)", "repeat with w in (every window of p)", "if ((name of p) & \" - \" & (name of w)) is (item 1 of argv) then", "set frontmost of p to true", "perform action \"AXRaise\" of w", "return", "end if", "end repeat", "end repeat", "end tell", "error \"gone\"", "end run"], [one.title])
      else if (desk.sway) await must(["swaymsg", `[con_id=${one.id}] focus`], {}, "The window did not come to the front.")
      else await must(["wmctrl", "-i", "-a", one.id], {}, "The window did not come to the front.")
      return `In front: ${oneLine(one.title, 200)}`
    }
  },
  {
    name: "lock_screen", risk: "safe", on: true, args: [], about: "Lock this computer's screen",
    why: "Loses nothing. The person types their password to go on.",
    missing: (desk) => desk.mac ? undefined : noDesktop(desk),
    run: async (_, { desk }) => lock(desk)
  },
  {
    name: "notify", risk: "safe", on: true, args: [arg("text", "What to show", 300)], about: "Show a message on this computer's screen",
    why: "Only shows words, always under the name Heme, and links in them do not work.",
    missing: noDesktop,
    run: async ({ text }, { desk }) => { await notify(desk, text); return "The message is on the screen." }
  },
  ...hardware,
  ...house,
  ...plans,
  ...agents,
  ...door,
  ...keyring,
  {
    name: "look_at_screen", risk: "ask", on: false, args: [arg("question", "What to find out", 500)], about: "Take a picture of the screen and answer a question about it",
    why: "The picture can show passwords and private messages, and it goes to the program you chose.",
    missing: async (desk, settings) => {
      if (!isWords(settings.run)) return { why: "no program is set that looks at the picture", fix: "heme-companion setup hands" }
      if (which(settings.run[0]) === undefined) return { why: `${oneLine(settings.run[0], 60)} is not installed` }
      const at = await desk.shooting()
      return at.way === undefined ? at : undefined
    },
    run: async ({ question }, { desk, settings }) => {
      const dir = tempDir()
      try {
        const { image, drop } = await shoot(desk, join(dir, "screen.png"))
        try {
          return clean(await must(fill(settings.run, { image, question: guard(settings.run, "question", question) }), { seconds: 90 }, "The program that looks at the picture did not work.")) || "It gave no answer."
        } finally {
          drop()
        }
      } finally {
        dropTemp(dir)
      }
    }
  },
  {
    name: "start_thread", risk: "ask", on: false, args: [arg("project", "The project's name in T3 Code", 200), arg("task", "The whole task, in one line", 4000)], about: "Start a coding agent on a task in T3 Code",
    why: "An agent starts to work on your code and costs money.",
    missing: async () => t3.connected() ? undefined : { why: "T3 Code is not connected", fix: "heme-companion setup t3" },
    run: async ({ project, task }, { settings }) => {
      const { projects } = await t3.tool("t3_project_list", { limit: 200 }), same = (a, b) => String(a).trim().toLowerCase() === b.trim().toLowerCase()
      const found = (Array.isArray(projects) ? projects : []).filter((one) => same(one.title, project))
      if (found.length !== 1) throw new Fail(found.length > 1 ? "T3 Code has more than one project with that name." : `T3 Code has no project called "${project}". It has: ${(projects ?? []).slice(0, 20).map((one) => oneLine(one.title, 60)).join(", ")}.`)
      const title = task.split(/\s+/).slice(0, 6).join(" ").slice(0, 60)
      // The agent asks before it changes anything, unless the person at this computer chose otherwise.
      const mode = ["approval-required", "auto-accept-edits", "auto"].includes(settings.mode) ? settings.mode : "approval-required"
      const sent = await t3.tool("t3_thread_launch", { projectId: found[0].id, title, message: task, runtimeMode: mode, clientRequestId: randomUUID() })
      return `Started "${title}" in ${oneLine(found[0].title, 60)}.${t3.address(sent.link) ? ` ${t3.address(sent.link)}` : ""}`
    }
  },
  {
    name: "run_command", risk: "ask", on: false, args: [arg("command", "One program and its arguments", 1000)], about: "Run a command on this computer",
    why: "A command can do anything you can do. It always asks, and it runs one program without a shell.",
    run: async ({ command }) => {
      const result = await run(splitWords(command), { seconds: 60, max: 16_000 }), text = said(result)
      if (result.late) throw new Fail(`It was ended after a minute.\n${text}`)
      if (result.code !== 0) throw new Fail(`It ended with status ${result.code ?? "unknown"}.\n${text}`)
      return text || "Done. It printed nothing."
    }
  }
]

// ------------------------------------------------------------------------------- the person's own
const levels = ["look", "safe", "ask"]
const shells = /^(ba|da|z|fi|k|c|tc|a)?sh$|^(python|perl|ruby|node|bun|deno|php|lua|osascript|pwsh|powershell)[\d.]*$/
const holes = (word) => [...word.matchAll(/\{([a-z][a-z0-9_]*)\}/g)].map(([, name]) => name)
/** A value at the start of an argument must not turn into an option, unless a `--` before it already says that options are over. */
const guard = (template, name, value) => {
  const end = template.indexOf("--")
  const bare = template.some((word, i) => word.startsWith(`{${name}}`) && (end < 0 || end > i))
  if (bare && value.startsWith("-")) throw new Fail(`"${name}" may not start with a dash here.`)
  return value
}
/** Turns an entry of hands.json into an action, or says what is wrong with it. */
export const readOwn = (entry) => {
  const { about, args = [], name, risk = "ask", run: argv, seconds = 30 } = entry ?? {}
  const wrong = (text) => { throw new Fail(`In hands.json, your action "${oneLine(name ?? "without a name", 40)}" ${text}`) }
  if (typeof name !== "string" || !/^[a-z][a-z0-9_]{0,31}$/.test(name)) wrong("needs a name of small letters, digits and _.")
  if (builtIn.some((one) => one.name === name)) wrong("has the name of a built-in action.")
  if (typeof about !== "string" || about.trim() === "") wrong("needs \"about\": one sentence that says what it does.")
  if (!levels.includes(risk)) wrong("needs a \"risk\": look, safe or ask.")
  if (!isWords(argv)) wrong("needs \"run\": a list with the program and its arguments.")
  if (!Array.isArray(args) || args.length > 8) wrong("needs \"args\" as a list of at most 8.")
  for (const one of args) {
    if (typeof one?.name !== "string" || !/^[a-z][a-z0-9_]{0,31}$/.test(one.name) || typeof one.about !== "string" || !Number.isInteger(one.max) || one.max < 1 || one.max > 4000) wrong("has an argument without a name, an about, or a max from 1 to 4000.")
    if (one.only !== undefined && !isWords(one.only)) wrong(`has an argument "${one.name}" whose "only" is not a list of words.`)
  }
  if (new Set(args.map((one) => one.name)).size !== args.length) wrong("names an argument twice.")
  if (holes(argv[0]).length > 0) wrong("may not take the program itself from an argument.")
  const used = argv.flatMap(holes)
  for (const hole of used) if (!args.some((one) => one.name === hole)) wrong(`uses {${hole}}, which is not in its args.`)
  for (const one of args) if (!used.includes(one.name)) wrong(`never uses its argument "${one.name}".`)
  // The usual way to undo all of this: a value inside the text of a script, or in the place of one. The value would be code.
  argv.forEach((word, i) => {
    const program = basename(word), rest = argv.slice(i + 1)
    if (/^(ssh|eval|su)$/.test(program) && rest.some((next) => holes(next).length > 0)) wrong("gives an argument to ssh or su, which hand it to a shell.")
    if (!shells.test(program)) return
    const flag = rest.findIndex((next) => !next.startsWith("-") || /^-\w*[ceEr]$|^--(eval|command|print|run)$|^-Command$/.test(next))
    const script = flag < 0 ? rest.length : rest[flag].startsWith("-") ? flag + 1 : flag
    if (rest.slice(0, script + 1).some((next) => holes(next).length > 0)) wrong("puts an argument inside the text of a script, where it could run anything. Give it to the script as its own argument after that instead.")
  })
  const time = Number.isFinite(seconds) ? Math.max(1, Math.min(300, seconds)) : 30
  return {
    name, about: oneLine(about, 200), risk, on: true, own: true,
    args: args.map((one) => ({ name: one.name, about: oneLine(one.about, 200), max: one.max, only: one.only })),
    why: "You added it, and chose its risk.",
    missing: () => which(argv[0]) === undefined ? { why: `${oneLine(argv[0], 60)} is not installed` } : undefined,
    run: async (values) => {
      for (const one of args) guard(argv, one.name, values[one.name])
      const result = await run(fill(argv, values), { seconds: time, max: 16_000 }), text = said(result)
      if (result.late) throw new Fail(`It was ended after ${time} seconds.\n${text}`)
      if (result.code !== 0) throw new Fail(`It ended with status ${result.code ?? "unknown"}.\n${text}`)
      return text || "Done."
    }
  }
}
