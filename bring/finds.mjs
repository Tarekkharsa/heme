// What is on the old computer, and how to bring it. Each find knows how to turn itself into text files.
import { createHash } from 'node:crypto';
import { hostname } from 'node:os';
import * as eyes from './eyes.mjs';
import * as f from './formats.mjs';

const { HOME, CONFIG, DATA, LINUX, MAC, WINDOWS, join, env, maybe, readFile, system, Closed } = eyes;
export const KINDS = ['program', 'folder', 'notes', 'calendar', 'contacts', 'bookmarks', 'theme', 'locale'];
export const FILE = 64 << 10, ALL = 2 << 20, FILES = 800;
const NOTE = /\.(md|markdown|txt|org|text)$/i, MB = 1 << 20;

const id = (kind, at) => `${kind}-${createHash('sha256').update(`${kind}\0${at}`).digest('hex').slice(0, 12)}`;
const base = p => p.split(/[/\\]/).pop();
const bytes = b => Buffer.byteLength(b);
const text = (p, most, options) => f.decode(readFile(p, most, options));
const count = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
/// The files right in a folder that fit `match`, as whole paths.
const filesIn = (at, match) => maybe(() => eyes.using(at, { folder: true }, o => eyes.names(o, 5000).items.filter(i => !i.folder && match.test(i.name)).map(i => join(at, i.name)))) ?? [];
const foldersIn = at => maybe(() => eyes.using(at, { folder: true }, o => eyes.names(o, 2000).items.filter(i => i.folder).map(i => i.name))) ?? [];

/// Collects files up to the limits and says what stayed behind.
class Bag {
  records = []; left = []; total = 0; missed = 0;
  constructor(name) { this.name = name; }
  leave(what, why) { this.missed++; if (this.left.length < 100) this.left.push(`${f.line(what, 160)}: ${why}`); }
  add(path, body, what = path) {
    const n = bytes(body);
    if (n > FILE) this.leave(what, `it is larger than ${eyes.size(FILE)}`);
    else if (this.records.length >= FILES) this.leave(what, `there are more than ${FILES} files`);
    // Room is kept for the list of what was left behind.
    else if (this.total + n > ALL - FILE) this.leave(what, `there is more than ${eyes.size(ALL)} in all`);
    else { this.total += n; this.records.push({ path, text: body }); return true; }
    return false;
  }
  /// Lines that may not all fit: the rest is counted at the end.
  lines(path, head, lines, what) {
    let body = head, k = 0;
    for (; k < lines.length; k++) { if (bytes(body) + bytes(lines[k]) + 80 > FILE) break; body += lines[k] + '\n'; }
    if (k < lines.length) { body += `\n(${lines.length - k} more didn\'t fit)\n`; this.leave(what ?? path, `${lines.length - k} of ${lines.length} lines didn\'t fit into one file`); }
    this.add(path, body, what);
  }
  done(extra = []) {
    const now = new Date().toISOString().slice(0, 10), t = [`${this.name}, brought from ${f.line(hostname(), 40)} on ${now}.`, `${count(this.records.length, 'file')}, ${eyes.size(this.total)}. The originals were only read.`, ...extra];
    if (this.missed) t.push('', 'Left behind:', ...this.left.map(l => `- ${l}`), ...(this.missed > this.left.length ? [`- and ${this.missed - this.left.length} more`] : [])); else t.push('Nothing was left behind.');
    this.records.push({ path: `brought/${f.part(this.name)}`, text: t.join('\n') + '\n' });
    return this.records;
  }
}

