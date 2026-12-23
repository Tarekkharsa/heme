// The lent browser from end to end: the real helper and a real Chrome, against pages served here. This
// computer's own address is closed to it, so the test allows its own pages by name, and nothing else.
import { spawn, spawnSync } from 'node:child_process';
import { createSocket } from 'node:dgram';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { isPublic } from '../browse/gate.mjs';

const root = path.resolve(import.meta.dirname, '..'), exe = `${root}/browse/heme-web`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heme-lent-')), env = { ...process.env, XDG_RUNTIME_DIR: `${dir}/run`, XDG_CONFIG_HOME: `${dir}/config`, HEME_WEB_IDLE: '', HEME_WEB_LOG: `${dir}/log` };
fs.mkdirSync(env.XDG_RUNTIME_DIR, { mode: 0o700 });
let bad = 0; const check = (n, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + n, ok ? '' : more); if (!ok) bad++; };
const sleep = t => new Promise(r => setTimeout(r, t));

const ask = (q, more = {}) => new Promise(done => {
  const p = spawn(exe, ['web'], { env: { ...env, ...more } }); let out = '';
  p.stdout.on('data', d => out += d); p.on('close', code => { let a = {}; try { a = JSON.parse(out); } catch {} done(Object.assign(a, { code })); });
  p.stdin.on('error', () => {}); p.stdin.end(JSON.stringify({ who: 'one', w: 60, h: 30, ...q }));
});
const line = r => r.map(c => c.length === 2 ? '#'.repeat(c[0]) : c[1].padEnd(c[0])).join('');
const text = v => (v.rows ?? []).map(line).join('\n');
const find = (v, label, kind) => v.targets?.find(t => t.label.includes(label) && (!kind || t.kind === kind));
const place = (v, word) => { const y = v.rows.findIndex(r => line(r).includes(word)); return { x: y < 0 ? -1 : line(v.rows[y]).indexOf(word), y }; };

