// Home Assistant, the one a family already has. Its documented WebSocket interface, with a long-lived key that stays
// in a file of its own on this computer. Other devices never see the key: they ask this computer through hands, and
// what comes back is a short list of what is at home. docs/HOME.md says why it is done this way.
//
// Everything Home Assistant says is somebody else's text. Names can be written by anybody who may change the home,
// so they are cleaned, cut and only ever shown; they never choose an action. What is risky is decided here, from the
// kind of thing, never from what a device asks for.
import { rmSync } from "node:fs"
import { join } from "node:path"
import { configDir, dataDir, Fail, isObject, oneLine, privateDir, readJson, sleep, writeJson } from "./common.js"
import { planLines } from "./plans.js"

export const keyFile = join(dataDir, "home-key.json")
export const choicesFile = join(configDir, "home.json")

// ------------------------------------------------------------------------------------- the key
/** The address as Home Assistant serves it: only the origin, since it does not run under a path. */
export const readAddress = (text) => {
  const given = String(text ?? "").trim()
  let url
  try { url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(given) ? given : `http://${given}`) } catch {
    throw new Fail("That is not an address. Open Home Assistant in a browser on this computer and copy the address from the top, such as http://homeassistant.local:8123")
  }
  if (!["http:", "https:"].includes(url.protocol)) throw new Fail("The address of Home Assistant starts with http:// or https://")
  if (url.username || url.password) throw new Fail("That address hides a name in front of the real one, so it is not used.")
  if (/[\s\\]/.test(given)) throw new Fail("That address has characters that do not belong there.")
  return url.origin
}
const tokenShape = /^[A-Za-z0-9._~+/=-]{20,1000}$/
export const readToken = (text) => {
  const token = String(text ?? "").trim()
  if (!tokenShape.test(token)) throw new Fail("That does not look like a key from Home Assistant. Copy all of it: it is one long line of letters, digits and dots.")
  return token
}
export const key = () => {
  const found = readJson(keyFile)
  try { return found === undefined ? undefined : { address: readAddress(found.address), token: readToken(found.token) } } catch { return undefined }
}
export const keep = (address, token) => { privateDir(dataDir); writeJson(keyFile, { address, token }) }
export const forget = () => rmSync(keyFile, { force: true })
export const set = () => key() !== undefined

/** What the person chose: which things Heme may use, which more count as risky, and which never. */
export const choices = () => {
  const found = readJson(choicesFile) ?? {}
  const ids = (value) => Array.isArray(value) ? value.filter((one) => typeof one === "string" && entityId.test(one)) : []
  return { use: ["assist", "listed", "all"].includes(found.use) ? found.use : "assist", things: ids(found.things), risky: ids(found.risky), never: ids(found.never) }
}

// ------------------------------------------------------------------------------- talking to it
const entityId = /^[a-z][a-z0-9_]{0,30}\.[a-z0-9_]{1,60}$/
const most = 8_000_000 // bytes of one message; a home with thousands of things stays far below
const turn = (origin) => origin.replace(/^http/, "ws") + "/api/websocket"
const host = (origin) => new URL(origin).host
const findIt = "Open Home Assistant in a browser on this computer and copy the address from the top, such as http://homeassistant.local:8123"
export const wrongKey = () => new Fail("Home Assistant does not accept this key. Make a new one there: click your name at the bottom left, then Security, then Create token under Long-lived access tokens. Then: heme-companion setup home")
const off = (origin) => new Fail(`Home Assistant does not answer at ${host(origin)}. Is it switched on and in this network? If it is, check the address: ${findIt}`)
const notHome = (origin) => new Fail(`Something answers at ${host(origin)}, but it is not Home Assistant. Check the address and the number after the colon, usually 8123. ${findIt}`)

