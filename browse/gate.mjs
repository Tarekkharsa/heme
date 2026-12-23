// The only way out for the lent browser: a proxy that looks at every address itself, after the name was
// resolved, and connects to exactly what it looked at. So a redirect, a picture inside a page or a name
// that changes its mind can't reach the home network either.
import { BlockList, connect, isIP, isIPv6 } from 'node:net';
import { lookup } from 'node:dns/promises';
import http from 'node:http';
import { networkInterfaces } from 'node:os';
import { allowed } from './own.mjs';

const closed = new BlockList(), open6 = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) closed.addSubnet(net, bits);
// Of the newer addresses only the public part is open, and of that not what carries an old address inside.
open6.addSubnet('2000::', 3, 'ipv6');
for (const [net, bits] of [['2001::', 32], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) closed.addSubnet(net, bits, 'ipv6');

/// What this computer shares a cable or a wireless with: with the newer addresses a printer has a public one too.
function nearby() {
  const near = new BlockList();
  for (const all of Object.values(networkInterfaces())) for (const a of all ?? []) {
    const [net, bits] = (a.cidr ?? '').split('/');
    if (net) near.addSubnet(net, Number(bits), a.family === 'IPv6' ? 'ipv6' : 'ipv4');
  }
  return near;
}
/// Whether an address is on the open internet, as seen from here.
export function isPublic(ip, near = nearby()) {
  if (isIPv6(ip)) return open6.check(ip, 'ipv6') && !closed.check(ip, 'ipv6') && !near.check(ip, 'ipv6');
  return isIP(ip) === 4 && !closed.check(ip) && !near.check(ip);
}

const HOPS = ['connection', 'proxy-connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade'];
const MOST = 128, ONE = 200_000_000, PATIENCE = 60_000;

/// Starts the gate. `refused` remembers for a moment which hosts it didn't let through, and why.
export async function startGate() {
  const refused = new Map();
  let lines = 0;
  async function way(host, port) {
    const name = host.replace(/^\[|\]$/g, '').toLowerCase();
    const no = why => { if (refused.size > 200) refused.clear(); refused.set(name, { why, at: Date.now() }); throw new Error(why); };
    if (!(port > 0 && port < 65536)) no('That address has no such door.');
    let ips;
    try { ips = isIP(name) ? [name] : (await lookup(name, { all: true })).map(a => a.address); } catch { no('There is no site by that name.'); }
    const list = allowed();
    if (list.includes(host.toLowerCase()) || list.includes(`${host.toLowerCase()}:${port}`)) return ips[0];
    const near = nearby();
    // One closed address among several is enough: which of them gets used isn't left to luck.
    if (!ips.length || !ips.every(ip => isPublic(ip, near))) no('That address is inside the home network, and this browser isn’t let in there.');
    return ips[0];
  }
  const count = socket => { lines++; socket.once('close', () => lines--); };
  // Counts what comes back, so that one endless answer ends.
  const cap = (from, end) => { let n = 0; from.on('data', d => { if ((n += d.length) > ONE) end(); }); };

  const server = http.createServer({ maxHeaderSize: 65536 }, async (ask, answer) => {
    const no = (code = 403) => { if (!answer.headersSent) answer.writeHead(code, { 'content-type': 'text/plain', 'cache-control': 'no-store' }); answer.end(); };
    try {
      const to = new URL(ask.url);
      if (to.protocol !== 'http:') return no();
      const port = Number(to.port || 80), ip = await way(to.hostname, port);
      const headers = { ...ask.headers, host: to.host };
      for (const h of HOPS) delete headers[h];
      const out = http.request({ host: ip, port, method: ask.method, path: to.pathname + to.search, headers, agent: false, timeout: PATIENCE });
      out.on('response', back => {
        const h = { ...back.headers };
        for (const x of HOPS) delete h[x];
        answer.writeHead(back.statusCode, h);
        cap(back, () => out.destroy());
        back.on('error', () => answer.destroy()).on('aborted', () => answer.destroy());
        back.pipe(answer);
      });
      out.on('timeout', () => out.destroy()).on('error', () => no(502));
      answer.on('close', () => out.destroy());
      ask.pipe(out);
    } catch { no(); }
  });
  server.on('connect', async (ask, socket, head) => {
    socket.on('error', () => {});
    try {
      if (lines >= MOST) throw new Error('busy');
      count(socket);
      const [, host, port] = ask.url.match(/^(\[[0-9a-fA-F:.]+\]|[^:]+):(\d+)$/) ?? [];
      if (!host) throw new Error('what?');
      const ip = await way(host, Number(port));
      if (socket.destroyed) return;
      const out = connect({ host: ip, port: Number(port) });
      const end = () => { out.destroy(); socket.destroy(); };
      out.setTimeout(PATIENCE, () => { if (!out.readyState.includes('open')) end(); });
      out.on('error', () => { if (out.bytesRead) end(); else socket.end('HTTP/1.1 502 No\r\n\r\n'); });
      out.on('connect', () => { socket.write('HTTP/1.1 200 Yes\r\n\r\n'); if (head.length) out.write(head); out.pipe(socket); socket.pipe(out); });
      cap(out, end);
      out.on('close', () => socket.destroy()); socket.on('close', () => out.destroy());
    } catch { socket.end('HTTP/1.1 403 No\r\n\r\n'); }
  });
  server.on('clientError', (_, socket) => socket.destroy());
  await new Promise((yes, no) => server.once('error', no).listen(0, '127.0.0.1', yes));
  return { port: server.address().port, refused, end: () => { server.close(); server.closeAllConnections(); } };
}
