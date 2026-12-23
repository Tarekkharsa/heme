// Keeps the speech and AI models loaded and answers `ears`, `voice` and `think` over the private socket.
import { randomBytes } from "node:crypto"
import { chmodSync, closeSync, openSync, readFileSync, rmSync, statSync, writeSync } from "node:fs"
import { createServer } from "node:net"
import { cleanup, Fail, oneLine, within, writePrivate } from "./common.js"
import { accept, alive, paths, reply } from "./link.js"
import { hexEngine, longestSound } from "./ears.js"
import { kokoroEngine, longestText } from "./voice.js"
import { settings } from "./settings.js"
import { longestQuestion, thinkEngine } from "./think.js"

/**
 * One engine: starts at the first job, works on one job at a time, because parallel ones compete for the same processor,
 * and starts anew after a failure. An engine that hangs is ended.
 */
const keeper = (make, patience, what = "Speech") => {
  let engine, last = Promise.resolve(), waiting = 0
  const drop = () => { engine?.then((e) => e.stop(), () => {}); engine = undefined }
  const ready = () => {
    if (engine === undefined) {
      const mine = engine = within(make(() => { if (engine === mine) engine = undefined }), 180, `${what} did not load on this computer.`)
      mine.catch(() => { if (engine === mine) engine = undefined })
    }
    return engine
  }
  return {
    ready,
    work: async (ask) => {
      if (waiting >= 8) throw new Fail("This computer is still busy with other questions.")
      waiting++
      const turn = last.then(async () => {
        const now = await ready()
        try {
          return await within(now.work(ask), patience, `${what} took too long on this computer.`)
        } catch (error) {
          // One bad sentence is no reason to load the model again. Silence, or a program that is gone, is.
          if (!(error instanceof Fail) || error.late) drop()
          throw error
        }
      })
      last = turn.catch(() => {})
      try { return await turn } finally { waiting-- }
    }
  }
}

export const main = async (args) => {
  let idle = 0
  if (args.length > 0) {
    if (args.length !== 2 || args[0] !== "--idle" || !/^\d{1,6}$/.test(args[1])) throw new Fail("Use: heme-companion serve [--idle SECONDS]")
    idle = Number(args[1])
  }
  const at = paths()
  if (await alive()) return "It is running already.\n"
  // Two jobs can start two servers at the same moment. The first one to make this file stays.
  for (;;) {
    try {
      const lock = openSync(at.lock, "wx", 0o600)
      writeSync(lock, String(process.pid))
      closeSync(lock)
      break
    } catch (error) {
      if (error.code !== "EEXIST") throw error
      let live = false
      try {
        // Nobody answers on the socket, so an old file is from a server that died.
        if (Date.now() - statSync(at.lock).mtimeMs < 15_000) live = process.kill(Number(readFileSync(at.lock, "utf8")) || 0x7fffffff, 0)
      } catch {}
      if (live) return "It is starting already.\n"
      rmSync(at.lock, { force: true })
    }
  }
  rmSync(at.socket, { force: true })
  const key = randomBytes(32)
  writePrivate(at.key, key)

  const now = settings()
  const engines = {}
  if (now.ears.kind === "hex") engines.ears = keeper((gone) => hexEngine(now.ears, gone), 60)
  if (now.voice.kind === "kokoro") engines.voice = keeper((gone) => kokoroEngine(gone), 180)
  if (now.think.kind === "own") engines.think = keeper((gone) => thinkEngine(now.think, gone), 250, "The AI")

  let jobs = 0, quiet
  const rest = () => {
    clearTimeout(quiet)
    if (idle > 0 && jobs === 0) quiet = setTimeout(end, idle * 1000)
  }
  const end = () => {
    cleanup()
    for (const file of [at.socket, at.key, at.lock]) rmSync(file, { force: true })
    process.exit(0)
  }
  for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"]) process.removeAllListeners(signal).on(signal, end)

  const server = createServer(async (socket) => {
    socket.on("error", () => {})
    jobs++
    clearTimeout(quiet)
    try {
      const limit = (kind) => kind === "ears" ? longestSound : kind === "voice" ? longestText + 1000 : kind === "think" ? longestQuestion : 0
      const ask = await within(accept(socket, key, limit), 15, "The job did not arrive.")
      const engine = Object.hasOwn(engines, ask.kind) ? engines[ask.kind] : undefined
      if (engine === undefined) throw new Fail("The settings changed. Restart the speech helper: heme-companion setup")
      reply(socket, true, await engine.work(ask))
      // Someone who speaks wants an answer soon, so the other half loads now. A typed question needs no sound.
      if (ask.kind !== "think") for (const other of Object.values(engines)) other.ready().catch(() => {})
    } catch (error) {
      // Never the words themselves: this log is not where a person expects what they said.
      console.error(new Date().toISOString(), error instanceof Fail ? error.message : error.name, oneLine(error.detail ?? error.message))
      reply(socket, false, Buffer.from(error instanceof Fail ? error.message : "That did not work on this computer."))
    } finally {
      jobs--
      rest()
    }
  })
  server.maxConnections = 16
  await new Promise((resolve, reject) => server.once("error", reject).listen(at.socket, resolve))
  chmodSync(at.socket, 0o600)
  rest()
  await new Promise(() => {})
}