function programs() {
  const out = new Map(), put = (at, name, detail) => { if (name && out.size < 500 && !out.has(name.toLowerCase())) out.set(name.toLowerCase(), { kind: 'program', name, id: at, count: 1, bytes: 0, detail }); };
  if (LINUX) for (const at of [join(DATA, 'applications'), join(DATA, 'flatpak/exports/share/applications'), system('/usr/local/share/applications'), system('/usr/share/applications'), system('/var/lib/flatpak/exports/share/applications'), system('/var/lib/snapd/desktop/applications')])
    for (const p of filesIn(at, /\.desktop$/)) { const d = maybe(() => f.desktop(text(p, 256 << 10), env.LC_MESSAGES || env.LANG || '')); if (d) put(f.line(base(p).slice(0, -8), 100), d.name, d.detail); }
  if (MAC) for (const at of ['/Applications', '/Applications/Utilities', '/System/Applications', join(HOME, 'Applications')])
    for (const n of foldersIn(at)) if (n.endsWith('.app')) put(f.line(n.slice(0, -4), 100), f.line(n.slice(0, -4), 60), '');
  if (WINDOWS) for (const at of [join(env.ProgramData ?? 'C:/ProgramData', 'Microsoft/Windows/Start Menu/Programs'), join(CONFIG, 'Microsoft/Windows/Start Menu/Programs')])
    eyes.walk(at, { depth: 4, entries: 5000, ms: 1000 }, (rel, items) => { for (const i of items) if (/\.(lnk|appref-ms)$/i.test(i.name) && !/uninstall|readme|help|website/i.test(i.name)) put(f.line(i.name.replace(/\.[^.]+$/, ''), 100), f.line(i.name.replace(/\.[^.]+$/, ''), 60), ''); });
  return [...out.values()].map(p => ({ ...p, take: () => { throw new Closed('a program stays where it is; Heme can make a widget like it or run it as a guest'); } }));
}

let known;
function people() {
  if (known) return known;
  const said = LINUX ? maybe(() => f.userDirs(text(join(CONFIG, 'user-dirs.dirs'), 65536), HOME)) ?? {} : {}, at = (key, usual) => said[key] ?? join(HOME, usual);
  return known = { Documents: at('DOCUMENTS', 'Documents'), Pictures: at('PICTURES', 'Pictures'), Music: at('MUSIC', 'Music'), Videos: at('VIDEOS', MAC ? 'Movies' : 'Videos'), Downloads: at('DOWNLOAD', 'Downloads'), Desktop: at('DESKTOP', 'Desktop') };
}
function folders() {
  const out = [];
  for (const [name, at] of Object.entries(people())) {
    let n = 0, sum = 0;
    const whole = eyes.walk(at, { depth: 12, entries: 20000, ms: 700 }, (rel, items, o) => { for (const i of items) if (i.file) { n++; sum += eyes.glance(o, i.name)?.size ?? 0; } });
    if (whole === null || !n) continue;
    out.push({ kind: 'folder', name, id: id('folder', at), count: n, bytes: sum, detail: whole ? '' : 'at least; there is more', take: () => { throw new Closed(`folders stay where they are. To see them from Heme, run at this computer: heme-bring shelves add "${at}"`); } });
  }
  return out;
}

// One look through the person's own folders serves notes, calendars and contacts.
const REPO = new Set(['.git', '.hg', '.svn', 'node_modules', 'package.json', 'Cargo.toml', 'go.mod', 'pyproject.toml', 'CMakeLists.txt', 'pom.xml']);
let seen;
function survey() {
  if (seen) return seen;
  seen = { vaults: new Map(), notes: new Map(), keep: new Set(), ics: [], vcf: [] };
  const look = (top, depth, ms, all) => {
    const inVault = p => [...seen.vaults.keys()].some(v => p === v || p.startsWith(v + '/'));
    eyes.walk(top, { depth, entries: 60000, each: 3000, ms }, (rel, items, o, raw) => {
      const here = rel ? `${top}/${rel}` : top;
      if (raw.some(i => i.name === '.obsidian')) seen.vaults.set(here, true);
      for (const i of items) if (i.file) { if (/\.ics$/i.test(i.name)) seen.ics.push(`${here}/${i.name}`); else if (/\.vcf$/i.test(i.name)) seen.vcf.push(`${here}/${i.name}`); }
      if (raw.some(i => REPO.has(i.name))) return false;
      if (inVault(here)) return;
      if (base(here) === 'Keep' && items.some(i => /\.json$/.test(i.name))) { seen.keep.add(here); return false; }
      const n = items.filter(i => i.file && NOTE.test(i.name)).length;
      if (all && !rel || n && (/^(notes?|notizen|diary|journal)$/i.test(base(here)) || here === people().Documents || here === people().Desktop || n > 2)) seen.notes.set(here, all && !rel);
      if (!all && !rel) return ['Library', 'AppData', 'snap', 'go', 'Applications', 'Games'];
    });
  };
  // Obsidian writes down where its vaults are, also those outside the home.
  const listed = maybe(() => { try { return JSON.parse(text(join(CONFIG, 'obsidian/obsidian.json'), MB)); } catch { return null; } })?.vaults ?? {};
  for (const x of Object.values(listed).slice(0, 50)) if (typeof x?.path === 'string') { const at = maybe(() => eyes.folderAt(x.path)); if (at) seen.vaults.set(at, true); }
  for (const at of eyes.readOwn('exports.json').filter(x => typeof x === 'string').slice(0, 20)) look(at, 6, 1000, true);
  look(HOME, 5, 3500, false);
  // A folder inside another one that is brought anyway isn't a find of its own.
  const tops = [...seen.notes.keys(), ...seen.vaults.keys()].sort((a, b) => a.length - b.length);
  for (const n of [...seen.notes.keys()]) if (tops.some(t => t !== n && n.startsWith(t + '/')) || seen.vaults.has(n)) seen.notes.delete(n);
  return seen;
}