const seen = [];
const pages = {
  '/': `<title>Front &amp; centre</title><h1>Big words</h1><p>Plain text with <b>bold</b> and a <a href="/two">second page</a>.</p>
    <p>file_name.txt ends here.</p><p style="color:#fff">white on white</p><p style="opacity:0">seen by nobody</p>
    <div style="position:relative;height:16px"><span>covered secret</span><div style="position:absolute;inset:0;background:#cde"></div></div>
    <div style="height:32px;overflow:hidden">kept<br>also kept<br>cut off</div>
    <img src="/pic.png" width="80" height="64" style="image-rendering:pixelated"><p>مرحبا بالعالم</p><p>日本語</p>`,
  '/band': '<title>Band</title><h1 style="background:#7a3b1d;color:#ffe">On a band</h1><p>Below it</p>',
  '/two': `<title>Two</title><p>The second page</p><a href="/">home</a><div style="height:3000px"></div><p>The very end</p>`,
  '/form': `<title>Form</title><form action="/got" method="post"><input name="who" placeholder="Your name"><br><input type="password" name="pw"><br><input type="checkbox" id="c"><label for="c">agree</label><br>
    <select name="land"><option>Norway<option selected>Spain<option>Japan</select><br><textarea name="more" rows="3" cols="20"></textarea><br><button>Send it</button></form><button type="button" onclick="document.title='bought'">Buy now</button><button type="button" onclick="document.title='pressed'">Harmless</button>`,
  '/got': '<title>Got</title><p>Thank you</p>',
  '/live': `<title>Live</title><p id="p">before</p><script>setTimeout(() => p.textContent = 'after', 2500)</script>`,
  '/away': `<title>Away</title><p>Going</p><a href="http://localhost:PORT/two">other site</a><button type="button" onclick="location.href='http://localhost:PORT/two'">sneaky</button><button type="button" onclick="document.querySelector('form').submit()">quiet</button><form action="/got" method="get"><input name="q" type="hidden" value="1"></form>`,
  '/inside': `<title>Inside</title><p id="p">trying</p><img src="http://127.0.0.1:SECRET/img"><iframe src="http://127.0.0.1:SECRET/frame"></iframe><script>
    const say = t => p.textContent += ' ' + t;
    fetch('http://127.0.0.1:SECRET/fetch', { mode: 'no-cors' }).then(r => r.type === 'opaque' && say('fetched'), () => say('failed'));
    try { new WebSocket('ws://127.0.0.1:SECRET/ws').onerror = () => say('nosocket'); } catch { say('nosocket'); }
    navigator.permissions.query({ name: 'geolocation' }).then(r => say('place-' + r.state)); navigator.permissions.query({ name: 'notifications' }).then(r => say('notes-' + r.state));
    try { const c = new RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:UDP' }] }); c.createDataChannel('x'); c.onicecandidate = e => e.candidate && fetch('/ice?' + encodeURIComponent(e.candidate.candidate)); c.createOffer().then(o => c.setLocalDescription(o)); } catch {}
    </script>`,
  '/pop': '<title>Pop</title><a href="/two" target="_blank">new tab</a>',
  '/shadow': `<title>Shadow</title><div id="d"></div><iframe src="http://localhost:PORT/framed" width="300" height="100"></iframe><script>d.attachShadow({ mode: 'open' }).innerHTML = '<style>button{font-size:40px}</style><button type="button">in the shadow</button>'</script>`,
  '/framed': `<title>Framed</title><button type="button" onclick="document.body.append(' pressed inside')">frame button</button>`,
  '/ask': `<title>Ask</title><p id="p">x</p><script>p.textContent = 'said ' + confirm('Really?')</script>`,
  '/file': 'file',
};
// 4 by 4 red over blue, made by hand.
const PIC = Buffer.from((await import('node:zlib')).deflateSync(Buffer.concat([0, 0, 1, 1].map(b => Buffer.from([0, ...Array(4).fill(b ? [0, 0, 255] : [255, 0, 0]).flat()])))));
const crc = b => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? c >>> 1 ^ 0xEDB88320 : c >>> 1; } return ~c >>> 0; };
const part = (k, d) => { const b = Buffer.concat([Buffer.from(k), d]), o = Buffer.alloc(8 + b.length); o.writeUInt32BE(d.length); b.copy(o, 4); o.writeUInt32BE(crc(b), 4 + b.length); return o; };
const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), part('IHDR', Buffer.from([0, 0, 0, 4, 0, 0, 0, 4, 8, 2, 0, 0, 0])), part('IDAT', PIC), part('IEND', Buffer.alloc(0))]);

