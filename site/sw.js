/* Keeps the page of Heme on this device, so that it opens without a network too. With one, the page always comes from
   the server first: whoever opens it has the newest. Everything a person makes is kept by the page itself, not here. */
const KEEP = 'heme-page', PAGE = './';
addEventListener('install', ev => { skipWaiting(); ev.waitUntil(caches.open(KEEP).then(c => c.add(PAGE))); });
addEventListener('activate', ev => ev.waitUntil(clients.claim()));
addEventListener('fetch', ev => { if (ev.request.mode === 'navigate') ev.respondWith(page(ev)); });
async function page(ev) {
  const all = await caches.open(KEEP), there = await all.match(PAGE);
  try {
    // A network that doesn't answer in five seconds is as good as none, once there is a page here.
    const r = await fetch(ev.request, there ? { signal: AbortSignal.timeout(5000) } : {});
    if (!r.ok) return there ?? r;
    // Read whole before it is kept, so that half a page is never what opens next time.
    const body = r.clone().arrayBuffer().then(b => all.put(PAGE, new Response(b, { headers: { 'content-type': 'text/html; charset=utf-8' } })));
    ev.waitUntil(body.catch(() => {}));
    return r;
  } catch (err) { if (there) return there; throw err; }
}
/* A press on the notice of a reminder brings the page to the front, where its buttons are. */
addEventListener('notificationclick', ev => { ev.notification.close(); ev.waitUntil(clients.matchAll({ type: 'window' }).then(all => all[0]?.focus())); });
