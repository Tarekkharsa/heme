// Words into sound. With Kokoro, with any program that makes a WAV, or with espeak-ng.
import { spawn } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { dropTemp, Fail, fill, kokoroDir, Reader, readInput, root, run, tempDir, track, within } from "./common.js"
import { ask } from "./link.js"
import { settings, voices } from "./settings.js"
import { convert, encode } from "./wav.js"

/** Bytes of text. About four minutes of speech. */
export const longestText = 4000
const failed = "The voice on this computer did not work."

export const main = async () => {
  const input = (await readInput(longestText + 200)).toString()
  const at = input.indexOf("\n"), first = /^([A-Za-z0-9_.-]{1,60}) (\d{1,3}(?:\.\d{1,4})?)\r?$/.exec(input.slice(0, Math.max(0, at)))
  if (first === null) throw new Fail("The voice needs a first line with a voice and a speed, such as: af_heart 1")
  const text = input.slice(at + 1).toWellFormed().replace(/\p{Cc}+/gu, " ").trim()
  if (Buffer.byteLength(text) > longestText) throw new Fail("That is too much to say at once.")
  if (!/[\p{L}\p{N}]/u.test(text)) return encode([], 24_000)
  const { voice } = settings()
  const wanted = Object.hasOwn(voices, first[1]) ? first[1] : voice.voice
  const speed = Math.max(0.5, Math.min(2, Number(first[2])))
  if (voice.kind === "kokoro") return ask("voice", { voice: Object.hasOwn(voices, wanted) ? wanted : "af_heart", speed }, Buffer.from(text), 380)
  if (voice.kind === "command") return byCommand(voice, first[1], speed, text)
  if (voice.kind === "espeak") return byEspeak(wanted, speed, text)
  throw new Fail("The voice is turned off on this computer.")
}

const sound = async (argv, input, seconds, file) => {
  const result = await run(argv, { input, seconds, max: 64_000_000 })
  if (result.late) throw new Fail("The voice on this computer took too long.")
  if (result.code !== 0 || result.cut) throw new Fail(failed, result.err)
  return convert(file === undefined ? result.out : readFileSync(file), 24_000)
}
const byCommand = async ({ run: argv, seconds }, voice, speed, text) => {
  const dir = tempDir(), wav = join(dir, "sound.wav")
  try {
    const toFile = argv.some((word) => word.includes("{wav}"))
    // The text goes to stdin: there it cannot be an option, and other people on this computer do not see it in `ps`.
    return await sound(fill(argv, { voice, speed: String(speed), wav }), text, seconds, toFile ? wav : undefined)
  } finally {
    dropTemp(dir)
  }
}
const byEspeak = async (voice, speed, text) => {
  const british = voice.startsWith("b"), man = voice[1] === "m"
  return sound(["espeak-ng", "--stdin", "--stdout", "-v", `${british ? "en-gb" : "en-us"}${man ? "" : "+f3"}`, "-s", String(Math.round(165 * speed))], text, 30)
    .catch((error) => { throw error.message.includes("not installed") ? new Fail("There is no voice on this computer yet. Run there: heme-companion setup voice") : error })
}

/** Kokoro in its own process, so a sentence that hangs can be ended without the rest. */
export const kokoroEngine = async (gone) => {
  if (!existsSync(join(kokoroDir, "complete"))) throw new Fail("The voice is not on this computer yet. Run there: heme-companion setup voice")
  const child = track(spawn(process.execPath, [join(root, "kokoro", "speak.js"), kokoroDir], { cwd: kokoroDir, detached: true, stdio: ["pipe", "ignore", "ignore", "pipe"] }))
  child.on("error", () => {}).on("exit", gone)
  child.stdin.on("error", () => {})
  const reader = new Reader(child.stdio[3]), stop = () => child.kill("SIGKILL")
  const next = async () => {
    const { bytes, error } = JSON.parse(await reader.line())
    if (error !== undefined) throw new Fail(failed, error)
    return reader.bytes(bytes)
  }
  try {
    await within(next(), 170, "The voice did not load on this computer.")
  } catch (error) {
    stop()
    throw error
  }
  return {
    stop,
    work: async ({ body, speed, voice }) => {
      child.stdin.write(JSON.stringify({ text: body.toString(), voice, speed }) + "\n")
      return next()
    }
  }
}
