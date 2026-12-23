// From a page to cells. Chrome was told to write everything in one size of one font, whose letters are
// exactly a cell wide, so its own layout is the grid already. Where the letters stand comes from the
// page's structure, and what is around them from a picture of the page. A letter that can't be seen in
// that picture is left out: nobody, also no agent, reads something here that a person wouldn't see.
export const CW = 8, CH = 16;

const WIDE = /[\u1100-\u115f\u2e80-\u303e\u3041-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|\p{Emoji_Presentation}|[\u{20000}-\u{3fffd}]/u;
const RIGHT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefe]/, NOTHING = /^[\p{M}\p{Cf}\p{Cc}\p{Co}\p{Cs}]$/u;
export const STYLES = ['color', 'visibility', 'opacity', 'background-color', 'background-image', 'overflow-x', 'overflow-y', 'position', 'pointer-events', 'padding-left', 'padding-top', 'display'];
const [COLOR, VISIBLE, OPACITY, BACK, IMAGE, OVER_X, OVER_Y, POSITION, POINTER, PAD_X, PAD_Y, DISPLAY] = STYLES.keys();
const PICTURES = new Set(['IMG', 'CANVAS', 'VIDEO', 'svg', 'IMAGE', 'OBJECT', 'EMBED']);
const TEXTY = new Set(['', 'text', 'search', 'email', 'url', 'tel', 'number', 'password', 'date', 'time', 'month', 'week', 'datetime-local']);
// Words on a thing that costs money. A person is asked before an agent presses one.
const PAYS = /\b(pay|buy|purchase|order now|place (the |your )?order|order and|checkout|check out|subscribe|donate|book now|confirm (and|order|booking|purchase|payment)|bestellen|kaufen|bezahlen|zahlen|buchen|acheter|payer|commander|comprar|pagar|pedir|acquista|paga|ordina)\b|اشتر|ادفع|购买|支付|付款|購入|注文|支払/iu;

const clean = (s, most) => { const t = [...String(s ?? '').replace(/\s+/g, ' ').trim()].filter(c => c === ' ' || !/[\p{Cc}\p{Cf}\p{Co}\p{Cs}]/u.test(c)); return t.length > most ? t.slice(0, most - 1).join('') + '…' : t.join(''); };
const rgb = s => { const m = s.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0]; return s.startsWith('color(') ? [m[0] * 255, m[1] * 255, m[2] * 255, m[3] ?? 1] : [m[0], m[1], m[2], m[3] ?? 1]; };
const num = c => c[0] << 16 | c[1] << 8 | c[2];
const meet = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
const host = u => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.host.replace(/^www\./, '') : ''; } catch { return ''; } };

/// What a node of the page is for, or nothing.
function kindOf(name, a, click) {
  const type = (a.type ?? '').toLowerCase(), role = a.role ?? '';
  if (name === 'A' && a.href !== undefined) return 'link';
  if (name === 'TEXTAREA' || name === 'INPUT' && (TEXTY.has(type) || !/^(submit|button|reset|image|checkbox|radio|file|hidden|range|color)$/.test(type))) return 'field';
  if (name === 'SELECT') return 'choice';
  if (name === 'INPUT') return type === 'hidden' || type === 'file' ? '' : /^(checkbox|radio)$/.test(type) ? 'tick' : 'button';
  if (a.contenteditable !== undefined && a.contenteditable !== 'false' || role === 'textbox' || role === 'searchbox') return 'field';
  if (name === 'BUTTON' || name === 'SUMMARY' || role === 'button' || role === 'tab' || role === 'menuitem' || role === 'option') return 'button';
  if (role === 'link') return 'link';
  if (/^(checkbox|radio|switch)$/.test(role)) return 'tick';
  return click || a.onclick !== undefined ? 'spot' : '';
}

