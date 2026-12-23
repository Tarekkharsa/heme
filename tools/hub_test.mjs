// Tests out/heme-hub from outside: node tools/hub_test.mjs [program]. Needs Node 22 and nothing else.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const program = process.argv[2] ?? new URL('../out/heme-hub', import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), 'heme-hub-'));
const page = '<!doctype html><title>page</title>' + 'x'.repeat(3 << 20);
writeFileSync(join(dir, 'page.html'), page);
const hub = spawn(program, ['--port', '0', '--page', join(dir, 'page.html')], { stdio: ['ignore', 'pipe', 'inherit'] });
const exited = new Promise(r => hub.on('exit', (code, signal) => r({ code, signal })));
const began = Date.now();
let failed = 0;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const within = (p, what, ms = 5000) => {
  let t;
  return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error('waited too long for ' + what)), ms); })]).finally(() => clearTimeout(t));
};
const ok = (yes, what) => { if (!yes) throw new Error(what); };
const same = (a, b, what) => ok(Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0, what);
const SYNC = 'sync:';

// Both kinds of client: send(frame), next(), and `gone`, which settles when the hub closes.
class Client {
  got = []; waiting = [];
  take(b) {
    if (b.subarray(0, SYNC.length).toString() === SYNC) { this.heard?.(b.toString()); return; }
    this.waiting.length ? this.waiting.shift()(b) : this.got.push(b);
  }
  next(what = 'a frame') { return this.got.length ? Promise.resolve(this.got.shift()) : within(new Promise(r => this.waiting.push(r)), what); }
}
class Web extends Client {
  constructor(port, room, options) {
    super();
    this.ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, options);
    this.ws.binaryType = 'arraybuffer';
    this.gone = new Promise(r => { this.ws.onclose = e => r(e.code); });
    this.ws.onmessage = e => this.take(Buffer.from(e.data));
    this.ready = new Promise(r => { this.ws.onopen = () => { if (room) this.send(hello(room)); r(this); }; });
  }
  send(b) { this.ws.send(b); }
  close() { this.ws.close(); }
}
class Raw extends Client {
  constructor(port, room, options = {}) {
    super();
    this.s = net.connect({ port, host: '127.0.0.1', ...options });
    this.s.on('error', () => {});
    this.gone = new Promise(r => this.s.on('close', () => r('closed')));
    let have = Buffer.alloc(0);
    this.s.on('data', d => {
      have = Buffer.concat([have, d]);
      while (have.length >= 4 && have.length >= 4 + have.readUInt32LE()) {
        const n = 4 + have.readUInt32LE();
        this.take(have.subarray(4, n)); have = have.subarray(n);
      }
    });
    this.s.write('HEME1\n');
    this.ready = new Promise(r => this.s.on('connect', () => r(this)));
    if (room) this.send(hello(room));
  }
  send(b) { const h = Buffer.alloc(4); h.writeUInt32LE(b.length); this.s.write(Buffer.concat([h, b])); }
  close() { this.s.destroy(); }
}
const hello = room => Buffer.concat([Buffer.from('HEME1'), room]);