function noteFolder(top, name, detail, pages = false) {
  // Everything that would come, with its size, without opening it.
  const list = [];
  let sum = 0, other = 0, damaged = 0, root;
  const whole = eyes.walk(top, { depth: 10, entries: 20000, ms: 1500 }, (rel, items, o, raw, unreadable) => {
    if (rel && raw.some(i => REPO.has(i.name) || i.name === '.obsidian')) return false;
    damaged += unreadable;
    for (const i of raw) {
      if (i.folder || i.name.startsWith('.')) continue;
      const p = rel ? `${rel}/${i.name}` : i.name, n = i.link ? 0 : eyes.glance(o, i.name)?.size ?? 0, note = NOTE.test(i.name) || pages && /\.html?$/i.test(i.name);
      if (note) { list.push(p); if (!i.link) sum += n; } else if (i.file) other++;
    }
  });
  if (!list.length) return null;
  const take = () => {
    const bag = new Bag(name), at = f.paths(), where = f.part(name.replace(/^(Notes in|Obsidian:) /, ''), 30);
    if (damaged) bag.leave(count(damaged, 'file'), 'the name is damaged');
    if (whole === false) bag.leave(top, 'the folder is too large to go through; some of it was not looked at');
    for (const p of list) {
      try {
        const body = text(p, 2 * MB, { under: root }), page = /\.html?$/i.test(p);
        bag.add(at('notes', where, ...p.replace(/\.html?$/i, '.md').split('/')), page ? f.html(body) : body, p);
      } catch (e) { if (!(e instanceof Closed)) throw e; bag.leave(p, e.message); }
    }
    return bag.done(other ? [`${count(other, 'other file')} (pictures and such) can be seen through a shelf.`] : []);
  };
  return { kind: 'notes', name, id: id('notes', top), count: list.length, bytes: sum, detail: whole === false ? `${detail}; at least` : detail,
    take: () => eyes.using(top, { folder: true }, o => { root = o; return take(); }) };
}
function notes() {
  const s = survey(), out = [];
  for (const v of s.vaults.keys()) out.push(noteFolder(v, `Obsidian: ${f.line(base(v), 40)}`, 'a folder of Markdown'));
  for (const [n, pointed] of s.notes) out.push(noteFolder(n, `Notes in ${f.line(base(n), 40)}`, pointed ? 'an export you pointed to' : 'text and Markdown', pointed));
  for (const k of s.keep) {
    const files = filesIn(k, /\.json$/i);
    out.push({ kind: 'notes', name: 'Google Keep', id: id('notes', k), count: files.length, bytes: files.length && eyes.using(k, { folder: true }, o => files.reduce((n, p) => n + (eyes.glance(o, base(p))?.size ?? 0), 0)), detail: 'an export from Google', take: () => {
      const bag = new Bag('Google Keep'), at = f.paths();
      for (const p of files) {
        try { const n = f.keep(text(p, 4 * MB)); if (n) bag.add(at('notes', 'Keep', n.title + '.md'), n.text, base(p)); else bag.leave(base(p), 'it is empty, in the bin, or no note'); } catch (e) { if (!(e instanceof Closed)) throw e; bag.leave(base(p), e.message); }
      }
      return bag.done();
    } });
  }
  return out.filter(Boolean);
}

