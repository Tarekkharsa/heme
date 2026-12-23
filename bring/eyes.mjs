// The only file here that touches the disk or starts a program. Nothing is ever written except this
// program's own two small lists and a private copy of a database, which is removed again.
import * as fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { denyList, looksLikeKey } from './deny.mjs';

const C = fs.constants;
export const LINUX = process.platform === 'linux', MAC = process.platform === 'darwin', WINDOWS = process.platform === 'win32';
export const join = path.join, env = process.env;
export const HOME = path.resolve(homedir());
// The tests put a made-up system under this folder.
const ROOT = env.HEME_BRING_ROOT ? path.resolve(env.HEME_BRING_ROOT) : '';
export const system = p => ROOT + p;
const xdg = (name, usual) => env[name] && path.isAbsolute(env[name]) ? path.resolve(env[name]) : join(HOME, usual);
export const CONFIG = WINDOWS ? env.APPDATA ?? join(HOME, 'AppData/Roaming') : MAC ? join(HOME, 'Library/Application Support') : xdg('XDG_CONFIG_HOME', '.config');
export const DATA = xdg('XDG_DATA_HOME', '.local/share');
const real = p => { try { return fs.realpathSync.native(p); } catch { return p; } };

export const denied = denyList([
  ...[[HOME, '~'], ...(LINUX ? [[CONFIG, '~/.config'], [DATA, '~/.local/share']] : [])].flatMap(([at, name]) => [[at, name], [real(at), name]]),
  [ROOT, ''], [ROOT && real(ROOT), ''],
]);

/// Something that wasn't opened, and why, in words for the person.
export class Closed extends Error {}
const why = e => e instanceof Closed ? e : new Closed(
  { ENOENT: 'it isn\'t there', ENOTDIR: 'it isn\'t there', EACCES: 'this computer doesn\'t allow it', EPERM: 'this computer doesn\'t allow it', ELOOP: 'it is a link', ENAMETOOLONG: 'its name is too long' }[e.code] ?? 'it can\'t be read');
const check = (p, folder) => { const no = denied(p, folder); if (no) throw new Closed(no); };

/// Where an open file really is, and on which mount. Asked of the open file, so nobody can swap it meanwhile.
function whereIs(fd, asked) {
  if (LINUX) return { real: fs.readlinkSync(`/proc/self/fd/${fd}`), mount: fs.readFileSync(`/proc/self/fdinfo/${fd}`, 'utf8').match(/mnt_id:\s*(\d+)/)?.[1] };
  const real = fs.realpathSync.native(asked), a = fs.lstatSync(real, { bigint: true }), b = fs.fstatSync(fd, { bigint: true });
  if (a.ino !== b.ino || a.dev !== b.dev) throw new Closed('it is changing right now');
  return { real, mount: String(b.dev) };
}

