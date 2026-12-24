// Tests out/heme-hub from outside: node tools/hub_test.mjs [program]. Needs Node 22 and nothing else.
import { spawn } from 'node:child_process';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const program = process.argv[2] ?? new URL('../out/heme-hub', import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), 'heme-hub-'));
const page = '<!doctype html><title>page</title>' + 'x'.repeat(3 << 20);
writeFileSync(join(dir, 'page.html'), page);
// Copies for cards go into a folder of this test, never into the one a real hub of this user has.
const copies = join(dir, 'copies'), start = (...more) => spawn(program, ['--port', '0', '--page', join(dir, 'page.html'), ...more], { stdio: ['ignore', 'pipe', 'inherit'] });
const letters = join(dir, 'letters');
const hub = start('--copies', copies, '--copies-most', '5', '--letters', letters, '--letters-most', '3');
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

const started = h => within(new Promise(r => { let s = ''; h.stdout.on('data', d => { s += d; if (s.includes('copies ')) r(s); }); }), 'the hub to start');
const said = await started(hub);
let port = Number(/127\.0\.0\.1:(\d+)/.exec(said)[1]);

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
// Copies for cards (hub/keep.blood). A card here is three key pairs: to read, to write and to remove.
const pair = () => { const k = generateKeyPairSync('ed25519'); return { pub: k.publicKey.export({ type: 'spki', format: 'der' }).subarray(-32), key: k.privateKey }; };
const card = () => {
  const keys = { read: pair(), write: pair(), drop: pair() }, opens = Buffer.concat([keys.read.pub, keys.write.pub, keys.drop.pub]);
  return { keys, opens, place: createHash('sha256').update('heme card place').update(opens).digest() };
};
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const about = (op, place, ...rest) => Buffer.concat([Buffer.from('HEME3' + op), place, ...rest]);
// Asks whether copies are kept: the number for the next signature, the largest copy and the days one is kept.
const door = async c => { c.send(Buffer.from('HEME3?')); const f = await c.next('the hub to say whether it keeps copies'); return { op: String.fromCharCode(f[5]), fresh: f.subarray(6, 22), most: f.length >= 30 ? f.readUInt32LE(22) : 0, days: f.length >= 30 ? f.readUInt32LE(26) : 0 }; };
// One signed question. `by` signs it, which is the right key unless a test wants the wrong one.
const asks = async (c, k, op, word, fresh, more = Buffer.alloc(0), by = k.keys[word].key, place = k.place) => {
  c.send(about(op, place, k.opens, more, sign(null, Buffer.concat([Buffer.from('heme card 1 ' + word), place, fresh, more]), by)));
  const f = await c.next('an answer to ' + op);
  ok(f.subarray(0, 5).toString() === 'HEME3' && f[5] === op.toLowerCase().charCodeAt(0) && f.subarray(6, 38).equals(place), 'an answer about something else');
  return { status: f[38], fresh: f.subarray(39, 55), rest: f.subarray(55) };
};
const PIECE = 48000;
// Writes a copy and answers the hub's last status and its next number.
const put = async (c, k, data, fresh) => {
  const w = await asks(c, k, 'W', 'write', fresh, Buffer.concat([u32(data.length), createHash('sha256').update(data).digest()]));
  if (w.status) return w;
  for (let at = 0; at < data.length; at += PIECE) c.send(about('+', k.place, u32(at), data.subarray(at, at + PIECE)));
  const f = await c.next('the copy to be kept');
  ok(f[5] === 0x6b, 'not the end of a write');
  return { status: f[38], fresh: f.subarray(39, 55) };
};
const get = async (c, k, fresh) => {
  const r = await asks(c, k, 'R', 'read', fresh);
  if (r.status) return r;
  const size = r.rest.readUInt32LE(0), hash = r.rest.subarray(4, 36), parts = [];
  for (let at = 0; at < size; at += PIECE) {
    c.send(about('-', k.place, u32(at)));
    const f = await c.next('a piece');
    ok(f[5] === 0x3c && f.readUInt32LE(38) === at, 'a piece out of order');
    parts.push(f.subarray(42));
  }
  const data = Buffer.concat(parts);
  ok(data.length === size && createHash('sha256').update(data).digest().equals(hash), 'the copy is not what the hub said');
  return { status: 0, fresh: r.fresh, data, day: r.rest.readUInt32LE(36) };
};
const silent = async (c, what) => { await sleep(250); ok(c.got.length === 0, what); };
const file = k => join(copies, k.place.toString('hex') + '.copy');
const first = card(), firstData = randomBytes(150000);

