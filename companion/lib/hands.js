// hands.json: what the person at this computer allows.
import { Fail, handsFile, isObject, oneLine, readJson } from "./common.js"
import { builtIn, readOwn } from "./actions.js"

const levels = ["look", "safe", "ask"]

/** Every action with the person's settings applied: { ...action, on, risk, settings }. Without the file nothing is on. */
export const hands = (tell = () => {}) => {
  const file = readJson(handsFile)
  const chosen = isObject(file?.actions) ? file.actions : {}
  for (const name of Object.keys(chosen)) if (!builtIn.some((one) => one.name === name)) tell(`hands.json names "${oneLine(name, 40)}", which is not an action.`)
  const all = builtIn.map((action) => {
    const settings = isObject(chosen[action.name]) ? chosen[action.name] : {}
    let risk = action.risk
    if (settings.risk !== undefined) {
      const wanted = levels.indexOf(settings.risk)
      if (wanted >= levels.indexOf(action.lowest ?? action.risk)) risk = settings.risk
      else tell(`${action.name} stays at "${action.risk}": hands.json cannot make it "${oneLine(settings.risk, 20)}".`)
    }
    return { ...action, settings, risk, on: settings.on === true }
  })
  for (const entry of Array.isArray(file?.own) ? file.own : []) {
    if (entry?.on === false) continue
    try {
      const mine = readOwn(entry)
      if (all.some((one) => one.name === mine.name)) throw new Fail(`hands.json has two actions called "${mine.name}".`)
      all.push({ ...mine, settings: {} })
    } catch (error) {
      if (!(error instanceof Fail)) throw error
      tell(error.message)
    }
  }
  return all
}
/** Why this action cannot work on this desktop, or nothing when it can. */
export const missing = async (action, desk) => action.missing?.(desk, action.settings)

/** The action with what is true of this computer now: which values count, and what will happen. */
export const today = async (action, desk) => ({ ...action, ...await action.now?.(desk) })

/** Invisible characters: what the card shows would not be what happens. */
const hidden = /[\p{Cc}\p{Zl}\p{Zp}\p{Co}\u061c\u180e\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb\u{e0000}-\u{e007f}]/u
/** Checks the arguments of a request all over again. The device that asks may be wrong about anything. */
export const readArgs = (action, given) => {
  if (!isObject(given)) throw new Fail("The request has no list of arguments.")
  const values = {}
  for (const name of Object.keys(given)) if (!action.args.some((one) => one.name === name)) throw new Fail(`${action.name} has no argument called "${oneLine(name, 40)}".`)
  for (const { max, name, only } of action.args) {
    if (!Object.hasOwn(given, name)) throw new Fail(`${action.name} needs "${name}".`)
    const value = typeof given[name] === "number" && Number.isFinite(given[name]) ? String(given[name]) : given[name]
    if (typeof value !== "string" || !value.isWellFormed()) throw new Fail(`"${name}" must be text.`)
    if (value.trim() === "") throw new Fail(`"${name}" is empty.`)
    if (Buffer.byteLength(value) > max) throw new Fail(`"${name}" is too long. The limit is ${max}.`)
    if (hidden.test(value)) throw new Fail(`"${name}" has line breaks or invisible characters in it, so it is refused.`)
    if (only !== undefined && !only.includes(value)) throw new Fail(`"${name}" must be one of: ${only.join(", ")}.`)
    values[name] = value
  }
  return values
}
