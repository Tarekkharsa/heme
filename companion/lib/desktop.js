// What kind of desktop this is, and which tools it has.
import { existsSync } from "node:fs"
import { join } from "node:path"
import { mac, me, which } from "./common.js"
import * as network from "./network.js"
import * as portal from "./portal.js"
import { look as lookAtPower } from "./power.js"

const env = process.env
const once = (work) => { let value; return () => value ??= work() }

export const look = () => {
  const name = env.XDG_CURRENT_DESKTOP ?? ""
  const session = mac ? "mac" : env.WAYLAND_DISPLAY || (env.XDG_SESSION_TYPE === "wayland" && env.DISPLAY) ? "wayland" : env.DISPLAY ? "x11" : "none"
  const has = (tool) => which(tool) !== undefined
  const desk = {
    mac, session, has,
    name: mac ? "macOS" : name || "unknown desktop",
    gnome: /gnome|unity/i.test(name),
    kde: /kde/i.test(name),
    sway: Boolean(env.SWAYSOCK) && has("swaymsg"),
    portalTypes: once(portal.canType),
    portalShoots: once(portal.canShoot),
    /** How keys get pressed here: { way } when it works, or { why, fix }. */
    typing: once(() => typing(desk)),
    shooting: once(() => shooting(desk)),
    power: once(lookAtPower),
    network: once(network.look),
    sharing: once(async () => network.sharing(await desk.network()))
  }
  return desk
}
const ydotoolReady = () => [env.YDOTOOL_SOCKET, env.XDG_RUNTIME_DIR && join(env.XDG_RUNTIME_DIR, ".ydotool_socket"), `/run/user/${me}/.ydotool_socket`, "/tmp/.ydotool_socket"].some((file) => file && existsSync(file))

const typing = async (desk) => {
  if (desk.mac) return { way: "mac" }
  if (desk.session === "none") return { why: "there is no desktop session here" }
  if (desk.session === "x11") return desk.has("xdotool") ? { way: "xdotool" } : { why: "xdotool is not installed", fix: install("xdotool") }
  // GNOME and KDE do not have what wtype needs. Desktops such as Sway do, and most of them have no portal for keys.
  if (!desk.gnome && !desk.kde && desk.has("wtype")) return { way: "wtype" }
  if (await desk.portalTypes()) return portal.hasToken() ? { way: "portal" } : { why: "the desktop wants your permission once", fix: "heme-companion setup typing" }
  if (desk.has("ydotool") && ydotoolReady()) return { way: "ydotool" }
  return desk.gnome || desk.kde
    ? { why: "the desktop portal does not answer", fix: install(desk.gnome ? "xdg-desktop-portal-gnome" : "xdg-desktop-portal-kde") }
    : { why: "wtype is not installed", fix: install("wtype") }
}
const shooting = async (desk) => {
  if (desk.mac) return { way: "mac" }
  if (desk.session === "none") return { why: "there is no desktop session here" }
  if (desk.session === "x11") {
    const way = ["maim", "scrot"].find(desk.has)
    if (way) return { way }
  } else if (!desk.gnome && !desk.kde && desk.has("grim")) return { way: "grim" }
  if (await desk.portalShoots()) return { way: "portal" }
  const tool = desk.session === "x11" ? "scrot" : "grim"
  return { why: "nothing here can take a picture of the screen", fix: desk.gnome ? install("xdg-desktop-portal-gnome") : install(tool) }
}

/** The one command that installs something on this computer. */
export const install = (name) => {
  if (mac) return `brew install ${name}`
  for (const [tool, start] of [["apt-get", "sudo apt install"], ["dnf", "sudo dnf install"], ["pacman", "sudo pacman -S"], ["zypper", "sudo zypper install"], ["apk", "sudo apk add"]]) {
    if (which(tool)) return `${start} ${name}`
  }
  return `install ${name} with your system's package manager`
}