/// Opens a file or folder for reading, never a device or pipe, and gives {fd, real, mount, stat}.
/// With `under` (an open folder and a path in it) the result must be exactly there: no links, no other drive.
function open(p, { folder = false, under } = {}) {
  if (under && (path.isAbsolute(p) || p.split(/[/\\]/).some(x => x === '..' || x === '.' || x === '') || !LINUX && !WINDOWS && p.includes('\\'))) throw new Closed('it isn\'t there');
  const at = under ? join(under.real, p) : p;
  if (under && WINDOWS && /[:~]|[. ](\/|$)|(^|\/)(con|prn|aux|nul|com\d|lpt\d)(\.|\/|$)/i.test(p)) throw new Closed('it isn\'t there');
  check(at, folder);
  const ask = under && LINUX ? `/proc/self/fd/${under.fd}/${p}` : at;
  let fd;
  try {
    // Opening some devices does something, so they are not even opened. What counts is the check after.
    const s = under ? fs.lstatSync(ask) : fs.statSync(ask);
    if (folder ? !s.isDirectory() : !s.isFile()) throw new Closed(s.isSymbolicLink() ? 'it is a link' : folder ? 'it isn\'t a folder' : 'it isn\'t a file');
    fd = fs.openSync(ask, C.O_RDONLY | (C.O_NONBLOCK ?? 0) | (C.O_NOCTTY ?? 0) | (folder ? C.O_DIRECTORY ?? 0 : 0) | (under ? C.O_NOFOLLOW ?? 0 : 0));
    const stat = fs.fstatSync(fd, { bigint: true });
    if (folder ? !stat.isDirectory() : !stat.isFile()) throw new Closed(folder ? 'it isn\'t a folder' : 'it isn\'t a file');
    const { real, mount } = whereIs(fd, at);
    if (under && mount !== under.mount) throw new Closed('it is on another drive, which can be a shelf of its own');
    if (under && real !== at) throw new Closed('it is a link');
    check(real, folder);
    if (!folder) {
      const head = Buffer.alloc(64);
      if (looksLikeKey(head.toString('latin1', 0, fs.readSync(fd, head, 0, 64, 0)))) throw new Closed('it may hold secrets or private messages');
    }
    return { fd, real, mount, stat, asked: at };
  } catch (e) {
    if (fd !== undefined) fs.closeSync(fd);
    throw why(e);
  }
}
const close = o => fs.closeSync(o.fd);
export function using(p, options, f) { const o = open(p, options); try { return f(o); } catch (e) { throw why(e); } finally { close(o); } }

/// Tells two versions of a file apart.
export const stamp = s => `${s.size.toString(36)}-${s.mtimeNs.toString(36)}-${s.ino.toString(36)}`;
export const unchanged = o => stamp(fs.fstatSync(o.fd, { bigint: true })) === stamp(o.stat);
export function readAt(o, at, n) {
  const b = Buffer.alloc(n);
  let got = 0;
  while (got < n) { const k = fs.readSync(o.fd, b, got, n - got, at + got); if (!k) break; got += k; }
  return b.subarray(0, got);
}

/// A whole file of at most `most` bytes, as it was at one moment.
export function readFile(p, most, options) {
  return using(p, options, o => {
    if (o.stat.size > BigInt(most)) throw new Closed(`it is larger than ${size(most)}`);
    const b = readAt(o, 0, Number(o.stat.size));
    if (BigInt(b.length) !== o.stat.size || !unchanged(o)) throw new Closed('it is changing right now');
    return b;
  });
}
/// The same, or null when it can't be had.
export const maybe = f => { try { return f(); } catch (e) { if (e instanceof Closed) return null; throw e; } };
export const size = n => n < 1024 ? `${n} bytes` : n < 1048576 ? `${Math.round(n / 1024)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(1)} GB`;

const steady = Buffer.from('\uFFFD');
/// Names in an open folder: {name, folder, file, link}. Names that aren't text can't travel, so they are only counted.
export function names(o, most) {
  const out = [], dir = fs.opendirSync(LINUX ? `/proc/self/fd/${o.fd}` : o.real, { encoding: 'buffer', bufferSize: 1024 });
  let unreadable = 0, cut = false;
  try {
    for (let d; (d = dir.readSync());) {
      if (out.length >= most) { cut = true; break; }
      const raw = Buffer.from(d.name), name = raw.toString('utf8');
      if (name.includes('\uFFFD') && !raw.includes(steady) || /[\0-\x1f\x7f-\x9f]/.test(name)) { unreadable++; continue; }
      out.push({ name, folder: d.isDirectory(), file: d.isFile(), link: d.isSymbolicLink() });
    }
  } finally { dir.closeSync(); }
  return { items: out, unreadable, cut };
}
/// Size, time and drive of a name in an open folder, without opening it.
export const glance = (o, name) => { try { return fs.lstatSync(LINUX ? `/proc/self/fd/${o.fd}/${name}` : join(o.real, name)); } catch { return null; } };

