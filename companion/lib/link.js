// The private socket between a short job (`ears`, `voice`) and the one process that keeps the models loaded.
//
// Who may talk: the socket stands in a folder that only this user can enter (0700) and is itself 0600. Node cannot ask
// the kernel who is on the other end (SO_PEERCRED), so both ends also prove that they can read a key file that only this
// user can read. That answers the same question: is the other end this user?
import { spawn } from "node:child_process"
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto"
import { closeSync, lstatSync, openSync, readFileSync } from "node:fs"
import { connect as open } from "node:net"
import { join } from "node:path"
import { Fail, home, me, program, Reader, runDir, sleep, within } from "./common.js"

export const paths = () => {
  const dir = runDir()
  return { socket: join(dir, "socket"), key: join(dir, "key"), lock: join(dir, "lock"), log: join(dir, "serve.log") }
}
const prove = (key, who, a, b) => createHmac("sha256", key).update(`${who} ${a} ${b}`).digest("hex")
const same = (a, b) => typeof a === "string" && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
const parse = (line) => { try { return JSON.parse(line) ?? {} } catch { return {} } }
const own = (file) => {
  const at = lstatSync(file)
  if (at.uid !== me || (at.mode & 0o077) !== 0) throw new Fail("The connection to Heme's speech helper belongs to somebody else.")
}

/** The server's half. Gives the request, or fails when the other end is not this user. */
export const accept = async (socket, key, limit) => {
  const reader = new Reader(socket), mine = randomBytes(24).toString("hex")
  socket.write(mine + "\n")
  const hello = parse(await reader.line())
  const theirs = String(hello.number)
  if (!same(hello.proof, prove(key, "client", mine, theirs))) throw new Fail("Someone without the key knocked.")
  socket.write(JSON.stringify({ proof: prove(key, "server", theirs, mine) }) + "\n")
  const ask = parse(await reader.line())
  const size = ask.size
  if (!Number.isInteger(size) || size < 0 || size > limit(ask.kind)) throw new Fail("That is too much at once for this computer.")
  return { ...ask, body: await reader.bytes(size) }
}
export const reply = (socket, ok, body) => {
  socket.write(JSON.stringify({ ok, size: body.length }) + "\n")
  socket.end(body)
}

const dial = () => new Promise((resolve, reject) => {
  const { socket } = paths()
  try { own(socket) } catch (error) { return reject(error) }
  const line = open(socket)
  line.once("connect", () => resolve(line)).once("error", reject)
})
/** Is somebody listening there? */
export const alive = () => dial().then((line) => { line.destroy(); return true }, () => false)
const gone = (error) => ["ENOENT", "ECONNREFUSED"].includes(error.code)

const start = async () => {
  const log = openSync(paths().log, "w", 0o600)
  spawn(process.execPath, [program, "serve", "--idle", "1800"], { cwd: home, detached: true, stdio: ["ignore", log, log] }).on("error", () => {}).unref()
  closeSync(log)
  for (let i = 0; i < 100; i++) {
    await sleep(100)
    try { return await dial() } catch (error) { if (!gone(error)) throw error }
  }
  throw new Fail("Heme's speech helper did not start on this computer.", `see ${paths().log}`)
}

/** Sends one job to the process with the models. Starts that process when it is not there. */
export const ask = async (kind, fields, body, seconds) => {
  const line = await dial().catch((error) => { if (gone(error)) return start(); throw error })
  try {
    return await within((async () => {
      const reader = new Reader(line)
      const key = readFileSync(paths().key), theirs = await reader.line(), mine = randomBytes(24).toString("hex")
      line.write(JSON.stringify({ number: mine, proof: prove(key, "client", theirs, mine) }) + "\n")
      if (!same(parse(await reader.line()).proof, prove(key, "server", mine, theirs))) throw new Fail("Something else answers in place of Heme's speech helper.")
      line.write(JSON.stringify({ ...fields, kind, size: body.length }) + "\n")
      line.write(body)
      const { ok, size } = parse(await reader.line())
      if (!Number.isInteger(size) || size < 0 || size > 64_000_000) throw new Fail("Heme's speech helper answered something strange.")
      const answer = await reader.bytes(size)
      if (!ok) throw new Fail(answer.toString())
      return answer
    })(), seconds, kind === "think" ? "The AI took too long on this computer." : "Speech took too long on this computer.")
  } finally {
    line.destroy()
  }
}