const home = () => env.TZ?.replace(/^:/, '') || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
function calendarFind(name, at, detail, events, tasks, size, missed = []) {
  if (!events.length && !tasks.length) return null;
  return { kind: 'calendar', name, id: id('calendar', at), count: events.length + tasks.length, bytes: size, detail, take: () => {
    const zone = home(), t = f.calendarText(events, Date.now(), zone), bag = new Bag(`Calendar ${name}`), where = f.part(name, 40);
    for (const [what, why] of missed) bag.leave(what, why);
    bag.lines(`calendar/${where}/next`, `The next 30 days from ${t.today} (${zone})\n\n`, t.next.length ? t.next : ['Nothing.']);
    for (const [y, { single, again }] of [...t.years].sort((a, b) => b[0] - a[0])) {
      const head = `${name} ${y} (${zone})\n\n${again.length ? `Repeating:\n${again.join('\n').slice(0, 20000)}\n\n` : ''}`;
      // Without the notes under them more events fit.
      const fits = bytes(head) + bytes(single.join('\n')) + 100 < FILE;
      bag.lines(`calendar/${where}/${y}`, head, fits ? single : single.map(l => l.split('\n')[0]), `${name} ${y}`);
      if (!fits) bag.leave(`${name} ${y}`, 'the notes under the events, for lack of room');
    }
    if (tasks.length) bag.lines(`calendar/${where}/to-do`, `${name}: to do\n\n`, tasks.sort((a, b) => a.done - b.done).map(k => `[${k.done ? 'x' : ' '}] ${k.title}${k.due ? ` (by ${f.ymd(f.local(k.due, zone))})` : ''}`));
    return bag.done();
  } };
}
async function calendars() {
  const out = [], loose = new Map();
  const one = p => { const raw = readFile(p, 32 * MB), c = f.ics(f.decode(raw)); if (!c) throw new Closed('it isn\'t a calendar'); return { ...c, size: raw.length }; };
  const add = (p, name, detail) => { const c = maybe(() => one(p)); if (c) out.push(calendarFind(c.name || name, p, detail, c.events, c.tasks, c.size)); };
  if (LINUX) {
    const at = join(DATA, 'evolution/calendar');
    for (const d of foldersIn(at)) for (const p of filesIn(join(at, d), /\.ics$/i)) add(p, d === 'system' ? 'Personal' : 'Calendar', 'GNOME calendar');
    for (const p of filesIn(join(DATA, 'korganizer'), /\.ics$/i)) add(p, 'Personal', 'KOrganizer');
  }
  const mac = [], library = join(HOME, 'Library/Calendars');
  if (MAC) eyes.walk(library, { depth: 5 }, (rel, items) => { for (const i of items) if (/\.ics$/i.test(i.name)) mac.push(`${library}/${rel}/${i.name}`); });
  for (const p of [...mac, ...survey().ics]) { const at = p.slice(0, p.lastIndexOf('/')); (loose.get(at) ?? loose.set(at, []).get(at)).push(p); }
  for (const [at, files] of loose) {
    const events = [], tasks = [], missed = [], named = [];
    let size = 0;
    for (const p of files.slice(0, 500)) try { const c = one(p); events.push(...c.events); tasks.push(...c.tasks); size += c.size; if (c.name) named.push(c.name); } catch (e) { if (!(e instanceof Closed)) throw e; missed.push([base(p), e.message]); }
    out.push(calendarFind(files.length === 1 ? named[0] ?? f.line(base(files[0]).replace(/\.ics$/i, ''), 40) : `Files in ${f.line(base(at), 40)}`, at, count(files.length, '.ics file'), events, tasks, size, missed));
  }
  const bird = LINUX ? [join(HOME, '.thunderbird'), join(HOME, 'snap/thunderbird/common/.thunderbird'), join(HOME, '.var/app/org.mozilla.thunderbird/.thunderbird')] : MAC ? [join(HOME, 'Library/Thunderbird')] : [join(CONFIG, 'Thunderbird')];
  for (const top of bird) for (const pr of maybe(() => f.profiles(text(join(top, 'profiles.ini'), 65536))) ?? []) if (pr.relative) for (const [file, name] of [['local', 'Thunderbird'], ['cache', 'Thunderbird online calendars']]) {
    const p = join(top, pr.path, `calendar-data/${file}.sqlite`);
    try {
      const events = await eyes.database(p, ['cal_events', 'cal_properties', 'cal_recurrence', 'sqlite_master'], q => f.thunderbird(q('SELECT * FROM cal_events LIMIT 50000'), q("SELECT * FROM cal_properties WHERE key IN ('LOCATION','DESCRIPTION','STATUS') LIMIT 200000"), q('SELECT * FROM cal_recurrence LIMIT 50000')));
      out.push(calendarFind(name, p, 'Thunderbird', events, [], 0));
    } catch (e) { if (!(e instanceof Closed)) throw e; }
  }
  return out.filter(Boolean);
}