// The hub never says who has joined, so everyone calls until everyone else has heard them.
async function meet(...all) {
  await Promise.all(all.map(c => within(c.ready, 'a connection')));
  for (const from of all) {
    const word = SYNC + randomBytes(6).toString('hex'), left = new Set(all.filter(c => c !== from));
    for (const c of left) c.heard = w => { if (w === word) left.delete(c); };
    const end = Date.now() + 5000;
    while (left.size) { ok(Date.now() < end, 'the room never filled'); from.send(Buffer.from(word)); await sleep(5); }
  }
  return all;
}
// Sends bytes as they are and answers with everything that came back until the end.
const speak = (port, ...parts) => within(new Promise((done, no) => {
  const s = net.connect(port, '127.0.0.1'), got = [];
  s.on('error', no); s.on('data', d => got.push(d)); s.on('end', () => done(Buffer.concat(got)));
  (async () => { for (const p of parts) { s.write(p); await sleep(10); } })();
}), 'the hub to answer');
const upgrade = (more = '') => `GET /ws HTTP/1.1\r\nHost: h\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${randomBytes(16).toString('base64')}\r\n${more}\r\n`;
const frame = (first, body, mask = randomBytes(4)) => {
  const b = Buffer.from(body), n = b.length;
  const h = n < 126 ? Buffer.from([first, 128 | n]) : n < 65536 ? Buffer.from([first, 254, n >> 8, n & 255]) : Buffer.from([first, 255, 0, 0, 0, 0, n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
  return Buffer.concat([h, mask, b.map((x, i) => x ^ mask[i & 3])]);
};
const code = b => b.at(-4) === 0x88 ? b.readUInt16BE(b.length - 2) : 0;

async function test(name, body) {
  const t = Date.now(), open = [];
  const web = (room, o) => { const c = new Web(port, room, o); open.push(c); return c; };
  const raw = (room, o) => { const c = new Raw(port, room, o); open.push(c); return c; };
  try { await body({ web, raw, room: randomBytes(32) }); console.log(`ok    ${name} (${Date.now() - t} ms)`); }
  catch (e) { failed++; console.log(`FAIL  ${name}: ${e.message}`); }
  for (const c of open) c.close();
  await Promise.all(open.map(c => Promise.race([c.gone, sleep(500)])));
}

const said = await within(new Promise(r => { let s = ''; hub.stdout.on('data', d => { s += d; if (s.includes('--lan')) r(s); }); }), 'the hub to start');
const port = Number(/127\.0\.0\.1:(\d+)/.exec(said)[1]);

await test('the page', async () => {
  const r = await fetch(`http://127.0.0.1:${port}/`), h = r.headers, csp = h.get('content-security-policy');
  ok(r.status === 200 && await r.text() === page, 'the page is not the file');
  ok(h.get('content-type') === 'text/html; charset=utf-8' && h.get('cache-control') === 'no-store' && h.get('x-content-type-options') === 'nosniff', 'headers');
  for (const w of ["script-src 'unsafe-inline' 'wasm-unsafe-eval'", 'connect-src', "frame-ancestors 'none'"]) ok(csp.includes(w), 'policy lacks ' + w);
  const head = await fetch(`http://127.0.0.1:${port}/`, { method: 'HEAD' });
  ok(Number(head.headers.get('content-length')) === page.length && await head.text() === '', 'HEAD');
  ok((await speak(port, 'GE', 'T / HTTP/1.1\r\nHo', 'st: h\r\n\r', '\n')).length > page.length, 'a request in pieces');
});
await test('404 and other refusals', async () => {
  ok((await fetch(`http://127.0.0.1:${port}/heme.html`)).status === 404, '404');
  ok((await fetch(`http://127.0.0.1:${port}/../etc/passwd`)).status === 404, '404 for a path');
  ok((await fetch(`http://127.0.0.1:${port}/`, { method: 'POST', body: 'x' })).status === 405, '405');
  ok((await fetch(`http://127.0.0.1:${port}/ws`)).status === 426, '426');
  ok((await speak(port, upgrade('Origin: file:///x\r\n'))).toString().startsWith('HTTP/1.1 403'), '403');
  ok((await speak(port, 'GET / HTTP/1.1\r\nX: ' + 'a'.repeat(20000))).toString().startsWith('HTTP/1.1 431'), '431');
});
await test('WebSocket to WebSocket, and nothing comes back to the sender', async ({ web, room }) => {
  const [a, b, c] = await meet(web(room), web(room, { headers: { origin: 'null' } }), web(room, { headers: { origin: 'http://192.168.1.2:7777' } }));
  for (const n of [0, 1, 125, 126, 5000]) {
    const f = randomBytes(n);
    a.send(f);
    same(await b.next(), f, 'b'); same(await c.next(), f, 'c');
  }
  b.send(Buffer.from('answer'));
  same(await a.next(), Buffer.from('answer'), 'a heard itself'); same(await c.next(), Buffer.from('answer'), 'c');
  ok(a.got.length + b.got.length + c.got.length === 0, 'frames left over');
});
await test('raw to WebSocket and back', async ({ web, raw, room }) => {
  const [a, b, c] = await meet(web(room), raw(room), raw(room));
  const f = randomBytes(300), g = randomBytes(70);
  a.send(f); same(await b.next(), f, 'web to raw'); same(await c.next(), f, 'web to raw 2');
  b.send(g); same(await a.next(), g, 'raw to web'); same(await c.next(), g, 'raw to raw');
  ok(a.got.length + b.got.length + c.got.length === 0, 'frames left over');
});
await test('two rooms do not mix', async ({ web, raw, room }) => {
  const other = Buffer.from(room); other[31] ^= 1;
  const [a, b] = await meet(web(room), raw(room)), [c, d] = await meet(web(other), raw(other));
  a.send(Buffer.from('one')); d.send(Buffer.from('two'));
  same(await b.next(), Buffer.from('one'), 'room one'); same(await c.next(), Buffer.from('two'), 'room two');
  await meet(a, b); await meet(c, d);
  ok(a.got.length + b.got.length + c.got.length + d.got.length === 0, 'a frame crossed');
});
await test('fragments, pings and masks', async ({ web, room }) => {
  const b = web(room), h = hello(room);
  await b.ready;
  const s = net.connect(port, '127.0.0.1'), got = [];
  s.on('data', d => got.push(d));
  s.write(Buffer.concat([Buffer.from(upgrade()), frame(0x02, h.subarray(0, 9)), frame(0x89, 'hey'), frame(0x80, h.subarray(9))]));
  for (let i = 0; i < 100 && !b.got.length; i++) { s.write(Buffer.concat([frame(0x02, 'ab'), frame(0x00, 'cd'), frame(0x80, 'ef')])); await sleep(10); }
  same(await b.next(), Buffer.from('abcdef'), 'the message');
  ok(Buffer.concat(got).includes(Buffer.from([0x8a, 3, 0x68, 0x65, 0x79])), 'no pong');
  s.destroy();
});
await test('64 KB passes and more closes the connection', async ({ web, raw, room }) => {
  const [a, b, c, d] = await meet(web(room), raw(room), web(room), raw(room));
  const f = randomBytes(65536);
  a.send(f); for (const x of [b, c, d]) same(await x.next(), f, 'web');
  b.send(f); for (const x of [a, c, d]) same(await x.next(), f, 'raw');
  a.send(randomBytes(65537)); ok(await within(a.gone, 'the close') === 1009, 'the wrong code');
  b.send(randomBytes(65537)); await within(b.gone, 'the close');
  c.send(Buffer.from('still')); same(await d.next(), Buffer.from('still'), 'the large frame got through');
});
await test('garbage does not hurt others', async ({ web, raw, room }) => {
  const [a, b] = await meet(web(room), raw(room));
  ok((await speak(port, randomBytes(300).map(x => x | 128), '\r\n\r\n')).toString().startsWith('HTTP/1.1 400'), 'noise');
  ok(code(await speak(port, upgrade(), Buffer.concat([Buffer.from([0x82, 37]), hello(room)]))) === 1002, 'an unmasked frame');
  ok(code(await speak(port, upgrade(), frame(0x82, 'HEME1 but no room'))) === 1008, 'a bad first frame');
  ok(code(await speak(port, upgrade(), frame(0x81, 'words'))) === 1003, 'text');
  ok(code(await speak(port, upgrade(), Buffer.from([0x82, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]))) === 1002, 'an impossible length');
  ok(code(await speak(port, upgrade(), frame(0x88, Buffer.from([0x0f, 0xa1])))) === 4001, 'a close is answered');
  await speak(port, 'HEME1\n', Buffer.from([255, 255, 255, 255]));
  await speak(port, 'HEME1\n', Buffer.from([3, 0, 0, 0, 1, 2, 3]));
  for (let i = 0; i < 50; i++) { const s = net.connect(port, '127.0.0.1'); s.on('error', () => {}); s.write(randomBytes(200), () => s.resetAndDestroy()); }
  a.send(Buffer.from('fine')); same(await b.next(), Buffer.from('fine'), 'the room broke');
});
await test('a slow reader is dropped and others go on', async ({ web, raw, room }) => {
  const [a, b, slow] = await meet(web(room), raw(room), raw(room));
  slow.s.pause();
  const f = randomBytes(65536), all = 640; // 40 MB: far more than the kernel keeps for a socket
  for (let i = 0; i < all; i += 4) {
    for (let j = 0; j < 4; j++) a.send(f);
    for (let j = 0; j < 4; j++) same(await b.next(), f, 'the good reader');
  }
  let read = 0; slow.take = () => read++;
  slow.s.resume();
  await within(slow.gone, 'the slow one to be closed');
  ok(read < all, 'the hub kept everything for the slow one');
  b.send(Buffer.from('on')); same(await a.next(), Buffer.from('on'), 'the others');
});
await test('64 clients and no more', async ({ web, raw, room }) => {
  const all = Array.from({ length: 64 }, (_, i) => i % 8 ? raw(room) : web(room));
  await Promise.all(all.map(c => c.ready));
  await meet(all[0], all[1]); await sleep(200);
  ok(await within(web(room).gone, 'the 65th to be refused') === 1013, 'the wrong code');
  all[1].send(Buffer.from('hi'));
  await Promise.all(all.filter((_, i) => i !== 1).map(c => c.next()));
  all.pop().close(); await sleep(100);
  await meet(web(room), all[0]);
});
await test('one connection in several rooms, and each room hears only its own', async ({ web, raw, room }) => {
  const shared = randomBytes(32), other = randomBytes(32), also = (op, r, rest = '') => Buffer.concat([Buffer.from('HEME2' + op), r, Buffer.from(rest)]);
  // Two circles, each with two devices. One device of each is in the shared room too.
  const [a1, a2] = await meet(web(room), raw(room)), [b1, b2] = await meet(raw(other), web(other));
  a1.send(also('+', shared)); same(await a1.next('a yes'), also('=', shared), 'a1 is told that it is in');
  b1.send(also('+', shared)); same(await b1.next('a yes'), also('=', shared), 'b1 too, over the raw pipe');
  a1.send(also('+', shared)); same(await a1.next(), also('=', shared), 'asking twice is fine');
  a1.send(also('+', room)); same(await a1.next(), also('!', room), 'its own first room is not another one');
  a1.send(also('>', shared, 'for the two of us'));
  same(await b1.next('the shared frame'), also('<', shared, 'for the two of us'), 'it comes with the name of its room');
  b1.send(also('>', shared, 'and back')); same(await a1.next(), also('<', shared, 'and back'), 'and back');
  // What belongs to a circle stays in it, and the shared room reaches nobody else there.
  a1.send(Buffer.from('circle a')); same(await a2.next(), Buffer.from('circle a'), 'a2 hears its circle');
  b1.send(Buffer.from('circle b')); same(await b2.next(), Buffer.from('circle b'), 'b2 hears its circle');
  await sleep(150);
  ok(a1.got.length + a2.got.length + b1.got.length + b2.got.length === 0, 'a frame went to a room it was not for');
  // Whoever is not in a room can't speak into it, and a room that is left is silent.
  a2.send(also('>', shared, 'let me in')); a2.send(also('>', other, 'or here')); await sleep(150);
  ok(a1.got.length + b1.got.length + b2.got.length === 0, 'a stranger spoke into a room');
  b1.send(also('-', shared)); await sleep(50);
  a1.send(also('>', shared, 'anybody?')); b1.send(also('>', shared, 'after leaving')); await sleep(150);
  ok(a1.got.length + b1.got.length === 0, 'a room that was left still passes frames');
  // Thirty-two others and no more. A device whose first room is the shared one gets its frames bare.
  for (let i = 0; i < 31; i++) a1.send(also('+', randomBytes(32)));
  for (let i = 0; i < 31; i++) ok((await a1.next())[5] === 0x3d, 'one of 32 was refused');
  const one = randomBytes(32); a1.send(also('+', one)); same(await a1.next(), also('!', one), 'the 34th room');
  const [lone] = await meet(web(shared));
  a1.send(also('>', shared, 'bare')); same(await lone.next(), Buffer.from('bare'), 'a first room gets frames as they are');
  lone.send(Buffer.from('sealed')); same(await a1.next(), also('<', shared, 'sealed'), 'and what it says is named for the others');
});
await test('a client that never says anything makes way', async ({ web, room }) => {
  const idle = Array.from({ length: 140 }, () => { const s = net.connect(port, '127.0.0.1'); s.on('error', () => {}); return s; });
  await sleep(200);
  await meet(web(room), web(room));
  for (const s of idle) s.destroy();
});
await test('a clean end on SIGTERM', async ({ web, room }) => {
  const [a] = await meet(web(room), web(room));
  hub.kill('SIGTERM');
  const e = await within(exited, 'the hub to exit');
  ok(e.code === 0 && e.signal === null, `it ended with ${e.code ?? e.signal}`);
  ok(await within(a.gone, 'a goodbye') === 1001, 'no goodbye');
});

hub.kill('SIGKILL');
rmSync(dir, { recursive: true });
console.log(`${failed ? failed + ' failed' : 'all passed'} in ${((Date.now() - began) / 1000).toFixed(1)} s`);
process.exit(failed ? 1 : 0);