/// `frames`: [{snap, of, node}], the page first and then the frames that live in a process of their own,
/// each with the index of the frame it stands in and its element there. `shot` is a decoded picture.
export function toCells(frames, shot, w, h, focus) {
  const N = w * h, cell = Array.from({ length: N }, () => ({ s: '', fg: 0, seg: -1, pic: false, own: 0, set: false })), segs = [], targets = [undefined];
  const W = w * CW, H = h * CH;

  // The most common colour of a block, and whether something else is on it.
  const block = (x0, y0, x1, y1) => {
    x0 = Math.max(0, Math.round(x0)); y0 = Math.max(0, Math.round(y0)); x1 = Math.min(shot.w, Math.round(x1)); y1 = Math.min(shot.h, Math.round(y1));
    const seen = new Map(); let best = 0, most = 0, n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * shot.w + x) * shot.n, c = shot.px[i] << 16 | shot.px[i + 1] << 8 | shot.px[i + 2], k = (seen.get(c) ?? 0) + 1; seen.set(c, k); n++; if (k > most) { most = k; best = c; } }
    let ink = 0;
    for (const c of seen.keys()) ink = Math.max(ink, Math.abs((c >> 16) - (best >> 16)) + Math.abs((c >> 8 & 255) - (best >> 8 & 255)) + Math.abs((c & 255) - (best & 255)));
    return { back: best, ink, share: n ? most / n : 1 };
  };
  const mean = (x0, y0, x1, y1) => {
    const t = [0, 0, 0]; let n = 0;
    for (let y = y0; y < Math.min(y1, shot.h); y++) for (let x = x0; x < Math.min(x1, shot.w); x++) { const i = (y * shot.w + x) * shot.n; t[0] += shot.px[i]; t[1] += shot.px[i + 1]; t[2] += shot.px[i + 2]; n++; }
    return n ? t.map(v => Math.round(v / n)) : [255, 255, 255];
  };
  const over = (r, f) => { for (let y = Math.max(0, Math.round(r[1] / CH)); y < Math.min(h, Math.max(Math.round(r[3] / CH), Math.floor(r[1] / CH) + 1)); y++) for (let x = Math.max(0, Math.round(r[0] / CW)); x < Math.min(w, Math.max(Math.round(r[2] / CW), Math.floor(r[0] / CW) + 1)); x++) f(cell[y * w + x]); };
  const wipe = c => { c.s = ''; c.seg = -1; c.pic = false; c.set = false; c.dy = undefined; };

  /// Puts text on one row, from x (in pixels) on. `sure`: it was made up here, so the picture can't confirm it.
  function put(text, box, clip, fg, own, sure) {
    // A line that stands halfway between two rows goes to the lower one, as the boxes around it do.
    const mid = (box[1] + box[3]) / 2, y = Math.floor((mid + 0.75) / CH), dy = Math.max(-CH / 2, Math.min(CH / 2, Math.round(mid - CH / 2) - y * CH));
    if (y < 0 || y >= h || mid < clip[1] || mid >= clip[3]) return;
    const all = [...text], step = (box[2] - box[0]) / Math.max(1, text.length);
    if (RIGHT.test(text)) {
      const x0 = Math.max(0, Math.round(Math.max(box[0], clip[0]) / CW)), x1 = Math.min(w, Math.round(Math.min(box[2], clip[2]) / CW));
      if (x1 <= x0 || !sure && block(box[0], box[1], box[2], box[3]).ink < 24) return;
      segs.push({ text: clean(text, 400), fg, x0, x1, y });
      for (let x = x0; x < x1; x++) Object.assign(cell[y * w + x], { s: '', fg, seg: segs.length - 1, own: own || cell[y * w + x].own, set: true, dy });
      return;
    }
    let units = 0, next = 0;
    for (const c of all) {
      const left = box[0] + units * step, wide = WIDE.test(c); units += c.length;
      const mark = /\p{M}/u.test(c);
      if (mark) { const p = cell[y * w + next - 1]; if (next > 0 && p.s && p.s !== ' ' && p.s.length < 8) p.s += c; continue; }
      if (NOTHING.test(c) && !/\s/.test(c)) continue;
      const at = left + (wide ? CW : CW / 2);
      let x = Math.max(next, Math.floor(at / CW - (wide ? 0.5 : 0)));
      if (at < clip[0] || at >= clip[2] || x < 0 || x + (wide ? 1 : 0) >= w) continue;
      next = x + (wide ? 2 : 1);
      if (/\s/.test(c)) { const o = cell[y * w + x]; if (!o.set || sure) Object.assign(o, { s: ' ', fg, seg: -1, own: own || o.own, set: true, dy }); continue; }
      if (!sure && block(left, box[1], left + step * c.length, box[3] + 1).ink < 24) continue;
      Object.assign(cell[y * w + x], { s: c, fg, seg: -1, own: own || cell[y * w + x].own, set: true, dy });
      if (wide) Object.assign(cell[y * w + x + 1], { s: '\0', fg, seg: -1, own: own || cell[y * w + x + 1].own, set: true, dy });
    }
  }

  function paint(fi, di, dx, dy, clip) {
    const f = frames[fi], S = i => i === undefined || i < 0 ? '' : f.snap.strings[i], doc = f.snap.documents[di], n = doc.nodes, l = doc.layout;
    const count = n.nodeName.length, attrs = i => { const a = {}, r = n.attributes[i] ?? []; for (let k = 0; k + 1 < r.length; k += 2) a[S(r[k]).toLowerCase()] = S(r[k + 1]); return a; };
    const rare = t => new Map((t?.index ?? []).map((i, k) => [i, t.value ? S(t.value[k]) : true]));
    const values = rare(n.inputValue), texts = rare(n.textValue), clicks = rare(n.isClickable), ticked = rare(n.inputChecked), chosen = rare(n.optionSelected);
    const inner = new Map((n.contentDocumentIndex?.index ?? []).map((i, k) => [i, n.contentDocumentIndex.value[k]]));
    const base = S(doc.baseURL) || S(doc.documentURL), here = host(S(doc.documentURL));
    dx -= doc.scrollOffsetX ?? 0; dy -= doc.scrollOffsetY ?? 0;
    // Each node's box comes after its parent's, so one pass gives everyone what they inherit.
    const own = new Array(count).fill(0), form = new Array(count).fill(-1), names = new Array(count), kids = new Map(), laid = new Map();
    l.nodeIndex.forEach((ni, i) => { if (!laid.has(ni)) laid.set(ni, i); });
    const rect = i => { const b = l.bounds[i]; return [b[0] + dx, b[1] + dy, b[0] + b[2] + dx, b[1] + b[3] + dy]; };
    for (let i = 0; i < count; i++) {
      names[i] = S(n.nodeName[i]);
      const up = n.parentIndex[i];
      if (up >= 0) { own[i] = own[up]; form[i] = form[up]; if (!kids.has(up)) kids.set(up, []); kids.get(up).push(i); }
      if (names[i] === 'FORM') form[i] = i;
      if (n.nodeType[i] !== 1 || !laid.has(i)) continue;
      const a = attrs(i), kind = kindOf(names[i], a, clicks.has(i)), li = laid.get(i), r = rect(li);
      // A page that listens to clicks as a whole is not one big button.
      if (!kind || a.disabled !== undefined || kind === 'spot' && (own[up] || (r[2] - r[0]) * (r[3] - r[1]) > W * H / 3)) continue;
      targets.push({ frame: fi, node: n.backendNodeId[i], kind, i, a, doc: di, r });
      own[i] = targets.length - 1;
    }
    const said = i => { let out = ''; const go = k => { if (out.length > 200) return; if (n.nodeType[k] === 3) { const at = laid.get(k); if (at !== undefined) out += S(l.text[at]) + ' '; } else if (names[k] === 'IMG' || names[k] === 'svg') { const a = attrs(k); out += (a.alt || a['aria-label'] || '') + ' '; } for (const c of kids.get(k) ?? []) go(c); }; go(i); return clean(out, 80); };
    const option = i => { let out = ''; const go = k => { for (const c of kids.get(k) ?? []) { if (names[c] === 'OPTION') { if (chosen.has(c) || !out) out = (kids.get(c) ?? []).map(t => S(n.nodeValue[t])).join(''); if (chosen.has(c)) return true; } else if (go(c)) return true; } }; go(i); return clean(out, 200); };
    for (const t of targets) if (t && t.frame === fi && t.doc === di && !t.label) {
      const { a, i } = t, type = (a.type ?? '').toLowerCase(), input = names[i] === 'INPUT', shown = t.kind === 'field' ? '' : said(i);
      t.secret = t.kind === 'field' && (type === 'password' || /one-time-code|password|^cc-|card.?num|cvc|cvv|iban/i.test(`${a.autocomplete ?? ''} ${a.name ?? ''} ${a.id ?? ''}`));
      t.label = clean(a['aria-label'], 80) || shown || (t.kind === 'button' && input ? clean(values.get(i) || a.value || (type === 'submit' ? 'Submit' : a.alt), 80) : '') || clean(a.placeholder, 80) || clean(a.title, 80) || clean(a.name ?? a.id, 40) || (t.kind === 'link' ? clean(a.href, 60) : t.kind);
      t.value = t.kind === 'field' ? (t.secret ? '' : clean(values.get(i) ?? texts.get(i) ?? said(i), 200)) : t.kind === 'choice' ? option(i) : t.kind === 'tick' ? (ticked.has(i) || a['aria-checked'] === 'true' ? 'on' : 'off') : '';
      let to = ''; if (t.kind === 'link') { try { to = new URL(a.href, base).href; } catch {} }
      t.href = to; t.to = host(to) && host(to) !== here ? host(to) : '';
      const fa = form[i] >= 0 ? attrs(form[i]) : undefined;
      if (fa || a.form !== undefined) { try { t.form = host(new URL(a.formaction || fa?.action || base, base).href) || here; } catch { t.form = here; } }
      t.sends = !!t.form && t.kind === 'button' && (type === 'submit' || type === 'image' || names[i] === 'BUTTON' && type !== 'button' && type !== 'reset');
      t.pays = (t.kind !== 'field' && PAYS.test(t.label)) || t.kind === 'button' && form[i] >= 0 && targets.some(o => o && o.frame === fi && o.doc === di && form[o.i] === form[i] && /^cc-/.test(o.a.autocomplete ?? ''));
      t.multi = names[i] === 'TEXTAREA';
    }

    // What an ancestor cuts off, and how much of it shines through.
    const cut = new Array(count), clear = new Array(count).fill(1), style = i => l.styles[i];
    const pieces = new Map(); doc.textBoxes.layoutIndex.forEach((q, k) => { if (!pieces.has(q)) pieces.set(q, []); pieces.get(q).push(k); });
    for (let i = 0; i < count; i++) {
      const up = n.parentIndex[i], li = laid.get(i), st = li === undefined ? undefined : style(li), all = up >= 0 ? cut[up] : { flow: clip, held: clip, fixed: clip };
      clear[i] = (up >= 0 ? clear[up] : 1) * (st?.length ? Number(S(st[OPACITY])) : 1);
      let mine = all.flow; const pos = st?.length ? S(st[POSITION]) : '';
      if (pos === 'fixed') mine = all.fixed; else if (pos === 'absolute') mine = all.held;
      let inside = mine;
      if (st?.length && names[i] !== 'HTML' && names[i] !== 'BODY') {
        const r = rect(li), big = 1e9;
        const cx = S(st[OVER_X]) !== 'visible', cy = S(st[OVER_Y]) !== 'visible';
        if (cx || cy) inside = meet(mine, [cx ? r[0] : -big, cy ? r[1] : -big, cx ? r[2] : big, cy ? r[3] : big]);
      }
      cut[i] = { self: mine, flow: inside, held: pos && pos !== 'static' ? inside : all.held, fixed: all.fixed };
    }
    const order = [...l.nodeIndex.keys()].sort((a, b) => l.paintOrders[a] - l.paintOrders[b] || a - b);
    for (const i of order) {
      const ni = l.nodeIndex[i], st = style(i), name = names[ni], pseudo = name.startsWith('::'), t = targets[own[ni]];
      if (st.length && S(st[VISIBLE]) !== 'visible' || clear[ni] < 0.15) continue;
      const c = n.nodeType[ni] === 3 || pseudo ? cut[ni].flow : cut[ni].self, full = rect(i), r = meet(full, meet(c, [0, 0, W, H]));
      const shows = r[2] > r[0] && r[3] > r[1];
      if (st.length && shows && (n.nodeType[ni] === 1 || pseudo) && !S(l.text[i])) {
        const back = rgb(S(st[BACK])), image = S(st[IMAGE]) !== 'none', pic = PICTURES.has(name) || image && name !== 'HTML' && name !== 'BODY';
        const solid = back[3] * clear[ni] > 0.5 || pic || name === 'IFRAME';
        // Something painted here covers what was there, whatever that said.
        if (solid && name !== 'HTML' && name !== 'BODY') over(r, o => { wipe(o); if (S(st[POINTER]) !== 'none') o.own = own[ni]; o.pic = pic; });
        else if (own[ni] && t.i === ni && t.doc === di) over(r, o => { o.own = own[ni]; });
      }
      if (inner.has(ni)) { const c2 = meet(c, full); if (shows) paint(fi, inner.get(ni), full[0], full[1], c2); }
      else if (name === 'IFRAME' || name === 'FRAME') { const k = frames.findIndex(o => o.of === fi && o.node === n.backendNodeId[ni]); if (k > 0 && shows) paint(k, 0, full[0], full[1], meet(c, full)); }
      if (S(l.text[i])) {
        const color = st.length ? rgb(S(st[COLOR])) : [0, 0, 0, 1], fg = num(color.map(Math.round));
        for (const k of pieces.get(i) ?? []) {
          const b = doc.textBoxes.bounds[k], at = doc.textBoxes.start[k];
          put(S(l.text[i]).slice(at, at + doc.textBoxes.length[k]), [b[0] + dx, b[1] + dy, b[0] + b[2] + dx, b[1] + b[3] + dy], c, fg, own[ni], false);
        }
      }
      // Chrome keeps what is typed into a field to itself, so it is written here.
      if (t && t.i === ni && t.doc === di && t.frame === fi && shows && (name === 'INPUT' || name === 'TEXTAREA' || name === 'SELECT')) {
        const fg = num(rgb(S(st[COLOR])).map(Math.round)), px = parseFloat(S(st[PAD_X])) || 0, wide = Math.max(1, Math.floor((full[2] - full[0] - px) / CW));
        t.fg = fg;
        const line = (s, k, tone = fg) => put(s, [full[0] + px, k, full[0] + px + s.length * CW, k + CH], c, tone, own[ni], true);
        const mid = (full[1] + full[3]) / 2 - CH / 2, raw = values.get(ni) ?? texts.get(ni) ?? '';
        if (t.kind === 'tick') line(t.a.type === 'radio' ? (t.value === 'on' ? '(o)' : '( )') : t.value === 'on' ? '[x]' : '[ ]', mid);
        else if (t.kind === 'button') { const s = t.a.type === 'image' ? '' : t.label; put(s, [(full[0] + full[2]) / 2 - s.length * CW / 2, mid, (full[0] + full[2]) / 2 + s.length * CW / 2, mid + CH], c, fg, own[ni], true); }
        else if (t.kind === 'choice') { line(t.value.slice(0, Math.max(1, wide - 2)), mid); put('v', [full[2] - 2 * CW, mid, full[2] - CW, mid + CH], c, fg, own[ni], true); }
        else {
          const s = t.secret && t.a.type === 'password' ? '•'.repeat(Math.min(40, raw.length)) : raw, empty = !s, shown = empty ? clean(t.a.placeholder, 200) : s, soft = empty ? 0x808080 : fg;
          if (t.multi) {
            const rows = shown.split('\n').flatMap(x => x === '' ? [''] : x.match(new RegExp(`[^]{1,${wide}}`, 'gu'))), fit = Math.max(1, Math.floor((full[3] - full[1]) / CH)), from = empty ? 0 : Math.max(0, rows.length - fit), top = full[1] + (parseFloat(S(st[PAD_Y])) || 0);
            rows.slice(from, from + fit).forEach((x, k) => line(x, top + k * CH, soft));
            t.caret = empty ? [full[0] + px, top] : [full[0] + px + rows.at(-1).length * CW, top + (rows.length - 1 - from) * CH];
          } else { const tail = [...shown].slice(empty ? 0 : -(wide - 1)).slice(0, wide).join(''); line(tail, mid, soft); t.caret = [full[0] + px + (empty ? 0 : [...tail].length * CW), mid]; }
        }
      }
    }
  }
  paint(0, 0, 0, 0, [0, 0, W, H]);

  // The colours around the letters come from the picture. Text seldom stands exactly on a row,
  // so a row takes them from where its text is, and one without text goes on like the row above.
  const back = new Array(N), pics = new Array(N), shift = new Array(N);
  for (let y = 0; y < h; y++) {
    let last; const row = cell.slice(y * w, y * w + w), first = row.find(c => c.dy !== undefined)?.dy;
    for (let x = 0; x < w; x++) shift[y * w + x] = last = row[x].dy ?? last ?? first ?? shift[(y - 1) * w + x];
  }
  const start = shift.find(v => v !== undefined) ?? 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, c = cell[i], x0 = x * CW, y0 = y * CH;
    if (c.pic && !c.set) {
      const top = mean(x0, y0, x0 + CW, y0 + CH / 2), low = mean(x0, y0 + CH / 2, x0 + CW, y0 + CH);
      const flat = Math.max(...top.map((v, k) => Math.abs(v - low[k]))) < 6 && block(x0, y0, x0 + CW, y0 + CH).ink < 24;
      if (flat) back[i] = num(top); else pics[i] = [top, low];
    } else { const from = y0 + (shift[i] ?? start); back[i] = block(x0, from, x0 + CW, from + CH).back; }
  }
  // A field with no edge but a thin line gets a tone of its own, so that one sees where to type.
  for (let i = 0; i < N; i++) {
    const t = targets[cell[i].own];
    if (!t || back[i] === undefined || !(t.kind === 'field' || t.kind === 'choice' || t.kind === 'button') || t.fg === undefined) continue;
    const b = back[i], k = t.kind === 'button' ? 0.16 : 0.09;
    back[i] = num([16, 8, 0].map(s => Math.round((b >> s & 255) * (1 - k) + (t.fg >> s & 255) * k)));
  }

  // Numbers in the order a person reads, for what can be seen of each thing.
  const ids = new Map(), out = [];
  for (let i = 0; i < N; i++) {
    const o = cell[i].own; if (!o) continue;
    const x = i % w, y = (i - x) / w;
    if (!ids.has(o)) { if (out.length >= 300) { cell[i].own = 0; continue; } ids.set(o, out.length + 1); out.push({ t: targets[o], x0: x, y0: y, x1: x, y1: y }); }
    const v = out[ids.get(o) - 1]; v.x0 = Math.min(v.x0, x); v.x1 = Math.max(v.x1, x); v.y1 = y;
  }
  const rows = [], hex = v => (v[0] >> 3 << 11 | v[1] >> 2 << 5 | v[2] >> 3).toString(16).padStart(4, '0');
  for (let y = 0; y < h; y++) {
    const row = []; let last;
    for (let x = 0; x < w; x++) {
      const i = y * w + x, c = cell[i], sg = segs[c.seg];
      if (sg) {
        let e = x; while (e < w && cell[y * w + e].seg === c.seg) e++;
        // Half of a line read from the right would be another line.
        row.push([e - x, (e - x) * 2 > sg.x1 - sg.x0 ? sg.text : '', sg.fg, back[i] ?? 0xffffff]); last = undefined; x = e - 1; continue;
      }
      if (pics[i]) { const p = hex(pics[i][0]) + hex(pics[i][1]); if (last?.length === 2) { last[0]++; last[1] += p; } else row.push(last = [1, p]); continue; }
      const blank = !c.s || c.s === ' ', b = back[i] ?? back[i - 1] ?? 0xffffff;
      if (c.s === '\0' && last?.length === 4) { last[0]++; continue; }
      const s = c.s === '\0' || !c.s ? ' ' : c.s, fg = blank && last?.length === 4 ? last[2] : c.fg;
      if (last?.length === 4 && last[3] === b && (last[2] === fg || !last[1].trim())) { last[0]++; last[1] += s; if (!blank) last[2] = fg; } else row.push(last = [1, s, fg, b]);
    }
    rows.push(row.map(p => p.length === 4 && !p[1].trim() ? [p[0], '', p[2], p[3]] : p));
  }
  const at = out.findIndex(v => v.t.frame === focus?.frame && v.t.node === focus?.node), caret = at >= 0 ? out[at].t.caret : undefined;
  return {
    rows, focus: at + 1, caret: caret ? [Math.min(w - 1, Math.max(0, Math.round(caret[0] / CW))), Math.min(h - 1, Math.max(0, Math.floor((caret[1] + CH / 2) / CH)))] : undefined,
    targets: out.map((v, k) => {
      const all = { id: k + 1, kind: v.t.kind, x: v.x0, y: v.y0, w: v.x1 - v.x0 + 1, h: v.y1 - v.y0 + 1, label: v.t.label, value: v.t.value, to: v.t.to, form: v.t.form, secret: v.t.secret, sends: v.t.sends, pays: v.t.pays };
      for (const x in all) if (!all[x] && all[x] !== 0) delete all[x];
      return all;
    }),
    refs: out.map(v => ({ frame: v.t.frame, node: v.t.node })), own: Uint16Array.from(cell, c => ids.get(c.own) ?? 0),
  };
}