function contacts() {
  const by = new Map(), out = [];
  for (const p of survey().vcf) { const at = p.slice(0, p.lastIndexOf('/')); (by.get(at) ?? by.set(at, []).get(at)).push(p); }
  for (const [at, files] of by) {
    const all = [], missed = [];
    let size = 0;
    for (const p of files.slice(0, 3000)) try { const raw = readFile(p, 64 * MB); size += raw.length; all.push(...f.vcf(f.decode(raw))); } catch (e) { if (!(e instanceof Closed)) throw e; missed.push([base(p), e.message]); }
    if (!all.length) continue;
    const name = files.length === 1 ? f.line(base(files[0]).replace(/\.vcf$/i, ''), 40) : `Files in ${f.line(base(at), 40)}`;
    out.push({ kind: 'contacts', name, id: id('contacts', at), count: all.length, bytes: size, detail: count(files.length, '.vcf file'), take: () => {
      const bag = new Bag(`Contacts ${name}`), path = f.paths(), rest = [], one = new Set(), page = p => `${p.name}\n${p.lines.join('\n')}${p.lines.length ? '\n' : ''}`;
      for (const [what, why] of missed) bag.leave(what, why);
      for (const p of all.sort((a, b) => a.name.localeCompare(b.name))) {
        const body = page(p);
        if (one.has(body)) continue;
        one.add(body);
        // Heme's circle holds 2,000 files, so a very long list ends in shared ones.
        if (bag.records.length < FILES - 40) bag.add(path('people', p.name), body, p.name); else rest.push(body);
      }
      for (let n = 1, body = ''; rest.length; n++, body = '') { while (rest.length && bytes(body) + bytes(rest[0]) < FILE - 1) body += rest.shift() + '\n'; if (!bag.add(path('people', `more-${n}`), body)) break; }
      return bag.done(['Pictures of people were not brought.']);
    } });
  }
  return out;
}

