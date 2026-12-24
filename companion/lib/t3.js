// T3 Code, through the way it offers to outside programs: a sign-in that the person approves on T3 Code's own page
// (OAuth with PKCE), then its tools over MCP. The key is Heme's own, ends after some weeks, and T3 Code can take it back.
import { createHash, randomBytes } from "node:crypto"
import { rmSync } from "node:fs"
import { createServer } from "node:http"
import { join } from "node:path"
import { dataDir, Fail, isObject, oneLine, privateDir, readJson, within, writeJson } from "./common.js"
import { settings } from "./settings.js"

const keyFile = join(dataDir, "t3-key.json")
const key = () => {
  const found = readJson(keyFile)
  return found !== undefined && typeof found.token === "string" && found.until > Date.now() ? found : undefined
}
export const connected = () => key() !== undefined

const send = async (url, options, seconds = 15) => {
  try {
    const answer = await fetch(url, { ...options, redirect: "error", signal: AbortSignal.timeout(seconds * 1000) })
    return { status: answer.status, id: answer.headers.get("mcp-session-id"), text: await answer.text() }
  } catch (error) {
    // Nobody listens there, so nothing can have arrived.
    if (error.cause?.code === "ECONNREFUSED") throw Object.assign(new Fail("T3 Code did not answer on this computer, so nothing was sent. Open it, then try again.", error.message), { never: true })
    throw new Fail("T3 Code did not answer on this computer. Open it, then try again.", error.message)
  }
}
const read = ({ status, text }) => {
  try {
    if (status < 400) return JSON.parse(text)
  } catch {}
  throw new Fail("T3 Code refused the sign-in.", `${status} ${text.slice(0, 300)}`)
}
const form = (values) => ({ method: "POST", body: new URLSearchParams(values) })

/**
 * Signs in. `show` gets the address of the page where the person approves. `work` asks for the right to start threads.
 * T3 Code sends the browser back to a port on this computer that is open only for this.
 */
export const connect = async (show, work) => {
  const { url } = settings().t3, secret = randomBytes(48).toString("base64url"), state = randomBytes(24).toString("base64url")
  let arrived
  const code = new Promise((resolve) => { arrived = resolve })
  const server = createServer((request, response) => {
    const at = new URL(request.url, "http://127.0.0.1")
    const ok = at.pathname === "/t3/back" && at.searchParams.get("state") === state
    response.writeHead(ok ? 200 : 404, { "content-type": "text/plain; charset=utf-8" }).end(ok ? "Heme is connected. You can close this page." : "Nothing here.")
    if (ok) arrived(at.searchParams.get("code"))
  })
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve))
  try {
    const back = `http://127.0.0.1:${server.address().port}/t3/back`
    const { client_id: client } = read(await send(`${url}/oauth/mcp/register`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_name: "Heme", redirect_uris: [back], grant_types: ["authorization_code"], response_types: ["code"], token_endpoint_auth_method: "none" })
    }))
    show(`${url}/oauth/mcp/authorize?${new URLSearchParams({
      response_type: "code", client_id: client, redirect_uri: back, state, resource: `${url}/mcp`,
      code_challenge: createHash("sha256").update(secret).digest("base64url"), code_challenge_method: "S256",
      scope: work ? "orchestration:read orchestration:operate" : "orchestration:read"
    })}`)
    const got = await within(code, 600, "Nobody approved Heme in T3 Code.")
    if (!got) throw new Fail("T3 Code did not approve Heme.")
    const token = read(await send(`${url}/oauth/mcp/token`, form({ grant_type: "authorization_code", code: got, redirect_uri: back, client_id: client, code_verifier: secret, resource: `${url}/mcp` })))
    if (typeof token.access_token !== "string" || !Number.isFinite(token.expires_in)) throw new Fail("T3 Code answered something strange.")
    await disconnect()
    privateDir(dataDir)
    writeJson(keyFile, { url, client, token: token.access_token, until: Date.now() + token.expires_in * 1000 })
  } finally {
    server.close()
    server.closeAllConnections()
  }
}
/** Gives the key back, so T3 Code keeps no sign-in that nobody uses. */
export const disconnect = async () => {
  const old = readJson(keyFile)
  if (old === undefined) return
  await send(`${old.url}/oauth/mcp/revoke`, form({ token: old.token, client_id: old.client })).catch(() => {})
  rmSync(keyFile, { force: true })
}

let session, serial = 0
const rpc = async (method, params) => {
  const now = key()
  if (now === undefined) throw new Fail("T3 Code is not connected. Run on the computer: heme-companion setup t3")
  const answer = await send(`${now.url}/mcp`, {
    method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: ++serial, method, params }),
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${now.token}`, ...(session ? { "mcp-session-id": session } : {}) }
  }, Number(process.env.HEME_T3_SECONDS) || 45)
  if (answer.status === 401) throw new Fail("T3 Code does not know Heme any more. Run on the computer: heme-companion setup t3")
  return answer
}
export const tool = async (name, args) => {
  if (session === undefined) {
    // Without a session the tool itself was never asked.
    const { id } = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "heme", version: "0.2" } }).catch((error) => { throw Object.assign(error, { never: true }) })
    if (!id) throw new Fail("T3 Code answered something strange.")
    session = id
  }
  const { text } = await rpc("tools/call", { name, arguments: args })
  let reply
  try { reply = JSON.parse(text.startsWith("{") ? text : text.split("\n").findLast((line) => line.startsWith("data:")).slice(5)) } catch { throw new Fail("T3 Code answered something strange.") }
  const { error, result } = reply
  if (error !== undefined) throw new Fail(`T3 Code: ${oneLine(error.message, 200)}`)
  if (result?.isError) {
    let words = result.content?.[0]?.text ?? ""
    try { words = JSON.parse(words).message ?? words } catch {}
    throw new Fail(`T3 Code: ${oneLine(words, 300)}`)
  }
  if (!isObject(result?.structuredContent)) throw new Fail("T3 Code answered something strange.")
  return result.structuredContent
}
/** The address that opens a thread in the T3 Code app. */
export const address = (link) => {
  const [, place, thread] = /(?:t3-thread:\/\/v2|https:\/\/app\.t3\.codes\/threads)\/([\w-]+)\/([\w%:.-]+)/.exec(link ?? "") ?? []
  try {
    return thread === undefined ? undefined : `t3code://threads/${place}/${encodeURIComponent(decodeURIComponent(thread))}`
  } catch {}
}