/// Goes through a folder and what is in it, nearest first, without following links or leaving the
/// drive. `visit(folder path, items, open folder, all items, how many have unreadable names)` may answer a list of folder names not to enter, or false to
/// enter none. At most `each` names of one folder are looked at, so that a folder of a hundred
/// thousand pictures doesn't hide what lies beside it. Answers whether everything was seen.
export function walk(top, { depth = 6, entries = 20000, each = entries, ms = 1500 }, visit) {
  const until = Date.now() + ms, queue = [['', 0]];
  let left = entries;
  try {
    return using(top, { folder: true }, root => {
      let whole = true;
      for (let k = 0; k < queue.length; k++) {
        if (left <= 0 || Date.now() > until) return false;
        const [rel, deep] = queue[k];
        const go = o => {
          const { items, cut, unreadable } = names(o, Math.min(left, each));
          whole &&= !cut;
          left -= items.length + 1;
          const seen = items.filter(i => !i.link && !i.name.startsWith('.') && !denied(join(root.real, rel, i.name), i.folder));
          const skip = visit(rel, seen, o, items, unreadable);
          if (skip === false) return;
          if (deep >= depth) { whole &&= !seen.some(i => i.folder); return; }
          for (const i of seen) if (i.folder && !skip?.includes(i.name)) queue.push([rel ? `${rel}/${i.name}` : i.name, deep + 1]);
        };
        if (rel) maybe(() => using(rel, { folder: true, under: root }, go)); else go(root);
      }
      return whole;
    });
  } catch (e) { if (e instanceof Closed) return null; throw e; }
}

/// Runs `f` on a private copy of an SQLite file. Of all its tables only `tables` can be read, and
/// nothing can be changed.
export async function database(p, tables, f) {
  const sqlite = await import('node:sqlite');
  const at = fs.mkdtempSync(join(env.XDG_RUNTIME_DIR && fs.existsSync(env.XDG_RUNTIME_DIR) ? env.XDG_RUNTIME_DIR : tmpdir(), 'heme-bring-'));
  try {
    const copy = join(at, 'copy.sqlite');
    fs.writeFileSync(copy, readFile(p, 512 << 20), { mode: 0o600, flag: 'wx' });
    // What the program wrote last may still be in the file beside it.
    const wal = maybe(() => readFile(p + '-wal', 128 << 20));
    if (wal?.length) fs.writeFileSync(copy + '-wal', wal, { mode: 0o600, flag: 'wx' });
    const db = new sqlite.DatabaseSync(copy, { allowExtension: false });
    try {
      const { SQLITE_SELECT, SQLITE_READ, SQLITE_FUNCTION, SQLITE_RECURSIVE, SQLITE_OK, SQLITE_DENY } = sqlite.constants;
      db.setAuthorizer?.((what, table) => what === SQLITE_SELECT || what === SQLITE_FUNCTION || what === SQLITE_RECURSIVE || what === SQLITE_READ && tables.includes(table) ? SQLITE_OK : SQLITE_DENY);
      return f(sql => db.prepare(sql).all());
    } finally { db.close(); }
  } catch (e) {
    if (e instanceof Closed) throw e;
    throw new Closed('it can\'t be read as a database');
  } finally { fs.rmSync(at, { recursive: true, force: true }); }
}

/// Runs one of two known programs without a shell. Null when it isn't there, fails or takes too long.
export function run(program, args, { input, ms = 2000, most = 1 << 20, bare = false } = {}) {
  if (!['gsettings', 'ffmpeg'].includes(program)) throw new Error('not a program this may start');
  const r = spawnSync(program, args, { input, timeout: ms, killSignal: 'SIGKILL', maxBuffer: most, stdio: [input ? 'pipe' : 'ignore', 'pipe', 'ignore'], windowsHide: true, ...(bare ? { env: { PATH: env.PATH ?? '' } } : {}) });
  return r.status === 0 && !r.error ? r.stdout : null;
}

