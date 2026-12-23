/* The guard: a service worker that keeps the page this device started with, and never takes another
   one without a yes. It works offline, and asks the server only whether its page is still the same.
   What it can't do: browsers fetch this very file again from the server, so a server that is set on
   it can replace the guard too. docs/ANYWHERE.md says what follows from that. */
const LOADER = '@LOADER@';
const POLICY = "@POLICY@";
const PIN = 'heme-pin', SHELL = 'heme-shell-' + LOADER.slice(0, 16);
const EXTRA = ['/manifest.webmanifest', '/icon-180.png', '/icon-192.png', '/icon-512.png'];
const HEX = /^[0-9a-f]{64}$/, plain = { credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store' };
/* The browser itself refuses an answer that doesn't have this hash. */
const only = hex => 'sha256-' + btoa(String.fromCharCode(...hex.match(/../g).map(h => parseInt(h, 16))));
const html = body => new Response(body, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': POLICY } });

addEventListener('install', ev => ev.waitUntil((async () => {
  const shell = await caches.open(SHELL);
  await shell.put('/', html(await good(await fetch('/', { ...plain, integrity: only(LOADER) })).arrayBuffer()));
  await Promise.all(EXTRA.map(async f => shell.put(f, good(await fetch(f, plain)))));
})()));
/* A new guard waits until the old one's pages are closed. The page that was kept stays kept. */
addEventListener('activate', ev => ev.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('heme-shell-') && name !== SHELL) await caches.delete(name);
})()));
const good = r => { if (!r.ok) throw Error(`the server answered ${r.status}`); return r; };

/* What is remembered: `page` the hash of the kept page, `offer` that of another one the server has,
   `refused` those that were turned down. One change at a time. */
let line = Promise.resolve();
const change = f => line = line.catch(() => {}).then(async () => { const pin = await caches.open(PIN), s = await recall(); const r = await f(s, pin); await pin.put('/state', Response.json(s)); return r ?? s; });
const recall = async () => { const r = await (await caches.open(PIN)).match('/state'); return { page: '', offer: '', refused: [], ...(r ? await r.json() : {}) }; };

const check = () => change(async s => {
  const { page } = await good(await fetch('/version.json', { ...plain, signal: AbortSignal.timeout(10000) })).json();
  if (HEX.test(page)) s.offer = page === s.page ? '' : page;
});
const take = page => change(async (s, pin) => {
  if (!HEX.test(page)) throw Error('that is not a hash');
  const body = await good(await fetch(`/p/${page}.txt`, { ...plain, integrity: only(page) })).arrayBuffer();
  await pin.put('/page', html(body));
  s.page = page; s.offer = ''; s.refused = [];
});
const keep = page => change(s => { s.refused = [...s.refused.filter(p => p !== page), page].slice(-50); });

/* The kept page, or nothing when there is none or it isn't what it was. */
async function kept() {
  const { page } = await recall(), r = page && await (await caches.open(PIN)).match('/page');
  if (!r) return null;
  const body = await r.arrayBuffer(), sum = new Uint8Array(await crypto.subtle.digest('SHA-256', body));
  return [...sum].map(b => b.toString(16).padStart(2, '0')).join('') === page ? body : null;
}
const shell = async at => (await (await caches.open(SHELL)).match(at)) ?? fetch(at, plain);

async function open(ev, url) {
  const s = await recall();
  if (url.searchParams.has('about') || s.offer && !s.refused.includes(s.offer)) return shell('/');
  const body = await kept();
  if (!body) return shell('/');
  /* Only after the page is open, so that a slow or missing server never holds it up. */
  ev.waitUntil(check().catch(() => {}));
  return html(body);
}
addEventListener('fetch', ev => {
  const url = new URL(ev.request.url);
  if (url.origin !== location.origin || ev.request.method !== 'GET') return;
  if (ev.request.mode === 'navigate' && url.pathname === '/') ev.respondWith(open(ev, url));
  else if (EXTRA.includes(url.pathname)) ev.respondWith(shell(url.pathname));
});
/* A press on the notice of a reminder brings the page to the front, where its buttons are. */
addEventListener('notificationclick', ev => { ev.notification.close(); ev.waitUntil(clients.matchAll({ type: 'window' }).then(all => all[0]?.focus())); });
/* The loader's questions. */
addEventListener('message', ev => {
  const { does, page } = ev.data ?? {}, port = ev.ports[0], jobs = { check, recall, take: () => take(page), keep: () => keep(page), copy: async () => ({ body: await kept() }) };
  if (!port || !Object.hasOwn(jobs, does)) return;
  ev.waitUntil(jobs[does]().then(ok => port.postMessage({ ok }), err => port.postMessage({ why: err.message })));
});
