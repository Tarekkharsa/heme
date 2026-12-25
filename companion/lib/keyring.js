// Keys for services on the web, such as a code host or a weather service. A key stands in a file of its own on this
// computer and leaves it in one way only: inside a request to the one service it is for, made here. No widget, no AI and
// no other device ever gets it. They get what the service answered. docs/SERVICE-KEYS.md says why it is built so.
//
// Which widget may use which key is decided in Heme's kernel, by a yes of the person (core/keyring.blood). What stands
// here holds whatever the kernel says: the exact host, https, no private address, no way round by a redirect.
import { lookup as resolve } from "node:dns/promises"
import { rmSync } from "node:fs"
import { request } from "node:https"
import { BlockList, isIP } from "node:net"
import { join } from "node:path"
import { dataDir, Fail, isObject, locked, oneLine, privateDir, readJson, writeJson } from "./common.js"

export const keysFile = join(dataDir, "service-keys.json")
/** Bytes of an answer, as for every request of a widget. */
const most = 262_144
const patience = 15_000

// --------------------------------------------------------------------------------------- the keys
/** A name on the internet: no address in numbers, no port, nothing that is only a name at home. */
export const readHost = (text) => {
  const host = String(text ?? "")
  if (host.length > 253 || !/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$/.test(host)) throw new Fail("A key is for one service on the internet, written like api.example.com.")
  return host
}
const readKey = (text) => {
  if (typeof text !== "string" || !/^[\x21-\x7e]{8,2000}$/.test(text)) throw new Fail("That does not look like a key. Copy all of it: it is one line without spaces.")
  return text
}
const all = () => {
  const found = readJson(keysFile)?.keys, out = new Map()
  if (isObject(found)) for (const [host, one] of Object.entries(found)) {
    try { out.set(readHost(host), readKey(one?.key)) } catch { /* A damaged line is no key. */ }
  }
  return out
}
const change = (work) => {
  privateDir(dataDir)
  locked(keysFile, () => {
    const keys = all()
    work(keys)
    writeJson(keysFile, { keys: Object.fromEntries([...keys].map(([host, key]) => [host, { key }])) })
  })
}
export const keep = (host, key) => {
  const name = readHost(host), value = readKey(key)
  change((keys) => {
    if (!keys.has(name) && keys.size >= 40) throw new Fail("40 keys are the most. Forget one that is not needed any more.")
    keys.set(name, value)
  })
}
export const forget = (host) => change((keys) => keys.delete(readHost(host)))
export const forgetAll = () => rmSync(keysFile, { force: true })
export const hosts = () => [...all().keys()].sort()

// ------------------------------------------------------------------------------------ the request
/** Where the key goes in a request. A header that decides how the request itself is read is never one of them. */
const ownHeaders = /^(host|connection|content-.*|transfer-encoding|te|trailer|upgrade|expect|cookie|proxy-.*|sec-.*|accept.*|user-agent|x-forwarded-.*|forwarded|x-http-method.*)$/i
export const readHow = (text) => {
  if (text === "bearer") return { kind: "bearer" }
  const [, kind, name] = /^(header|query) ([A-Za-z][A-Za-z0-9_-]{0,40})$/.exec(String(text)) ?? []
  if (kind === undefined || kind === "header" && (ownHeaders.test(name) || name.includes("_"))) throw new Fail("A key goes to a service as a bearer key, in a header of its own, or in the address.")
  return { kind, name }
}

const outside = new BlockList()
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24],
  ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]]) outside.addSubnet(net, bits, "ipv4")
// Of IPv6 only the part that is given out to the internet, without the ways that carry an old address inside.
const given = new BlockList()
given.addSubnet("2000::", 3, "ipv6")
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]]) outside.addSubnet(net, bits, "ipv6")
/** Whether an address is out on the internet, and not this computer or something in the home or office around it. */
export const isPublic = (address) => {
  const kind = isIP(address)
  if (kind === 4) return !outside.check(address, "ipv4")
  return kind === 6 && !address.includes("%") && given.check(address, "ipv6") && !outside.check(address, "ipv6")
}
/**
 * The addresses of a name, all of them looked at. The connection is made to exactly these: a name that answers with
 * another address the second time (DNS rebinding) is not asked a second time.
 */
const addresses = async (host, look) => {
  let found
  try { found = await look(host, { all: true }) } catch { throw new Fail(`${host} cannot be found. Is this computer online?`) }
  if (found.length === 0 || !found.every((one) => isPublic(one.address))) throw new Fail(`${host} leads into this network and not to a service on the internet, so no key is sent there.`)
  return found
}

