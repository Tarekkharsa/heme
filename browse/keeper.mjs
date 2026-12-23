// One small process of this user keeps the browser, because a page has to live longer than one question.
// It answers on a socket in a folder only this user can enter, and ends ten quiet minutes after the last
// thing somebody did.
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import { connect, createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { No, gone, paths } from './own.mjs';

const IDLE = Number(process.env.HEME_WEB_IDLE) || 600_000, ASK = 16384, ANSWER = 400_000;
const me = process.getuid?.();
const sleep = t => new Promise(r => setTimeout(r, t));

/// Reads one line from the other end.
const line = (socket, most) => new Promise((yes, no) => {
  const parts = []; let n = 0;
  socket.on('data', d => { const i = d.indexOf(10); parts.push(i < 0 ? d : d.subarray(0, i)); n += d.length; if (n > most) no(new No('That is too much at once.')); else if (i >= 0) yes(Buffer.concat(parts).toString()); });
  socket.on('error', no).on('close', () => no(new No('The lent browser ended.')));
});

const dial = () => new Promise((yes, no) => {
  const { socket } = paths();
  try { const s = fs.lstatSync(socket); if (me !== undefined && s.uid !== me || s.mode & 0o077) throw new No('The connection to the browser belongs to somebody else.'); } catch (e) { return no(e); }
  const l = connect(socket); l.once('connect', () => yes(l)).once('error', no);
});
const nobody = e => ['ENOENT', 'ECONNREFUSED'].includes(e.code);

/// Hands one question to the keeper, which is started when it isn't there. Gives its answer, a line.
export async function hand(text, start = true) {
  let q; try { q = JSON.parse(text); } catch {}
  if (typeof q?.do !== 'string') throw new No('The question makes no sense.');
  let l;
  for (let i = 0; !l; i++) {
    try { l = await dial(); } catch (e) {
      if (!nobody(e)) throw e;
      if (!start || q.do === 'stop') return JSON.stringify({ stopped: 'stop' });
      if (q.do !== 'open') throw gone();
      if (i > 150) throw new No('The browser didn’t start on this computer.');
      if (i === 0) spawn(process.execPath, [fileURLToPath(new URL('heme-web', import.meta.url)), 'serve'], { cwd: '/', detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
      await sleep(100);
    }
  }
  const back = line(l, ANSWER);
  l.write(JSON.stringify(q) + '\n');
  const a = await back; l.destroy();
  const no = JSON.parse(a);
  if (no.refused) throw Object.assign(new No(no.refused), { gone: no.gone });
  return a;
}

export async function keep() {
  const at = paths();
  // Two questions can start two keepers at the same moment. The first one to make this file stays.
  for (;;) {
    try { fs.writeFileSync(at.lock, String(process.pid), { flag: 'wx', mode: 0o600 }); break; } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let live = false;
      try { live = process.kill(Number(fs.readFileSync(at.lock, 'utf8')) || 0x7fffffff, 0); } catch {}
      // A number can belong to another program by now. A keeper that lives answers, or is just starting.
      if (live) live = await dial().then(l => { l.destroy(); return true; }, () => { try { return Date.now() - fs.statSync(at.lock).mtimeMs < 15_000; } catch { return false; } });
      if (live) return;
      fs.rmSync(at.lock, { force: true });
    }
  }
  const { Lent } = await import('./page.mjs');
  let lent, quiet;
  const end = () => { try { lent?.then(l => l.end(), () => {}); } catch {} for (const f of [at.socket, at.lock]) fs.rmSync(f, { force: true }); setTimeout(() => process.exit(0), 300); };
  for (const s of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(s, end);
  const rest = () => { clearTimeout(quiet); quiet = setTimeout(end, IDLE); };
  // A browser that crashed starts anew with the next page that is opened.
  const browser = async () => { if (lent && (await lent.catch(() => ({ over: true }))).over) lent = undefined; return lent ??= new Lent().start(); };
  const server = createServer(async socket => {
    socket.on('error', () => {});
    const left = new AbortController(); socket.on('close', () => left.abort());
    let a;
    try {
      const q = JSON.parse(await line(socket, ASK));
      if (q.do === 'end') { socket.end('{"stopped":"stop"}\n'); return end(); }
      // Somebody who only watches doesn't keep it open.
      if (!q.wait) rest();
      a = q.do !== 'open' && !lent ? { refused: gone().message, gone: true } : await (await browser()).ask(q, left.signal);
    } catch (e) { a = { refused: e instanceof No ? e.message : 'The page couldn’t be shown.', gone: e.gone }; if (process.env.HEME_WEB_LOG && !(e instanceof No && !e.method)) fs.appendFileSync(process.env.HEME_WEB_LOG, `${e.method ?? ''} ${e.stack}\n`); }
    socket.end(JSON.stringify(a) + '\n');
  });
  server.maxConnections = 32;
  fs.rmSync(at.socket, { force: true });
  await new Promise((yes, no) => server.once('error', no).listen(at.socket, yes));
  fs.chmodSync(at.socket, 0o600);
  rest();
  await new Promise(() => {});
}
