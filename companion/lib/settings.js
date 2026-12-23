// companion.json: how this computer hears and speaks, and where it looks for what waits.
import { companionFile, Fail, isObject, isWords, readJson } from "./common.js"

export const voices = {
  af_heart: "Heart, American woman", af_bella: "Bella, American woman", af_nicole: "Nicole, American woman",
  am_michael: "Michael, American man", am_fenrir: "Fenrir, American man", am_puck: "Puck, American man",
  bf_emma: "Emma, British woman", bm_george: "George, British man", bm_fable: "Fable, British man"
}
const word = (value, fallback) => typeof value === "string" && /^[A-Za-z0-9_.-]{1,60}$/.test(value) ? value : fallback
const seconds = (value) => Number.isFinite(value) && value > 0 ? Math.min(value, 600) : 60
const loopback = (value) => {
  try {
    const url = new URL(value)
    if (url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) return url.origin
  } catch {}
  throw new Fail("In companion.json, the address of T3 Code must be on this computer, such as http://127.0.0.1:3773")
}

export const settings = () => {
  const all = readJson(companionFile) ?? {}
  const part = (name) => isObject(all[name]) ? all[name] : {}
  const ears = part("ears"), voice = part("voice"), needs = part("needs"), t3 = part("t3"), think = part("think")
  for (const [name, one] of [["ears", ears], ["voice", voice], ["think", think]]) {
    if (one.kind === "command" && !isWords(one.run)) throw new Fail(`In companion.json, "${name}" needs "run": a list with the program and its arguments.`)
  }
  return {
    ears: {
      kind: ["hex", "command"].includes(ears.kind) ? ears.kind : "none",
      run: ears.run, seconds: seconds(ears.seconds), app: ears.app === true,
      model: word(ears.model, "parakeet_unified_en"), language: word(ears.language, "en")
    },
    voice: {
      kind: ["kokoro", "command", "espeak", "none"].includes(voice.kind) ? voice.kind : "espeak",
      run: voice.run, seconds: seconds(voice.seconds), voice: word(voice.voice, "af_heart")
    },
    think: {
      kind: ["own", "command"].includes(think.kind) ? think.kind : "none",
      run: think.run, seconds: think.seconds === undefined ? 270 : seconds(think.seconds), model: word(think.model, "none")
    },
    needs: { t3: needs.t3 === true, run: Array.isArray(needs.run) ? needs.run.filter(isWords) : [] },
    t3: { url: loopback(t3.url ?? "http://127.0.0.1:3773") }
  }
}
