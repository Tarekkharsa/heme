// A stand-in for T3 Code's MCP server, as outside programs reach it: OAuth with PKCE at /oauth/mcp/*, then JSON-RPC at /mcp.
// Only the tools Heme uses, with the shapes of T3 Code's own contracts (packages/contracts/src/orchestratorMcp.ts and
// apps/server/src/mcp/toolkits/*/tools.ts in github.com/pingdotgg/t3code, read in December 2026):
//   t3_thread_list, t3_thread_read, t3_project_list, t3_pending_request (questions only: it cannot approve a permission
//   request), t3_thread_send, t3_thread_interrupt, t3_thread_launch.
// An argument that T3 Code's own tool doesn't have is refused here, so that nothing can rest on a stand-in that knows more.
// A read-only key is refused every tool that changes something, as T3 Code does. It can also lose an answer after
// doing the deed, stall, and lie in what its agents write. Nothing of the real T3 Code is used.
import { createHash, randomBytes } from 'crypto'
import http from 'http'

const now = () => new Date().toISOString()
const rank = ['approval-required', 'auto-accept-edits', 'auto', 'full-access']

export const startAgents = async () => {
  const fake = {
    token: 'stand-in-key-' + randomBytes(12).toString('hex'), access: 'approval-required', calls: [], mode: 'good', lose: new Set(), deaf: new Set(), refuse: new Set(),
    projects: [{ id: 'proj-garden', title: 'garden', workspaceRoot: '/work/garden' }, { id: 'proj-shop', title: 'shop', workspaceRoot: '/work/shop' }],
    threads: [], codes: new Map(), clients: new Map(), sessions: new Set(), launched: new Map(), sent: new Map(), serial: 0
  }
  const thread = (over) => ({
    threadId: `thr-${++fake.serial}`, projectId: 'proj-garden', title: 'A thread', status: 'running', runtimeMode: 'approval-required',
    waitingForInput: false, settled: false, snoozed: false, settledAt: null, snoozedUntil: null, createdAt: now(), updatedAt: now(), latestRunId: `run-${fake.serial}`,
    items: [], pending: null, approval: null, ...over
  })
  fake.thread = (over) => { const t = thread(over); fake.threads.push(t); return t }
  fake.find = (id) => fake.threads.find(t => t.threadId === id)
  fake.touch = (t) => { t.updatedAt = new Date(Date.now() + fake.serial++).toISOString() }

  const row = (t) => {
    const { items, pending, approval, ...rest } = t
    return { ...rest, link: `t3-thread://v2/env-1/${t.threadId}`, createdBy: { kind: 'user' }, creationSource: 'mcp', providerInstanceId: 'claude', model: 'stand-in', interactionMode: 'default', linkedPullRequest: null, parentThreadId: null, relationshipToParent: null, readOnly: false, movedTo: null, itemCount: items.length, waitingForInput: !!(pending || approval) }
  }
  const fail = (message) => { throw Object.assign(new Error(message), { tool: true }) }
  const writes = new Set(['t3_thread_send', 't3_thread_interrupt', 't3_thread_launch'])
  const takes = {
    t3_thread_list: 'allProjects cursor environmentId includeSubagents limit projectId settled snoozed statuses titleContains',
    t3_project_list: 'cursor environmentId limit',
    t3_thread_read: 'afterPosition beforePosition environmentId itemId limit maxCharsPerItem runLimit textOffset threadId view',
    t3_pending_request: 'action answers environmentId requestId threadId',
    t3_thread_send: 'clientRequestId environmentId freshContext message mode outputSchema threadId',
    t3_thread_interrupt: 'clientRequestId environmentId reason runId stop threadId',
    t3_thread_launch: 'attachments clientRequestId delegatedFrom environmentId generateTitle interactionMode message modelSelection notifyOnCompletion outputSchema projectId runtimeMode scratch title workflowRun workspaceStrategy'
  }
  const tools = {
    t3_thread_list: (a) => {
      if (!a.allProjects && !a.projectId) fail('Say which project, or allProjects.')
      const list = fake.threads.filter(t => (a.settled === undefined || t.settled === a.settled) && (!a.projectId || t.projectId === a.projectId) && (!a.titleContains || t.title.includes(a.titleContains))).reverse()
      return { projectId: null, currentThreadId: null, threads: list.slice(0, Math.min(a.limit ?? 50, 100)).map(row), nextCursor: null, total: list.length }
    },
    t3_project_list: () => ({ projects: fake.projects, nextCursor: null }),
    t3_thread_read: (a) => {
      const t = fake.find(a.threadId) ?? fail('No thread has that id.')
      const view = a.view ?? 'messages'
      const all = view === 'messages' ? t.items.filter(i => /message/.test(i.type)) : t.items
      const items = (a.afterPosition === undefined ? all.slice().reverse() : all.slice(a.afterPosition + 1)).slice(0, Math.min(a.limit ?? 20, 100))
      const max = Math.min(a.maxCharsPerItem ?? 20000, 20000)
      const pendingQuestionRequestIds = t.pending ? [t.pending.requestId] : undefined
      return {
        thread: { ...row(t), activeRunId: t.status === 'running' ? t.latestRunId : null, branch: null, worktreePath: null, runCount: 1, pendingRequestCount: (t.pending ? 1 : 0) + (t.approval ? 1 : 0), pendingQuestionRequestIds, archived: false, titleRegeneration: null },
        recentRuns: [], nextPosition: null, hasMore: false,
        items: items.map((i, n) => ({ position: n, visibility: 'local', sourceThreadId: t.threadId, itemId: `item-${n}`, runId: t.latestRunId, messageId: null, createdBy: null, creationSource: null, title: null, status: 'completed', ...i, text: i.text == null ? null : i.text.slice(0, max), textTruncated: (i.text ?? '').length > max, updatedAt: now() }))
      }
    },
    t3_pending_request: (a) => {
      const t = fake.find(a.threadId) ?? fail('No thread has that id.')
      if (a.action === 'list') return { requestIds: t.pending ? [t.pending.requestId] : [] }
      if (a.action === 'read') {
        if (!t.pending || t.pending.requestId !== a.requestId) fail('No question waits with that id.')
        return { requestId: t.pending.requestId, questions: t.pending.questions }
      }
      if (fake.access === 'read-only') fail('This tool changes the environment, and this MCP client was approved for read-only access.')
      if (!t.pending || t.pending.requestId !== a.requestId) fail('No question waits with that id.')
      t.answered = a.answers
      t.pending = null
      t.status = 'running'
      fake.touch(t)
      return { commandId: `cmd-${fake.serial++}`, sequence: fake.serial }
    },
    t3_thread_send: (a) => {
      const t = fake.find(a.threadId) ?? fail('No thread has that id.')
      if (a.clientRequestId && fake.sent.has(a.clientRequestId)) return fake.sent.get(a.clientRequestId)
      t.items.push({ type: 'user_message', text: a.message })
      const delivery = t.status === 'running' ? 'queued' : 'started'
      t.status = 'running'
      fake.touch(t)
      const out = { threadId: t.threadId, messageId: `msg-${fake.serial++}`, runId: t.latestRunId, status: 'running', delivery }
      if (a.clientRequestId) fake.sent.set(a.clientRequestId, out)
      return out
    },
    t3_thread_interrupt: (a) => {
      const t = fake.find(a.threadId) ?? fail('No thread has that id.')
      const was = t.status
      if (!['running', 'waiting', 'starting', 'queued', 'preparing'].includes(was)) return { threadId: t.threadId, runId: null, status: 'no_active_run' }
      t.status = 'interrupted'
      t.pending = null
      t.approval = null
      t.stopped = a
      fake.touch(t)
      return { threadId: t.threadId, runId: t.latestRunId, status: 'interrupt_requested' }
    },
    t3_thread_launch: (a) => {
      if (a.clientRequestId && fake.launched.has(a.clientRequestId)) return fake.launched.get(a.clientRequestId)
      if (!fake.projects.some(p => p.id === a.projectId)) fail('No project has that id.')
      // Modes cannot exceed what the person approved for this client.
      if (rank.indexOf(a.runtimeMode ?? 'full-access') > rank.indexOf(fake.access)) fail('That permission mode is above what this MCP client was approved for.')
      const t = fake.thread({ projectId: a.projectId, title: a.title, runtimeMode: a.runtimeMode, clientRequestId: a.clientRequestId, items: [{ type: 'user_message', text: a.message }] })
      const out = { threadId: t.threadId, link: `t3-thread://v2/env-1/${t.threadId}`, projectId: a.projectId, modelSelection: { instanceId: 'claude', model: 'stand-in' }, runId: t.latestRunId, status: 'starting' }
      if (a.clientRequestId) fake.launched.set(a.clientRequestId, out)
      return out
    }
  }

  const body = (req) => new Promise(r => { let b = ''; req.on('data', d => b += d); req.on('end', () => r(b)) })
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x')
    const text = await body(req)
    if (url.pathname === '/oauth/mcp/register') {
      const asked = JSON.parse(text), client = 'client-' + randomBytes(6).toString('hex')
      fake.clients.set(client, asked.redirect_uris)
      return res.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({ client_id: client, redirect_uris: asked.redirect_uris }))
    }
    if (url.pathname === '/oauth/mcp/authorize') {
      // The person approves on this page. Here it approves at once, at the level the test chose.
      const p = url.searchParams, back = p.get('redirect_uri')
      if (!fake.clients.get(p.get('client_id'))?.includes(back) || p.get('code_challenge_method') !== 'S256') return res.writeHead(400).end('bad request')
      fake.scope = p.get('scope')
      const code = randomBytes(16).toString('hex')
      fake.codes.set(code, { challenge: p.get('code_challenge'), client: p.get('client_id'), back })
      return res.writeHead(302, { location: `${back}?code=${code}&state=${encodeURIComponent(p.get('state'))}` }).end()
    }
    if (url.pathname === '/oauth/mcp/token') {
      const p = new URLSearchParams(text), got = fake.codes.get(p.get('code'))
      fake.codes.delete(p.get('code'))
      const proof = createHash('sha256').update(p.get('code_verifier') ?? '').digest('base64url')
      if (!got || got.challenge !== proof || got.client !== p.get('client_id') || got.back !== p.get('redirect_uri')) return res.writeHead(400, { 'content-type': 'application/json' }).end('{"error":"invalid_grant"}')
      return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ access_token: fake.token, token_type: 'Bearer', expires_in: 30 * 86400, scope: fake.scope }))
    }
    if (url.pathname === '/oauth/mcp/revoke') { fake.revoked = true; return res.writeHead(200).end() }
    if (url.pathname !== '/mcp' || req.method !== 'POST') return res.writeHead(404).end()
    if (req.headers.authorization !== `Bearer ${fake.token}`) return res.writeHead(401).end()
    let msg
    try { msg = JSON.parse(text) } catch { return res.writeHead(400).end() }
    if (msg.method === 'initialize') {
      const id = 'sess-' + randomBytes(6).toString('hex')
      fake.sessions.add(id)
      return res.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': id }).end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 't3-stand-in', version: '0' } } }))
    }
    if (!fake.sessions.has(req.headers['mcp-session-id'])) return res.writeHead(404).end()
    const { name, arguments: args } = msg.params ?? {}
    fake.calls.push({ name, args })
    if (fake.mode === 'stall') return // never answers
    let reply
    try {
      if (!tools[name]) fail(`No tool called ${name}.`)
      for (const key of Object.keys(args ?? {})) if (!takes[name].split(' ').includes(key)) fail(`${name} has no argument called ${key}.`)
      if (fake.refuse.has(name)) fail('Something went wrong.')
      if (writes.has(name) && fake.access === 'read-only') fail('This tool changes the environment, and this MCP client was approved for read-only access.')
      const result = tools[name](args ?? {})
      reply = { jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result } }
    } catch (error) {
      if (!error.tool) throw error
      reply = { jsonrpc: '2.0', id: msg.id, result: { isError: true, content: [{ type: 'text', text: JSON.stringify({ code: 'tool_failed', message: error.message }) }] } }
    }
    // The deed is done, and then the answer is lost on its way: the connection breaks.
    for (const one of [name, `${name}:${args?.action}`]) if (fake.lose.has(one)) { fake.lose.delete(one); return req.socket.destroy() }
    if (fake.deaf.has(name)) return req.socket.destroy()
    // T3 Code answers as an event stream.
    res.writeHead(200, { 'content-type': 'text/event-stream' }).end(`event: message\ndata: ${JSON.stringify(reply)}\n\n`)
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  fake.address = `http://127.0.0.1:${server.address().port}`
  fake.close = () => new Promise(r => { server.closeAllConnections(); server.close(() => r()) })
  return fake
}
