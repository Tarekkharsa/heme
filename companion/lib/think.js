// Answers a question that Heme asks of an AI. With a small one that runs here, or with any program that takes the
// question on its stdin and prints an answer.
import { spawn } from "node:child_process"
import { existsSync, rmSync, writeFileSync } from "node:fs"
import { request } from "node:http"
import { join } from "node:path"
import { dataDir, Fail, home, must, readInput, runDir, sleep, track } from "./common.js"
import { ask } from "./link.js"
import { settings } from "./settings.js"

/** As much as a body sends. */
export const longestQuestion = 1 << 18
const missing = "No AI is set up on this computer. Run there: heme-companion setup ai"
/** Heme looks for "larger AI", and then says by itself what it can't do. */
const tooLong = "This needs a larger AI than the one on this computer."
/** Tokens the small one reads and writes at most. A letter of some languages can be one of its own. */
const room = 8192, answerRoom = 700
const longestHere = 20_000

export const aiDir = join(dataDir, "ai")
export const engineVersion = "b13368"
export const engineFile = join(aiDir, `llama-${engineVersion}`, "llama-server")
/** A body with `--companion` asks this program only when this file is there. `setup ai` writes and removes it. */
const mark = join(dataDir, "thinks")
export const thinks = (on) => { if (on) writeFileSync(mark, "", { mode: 0o600 }); else rmSync(mark, { force: true }) }

export const main = async () => {
  const { think } = settings()
  if (think.kind === "none") throw new Fail(missing)
  const question = (await readInput(longestQuestion)).toString().toWellFormed()
  if (question.trim() === "") throw new Fail("There was no question.")
  if (think.kind === "command") return must(think.run, { input: question, seconds: think.seconds, max: longestQuestion }, "The AI program on this computer did not work.")
  if (Buffer.byteLength(question) > longestHere) throw new Fail(tooLong)
  return ask("think", {}, Buffer.from(question), 280)
}

/** One request over the private socket. */
const post = (socketPath, path, body, seconds) => new Promise((resolve, reject) => {
  const fail = (error) => reject(new Fail("The AI on this computer did not answer.", error.message))
  const q = request({ socketPath, path, method: body ? "POST" : "GET", headers: body ? { "content-type": "application/json", "content-length": Buffer.byteLength(body) } : {}, signal: AbortSignal.timeout(seconds * 1000) }, (s) => {
    const parts = []
    let size = 0
    s.on("data", (part) => { size += part.length; if (size > 4_000_000) q.destroy(new Error("too much")); else parts.push(part) })
    s.on("error", fail).on("end", () => resolve({ status: s.statusCode, text: Buffer.concat(parts).toString() }))
  })
  q.on("error", fail)
  q.end(body)
})

/** The small AI as our child. It listens on a socket in a folder that only this user can enter, and on no network. */
export const thinkEngine = async ({ model }, gone) => {
  const file = join(aiDir, model)
  if (!existsSync(engineFile) || !existsSync(file)) throw new Fail(missing)
  const socket = join(runDir(), "think.sock")
  rmSync(socket, { force: true })
  // Without its page, its list of what was asked, and its log.
  const child = track(spawn(engineFile, ["-m", file, "--host", socket, "-c", String(room), "-np", "1", "--no-ui", "--no-slots", "--log-disable", "--offline", "--reasoning", "off"], { cwd: home, detached: true, stdio: ["ignore", "ignore", "ignore"] }))
  let over = false
  child.on("error", () => { over = true }).on("exit", () => { over = true; gone() })
  const stop = () => { child.kill("SIGKILL"); rmSync(socket, { force: true }) }
  for (;;) {
    if (over) throw new Fail("The AI on this computer did not start.", "llama-server ended")
    const { status } = await post(socket, "/health", undefined, 5).catch(() => ({}))
    if (status === 200) break
    await sleep(200)
  }
  return {
    stop,
    work: async ({ body }) => {
      const wanted = { messages: [{ role: "user", content: body.toString() }], temperature: 0.2, max_tokens: answerRoom, cache_prompt: true }
      const { status, text } = await post(socket, "/v1/chat/completions", JSON.stringify(wanted), 240)
      if (status === 400 && text.includes("exceed")) throw new Fail(tooLong)
      if (status !== 200) throw new Fail("The AI on this computer did not answer.", `${status} ${text.slice(0, 300)}`)
      const said = JSON.parse(text).choices?.[0]?.message?.content
      if (typeof said !== "string") throw new Fail("The AI on this computer answered something strange.")
      return Buffer.from(said)
    }
  }
}
