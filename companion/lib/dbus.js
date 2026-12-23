// A small D-Bus client. The portal that types on GNOME and KDE ends its session when the connection that asked goes away,
// so a command such as gdbus, which connects anew for each call, cannot do it.
import { connect } from "node:net"
import { Fail, me, Reader, within } from "./common.js"

/** A value whose type travels with it. */
export class Variant {
  constructor(type, value) { this.type = type; this.value = value }
}
export const v = (type, value) => new Variant(type, value)

const sizes = { y: 1, b: 4, n: 2, q: 2, i: 4, u: 4, x: 8, t: 8, d: 8, h: 4, s: 4, o: 4, g: 1, v: 1, a: 4, "(": 8, "{": 8 }
/** The first complete type of a signature. */
const first = (type, at = 0) => {
  if (type[at] === "a") return "a" + first(type, at + 1)
  if (type[at] !== "(" && type[at] !== "{") return type[at]
  let depth = 0
  for (let i = at; i < type.length; i++) {
    if ("({".includes(type[i])) depth++
    if (")}".includes(type[i]) && --depth === 0) return type.slice(at, i + 1)
  }
  throw new Error("bad D-Bus type")
}
const split = (types) => {
  const all = []
  for (let at = 0; at < types.length;) { const one = first(types, at); all.push(one); at += one.length }
  return all
}

class Writer {
  bytes = []
  pad(size) { while (this.bytes.length % size !== 0) this.bytes.push(0) }
  put(type, value) {
    const kind = type[0]
    this.pad(sizes[kind])
    if (kind === "y") this.bytes.push(value)
    else if ("nqiubh".includes(kind)) { const b = Buffer.alloc(4); b.writeInt32LE(Number(value) | 0); this.bytes.push(...b.subarray(0, sizes[kind])) }
    else if (kind === "x" || kind === "t") { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(value)); this.bytes.push(...b) }
    else if (kind === "d") { const b = Buffer.alloc(8); b.writeDoubleLE(value); this.bytes.push(...b) }
    else if ("sog".includes(kind)) {
      const text = Buffer.from(value)
      if (kind === "g") this.bytes.push(text.length)
      else this.put("u", text.length)
      this.bytes.push(...text, 0)
    } else if (kind === "v") { this.put("g", value.type); this.put(value.type, value.value) }
    else if (kind === "a") {
      const at = this.bytes.length, inner = type.slice(1)
      this.bytes.push(0, 0, 0, 0)
      this.pad(sizes[inner[0]])
      const from = this.bytes.length
      for (const one of inner[0] === "{" ? Object.entries(value) : value) this.put(inner, one)
      const size = Buffer.alloc(4)
      size.writeUInt32LE(this.bytes.length - from)
      this.bytes.splice(at, 4, ...size)
    } else split(type.slice(1, -1)).forEach((one, i) => this.put(one, value[i]))
  }
}
class Parser {
  constructor(bytes, little) { this.b = bytes; this.at = 0; this.little = little }
  pad(size) { this.at = Math.ceil(this.at / size) * size }
  number(name, size) { const at = this.at; this.at += size; return this.b[`read${name}${size === 1 ? "" : this.little ? "LE" : "BE"}`](at) }
  take(type) {
    const kind = type[0]
    this.pad(sizes[kind])
    switch (kind) {
      case "y": return this.number("UInt8", 1)
      case "b": return this.number("UInt32", 4) !== 0
      case "n": return this.number("Int16", 2)
      case "q": return this.number("UInt16", 2)
      case "i": return this.number("Int32", 4)
      case "u": case "h": return this.number("UInt32", 4)
      case "x": return this.number("BigInt64", 8)
      case "t": return this.number("BigUInt64", 8)
      case "d": return this.number("Double", 8)
      case "s": case "o": case "g": {
        const size = kind === "g" ? this.number("UInt8", 1) : this.number("UInt32", 4), at = this.at
        this.at += size + 1
        return this.b.toString("utf8", at, at + size)
      }
      case "v": return this.take(this.take("g"))
      case "a": {
        const size = this.number("UInt32", 4), inner = type.slice(1)
        this.pad(sizes[inner[0]])
        const end = this.at + size, all = []
        if (end > this.b.length) throw new Error("bad D-Bus message")
        while (this.at < end) all.push(this.take(inner))
        return inner[0] === "{" ? Object.fromEntries(all) : all
      }
      default: return split(type.slice(1, -1)).map((one) => this.take(one))
    }
  }
}

/** Where a bus listens. The system's own bus has the services that belong to nobody's desktop: power, network, radios. */
const place = (system) => {
  for (const one of (process.env[system ? "DBUS_SYSTEM_BUS_ADDRESS" : "DBUS_SESSION_BUS_ADDRESS"] ?? "").split(";")) {
    const found = /^unix:(?:.*,)?(path|abstract)=([^,]+)/.exec(one)
    if (found) return (found[1] === "abstract" ? "\0" : "") + decodeURIComponent(found[2])
  }
  if (system) return "/run/dbus/system_bus_socket"
  if (process.env.XDG_RUNTIME_DIR) return `${process.env.XDG_RUNTIME_DIR}/bus`
}
const names = { 1: "path", 2: "interface", 3: "member", 4: "error", 5: "answers", 6: "to", 7: "from", 8: "types" }

