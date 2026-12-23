// The desktop portal: the supported way on Wayland for a program to press keys or to take a picture of the screen.
// The desktop asks the person once, on its own dialog, and then gives a token for the next time. Each token works once.
import { randomBytes } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { dataDir, dataHome, Fail, privateDir, sleep, within, writePrivate } from "./common.js"
import { v, withBus } from "./dbus.js"

const desktop = "org.freedesktop.portal.Desktop", at = "/org/freedesktop/portal/desktop"
const remote = "org.freedesktop.portal.RemoteDesktop"
const tokenFile = join(dataDir, "typing-token")
/** The name under which the desktop remembers the person's yes. Without it that depends on who started us. */
const app = "heme.companion"
const keyboard = 1

export const hasToken = () => existsSync(tokenFile)
export const canType = () => withBus(async (bus) => (await bus.get(desktop, at, remote, "AvailableDeviceTypes") & keyboard) !== 0).catch(() => false)
export const canShoot = () => withBus((bus) => bus.get(desktop, at, "org.freedesktop.portal.Screenshot", "version")).then(() => true, () => false)

/** The registry knows an app only by its desktop file. */
const register = async (bus) => {
  const dir = join(dataHome, "applications"), file = join(dir, `${app}.desktop`)
  if (!existsSync(file)) {
    mkdirSync(dir, { recursive: true })
    writeFileSync(file, "[Desktop Entry]\nType=Application\nName=Heme\nComment=Lets your Heme devices use this computer\nExec=true\nNoDisplay=true\n", { mode: 0o644 })
  }
  await bus.call(desktop, at, "org.freedesktop.host.portal.Registry", "Register", "sa{sv}", [app, {}]).catch(() => {}) // older portals have no registry
}
/** A portal method answers later, with a signal on an object whose name follows from ours. */
const request = async (bus, face, member, types, values, options, seconds) => {
  const token = `heme${randomBytes(8).toString("hex")}`
  const path = `${at}/request/${bus.name.slice(1).replaceAll(".", "_")}/${token}`
  let done
  const answer = new Promise((resolve) => { done = resolve })
  const deaf = await bus.listen(`type='signal',interface='org.freedesktop.portal.Request',member='Response',path='${path}'`, (head, body) => {
    if (head.path === path && head.member === "Response") done(body)
  })
  try {
    await bus.call(desktop, at, face, member, types, [...values, { ...options, handle_token: v("s", token) }])
    const [code, results] = await within(answer, seconds, "Nobody answered the question on the computer's screen.")
    if (code !== 0) throw new Fail("The desktop did not allow it.", `${member} answered ${code}`)
    return results
  } finally {
    deaf()
  }
}

/** Opens a session that may press keys. With `first` the person is there to answer the desktop's dialog. */
const session = (first, work) => withBus(async (bus) => {
  const old = existsSync(tokenFile) ? readFileSync(tokenFile, "utf8") : undefined
  if (old === undefined && !first) throw new Fail("This computer has not allowed typing yet. Run there: heme-companion setup typing")
  await register(bus)
  const { session_handle: handle } = await request(bus, remote, "CreateSession", "a{sv}", [], { session_handle_token: v("s", `heme${randomBytes(8).toString("hex")}`) }, 10)
  await request(bus, remote, "SelectDevices", "oa{sv}", [handle], { types: v("u", keyboard), persist_mode: v("u", 2), ...(old === undefined ? {} : { restore_token: v("s", old) }) }, 10)
  const { devices, restore_token: next } = await request(bus, remote, "Start", "osa{sv}", [handle, ""], {}, first ? 120 : 20)
  if (typeof next === "string") { privateDir(dataDir); writePrivate(tokenFile, next) }
  if ((devices & keyboard) === 0) throw new Fail("The desktop allowed Heme no keyboard. Run there: heme-companion setup typing")
  // The new keyboard needs a moment before apps listen to it.
  await sleep(150)
  await work((symbol, down) => bus.call(desktop, at, remote, "NotifyKeyboardKeysym", "oa{sv}iu", [handle, {}, symbol, down ? 1 : 0]))
  await sleep(50)
  await bus.call(desktop, handle, "org.freedesktop.portal.Session", "Close").catch(() => {})
  return typeof next === "string"
})

/** Asks for the person's yes. True when the desktop will remember it. */
export const allowTyping = () => session(true, async () => {})
export const typeText = (text) => session(false, async (press) => {
  for (const letter of text) {
    const code = letter.codePointAt(0), symbol = (code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) ? code : 0x01000000 + code
    await press(symbol, true)
    await press(symbol, false)
  }
})
export const pressKeys = (symbols) => session(false, async (press) => {
  const down = []
  try {
    for (const symbol of symbols) { down.unshift(symbol); await press(symbol, true) }
  } finally {
    // A modifier that stays down would change everything the person types next.
    for (const symbol of down) await press(symbol, false)
  }
})
/** Takes a picture of the screen and gives the address of the file. */
export const screenshot = () => withBus(async (bus) => {
  await register(bus)
  const { uri } = await request(bus, "org.freedesktop.portal.Screenshot", "Screenshot", "sa{sv}", [""], { interactive: v("b", false) }, 60)
  if (typeof uri !== "string" || !uri.startsWith("file:///")) throw new Fail("The desktop gave no picture.")
  return uri
})
