// This program's own few files: the folder with the socket, and the list of hosts a person allowed.
import * as fs from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

const env = process.env, me = process.getuid?.();
const at = (name, usual) => env[name] && path.isAbsolute(env[name]) ? env[name] : usual;

/// Something that was refused or didn't work, in words for the person.
export class No extends Error {}
/// There is no page any more. The device that asked can open it again.
export const gone = () => Object.assign(new No('The page was put away. Open it again.'), { gone: true });

/// A folder only this user can enter. A link or somebody else's folder in its place is refused.
function own(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const s = fs.lstatSync(dir);
  if (!s.isDirectory() || me !== undefined && s.uid !== me) throw new No('The place for the browser’s connection belongs to somebody else.');
  if (s.mode & 0o077) fs.chmodSync(dir, 0o700);
  return dir;
}
/// Short-lived things: the socket and the empty profile. In memory where the system offers that.
export function runDir() {
  const base = at('XDG_RUNTIME_DIR', '');
  return own(base && fs.existsSync(base) ? path.join(base, 'heme-web') : path.join(tmpdir(), `heme-web-${me ?? 'me'}`));
}
export function paths() {
  const dir = runDir(), socket = path.join(dir, 'socket');
  // The system cuts longer ones off, and the end is what tells two of them apart.
  if (Buffer.byteLength(socket) > 100) throw new No('The folder XDG_RUNTIME_DIR has too long a name for the browser’s connection.');
  return { dir, socket, lock: path.join(dir, 'lock') };
}

const list = () => path.join(at('XDG_CONFIG_HOME', path.join(homedir(), '.config')), 'heme', 'web.json');
/// Hosts at home that a person allowed by name: "nas.local" for every port, "localhost:8000" for one.
export function allowed() {
  try {
    const s = fs.statSync(list());
    // Who can write this list can open the home network, so one that others could have written doesn't count.
    if (me !== undefined && (s.uid !== me || s.mode & 0o022)) return [];
    const all = JSON.parse(fs.readFileSync(list(), 'utf8')).allow;
    return Array.isArray(all) ? all.filter(x => typeof x === 'string') : [];
  } catch { return []; }
}
export function allow(host, yes) {
  const name = named(host);
  if (!name) throw new No('That isn’t a host. Say it like nas.local or localhost:8000.');
  const all = allowed().filter(x => x !== name);
  if (yes) all.push(name);
  fs.mkdirSync(path.dirname(list()), { recursive: true, mode: 0o700 });
  fs.writeFileSync(`${list()}.new`, JSON.stringify({ allow: all.slice(-100) }, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(`${list()}.new`, list());
  return name;
}
/// "HOST" or "HOST:PORT" the way an address writes it, or "" when it is neither.
function named(s) {
  try {
    const u = new URL(`http://${s}`);
    if (u.username || u.password || u.pathname !== '/' || u.search || u.hash) return '';
    const port = String(s).match(/:(\d+)$/)?.[1];
    return u.hostname + (port && !String(s).endsWith(']') ? `:${Number(port)}` : '');
  } catch { return ''; }
}
