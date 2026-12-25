// Asks in plain words, shows exactly what will be allowed, and changes nothing before a yes.
import { createHash } from "node:crypto"
import { once } from "node:events"
import { chmodSync, cpSync, createWriteStream, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { totalmem } from "node:os"
import { join } from "node:path"
import { createInterface } from "node:readline"
import { finished } from "node:stream/promises"
import { builtIn } from "./actions.js"
import { companionFile, configDir, configHome, dataDir, Fail, handsFile, hexFile, home, isObject, kokoroDir, mac, must, privateDir, program, readJson, root, run, sleep, which, writeJson } from "./common.js"
import { look } from "./desktop.js"
import { hexEngine } from "./ears.js"
import { hands } from "./hands.js"
import { alive, paths } from "./link.js"
import * as portal from "./portal.js"
import { settings, voices } from "./settings.js"
import { aiDir, engineFile, engineVersion, thinks } from "./think.js"
import * as t3 from "./t3.js"
import * as house from "./home.js"
import { forgetPlans } from "./plans.js"

const say = (text = "") => process.stdout.write(text + "\n")
let lines
const answer = async (question) => {
  lines ??= createInterface({ input: process.stdin })[Symbol.asyncIterator]()
  process.stdout.write(question)
  const { done, value } = await lines.next()
  if (!process.stdin.isTTY) say()
  // The input is over, so nobody is there to say yes.
  return done ? undefined : value.trim()
}
/** A line that is not shown while it is typed: the terminal stops echoing, and backspace still works. */
const secret = async (question) => {
  if (!process.stdin.isTTY) return answer(question)
  process.stdin.setRawMode(true)
  try {
    const text = await answer(question)
    say()
    if (text === undefined || text.includes("\x03")) return undefined
    let out = ""
    for (const c of text) out = c === "\x7f" || c === "\b" ? out.slice(0, -1) : out + c
    return out.trim()
  } finally {
    process.stdin.setRawMode(false)
  }
}
/** Only a clear yes counts. An empty answer takes `usual`; no answer at all is a no. */
const yes = async (question, usual = false) => {
  const text = await answer(`${question} ${usual ? "[Y/n]" : "[y/N]"} `)
  return text === undefined ? false : text === "" ? usual : /^(y|yes)$/i.test(text)
}
const save = (part, value) => {
  privateDir(configDir)
  writeJson(companionFile, { ...readJson(companionFile), [part]: value })
}
const words = async (question) => {
  const text = await answer(`${question}\n> `)
  if (!text) return
  try {
    const list = JSON.parse(text)
    if (Array.isArray(list) && list.length > 0 && list.every((one) => typeof one === "string")) return list
  } catch {}
  say("That is not a list like [\"program\", \"argument\"]. Nothing changed.")
}

// ------------------------------------------------------------------------------------- downloads
/** Fetches a file and keeps it only when its SHA-256 is the known one. */
export const download = async (url, file, sum) => {
  const answer = await fetch(url).catch((error) => { throw new Fail("The download did not start. Check the internet, then try again.", error.message) })
  if (!answer.ok) throw new Fail("The download did not start. Try again later.", `${url} ${answer.status}`)
  const part = `${file}.part`, out = createWriteStream(part, { mode: 0o600 }), hash = createHash("sha256"), total = Number(answer.headers.get("content-length"))
  let size = 0, shown = -1
  try {
    for await (const piece of answer.body) {
      hash.update(piece)
      size += piece.length
      if (!out.write(piece)) await once(out, "drain")
      const now = Math.floor(100 * size / total)
      if (process.stdout.isTTY && now !== shown) process.stdout.write(`\r  ${shown = now}% `)
    }
    out.end()
    await finished(out)
    if (hash.digest("hex") !== sum) throw new Fail("The download is not the file it should be, so it was deleted.", url)
    renameSync(part, file)
  } finally {
    if (process.stdout.isTTY) process.stdout.write("\r")
    rmSync(part, { force: true })
  }
}

// ------------------------------------------------------------------------------------------ hands
const setupHands = async () => {
  const old = readJson(handsFile), had = isObject(old?.actions) ? old.actions : {}, desk = look()
  say("\nHands: what your other devices may do on this computer.")
  say("This only makes the list. A device can use it after you allow that device by name, on this computer.")
  say("Actions marked \"asks\" show a card with the exact words each time, and only a touch on the card allows them.\n")
  const before = (action) => typeof had[action.name]?.on === "boolean" ? had[action.name].on : action.on
  // The home's actions are allowed by `setup home`, together with its key: here they stay as they are.
  const elsewhere = builtIn.filter((action) => action.setup), usual = builtIn.filter((action) => action.on && !action.setup), extra = builtIn.filter((action) => !action.on && !action.setup)
  for (const action of usual) say(`  ${action.name.padEnd(16)} ${action.risk === "ask" ? "asks  " : "      "} ${action.about}`)
  const next = {}
  for (const action of elsewhere) if (isObject(had[action.name])) next[action.name] = had[action.name]
  const all = await yes("\nAllow all of these? With no, you choose one by one.", true)
  for (const action of usual) next[action.name] = { ...had[action.name], on: all || await yes(`  ${action.name}: ${action.about}?`, before(action)) }
  if (next.open_file.on || next.find_files.on) {
    const known = Array.isArray(had.open_file?.folders) ? had.open_file.folders.join(", ") : "~/Documents"
    const text = await answer(`\nFrom which folders may documents be found and opened? Separate them with commas, or type none. [${known}] `)
    const folders = text === undefined || text === "none" ? [] : (text || known).split(",").map((one) => one.trim()).filter((one) => /^(\/|~\/|~$)/.test(one))
    for (const name of ["open_file", "find_files"]) next[name].folders = folders
  }
  say("\nThese are off unless you want them. Read the reason first.")
  for (const action of extra) {
    say(`\n  ${action.name}: ${action.about}.\n  Why it is off: ${action.why}`)
    next[action.name] = { ...had[action.name], on: await yes("  Allow it?", before(action)) }
    if (action.name === "look_at_screen" && next.look_at_screen.on && !next.look_at_screen.run) {
      const list = await words("  Which program looks at the picture? A list such as [\"my-viewer\", \"--ask\", \"{question}\", \"{image}\"]")
      if (list) next.look_at_screen.run = list
      else next.look_at_screen.on = false
    }
  }
  say("\nThis is exactly what will be allowed:")
  for (const action of builtIn.filter(({ name }) => next[name]?.on)) say(`  ${action.name.padEnd(17)} ${(next[action.name].risk ?? action.risk) === "ask" ? "asks each time" : "goes at once"}`)
  if (next.open_file.on) say(`  Folders: ${next.open_file.folders?.join(", ") || "none"}`)
  for (const own of Array.isArray(old?.own) ? old.own : []) say(`  ${own?.name} (your own)`)
  if (!await yes("Save this?")) return say("Nothing changed.")
  privateDir(configDir)
  writeJson(handsFile, { actions: next, own: Array.isArray(old?.own) ? old.own : [] })
  hands((text) => say(`  ! ${text}`))
  say(`Saved in ${handsFile}. You can add your own actions there.`)
  if (desk.session === "wayland" && (await desk.typing()).fix === "heme-companion setup typing" && (next.type_text.on || next.press_keys.on || next.press_other_keys.on)) await setupTyping()
}
const setupTyping = async () => {
  const desk = look()
  if (desk.mac) return say("On a Mac, allow the app that starts Heme under System Settings, Privacy & Security, Accessibility.")
  if (desk.session !== "wayland" || !await desk.portalTypes()) return say("\nTyping: this desktop has no portal to ask. `heme-companion check` says what it uses instead.")
  say("\nTyping: your desktop lets a program press keys only after you allow it on the desktop's own dialog.")
  if (!await yes("Open that dialog now?")) return
  say("Allow the keyboard there, and let it remember this.")
  say(await portal.allowTyping() ? "Done. Your desktop remembers it." : "It works, but your desktop does not remember it, so typing stays off.")
}

// ------------------------------------------------------------------------------------------ ears
const hexVersion = "3.9.1"
const hexFiles = {
  "linux-x64": ["linux-x64", "c954afdfa9cc596fe56c4b8cd4f7c48a72544ff62c453c1ab85669a2d8a5889e", 151],
  "linux-arm64": ["linux-arm64", "9fafffd0b1da47dcc01deed822cfe00ee8a965f15560e1e282091ac8fbdb6ff1", 133],
  "darwin-arm64": ["macos-arm64.zip", "5ff121c1438710d85830904ccf0c7100b607acbdca07272166e6235ff250e277", 49]
}
const setupEars = async () => {
  say("\nEars: turning what you say into words, on this computer. Your sound goes nowhere else.")
  say("  1  Hex, a free speech program. Downloads it and its English model")
  say("  2  A program you have, such as whisper.cpp")
  say("  3  Leave it as it is")
  const choice = await answer("Which one? [3] ")
  if (choice === "2") {
    const list = await words("The program and its arguments, with {wav} where the sound file goes. It prints the words.\nSuch as [\"whisper-cli\", \"-m\", \"/path/to/model.bin\", \"-nt\", \"-np\", \"-f\", \"{wav}\"]")
    if (list) { save("ears", { kind: "command", run: list }); say("Saved.") }
    return
  }
  if (choice !== "1") return
  const file = hexFiles[`${process.platform}-${process.arch}`]
  if (file === undefined) return say("Hex does not run on this kind of computer. Use a program of your own instead.")
  const [name, sum, size] = file, url = `https://github.com/anomalyco/hex/releases/download/v${hexVersion}/hex-${hexVersion}-${name}`
  const mark = join(dataDir, "hex.version"), have = existsSync(hexFile) && existsSync(mark) && readFileSync(mark, "utf8") === hexVersion
  const { ears } = settings()
  privateDir(dataDir)
  if (!have) {
    if (!await yes(`Download Hex ${hexVersion} (${size} MB) from github.com/anomalyco/hex?`)) return say("Nothing changed.")
    if (mac) {
      const zip = join(dataDir, "hex.zip"), folder = join(dataDir, `hex-app-${hexVersion}`)
      await download(url, zip, sum)
      await must(["ditto", "-x", "-k", zip, folder], { seconds: 120 })
      rmSync(zip)
      const app = (await must(["find", folder, "-maxdepth", "2", "-name", "*.app"])).split("\n")[0]
      const inner = (await must(["defaults", "read", join(app, "Contents/Info"), "CFBundleExecutable"])).trim()
      rmSync(hexFile, { force: true })
      await must(["ln", "-s", join(app, "Contents/MacOS", inner), hexFile])
    } else {
      await download(url, hexFile, sum)
      chmodSync(hexFile, 0o700)
    }
    writeFileSync(mark, hexVersion)
  }
  const wanted = { ...ears, kind: "hex" }
  if (!await yes(`Let Hex download and check its speech model "${wanted.model}" now, if it is not here yet? It is several hundred MB.`)) return say("Nothing changed.")
  let shown = ""
  const engine = await hexEngine({ ...wanted, app: false }, () => {}, (step) => {
    const text = step.type === "downloading" && step.totalBytes ? `${Math.floor(100 * step.downloadedBytes / step.totalBytes)}% of ${Math.round(step.totalBytes / 1e6)} MB` : step.type
    if (text !== shown && (process.stdout.isTTY || step.type !== "downloading")) process.stdout.write(process.stdout.isTTY ? `\r  ${text}      ` : `  ${text}\n`)
    shown = text
  })
  engine.stop()
  save("ears", { kind: "hex", model: wanted.model, language: wanted.language, app: wanted.app })
  await restart()
  say("\nEars are ready.")
}

// ----------------------------------------------------------------------------------------- voice
const kokoroAt = "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231"
const kokoroFiles = {
  "config.json": "df34b4f930b23447cd4dc410fabfb42eb3f24e803e6c3f97d618fb359380a36f",
  "tokenizer_config.json": "be1cb066d6ef6b074b3f15e6a6dd21ac88ff3cdaedf325f0aaed686c70f75d20",
  "tokenizer.json": "77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34",
  "onnx/model.onnx": "8fbea51ea711f2af382e88c833d9e288c6dc82ce5e98421ea61c058ce21a34cb"
}
const setupVoice = async () => {
  say("\nVoice: how this computer speaks.")
  say("  1  Kokoro, a natural voice that runs here. Downloads its model (326 MB) and libraries (about 410 MB on disk)")
  say(`  2  espeak-ng, a simple robot voice${which("espeak-ng") ? "" : " (not installed yet)"}`)
  say("  3  A program you have")
  say("  4  No voice")
  say("  5  Leave it as it is")
  const choice = await answer("Which one? [5] ")
  if (choice === "2") save("voice", { kind: "espeak" })
  else if (choice === "4") save("voice", { kind: "none" })
  else if (choice === "3") {
    const list = await words("The program and its arguments. The text comes on its stdin. It prints a WAV, or writes it where you put {wav}. {voice} and {speed} work too.")
    if (!list) return
    save("voice", { kind: "command", run: list })
  } else if (choice === "1") {
    say(Object.entries(voices).map(([id, label]) => `  ${id.padEnd(12)}${label}`).join("\n"))
    const wanted = await answer("Which voice, when a device asks for none of these? [af_heart] ") || "af_heart"
    if (!Object.hasOwn(voices, wanted)) return say("There is no such voice. Nothing changed.")
    if (!existsSync(join(kokoroDir, "complete"))) {
      if (!which("npm")) throw new Fail("Kokoro needs npm, which comes with Node.")
      if (!await yes("Download Kokoro from huggingface.co and its libraries from npmjs.org?")) return say("Nothing changed.")
      privateDir(dataDir)
      mkdirSync(join(kokoroDir, "model/onnx"), { recursive: true })
      for (const file of ["package.json", "package-lock.json"]) cpSync(join(root, "kokoro", file), join(kokoroDir, file))
      say("Getting the libraries…")
      // The lock file has a checksum for each one, and none of them gets to run a script of its own.
      await must(["npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: kokoroDir, seconds: 900 }, "The voice's libraries could not be downloaded.")
      say("Getting the model…")
      for (const [file, sum] of Object.entries(kokoroFiles)) await download(`${kokoroAt}/${file}`, join(kokoroDir, "model", file), sum)
      writeFileSync(join(kokoroDir, "complete"), "")
    }
    save("voice", { kind: "kokoro", voice: wanted })
  } else return
  await restart()
  say("Saved.")
}

// -------------------------------------------------------------------------------------------- ai
const engines = {
  "linux-x64": ["ubuntu-x64", "20bc773e5520fd593df1cd7f51d9845f4b7e565296fbda940db739727358ba83", 25],
  "linux-arm64": ["ubuntu-arm64", "d8d87879ea308f4f3e6bfcd2ed2b913e39da20d1da890958607be6aa51494580", 20],
  "darwin-arm64": ["macos-arm64", "615d610946ca893197d29d6fe4fced29db4a65aafc06c6883617902cdf8b066c", 18]
}
/** `size` is gigabytes to download, `memory` gigabytes the computer should have. Smallest first. */
export const brains = [
  { name: "Gemma 4 E2B", file: "gemma-4-e2b-q4_0.gguf", url: "https://huggingface.co/google/gemma-4-E2B-it-qat-q4_0-gguf/resolve/675cff42a74c774d6cb76f76d8eacb49b48c9b93/gemma-4-E2B_q4_0-it.gguf", sum: "fa401b55b07ee70a54c6dae3903c783a6e65064312529ea57175cb5f8dec6634", size: 3.4, memory: 7, note: " This computer has room for the smallest one: it understands simple sentences, and is wrong more often." },
  { name: "Gemma 4 E4B", file: "gemma-4-e4b-q4_0.gguf", url: "https://huggingface.co/google/gemma-4-E4B-it-qat-q4_0-gguf/resolve/4b4a2c1d584be7264f87aac328a1bc739ce81b6c/gemma-4-E4B_q4_0-it.gguf", sum: "676c35070db6dbe52f93e9c864ee0fba4eddea94b9c875d9cb10daff453fbaee", size: 5.2, memory: 15 }
]
/** `first`: asked by ./heme before Heme starts for the first time, where "leave it as it is" means nothing and Enter is no AI. */
const setupAi = async (first = false) => {
  const memory = totalmem() / 2 ** 30, fits = brains.filter((one) => one.memory <= memory), best = fits.at(-1), claude = which("claude")
  if (first) say("\nHeme starts in a moment. One question first, and Enter skips it.\n\nShould Heme have an AI? It understands the sentences that Heme's own rules don't, in any language, and answers\nquestions. Heme works without one. Your other devices use it too, through your own circle.")
  else say("\nAI: what answers questions, and understands wishes in any language. Your other devices use it too, through your own circle.")
  say(best ? `  1  A small one that runs on this computer. What you say stays with you. Downloads ${best.size} GB, once${first ? ", and Heme starts when that is done" : ""}.${best.note ?? ""}` : "  1  (This computer has too little memory for one of its own.)")
  say(`  2  Claude, from Anthropic. It knows and can do much more. What you ask goes to Anthropic, under your own account${claude ? "" : " (its program, Claude Code, is not installed here)"}`)
  say("  3  A program you have, such as ollama")
  say(first ? "  4  No AI for now. To choose later: companion/heme-companion setup ai" : "  4  No AI")
  if (!first) say("  5  Leave it as it is")
  let choice = await answer(first ? "Which one? [4] " : "Which one? [5] ")
  if (first && choice !== undefined && !["1", "2", "3", "4"].includes(choice)) {
    if (choice !== "") say("That is not one of the four, so Heme starts without an AI.")
    choice = "4"
  }
  if (choice === "2") {
    if (!claude) return say("Install Claude Code and sign in there first. Then come back. Nothing changed.")
    // No tools, no files of a project, and nothing kept: it only answers.
    save("think", { kind: "command", run: ["claude", "-p", "--safe-mode", "--tools", "", "--strict-mcp-config", "--no-session-persistence", "--system-prompt", "Answer exactly in the form the message asks for, and with nothing else."] })
  } else if (choice === "3") {
    const list = await words("The program and its arguments. The question comes on its stdin, and it prints the answer.\nSuch as [\"ollama\", \"run\", \"NAME\"]")
    if (!list) return
    save("think", { kind: "command", run: list })
  } else if (choice === "4") {
    save("think", { kind: "none" })
    thinks(false)
    await restart()
    return say(first ? "Heme uses its own simple rules." : "Saved. Heme uses its own simple rules.")
  } else if (choice === "1") {
    const engine = engines[`${process.platform}-${process.arch}`]
    if (engine === undefined || best === undefined) return say("That does not run on this kind of computer. Nothing changed.")
    const [name, sum, size] = engine, file = join(aiDir, best.file)
    if (!existsSync(engineFile) || !existsSync(file)) {
      if (!await yes(`Download the engine llama.cpp (${size} MB) from github.com and the model ${best.name} (${best.size} GB) from huggingface.co? Both are free and open.`)) return say("Nothing changed.")
      privateDir(dataDir)
      privateDir(aiDir)
      if (!existsSync(engineFile)) {
        const packed = join(aiDir, "engine.tar.gz")
        await download(`https://github.com/ggml-org/llama.cpp/releases/download/${engineVersion}/llama-${engineVersion}-bin-${name}.tar.gz`, packed, sum)
        await must(["tar", "-xzf", packed, "-C", aiDir, "--no-same-owner"], { seconds: 120 }, "The engine could not be unpacked.")
        rmSync(packed)
        if (!existsSync(engineFile)) throw new Fail("The engine is not where it should be.")
      }
      if (!existsSync(file)) await download(best.url, file, best.sum)
    }
    save("think", { kind: "own", model: best.file })
  } else return
  privateDir(dataDir)
  thinks(true)
  await restart()
  say(first ? "Saved. Heme starts with it now." : "Saved. Start Heme again on this computer, and it has an AI.")
}

// --------------------------------------------------------------------------------------- the rest
const agentLooks = ["agents_look", "agents_watch", "agent_read"], agentDeeds = ["agent_answer", "agent_stop", "agent_send", "agent_start"]
const allowAgents = (looks, deeds) => {
  const old = readJson(handsFile) ?? {}, actions = isObject(old.actions) ? old.actions : {}
  for (const name of agentLooks) actions[name] = { ...actions[name], on: looks }
  for (const name of agentDeeds) actions[name] = { ...actions[name], on: deeds }
  privateDir(configDir)
  writeJson(handsFile, { ...old, actions, own: Array.isArray(old.own) ? old.own : [] })
}
const setupT3 = async () => {
  say("\nT3 Code: your devices see what its agents do, and what they ask you (docs/AGENTS-IN-HAND.md).")
  if (t3.connected()) {
    if (!await yes("It is connected. Disconnect it?")) return
    await t3.disconnect()
    save("needs", { ...readJson(companionFile)?.needs, t3: false })
    allowAgents(false, false)
    return say("Disconnected.")
  }
  if (!await yes("Connect it? You approve this on T3 Code's own page.")) return
  const deeds = await yes("May your devices also answer agents, stop them, tell them more and start new ones? Each start and each message asks first, on the device.")
  const work = deeds || hands().find((one) => one.name === "start_thread").on
  say(`Heme asks for a key that may read your threads${work ? " and act on them. Choose \"Supervised\" there: Heme never starts an agent with more" : ", and nothing else. Choose \"Read only\" there"}.`)
  await t3.connect((url) => say(`Open this page and approve Heme there:\n\n  ${url}\n`), work)
  save("needs", { ...readJson(companionFile)?.needs, t3: true })
  allowAgents(true, deeds)
  say("Connected. Then: hands on, at this computer, and allow your devices as always.")
}
/** A running helper has the old settings. The next job starts a new one. */
const restart = async () => {
  if (!mac && existsSync(join(configHome, "systemd/user", `${label}.service`))) return void await run(["systemctl", "--user", "restart", label])
  if (!await alive()) return
  try { process.kill(Number(readFileSync(paths().lock, "utf8")), "SIGTERM") } catch {}
  for (let i = 0; i < 30 && await alive(); i++) await sleep(100)
}
const label = "heme-companion"
const setupLogin = async () => {
  const unit = mac ? join(home, "Library/LaunchAgents/heme.companion.plist") : join(configHome, "systemd/user", `${label}.service`), on = existsSync(unit)
  say("\nAt login: keep the speech models loaded, so the first sentence is as fast as the others. It uses about 1.5 GB of memory.")
  say("Without this they load at the first use and go away after half an hour.")
  if (on) {
    if (!await yes("It starts at login now. Stop that?")) return
    await run(mac ? ["launchctl", "unload", unit] : ["systemctl", "--user", "disable", "--now", label])
    rmSync(unit)
    if (!mac) await run(["systemctl", "--user", "daemon-reload"])
    return say("It does not start at login any more.")
  }
  if (!await yes("Start it at login?")) return
  const node = process.execPath, file = realpathSync(program)
  mkdirSync(join(unit, ".."), { recursive: true })
  if (mac) {
    const xml = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;")
    writeFileSync(unit, `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>\n<key>Label</key><string>heme.companion</string>\n<key>ProgramArguments</key><array><string>${xml(node)}</string><string>${xml(file)}</string><string>serve</string></array>\n<key>RunAtLoad</key><true/>\n<key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>\n</dict></plist>\n`)
    await must(["launchctl", "load", unit], {}, "macOS did not accept it.")
  } else {
    const quote = (text) => `"${text.replace(/[\\"]/g, "\\$&").replace(/%/g, "%%").replace(/\$/g, "$$$$")}"`
    writeFileSync(unit, `[Unit]\nDescription=Heme's ears, voice and AI\n\n[Service]\nExecStart=${quote(node)} ${quote(file)} serve\nRestart=on-failure\nRestartSec=10\nNoNewPrivileges=yes\n\n[Install]\nWantedBy=default.target\n`)
    await must(["systemctl", "--user", "daemon-reload"], {}, "systemd did not accept it.")
    await must(["systemctl", "--user", "enable", "--now", label], {}, "systemd did not accept it.")
  }
  say(`Done. The file is ${unit}`)
}

// ------------------------------------------------------------------------------------------- home
const homeActions = ["home_look", "home_watch", "home_set", "home_open", "home_plan", "home_unplan"]
const allowHome = (on) => {
  const old = readJson(handsFile) ?? {}, actions = isObject(old.actions) ? old.actions : {}
  for (const name of homeActions) actions[name] = { ...actions[name], on }
  privateDir(configDir)
  writeJson(handsFile, { ...old, actions, own: Array.isArray(old.own) ? old.own : [] })
}
const setupHome = async () => {
  say("\nHome: Heme can use the Home Assistant your family already has, from any of your devices.")
  say("Its address and a key stay on this computer, in a file only you can read. Your other devices ask this computer,")
  say("and nothing about your home goes anywhere else.")
  const was = house.key()
  if (was !== undefined) {
    say(`It is connected to ${was.address} now.`)
    if (await yes("Forget the key, so that no device can use the home through this computer?")) {
      house.forget()
      forgetPlans()
      allowHome(false)
      return say("Forgotten. You can also delete the key in Home Assistant: your name, Security, Long-lived access tokens.")
    }
    if (!await yes("Connect it anew?")) return
  } else if (!await yes("Connect Home Assistant?")) return
  let address, token
  try {
    address = house.readAddress(await answer("\nIts address, as your browser shows it when Home Assistant is open, such as http://homeassistant.local:8123\n> "))
    say("\nA key for Heme. In Home Assistant click your name at the bottom left, then Security. Under Long-lived access tokens")
    say("choose Create token, call it Heme, and copy it.")
    token = house.readToken(await secret("Paste it here. It is not shown.\n> "))
  } catch (error) {
    if (!(error instanceof Fail)) throw error
    return say(`${error.message}\nNothing was kept.`)
  }
  say("Asking Home Assistant…")
  let home
  try {
    const session = await house.connect({ address, token }, 20)
    try { home = await house.readHome(session) } finally { session.close() }
  } catch (error) {
    if (!(error instanceof Fail)) throw error
    return say(`${error.message}\nNothing was kept.`)
  }
  const rooms = new Set(home.things.map((one) => one.room).filter(Boolean)).size, mine = house.choices()
  say(`\nHome Assistant ${home.version} answers. Heme may use ${home.things.length} things in ${rooms} rooms:`)
  say(mine.use === "assist" ? "those Home Assistant lets its own voice assistant use. To change which, in Home Assistant: Settings, Voice assistants, Expose."
    : mine.use === "listed" ? `those listed in ${house.choicesFile}.` : `all that Home Assistant does not hide. ${house.choicesFile} says so.`)
  const risky = home.things.filter((one) => one.risky).map((one) => one.name)
  if (risky.length > 0) say(`These always ask with a card first, because they open or guard the house or let water or heat run:\n  ${risky.slice(0, 20).join(", ")}${risky.length > 20 ? ", …" : ""}`)
  if (home.things.length === 0) say("Nothing yet. Choose things in Home Assistant first, then try again.")
  if (!await yes("\nKeep the key, and let your allowed devices use the home?", true)) return say("Nothing was kept.")
  house.keep(address, token)
  allowHome(true)
  say(`Kept in ${house.keyFile}, which only you can read.`)
  say("A device you allowed at this computer can use the home now: with look it sees, with act it switches, with ask also locks and doors, each time after a card.")
}

// ------------------------------------------------------------------------------------ AI programs
const allowDoor = (on) => {
  const old = readJson(handsFile) ?? {}, actions = isObject(old.actions) ? old.actions : {}
  actions.ai_door_watch = { ...actions.ai_door_watch, on }
  privateDir(configDir)
  writeJson(handsFile, { ...old, actions, own: Array.isArray(old.own) ? old.own : [] })
}
// ------------------------------------------------------------------------------ keys for services
const keyActions = ["service_keys", "service_key_keep", "service_key_forget", "service_get"]
const setupKeys = async () => {
  const old = readJson(handsFile) ?? {}, actions = isObject(old.actions) ? old.actions : {}
  const allow = (on) => {
    for (const name of keyActions) actions[name] = { ...actions[name], on }
    privateDir(configDir)
    writeJson(handsFile, { ...old, actions, own: Array.isArray(old.own) ? old.own : [] })
  }
  await (await import("./keyring.js")).setup({ say, yes, allow, on: actions.service_get?.on === true })
}
const setupDoor = async (name) => (await import("./door.js")).setup({ say, answer, allow: allowDoor }, name)

const parts = { hands: setupHands, ears: setupEars, voice: setupVoice, ai: setupAi, typing: setupTyping, t3: setupT3, home: setupHome, door: setupDoor, keys: setupKeys, login: setupLogin }
export const main = async (args) => {
  if (args.length === 2 && args[0] === "ai" && args[1] === "first") return void await setupAi(true)
  // The name of the AI program may stand behind it: heme-companion setup door "Claude Code"
  if (args.length === 2 && args[0] === "door") return void await setupDoor(args[1])
  if (args.length > 1 || (args.length === 1 && !Object.hasOwn(parts, args[0]))) throw new Fail(`Use: heme-companion setup [${Object.keys(parts).join("|")}]`)
  if (args.length === 1) await parts[args[0]]()
  else {
    say("This sets up the computer side of Heme. Nothing changes and nothing is downloaded before you say yes.")
    for (const name of ["hands", "ears", "voice", "ai", "t3", "home", "keys", "door", "login"]) await parts[name]()
    say("\nWhat works now: heme-companion check")
  }
}
