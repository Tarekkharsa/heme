// Says honestly what works on this desktop, what does not, and the one command that would fix it.
import { existsSync } from "node:fs"
import { join } from "node:path"
import { handsFile, hexFile, kokoroDir, which } from "./common.js"
import { install, look } from "./desktop.js"
import { hands, missing } from "./hands.js"
import { recover } from "./keep.js"
import { alive } from "./link.js"
import { settings } from "./settings.js"
import { connected } from "./t3.js"
import * as house from "./home.js"
import { aiDir, engineFile } from "./think.js"

const line = (mark, name, text) => `  ${mark} ${name.padEnd(17)} ${text}\n`

export const main = async () => {
  await recover().catch((error) => console.error(error.message))
  const desk = look(), now = settings()
  let out = `This is ${desk.name}${desk.session === "wayland" ? " on Wayland" : desk.session === "x11" ? " on X11" : desk.session === "none" ? ", without a desktop session here" : ""}.\n`
  if (desk.mac) out += "Nobody has tested Heme's companion on a Mac yet. What follows is what should work.\n"

  out += "\nSpeech\n"
  const ears = {
    none: ["-", "not set up. To fix it: heme-companion setup ears"],
    hex: existsSync(hexFile) || now.ears.app ? ["✓", `Hex, model ${now.ears.model}${now.ears.app ? ", or the Hex app when it is open" : ""}`] : ["✗", "Hex is missing. To fix it: heme-companion setup ears"],
    command: which(now.ears.run?.[0] ?? "") ? ["✓", `your program ${now.ears.run?.[0]}`] : ["✗", `your program ${now.ears.run?.[0]} is not installed`]
  }[now.ears.kind]
  const espeak = which("espeak-ng") !== undefined
  const voice = {
    none: ["-", "turned off"],
    kokoro: existsSync(join(kokoroDir, "complete")) ? ["✓", "Kokoro"] : ["✗", "Kokoro is missing. To fix it: heme-companion setup voice"],
    command: which(now.voice.run?.[0] ?? "") ? ["✓", `your program ${now.voice.run?.[0]}`] : ["✗", `your program ${now.voice.run?.[0]} is not installed`],
    espeak: espeak ? ["✓", "espeak-ng, a simple voice. A better one: heme-companion setup voice"] : ["✗", `no voice. To fix it: heme-companion setup voice, or for a simple one: ${install("espeak-ng")}`]
  }[now.voice.kind]
  const ai = {
    none: ["-", "not set up. To fix it: heme-companion setup ai"],
    own: existsSync(engineFile) && existsSync(join(aiDir, now.think.model)) ? ["✓", "a small one that runs here"] : ["✗", "it is missing. To fix it: heme-companion setup ai"],
    command: which(now.think.run?.[0] ?? "") ? ["✓", `your program ${now.think.run?.[0]}`] : ["✗", `your program ${now.think.run?.[0]} is not installed`]
  }[now.think.kind]
  out += line(ears[0], "ears", ears[1]) + line(voice[0], "voice", voice[1])
  out += line(ai[0], "AI", ai[1]) + line(await alive() ? "✓" : "-", "models", await alive() ? "loaded and ready" : "not loaded. They load at the first use")

  out += "\nHands\n"
  if (!existsSync(handsFile)) out += "  Nothing is allowed yet. To choose: heme-companion setup hands\n"
  for (const action of hands((text) => { out += `  ! ${text}\n` })) {
    const lack = await missing(action, desk), fix = lack?.fix ? `. To fix it: ${lack.fix}` : ""
    out += lack !== undefined ? line("✗", action.name, `${action.on ? "allowed, but" : "off, and"} ${lack.why}${fix}`)
      : line(action.on ? "✓" : "-", action.name, action.on ? { look: "allowed", safe: "allowed", ask: "allowed, and asks each time" }[action.risk] : "off")
  }
  const typing = await desk.typing()
  if (typing.way) out += `  Keys are pressed with ${{ portal: "the desktop portal, which you allowed once", mac: "System Events" }[typing.way] ?? typing.way}.${typing.way === "ydotool" ? " It types letters by their place on a US keyboard." : ""}\n`

  out += "\nHome\n"
  const found = house.key()
  if (found === undefined) out += line("-", "Home Assistant", "not connected. To connect it: heme-companion setup home")
  else {
    try {
      const session = await house.connect(found, 10)
      try { out += line("✓", "Home Assistant", `${session.version} at ${found.address}: ${(await house.readHome(session)).things.length} things Heme may use`) } finally { session.close() }
    } catch (error) {
      out += line("✗", "Home Assistant", error.message)
    }
  }

  out += "\nWhat waits for you\n"
  out += line(connected() ? "✓" : "-", "T3 Code", connected() ? now.needs.t3 ? "connected" : "connected, but its questions are not shown" : "not connected. To connect it: heme-companion setup t3")
  for (const [program] of now.needs.run) out += line(which(program) ? "✓" : "✗", "your program", program)
  return out
}