/** Why a connection did not work, in words a person can act on. Asks once more over plain HTTP to tell the cases apart. */
export const whyNot = async (origin, token) => {
  try {
    const answer = await fetch(`${origin}/api/`, { headers: { authorization: `Bearer ${token}` }, redirect: "manual", signal: AbortSignal.timeout(6000) })
    if (answer.status === 401 || answer.status === 403) return wrongKey()
    const text = (await answer.text().catch(() => "")).slice(0, 300)
    if (answer.ok && text.includes("API running")) return new Fail("Home Assistant answers, but it broke off the connection. Try again in a minute.")
    return notHome(origin)
  } catch (error) {
    const code = String(error?.cause?.code ?? error?.code ?? "")
    if (code === "ENOTFOUND" || code === "EAI_AGAIN" || code === "EAI_NONAME") return new Fail(`No device is called ${new URL(origin).hostname} in this network. Check the address: ${findIt}`)
    if (/CERT|SSL|TLS|SELF_SIGNED|DEPTH/.test(code)) return new Fail(`This computer does not trust the certificate of ${host(origin)}. Use the address that works in this computer's browser without a warning.`)
    return off(origin)
  }
}

/**
 * A session with Home Assistant: auth first, then numbered commands. It ends after `seconds` whatever happens,
 * so a Home Assistant that stalls costs a job at most that long.
 */
export const connect = async ({ address, token }, seconds = 20) => {
  // Tests wait less for a Home Assistant that stalls.
  seconds = Math.min(seconds, Number(process.env.HEME_HOME_SECONDS) || seconds)
  let socket, phase = "hello", version = "", next = 1, gone = null
  const waiting = new Map(), events = new Map()
  const end = (error) => {
    if (gone) return
    gone = error
    clearTimeout(timer)
    try { socket.close() } catch {}
    for (const [, one] of waiting) one.reject(error)
    waiting.clear()
    opened.reject(error)
  }
  const opened = {}
  const ready = new Promise((resolve, reject) => { opened.resolve = resolve; opened.reject = reject })
  const timer = setTimeout(() => end(phase === "ready" ? new Fail("Home Assistant took too long to answer. Try again in a minute.") : off(address)), seconds * 1000)
  try { socket = new WebSocket(turn(address)) } catch { throw notHome(address) }
  const take = (message) => {
    if (!isObject(message)) return
    if (phase !== "ready") {
      if (phase === "hello" && message.type === "auth_required") {
        version = oneLine(String(message.ha_version ?? ""), 20)
        phase = "auth"
        socket.send(JSON.stringify({ type: "auth", access_token: token }))
      } else if (phase === "auth" && message.type === "auth_ok") {
        phase = "ready"
        opened.resolve()
      } else if (phase === "auth" && message.type === "auth_invalid") end(wrongKey())
      else end(notHome(address))
      return
    }
    const id = message.id
    if (message.type === "result" && waiting.has(id)) {
      const one = waiting.get(id)
      waiting.delete(id)
      if (message.success === true) one.resolve(message.result)
      else one.reject(new HomeSaid(isObject(message.error) ? message.error : {}))
    } else if (message.type === "event" && events.has(id)) events.get(id)(message.event)
  }
  socket.onmessage = ({ data }) => {
    if (typeof data !== "string") return end(new Fail("Home Assistant sent something Heme cannot read."))
    if (data.length > most) return end(new Fail("Home Assistant sent more at once than Heme takes."))
    let value
    try { value = JSON.parse(data) } catch { return end(new Fail("Home Assistant sent something Heme cannot read.")) }
    // With "coalesce_messages" several come as one list. Heme does not ask for that, but takes it.
    for (const one of Array.isArray(value) ? value.slice(0, 1000) : [value]) take(one)
  }
  socket.onerror = () => {}
  socket.onclose = () => {
    if (phase === "ready") end(new Broke())
    else if (phase === "auth") end(wrongKey())
    else whyNot(address, token).then(end, () => end(off(address)))
  }
  await ready
  const ask = (type, fields = {}) => {
    if (gone) return Promise.reject(gone)
    const id = next++
    socket.send(JSON.stringify({ ...fields, id, type }))
    return new Promise((resolve, reject) => waiting.set(id, { resolve, reject }))
  }
  /** Subscribes, and ends when `test` likes an event or after `seconds`. Answers whether something came. */
  const until = async (type, fields, test, seconds) => {
    const id = next
    let done
    const came = new Promise((resolve) => { done = resolve })
    events.set(id, (event) => { if (isObject(event) && test(event)) done(true) })
    const timer = setTimeout(() => done(false), seconds * 1000)
    try {
      await ask(type, fields)
      return await Promise.race([came, new Promise((resolve, reject) => waiting.set(-id, { resolve, reject }))])
    } finally {
      clearTimeout(timer)
      events.delete(id)
      waiting.delete(-id)
    }
  }
  return { version, ask, until, close: () => end(new Fail("closed")) }
}
/** Home Assistant answered a command with an error. Its message is somebody else's text: shown, cut, never obeyed. */
export class HomeSaid extends Fail {
  constructor(error) {
    super(`Home Assistant said no: ${oneLine(String(error.message ?? error.code ?? "without a reason"), 160) || "without a reason"}.`)
    this.code = typeof error.code === "string" ? error.code : ""
  }
}
/** The connection ended in the middle. */
export class Broke extends Fail {
  constructor() { super("Home Assistant broke off the connection in the middle.") }
}

