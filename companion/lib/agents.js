// Agents that work on this computer, seen and steered from every device of the circle. One kind so far: T3 Code's
// threads, through the tools its MCP server offers to outside programs (docs/AGENTS-IN-HAND.md lists them, with where
// that was read). Another kind is one more entry in `kinds` with the same five functions.
//
// Everything an agent wrote is somebody else's text. It is cleaned, cut and only ever shown; it never chooses an action,
// and an answer counts only for the exact question it was given to: its id and a hash of every word of it.
//
// A pass says what an agent that Heme started may do, and until when. This computer keeps it and ends it: when its time is
// over, or when somebody raised the agent's mode behind it, the agent is stopped, whoever looks or not.
import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { join } from "node:path"
import { dataDir, Fail, isObject, oneLine, privateDir, program, readJson, sleep, writeJson } from "./common.js"
import * as t3 from "./t3.js"

const passFile = join(dataDir, "agent-passes.json")
/** How long one answer may be: an answer of `do` is about 8,000 bytes. */
const room = 7400
/** A question longer than this can't be shown whole on a watch with scrolling, so Heme offers no answer to it. */
const longest = 1200

// ------------------------------------------------------------------------------------- foreign text
/** Text an agent wrote, fit for one field of a line: no breaks, separators, marks that turn or hide writing; at most `bytes`. */
export const plain = (value, bytes) => {
  let text = oneLine(String(value ?? ""), 4000).replace(/[\t|¦\p{Cf}\p{Co}\u061c\u180e]/gu, " ").replace(/\s+/g, " ").trim()
  while (Buffer.byteLength(text) > bytes) text = [...text].slice(0, -1).join("")
  return text
}
/** The same, and whether it had to be cut: what was cut is said, never hidden. */
const whole = (value, bytes) => {
  const all = plain(value, 100_000), cut = plain(all, bytes)
  return { text: cut, cut: cut.length < all.length }
}
const idOf = (value) => typeof value === "string" && /^[A-Za-z0-9_.:-]{1,100}$/.test(value) ? value : undefined
/** What binds an answer to one question: its id, its header, its words and its choices with what each means, every byte of them. */
export const hashOf = (requestId, q) => createHash("sha256").update(JSON.stringify([requestId, q?.header ?? "", q?.question ?? "", (q?.options ?? []).map((one) => [one?.label ?? "", one?.description ?? ""]), q?.multiSelect === true])).digest("hex").slice(0, 16)

/** A question as a device shows it. `cut` when anything a person needs for the answer would be missing: then Heme offers none. */
const shownAs = (questions) => {
  const [q] = questions, options = Array.isArray(q?.options) ? q.options : []
  const means = options.filter((one) => plain(one?.description, 400) !== "").map((one) => ` “${plain(one.label, 100)}”: ${plain(one.description, 100_000)}`)
  const text = whole([q?.question ?? "", ...means].join(" "), longest), labels = options.map((one) => whole(one?.label, 60)), choices = labels.map((one) => one.text)
  const odd = questions.length !== 1 || q?.multiSelect === true || options.length === 0 || options.length > 6 || labels.some((one) => one.cut || one.text === "") || new Set(choices).size < choices.length
  return { text: text.text, cut: text.cut || odd, choices }
}

// ------------------------------------------------------------------------------------- passes
const modes = { asks: "approval-required", edits: "auto-accept-edits" }
const rank = ["approval-required", "auto-accept-edits", "auto", "full-access"]
const readPasses = () => {
  const found = readJson(passFile)
  return Array.isArray(found?.passes) ? found.passes.filter(isObject) : []
}
const keepPasses = (passes) => {
  privateDir(dataDir)
  // A year of starts stays small: ended passes older than a day go.
  const day = Date.now() - 86_400_000
  writeJson(passFile, { passes: passes.filter((one) => one.ended === undefined || one.until > day).slice(-200) })
}
const passOf = (passes, agent) => passes.findLast((one) => one.agent === agent)

/** Changes one pass in the file as it is now: this process and the one that ends passes both write it. */
const changePass = (ticket, change) => {
  const passes = readPasses(), one = passes.find((x) => x.ticket === ticket)
  if (one === undefined) return
  Object.assign(one, change)
  keepPasses(passes)
}
/** Why a pass no longer holds, or undefined. Its time counts by itself, whether or not the agent could be stopped yet. */
const overBy = (pass) => pass.ended ?? (Date.now() >= pass.until ? "time" : undefined)

/**
 * Ends what is over: the time of a pass, or a mode raised above it. Returns the passes as they are now. A pass has ended only
 * when T3 Code has taken the stop: while T3 Code is away, or its key is, the next round tries again, for a day.
 */