await test('a copy for a card is kept on the disk and read back whole, and the room hears nothing of it', async ({ web, raw, room }) => {
  const [a, b] = await meet(web(room), raw(room));
  ok(!existsSync(copies), 'the folder was made before any copy');
  const d = await door(a);
  ok(d.op === '=' && d.most === 8388608 && d.days === 400, 'what the hub keeps');
  const w = await put(a, first, firstData, d.fresh);
  ok(w.status === 0, 'the copy was refused: ' + w.status);
  const kept = readFileSync(file(first));
  ok(kept.subarray(0, 8).toString() === 'HEMEKEEP' && kept[8] === 1 && kept.subarray(45).equals(firstData), 'the file is not the copy');
  ok(Math.abs(kept.readUInt32LE(9) - Math.floor(Date.now() / 86400000)) <= 1, 'the day it was written');
  ok(readdirSync(copies).length === 1, 'something else was left in the folder');
  // Over the raw pipe, by somebody else who has the card.
  const r = await get(b, first, (await door(b)).fresh);
  ok(r.status === 0 && r.data.equals(firstData), 'it did not come back');
  // A second copy takes the place of the first.
  const next = randomBytes(70000), w2 = await put(a, first, next, w.fresh);
  ok(w2.status === 0 && (await get(b, first, r.fresh)).data.equals(next), 'the newer copy');
  ok((await put(a, first, firstData, w2.fresh)).status === 0 && readdirSync(copies).length === 1, 'and back');
  await silent(a, 'a frame about copies reached the room'); await silent(b, 'a frame about copies reached the room');
  a.send(Buffer.from('circle')); same(await b.next(), Buffer.from('circle'), 'the room still works');
});
await test('the wrong writer changes nothing', async ({ web, room }) => {
  const [a] = await meet(web(room)), thief = card(), data = randomBytes(1000), more = Buffer.concat([u32(data.length), createHash('sha256').update(data).digest()]);
  let { fresh } = await door(a), r;
  // Keys of their own for somebody else's place: the place is the hash of the keys.
  r = await asks(a, thief, 'W', 'write', fresh, more, thief.keys.write.key, first.place); ok(r.status === 4, 'other keys were taken for this place');
  // The right public keys, signed by the key for reading, by a stranger's, and for another word.
  r = await asks(a, first, 'W', 'write', r.fresh, more, first.keys.read.key); ok(r.status === 4, 'the reading key wrote');
  r = await asks(a, first, 'W', 'write', r.fresh, more, thief.keys.write.key); ok(r.status === 4, 'a stranger wrote');
  r = await asks(a, first, 'D', 'drop', r.fresh, undefined, first.keys.write.key); ok(r.status === 4, 'the writing key removed');
  // A right signature counts once: said again, its number is spent. And a number of another connection is none.
  const old = r.fresh, ok1 = await asks(a, first, 'R', 'read', old); ok(ok1.status === 0, 'the right key was refused');
  r = await asks(a, first, 'R', 'read', old); ok(r.status === 4, 'a signature counted twice');
  const [b] = await meet(web(room)), other = await door(b);
  r = await asks(a, first, 'W', 'write', other.fresh, more); ok(r.status === 4, 'the number of another connection');
  // Pieces without a write that began go nowhere.
  a.send(about('+', first.place, u32(0), data)); await silent(a, 'a piece was answered');
  ok(readFileSync(file(first)).subarray(45).equals(firstData), 'the copy changed');
});
await test('the wrong reader gets nothing, not even the sealed bytes', async ({ web, raw, room }) => {
  const [a, b] = await meet(web(room), raw(room)), thief = card();
  let { fresh } = await door(a), r;
  r = await asks(a, first, 'R', 'read', fresh, undefined, first.keys.write.key); ok(r.status === 4 && r.rest.length === 0, 'the writing key read');
  r = await asks(a, thief, 'R', 'read', r.fresh, undefined, thief.keys.read.key, first.place); ok(r.status === 4, 'other keys read this place');
  // No pieces before the reading key was shown, and none of another place after.
  a.send(about('-', first.place, u32(0))); await silent(a, 'a piece without a signature');
  b.send(about('-', first.place, u32(0))); await silent(b, 'a piece to somebody who never asked');
  const own = card(), w = await put(a, own, randomBytes(500), r.fresh);
  ok(w.status === 0 && (await asks(a, own, 'R', 'read', w.fresh)).status === 0, 'their own copy');
  a.send(about('-', first.place, u32(0))); await silent(a, 'a piece of another place');
  ok((await asks(a, card(), 'R', 'read', (await door(a)).fresh)).status === 5, 'a place with no copy');
  ok((await asks(a, own, 'D', 'drop', (await door(a)).fresh)).status === 0 && !existsSync(file(own)), 'removing their own');
});
await test('too large, not whole and cut off: the copy that was there stays', async ({ web, room }) => {
  const [a] = await meet(web(room));
  let { fresh } = await door(a), r;
  r = await asks(a, first, 'W', 'write', fresh, Buffer.concat([u32(8388609), randomBytes(32)])); ok(r.status === 1, 'more than 8 MiB was let in: ' + r.status);
  r = await asks(a, first, 'W', 'write', r.fresh, Buffer.concat([u32(0), randomBytes(32)])); ok(r.status === 6, 'an empty copy');
  // More bytes than announced, and bytes with another hash.
  const data = randomBytes(60000);
  r = await asks(a, first, 'W', 'write', r.fresh, Buffer.concat([u32(1000), createHash('sha256').update(data).digest()])); ok(r.status === 0, 'a write did not begin');
  a.send(about('+', first.place, u32(0), data.subarray(0, 2000)));
  let f = await a.next('the refusal'); ok(f[5] === 0x6b && f[38] === 6, 'more than was announced');
  r = await asks(a, first, 'W', 'write', f.subarray(39, 55), Buffer.concat([u32(data.length), randomBytes(32)])); ok(r.status === 0, 'a write did not begin');
  for (let at = 0; at < data.length; at += PIECE) a.send(about('+', first.place, u32(at), data.subarray(at, at + PIECE)));
  f = await a.next('the refusal'); ok(f[5] === 0x6b && f[38] === 6, 'a copy with another hash was kept');
  // Half of a copy, and then the connection is gone.
  const [b] = await meet(web(room)), d = await door(b);
  r = await asks(b, first, 'W', 'write', d.fresh, Buffer.concat([u32(data.length), createHash('sha256').update(data).digest()])); ok(r.status === 0, 'a write did not begin');
  b.send(about('+', first.place, u32(0), data.subarray(0, PIECE))); await sleep(100); b.close(); await sleep(200);
  ok(readFileSync(file(first)).subarray(45).equals(firstData) && readdirSync(copies).length === 1, 'a broken write left something behind');
  ok((await get(a, first, f.subarray(39, 55))).data.equals(firstData), 'the copy that was there');
});
await test('five copies and no more, six writes at once and no more, and eight wrong signatures end it', async ({ web, room }) => {
  const [a] = await meet(web(room)), more = [];
  let { fresh } = await door(a), r;
  for (let i = 0; i < 4; i++) { more.push(card()); r = await put(a, more[i], randomBytes(300), fresh); ok(r.status === 0, 'copy ' + (i + 2) + ' was refused: ' + r.status); fresh = r.fresh; }
  const sixth = card();
  r = await put(a, sixth, randomBytes(300), fresh); ok(r.status === 2, 'a sixth copy was let in: ' + r.status);
  ok(readdirSync(copies).length === 5, 'the folder holds ' + readdirSync(copies).length);
  // One is removed, and there is room again.
  r = await asks(a, more[0], 'D', 'drop', r.fresh); ok(r.status === 0, 'removing');
  r = await put(a, sixth, randomBytes(300), r.fresh); ok(r.status === 0, 'the room that was made');
  // A place takes six writes at once: this one had one.
  for (let i = 0; i < 5; i++) { r = await put(a, sixth, randomBytes(300), r.fresh); ok(r.status === 0, 'write ' + (i + 2) + ' was refused: ' + r.status); }
  r = await put(a, sixth, randomBytes(300), r.fresh); ok(r.status === 3, 'a seventh write at once: ' + r.status);
  for (const k of [sixth, ...more.slice(1)]) { r = await asks(a, k, 'D', 'drop', r.fresh); ok(r.status === 0, 'removing'); }
  ok(readdirSync(copies).length === 1, 'the folder was not emptied');
  for (let i = 0; i < 7; i++) { r = await asks(a, first, 'R', 'read', r.fresh, undefined, sixth.keys.read.key); ok(r.status === 4, 'a wrong key'); }
  a.send(about('R', first.place, first.opens, sign(null, Buffer.from('nothing'), sixth.keys.read.key)));
  ok(await within(a.gone, 'the door') === 1008, 'the eighth wrong signature');
});
// The letterbox of shared rooms: four sealed boxes for a room, for whoever shows the room's key. docs/SHARING.md.
const sha = b => createHash('sha256').update(b).digest();
const shared = () => { const k = pair(); return { ...k, place: createHash('sha256').update('heme box place').update(k.pub).digest() }; };
const post = (op, place, ...rest) => Buffer.concat([Buffer.from('HEME4' + op), place, ...rest]);
const answer = async (c, op, place) => {
  const f = await c.next('an answer ' + op + ' about a box');
  ok(f.subarray(0, 5).toString() === 'HEME4' && f[5] === op.charCodeAt(0) && f.subarray(6, 38).equals(place), 'another answer than ' + op + ': ' + f.subarray(0, 6));
  return f.subarray(38);
};
const lies = b => [0, 1, 2, 3].map(s => ({ hash: b.subarray(s * 40, s * 40 + 32), size: b.readUInt32LE(s * 40 + 32), day: b.readUInt32LE(s * 40 + 36) }));
// Asks whether there is a letterbox: the number to sign on this connection, and the largest box.
const postDoor = async c => { c.send(Buffer.from('HEME4?')); const f = await c.next('the hub to say whether it has a letterbox'); return { op: String.fromCharCode(f[5]), fresh: f.subarray(6, 22), most: f.length === 30 ? f.readUInt32LE(22) : 0, days: f.length === 30 ? f.readUInt32LE(26) : 0 }; };
// Shows the key of a place. `by` signs, which is the right key unless a test wants the wrong one.
const watch = async (c, k, fresh, by = k.key) => {
  c.send(post('W', k.place, k.pub, sign(null, Buffer.concat([Buffer.from('heme box 1 watch'), k.place, fresh]), by)));
  const r = await answer(c, 'w', k.place);
  return { status: r[0], lies: r.length === 161 ? lies(r.subarray(1)) : [] };
};
// Puts a box in place of the one with hash `prev`, and answers the hub's last word and what lies there then.
const box = async (c, k, slot, data, prev) => {
  c.send(post('P', k.place, Buffer.from([slot]), u32(data.length), sha(data), prev ?? Buffer.alloc(0)));
  let f = await c.next('an answer about a box');
  ok(f.subarray(0, 5).toString() === 'HEME4' && f.subarray(6, 38).equals(k.place) && f[38] === slot, 'an answer about another box');
  if (f[5] === 0x70 && f[39] === 0) {
    for (let at = 0; at < data.length; at += PIECE) c.send(post('+', k.place, Buffer.from([slot]), u32(at), data.subarray(at, at + PIECE)));
    f = await c.next('the box to be kept');
    ok(f[5] === 0x6b, 'not the end of a box');
  }
  return { op: String.fromCharCode(f[5]), status: f[39], hash: f.subarray(40, 72), size: f.readUInt32LE(72) };
};
const handed = async (c, k, slot, size) => {
  const parts = [];
  for (let at = 0; at < size; at += PIECE) {
    c.send(post('G', k.place, Buffer.from([slot]), u32(at)));
    const r = await answer(c, '<', k.place);
    ok(r[0] === slot && r.readUInt32LE(1) === at, 'a piece out of order');
    parts.push(r.subarray(5));
  }
  return Buffer.concat(parts);
};
const boxFile = k => join(letters, k.place.toString('hex') + '.box');
const kept = shared(), keptBox = randomBytes(60050);