/** Opens a session, runs `work` with it, and always closes it. */
export const withHome = async (work, seconds = 20) => {
  const found = key()
  if (found === undefined) throw new Fail("Home Assistant is not connected to this computer. To connect it: heme-companion setup home")
  const session = await connect(found, seconds)
  try { return await work(session) } finally { session.close() }
}

// --------------------------------------------------------------------------- what is at home
// Which kinds Heme knows. Anything else is left out: a script or an automation can do anything at all.
const kinds = {
  light: "light", switch: "switch", input_boolean: "switch", fan: "fan", climate: "heat", cover: "cover", scene: "scene",
  media_player: "media", lock: "lock", alarm_control_panel: "alarm", valve: "valve", water_heater: "water", sensor: "sensor", binary_sensor: "sensor"
}
// What Home Assistant shows to its own voice assistant when nobody chose otherwise (exposed_entities.py).
const usualDomains = new Set(["climate", "cover", "fan", "humidifier", "light", "media_player", "scene", "switch", "todo", "vacuum", "water_heater"])
const usualBinary = new Set(["door", "garage_door", "lock", "moisture", "opening", "window"])
const usualSensor = new Set(["aqi", "carbon_dioxide", "carbon_monoxide", "humidity", "pm10", "pm25", "temperature", "volatile_organic_compounds"])
// Whatever opens the house, guards it, or lets water, gas or heat run. Names can only add to this, never take away.
const riskyDomains = new Set(["lock", "alarm_control_panel", "valve", "water_heater"])
const riskyCovers = new Set(["garage", "gate", "door", "window"])
// What a scene may set without a card. It can hold anything, also the lock of the front door.
const calmDomains = new Set(["light", "media_player", "climate", "fan", "humidifier", "input_number", "input_select", "input_boolean", "switch", "cover"])
const riskyWords = /oven|stove|cooker|hob|heater|iron|kettle|boiler|garage|gate|door|lock|alarm|water|gas|pump|herd|ofen|backofen|bügeleisen|wasserkocher|heizlüfter|tür|tor|schloss|four|cuisinière|plaque|fer à repasser|bouilloire|radiateur|porte|portail|serrure|eau|horno|cocina|estufa|plancha|hervidor|calentador|puerta|cerradura|agua|فرن|موقد|مكواة|غلاية|سخان|باب|قفل|بوابة|ماء|غاز/i
// Heating is planned like light. A heater that somebody carried into the room, an oven or a sauna is not.
const riskyHeat = /heater|oven|stove|sauna|ofen|öfen|heizlüfter|heizstrahler|appoint|soufflant|poêle|estufa|calefactor|horno|دفاية|مدفأة|فرن|ساونا/i
const stateWords = new Set(["on", "off", "open", "closed", "opening", "closing", "locked", "unlocked", "locking", "unlocking", "jammed", "open", "heat", "cool", "heat_cool", "auto", "dry", "fan_only", "playing", "paused", "idle", "standby", "buffering", "armed_home", "armed_away", "armed_night", "armed_vacation", "armed_custom_bypass", "disarmed", "arming", "disarming", "pending", "triggered", "unavailable", "unknown", "eco", "electric", "gas", "heat_pump", "high_demand", "performance"])