export class Bus {
  #serial = 0
  #waiting = new Map()
  #hearing = new Set()

  static async open(system = false) {
    const at = place(system), none = system ? "This computer's system services do not answer." : "There is no desktop session here."
    if (at === undefined) throw new Fail(none)
    return within((async () => {
      const socket = connect(at)
      await new Promise((resolve, reject) => socket.once("connect", resolve).once("error", (error) => reject(new Fail(none, error.message))))
      const bus = new Bus()
      bus.system = system
      bus.socket = socket
      const reader = new Reader(socket)
      socket.write(`\0AUTH EXTERNAL ${Buffer.from(String(me)).toString("hex")}\r\n`)
      if (!(await reader.line()).startsWith("OK")) throw new Fail(none, "the bus refused the connection")
      socket.write("BEGIN\r\n")
      bus.#listen(reader)
      ;[bus.name] = await bus.call("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", "Hello")
      return bus
    })(), 5, none)
  }
  async #listen(reader) {
    try {
      for (;;) {
        const start = await reader.bytes(16), little = start[0] === 108
        const read = (at) => little ? start.readUInt32LE(at) : start.readUInt32BE(at)
        const body = read(4), fields = Math.ceil(read(12) / 8) * 8
        if (body + fields > 64_000_000) throw new Error("bad D-Bus message")
        const all = new Parser(Buffer.concat([start, await reader.bytes(fields + body)]), little)
        all.at = 12
        const head = Object.fromEntries(all.take("a(yv)").map(([key, value]) => [names[key], value]))
        // Every part of a message starts at a multiple of eight, so the body can be read on its own.
        const rest = new Parser(all.b.subarray(16 + fields), little)
        const values = split(head.types ?? "").map((type) => rest.take(type))
        if (start[1] === 4) for (const hear of this.#hearing) hear(head, values)
        const waiting = this.#waiting.get(head.answers)
        if (waiting === undefined || (start[1] !== 2 && start[1] !== 3)) continue
        this.#waiting.delete(head.answers)
        if (start[1] === 2) waiting.resolve(values)
        else waiting.reject(Object.assign(new Fail(this.system ? "This computer refused that." : "The desktop refused that.", `${head.error}: ${values[0]}`), { dbus: head.error }))
      }
    } catch (error) {
      this.socket.destroy()
      for (const { reject } of this.#waiting.values()) reject(new Fail(this.system ? "This computer's system services closed the connection." : "The desktop session closed the connection.", error.message))
      this.#waiting.clear()
    }
  }
  /** Calls a method and gives the values it answers with. */
  async call(to, path, face, member, types = "", values = [], seconds = 10) {
    const serial = ++this.#serial, body = new Writer(), head = new Writer()
    split(types).forEach((type, i) => body.put(type, values[i]))
    const fields = [[1, v("o", path)], [2, v("s", face)], [3, v("s", member)], [6, v("s", to)]]
    if (types !== "") fields.push([8, v("g", types)])
    // Looking must not start a system service that is not running, and without another flag no password is ever asked for.
    head.bytes.push(108, 1, this.system ? 2 : 0, 1)
    head.put("u", body.bytes.length)
    head.put("u", serial)
    head.put("a(yv)", fields)
    head.pad(8)
    const answer = new Promise((resolve, reject) => this.#waiting.set(serial, { resolve, reject }))
    this.socket.write(Buffer.from([...head.bytes, ...body.bytes]))
    return within(answer, seconds, this.system ? "This computer did not answer." : "The desktop did not answer.")
  }
  get(to, path, face, name) {
    return this.call(to, path, "org.freedesktop.DBus.Properties", "Get", "ss", [face, name], 5).then(([value]) => value)
  }
  /** Every property of one interface. */
  all(to, path, face) {
    return this.call(to, path, "org.freedesktop.DBus.Properties", "GetAll", "s", [face], 5).then(([values]) => values)
  }
  set(to, path, face, name, value) {
    return this.call(to, path, "org.freedesktop.DBus.Properties", "Set", "ssv", [face, name, value])
  }
  /** Does this service run now? */
  async runs(name) {
    return (await this.call("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", "NameHasOwner", "s", [name], 5))[0]
  }
  /** Calls `hear(head, values)` for each signal that fits the rule. */
  async listen(rule, hear) {
    this.#hearing.add(hear)
    await this.call("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", "AddMatch", "s", [rule])
    return () => this.#hearing.delete(hear)
  }
  close() { this.socket.destroy() }
}

/** Opens the session bus for one piece of work. */
export const withBus = async (work, system = false) => {
  const bus = await Bus.open(system)
  try { return await work(bus) } finally { bus.close() }
}
export const withSystem = (work) => withBus(work, true)
