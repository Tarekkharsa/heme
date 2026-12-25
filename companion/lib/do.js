// Does one action. It trusts nothing it is given: not the name, not the arguments, not that anybody checked them before.
import { clean, Fail, isObject, oneLine, readInput } from "./common.js"
import { look } from "./desktop.js"
import { hands, missing, readArgs, today } from "./hands.js"
import { codeMark } from "./hardware.js"
import { recover } from "./keep.js"
import { setWho, wakePlans } from "./plans.js"

export const main = async () => {
  let asked
  try { asked = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await readInput(64_000, 10))) } catch (error) {
    throw error instanceof Fail ? error : new Fail("The request is not valid JSON.")
  }
  if (!isObject(asked) || typeof asked.name !== "string") throw new Fail("The request names no action.")
  // "by" and "who" are written by Heme on this computer, outside the arguments a device can choose: who asked for a plan
  // at home, and which devices may still have plans done (companion/lib/plans.js).
  const strange = Object.keys(asked).find((key) => !["id", "name", "args", "by", "who"].includes(key))
  if (strange !== undefined) throw new Fail(`The request has a part this computer does not know: "${oneLine(strange, 40)}".`)
  if (!["string", "number"].includes(typeof asked.id) || !/^[\w.:-]{1,64}$/.test(String(asked.id))) throw new Fail("The request has no id.")
  if (asked.by !== undefined && (typeof asked.by !== "string" || !/^([0-9a-f]{16}|here)$/.test(asked.by))) throw new Fail("The request names a device in a way this computer does not know.")
  if (asked.who !== undefined && (typeof asked.who !== "string" || asked.who.length > 2000)) throw new Fail("The request names devices in a way this computer does not know.")
  const action = hands((text) => console.error(text)).find((one) => one.name === asked.name)
  if (action === undefined) throw new Fail(`This computer has no action called "${oneLine(asked.name, 40)}".`)
  // Before anything else can stop this: a device that lost its right must lose its plans too.
  if (asked.who !== undefined && action.name.startsWith("home_")) setWho(asked.who)
  if (!action.on) throw new Fail(`${action.name} is turned off on this computer.`)
  readArgs({ ...action, args: action.args.map((one) => ({ ...one, only: undefined })) }, asked.args)
  await recover().catch((error) => console.error(error.message))
  const desk = look(), lack = await missing(action, desk)
  if (lack !== undefined) throw new Fail(`${action.name} does not work here: ${lack.why}.${lack.fix ? ` To fix it: ${lack.fix}` : ""}`)
  const values = readArgs(await today(action, desk), asked.args)
  if (action.name.startsWith("home_")) wakePlans()
  const said = await action.run(values, { desk, settings: action.settings, by: asked.by, who: asked.who })
  // An answer for a widget is one line of JSON that Heme reads as text from outside, so it is neither cut nor cleaned.
  if (action.long) return said + "\n"
  const text = clean(said).trimEnd()
  // A device shows a result with this mark as a code to scan. A window's title or a program must not get one onto a screen.
  return (text.startsWith(codeMark) && !action.code ? `"${text}` : text) + "\n"
}