/** Text from the home made fit for a line: no tabs, breaks or marks that turn writing, at most `bytes` long. */
export const plain = (value, bytes) => {
  let text = oneLine(String(value ?? ""), 200).replace(/[\t|¦\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim()
  while (Buffer.byteLength(text) > bytes) text = [...text].slice(0, -1).join("")
  return text
}
const word = (value, bytes = 24) => typeof value === "string" && /^[a-z0-9_]+$/.test(value) ? value.slice(0, bytes) : ""
const number = (value) => {
  const n = typeof value === "number" ? value : typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value.trim()) ? Number(value) : NaN
  if (!Number.isFinite(n) || Math.abs(n) > 1e9) return ""
  return String(Math.round(n * 10) / 10)
}
const seconds = (value) => {
  const at = typeof value === "string" ? Date.parse(value) : NaN
  return Number.isFinite(at) && at > 0 ? String(Math.floor(at / 1000)) : "0"
}
const list = (value, cap = 5000) => Array.isArray(value) ? value.slice(0, cap).filter(isObject) : []

/** Whether it opens or guards the house, or lets water, gas or heat run. `states` are all of them, for what a scene holds. */
const isRisky = (one, name, chosen, states, above = []) => {
  const id = one.entity_id, domain = id.split(".")[0], attributes = isObject(one.attributes) ? one.attributes : {}, cls = word(attributes.device_class)
  if (riskyDomains.has(domain) || chosen.risky.includes(id)) return true
  if (domain === "cover" && riskyCovers.has(cls)) return true
  // A cover without a kind may be the gate. Its name can only make it risky, never safe.
  if ((["switch", "input_boolean", "fan"].includes(domain) || domain === "cover" && cls === "") && (riskyWords.test(name) || riskyWords.test(id))) return true
  if (domain === "climate" && (riskyHeat.test(name) || riskyHeat.test(id))) return true
  // A scene and a group of any kind say what they hold, and are as risky as the riskiest of it: a group of covers can
  // hold the garage door. A scene that says nothing is asked about.
  const held = attributes.entity_id
  if (held === undefined && domain !== "scene") return false
  if (!Array.isArray(held) || held.length === 0 || above.length > 8) return true
  return held.some((other) => {
    if (typeof other !== "string") return true
    // A group that holds itself has nothing new in it.
    if (other === id || above.includes(other)) return false
    const that = states.get(other), kind = other.split(".")[0]
    if (that === undefined) return domain === "scene" || !["light", "media_player"].includes(kind)
    return !calmDomains.has(kind) || isRisky(that, plain(that.attributes?.friendly_name ?? "", 48), chosen, states, [...above, id])
  })
}

/** Asks Home Assistant what there is, and keeps only what Heme may use. */
export const readHome = async (session, chosen = choices()) => {
  const [states, areas, devices, entities, config] = await Promise.all([
    session.ask("get_states"), session.ask("config/area_registry/list"), session.ask("config/device_registry/list"),
    session.ask("config/entity_registry/list"), session.ask("get_config").catch(() => ({}))
  ])
  // Which things its own voice assistant may use. Only an administrator may ask for that list; otherwise each
  // entry's own options say it, and without those the rule Home Assistant itself applies.
  let exposed = null
  if (chosen.use === "assist") exposed = await session.ask("homeassistant/expose_entity/list").then((one) => isObject(one?.exposed_entities) ? one.exposed_entities : null, () => null)
  const rooms = new Map()
  for (const one of list(areas, 500)) {
    const id = word(one.area_id, 48)
    if (id && !rooms.has(id)) rooms.set(id, { id, name: plain(one.name, 48) || id, aliases: (Array.isArray(one.aliases) ? one.aliases : []).filter((a) => typeof a === "string").map((a) => plain(a, 32)).filter(Boolean).slice(0, 3) })
  }
  const deviceRoom = new Map()
  for (const one of list(devices, 5000)) if (typeof one.id === "string") deviceRoom.set(one.id, word(one.area_id, 48))
  const registry = new Map()
  for (const one of list(entities, 20000)) if (typeof one.entity_id === "string") registry.set(one.entity_id, one)
  const things = [], all = new Map(list(states, 20000).filter((one) => typeof one.entity_id === "string").map((one) => [one.entity_id, one]))
  for (const one of list(states, 20000)) {
    const id = one.entity_id
    if (typeof id !== "string" || !entityId.test(id)) continue
    const domain = id.split(".")[0], kind = kinds[domain]
    if (kind === undefined) continue
    const entry = registry.get(id) ?? {}, attributes = isObject(one.attributes) ? one.attributes : {}
    if (entry.disabled_by) continue
    const cls = word(attributes.device_class)
    const plainOne = !entry.hidden_by && !entry.entity_category
    const usual = plainOne && (usualDomains.has(domain) || domain === "binary_sensor" && usualBinary.has(cls) || domain === "sensor" && usualSensor.has(cls))
    const said = entry.options?.conversation?.should_expose
    const allowed = chosen.never.includes(id) ? false
      : chosen.use === "listed" ? chosen.things.includes(id)
      : chosen.use === "all" ? plainOne || chosen.things.includes(id)
      : exposed !== null ? exposed[id]?.conversation === true || chosen.things.includes(id)
      : typeof said === "boolean" ? said || chosen.things.includes(id) : usual || chosen.things.includes(id)
    if (!allowed) continue
    const name = plain(attributes.friendly_name ?? entry.name ?? entry.original_name ?? id, 48) || id
    const room = word(entry.area_id, 48) || deviceRoom.get(entry.device_id) || ""
    const risky = isRisky(one, name, chosen, all)
    const state = typeof one.state === "string" && stateWords.has(one.state) ? one.state : kind === "sensor" || kind === "scene" ? "value" : "other"
    let now = "", target = "", unit = ""
    if (kind === "sensor") { now = number(one.state); unit = plain(attributes.unit_of_measurement, 8) }
    else if (kind === "heat" || kind === "water") { now = number(attributes.current_temperature); target = number(attributes.temperature); unit = plain(config?.unit_system?.temperature, 4) }
    else if (kind === "light" && one.state === "on") now = attributes.brightness === undefined ? "" : number(Math.round(Number(attributes.brightness) / 2.55))
    else if (kind === "cover") now = number(attributes.current_position)
    else if (kind === "media") now = attributes.volume_level === undefined ? "" : number(Math.round(Number(attributes.volume_level) * 100))
    things.push({ id, domain, kind, cls, risky, room: rooms.has(room) ? room : "", name, aliases: [], state, now, target, unit, changed: seconds(one.last_changed), attributes })
  }
  // The other names people gave each thing. Only the full entry has them, so they are asked for the few in use.
  const ids = things.map((one) => one.id).slice(0, 300)
  if (ids.length > 0) {
    const full = await session.ask("config/entity_registry/get_entries", { entity_ids: ids }).catch(() => ({}))
    for (const one of things) {
      const aliases = isObject(full) && isObject(full[one.id]) && Array.isArray(full[one.id].aliases) ? full[one.id].aliases : []
      one.aliases = aliases.filter((a) => typeof a === "string").map((a) => plain(a, 32)).filter(Boolean).slice(0, 3)
    }
  }
  return { version: session.version, rooms: [...rooms.values()], things, unit: plain(config?.unit_system?.temperature, 4) }
}

/**
 * The list a device gets: a line for each room and each thing, with "¦" between the parts (a tab would not
 * survive the cleaning of every answer) and "|" between other names. Names hold neither. It has to fit the
 * 8,000 bytes of an answer, so what matters least goes first: sensors without a room, other sensors, things without a room.
 * The plans of this computer and what came of them stand before the things (companion/lib/plans.js).
 */
export const listed = (home, now = Date.now()) => {
  const order = (one) => one.kind === "sensor" ? (one.room ? (["temperature", "humidity", "door", "window", "garage_door", "moisture", "lock"].includes(one.cls) ? 2 : 3) : 4) : one.room ? 0 : 1
  const things = [...home.things].sort((a, b) => order(a) - order(b) || a.room.localeCompare(b.room) || a.name.localeCompare(b.name))
  const head = [`home 1¦${Math.floor(now / 1000)}¦${plain(home.version, 20)}¦${home.unit}`]
  const rooms = home.rooms.filter((room) => things.some((one) => one.room === room.id)).map((room) => `room¦${room.id}¦${room.name}¦${room.aliases.join("|")}`)
  const lines = [...head, ...rooms, ...planLines()]
  let size = lines.reduce((n, line) => n + Buffer.byteLength(line) + 1, 0), shown = 0
  for (const one of things) {
    const line = ["thing", one.id, one.room, one.kind, one.cls, one.risky ? "1" : "0", one.state, one.now, one.target, one.unit, one.changed, one.name, one.aliases.join("|")].join("¦")
    if (size + Buffer.byteLength(line) + 1 > 7600 || shown >= 160) break
    lines.push(line)
    size += Buffer.byteLength(line) + 1
    shown++
  }
  if (shown < things.length) lines.push(`more¦${things.length - shown}`)
  return lines.join("\n")
}

// --------------------------------------------------------------------------------------- doing
const temperature = (thing, value) => {
  const n = Number(value), a = thing.attributes
  const low = Number.isFinite(a.min_temp) ? a.min_temp : thing.unit === "°F" ? 45 : 7
  const high = Number.isFinite(a.max_temp) ? a.max_temp : thing.unit === "°F" ? 90 : 32
  if (!(n >= low && n <= high)) throw new Fail(`${thing.name} can be set from ${low} to ${high} degrees.`)
  return n
}
const percent = (value) => {
  const n = Number(value)
  if (!Number.isInteger(n) || n < 0 || n > 100) throw new Fail("That must be a number from 0 to 100.")
  return n
}
const needsCode = (thing) => {
  const a = thing.attributes
  if (typeof a.code_format === "string" && a.code_format !== "") throw new Fail(`${thing.name} needs its code, which Heme does not type. Use Home Assistant's own app for it.`)
}
/** The action of Home Assistant for one wish, and what the state should become. Nothing else is ever called. */
export const plan = (thing, to) => {
  const id = thing.id, act = (domain, service, data = {}, expect = "") => ({ domain, service, data, target: { entity_id: id }, expect })
  const can = (what) => new Fail(`${thing.name} cannot ${what}.`)
  const digits = /^\d{1,3}(\.\d)?$/.test(to)
  switch (thing.kind) {
    case "light":
      if (to === "on" || to === "off") return act("light", `turn_${to}`, {}, to)
      if (digits) { const n = percent(to); return n === 0 ? act("light", "turn_off", {}, "off") : act("light", "turn_on", { brightness_pct: n }, "on") }
      throw can("do that: a light goes on, off, or to a number of percent")
    case "switch": case "fan":
      if (to === "on" || to === "off") return act(thing.domain, `turn_${to}`, {}, to)
      throw can("do that: it goes on or off")
    case "heat":
      if (digits) return act("climate", "set_temperature", { temperature: temperature(thing, to) })
      if (to === "off" || to === "on") return act("climate", `turn_${to}`, {}, to === "off" ? "off" : "")
      throw can("do that: say a temperature, on or off")
    case "water":
      if (digits) return act("water_heater", "set_temperature", { temperature: temperature(thing, to) })
      if (to === "off" || to === "on") return act("water_heater", `turn_${to}`, {}, to === "off" ? "off" : "")
      throw can("do that")
    case "cover":
      if (to === "open" || to === "on") return act("cover", "open_cover", {}, "open")
      if (to === "close" || to === "off") return act("cover", "close_cover", {}, "closed")
      if (to === "stop") return act("cover", "stop_cover")
      if (digits) return act("cover", "set_cover_position", { position: percent(to) })
      throw can("do that: it opens, closes, stops or goes to a number of percent")
    case "scene":
      if (to === "on") return act("scene", "turn_on")
      throw can("do that: a scene can only be started")
    case "media":
      if (digits) return act("media_player", "volume_set", { volume_level: percent(to) / 100 })
      if (to === "on" || to === "off") return act("media_player", `turn_${to}`, {}, to)
      throw can("do that: say on, off, or a volume from 0 to 100")
    case "lock":
      if (to === "lock" || to === "unlock" || to === "close" || to === "open") {
        needsCode(thing)
        return (to === "lock" || to === "close") ? act("lock", "lock", {}, "locked") : act("lock", "unlock", {}, "unlocked")
      }
      throw can("do that: it locks or unlocks")
    case "alarm":
      if (to === "arm" || to === "on") { needsCode(thing); if (thing.attributes.code_arm_required === true) throw new Fail(`${thing.name} needs its code, which Heme does not type. Use Home Assistant's own app for it.`); return act("alarm_control_panel", "alarm_arm_away", {}, "armed_away") }
      if (to === "disarm" || to === "off") { needsCode(thing); return act("alarm_control_panel", "alarm_disarm", {}, "disarmed") }
      throw can("do that: it is armed or disarmed")
    case "valve":
      if (to === "open" || to === "on") return act("valve", "open_valve", {}, "open")
      if (to === "close" || to === "off") return act("valve", "close_valve", {}, "closed")
      throw can("do that: it opens or closes")
    default:
      throw new Fail(`${thing.name} can only be read.`)
  }
}

const group = /^lights:([a-z0-9_]{1,48}|all)$/
/**
 * Does one wish. The name a device saw is in the wish, so that a thing that was renamed, or a number that now stands
 * for something else, does nothing. A risky thing is refused by the action that doesn't ask.
 */
export const doHome = async ({ thing, called, to }, careful, session = null) => {
  const work = async (home) => {
    const look = await readHome(home)
    let targets, expect = "", calls = []
    const room = group.exec(thing)
    if (room) {
      const area = room[1] === "all" ? "" : room[1]
      const named = look.rooms.find((one) => one.id === area)
      if (area && named === undefined) throw new Fail("That room is not in Home Assistant any more. Look again.")
      if (named && plain(called, 48) !== named.name) throw new Fail(`That room is called “${named.name}” now. Nothing was done: look again first.`)
      targets = look.things.filter((one) => one.kind === "light" && (area === "" || one.room === area))
      if (targets.length === 0) throw new Fail("There is no light there that Heme may use.")
      if (to !== "on" && to !== "off") throw new Fail("All the lights go on or off together, nothing else.")
      expect = to
      calls = [{ domain: "light", service: `turn_${to}`, data: {}, target: { entity_id: targets.map((one) => one.id) } }]
    } else {
      const one = look.things.find((t) => t.id === thing)
      if (one === undefined) throw new Fail("Heme may not use that, or it is not in Home Assistant any more. Look again.")
      if (plain(called, 48) !== one.name) throw new Fail(`That one is called “${one.name}” now. Nothing was done: look again first.`)
      if (one.risky && !careful) throw new Fail(`${one.name} opens or guards the house, so it always asks first.`)
      const step = plan(one, to)
      targets = [one]
      expect = step.expect
      calls = [step]
    }
    for (const call of calls) await home.ask("call_service", { domain: call.domain, service: call.service, service_data: call.data, target: call.target })
    // What it says now. A light reports at once; a lock or a garage door can take a while, and that is said.
    let after = []
    for (let i = 0; i < 4; i++) {
      if (i > 0) await sleep(700)
      const states = list(await home.ask("get_states"), 20000)
      after = targets.map((one) => states.find((s) => s.entity_id === one.id) ?? {})
      if (expect === "" || after.every((s) => s.state === expect)) break
    }
    const lines = [`home done¦${expect === "" || after.every((s) => s.state === expect) ? "yes" : "not yet"}`]
    targets.slice(0, 40).forEach((one, i) => {
      const state = typeof after[i]?.state === "string" && stateWords.has(after[i].state) ? after[i].state : "other"
      lines.push(["thing", one.id, state, plain(one.name, 48)].join("¦"))
    })
    return lines.join("\n")
  }
  if (session) return work(session)
  try {
    return await withHome(work, 25)
  } catch (error) {
    // After the wish went out nobody can say whether it happened.
    if (error instanceof Broke) throw new Fail("Home Assistant broke off the connection in the middle. It may have happened all the same: look again.")
    throw error
  }
}

// ------------------------------------------------------------------------------------ actions
const arg = (name, about, max) => ({ name, about, max })
const notSet = () => set() ? undefined : { why: "Home Assistant is not connected", fix: "heme-companion setup home" }
export const actions = [
  {
    name: "home_look", risk: "look", on: false, args: [], about: "What is at home: rooms, lights, heating, doors and sensors, from Home Assistant",
    why: "Only reads, and only what you let Heme use.",
    missing: notSet, setup: "home",
    run: async () => withHome(async (session) => listed(await readHome(session)), 20)
  },
  {
    name: "home_watch", risk: "look", on: false, args: [], about: "The same list as home_look, as soon as something at home changes, or after 25 seconds",
    why: "Only reads, like home_look. A device that shows the home keeps one of these open.",
    missing: notSet, setup: "home",
    run: async () => withHome(async (session) => {
      const first = await readHome(session), ids = first.things.map((one) => one.id)
      if (ids.length === 0) return listed(first)
      // The first event holds every state; after that only changes count.
      const changed = await session.until("subscribe_entities", { entity_ids: ids }, (event) => isObject(event.c) || Array.isArray(event.r), 25)
      return listed(changed ? await readHome(session) : first)
    }, 40)
  },
  {
    name: "home_set", risk: "safe", on: false, args: [arg("thing", "Which thing, as home_look names it", 64), arg("called", "Its name, as home_look shows it", 48), arg("to", "on, off, open, close, stop, or a number", 8)],
    about: "Turn something at home on or off, or set it: lights, plugs, heating, blinds, calm scenes, volume",
    why: "Easy to undo. Whatever opens or guards the house is refused here and always asks.",
    missing: notSet, setup: "home",
    run: async (values) => doHome(values, false)
  },
  {
    name: "home_open", risk: "ask", on: false, args: [arg("thing", "Which thing, as home_look names it", 64), arg("called", "Its name, as home_look shows it", 48), arg("to", "lock, unlock, open, close, arm, disarm, on or off", 8)],
    about: "Locks, doors, gates, alarms, water and heat: always with a card first",
    why: "It can open the house, or leave water, gas or heat running.",
    missing: notSet, setup: "home",
    run: async (values) => doHome(values, true)
  }
]