const decoder = fileURLToPath(new URL('./picture.mjs', import.meta.url));
/// A small copy of a picture. A process of its own reads the bytes: it gets no files, no environment
/// and little time, because a picture can be made to break what reads it.
export function picture(o, w, h) {
  if (o.stat.size > 60n << 20n) throw new Closed('it is too large to show here');
  const input = readAt(o, 0, Number(o.stat.size));
  const r = spawnSync(process.execPath, ['--permission', `--allow-fs-read=${decoder}`, '--max-old-space-size=512', '--no-warnings', decoder, String(w), String(h)],
    { input, timeout: 8000, killSignal: 'SIGKILL', maxBuffer: 4 << 20, stdio: ['pipe', 'pipe', 'ignore'], env: {}, windowsHide: true });
  let got = null;
  try { got = r.status === 0 ? JSON.parse(r.stdout.toString('latin1')) : null; } catch {}
  if (got?.rows) return got;
  // The kind is named to ffmpeg from the first bytes, so that it can't guess a playlist and open other files.
  const kind = got?.kind;
  if (!['jpeg', 'png', 'gif', 'webp', 'bmp'].includes(kind) || !got.width) throw new Closed('it can\'t be shown as a picture here');
  const [tw, th] = [got.w, got.h];
  const raw = run('ffmpeg', ['-nostdin', '-v', 'error', '-protocol_whitelist', 'pipe', '-f', kind === 'gif' ? 'gif' : `${kind}_pipe`, '-i', 'pipe:0', '-map', '0:v:0', '-frames:v', '1', '-vf', `scale=${tw}:${th}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'],
    { input, ms: 8000, bare: true });
  if (raw?.length !== tw * th * 3) throw new Closed('it can\'t be shown as a picture here');
  const rows = [];
  for (let y = 0; y < th; y++) rows.push(raw.toString('hex', y * tw * 3, (y + 1) * tw * 3));
  return { w: tw, h: th, width: got.width, height: got.height, rows };
}

/// This program's own lists: which folders are shelves, and which exports the person pointed to.
const own = name => join(CONFIG, 'heme', name);
export function readOwn(name) {
  const raw = maybe(() => readFile(own(name), 1 << 20));
  if (!raw) return [];
  try { const v = JSON.parse(raw.toString('utf8')); return Array.isArray(v) ? v : []; } catch { return []; }
}
export function writeOwn(name, list) {
  if (!['shelves.json', 'exports.json'].includes(name)) throw new Error('not a list of this program');
  fs.mkdirSync(join(CONFIG, 'heme'), { recursive: true, mode: 0o700 });
  const next = `${own(name)}.${process.pid}.new`;
  fs.writeFileSync(next, JSON.stringify(list, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  fs.renameSync(next, own(name));
}
/// The real path of a folder the person named, or a reason why not.
export const folderAt = p => using(path.resolve(p), { folder: true }, o => o.real);

export function readStdin(most) {
  const parts = [];
  let n = 0;
  for (const b = Buffer.alloc(65536); ;) {
    let k;
    try { k = fs.readSync(0, b, 0, b.length, null); } catch (e) { if (e.code === 'EAGAIN') { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5); continue; } if (e.code === 'EOF') break; throw e; }
    if (!k) break;
    if ((n += k) > most) return null;
    parts.push(Buffer.from(b.subarray(0, k)));
  }
  return Buffer.concat(parts).toString('utf8');
}
/// All of it, also into a pipe that takes it slowly.
export function say(text, fd = 1) {
  const b = Buffer.from(text);
  for (let at = 0; at < b.length;) {
    try { at += fs.writeSync(fd, b, at); } catch (e) { if (e.code !== 'EAGAIN') { if (e.code === 'EPIPE') return; throw e; } Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5); }
  }
}