async function bookmarks() {
  const out = [];
  const add = (name, at, links) => { if (links?.length) out.push({ kind: 'bookmarks', name, id: id('bookmarks', at), count: links.length, bytes: 0, detail: '', take: () => {
    const bag = new Bag(`Bookmarks ${name}`), path = f.paths(), by = new Map();
    let cut = 0, gone = 0;
    for (const l of links) {
      const u = f.link(l.url);
      if (!u) { gone++; continue; }
      const whole = maybeHref(l.url) === u;
      if (!whole) cut++;
      const k = l.folder.join('\0');
      (by.get(k) ?? by.set(k, []).get(k)).push(`${u}  ${l.title || new URL(u).host}${whole ? '' : '  (address shortened)'}`);
    }
    for (const [k, lines] of by) bag.lines(path('links', name, k.split('\0').join(' ')), '', lines, k.split('\0').join('/'));
    if (gone) bag.leave(count(gone, 'bookmark'), 'not a web page');
    return bag.done(cut ? [`${count(cut, 'address', 'addresses')} held a password or a long key and now lead${cut === 1 ? 's' : ''} to the start page of the site.`] : []);
  } }); };
  const seenAt = new Set();
  const foxes = LINUX ? ['.mozilla/firefox', '.config/mozilla/firefox', 'snap/firefox/common/.mozilla/firefox', '.var/app/org.mozilla.firefox/.mozilla/firefox'].map(p => join(HOME, p)) : MAC ? [join(HOME, 'Library/Application Support/Firefox')] : [join(CONFIG, 'Mozilla/Firefox')];
  for (const top of foxes) { const list = maybe(() => f.profiles(text(join(top, 'profiles.ini'), 65536))) ?? []; for (const p of list) if (p.relative) {
    const at = join(top, p.path, 'places.sqlite');
    if (seenAt.has(at)) continue;
    seenAt.add(at);
    // This file also holds the history. Only bookmarks, and the addresses that belong to one, are asked for.
    try { add(list.length > 1 && !/^default/.test(p.name) ? `Firefox ${p.name}` : 'Firefox', at, await eyes.database(at, ['moz_bookmarks', 'moz_places', 'sqlite_master'], q => f.firefox(q('SELECT id, type, fk, parent, title, guid FROM moz_bookmarks LIMIT 100000'), q('SELECT p.id, p.url FROM moz_places p WHERE p.id IN (SELECT fk FROM moz_bookmarks WHERE type = 1)')))); } catch (e) { if (!(e instanceof Closed)) throw e; }
  } }
  const L = { Chrome: ['.config/google-chrome', '.var/app/com.google.Chrome/config/google-chrome'], Chromium: ['.config/chromium', 'snap/chromium/common/chromium', '.var/app/org.chromium.Chromium/config/chromium'], Brave: ['.config/BraveSoftware/Brave-Browser', '.var/app/com.brave.Browser/config/BraveSoftware/Brave-Browser'], Edge: ['.config/microsoft-edge', '.var/app/com.microsoft.Edge/config/microsoft-edge'], Vivaldi: ['.config/vivaldi'] };
  const M = { Chrome: ['Google/Chrome'], Chromium: ['Chromium'], Brave: ['BraveSoftware/Brave-Browser'], Edge: ['Microsoft Edge'], Vivaldi: ['Vivaldi'], Arc: ['Arc/User Data'] };
  const W = { Chrome: ['Google/Chrome/User Data'], Chromium: ['Chromium/User Data'], Brave: ['BraveSoftware/Brave-Browser/User Data'], Edge: ['Microsoft/Edge/User Data'], Vivaldi: ['Vivaldi/User Data'] };
  const top = LINUX ? HOME : MAC ? join(HOME, 'Library/Application Support') : env.LOCALAPPDATA ?? join(HOME, 'AppData/Local');
  // The profile folders are tried by name, so that nothing else in there is even listed.
  for (const [name, tops] of Object.entries(LINUX ? L : MAC ? M : W)) for (const t of tops) for (const pr of ['Default', ...Array.from({ length: 9 }, (_, i) => `Profile ${i + 1}`)]) {
    const at = join(top, t, pr, 'Bookmarks'), links = maybe(() => { try { return f.chromium(text(at, 32 * MB)); } catch (e) { if (e instanceof Closed) throw e; return null; } });
    add(pr === 'Default' ? name : `${name} ${pr}`, at, links);
  }
  if (MAC) { const at = join(HOME, 'Library/Safari/Bookmarks.plist'), t = maybe(() => f.plist(readFile(at, 64 * MB))); if (t) add('Safari', at, f.safari(t)); }
  return out;
}
const maybeHref = u => { try { return new URL(String(u).trim()).href; } catch { return ''; } };

