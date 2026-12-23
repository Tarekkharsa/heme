// What waits for the person, one JSON record per line. Each source stands alone: one that fails says so on stderr and
// the others still count.
import { Fail, isObject, must, oneLine } from "./common.js"
import { settings } from "./settings.js"
import * as t3 from "./t3.js"

const most = 50
const kinds = ["question", "approval", "failed", "done"]
/** One record with every field, short enough for a card, whatever a source put in it. */
const card = (source, { id, kind, link, options, text, title }) => {
  if (id === undefined || !kinds.includes(kind)) return
  const safe = typeof link === "string" && /^(https?|t3code):\/\/[^\s\p{Cc}]{1,500}$/u.test(link) ? link : ""
  return {
    id: `${source}:${oneLine(id, 160)}`, kind, title: oneLine(title ?? "", 120), text: oneLine(text ?? "", 300),
    options: (Array.isArray(options) ? options : []).filter((one) => typeof one === "string").slice(0, 8).map((one) => oneLine(one, 100)), link: safe
  }
}
const plain = (text) => String(text ?? "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`#]+/g, "")

/** Threads that stand still until the person answers. */
const fromT3 = async () => {
  if (!t3.connected()) return []
  const { threads } = await t3.tool("t3_thread_list", { allProjects: true, settled: false, includeSubagents: false, limit: 100 }), found = []
  for (const thread of Array.isArray(threads) ? threads : []) {
    if (thread?.waitingForInput !== true || thread.snoozed === true || found.length >= most) continue
    const at = { threadId: thread.threadId }, base = { title: thread.title, link: t3.address(thread.link) }
    const { requestIds } = await t3.tool("t3_pending_request", { action: "list", ...at })
    const id = Array.isArray(requestIds) ? requestIds[0] : undefined
    // It waits and has no question, so it wants an approval. T3 Code gives those only on its own screen.
    if (id === undefined) { found.push({ ...base, id: `${thread.threadId}:${thread.latestRunId}`, kind: "approval", text: "It wants to do something that needs your OK in T3 Code." }); continue }
    const { questions } = await t3.tool("t3_pending_request", { action: "read", requestId: id, ...at }), [first] = Array.isArray(questions) ? questions : []
    found.push({ ...base, id, kind: "question", text: plain(first?.question ?? "It has a question."), options: questions?.length === 1 ? (first.options ?? []).map((one) => one?.label) : [] })
  }
  return found
}
/** Any program that prints the same lines. */
const fromProgram = async (argv) => (await must(argv, { seconds: 15, max: 256_000 })).split("\n").flatMap((line) => {
  try { const one = JSON.parse(line); return isObject(one) ? [one] : [] } catch { return [] }
})

export const main = async () => {
  const { needs } = settings()
  const sources = [...(needs.t3 ? [["t3", fromT3]] : []), ...needs.run.map((argv, i) => [`own${i + 1}`, () => fromProgram(argv)])]
  const all = await Promise.all(sources.map(async ([name, work]) => {
    try { return (await work()).map((one) => card(name, one)).filter(Boolean) } catch (error) {
      console.error(`${name}: ${error instanceof Fail ? `${error.message} ${oneLine(error.detail ?? "")}` : error.stack}`)
      return []
    }
  }))
  return all.flat().sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind)).slice(0, most).map((one) => JSON.stringify(one) + "\n").join("")
}
