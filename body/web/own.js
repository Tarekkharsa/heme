/* The person's own key for OpenAI or Claude (docs/VOICE.md, "With a key of your own"; core/own_key.blood is the kernel's side).
   The key is typed on a page of the browser's own, not on Heme's screen, and stays in this file: the kernel hears only
   whose it is and its last four signs. It is kept on this device, encrypted with a key that the browser holds and gives
   to nobody, not even to this page. It leaves only for the one service it belongs to.
   Both services advise keeping a key on a server. Here it belongs to the person who sits in front of it, so there is no
   server of ours that could lose it; the page tells them to make one just for Heme, with a limit.

   A live call is the browser's own line to OpenAI (WebRTC): the microphone goes there and the voice comes back. What is
   to be done is handed over to the kernel, as words of a voice.

   Own(tell, now): `tell` gives the kernel a note, `now` lets it act at once. */
function Own(tell, now) {
  const SERVICES = {
    openai: { at: 'https://api.openai.com/v1', keys: 'https://platform.openai.com/api-keys', live: 'gpt-live-1.2', clever: 'gpt-6.2-sol', cheap: 'gpt-6-luna' },
    claude: { at: 'https://api.anthropic.com/v1', keys: 'https://platform.claude.com/settings/keys', clever: 'claude-opus-5-6', cheap: 'claude-haiku-5-5' }
  };
  const CLAUDE = { 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' };
  const canLive = isSecureContext && !!navigator.mediaDevices?.getUserMedia && !!window.RTCPeerConnection && !!window.AudioContext;
  const able = isSecureContext && !!window.crypto?.subtle && !!window.HTMLDialogElement;
  let mine = null; /* { kind, key, cheap } */

  /* Where the key lies. */
  const NAME = 'heme-own';
  const shelf = () => new Promise((yes, no) => { const r = indexedDB.open(NAME, 1); r.onupgradeneeded = () => r.result.createObjectStore('own'); r.onsuccess = () => yes(r.result); r.onerror = () => no(r.error); });
  async function on(how, f) {
    const db = await shelf();
    try { return await new Promise((yes, no) => { const t = db.transaction('own', how), r = f(t.objectStore('own')); t.oncomplete = () => yes(r?.result); t.onerror = t.onabort = () => no(t.error); }); } finally { db.close(); }
  }
  async function keep(own) {
    const lock = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']), iv = crypto.getRandomValues(new Uint8Array(12));
    const shut = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, lock, new TextEncoder().encode(own.key));
    await on('readwrite', s => s.put({ lock, iv, shut, kind: own.kind, cheap: own.cheap }, 'key'));
  }
  async function find() {
    const k = await on('readonly', s => s.get('key'));
    if (!k || !SERVICES[k.kind]) return null;
    return { kind: k.kind, cheap: !!k.cheap, key: new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: k.iv }, k.lock, k.shut)) };
  }
  const say = how => tell(`@own ${how} ${mine.kind} ${mine.key.slice(-4)} ${mine.kind === 'openai' && canLive ? 1 : 0}`);
  const found = able ? find().then(k => { mine = k; }, () => {}) : Promise.resolve();
  /* A kernel that begins knows nothing yet. */
  const born = () => { hangUp(); found.then(() => { if (mine) { say('has'); now(); } }); };
  async function forget() {
    mine = null; hangUp();
    await on('readwrite', s => s.clear()).catch(() => {});
    tell('@own gone'); now();
  }

  /* Which service a key is for, by how it begins. */
  const whose = key => /^sk-ant-admin/.test(key) || /^sk-admin-/.test(key) ? 'admin' : /^sk-ant-[\w-]{16,}$/.test(key) ? 'claude' : /^sk-[\w-]{16,}$/.test(key) ? 'openai' : '';
  const signed = own => own.kind === 'claude' ? { ...CLAUDE, 'x-api-key': own.key } : { authorization: `Bearer ${own.key}` };
  const ask = (own, path, body, wait) => fetch(SERVICES[own.kind].at + path, {
    method: body ? 'POST' : 'GET', headers: { ...signed(own), ...(body ? { 'content-type': 'application/json', ...body.more } : {}) }, body: body && JSON.stringify(body.of),
    credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(wait)
  });
  /* Looking up a model is free. A key made for a few things only may not do that, so just a clear no counts. */
  async function works(own) {
    try { const r = await ask(own, `/models/${own.kind === 'openai' ? SERVICES.openai.live : SERVICES.claude.cheap}`, null, 20000); return r.status === 401 ? 'refused' : r.status >= 500 ? 'silent' : ''; } catch { return 'silent'; }
  }

  /* The page for the key. The kernel gives its words in the person's language. */
  let page = null;
  function open(rows) {
    const [title, what, price, safe, limit, type, getOpenai, getClaude, clever, cheap, keepIt, cancel, looks, not, refused, silent, admin, drop] = rows;
    page?.remove();
    const make = (tag, text, more) => Object.assign(document.createElement(tag), { textContent: text ?? '' }, more);
    page = make('dialog', '', { id: 'own' }); page.setAttribute('aria-labelledby', 'own-title'); page.dir = 'auto';
    const form = make('form', '', { method: 'dialog', dir: /[\u0600-\u06ff]/.test(title) ? 'rtl' : 'ltr' });
    const key = make('input', '', { type: 'password', autocomplete: 'off', spellcheck: false, placeholder: type, dir: 'ltr' }); key.setAttribute('aria-label', type); key.setAttribute('data-1p-ignore', ''); key.setAttribute('data-lpignore', 'true');
    const told = make('p', '', { className: 'told' }); told.setAttribute('role', 'alert');
    const link = (text, kind) => make('a', text, { href: SERVICES[kind].keys, target: '_blank', rel: 'noopener noreferrer' });
    const choice = (text, value, on) => { const l = make('label'), i = make('input', '', { type: 'radio', name: 'how', value, checked: on }); l.append(i, make('span', text)); return l; };
    const use = make('button', keepIt, { type: 'submit', className: 'main' }), no = make('button', cancel, { type: 'button' });
    const links = make('div', '', { className: 'row' }), how = make('div', '', { className: 'row' }), last = make('div', '', { className: 'row' });
    links.append(link(getOpenai, 'openai'), link(getClaude, 'claude'));
    how.append(choice(clever, 'clever', !mine?.cheap), choice(cheap, 'cheap', !!mine?.cheap));
    last.append(use, no);
    if (mine) { const gone = make('button', drop, { type: 'button' }); gone.onclick = () => { page.close(); forget(); }; last.append(gone); }
    form.append(make('h1', title, { id: 'own-title' }), make('p', what), make('p', price), make('p', safe), make('p', limit), links, key, how, told, last);
    page.append(form); document.body.append(page);
    no.onclick = () => page.close();
    page.onclose = () => { key.value = ''; page?.remove(); page = null; };
    form.onsubmit = async ev => {
      ev.preventDefault();
      const typed = key.value.trim(), kind = whose(typed);
      if (kind === 'admin' || !kind) { told.textContent = kind ? admin : not; return; }
      const own = { kind, key: typed, cheap: form.elements.how.value === 'cheap' };
      use.disabled = true; told.textContent = looks;
      const why = await works(own);
      use.disabled = false;
      if (why) { told.textContent = why === 'refused' ? refused : silent; return; }
      if (!page) return; /* closed meanwhile */
      hangUp(); mine = own;
      await keep(own).catch(() => {}); /* a browser that keeps nothing has it until the page is closed */
      page?.close(); say('now'); now();
    };
    /* Heme takes the keys of the whole page, and here they belong to the field. */
    for (const w of ['keydown', 'keyup', 'paste', 'copy', 'beforeinput', 'pointerdown']) page.addEventListener(w, ev => ev.stopPropagation());
    page.showModal(); key.focus();
  }

  /* A question of the kernel, answered by the service. */
  async function think(prompt) {
    const own = mine, model = SERVICES[own.kind][own.cheap ? 'cheap' : 'clever'], effort = own.cheap ? 'low' : 'medium';
    let r, got;
    try {
      r = await (own.kind === 'claude'
        /* When the service declines by mistake, another of its models may answer. The small one has no such stand-in. */
        ? ask(own, '/messages', { of: { model, max_tokens: 16000, output_config: { effort }, ...(own.cheap ? {} : { fallbacks: 'default' }), messages: [{ role: 'user', content: prompt }] }, more: own.cheap ? {} : { 'anthropic-beta': 'server-side-fallback-2026-07-01' } }, 180000)
        : ask(own, '/responses', { of: { model, input: prompt, reasoning: { effort }, max_output_tokens: 16000, store: false } }, 180000));
      got = await r.json();
    } catch { return 'FAIL The service did not answer.'; }
    if (r.status === 401) return 'FAIL The service does not accept your key any more.';
    if (!r.ok) return 'FAIL ' + String(got?.error?.message ?? `error ${r.status}`).replace(/\s+/g, ' ').slice(0, 300);
    if (own.kind === 'claude') return got.stop_reason === 'refusal' ? 'FAIL The service would not answer that.' : (got.content ?? []).filter(b => b.type === 'text').map(b => b.text).join('').trim() || 'FAIL The answer was empty.';
    return (got.output ?? []).filter(o => o.type === 'message').flatMap(o => o.content ?? []).filter(c => c.type === 'output_text').map(c => c.text).join('').trim() || 'FAIL The answer was empty.';
  }

  /* The live call. The service sends pieces of words and never says that a sentence is over: these pauses decide it, in ms. */
  const PAUSE = 700, SETTLE = 1200;
  /* A handover carries no words, and they can come after it. So long the last one is waited for, and the first. */
  const LAST = 500, FIRST = 3000;
  /* At most 500 tokens go at once, and in some languages one letter is one token. */
  const LONGEST = 480;
  const ENDS = { expired: 'The live call reached its longest time. Tap talk to go on.', connection_lost: 'The live call was cut off.' };
  let call = null;
  const message = (role, text) => ({ type: 'message', role, content: [{ type: 'input_text', text }] });
  function level(sound, stream) {
    const a = sound.createAnalyser(), b = new Float32Array(a.fftSize = 1024); sound.createMediaStreamSource(stream).connect(a);
    return () => { a.getFloatTimeDomainData(b); let s = 0; for (const x of b) s += x * x; return Math.sqrt(s / b.length); };
  }
  /* The line is closed at the service too, or it would go on costing money. */
  function hangUp() {
    const c = call; if (!c) return;
    call = null; clearInterval(c.watch);
    for (const t of c.mic?.getTracks() ?? []) t.stop();
    if (c.voice) c.voice.srcObject = null;
    c.sound?.close().catch(() => {});
    const shut = () => { clearTimeout(late); c.peer?.close(); };
    const late = setTimeout(shut, c.up ? 2000 : 0);
    c.shut = shut; c.send({ type: 'session.close' });
  }
  function over(c, why) { if (call !== c) return; hangUp(); tell('@live end ' + why); now(); }
  async function begin(text) {
    hangUp();
    const own = mine; if (own?.kind !== 'openai') return;
    const cut = text.indexOf('\n'), prompt = text.slice(cut + 1);
    const c = call = { up: false, sent: 0, you: { text: '', end: 0, came: 0 }, heme: { text: '', end: 0, came: 0 }, since: [], asks: [], waits: [] };
    c.send = ev => { const s = JSON.stringify({ event_id: `h${++c.sent}`, ...ev }); if (c.line?.readyState === 'open') c.line.send(s); else if (call === c) c.waits.push(s); };
    const live = f => (...a) => { if (call === c) f(...a); };
    try {
      /* Asked for first, while the press that led here still counts. */
      c.sound = new AudioContext(); c.sound.resume().catch(() => {});
      c.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (err) {
      return over(c, err.name === 'NotAllowedError' ? 'The browser does not let Heme use the microphone. Allow it in the settings of this page, next to its address.' : err.name === 'NotFoundError' ? 'No microphone was found.' : 'The microphone could not be used: ' + err.message);
    }
    if (call !== c) return void c.mic.getTracks().forEach(t => t.stop());
    try {
      c.mic.getTracks()[0].onended = live(() => over(c, 'The microphone was taken away.'));
      const peer = c.peer = new RTCPeerConnection();
      c.voice = new Audio(); c.voice.autoplay = true; /* an element, so that the browser takes the echo out */
      let ear = level(c.sound, c.mic), mouth = () => 0;
      peer.ontrack = live(({ track }) => { const s = new MediaStream([track]); c.voice.srcObject = s; c.voice.play().catch(() => {}); mouth = level(c.sound, s); });
      peer.onconnectionstatechange = live(() => { if (peer.connectionState === 'failed') over(c, ENDS.connection_lost); });
      peer.addTrack(c.mic.getAudioTracks()[0], c.mic);
      c.line = peer.createDataChannel('oai-events');
      c.line.onopen = () => { for (const s of c.waits.splice(0)) c.line.send(s); };
      c.line.onclose = live(() => over(c, ENDS.connection_lost));
      c.line.onmessage = ({ data }) => { let ev; try { ev = JSON.parse(data); } catch { return; } if (call === c) hear(c, ev); else if (ev.type === 'session.closed') c.shut?.(); };
      await peer.setLocalDescription(await peer.createOffer());
      await new Promise(ok => { const look = () => { if (peer.iceGatheringState === 'complete') ok(); }; peer.onicegatheringstatechange = look; look(); setTimeout(ok, 1500); });
      if (call !== c) return;
      const r = await ask(own, '/live/sessions', { of: {
        session: { model: SERVICES.openai.live, instructions: prompt + '\n\nTo hand over means to delegate. Do it at once, and Heme gives you the result.',
          input: [message('developer', 'The person is on the line now. Greet them in three or four words and ask what you can do. Then pause and listen.')],
          delegation: { type: 'client' }, store: false },
        transport: { type: 'webrtc', sdp: peer.localDescription.sdp } } }, 25000);
      if (call !== c) return;
      const got = await r.json().catch(() => null);
      if (call !== c) return;
      if (r.status === 401) return over(c, 'OpenAI does not accept this key any more. Say: use my own key.');
      if (r.status === 429 || got?.error?.code === 'insufficient_quota') return over(c, 'The credit of your key is used up, or its limit is reached.');
      if (!r.ok || !got?.transport?.sdp) return over(c, got?.error?.message ? 'OpenAI: ' + String(got.error.message).slice(0, 200) : 'OpenAI did not answer. Try again.');
      await peer.setRemoteDescription({ type: 'answer', sdp: got.transport.sdp });
      let quiet = 9, says = false, was = '';
      c.watch = setInterval(live(() => {
        settle(c);
        const you = c.muted ? 0 : ear(), it = mouth(), loud = x => Math.min(255, Math.round(x * 1500)), l = `${loud(you)} ${loud(it)}`;
        quiet = it > 0.008 ? 0 : quiet + 1;
        if (says !== quiet < 6) { says = quiet < 6; tell('@live says ' + (says ? 1 : 0)); }
        if (l !== was) { was = l; tell('@live level ' + l); now(); }
      }), 100);
    } catch (err) { over(c, err.name === 'TypeError' || err.name === 'TimeoutError' ? 'OpenAI did not answer. Try again.' : 'The live call was cut off.'); }
  }
  /* A finished line goes to the kernel whole, and what the person said stays for the next handover. */
  function finish(c, who) {
    const s = c[who], text = s.text.trim(); s.text = '';
    if (!text) return;
    if (who === 'you') c.since.push({ text, end: s.end });
    tell(`@live ${who} ${text}`); now();
  }
  function hears(c, who, { delta, start_ms, end_ms }) {
    const s = c[who], other = who === 'you' ? 'heme' : 'you';
    if (c[other].end + PAUSE <= start_ms) finish(c, other);
    if (s.end + 2 * SETTLE <= start_ms) finish(c, who);
    if (call !== c) return;
    s.text += delta; s.end = end_ms; s.came = Date.now();
    tell(`@live ${who === 'you' ? 'hears' : 'speaks'} ${s.text.trim()}`); now();
  }
  function hear(c, ev) {
    if (!c.up) { c.up = true; tell('@live up'); now(); }
    if (ev.type === 'session.input_transcript.delta') hears(c, 'you', ev);
    else if (ev.type === 'session.output_transcript.delta') hears(c, 'heme', ev);
    else if (ev.type === 'session.delegation.created') { if (ev.delegation?.target === 'client') c.asks.push({ id: ev.delegation.id, at: Date.now() }); }
    else if (ev.type === 'session.closed') { finish(c, 'you'); over(c, ENDS[ev.reason] ?? 'OpenAI ended the call.'); }
    else if (ev.type === 'error') console.warn('OpenAI: ' + String(ev.error?.message ?? '').slice(0, 300));
  }
  function settle(c) {
    const t = Date.now();
    for (const who of ['you', 'heme']) if (c[who].text && t - c[who].came >= SETTLE) finish(c, who);
    const first = c.asks[0]; if (!first || call !== c) return;
    const waited = t - first.at, words = c.since.length > 0 || c.you.text.trim() !== '';
    if (words ? waited < LAST || t - c.you.came < LAST && waited < FIRST : waited < FIRST) return;
    c.asks.shift(); finish(c, 'you');
    if (call !== c) return;
    const newest = c.since.at(-1)?.end ?? 0, text = c.since.filter(l => l.end > newest - 15000).map(l => l.text).join(' ');
    c.since = []; tell(`@live ask ${first.id}\n${text}`); now();
  }
  function order(what, rest) {
    if (what === 'start') return void begin(rest);
    const c = call; if (!c) return;
    if (what === 'end') hangUp();
    else if (what === 'mute') { c.muted = rest === '1'; for (const t of c.mic?.getAudioTracks() ?? []) t.enabled = !c.muted; }
    else if (what === 'say') {
      const cut = rest.indexOf('\n'), id = rest.slice(0, cut) || null, text = rest.slice(cut + 1);
      for (let i = 0; i < text.length;) {
        /* Not in the middle of a word, where that is possible. */
        let n = Math.min(text.length, i + LONGEST); if (n < text.length) { const s = text.lastIndexOf(' ', n); if (s > i + 200) n = s + 1; }
        c.send({ type: 'session.commentary.append', delegation_id: id, content: text.slice(i, n) }); i = n;
      }
    }
  }
  addEventListener('pagehide', () => hangUp());

  return {
    able, born, quiet: hangUp, think: prompt => mine ? think(prompt) : null, has: () => !!mine,
    /* An order of the kernel: "own" for the key, "live" for the call. Its first line says what. */
    job(kind, text) {
      const cut = text.indexOf('\n'), what = text.slice(0, cut), rest = text.slice(cut + 1);
      if (kind === 'live') return order(what, rest);
      if (what === 'forget') return void forget();
      if (what === 'ask') open(rest.split('\n'));
    }
  };
}
