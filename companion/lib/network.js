// The radios and the networks, through NetworkManager and BlueZ. The person at the computer may use both without root.
import { randomInt, randomUUID } from "node:crypto"
import { existsSync } from "node:fs"
import { userInfo } from "node:os"
import { Fail, run, sleep, which } from "./common.js"
import { v, withSystem } from "./dbus.js"
import { install } from "./desktop.js"
import { card, circleAddresses, plain, wayOut } from "./machine.js"

const nm = "org.freedesktop.NetworkManager", root = "/org/freedesktop/NetworkManager"
const bluez = "org.bluez", adapter = "org.bluez.Adapter1"
const kinds = { 1: "cable", 2: "wifi", 5: "bluetooth", 8: "mobile" }
const none = (path) => path === undefined || path === "/"

// ----------------------------------------------------------------------------------------- looking
const device = async (bus, path) => {
  const all = await bus.all(nm, path, `${nm}.Device`)
  const one = { path, name: all.IpInterface || all.Interface, wire: all.Interface, kind: kinds[all.DeviceType] ?? "other", ready: all.State > 20, active: none(all.ActiveConnection) ? undefined : all.ActiveConnection, addresses: [] }
  for (const [name, face] of [["Ip4Config", "IP4Config"], ["Ip6Config", "IP6Config"]]) {
    if (one.active && !none(all[name])) one.addresses.push(...(await bus.get(nm, all[name], `${nm}.${face}`, "AddressData").catch(() => [])).map((at) => plain(String(at.address))))
  }
  if (one.kind === "wifi") {
    const wifi = await bus.all(nm, path, `${nm}.Device.Wireless`)
    // It can be a hotspot (0x40), and it can protect one with WPA2 and AES (0x20 and 0x08).
    one.hotspot = (wifi.WirelessCapabilities & 0x68) === 0x68
    if (!none(wifi.ActiveAccessPoint)) one.frequency = await bus.get(nm, wifi.ActiveAccessPoint, `${nm}.AccessPoint`, "Frequency").catch(() => undefined)
  }
  return one
}
const looked = async (bus) => {
  const out = {}
  if (await bus.runs(nm)) {
    const [all, [may]] = await Promise.all([bus.all(nm, root, nm), bus.call(nm, root, nm, "GetPermissions")])
    out.devices = await Promise.all(all.Devices.map((path) => device(bus, path)))
    out.may = (what) => may[`${nm}.${what}`] === "yes"
    out.uplink = none(all.PrimaryConnection) ? undefined : await bus.get(nm, all.PrimaryConnection, `${nm}.Connection.Active`, "Devices").then((paths) => out.devices.find((one) => paths.includes(one.path)))
    if (out.devices.some((one) => one.kind === "wifi")) out.wifi = { on: all.WirelessEnabled && all.WirelessHardwareEnabled, blocked: !all.WirelessHardwareEnabled }
  }
  if (await bus.runs(bluez)) {
    const [all] = await bus.call(bluez, "/", "org.freedesktop.DBus.ObjectManager", "GetManagedObjects")
    const found = Object.keys(all).sort().find((path) => all[path][adapter])
    if (found) out.bluetooth = { path: found, on: all[found][adapter].Powered, connected: Object.values(all).filter((one) => one["org.bluez.Device1"]?.Connected).length }
  }
  return out
}
/** Everything the actions below need to know, or as much of it as there is. */
export const look = () => withSystem(looked).catch(() => ({}))

/** The devices over which Heme reaches the circle: its own connection when that can be seen, and always the way out. */
export const inUse = ({ devices = [], uplink }) => {
  const mine = circleAddresses(), out = wayOut()
  const found = devices.filter((one) => one === uplink || out.has(one.name) || one.addresses.some((at) => mine.has(at)))
  // A tunnel or a bridge goes over a real device, and which one is not said here. Then every one that is up counts.
  return found.some((one) => one.kind !== "other") ? found : devices.filter((one) => one.active !== undefined)
}

// ------------------------------------------------------------------------------------------ radios
export const radios = (net) => [net.wifi && net.may("enable-disable-wifi") && "wifi", net.bluetooth && "bluetooth"].filter(Boolean)
const spoken = { wifi: "Wi-Fi", bluetooth: "Bluetooth" }