await test('a box is kept for whoever shows the room\'s key, told to who watches, and the room hears nothing of it', async ({ web, raw, room }) => {
  const [a, b, c] = await meet(web(room), raw(room), web(room));
  ok(!existsSync(letters), 'the folder was made before any box');
  const d = await postDoor(a);
  ok(d.op === '=' && d.fresh.length === 16 && d.most === 73728 && d.days === 60, 'the hub did not say that it has a letterbox');
  const w = await watch(a, kept, d.fresh);
  ok(w.status === 0 && w.lies.every(x => x.size === 0), 'an empty place was not shown empty');
  ok((await watch(b, kept, (await postDoor(b)).fresh)).status === 0, 'the second device was not let in');
  const put = await box(a, kept, 3, keptBox);
  ok(put.op === 'k' && put.status === 0 && put.hash.equals(sha(keptBox)) && put.size === keptBox.length, 'the box was not kept: ' + put.status);
  // The other one who watches is told what lies there now, and only that one.
  const news = lies(await answer(b, '*', kept.place));
  ok(news[3].hash.equals(sha(keptBox)) && news[3].size === keptBox.length && news[0].size === 0, 'the news is not what lies there');
  ok((await handed(b, kept, 3, keptBox.length)).equals(keptBox), 'the box came back changed');
  const onDisk = readFileSync(boxFile(kept));
  ok(onDisk.subarray(0, 8).toString() === 'HEMEBOX1' && onDisk.subarray(40).equals(keptBox) && readdirSync(letters).length === 1, 'the file is not the box');
  await silent(a, 'the one who put it was told too'); await silent(c, 'a frame about the letterbox reached the room');
});