const setting = (schema, key) => { const b = LINUX ? eyes.run('gsettings', ['get', schema, key]) : null; return b ? f.line(b.toString()).replace(/^'(.*)'$/, '$1') : ''; };
const ACCENTS = { blue: 0x3584e4, teal: 0x2190a4, green: 0x3a944a, yellow: 0xc88800, orange: 0xed5b00, red: 0xe62d42, pink: 0xd56199, purple: 0x9141ac, slate: 0x6f8396 };
const hex = c => '#' + c.toString(16).padStart(6, '0');
function theme() {
  let light, accent, paper = '', from = '';
  if (LINUX) {
    const g = f.ini(maybe(() => text(join(CONFIG, 'gtk-4.0/settings.ini'), 65536)) ?? maybe(() => text(join(CONFIG, 'gtk-3.0/settings.ini'), 65536)) ?? '').Settings ?? {}, k = f.ini(maybe(() => text(join(CONFIG, 'kdeglobals'), 262144)) ?? '');
    const scheme = setting('org.gnome.desktop.interface', 'color-scheme'), look = setting('org.gnome.desktop.interface', 'gtk-theme') || g['gtk-theme-name'] || '';
    const rgb = s => { const m = /^(\d{1,3}),(\d{1,3}),(\d{1,3})/.exec(s ?? ''); return m ? (m[1] & 255) << 16 | (m[2] & 255) << 8 | m[3] & 255 : undefined; };
    const back = rgb(k['Colors:Window']?.BackgroundNormal);
    if (scheme) light = !/dark/.test(scheme); else if (g['gtk-application-prefer-dark-theme'] !== undefined) light = !/^(1|true)$/i.test(g['gtk-application-prefer-dark-theme']); else if (back !== undefined) light = f.hue(back).l > 0.5;
    if (/dark/i.test(look)) light = false;
    accent = ACCENTS[setting('org.gnome.desktop.interface', 'accent-color')] ?? rgb(k.General?.AccentColor) ?? rgb(k['Colors:Selection']?.BackgroundNormal);
    from = scheme || look ? 'GNOME' : back !== undefined ? 'KDE' : '';
    const uri = setting('org.gnome.desktop.background', light ? 'picture-uri' : 'picture-uri-dark') || setting('org.gnome.desktop.background', 'picture-uri');
    if (uri.startsWith('file:///')) try { paper = decodeURIComponent(uri.slice(7)); } catch {}
  } else if (MAC) {
    const p = maybe(() => f.plist(readFile(join(HOME, 'Library/Preferences/.GlobalPreferences.plist'), 4 * MB))) ?? {};
    light = p.AppleInterfaceStyle !== 'Dark';
    accent = { '-1': ACCENTS.slate, 0: ACCENTS.red, 1: ACCENTS.orange, 2: ACCENTS.yellow, 3: ACCENTS.green, 4: ACCENTS.blue, 5: ACCENTS.purple, 6: ACCENTS.pink }[p.AppleAccentColor] ?? ACCENTS.blue;
    from = 'macOS';
  } else { paper = join(CONFIG, 'Microsoft/Windows/Themes/TranscodedWallpaper'); from = 'Windows'; }
  const wallpaper = paper ? maybe(() => eyes.using(paper, {}, o => f.colours(eyes.picture(o, 48, 48).rows))) ?? [] : [];
  if (light === undefined && accent === undefined && !wallpaper.length) return [];
  const near = f.closest({ light, accent, wallpaper }), lit = light === undefined ? '' : light ? 'light' : 'dark';
  const detail = [lit, accent !== undefined && `accent ${hex(accent)}`, wallpaper.length && `wallpaper ${wallpaper.map(hex).join(' ')}`, `closest here: ${near}`].filter(Boolean).join(', ');
  return [{ kind: 'theme', name: from ? `The look of ${from}` : 'The look', id: id('theme', from), count: 1, bytes: 0, detail, take: () => { const bag = new Bag('The look'); bag.add('system/theme', near); return bag.done([`It was: ${detail}.`]); } }];
}

function locale() {
  const file = p => maybe(() => f.ini(text(system(p), 65536))[''])  ?? {}, sys = { ...file('/etc/default/locale'), ...file('/etc/locale.conf') }, bare = v => (v ?? '').replace(/^"|"$/g, '').split('.')[0].replace('_', '-');
  const pick = (...k) => k.map(x => bare(env[x] || sys[x])).find(x => x && x !== 'C' && x !== 'POSIX') ?? Intl.DateTimeFormat().resolvedOptions().locale;
  const language = pick('LC_ALL', 'LC_MESSAGES', 'LANG'), times = pick('LC_ALL', 'LC_TIME', 'LANG');
  const zone = env.TZ?.replace(/^:/, '') || (LINUX && f.line(maybe(() => text(system('/etc/timezone'), 200)) ?? '')) || home(), told = setting('org.gnome.desktop.interface', 'clock-format');
  let hours = 24;
  try { if (/h1/.test(new Intl.DateTimeFormat(times, { hour: 'numeric' }).resolvedOptions().hourCycle)) hours = 12; } catch {}
  if (/^(12|24)h$/.test(told)) hours = parseInt(told);
  const sources = [...setting('org.gnome.desktop.input-sources', 'sources').matchAll(/\('xkb', '([\w+-]+)'\)/g)].map(m => m[1]).join(' ');
  const keys = sources || (LINUX ? bare(file('/etc/default/keyboard').XKBLAYOUT || file('/etc/vconsole.conf').XKBLAYOUT || file('/etc/vconsole.conf').KEYMAP).replace(/,/g, ' ') : '');
  const lines = [`language ${f.line(language, 40)}`, `zone ${f.line(zone, 60)}`, `hours ${hours}`, ...(keys ? [`keyboard ${f.line(keys, 60)}`] : [])];
  return [{ kind: 'locale', name: 'Language and time', id: id('locale', ''), count: lines.length, bytes: 0, detail: lines.join(', '), take: () => { const bag = new Bag('Language and time'); bag.add('system/locale', lines.join('\n') + '\n'); return bag.done(); } }];
}

export const FINDERS = { program: programs, folder: folders, notes, calendar: calendars, contacts, bookmarks, theme, locale };