export const setRadio = (which, on) => withSystem(async (bus) => {
  // Looked at again now, because the connection may have changed since the list was made.
  const net = await looked(bus), now = net[which], name = spoken[which]
  if (now === undefined) throw new Fail(`This computer has no ${name} now.`)
  if (now.on === on) return `${name} is ${on ? "on" : "off"} already.`
  if (!on && inUse(net).some((one) => one.kind === which)) throw new Fail(`Heme reaches your other devices over this ${name}, so it does not switch it off: you could not switch it on again from there. Do it at the computer, or connect a cable first.`)
  if (on && now.blocked) throw new Fail("A switch or key on the computer keeps its Wi-Fi off. Only somebody there can change that.")
  const set = (on) => which === "wifi" ? bus.set(nm, root, nm, "WirelessEnabled", v("b", on)) : bus.set(bluez, now.path, adapter, "Powered", v("b", on))
  await set(on).catch((error) => { throw new Fail(on ? `${name} did not go on. Airplane mode, or a switch on the computer, may keep it off.` : `${name} did not go off.`, error.detail) })
  for (let i = 0; i < 20; i++) {
    if ((which === "wifi" ? await bus.get(nm, root, nm, "WirelessEnabled") : await bus.get(bluez, now.path, adapter, "Powered")) === on) {
      const lost = which === "bluetooth" && !on && now.connected > 0 ? ` ${now.connected === 1 ? "One device that was connected to it is" : `${now.connected} devices that were connected to it are`} cut off.` : ""
      return `${name} is ${on ? "on" : "off"}.${lost}`
    }
    await sleep(200)
  }
  throw new Fail(`${name} was told to go ${on ? "on" : "off"}, but it did not.`)
})