await test('without the key: no listing, no box, nothing put and nothing emptied', async ({ web, room }) => {
  const [a, b, c] = await meet(web(room), web(room), web(room));
  const d = await postDoor(a), other = shared();
  ok((await watch(a, kept, d.fresh, other.key)).status === 4, 'a wrong signature was taken');
  // A signature made for another connection's number means nothing here.
  ok((await watch(a, kept, (await postDoor(b)).fresh)).status === 4, 'a signature for another connection was taken');
  a.send(post('G', kept.place, Buffer.from([3]), u32(0))); a.send(post('D', kept.place, Buffer.from([15])));
  await silent(a, 'a stranger was handed something');
  const put = await box(a, kept, 3, randomBytes(600), sha(keptBox));
  ok(put.op === 'p' && put.status === 9, 'a stranger was allowed to put: ' + put.status);
  ok(readFileSync(boxFile(kept)).subarray(40).equals(keptBox), 'the box changed');
  // Who never asked has no number, and is answered nothing at all.
  c.send(post('W', kept.place, kept.pub, randomBytes(64))); await silent(c, 'an answer without a question');
});

await test('a box takes the place only of the one it names, the same box again costs nothing, and emptying is said', async ({ web, room }) => {
  const [a, b] = await meet(web(room), web(room));
  const k = shared(), one = randomBytes(1074), two = randomBytes(2098);
  ok((await watch(a, k, (await postDoor(a)).fresh)).status === 0 && (await watch(b, k, (await postDoor(b)).fresh)).status === 0, 'not let in');
  ok((await box(a, k, 3, one)).status === 0, 'the first box'); await answer(b, '*', k.place);
  // B hasn't seen what A put: it is told what lies there, and its own box is not taken.
  const late = await box(b, k, 3, two);
  ok(late.op === 'p' && late.status === 5 && late.hash.equals(sha(one)), 'a box written over unseen: ' + late.status);
  ok((await box(b, k, 3, two, sha(two))).status === 5, 'a wrong guess of what lies there');
  ok((await box(b, k, 3, two, sha(one))).status === 0, 'the box that names what lies there'); await answer(a, '*', k.place);
  const again = await box(a, k, 3, two, sha(two));
  ok(again.op === 'k' && again.status === 0, 'the same box again was not just kept');
  await silent(b, 'the same box again was news');
  ok((await box(a, k, 0, one)).status === 0, 'a second file'); await answer(b, '*', k.place);
  a.send(post('D', k.place, Buffer.from([8])));
  const left = lies((await answer(a, 'd', k.place)).subarray(1));
  ok(left[3].size === 0 && left[0].size === one.length && lies(await answer(b, '*', k.place))[3].size === 0, 'the box was not emptied, or not said');
  a.send(post('D', k.place, Buffer.from([15]))); await answer(a, 'd', k.place); await answer(b, '*', k.place);
  ok(!existsSync(boxFile(k)), 'an empty place left a file');
});