export const endPasses = async (threads) => {
  for (const pass of readPasses()) {
    const now = Date.now()
    if (pass.ended !== undefined) continue
    // Started, but the answer was lost: the ticket finds the thread.
    if (pass.agent === undefined && t3.connected()) {
      const { threads: found } = await t3.tool("t3_thread_list", { allProjects: true, clientRequestId: `heme-${pass.ticket}`, limit: 5 }).catch(() => ({}))
      const one = Array.isArray(found) ? found.find((x) => idOf(x?.threadId)) : undefined
      if (one !== undefined) { pass.agent = `t3:${one.threadId}`; changePass(pass.ticket, { agent: pass.agent }) }
      // T3 Code was asked and has none of that ticket: it never started.
      else if (Array.isArray(found) && now > pass.until) { changePass(pass.ticket, { ended: "time" }); continue }
    }
    const seen = pass.agent === undefined ? undefined : threads?.find((one) => `t3:${one.threadId}` === pass.agent)
    const raised = seen !== undefined && rank.indexOf(seen.runtimeMode) > rank.indexOf(modes[pass.may])
    const moved = seen !== undefined && seen.projectId !== undefined && seen.projectId !== pass.project
    if (now < pass.until && !raised && !moved) continue
    const why = raised ? "mode" : moved ? "place" : "time"
    try {
      if (pass.agent === undefined) throw new Fail("The agent of this pass could not be looked up.")
      await kinds.t3.stop(pass.agent.slice(3), "Heme: its pass ended")
    } catch (error) {
      console.error(error.message)
      if (now < pass.until + 86_400_000) continue
    }
    changePass(pass.ticket, { ended: why })
  }
  return readPasses()
}

/** A small process of its own ends passes in time, also when no device looks. One is enough; a second finds nothing to do. */
const watchPasses = () => {
  try { spawn(process.execPath, [program, "passes"], { detached: true, stdio: "ignore", env: process.env }).unref() } catch {}
}
export const passesMain = async () => {
  for (;;) {
    const open = readPasses().filter((one) => one.ended === undefined)
    if (open.length === 0) return ""
    const next = Math.min(...open.map((one) => one.until)) - Date.now()
    // One that is over and still open could not be stopped: again in half a minute.
    await sleep(next < 0 ? 30_000 : Math.max(1000, Math.min(next + 500, 600_000)))
    const { threads } = await kinds.t3.threads().catch(() => ({ threads: undefined }))
    await endPasses(threads).catch((error) => console.error(error.message))
  }
}

// ------------------------------------------------------------------------------------- T3 Code
const states = { running: "working", starting: "working", preparing: "working", queued: "working", waiting: "waits", completed: "done", failed: "failed", interrupted: "stopped", cancelled: "stopped", rolled_back: "stopped", idle: "idle" }
/** One retry with the same request id: T3 Code then knows it is the same, and does it once. */
const once = async (name, args) => {
  try { return await t3.tool(name, args) } catch (error) {
    if (!/did not answer/.test(error.message)) throw error
    await sleep(500)
    try { return await t3.tool(name, args) } catch (again) {
      if (/did not answer/.test(again.message)) throw new Fail("No answer came from T3 Code. It may have arrived all the same: look again before you send it once more.")
      throw again
    }
  }
}
const kinds = {
  t3: {
    threads: async () => t3.tool("t3_thread_list", { allProjects: true, settled: false, includeSubagents: false, limit: 30 }),
    projects: async () => (await t3.tool("t3_project_list", { limit: 100 })).projects ?? [],
    /** The last words of a thread: the newest message. */
    last: async (threadId) => {
      const { items } = await t3.tool("t3_thread_read", { threadId, view: "messages", limit: 1, maxCharsPerItem: 400 })
      return Array.isArray(items) && items[0] ? items[0].text ?? "" : ""
    },
    /** What it waits for: one question it asks, or something it wants to do that only T3 Code's own screen can allow. */
    waiting: async (threadId) => {
      const { requestIds } = await t3.tool("t3_pending_request", { action: "list", threadId })
      const requestId = Array.isArray(requestIds) ? requestIds.find(idOf) : undefined
      if (requestId !== undefined) {
        const { questions } = await t3.tool("t3_pending_request", { action: "read", threadId, requestId })
        return { requestId, questions: Array.isArray(questions) ? questions : [] }
      }
      // Approvals are not listed for outside programs: the newest item that waits says what it wants to do.
      const { items } = await t3.tool("t3_thread_read", { threadId, view: "activity", limit: 20, maxCharsPerItem: 4000 })
      const item = (Array.isArray(items) ? items : []).find((one) => one?.status === "waiting" || one?.status === "pending")
      return { approval: item === undefined ? { kind: "other", what: "" } : { kind: /command/.test(item.type ?? "") ? "command" : /file/.test(item.type ?? "") ? "file" : "other", what: item.commandInput ?? item.text ?? item.title ?? "", cut: item.textTruncated === true } }
    },
    read: async (threadId) => t3.tool("t3_thread_read", { threadId, view: "messages", limit: 12, maxCharsPerItem: 1500 }),
    answer: async (threadId, requestId, answers) => once("t3_pending_request", { action: "respond", threadId, requestId, answers }),
    send: async (threadId, message, ticket) => once("t3_thread_send", { threadId, message, mode: "auto", clientRequestId: `heme-${ticket}` }),
    stop: async (threadId, reason) => once("t3_thread_interrupt", { threadId, stop: true, reason }),
    start: async (args) => once("t3_thread_launch", args)
  }
}