// --------------------------------------------------------------------------------------- sharing
/** What `iw` says about one card: whether it can be in a network and be a hotspot at the same time. Nothing when it says nothing. */
export const both = (text) => {
  const all = [...text.matchAll(/\*\s*((?:#\{[^}]*\} <= \d+,\s*)+)total <= (\d+)/g)]
  if (all.length === 0) return /interface combinations are not supported/.test(text) ? false : undefined
  return all.some(([, limits, total]) => {
    const groups = [...limits.matchAll(/#\{([^}]*)\} <= (\d+)/g)].map(([, types, most]) => ({ types: types.split(",").map((one) => one.trim()), most: Number(most) }))
    const joins = groups.filter((one) => one.types.includes("managed")), opens = groups.filter((one) => one.types.includes("AP"))
    return Number(total) >= 2 && joins.some((a) => opens.some((b) => a !== b || a.most >= 2))
  })
}
const cardCan = async (one) => {
  const tool = which("iw") ?? which("/usr/sbin/iw") ?? which("/sbin/iw"), phy = card(one.wire)
  if (tool === undefined || phy === undefined) return
  return both((await run([tool, "phy", phy, "info"], { more: { LC_ALL: "C" } }).catch(() => ({ out: "" }))).out.toString())
}
/** NetworkManager gives a hotspot's guests their addresses with this program. Where it keeps its programs elsewhere, nobody can tell. */
const noDnsmasq = () => existsSync("/usr/sbin/NetworkManager") && !["/usr/sbin/dnsmasq", "/usr/bin/dnsmasq", "/usr/local/sbin/dnsmasq"].some((file) => existsSync(file))

export const stays = "stays online", leaves = "stays online, but leaves its Wi-Fi network"
/**
 * Whether this computer can share its internet, and what happens to its own connection: { device, own, fact, band, channel }, or { why, fix }.
 * One Wi-Fi interface is either in a network or a hotspot. Sharing the internet that comes over the same interface would end it.
 */
export const sharing = async (net) => {
  if (net.devices === undefined) return { why: "NetworkManager does not run here" }
  const cards = net.devices.filter((one) => one.kind === "wifi")
  if (cards.length === 0) return { why: "this computer has no Wi-Fi" }
  if (!net.wifi.on) return { why: "Wi-Fi is off" }
  const able = cards.filter((one) => one.hotspot && one.ready)
  if (able.length === 0) return { why: "this Wi-Fi card cannot open a protected network of its own" }
  if (!["wifi.share.protected", "network-control", "settings.modify.own"].every(net.may)) return { why: "this user may not open a Wi-Fi network here without an administrator" }
  if (noDnsmasq()) return { why: "dnsmasq is not installed", fix: install(which("apt-get") ? "dnsmasq-base" : "dnsmasq") }
  if (net.uplink === undefined) return { why: "this computer is not online, so there is no internet to share" }

  const used = inUse(net), free = able.filter((one) => !used.includes(one))
  // One that is in no network comes first, because then nothing at all is lost.
  const pick = free.find((one) => one.active === undefined) ?? free[0]
  if (pick === undefined) {
    if (net.uplink.kind !== "wifi") return { why: "Heme reaches your other devices over this Wi-Fi card, and sharing would cut that connection" }
    const can = await cardCan(net.uplink)
    return {
      why: `this computer is online only over the same Wi-Fi card, so opening a network would end its own connection and leave no internet to share. ${can === undefined ? "Whether the card could do both is not known" : can ? "The card could do both, but only after an administrator gives it a second interface" : "The card cannot do both"}`,
      fix: `connect a cable${can ? `, or: sudo iw dev ${net.uplink.wire} interface add heme0 type __ap` : ""}`
    }
  }
  const near = pick.active === undefined ? cards.find((one) => one !== pick && one.frequency && card(one.wire) !== undefined && card(one.wire) === card(pick.wire)) : undefined
  // The radio of a card that is in a network stays on that network's channel.
  const channel = near && (near.frequency < 2484 ? (near.frequency - 2407) / 5 : near.frequency === 2484 ? 14 : near.frequency < 5900 ? (near.frequency - 5000) / 5 : 0)
  if (channel === 0) return { why: "this Wi-Fi card is in a network at 6 GHz, where it cannot open one of its own" }
  const online = { cable: "It is on a cable", wifi: near ? "This Wi-Fi card can do both" : "It is online over another Wi-Fi card", bluetooth: "It is online over Bluetooth", mobile: "It is online over mobile data" }[net.uplink.kind] ?? "It is online another way"
  return {
    device: pick.path, previous: pick.active, own: pick.active ? leaves : stays, band: near && near.frequency > 3000 ? "a" : "bg", channel,
    fact: `${online}, so it stays online${pick.active ? ", but its own Wi-Fi connection ends meanwhile" : ""}.`
  }
}

/** No letters that look alike, because somebody may have to type it. 16 of 31 is 79 bits. */
const letters = "abcdefghjkmnpqrstuvwxyz23456789"
const some = (count) => Array.from({ length: count }, () => letters[randomInt(letters.length)]).join("")
export const freshNetwork = () => ({ ssid: `Heme-${some(4)}`, password: [4, 4, 4, 4].map(some).join("-") })
/** What a phone's camera reads. In both texts nothing needs to be escaped. */
export const wifiCode = ({ ssid, password }) => `WIFI:T:WPA;S:${ssid};P:${password};;`

/**
 * Opens the hotspot. NetworkManager keeps it only in memory and ends it when the connection of `bus` ends, so a crash of ours closes it too.
 * With "wpa-psk" it offers WPA2, and WPA3 beside it where the card can.
 */
export const openHotspot = async (bus, { band, channel, device, password, previous, ssid }) => {
  const settings = {
    connection: { id: v("s", "Shared by Heme"), uuid: v("s", randomUUID()), type: v("s", "802-11-wireless"), autoconnect: v("b", false), permissions: v("as", [`user:${userInfo().username}:`]) },
    "802-11-wireless": { ssid: v("ay", [...Buffer.from(ssid)]), mode: v("s", "ap"), band: v("s", band), ...(channel ? { channel: v("u", channel) } : {}) },
    "802-11-wireless-security": { "key-mgmt": v("s", "wpa-psk"), psk: v("s", password), proto: v("as", ["rsn"]), pairwise: v("as", ["ccmp"]), group: v("as", ["ccmp"]) },
    ipv4: { method: v("s", "shared") },
    ipv6: { method: v("s", "ignore") }
  }
  const failed = "The Wi-Fi network did not open."
  const old = previous && await bus.get(nm, previous, `${nm}.Connection.Active`, "Connection").catch(() => undefined)
  const [, active] = await bus.call(nm, root, nm, "AddAndActivateConnection2", "a{sa{sv}}ooa{sv}", [settings, device, "/", { persist: v("s", "volatile"), "bind-activation": v("s", "dbus-client") }], 30)
    .catch((error) => { throw new Fail(failed, error.detail) })
  const state = () => bus.get(nm, active, `${nm}.Connection.Active`, "State").catch(() => 4)
  const close = async () => {
    await bus.call(nm, root, nm, "DeactivateConnection", "o", [active]).catch(() => {})
    // NetworkManager goes back by itself to networks it knows. This names the one that was there.
    if (old) await bus.call(nm, root, nm, "ActivateConnection", "ooo", [old, device, "/"], 30).catch(() => {})
  }
  for (let i = 0; ; i++) {
    const now = await state()
    if (now === 2) return { close, open: async () => await state() === 2 }
    if (now > 2 || i > 100) { await close(); throw new Fail(`${failed} The card or a firewall may not allow it.`, `state ${now}`) }
    await sleep(300)
  }
}
