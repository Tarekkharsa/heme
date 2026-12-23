// Lets Heme look into folders the person chose, and nowhere else. Read-only. Every answer is one JSON
// record; docs/BRING.md has them.
import { createHash } from 'node:crypto';
import * as eyes from './eyes.mjs';
import { line } from './formats.mjs';

const { Closed } = eyes;
const PAGE = 400, SCAN = 200000, HITS = 200, PIECE = 131072, WHOLE = 8 << 20;

export function shelves() {
  const names = new Set();
  return eyes.readOwn('shelves.json').filter(s => typeof s?.name === 'string' && typeof s?.path === 'string' && s.name === line(s.name, 60) && s.name && !names.has(s.name) && names.add(s.name)).slice(0, 100);
}
/// Puts a folder on offer. Called only for the person at this computer.
export function addShelf(path, name) {
  const at = eyes.folderAt(path), all = shelves();
  if (at === '/' || /^[A-Za-z]:\\?$/.test(at)) throw new Closed('a whole computer can\'t be a shelf; choose a folder');
  const there = all.find(s => s.path === at);
  if (there) throw new Closed(`it is a shelf already, called ${there.name}`);
  const first = line(name ?? at.split(/[/\\]/).pop(), 60) || 'Shelf';
  let own = first;
  for (let n = 2; all.some(s => s.name === own); n++) own = `${first} ${n}`;
  if (name && own !== first) throw new Closed(`there is a shelf called ${first} already`);
  eyes.writeOwn('shelves.json', [...all, { name: own, path: at }]);
  return { name: own, path: at };
}
export function removeShelf(name) {
  const all = shelves(), left = all.filter(s => s.name !== name);
  if (left.length === all.length) throw new Closed(`there is no shelf called ${line(name, 60)}`);
  eyes.writeOwn('shelves.json', left);
}

function clean(rel) {
  if (typeof rel !== 'string' || rel.length > 4096 || /[\0-\x1f\x7f-\x9f]/.test(rel)) throw new Closed('it isn\'t there');
  if (rel === '') return rel;
  if (rel.split('/').some(p => !p || p[0] === '.')) throw new Closed('it isn\'t there');
  return rel;
}
const whole = (n, from, to, usual) => { if (n === undefined && usual !== undefined) return usual; if (!Number.isSafeInteger(n) || n < from || n > to) throw new Closed('the question makes no sense'); return n; };

/// Opens the shelf's folder. It must still be the very folder that was put on offer.
function onShelf(name, f) {
  const s = typeof name === 'string' && shelves().find(x => x.name === name);
  if (!s) throw new Closed('there is no such shelf');
  return eyes.using(s.path, { folder: true }, root => { if (root.real !== s.path) throw new Closed('the folder of this shelf has moved'); return f(root); });
}
const at = (root, rel, folder, f) => rel === '' && folder ? f(root) : eyes.using(rel, { folder, under: root }, f);
/// What may be shown of a folder: no hidden files, links, pipes, devices, or names on the deny list.
const shown = (root, rel, items) => items.filter(i => (i.folder || i.file) && i.name[0] !== '.' && !eyes.denied(eyes.join(root.real, rel, i.name), i.folder));

const numeric = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const order = (a, b) => b.folder - a.folder || numeric.compare(a.name, b.name) || (a.name < b.name ? -1 : 1);
const entry = (name, folder, s) => ({ name, dir: folder, size: folder ? 0 : s.size, at: Math.max(0, Math.floor(s.mtimeMs / 1000)) });
const TEXT = 180000;

const doing = {
  shelves: () => ({ shelves: shelves().map(s => ({ name: s.name, here: eyes.maybe(() => eyes.using(s.path, { folder: true }, o => o.real === s.path)) ?? false })) }),
  list({ shelf, path = '', from }) {
    path = clean(path); from = whole(from, 0, SCAN, 0);
    return onShelf(shelf, root => at(root, path, true, o => {
      const { items, unreadable, cut } = eyes.names(o, SCAN), all = shown(root, path, items).sort(order), out = [];
      let k = from, room = TEXT, lost = 0;
      for (; k < all.length && out.length < PAGE && room > 0; k++) {
        const s = eyes.glance(o, all[k].name);
        // Gone meanwhile, or another drive is mounted there.
        if (!s || s.dev !== Number(o.stat.dev) || (all[k].folder ? !s.isDirectory() : !s.isFile())) { lost++; continue; }
        out.push(entry(all[k].name, all[k].folder, s)); room -= Buffer.byteLength(all[k].name) + 60;
      }
      return { path, from, next: k < all.length ? k : 0, total: all.length, hidden: items.length - all.length + unreadable + lost, cut, stamp: eyes.stamp(o.stat), items: out };
    }));
  },
  find({ shelf, words }) {
    if (typeof words !== 'string' || words.length > 200) throw new Closed('the question makes no sense');
    const flat = s => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase(), want = flat(line(words)).split(' ').filter(Boolean), out = [];
    if (!want.length) return { words, items: [], more: false };
    return onShelf(shelf, root => {
      let room = TEXT, full = false;
      const all = eyes.walk(root.real, { depth: 30, entries: SCAN, ms: 4000 }, (rel, items, o) => {
        if (full) return false;
        const above = flat(rel);
        for (const i of shown(root, rel, items)) {
          const name = flat(i.name);
          // The name itself must hold a word; the folders above it may hold the others.
          if (!want.some(w => name.includes(w)) || !want.every(w => name.includes(w) || above.includes(w))) continue;
          const s = eyes.glance(o, i.name);
          if (!s || s.dev !== Number(o.stat.dev)) continue;
          if (out.length >= HITS || room <= 0) { full = true; return false; }
          const { name: _, ...rest } = entry(i.name, i.folder, s);
          out.push({ path: rel ? `${rel}/${i.name}` : i.name, ...rest }); room -= Buffer.byteLength(rel + i.name) + 60;
        }
      });
      return { words, items: out, more: full || all === false };
    });
  },
  read({ shelf, path, at: from, n }) {
    path = clean(path); from = whole(from, 0, Number.MAX_SAFE_INTEGER, 0); n = whole(n, 1, PIECE, 65536);
    return onShelf(shelf, root => at(root, path, false, o => {
      const size = Number(o.stat.size);
      if (from > size) throw new Closed('the file is shorter than that now');
      const data = eyes.readAt(o, from, Math.min(n, size - from)), last = from + data.length >= size;
      // The last piece says what the whole file adds up to, so that the reader can tell it has it right.
      const sum = last && size <= WHOLE ? createHash('sha256').update(eyes.readAt(o, 0, size)).digest('hex') : '';
      if (!eyes.unchanged(o) || data.length < Math.min(n, size - from)) throw new Closed('it is changing right now');
      return { path, at: from, n: data.length, size, last, stamp: eyes.stamp(o.stat), sum, data: data.toString('base64') };
    }));
  },
  picture({ shelf, path, w, h }) {
    path = clean(path); w = whole(w, 1, 200); h = whole(h, 1, 200);
    return onShelf(shelf, root => at(root, path, false, o => {
      const p = eyes.picture(o, w, h);
      if (!eyes.unchanged(o)) throw new Closed('it is changing right now');
      return { path, w: p.w, h: p.h, width: p.width, height: p.height, stamp: eyes.stamp(o.stat), rows: p.rows };
    }));
  },
};
export function answer(question) {
  let q;
  try { q = JSON.parse(question); } catch { throw new Closed('the question makes no sense'); }
  if (!q || typeof q !== 'object' || !Object.hasOwn(doing, q.do)) throw new Closed('the question makes no sense');
  return doing[q.do](q);
}
