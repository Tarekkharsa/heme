// The pages of the lent browser: one for each device that borrows it, with cookies of its own. A page is
// a small pile of tabs, because some sites open a second one; the topmost is the one that is seen.
import { createHash } from 'node:crypto';
import { startChrome } from './chrome.mjs';
import { startGate } from './gate.mjs';
import { CH, CW, STYLES, toCells } from './cells.mjs';
import { readPng } from './png.mjs';
import { No, gone } from './own.mjs';

const PAGES = 4, TABS = 3, IDLE = 600_000, MOST = 180_000, TEXT = 4000;
const NEVER = ['geolocation', 'notifications', 'camera', 'microphone', 'midi', 'clipboard-read', 'clipboard-write', 'local-fonts', 'local-network-access', 'local-network', 'loopback-network', 'window-management', 'idle-detection', 'display-capture', 'payment-handler', 'persistent-storage', 'background-sync', 'background-fetch', 'nfc', 'storage-access'];
const sleep = t => new Promise(r => setTimeout(r, t));
const host = u => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.host.replace(/^www\./, '') : ''; } catch { return ''; } };
const KEYS = { enter: [13, 'Enter', '\r'], tab: [9, 'Tab'], back: [8, 'Backspace'], delete: [46, 'Delete'], esc: [27, 'Escape'], left: [37, 'ArrowLeft'], up: [38, 'ArrowUp'], right: [39, 'ArrowRight'], down: [40, 'ArrowDown'], pgup: [33, 'PageUp'], pgdn: [34, 'PageDown'], end: [35, 'End'], home: [36, 'Home'], space: [32, ' ', ' '] };

/// An address a person may go to, or a plain reason why not.
export function address(s) {
  if (typeof s !== 'string' || !s.trim() || s.length > 2000) throw new No('That isn’t an address.');
  const t = s.trim();
  let u; try { u = new URL(/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(t) ? t : `https://${t}`); } catch { throw new No('That isn’t an address.'); }
  if (!/^https?:$/.test(u.protocol)) throw new No('This browser only opens pages of the web: http and https.');
  // "https://bank.com@evil.net" isn't bank.com.
  if (u.username || u.password) throw new No('An address with a name and a password in it isn’t opened.');
  return u.href;
}
const FAILS = [[/NAME_NOT_RESOLVED|TUNNEL|PROXY/, 'That site can’t be reached.'], [/CERT|SSL/, 'That site can’t prove who it is, so it wasn’t opened.'], [/TIMED_OUT/, 'That site took too long.'], [/INTERNET_DISCONNECTED/, 'This computer isn’t on the internet.'], [/ABORTED/, '']];

/// What runs beside every page, where the page can't see or change it.
const inside = size => `(() => {
  const css = \`@font-face{font-family:"heme wide";src:local("Noto Sans CJK SC"),local("NotoSansCJKsc-Regular"),local("Noto Sans CJK JP"),local("PingFang SC"),local("Microsoft YaHei"),local("Droid Sans Fallback");size-adjust:${(1600 / size).toFixed(3)}%;unicode-range:U+1100-115F,U+2E80-A4CF,U+AC00-D7A3,U+F900-FAFF,U+FE30-FE6F,U+FF00-FF60,U+FFE0-FFE6,U+20000-3FFFD}
  *,*::before,*::after{font-family:"heme wide",monospace!important;font-size:${size}px!important;line-height:${CH}px!important;letter-spacing:0!important;word-spacing:0!important;font-variant:normal!important;font-feature-settings:normal!important;font-stretch:normal!important;font-size-adjust:none!important;text-shadow:none!important;hyphens:manual!important;caret-color:transparent!important;scroll-behavior:auto!important}
  sup,sub{vertical-align:baseline!important}
  input,button,select,textarea{min-height:${CH}px!important}
  input[type=checkbox],input[type=radio]{appearance:none!important;width:${CW * 3}px!important;height:${CH}px!important;min-width:${CW * 3}px!important;margin:0 ${CW}px 0 0!important;border:0!important;vertical-align:top!important}\`;
  let sheet;
  const wear = root => { try { sheet ??= (() => { const s = new CSSStyleSheet(); s.replaceSync(css); return s; })(); if (!root.adoptedStyleSheets.includes(sheet)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet]; } catch {} };
  const all = root => { wear(root); let n = 0; const walk = document.createTreeWalker(root, 1); for (let e; (e = walk.nextNode()) && n++ < 20000;) if (e.shadowRoot) all(e.shadowRoot); };
  const deepest = () => { let e = document.activeElement; while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement; return e === document.body || e === document.documentElement ? null : e; };
  globalThis.heme = { all: () => all(document), deepest, at: () => ({ top: Math.round(scrollY / ${CH}), tall: Math.ceil((document.scrollingElement?.scrollHeight ?? 0) / ${CH}), title: document.title, url: location.href }) };
  wear(document);
})()`;