const serve = f => new Promise(r => { const s = http.createServer(f).listen(0, '127.0.0.1', () => r(s)); });
const home = []; const secret = await serve((q, r) => { home.push(q.url); r.end('home'); }); secret.on('upgrade', (q, s) => { home.push(q.url); s.destroy(); });
const udp = createSocket('udp4'); let packets = 0; udp.on('message', () => packets++); await new Promise(r => udp.bind(0, '127.0.0.1', r));
const site = await serve((q, r) => {
  const p = q.url.split('?')[0]; let body = ''; q.on('data', d => body += d); q.on('end', () => seen.push(`${q.method} ${q.url} ${body}`));
  if (p === '/pic.png') return r.end(png);
  if (p === '/inward') { r.writeHead(302, { location: `http://127.0.0.1:${secret.address().port}/redirect` }); return r.end(); }
  if (p === '/file') { r.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename=x.bin' }); return r.end('data'); }
  r.setHeader('content-type', 'text/html; charset=utf-8');
  r.end((pages[p] ?? 'none').replaceAll('PORT', site.address().port).replaceAll('SECRET', secret.address().port).replaceAll('UDP', udp.address().port));
});
const at = `http://127.0.0.1:${site.address().port}`, open = (p, more) => ask({ do: 'open', url: at + p, ...more });

try {
  // What is open and what isn't, without asking anybody.
  const none = { check: () => false };
  check('addresses at home are closed', ['127.0.0.1', '10.1.2.3', '192.168.1.1', '172.20.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:192.168.1.1', '::ffff:8.8.8.8', '64:ff9b::a00:1', '2002:a00:1::', '2001:db8::1'].every(a => !isPublic(a, none)));
  check('addresses of the internet are open', ['8.8.8.8', '1.1.1.1', '2606:4700::1111'].every(a => isPublic(a, none)));

  let v = await open('/');
  check('this computer is closed until it is allowed by name', /home network/.test(v.why) && !v.rows?.length && !seen.length, JSON.stringify(v).slice(0, 300));
  for (const h of [`127.0.0.1:${site.address().port}`, `localhost:${site.address().port}`]) spawnSync(exe, ['allow', h], { env });
  check('files and the browser’s own pages are refused', (await Promise.all(['file:///etc/passwd', 'chrome://version', 'javascript:alert(1)', 'data:text/html,x', 'view-source:' + at, 'http://a:b@' + at.slice(7)].map(url => ask({ do: 'open', url })))).every(a => a.why && !a.rows && a.code === 1));
  const s = fs.statSync(`${env.XDG_RUNTIME_DIR}/heme-web/socket`), d = fs.statSync(`${env.XDG_RUNTIME_DIR}/heme-web`);
  check('only this user can reach the browser', (s.mode & 0o777) === 0o600 && (d.mode & 0o777) === 0o700);

  const b = await open('/band'), n = b.rows.findIndex(r => line(r).includes('On a band')), behind = r => new Set((b.rows[r] ?? []).filter((c, k, all) => k > 0 && k < all.length - 1).map(c => c[3]));
  check('a heading stands on its own colour, and only there', n >= 0 && behind(n).size === 1 && behind(n).has(0x7a3b1d) && !b.rows.some((r, k) => k !== n && r.some(c => c[3] === 0x7a3b1d)), JSON.stringify(b.rows.slice(0, 5)));
  v = await open('/');
  check('a page has a title and an address', v.title === 'Front & centre' && v.url === at + '/' && !v.busy, JSON.stringify([v.title, v.url, v.why]));
  check('text is text, on the grid', /Plain text with bold and a second page\./.test(text(v)) && /file_name\.txt ends here\./.test(text(v)), text(v));
  check('what nobody can see isn’t there', !/white on white|seen by nobody|covered secret|cut off/.test(text(v)) && /also kept/.test(text(v)), text(v));
  const pics = v.rows.flat().filter(c => c.length === 2).map(c => c[1]).join('');
  check('a picture is half blocks of its colours', /f800/.test(pics) && /001f/.test(pics), pics.slice(0, 80));
  check('Arabic stays in the order it is spoken', v.rows.flat().some(c => c[1] === 'مرحبا بالعالم'), JSON.stringify(v.rows.slice(-6)));
  check('wide letters take two cells', v.rows.flat().some(c => c[1].includes('日本語') && c[0] === c[1].length + 3), JSON.stringify(v.rows.flat().filter(c => c[1].includes('日'))));
  check('every row is as wide as was asked', v.rows.length === 30 && v.rows.every(r => r.reduce((n, c) => n + c[0], 0) === 60));

  const link = find(v, 'second page', 'link'), word = place(v, 'second page');
  check('a link is where its words are', link?.x === word.x && link?.y === word.y && link?.w === 11, JSON.stringify([link, word]));
  v = await ask({ do: 'click', x: word.x + 3, y: word.y, stamp: v.stamp });
  check('a touch on a link follows it', v.title === 'Two' && v.back === true, JSON.stringify([v.title, v.why]));
  v = await ask({ do: 'scroll', by: 5000, x: 5, y: 5 }); check('scrolling goes to the end', /The very end/.test(text(v)) && v.top > 150, String(v.top));
  v = await ask({ do: 'back' }); check('back', v.title === 'Front & centre' && v.forward);
  v = await ask({ do: 'forward' }); check('forward', v.title === 'Two');
  v = await ask({ do: 'view', w: 44, h: 20 }); check('another size', v.rows.length === 20 && v.w === 44);

  v = await open('/form');
  let t = find(v, 'Your name'); v = await ask({ do: 'click', x: t.x + 1, y: t.y, stamp: v.stamp });
  check('a touched field has the cursor', v.targets[v.focus - 1]?.label === 'Your name' && v.caret?.[1] === t.y, JSON.stringify([v.focus, v.caret]));
  v = await ask({ do: 'type', text: 'Ada L' }); check('typing', find(v, 'Your name')?.value === 'Ada L' && /Ada L/.test(text(v)), text(v));
  v = await ask({ do: 'key', key: 'tab' }); v = await ask({ do: 'type', text: 'hunter2' });
  check('a password is never told', v.targets[v.focus - 1]?.secret && !JSON.stringify(v).includes('hunter2') && /•{7}/.test(text(v)), text(v));
  t = v.targets.find(t => t.kind === 'tick'); v = await ask({ do: 'click', id: t.id, stamp: v.stamp }); check('a tick', v.targets.find(t => t.kind === 'tick').value === 'on' && /\[x\]/.test(text(v)), text(v));

  // An agent, step by step. `careful` says that nobody watches the finger.
  const step = q => ask({ careful: true, stamp: v.stamp, ...q });
  t = v.targets.find(t => t.kind === 'choice'); v = await step({ do: 'type', id: t.id, text: 'Japan' }); check('an agent chooses from a list', v.targets.find(t => t.kind === 'choice').value === 'Japan', v.why);
  t = v.targets.find(t => t.secret); v = await step({ do: 'type', id: t.id, text: 'x' }); check('an agent may not type a password', v.stopped === 'secret');
  t = find(v, 'Buy now'); v = await step({ do: 'click', id: t.id }); check('nor pay', v.stopped === 'pay' && v.title === 'Form' && t.pays);
  t = find(v, 'Harmless'); v = await step({ do: 'click', id: t.id }); check('but press what is harmless', v.title === 'pressed' && !v.stopped, JSON.stringify([v.title, v.why, v.stopped]));
  const here = at.slice(7);
  t = find(v, 'Send it'); v = await step({ do: 'click', id: t.id }); check('nor send a form', v.stopped === `send ${here}` && t.sends && !seen.some(s => s.startsWith('POST')), v.stopped);
  t = find(v, 'Your name'); v = await step({ do: 'type', id: t.id, text: 'Eve\nx' }); check('an agent’s line break sends nothing', find(v, 'Your name')?.value === 'Eve x' && v.title !== 'Got', JSON.stringify(find(v, 'Your name')));
  v = await step({ do: 'key', key: 'enter' }); check('nor send it with Enter', v.stopped === `send ${here}`);
  v = await step({ do: 'click', id: find(v, 'Send it').id, may: [`send ${here}`] });
  check('after a yes it is sent once', v.title === 'Got' && seen.filter(s => s.startsWith('POST')).length === 1 && seen.some(s => s.includes('who=Eve+x') && s.includes('land=Japan')), JSON.stringify([v.title, v.why, v.stopped]));

  const other = `localhost:${site.address().port}`;
  v = await open('/away'); v = await step({ do: 'click', id: find(v, 'other site').id }); check('an agent may not leave the site', v.stopped === `leave ${other}` && v.title === 'Away');
  v = await step({ do: 'click', id: find(v, 'sneaky').id }); check('also not when the page does it', v.stopped === `leave ${other}` && v.title === 'Away', JSON.stringify([v.stopped, v.title, v.why]));
  v = await step({ do: 'click', id: find(v, 'quiet').id }); check('nor send a form that way', v.stopped === `send ${here}` && v.title === 'Away', JSON.stringify([v.stopped, v.title, v.why]));
  v = await step({ do: 'open', url: `http://${other}/two` }); check('nor open another site', v.stopped === `leave ${other}`);
  v = await step({ do: 'click', id: find(v, 'sneaky').id, may: [`leave ${other}`] }); check('after a yes it goes there', v.title === 'Two' && v.url.includes(other), JSON.stringify([v.stopped, v.title, v.why]));

  // A page of its own that was allowed tries everything to get at a neighbour that wasn't.
  v = await open('/inside'); await sleep(1500); v = await ask({ do: 'view' });
  check('a page can’t reach the home: pictures, frames, fetches, sockets', !home.length && /nosocket/.test(text(v)), JSON.stringify(home) + text(v));
  check('nor by a call between browsers', packets === 0 && !seen.some(s => s.startsWith('GET /ice')), String(packets) + seen.filter(s => s.includes('/ice')));
  check('nothing is permitted, and nobody is asked', /place-denied/.test(text(v)) && /notes-denied/.test(text(v)), text(v));
  v = await open('/inward'); check('a redirect into the home is refused', !home.length && v.title !== 'home' && !/^home/m.test(text(v)), JSON.stringify([home, v.url, v.why]));
  v = await open('/file'); check('no downloads', !!v.why || !v.rows?.length, JSON.stringify(v).slice(0, 200));
  v = await open('/ask'); check('a question of a page is answered with no, and shown', v.note === 'Really?' && /said false/.test(text(v)), JSON.stringify([v.note, text(v).trim()]));

  v = await open('/pop'); v = await ask({ do: 'click', id: find(v, 'new tab').id, stamp: v.stamp }); check('a second tab is seen', v.title === 'Two', JSON.stringify([v.title, v.why]));
  v = await ask({ do: 'back' }); check('and back closes it', v.title === 'Pop', JSON.stringify([v.title, v.why]));
  v = await open('/shadow'); check('frames of other sites and shadows are read', /in the shadow/.test(text(v)) && /frame button/.test(text(v)), text(v));
  t = find(v, 'frame button'); v = await ask({ do: 'click', id: t?.id, stamp: v.stamp }); check('and pressed', /pressed inside/.test(text(v)), text(v));

  // Nobody asks again and again: the answer comes when the page changes.
  v = await open('/live'); let began = Date.now(); v = await ask({ do: 'view', wait: 20, stamp: v.stamp });
  check('a change arrives by itself', /after/.test(text(v)) && Date.now() - began > 1000 && Date.now() - began < 9000, `${Date.now() - began} ms ${text(v).trim()}`);
  began = Date.now(); let same = await ask({ do: 'view', wait: 2, stamp: v.stamp }); check('nothing new is one short word', same.same === true && !same.rows && Date.now() - began > 1500);
  began = Date.now(); const wait = ask({ do: 'view', wait: 30, stamp: v.stamp }); await sleep(600); await ask({ do: 'view' }); same = await wait; check('a newer question ends the wait', Date.now() - began < 8000);

  v = await open('/two', { who: 'two' }); check('each device has a page of its own', v.title === 'Two' && (await ask({ do: 'view' })).title === 'Live');
  for (const who of ['three', 'four']) await open('/', { who });
  check('four of them', /Four of your devices/.test((await open('/', { who: 'five' })).why ?? ''));
  await ask({ do: 'stop', who: 'two' }); check('stop closes one', /put away/.test((await ask({ do: 'view', who: 'two' })).why ?? '') && (await open('/', { who: 'five' })).title === 'Front & centre');
  spawnSync(exe, ['stop'], { env }); await sleep(800);
  check('stop ends it and leaves nothing', !fs.readdirSync(`${env.XDG_RUNTIME_DIR}/heme-web`).length && !spawnSync('pgrep', ['-f', `${dir}/run`], { encoding: 'utf8' }).stdout.trim(), fs.readdirSync(`${env.XDG_RUNTIME_DIR}/heme-web`).join());
  await open('/', undefined); spawnSync(exe, ['stop'], { env });
  env.HEME_WEB_IDLE = '3000'; await sleep(800); await open('/'); const w = ask({ do: 'view', wait: 60, stamp: 1 }); await sleep(4200);
  check('it ends when nobody does anything, also while someone watches', !fs.existsSync(`${env.XDG_RUNTIME_DIR}/heme-web/socket`) && /put away|ended/.test((await w).why ?? ''), JSON.stringify(await w).slice(0, 200));
} catch (e) { check('the test ran to its end', false, e.stack); }
spawnSync(exe, ['stop'], { env }); await sleep(500);
if (bad && fs.existsSync(env.HEME_WEB_LOG)) console.log(fs.readFileSync(env.HEME_WEB_LOG, 'utf8').slice(-3000));
fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); console.log(bad ? `${bad} went wrong` : 'all fine'); process.exit(bad ? 1 : 0);
