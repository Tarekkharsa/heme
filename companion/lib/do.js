// Does one action. It trusts nothing it is given: not the name, not the arguments, not that anybody checked them before.
import { clean, Fail, isObject, oneLine, readInput } from "./common.js"
import { look } from "./desktop.js"
import { hands, missing, readArgs } from "./hands.js"

export const main = async () => {
  let asked
  try { asked = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await readInput(64_000, 10))) } catch (error) {
    throw error instanceof Fail ? error : new Fail("The request is not valid JSON.")
  }
  if (!isObject(asked) || typeof asked.name !== "string") throw new Fail("The request names no action.")
  const strange = Object.keys(asked).find((key) => !["id", "name", "args"].includes(key))
  if (strange !== undefined) throw new Fail(`The request has a part this computer does not know: "${oneLine(strange, 40)}".`)
  if (!["string", "number"].includes(typeof asked.id) || !/^[\w.:-]{1,64}$/.test(String(asked.id))) throw new Fail("The request has no id.")
  const action = hands((text) => console.error(text)).find((one) => one.name === asked.name)
  if (action === undefined) throw new Fail(`This computer has no action called "${oneLine(asked.name, 40)}".`)
  if (!action.on) throw new Fail(`${action.name} is turned off on this computer.`)
  const values = readArgs(action, asked.args), desk = look()
  const lack = await missing(action, desk)
  if (lack !== undefined) throw new Fail(`${action.name} does not work here: ${lack.why}.${lack.fix ? ` To fix it: ${lack.fix}` : ""}`)
  return clean(await action.run(values, { desk, settings: action.settings })).trimEnd() + "\n"
}
