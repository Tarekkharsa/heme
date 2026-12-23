// Speaks with Kokoro. Lines of JSON come in on stdin, WAV files go out on file 3, because libraries like to print on stdout.
//   node speak.js <folder with node_modules and model/>
import { createWriteStream } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"
import { createInterface } from "node:readline"
import { encode } from "../lib/wav.js"

const folder = process.argv[2]
const out = createWriteStream("", { fd: 3 })
const send = (file) => { out.write(JSON.stringify({ bytes: file.length }) + "\n"); out.write(file) }
const sorry = (error) => out.write(JSON.stringify({ error: String(error?.message ?? error).slice(0, 500) }) + "\n")

/** The model hears about 500 sounds at once and drops the rest, so long text goes in as sentences. */
const pieces = (text) => {
  const found = []
  let now = ""
  const add = (part) => {
    if (now !== "" && now.length + part.length > 220) { found.push(now); now = "" }
    now += part
  }
  for (const sentence of text.match(/[^.!?…]+[.!?…]*["')\]]*\s*/g) ?? [text]) {
    if (sentence.length <= 220) add(sentence)
    else for (const word of sentence.match(/\s*\S{1,200}/g) ?? []) add(word)
    if (now.length > 120) { found.push(now); now = "" }
  }
  return [...found, now].map((piece) => piece.trim()).filter((piece) => /[\p{L}\p{N}]/u.test(piece))
}

let tts
try {
  const need = createRequire(join(folder, "package.json"))
  const { env } = need("@huggingface/transformers"), { KokoroTTS } = need("kokoro-js")
  // `setup` fetched and checked everything. Nothing comes from the network here.
  env.allowRemoteModels = false
  env.localModelPath = folder
  tts = await KokoroTTS.from_pretrained("model", { dtype: "fp32", device: "cpu" })
  await tts.generate("Ready.", { voice: "af_heart" })
  send(Buffer.alloc(0))
} catch (error) {
  sorry(error)
  process.exit(1)
}

for await (const line of createInterface({ input: process.stdin })) {
  try {
    const { speed, text, voice } = JSON.parse(line)
    const parts = []
    for (const piece of pieces(text)) parts.push((await tts.generate(piece, { voice, speed })).audio)
    const all = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0))
    let at = 0
    for (const part of parts) { all.set(part, at); at += part.length }
    send(encode(all, 24_000))
  } catch (error) {
    sorry(error)
  }
}
process.exit(0)