// ------------------------------------------------------------------------------------- the list
const fingerprint = (threads) => (Array.isArray(threads) ? threads : []).map((one) => `${one.threadId}:${one.status}:${one.waitingForInput}:${one.updatedAt}`).join(",")

/**
 * The list a device gets, a line for each agent and what it asks, "¦" between the parts:
 *   agents 1¦SECONDS¦KINDS
 *   agent¦ID¦STATE¦PROJECT-ID¦PROJECT¦TITLE¦LAST WORDS¦MODE¦PASS-UNTIL¦PASS-MAY¦PASS-ENDED
 *   ask¦ID¦REQUEST¦HASH¦CUT¦HEADER¦QUESTION¦CHOICE|CHOICE
 *   okay¦ID¦KIND¦CUT¦WHAT IT WANTS TO DO
 *   project¦ID¦TITLE
 *   more¦N
 * Waiting first, then working, then the rest. What doesn't fit is counted, never cut in the middle of a line.
 */
export const listed = async (got) => {
  const now = Date.now(), threads = (Array.isArray(got?.threads) ? got.threads : []).filter((one) => idOf(one?.threadId))
  const passes = await endPasses(threads)
  const order = (one) => one.waitingForInput === true ? 0 : states[one.status] === "working" ? 1 : 2
  threads.sort((a, b) => order(a) - order(b) || String(b.updatedAt).localeCompare(String(a.updatedAt)))
  const projects = await kinds.t3.projects().catch(() => [])
  const titleOf = (id) => plain(projects.find((one) => one?.id === id)?.title ?? "", 48)
  const lines = [`agents 1¦${Math.floor(now / 1000)}¦t3`]
  let size = Buffer.byteLength(lines[0]) + 1, shown = 0
  const add = (line) => {
    if (size + Buffer.byteLength(line) + 1 > room) return false
    lines.push(line)
    size += Buffer.byteLength(line) + 1
    return true
  }
  for (const project of projects.slice(0, 12)) if (idOf(project?.id)) add(`project¦${project.id}¦${plain(project.title, 48)}`)
  for (const one of threads) {
    if (shown >= 12) break
    const id = `t3:${one.threadId}`, pass = passOf(passes, id)
    const state = one.waitingForInput === true ? "waits" : states[one.status] ?? "idle"
    const last = shown < 8 ? await kinds.t3.last(one.threadId).catch(() => "") : ""
    const passPart = pass === undefined ? "0¦¦" : `${Math.floor(pass.until / 1000)}¦${pass.may}¦${overBy(pass) ?? ""}`
    const lineOf = (words) => ["agent", id, state, idOf(one.projectId) ?? "", titleOf(one.projectId), plain(one.title, 80), words, plain(one.runtimeMode, 20), passPart].join("¦")
    let extra = []
    if (state === "waits") {
      const wait = await kinds.t3.waiting(one.threadId).catch(() => undefined)
      if (wait?.requestId !== undefined) {
        // Heme answers one question at a time; more at once are answered in T3 Code.
        const [q] = wait.questions, shown = shownAs(wait.questions)
        extra = [["ask", id, wait.requestId, hashOf(wait.requestId, q), shown.cut ? "1" : "0", plain(q?.header, 60), shown.text, shown.choices.slice(0, 6).join("|")].join("¦")]
      } else if (wait?.approval !== undefined) {
        const what = whole(wait.approval.what, 2000)
        extra = [["okay", id, wait.approval.kind, what.cut || wait.approval.cut ? "1" : "0", what.text].join("¦")]
      }
    }
    if (!add(lineOf(plain(last, 160)))) break
    for (const line of extra) add(line)
    shown++
  }
  if (shown < threads.length) lines.push(`more¦${threads.length - shown}`)
  return lines.join("\n")
}

