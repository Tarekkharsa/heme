// Sound into words. With Hex (https://github.com/anomalyco/hex), or with any program that takes a WAV and prints words.
import { spawn } from "node:child_process"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { clean, dataDir, dataHome, dropTemp, Fail, fill, hexData, hexFile, isObject, must, Reader, readInput, readJson, tempDir, track, within } from "./common.js"
import { ask } from "./link.js"
import { settings } from "./settings.js"
import { convert } from "./wav.js"

/** More than five minutes at 16 kHz. */
export const longestSound = 10_000_000
const missing = "Speech recognition is not set up on this computer. Run there: heme-companion setup ears"

export const main = async () => {
  const { ears } = settings()
  if (ears.kind === "none") throw new Fail(missing)
  const wav = convert(await readInput(longestSound), 16_000)
  // Less than a tenth of a second is a slip of the finger, and some models invent words for it.
  if (wav.length < 44 + 3200) return ""
  const words = ears.kind === "hex" ? (await ask("ears", {}, wav, 260)).toString() : await byCommand(ears, wav)
  return clean(words).replace(/\s+/g, " ").trim()
}

const byCommand = async ({ run: argv, seconds }, wav) => {
  const words = "The speech program on this computer did not work."
  if (!argv.some((part) => part.includes("{wav}"))) return must(argv, { input: wav, seconds }, words)
  const dir = tempDir(), file = join(dir, "sound.wav")
  try {
    writeFileSync(file, wav, { mode: 0o600 })
    return await must(fill(argv, { wav: file }), { seconds }, words)
  } finally {
    dropTemp(dir)
  }
}

// -------------------------------------------------------------------------------------------- Hex
const local = (url) => /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(url)
const get = async (hex, path, options = {}, seconds = 30) => {
  const answer = await fetch(hex.url + path, { ...options, redirect: "error", headers: { authorization: `Bearer ${hex.token}`, ...options.headers }, signal: AbortSignal.timeout(seconds * 1000) })
  if (!answer.ok) throw new Fail("Hex refused the sound.", `${path.split("?")[0]} ${answer.status} ${(await answer.text()).slice(0, 300)}`)
  return answer
}
const models = async (hex, language) => {
  const found = await (await get(hex, `/models?language=${language}`)).json()
  return (Array.isArray(found) ? found : found.models ?? []).filter(isObject)
}
/** The Hex app the person already runs. Only when they said so, because its key is not ours. */
const runningApp = async ({ language, model }) => {
  const found = readJson(join(dataHome, "hex", "local-api.json"))
  if (found === undefined || !Number.isInteger(found.port) || typeof found.token !== "string") return
  const hex = { url: `http://127.0.0.1:${found.port}`, token: found.token, stop: () => {} }
  const ready = (await models(hex, language).catch(() => [])).filter((m) => m.installed)
  const chosen = ready.find((m) => m.id === model) ?? ready[0]
  return chosen && { ...hex, model: chosen.id }
}
/** Hex's own service as our child, with its own folder. It ends when we do, because we hold its stdin. */
const ownService = async ({ language, model }, gone, download) => {
  if (!existsSync(hexFile)) throw new Fail(missing)
  const empty = join(dataDir, "empty")
  mkdirSync(hexData, { recursive: true })
  mkdirSync(empty, { recursive: true })
  const child = track(spawn(hexFile, ["service", "--embedded"], { cwd: empty, env: { ...process.env, XDG_DATA_HOME: hexData }, detached: true, stdio: ["pipe", "pipe", "ignore"] }))
  child.on("error", () => {}).on("exit", gone)
  child.stdin.on("error", () => {})
  const stop = () => child.kill("SIGKILL")
  try {
    const ready = JSON.parse(await within(new Reader(child.stdout).line(), 20, "Hex did not start."))
    if (typeof ready.token !== "string" || !local(ready.url)) throw new Fail("Hex answered something strange.")
    const hex = { url: ready.url, token: ready.token, model, stop }
    const mine = (await models(hex, language)).find((m) => m.id === model)
    if (mine === undefined) throw new Fail(`Hex does not know the model ${model}.`)
    // A download only ever happens in `setup`, after a yes.
    if (!mine.installed && download === undefined) throw new Fail("The speech model is not on this computer yet. Run there: heme-companion setup ears")
    await prepare(hex, language, download ?? (() => {}))
    return hex
  } catch (error) {
    stop()
    throw error
  }
}
const prepare = async (hex, language, tell) => {
  const answer = await get(hex, `/models/${hex.model}/prepare?language=${language}`, { method: "POST" }, 3600)
  let rest = ""
  for await (const part of answer.body.pipeThrough(new TextDecoderStream())) {
    const lines = (rest + part).split("\n")
    rest = lines.pop()
    for (const line of lines) {
      if (!line.startsWith("data: ")) continue
      const step = JSON.parse(line.slice(6))
      if (step.type === "error") throw new Fail("Hex could not load its speech model.", step.message)
      tell(step)
    }
  }
}
export const hexEngine = async (ears, gone, download) => {
  const hex = (ears.app ? await runningApp(ears).catch(() => undefined) : undefined) ?? await ownService(ears, gone, download)
  return {
    stop: hex.stop,
    work: async ({ body }) => {
      const answer = await get(hex, `/transcriptions?model=${encodeURIComponent(hex.model)}&language=${ears.language}`, { method: "POST", body, headers: { "content-type": "audio/wav" } }, 60)
      const { transcript } = await answer.json()
      if (typeof transcript !== "string") throw new Fail("Hex answered something strange.")
      return Buffer.from(transcript)
    }
  }
}
