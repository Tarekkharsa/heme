// The actions that are allowed and work on this desktop, one JSON record per line.
import { look } from "./desktop.js"
import { hands, missing, today } from "./hands.js"
import { recover } from "./keep.js"
import { endPasses, wakePasses } from "./agents.js"
import { wakePlans } from "./plans.js"

export const main = async () => {
  // Heme asks for this list again and again, so whatever a crash left behind does not stay for long.
  await recover().catch((error) => console.error(error.message))
  // A pass whose time is over ends here too, at the latest when Heme asks for this list again.
  await endPasses().catch((error) => console.error(error.message))
  wakePasses()
  wakePlans()
  const desk = look(), lines = []
  for (const action of hands((text) => console.error(text))) {
    // What is for the Heme on this computer alone is offered to no device.
    if (!action.on || action.hidden || await missing(action, desk) !== undefined) continue
    const { about, args, name, risk } = await today(action, desk)
    lines.push(JSON.stringify({ name, risk, about, args: args.map(({ about, max, name, only }) => ({ name, about: only === undefined ? about : `${about}. One of: ${only.join(", ")}`, max })) }) + "\n")
  }
  return lines.join("")
}