/** One thread's last messages, oldest first: `said¦WHO¦TEXT`, after a line that names it. */
const readOne = async (agent) => {
  const { thread, items } = await kinds.t3.read(agent.slice(3))
  const lines = [`agent read¦${agent}¦${plain(thread?.title, 80)}¦${states[thread?.status] ?? "idle"}`]
  let size = Buffer.byteLength(lines[0])
  const said = (Array.isArray(items) ? items : []).filter((one) => typeof one?.text === "string" && one.text.trim() !== "").slice(0, 12).reverse()
  const out = []
  // The newest count most: from the end, while they fit.
  for (let i = said.length - 1; i >= 0; i--) {
    const one = said[i], who = /user/.test(one.type ?? "") || one.createdBy?.kind === "user" ? "you" : "agent"
    const line = `said¦${who}¦${plain(one.text, 1500)}${one.textTruncated ? " …" : ""}`
    if (size + Buffer.byteLength(line) + 1 > room) break
    out.unshift(line)
    size += Buffer.byteLength(line) + 1
  }
  return [...lines, ...out].join("\n")
}

// ------------------------------------------------------------------------------------- deeds
const agentOf = (value) => {
  const id = typeof value === "string" && value.startsWith("t3:") ? idOf(value.slice(3)) : undefined
  if (id === undefined) throw new Fail("Heme knows no agent of that name.")
  return id
}
const ticketOf = (value) => {
  if (!/^[A-Za-z0-9-]{8,40}$/.test(value)) throw new Fail("The request has no ticket.")
  return value
}
const notSet = () => t3.connected() ? undefined : { why: "T3 Code is not connected", fix: "heme-companion setup t3" }
const arg = (name, about, max) => ({ name, about, max })
const noPass = (agent) => {
  const pass = passOf(readPasses(), agent), why = pass === undefined ? undefined : overBy(pass)
  if (why !== undefined) throw new Fail(`Its pass has ended${why === "mode" ? ", because its mode was raised" : why === "place" ? ", because it moved to another project" : ""}. Start it again with a new pass.`)
}

const answer = async ({ agent, question, asked, choice }) => {
  const threadId = agentOf(agent)
  noPass(agent)
  const wait = await kinds.t3.waiting(threadId)
  // The question as it is now, not as the device saw it: another one, or other words, is asked again.
  if (wait.requestId !== question) throw new Fail("It asks something else now. Nothing was sent: look again.")
  const [q] = wait.questions
  if (wait.questions.length !== 1 || hashOf(question, q) !== asked) throw new Fail("The question changed meanwhile. Nothing was sent: look again.")
  const shown = shownAs(wait.questions), at = shown.choices.indexOf(choice)
  if (shown.cut) throw new Fail("This question can't be shown whole, or it wants more than one choice, so Heme doesn't answer it. Answer it in T3 Code.")
  // Words of one's own are telling an agent something, which asks first: `agent_send`.
  if (at < 0) throw new Fail(`That is not one of its answers. It offers: ${shown.choices.join(", ")}.`)
  await kinds.t3.answer(threadId, question, { [q.id]: q.options[at].label })
  return `Answered: ${choice}`
}

const start = async ({ project, called, task, hours, may, ticket }) => {
  ticketOf(ticket)
  const projects = await kinds.t3.projects(), found = projects.find((one) => one?.id === project)
  if (found === undefined) throw new Fail("T3 Code has no such project any more. Look again.")
  if (plain(found.title, 48) !== called) throw new Fail(`That project is called “${plain(found.title, 48)}” now. Nothing was started: look again first.`)
  const h = Number(hours)
  if (!/^[1-8]$/.test(hours)) throw new Fail("A pass lasts from 1 to 8 hours.")
  if (!Object.hasOwn(modes, may)) throw new Fail("A pass either asks before everything, or lets it change files by itself.")
  const passes = readPasses()
  if (passes.some((one) => one.ticket === ticket)) throw new Fail("That was started already. Look again.")
  // The pass comes first: if the answer is lost, the ticket still finds the agent, and its time still ends it.
  const pass = { ticket, project, called, may, until: Date.now() + h * 3_600_000, started: Date.now(), title: plain(task, 60) }
  keepPasses([...passes, pass])
  const title = task.split(/\s+/).slice(0, 6).join(" ").slice(0, 60)
  let sent
  try { sent = await kinds.t3.start({ projectId: project, title, message: task, runtimeMode: modes[may], clientRequestId: `heme-${ticket}` }) } catch (error) {
    // Refused: nothing started, so no pass. Lost: it may have started, and the pass waits for it.
    if (!/may have arrived/.test(error.message)) keepPasses(readPasses().filter((one) => one.ticket !== ticket))
    else watchPasses()
    throw error
  }
  if (idOf(sent?.threadId)) changePass(ticket, { agent: `t3:${sent.threadId}` })
  watchPasses()
  return `Started “${title}” in ${plain(found.title, 48)}, for ${h} ${h === 1 ? "hour" : "hours"}.`
}