const named = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", sol: "/", plus: "+", equals: "=", colon: ":", period: ".", comma: ",", semi: ";", num: "#", dollar: "$", percnt: "%", lowbar: "_", ast: "*", excl: "!", quest: "?", commat: "@", lpar: "(", rpar: ")", bsol: "\\", Hat: "^", grave: "`", lbrace: "{", lcub: "{", rcub: "}", rbrace: "}", vert: "|", verbar: "|", lsqb: "[", lbrack: "[", rsqb: "]", rbrack: "]", tilde: "~" }
const escapes = /%([0-9a-f]{2})|\\u\{?0{0,4}([0-9a-f]{2})\}?|\\x([0-9a-f]{2})|&#x0{0,6}([0-9a-f]{2});?|&#0{0,6}(\d{2,3});?|&([a-z]{2,8});|\\([!-\/:-@[-`{-~])/gi
/** Text with one layer of the ways to write a letter undone, and for each of its letters where in the original it stands. */
const undone = (text, from, to) => {
  let out = "", at = 0
  const starts = [], ends = []
  const plain = (end) => { for (; at < end; at++) { out += text[at]; starts.push(from[at]); ends.push(to[at]) } }
  for (const found of text.matchAll(escapes)) {
    const hex = found[1] ?? found[2] ?? found[3] ?? found[4], code = hex !== undefined ? parseInt(hex, 16) : found[5] !== undefined ? Number(found[5]) : 0
    const letter = found[6] !== undefined ? named[found[6]] : found[7] ?? (code > 32 && code < 127 ? String.fromCharCode(code) : undefined)
    if (letter === undefined) continue
    const last = found.index + found[0].length
    plain(found.index)
    out += letter; starts.push(from[at]); ends.push(to[last - 1])
    at = last
  }
  plain(text.length)
  return { text: out, from: starts, to: ends }
}
/** So many letters of a key in a row give too much of it away. */
const run = 8
/**
 * What a service said, without the key should it stand in there: a service that repeats what it was sent is no way out for
 * it. Any eight letters of it in a row are blotted out, in small letters or large ones, however the answer writes them:
 * plain, or up to three layers deep in the escapes of addresses, JSON, scripts and pages; in base64, also behind
 * another text; and in hexadecimal. This is the last net and not the wall: a service can always write a key so that
 * nobody knows it again.
 */
export const without = (text, key) => {
  const bytes = Buffer.from(key), runs = new Map()
  const learn = (way, long, exact) => { for (let k = 0; k + long <= way.length; k++) runs.set(exact ? way.slice(k, k + long) : way.slice(k, k + long).toLowerCase(), long) }
  learn(key, run, false)
  learn(bytes.toString("hex"), 2 * run, false)
  // What stands before the key moves the letters of base64 by a part of one. Those that hold a part of it too are left out.
  for (const before of [0, 1, 2]) {
    const whole = Buffer.concat([Buffer.alloc(before), bytes.subarray(0, bytes.length - (before + bytes.length) % 3)])
    learn(whole.toString("base64").slice(before === 0 ? 0 : 4), 10, true)
    learn(whole.toString("base64url").slice(before === 0 ? 0 : 4), 10, true)
  }
  const longs = [...new Set(runs.values())], hide = new Uint8Array(text.length)
  let now = { text, from: Array.from({ length: text.length }, (_, k) => k), to: Array.from({ length: text.length }, (_, k) => k + 1) }
  for (let layer = 0; layer < 4; layer++) {
    const low = now.text.toLowerCase(), same = low.length === now.text.length ? low : now.text
    for (const long of longs) for (let k = 0; k + long <= now.text.length; k++) {
      if (runs.get(same.slice(k, k + long)) === long || runs.get(now.text.slice(k, k + long)) === long) hide.fill(1, now.from[k], now.to[k + long - 1])
    }
    const next = undone(now.text, now.from, now.to)
    if (next.text.length === now.text.length) break
    now = next
  }
  let out = "", at = 0
  while (at < text.length) {
    if (hide[at] === 0) { out += text[at++]; continue }
    while (at < text.length && hide[at] === 1) at++
    out += "•••"
  }
  return out
}