/// Everything about the browser. `pages`: who borrows it → that device's page.
export class Lent {
  pages = new Map();

  async start() {
    this.gate = await startGate();
    try {
      this.chrome = await startChrome(this.gate.port, () => { this.over = true; for (const p of this.pages.values()) p.wake?.(); });
      this.chrome.on.set('', (m, p) => { if (m === 'Target.attachedToTarget') this.#arrived(p); if (m === 'Target.targetDestroyed') this.#left(p.targetId); if (m === 'Target.detachedFromTarget') this.#left(undefined, p.sessionId); });
      await this.chrome.send('Target.setDiscoverTargets', { discover: true }, undefined, 30_000);
      await this.chrome.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: 'page' }, { type: 'iframe' }, { exclude: true }] });
    } catch (e) { this.end(); throw e; }
    return this;
  }
  end() { this.over = true; this.chrome?.end(); this.gate?.end(); }

  async page(who, w, h) {
    let p = this.pages.get(who);
    if (p) return p;
    for (const [k, o] of this.pages) if (Date.now() - o.used > IDLE) await this.close(k);
    if (this.pages.size >= PAGES) throw new No('Four of your devices use this browser already.');
    p = { who, tabs: [], used: Date.now(), w, h, views: [], n: 0, line: Promise.resolve(), waits: 0 };
    this.pages.set(who, p);
    try {
      const { browserContextId } = await this.chrome.send('Target.createBrowserContext', { disposeOnDetach: true });
      p.context = browserContextId;
      await this.chrome.send('Browser.setDownloadBehavior', { behavior: 'deny', browserContextId });
      // Names this Chrome doesn't know are no loss: what isn't denied here is never answered.
      await Promise.all(NEVER.map(name => this.chrome.send('Browser.setPermission', { permission: { name }, setting: 'denied', browserContextId }).catch(() => {})));
      await this.chrome.send('Target.createTarget', { url: 'about:blank', browserContextId, width: w * CW, height: h * CH });
      for (let i = 0; i < 100 && !p.tabs.length; i++) await sleep(20);
      if (!p.tabs.length) throw new No('The browser didn’t open a page.');
      await p.tabs[0].ready;
    } catch (e) { await this.close(who); throw e; }
    return p;
  }
  async close(who) {
    const p = this.pages.get(who);
    if (!p) return;
    this.pages.delete(who); p.gone = true; p.wake?.();
    if (p.context) await this.chrome.send('Target.disposeBrowserContext', { browserContextId: p.context }).catch(() => {});
  }

  #arrived({ sessionId, targetInfo: t, waitingForDebugger }) {
    const send = (m, a, patience) => this.chrome.send(m, a, sessionId, patience);
    const p = [...this.pages.values()].find(p => p.context === t.browserContextId);
    if (t.type !== 'page' || !p || p.tabs.length >= TABS) { if (p) this.chrome.send('Target.closeTarget', { targetId: t.targetId }).catch(() => {}); else if (waitingForDebugger) send('Runtime.runIfWaitingForDebugger').catch(() => {}); return; }
    const tab = { sessionId, targetId: t.targetId, send, frames: new Map(), page: p, loading: false, sent: 0 };
    // A tab a page opens for an agent is as careful as the one it came from.
    p.tabs.push(tab); p.wake?.();
    tab.ready = this.#ready(tab, sessionId, true).catch(() => {});
  }
  /// Prepares a tab, or a frame of another site inside it, before it loads anything.
  async #ready(tab, sessionId, main) {
    const send = (m, a) => this.chrome.send(m, a, sessionId), p = tab.page, nothing = () => {};
    this.chrome.on.set(sessionId, (m, e) => this.#event(tab, sessionId, main, m, e));
    const all = [send('Page.enable'), send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: 'iframe' }, { exclude: true }] }),
      send('Fetch.enable', { patterns: [{ urlPattern: '*', resourceType: 'Document' }] }), send('Page.setInterceptFileChooserDialog', { enabled: true }).catch(nothing)];
    if (main) all.push(this.#size(tab), send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }));
    // The first page of all measures the font: how wide its letters are for their size.
    if (!this.ratio && main) { await send('Runtime.runIfWaitingForDebugger'); this.ratio = (await send('Runtime.evaluate', { returnByValue: true, expression: `(() => { const s = document.createElement('span'); s.style.cssText = 'font:100px monospace;position:absolute'; s.textContent = '0'.repeat(100); document.documentElement.append(s); const w = s.getBoundingClientRect().width / 10000; s.remove(); return w })()` })).result.value || 0.6; }
    all.push(send('Page.addScriptToEvaluateOnNewDocument', { source: inside(CW / (this.ratio || 0.6)), worldName: 'heme', runImmediately: true }));
    // A tab that waits answers some of these only once it goes on, but it takes them in this order.
    all.push(send('Runtime.runIfWaitingForDebugger'));
    await Promise.all(all);
    p.wake?.();
  }
  #size = tab => tab.send('Emulation.setDeviceMetricsOverride', { width: tab.page.w * CW, height: tab.page.h * CH, deviceScaleFactor: 1, mobile: false });

  #event(tab, sessionId, main, m, e) {
    const p = tab.page, send = (a, b) => this.chrome.send(a, b, sessionId).catch(() => {});
    if (m === 'Target.attachedToTarget') {
      if (e.targetInfo.type !== 'iframe' || tab.frames.size >= 20) return void this.chrome.send('Runtime.runIfWaitingForDebugger', {}, e.sessionId).catch(() => {});
      tab.frames.set(e.sessionId, { id: e.targetInfo.targetId, parent: main ? undefined : sessionId });
      this.#ready(tab, e.sessionId, false).catch(() => {});
    }
    else if (m === 'Target.detachedFromTarget') { tab.frames.delete(e.sessionId); this.chrome.on.delete(e.sessionId); }
    else if (m === 'Page.frameStartedLoading' && main) { tab.main ??= e.frameId; if (e.frameId === tab.main) tab.loading = true; }
    else if (m === 'Page.frameStoppedLoading' && main) { if (e.frameId === tab.main) tab.loading = false; p.wake?.(); }
    else if (m === 'Page.frameNavigated' && main && !e.frame.parentId) { tab.main = e.frame.id; tab.url = e.frame.url; }
    else if (m === 'Page.frameRequestedNavigation') { if (/^formSubmission/.test(e.reason)) tab.form = Date.now(); }
    else if (m === 'Page.screencastFrame') { send('Page.screencastFrameAck', { sessionId: e.sessionId }); p.wake?.(); }
    // Nobody may be there to answer, and a page that asks can't be left waiting. What it said is shown.
    else if (m === 'Page.javascriptDialogOpening') { if (e.type !== 'beforeunload') p.note = String(e.message).slice(0, 300); send('Page.handleJavaScriptDialog', { accept: e.type === 'alert' || e.type === 'beforeunload' }); }
    else if (m === 'Fetch.requestPaused') this.#document(tab, main, e, send);
  }
  /// A page wants to go somewhere. While an agent drives, only where a person said yes to.
  #document(tab, main, e, send) {
    const p = tab.page, to = host(e.request.url), from = host(tab.url), top = main && e.frameId === (tab.main ?? e.frameId);
    if (p.may) {
      const form = e.request.method !== 'GET' && e.request.method !== 'HEAD' || tab.form && Date.now() - tab.form < 2000;
      const why = form ? `send ${to}` : top && to && (from || p.from) && to !== (from || p.from) ? `leave ${to}` : '';
      if (why && !p.may.includes(why)) { p.stopped = why; tab.form = 0; send('Fetch.failRequest', { requestId: e.requestId, errorReason: 'Aborted' }); p.wake?.(); return; }
    }
    send('Fetch.continueRequest', { requestId: e.requestId });
  }
  #left(targetId, sessionId) {
    for (const p of this.pages.values()) {
      const i = p.tabs.findIndex(t => t.targetId === targetId || t.sessionId === sessionId);
      if (i >= 0) { this.chrome.on.delete(p.tabs[i].sessionId); p.tabs.splice(i, 1); p.wake?.(); }
    }
  }

  /// One question of a device. `left` is an AbortSignal for when nobody waits for the answer any more.
  async ask(q, left) {
    const who = String(q.who ?? '').slice(0, 100), w = q.w, h = q.h;
    if (q.do === 'stop') { await this.close(who); return { stopped: 'stop' }; }
    if (!Number.isInteger(w) || !Number.isInteger(h) || w < 16 || w > 200 || h < 4 || h > 70) throw new No('That is no size for a page.');
    const to = q.do === 'open' ? address(q.url) : '';
    if (q.do !== 'open' && !this.pages.has(who)) throw gone();
    const p = await this.page(who, w, h);
    p.wake?.('newer');
    if (q.do === 'view' && q.wait) return this.#watch(p, q, left);
    p.used = Date.now();
    // One step after the other, in the order they came.
    const turn = p.line.then(() => this.#step(p, q, to));
    p.line = turn.catch(() => {});
    return turn;
  }

  async #step(p, q, to) {
    if (p.gone || this.over) throw gone();
    p.stopped = ''; p.note = ''; p.from = host(p.tabs.at(-1)?.url ?? '');
    p.may = q.careful ? (Array.isArray(q.may) ? q.may.filter(x => typeof x === 'string') : []) : undefined;
    const tab = p.tabs.at(-1);
    if (!tab) { await this.close(p.who); throw gone(); }
    await tab.ready;
    tab.form = 0;
    if (p.w !== q.w || p.h !== q.h) { p.w = q.w; p.h = q.h; for (const t of p.tabs) await this.#size(t); }
    let why = '';
    const move = q.do !== 'view' && q.do !== 'scroll';
    if (q.do === 'open') why = await this.#go(p, tab, to);
    else if (q.do === 'back' || q.do === 'forward') {
      const { currentIndex: i, entries } = await tab.send('Page.getNavigationHistory'), next = entries[i + (q.do === 'back' ? -1 : 1)];
      if (next && /^https?:/.test(next.url)) { tab.loading = true; await tab.send('Page.navigateToHistoryEntry', { entryId: next.id }); }
      else if (q.do === 'back' && p.tabs.length > 1) await this.chrome.send('Target.closeTarget', { targetId: tab.targetId });
    }
    else if (q.do === 'reload') { tab.loading = true; await tab.send('Page.reload'); }
    else if (q.do === 'click') await this.#click(p, tab, q);
    else if (q.do === 'type') await this.#type(p, tab, q);
    else if (q.do === 'key') await this.#key(p, tab, q);
    else if (q.do === 'scroll') {
      const by = Math.max(-2000, Math.min(2000, Math.trunc(q.by) || 0)) * CH, at = this.#point(p, q.x, q.y);
      await tab.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: at.x, y: at.y, deltaX: 0, deltaY: by });
    }
    else if (q.do !== 'view') throw new No('That makes no sense here.');
    await this.#settle(p, move);
    return this.#answer(p, why);
  }

  async #go(p, tab, url) {
    if (p.may && p.from && host(url) !== p.from && !p.may.includes(`leave ${host(url)}`)) { p.stopped = `leave ${host(url)}`; return ''; }
    tab.loading = true;
    const at = Date.now(), r = await tab.send('Page.navigate', { url }, 25_000).catch(e => { if (e instanceof No) return { errorText: 'net::ERR_TIMED_OUT' }; throw e; });
    if (r.isDownload) { tab.loading = false; return 'That is a file, and this browser doesn’t fetch files.'; }
    const kept = this.gate.refused.get(new URL(url).hostname.replace(/^\[|\]$/g, ''));
    if (kept && kept.at >= at) { tab.loading = false; return kept.why; }
    if (!r.errorText) return '';
    tab.loading = false;
    return p.stopped ? '' : FAILS.find(([re]) => re.test(r.errorText))?.[1] ?? 'That site can’t be reached.';
  }
  #point = (p, x, y) => ({ x: Math.min(p.w - 1, Math.max(0, x | 0)) * CW + CW / 2, y: Math.min(p.h - 1, Math.max(0, y | 0)) * CH + CH / 2 });

  /// The thing a step is about: by its number in a view that was shown, or by the cell that was touched.
  #thing(p, q) {
    const v = p.views.find(v => v.stamp === q.stamp) ?? (q.id ? undefined : p.views.at(-1));
    if (q.id && !v) throw new No('The page has changed since. Look again.');
    const id = q.id || (v && v.w === p.w && v.h === p.h ? v.own[(q.y | 0) * v.w + (q.x | 0)] : 0);
    if (q.id && !v.targets[id - 1]) throw new No('There is nothing with that number.');
    return id ? { ...v.targets[id - 1], ref: v.refs[id - 1], sessions: v.sessions } : undefined;
  }
  /// Whether an agent may do this without a person.
  #held(p, t, doing) {
    if (!p.may || !t) return false;
    const here = host(p.tabs.at(-1)?.url ?? '');
    const why = [doing === 'type' && t.secret && 'secret', doing === 'click' && t.pays && 'pay', doing === 'click' && t.sends && `send ${t.form || here}`, doing === 'click' && t.to && `leave ${t.to}`].find(x => x && !p.may.includes(x));
    if (why) p.stopped = why;
    return !!why;
  }
  async #click(p, tab, q) {
    const t = this.#thing(p, q);
    if (this.#held(p, t, 'click')) return;
    let at = q.id ? undefined : this.#point(p, q.x, q.y);
    if (t) {
      const s = t.sessions[t.ref.frame], send = (m, a) => this.chrome.send(m, a, s.id);
      if (q.id) await send('DOM.scrollIntoViewIfNeeded', { backendNodeId: t.ref.node }).catch(() => {});
      const { quads } = await send('DOM.getContentQuads', { backendNodeId: t.ref.node }).catch(() => ({ quads: [] }));
      const box = quads.map(k => [Math.min(k[0], k[6]) + s.x, Math.min(k[1], k[3]) + s.y, Math.max(k[2], k[4]) + s.x, Math.max(k[5], k[7]) + s.y]).filter(b => b[2] > b[0] && b[3] > b[1]);
      if (!box.length) { if (q.id) throw new No('That is no longer on the page.'); }
      else if (!at) at = { x: (box[0][0] + box[0][2]) / 2, y: (box[0][1] + box[0][3]) / 2 };
      else {
        // A cell isn't exactly where the thing is. The nearest point of it is what was meant.
        const near = box.map(b => ({ x: Math.min(b[2] - 1, Math.max(b[0] + 1, at.x)), y: Math.min(b[3] - 1, Math.max(b[1] + 1, at.y)) })).sort((a, b) => Math.hypot(a.x - at.x, a.y - at.y) - Math.hypot(b.x - at.x, b.y - at.y));
        at = near[0];
      }
      // A list of choices would open in a window that nobody sees. It gets the keys instead.
      if (t.kind === 'choice') { await send('DOM.focus', { backendNodeId: t.ref.node }); return; }
    }
    if (p.may && t?.ref.frame === 0) {
      // Something may have moved over it since. An agent only presses what it was shown.
      const hit = await tab.send('DOM.getNodeForLocation', { x: Math.round(at.x), y: Math.round(at.y), includeUserAgentShadowDOM: false }).catch(() => undefined);
      if (hit && !await this.#within(tab, hit.backendNodeId, t.ref.node)) throw new No('Something lies over that.');
    }
    const mouse = (type, more) => tab.send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, ...more });
    await mouse('mouseMoved');
    await mouse('mousePressed', { button: 'left', buttons: 1, clickCount: 1 });
    await mouse('mouseReleased', { button: 'left', clickCount: 1 });
  }
  async #within(tab, a, b) {
    try {
      const [x, y] = await Promise.all([a, b].map(backendNodeId => tab.send('DOM.resolveNode', { backendNodeId })));
      const r = await tab.send('Runtime.callFunctionOn', { objectId: x.object.objectId, functionDeclaration: 'function (o) { for (let e = this; e; e = e.parentNode ?? e.host) if (e === o) return true; return o.contains(this) || this.contains?.(o) || o.labels && [...o.labels].some(l => l.contains(this)); }', arguments: [{ objectId: y.object.objectId }], returnByValue: true });
      return !!r.result.value;
    } catch { return true; }
  }
  async #type(p, tab, q) {
    const text = String(q.text ?? '').slice(0, TEXT);
    if (q.id) {
      const t = this.#thing(p, q);
      if (t.kind !== 'field' && t.kind !== 'choice') throw new No('Nothing can be typed there.');
      if (this.#held(p, t, 'type')) return;
      const s = t.sessions[t.ref.frame], send = (m, a) => this.chrome.send(m, a, s.id);
      const { object } = await send('DOM.resolveNode', { backendNodeId: t.ref.node }).catch(() => { throw new No('That is no longer on the page.'); });
      const call = (f, ...a) => send('Runtime.callFunctionOn', { objectId: object.objectId, functionDeclaration: f, arguments: a.map(value => ({ value })), returnByValue: true, userGesture: true });
      if (t.kind === 'choice') {
        const r = await call('function (s) { const all = [...this.options ?? []], k = s.trim().toLowerCase(), o = all.find(o => o.text.trim().toLowerCase() === k) ?? all.find(o => o.text.toLowerCase().includes(k)); if (!o) return false; this.value = o.value; for (const e of ["input", "change"]) this.dispatchEvent(new Event(e, { bubbles: true })); return true; }', text);
        if (!r.result.value) throw new No('There is no such choice.');
        return;
      }
      await send('DOM.focus', { backendNodeId: t.ref.node }).catch(() => { throw new No('Nothing can be typed there.'); });
      // What an agent types takes the place of what stood there.
      await call('function () { if (this.select) this.select(); else getSelection().selectAllChildren(this); }');
    }
    // An agent's line break would send the form.
    const plain = p.may ? text.replace(/[\r\n\t]+/g, ' ') : text;
    if ([...plain].length > 20) return void await tab.send('Input.insertText', { text: plain });
    for (const c of plain) {
      const code = /^[a-z0-9]$/i.test(c) ? c.toUpperCase().charCodeAt(0) : 0, k = { key: c, windowsVirtualKeyCode: code };
      await tab.send('Input.dispatchKeyEvent', { ...k, type: 'keyDown', text: c }); await tab.send('Input.dispatchKeyEvent', { ...k, type: 'keyUp' });
    }
  }
  async #key(p, tab, q) {
    const k = Object.hasOwn(KEYS, q.key) ? KEYS[q.key] : undefined;
    if (!k) throw new No('There is no such key.');
    if (p.may && (q.key === 'enter' || q.key === 'space')) {
      // Enter in a form sends it, whatever it says on its button.
      const v = p.views.at(-1), t = v?.targets[v.focus - 1];
      if (t?.form && (t.kind === 'field' || t.kind === 'button') && !p.may.includes(`send ${t.form}`)) { p.stopped = `send ${t.form}`; return; }
      if (this.#held(p, t, 'click')) return;
    }
    const e = { key: k[1], code: k[1] === ' ' ? 'Space' : k[1], windowsVirtualKeyCode: k[0], modifiers: q.shift ? 8 : 0 };
    await tab.send('Input.dispatchKeyEvent', { ...e, type: k[2] ? 'keyDown' : 'rawKeyDown', text: k[2] });
    await tab.send('Input.dispatchKeyEvent', { ...e, type: 'keyUp' });
  }

  /// Waits until a step has had its effect, but never long: what comes later is a change like any other.
  async #settle(p, move) {
    const end = Date.now() + (move ? 6000 : 400);
    await sleep(move ? 90 : 40);
    while (Date.now() < end && !p.gone && !this.over && p.tabs.at(-1)?.loading) await sleep(40);
    await p.tabs.at(-1)?.ready;
    if (move) await sleep(60);
  }

  async #look(p) {
    const tab = p.tabs.at(-1);
    if (!tab) { await this.close(p.who); throw gone(); }
    await tab.ready;
    const { frameTree } = await tab.send('Page.getFrameTree');
    tab.main = frameTree.frame.id; tab.url = frameTree.frame.url;
    const { executionContextId: contextId } = await tab.send('Page.createIsolatedWorld', { frameId: tab.main, worldName: 'heme' });
    const run = (expression, more) => tab.send('Runtime.evaluate', { expression, contextId, ...more }, 5000);
    await run('heme.all()');
    const snapOf = id => this.chrome.send('DOMSnapshot.captureSnapshot', { computedStyles: STYLES, includePaintOrder: true }, id, 8000);
    const shot = () => tab.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true }, 8000);
    const [snap, pic, at, deep, hist] = await Promise.all([snapOf(tab.sessionId), shot(), run('heme.at()', { returnByValue: true }), run('heme.deepest()'), tab.send('Page.getNavigationHistory')]);
    const frames = [{ snap, session: tab.sessionId, of: -1, node: 0 }], sessions = [{ id: tab.sessionId, x: 0, y: 0 }];
    for (const [id, f] of tab.frames) {
      const up = f.parent ? frames.findIndex(o => o.session === f.parent) : 0;
      if (up < 0) continue;
      try {
        const [s, own] = await Promise.all([snapOf(id), this.chrome.send('DOM.getFrameOwner', { frameId: f.id }, frames[up].session, 2000)]);
        const { model } = await this.chrome.send('DOM.getBoxModel', { backendNodeId: own.backendNodeId }, frames[up].session, 2000);
        frames.push({ snap: s, session: id, of: up, node: own.backendNodeId });
        sessions.push({ id, x: sessions[up].x + model.content[0], y: sessions[up].y + model.content[1] });
      } catch {}
    }
    let focus; if (deep.result.objectId) focus = { frame: 0, node: (await tab.send('DOM.describeNode', { objectId: deep.result.objectId })).node.backendNodeId };
    const c = toCells(frames, readPng(Buffer.from(pic.data, 'base64')), p.w, p.h, focus), v = at.result.value ?? {}, blank = !/^https?:/.test(tab.url);
    const view = {
      title: String(v.title ?? '').replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').trim().slice(0, 200), url: blank ? '' : String(v.url ?? tab.url).slice(0, 2000), w: p.w, h: p.h, top: v.top ?? 0, tall: v.tall ?? 0,
      busy: tab.loading, back: hist.currentIndex > 0 && /^https?:/.test(hist.entries[hist.currentIndex - 1].url) || p.tabs.length > 1, forward: hist.currentIndex + 1 < hist.entries.length,
      focus: c.focus, caret: c.caret, rows: c.rows, targets: c.targets,
    };
    // Chrome's own page about an error says less than `why` does.
    if (blank) Object.assign(view, { title: '', focus: 0, caret: undefined, rows: [], targets: [] });
    return { view, keep: { own: c.own, refs: c.refs, targets: c.targets, focus: c.focus, sessions, w: p.w, h: p.h } };
  }
  async #answer(p, why = '') {
    let seen;
    for (let i = 0; ; i++) {
      // A page that goes elsewhere in this moment is looked at again.
      try { seen = await this.#look(p); break; } catch (e) { if (i === 3 || e instanceof No && !p.tabs.length || p.gone || this.over) throw e instanceof No ? e : new No('The page couldn’t be read.'); await sleep(200); }
    }
    const { view, keep } = seen;
    // A page with very many pictures or very many links still has to fit in one answer.
    if (Buffer.byteLength(JSON.stringify(view)) > MOST) { view.targets = view.targets.slice(0, 120); if (Buffer.byteLength(JSON.stringify(view)) > MOST) view.rows = view.rows.map(r => r.map(c => c.length === 2 ? [c[0], '', 0, 0x808080] : c)); }
    if (Buffer.byteLength(JSON.stringify(view)) > MOST) throw new No('That page is too much for this screen.');
    const mark = createHash('sha256').update(JSON.stringify(view)).digest('hex');
    if (mark !== p.mark) { p.mark = mark; p.n++; }
    p.views = [...p.views.filter(v => v.stamp !== p.n), { stamp: p.n, ...keep }].slice(-6);
    return { stamp: p.n, ...view, why, note: p.note ?? '', stopped: p.stopped ?? '' };
  }

  /// Waits until the page looks different from the view the asker has. Chrome says when it painted
  /// something; between that nothing runs. A newer question ends the wait.
  async #watch(p, q, left) {
    const end = Date.now() + Math.min(100, Math.max(1, q.wait | 0)) * 1000, tab = p.tabs.at(-1);
    if (q.stamp !== p.n) { const now = p.line.then(() => this.#step(p, { ...q, careful: !!p.may, may: p.may }, '')); p.line = now.catch(() => {}); return now; }
    let newer = false, stir;
    const mine = why => { if (why) newer = true; stir?.(); };
    p.wake = mine;
    const stop = () => mine('gone'); left?.addEventListener('abort', stop);
    await tab?.send('Page.startScreencast', { format: 'jpeg', quality: 1, maxWidth: 64, maxHeight: 64 }).catch(() => {});
    try {
      while (!newer && !p.gone && !this.over && Date.now() < end) {
        await new Promise(r => { const late = setTimeout(r, end - Date.now()); stir = () => { clearTimeout(late); r(); }; });
        if (newer || p.gone || this.over || Date.now() >= end) break;
        await sleep(150);
        const now = p.line.then(() => newer ? undefined : this.#answer(p)); p.line = now.catch(() => {});
        const a = await now;
        if (a && a.stamp !== q.stamp) return a;
        // A page that never stops moving is looked at once a second.
        await Promise.race([sleep(1000), new Promise(r => { stir = r; })]);
      }
      if (this.over || p.gone) throw gone();
      return { stamp: q.stamp, same: true };
    } finally {
      left?.removeEventListener('abort', stop);
      if (p.wake === mine) { p.wake = undefined; tab?.send('Page.stopScreencast').catch(() => {}); }
    }
  }
}
