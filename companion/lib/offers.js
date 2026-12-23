// The actions that are allowed and work on this desktop, one JSON record per line.
import { look } from "./desktop.js"
import { hands, missing } from "./hands.js"

export const main = async () => {
  const desk = look(), lines = []
  for (const action of hands((text) => console.error(text))) {
    if (!action.on || await missing(action, desk) !== undefined) continue
    const { about, args, name, risk } = action
    lines.push(JSON.stringify({ name, risk, about, args: args.map(({ about, max, name, only }) => ({ name, about: only === undefined ? about : `${about}. One of: ${only.join(", ")}`, max })) }) + "\n")
  }
  return lines.join("")
}