export const actions = [
  {
    name: "agents_look", risk: "look", on: false, args: [], about: "What the agents on this computer do: which work, which wait for you and what they ask",
    why: "Only reads. Titles and questions are your work: they go only to devices you allowed.",
    missing: notSet, setup: "t3",
    run: async () => listed(await kinds.t3.threads())
  },
  {
    name: "agents_watch", risk: "look", on: false, args: [], about: "The same list as agents_look, as soon as an agent changes, or after 25 seconds",
    why: "Only reads, like agents_look. A device that shows the agents keeps one of these open.",
    missing: notSet, setup: "t3",
    run: async () => {
      const first = await kinds.t3.threads(), was = fingerprint(first.threads), end = Date.now() + 25_000
      const passEnd = Math.min(...readPasses().filter((one) => one.ended === undefined).map((one) => one.until), Infinity)
      while (Date.now() < Math.min(end, passEnd)) {
        await sleep(Math.min(3000, Math.max(200, Math.min(end, passEnd) - Date.now())))
        const now = await kinds.t3.threads()
        if (fingerprint(now.threads) !== was) return listed(now)
      }
      return listed(await kinds.t3.threads())
    }
  },
  {
    name: "agent_read", risk: "look", on: false, args: [arg("agent", "Which agent, as agents_look names it", 104)], about: "What one agent said last",
    why: "Only reads.",
    missing: notSet, setup: "t3",
    run: async ({ agent }) => { agentOf(agent); return readOne(agent) }
  },
  {
    name: "agent_answer", risk: "safe", on: false,
    args: [arg("agent", "Which agent", 104), arg("question", "The id of its question", 100), arg("asked", "The hash of the question as it was shown", 16), arg("choice", "The answer, one of its choices", 200)],
    about: "Answer the question an agent asks, exactly the one that was shown",
    why: "The agent asked for this answer. It counts only for the question that was shown, word for word.",
    missing: notSet, setup: "t3",
    run: answer
  },
  {
    name: "agent_stop", risk: "safe", on: false, args: [arg("agent", "Which agent", 104)], about: "Stop an agent, and end its pass",
    why: "Stopping loses nothing that is done, and it can be told to go on later.",
    missing: notSet, setup: "t3",
    run: async ({ agent }) => {
      const threadId = agentOf(agent), pass = passOf(readPasses(), agent)
      const { status } = await kinds.t3.stop(threadId, "Stopped from a device of Heme")
      if (pass !== undefined && pass.ended === undefined) changePass(pass.ticket, { ended: "stopped" })
      return status === "no_active_run" ? "It wasn't working. Its pass has ended." : "Stopped."
    }
  },
  {
    name: "agent_send", risk: "ask", on: false, args: [arg("agent", "Which agent", 104), arg("words", "What to tell it, in one line", 2000), arg("ticket", "A number made for this message", 40)],
    about: "Tell an agent something more",
    why: "The agent acts on what it is told, and that can cost money.",
    missing: notSet, setup: "t3",
    run: async ({ agent, words, ticket }) => {
      const threadId = agentOf(agent)
      noPass(agent)
      const { delivery } = await kinds.t3.send(threadId, words, ticketOf(ticket))
      return delivery === "queued" ? "Sent. It reads it when it is done with what it does now." : "Sent."
    }
  },
  {
    name: "agent_start", risk: "ask", on: false,
    args: [arg("project", "The project's id, as agents_look names it", 100), arg("called", "Its name, as agents_look shows it", 48), arg("task", "The whole task, in one line", 4000), arg("hours", "How long its pass lasts, 1 to 8", 1), arg("may", "asks: it asks before commands and changes; edits: it changes files by itself and asks before commands", 5), arg("ticket", "A number made for this start", 40)],
    about: "Start an agent on a task, with a pass that says what it may do and ends by itself",
    why: "An agent works on your code and costs money.",
    missing: notSet, setup: "t3",
    run: start
  }
]