await test('the limits of the letterbox: one box, one room, all rooms, and how many rooms', async ({ web, room }) => {
  const [a] = await meet(web(room));
  const fresh = (await postDoor(a)).fresh, k = shared(), k3 = shared(), k4 = shared();
  for (const x of [k, k3, k4]) ok((await watch(a, x, fresh)).status === 0, 'not let in');
  ok((await box(a, k, 3, randomBytes(73729))).status === 1, 'a box larger than the largest');
  ok((await box(a, k, 3, randomBytes(70000))).status === 0 && (await box(a, k, 2, randomBytes(61000))).status === 0, 'two boxes that fit a room');
  ok((await box(a, k, 0, randomBytes(100))).status === 1, 'more than a room may hold');
  // Three rooms here, with 65,536 bytes for each: the first test's box, these two, and then no byte more.
  ok((await box(a, k3, 3, randomBytes(5600))).status === 2, 'more than all rooms together may hold');
  ok((await box(a, k3, 3, randomBytes(5400))).status === 0, 'the third room');
  ok((await box(a, k4, 3, randomBytes(600))).status === 2, 'a fourth room');
  ok(readdirSync(letters).length === 3, 'the folder holds ' + readdirSync(letters).length);
  // What didn't fit left nothing behind, and what was there stayed.
  ok(readFileSync(boxFile(kept)).subarray(40).equals(keptBox), 'the first box changed');
  a.send(post('D', k.place, Buffer.from([15]))); await answer(a, 'd', k.place);
  a.send(post('D', k3.place, Buffer.from([15]))); await answer(a, 'd', k3.place);
  ok(readdirSync(letters).length === 1, 'the folder was not emptied');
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

// The hub is started again on the same folder, as after the power went: what was kept is still there, a
// file that is no copy is left alone and counts for nothing, and a hub told to keep none says so.
writeFileSync(join(copies, 'ab'.repeat(32) + '.copy'), randomBytes(2000));
writeFileSync(join(copies, 'notes.txt'), 'not a copy');
writeFileSync(join(letters, 'cd'.repeat(32) + '.box'), randomBytes(700));
const again = start('--copies', copies, '--copies-most', '2', '--letters', letters, '--letters-most', '2');
port = Number(/127\.0\.0\.1:(\d+)/.exec(await started(again))[1]);
await test('after a restart the copy is still there, whole', async ({ web, room }) => {
  const [a] = await meet(web(room));
  const r = await get(a, first, (await door(a)).fresh);
  ok(r.status === 0 && r.data.equals(firstData), 'the copy did not outlive the hub');
  const junk = { ...card(), place: Buffer.from('ab'.repeat(32), 'hex') };
  ok((await asks(a, junk, 'R', 'read', r.fresh, undefined, junk.keys.read.key)).status === 4, 'a file that is no copy');
  // Two at most here: the one that was kept counts, the file that is no copy does not.
  const second = card(), w = await put(a, second, randomBytes(100), (await door(a)).fresh);
  ok(w.status === 0 && (await put(a, card(), randomBytes(100), w.fresh)).status === 2, 'what was there was not counted');
  ok(existsSync(join(copies, 'notes.txt')) && existsSync(join(copies, 'ab'.repeat(32) + '.copy')), 'a file of somebody else was removed');
});
await test('after a restart the box is still there, whole, and a file that is no box counts for nothing', async ({ web, room }) => {
  const [a] = await meet(web(room));
  const fresh = (await postDoor(a)).fresh, w = await watch(a, kept, fresh);
  ok(w.status === 0 && w.lies[3].hash.equals(sha(keptBox)), 'the box did not outlive the hub');
  ok((await handed(a, kept, 3, keptBox.length)).equals(keptBox), 'the box came back changed');
  // Two rooms at most here: the one that was kept counts, the file that is no box does not.
  const second = shared(), third = shared();
  ok((await watch(a, second, fresh)).status === 0 && (await watch(a, third, fresh)).status === 0, 'not let in');
  ok((await box(a, second, 3, randomBytes(600))).status === 0 && (await box(a, third, 3, randomBytes(600))).status === 2, 'what was there was not counted');
  ok(existsSync(join(letters, 'cd'.repeat(32) + '.box')), 'a file of somebody else was removed');
});
again.kill('SIGKILL');
const none = start('--copies', 'none', '--letters', 'none');
port = Number(/127\.0\.0\.1:(\d+)/.exec(await started(none))[1]);
await test('a hub that keeps no copies says so and answers nothing else', async ({ web, room }) => {
  const [a] = await meet(web(room)), d = await door(a);
  ok(d.op === '!', 'it did not say that it keeps none');
  a.send(about('R', first.place, first.opens, randomBytes(64))); await silent(a, 'it answered about a copy');
  ok((await postDoor(a)).op === '!', 'it did not say that it has no letterbox');
  a.send(post('W', kept.place, kept.pub, randomBytes(64))); await silent(a, 'it answered about a box');
});
none.kill('SIGKILL');

hub.kill('SIGKILL');
rmSync(dir, { recursive: true });
console.log(`${failed ? failed + ' failed' : 'all passed'} in ${((Date.now() - began) / 1000).toFixed(1)} s`);
process.exit(failed ? 1 : 0);