/** Asks a service with the person's key and answers `{ status, body }`. `net` is for tests: another way to look up names and to connect. */
export const get = async (address, how, net = {}) => {
  let url
  try { url = new URL(address) } catch { throw new Fail("That is not a web address.") }
  if (url.protocol !== "https:") throw new Fail("A key is only sent over https.")
  if (url.username !== "" || url.password !== "" || url.port !== "" || url.hash !== "") throw new Fail("That address has parts that do not belong there.")
  const host = readHost(url.hostname), place = readHow(how), key = all().get(host)
  if (key === undefined) throw new Fail(`There is no key for ${host} on this computer.`)
  const headers = { accept: "application/json, text/plain;q=0.9, */*;q=0.5", "accept-encoding": "identity", "user-agent": "Heme" }
  if (place.kind === "bearer") headers.authorization = `Bearer ${key}`
  else if (place.kind === "header") headers[place.name] = key
  else {
    // The widget may not name the same part itself: which of the two counts would be up to the service.
    if ([...url.searchParams.keys()].some((name) => name.toLowerCase() === place.name.toLowerCase())) throw new Fail("That address has the place of the key in it already.")
    url.searchParams.append(place.name, key)
  }
  const found = await addresses(host, net.lookup ?? resolve)
  const answer = await new Promise((done, fail) => {
    // Nothing of the outside decides who is trusted here: no proxy, and no switch that turns certificates off.
    const sent = request({
      host, servername: host, port: 443, path: url.pathname + url.search, method: "GET", headers, agent: false, rejectUnauthorized: true, signal: AbortSignal.timeout(patience),
      lookup: (_, options, back) => options.all ? back(null, found) : back(null, found[0].address, found[0].family), ...net.connect
    }, (got) => {
      const parts = []
      let size = 0
      got.on("data", (part) => {
        size += part.length
        if (size > most) { got.destroy(); fail(new Fail(`${host} sent more than Heme takes.`)) } else parts.push(part)
      })
      got.on("end", () => done({ status: got.statusCode, body: Buffer.concat(parts).toString("utf8") }))
      got.on("error", fail)
    })
    sent.on("error", fail)
    sent.end()
  }).catch((error) => {
    if (error instanceof Fail) throw error
    // Never the error itself: it can hold the request with the key in it.
    if (error?.name === "TimeoutError" || error?.name === "AbortError") throw new Fail(`${host} took too long to answer.`)
    if (/CERT|SSL|TLS|SELF_SIGNED|DEPTH/.test(String(error?.code))) throw new Fail(`This computer does not trust the certificate of ${host}, so no key was sent.`)
    throw new Fail(`${host} does not answer.`)
  })
  // A redirect is not followed: it would carry the key to wherever the service, or somebody between, points.
  if (answer.status >= 300 && answer.status < 400) throw new Fail(`${host} sends this request somewhere else, and a key does not go along.`)
  if (answer.status === 401 || answer.status === 403) return { status: answer.status, body: `${host} does not accept this key.` }
  return { status: answer.status, body: without(answer.body, key) }
}

// ------------------------------------------------------------------------- what Heme here may ask
const arg = (name, about, max) => ({ name, about, max })
const mine = { risk: "look", on: false, hidden: true, setup: "keys", why: "Heme asks for this only after you said on this computer which widget may use which key." }
// None of these is among what other devices are offered (offers.js): they are for the Heme on this computer alone.
export const actions = [
  { ...mine, name: "service_keys", args: [], about: "Says for which services this computer keeps a key, never the key", run: async () => hosts().join("\n") },
  { ...mine, name: "service_key_keep", args: [arg("host", "The service, such as api.example.com", 253), arg("key", "Your key for it", 2000)], about: "Keeps your key for one service",
    run: async ({ host, key }) => { keep(host, key); return hosts().join("\n") } },
  { ...mine, name: "service_key_forget", args: [arg("host", "The service", 253)], about: "Forgets your key for one service", run: async ({ host }) => { forget(host); return hosts().join("\n") } },
  { ...mine, name: "service_get", long: true, args: [arg("url", "What to read", 2048), arg("how", "How the service takes a key", 60)], about: "Reads from one service with your key for it",
    run: async ({ url, how }) => JSON.stringify(await get(url, how)) }
]

export const setup = async ({ say, yes, allow, on }) => {
  say("\nKeys for services: some widgets need a key of yours, such as one that shows your open tasks (docs/SERVICE-KEYS.md).")
  say(`The keys stay in ${keysFile}, which only you can read. No AI and no widget ever sees one.`)
  if (on) {
    const have = hosts()
    say(have.length === 0 ? "It is on. No key is kept yet." : `It is on. Kept for: ${have.map((one) => oneLine(one, 253)).join(", ")}`)
    if (!await yes("Turn it off and forget all keys?")) return
    forgetAll()
    allow(false)
    return say("Off. No key is left here.")
  }
  if (!await yes("Let Heme on this computer keep such keys? You give each one and say yes to each widget, in Heme.", true)) return
  allow(true)
  say("On. In Heme on this computer say or type: keys for services")
}
