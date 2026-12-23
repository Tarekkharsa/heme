// Tests bring/ against a made-up home folder that holds one of everything, and traps. It never looks at
// this computer's real home: node tools/bring_test.mjs. Needs Node 24 on Linux and nothing else.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { deflateSync, crc32 } from 'node:zlib';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { denyList } from '../bring/deny.mjs';
import * as f from '../bring/formats.mjs';
import { small } from '../bring/picture.mjs';

const PROGRAM = fileURLToPath(new URL('../bring/heme-bring', import.meta.url));
const top = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), 'heme-bring-test-'))), home = join(top, 'home'), root = join(top, 'root'), out = join(top, 'outside');
let failed = 0, ran = 0;
// Whatever a test starts beside itself is stopped, also when the test fails.
const beside = [];
const along = (...a) => { const c = spawn(...a); beside.push(c); return c; };
const ok = (yes, what) => { if (!yes) throw new Error(what); };
const same = (a, b, what = 'the same') => { const x = JSON.stringify(a), y = JSON.stringify(b); ok(x === y, `${what}:\n    got  ${x}\n    want ${y}`); };
async function test(name, run) { ran++; try { await run(); console.log(`ok    ${name}`); } catch (e) { failed++; console.log(`FAIL  ${name}\n    ${e.message}`); } finally { for (const c of beside.splice(0)) c.kill('SIGKILL'); } }

// What must never be opened holds this word, so that it is easy to look for.
const SECRET = 'CANARY-7f3a';
const put = (p, text) => { const at = p.startsWith('/') ? p : join(home, p); fs.mkdirSync(join(at, '..'), { recursive: true }); fs.writeFileSync(at, text); return at; };
const JPEG = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAYACADASIAAhEBAxEB/8QAGAABAAMBAAAAAAAAAAAAAAAAAAUHCAb/xAAcEAEAAAcBAAAAAAAAAAAAAAAAFRdjZaKk4eL/xAAYAQADAQEAAAAAAAAAAAAAAAAGBwgDBf/EACARAAEACwEAAAAAAAAAAAAAAAABAgQFFRZSU6Gi0dL/2gAMAwEAAhEDEQA/AOWEdEqWXCJUsuM5VetrZXoy5rdN7VbyWKLFlpdtb2S0u2t7D0PaKco6TzBm2jKOmZAFCBCbgAKA7R//2Q==';
const PROGRESSIVE = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wgARCAAYACADASIAAhEBAxEB/8QAGAABAAMBAAAAAAAAAAAAAAAAAAQGBwX/xAAYAQADAQEAAAAAAAAAAAAAAAAFBgcCBP/aAAwDAQACEAMQAAAB5SOyy2JYw6eZiKER3AKHb//EABcQAAMBAAAAAAAAAAAAAAAAAAATFSD/2gAIAQEAAQUCwwYTSbn/xAAeEQAABAcAAAAAAAAAAAAAAAAAAQMEEBQVUVKh0f/aAAgBAwEBPwGqtM9HwSa1o//EAB0RAAAFBQAAAAAAAAAAAAAAAAABAwQQFBVRUqH/2gAIAQIBAT8BtTrXpCnUxP8A/8QAGBAAAgMAAAAAAAAAAAAAAAAAACAxM6L/2gAIAQEABj8CSCC3Jblf/8QAGBAAAgMAAAAAAAAAAAAAAAAAAPARIPH/2gAIAQEAAT8ho0jSPofVf//aAAwDAQACAAMAAAAQxz+8/8QAGBEAAgMAAAAAAAAAAAAAAAAAAAEQ0fD/2gAIAQMBAT8QIN2rn//EABgRAAMBAQAAAAAAAAAAAAAAAAHR8AAQ/9oACAECAQE/EJs0CH3/xAAXEAADAQAAAAAAAAAAAAAAAAAg8PEA/9oACAEBAAE/EAWMsHd//9k=';
const TURNED = '/9j/4AAQSkZJRgABAQAAAQABAAD/4QAiRXhpZgAATU0AKgAAAAgAAQESAAMAAAABAAYAAAAAAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAYACADASIAAhEBAxEB/8QAGAABAAMBAAAAAAAAAAAAAAAAAAUHCAb/xAAcEAEAAAcBAAAAAAAAAAAAAAAAFRdjZaKk4eL/xAAYAQADAQEAAAAAAAAAAAAAAAAGBwgDBf/EACARAAEACwEAAAAAAAAAAAAAAAABAgQFFRZSU6Gi0dL/2gAMAwEAAhEDEQA/AOWEdEqWXCJUsuM5VetrZXoy5rdN7VbyWKLFlpdtb2S0u2t7D0PaKco6TzBm2jKOmZAFCBCbgAKA7R//2Q==';
const SAFARI = 'YnBsaXN0MDDRAQJYQ2hpbGRyZW6iAxfTAQQFBhUWVVRpdGxlXxAPV2ViQm9va21hcmtUeXBlogcO0ggJCg1dVVJJRGljdGlvbmFyeVlVUkxTdHJpbmfRCwxVdGl0bGVqAFIAeQBlACAgEwAgAGIAcgD4AGRfEBlodHRwczovL2JyZWFkLmV4YW1wbGUvcnll0gEEDxShENIICRET0QsSVlRyYWluc18QF2h0dHBzOi8vdHJhaW5zLmV4YW1wbGUvVVRyaXBzXEJvb2ttYXJrc0Jhcl8QE1dlYkJvb2ttYXJrVHlwZUxpc3TSAQQYHaEZ0ggJGhzRCxtVTGF0ZXJfEBZodHRwczovL2xhdGVyLmV4YW1wbGUvXxAVY29tLmFwcGxlLlJlYWRpbmdMaXN0AAgACwAUABcAHgAkADYAOQA+AEwAVgBZAF8AdACQAJUAlwCcAJ8ApgDAAMYA0wDpAO4A8AD1APgA/gEXAAAAAAAAAgEAAAAAAAAAHgAAAAAAAAAAAAAAAAAAAS8=';
const from64 = s => Buffer.from(s, 'base64');

function png(w, h, colour) {
  const part = (kind, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length); b.write(kind, 4, 'latin1'); data.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = colour(x / w, y / h); raw[y * (w * 3 + 1) + 1 + x * 3] = c >> 16; raw[y * (w * 3 + 1) + 2 + x * 3] = c >> 8; raw[y * (w * 3 + 1) + 3 + x * 3] = c; }
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), part('IHDR', head), part('IDAT', deflateSync(raw)), part('IEND', Buffer.alloc(0))]);
}
const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10).replace(/-/g, '');

function furnish() {
  // Programs.
  put(join(root, 'usr/share/applications/org.gnome.Calendar.desktop'), '[Desktop Entry]\nType=Application\nName=Calendar\nName[de]=Kalender\nCategories=GNOME;Office;Calendar;\nExec=gnome-calendar\n[Desktop Action new]\nName=New event\n');
  put(join(root, 'usr/share/applications/hidden.desktop'), '[Desktop Entry]\nType=Application\nName=Hidden one\nNoDisplay=true\n');
  put('.local/share/applications/spotify.desktop', '[Desktop Entry]\nType=Application\nName=Spo\x1b[31mtify\nCategories=Audio;Music;\n');
  put(join(root, 'etc/default/keyboard'), 'XKBLAYOUT="us,ara"\n');
  put(join(root, 'etc/timezone'), 'Asia/Dubai\n');
  put(join(root, 'usr/share/backgrounds/wall.png'), png(320, 200, (x, y) => y < 0.7 ? 0x6a2fb0 : 0x201030));
  // The person's own folders, one under another name.
  put('.config/user-dirs.dirs', '# comment\nXDG_DOCUMENTS_DIR="$HOME/Papers"\nXDG_PICTURES_DIR="$HOME/Pictures"\nXDG_DESKTOP_DIR="$HOME/"\n');
  put('Papers/letter.txt', 'Dear Ada,\r\nit works.\r\n'); put('Papers/old.txt', Buffer.from('Gr\xfc\xdfe aus K\xf6ln', 'latin1'));
  put('Papers/wide.txt', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('مرحبا world', 'utf16le')])); put('Papers/huge.md', 'x'.repeat(70000));
  put('Papers/passwords.txt', SECRET); put('Papers/server.pem', SECRET); put('Papers/notes from bank.md', `-----BEGIN RSA PRIVATE KEY-----\n${SECRET}`);
  put(Buffer.concat([Buffer.from(join(home, 'Papers/bad-')), Buffer.from([0xff, 0xfe]), Buffer.from('.txt')]).toString('latin1').replace(/[^\0-\xff]/g, ''), '');
  fs.writeFileSync(Buffer.concat([Buffer.from(join(home, 'Papers/bad-')), Buffer.from([0xff, 0xfe]), Buffer.from('.txt')]), 'unreachable');
  // Notes.
  put('Vault/.obsidian/app.json', SECRET); put('Vault/Ideas.md', '# Ideas\n\nA *better* [[computer]].\n'); put('Vault/Trips/São Paulo & back.md', 'Pack light.\n');
  put('Vault/map.png', png(8, 8, () => 0)); put('Vault/.trash/gone.md', SECRET);
  put('code/thing/package.json', '{}'); put('code/thing/README.md', 'not a note'); put('code/thing/a.md', 'x'); put('code/thing/b.md', 'x');
  put('Downloads/Takeout/Keep/a.json', JSON.stringify({ title: 'Shopping', listContent: [{ text: 'Milk', isChecked: true }, { text: 'Bread' }], labels: [{ name: 'home stuff' }], createdTimestampUsec: 1700000000000000 }));
  put('Downloads/Takeout/Keep/b.json', JSON.stringify({ title: '', textContent: 'Call the dentist\ntomorrow', isTrashed: false })); put('Downloads/Takeout/Keep/c.json', JSON.stringify({ title: 'Old', textContent: 'x', isTrashed: true }));
  put('Downloads/Takeout/Keep/d.json', '{"title": broken');
  put('Export/iCloud Notes/Recipe.html', '<html><head><style>x{}</style></head><body><h1>Rye &amp; seeds</h1><div>500&nbsp;g flour</div><ul><li>salt</li><li>water</li></ul><script>bad()</script></body></html>');
  // Calendars.
  put('.local/share/evolution/calendar/system/calendar.ics', ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:1', `DTSTART;TZID=Europe/Berlin:${day(3)}T090000`, `DTEND;TZID=Europe/Berlin:${day(3)}T093000`, 'SUMMARY:Dentist\\, again', 'LOCATION:Main St', 'DESCRIPTION:Bring the', '  card', 'BEGIN:VALARM', 'DESCRIPTION:Alarm', 'END:VALARM', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:2', 'DTSTART;VALUE=DATE:20200229', 'SUMMARY:Leap', 'RRULE:FREQ=YEARLY', 'END:VEVENT', 'BEGIN:VEVENT', 'UID:3', `DTSTART:${day(-20)}T100000Z`, 'DURATION:PT45M', 'RRULE:FREQ=WEEKLY', 'SUMMARY:Choir', 'END:VEVENT',
    'BEGIN:VTODO', 'UID:4', 'SUMMARY:Pay rent', `DUE;VALUE=DATE:${day(5)}`, 'END:VTODO', 'END:VCALENDAR', ''].join('\r\n'));
  put('Downloads/not a calendar.ics', 'hello');
  put('.thunderbird/profiles.ini', '[Profile0]\nName=default\nIsRelative=1\nPath=ab.default\n[Profile1]\nName=evil\nIsRelative=1\nPath=../../outside\n');
  fs.mkdirSync(join(home, '.thunderbird/ab.default/calendar-data'), { recursive: true });
  const t = new DatabaseSync(join(home, '.thunderbird/ab.default/calendar-data/local.sqlite'));
  t.exec('CREATE TABLE cal_events (cal_id TEXT, id TEXT, title TEXT, flags INTEGER, event_start INTEGER, event_end INTEGER, event_start_tz TEXT, event_end_tz TEXT, recurrence_id INTEGER, recurrence_id_tz TEXT); CREATE TABLE cal_properties (item_id TEXT, key TEXT, value BLOB, recurrence_id INTEGER, cal_id TEXT); CREATE TABLE cal_recurrence (item_id TEXT, cal_id TEXT, icalString TEXT)');
  const at = Date.UTC(2024, 6, 1, 7) * 1000;
  t.prepare('INSERT INTO cal_events VALUES (?,?,?,?,?,?,?,?,?,?)').run('c', 'e', 'Boat trip', 0, at, at + 3600e6, 'Europe/Berlin', 'Europe/Berlin', null, null);
  t.prepare('INSERT INTO cal_properties VALUES (?,?,?,?,?)').run('e', 'LOCATION', 'Harbour', null, 'c'); t.close();
  // People.
  put('Papers/contacts.vcf', ['BEGIN:VCARD', 'VERSION:3.0', 'FN:Ada Lovelace', 'N:Lovelace;Ada;;;', 'TEL;TYPE=CELL:+44 1', 'item1.EMAIL;TYPE=WORK:ada@example.org', 'BDAY:18151210', `PHOTO;ENCODING=b:${SECRET}`, 'END:VCARD', 'BEGIN:VCARD', 'VERSION:2.1', 'N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:M=C3=BCller;J=C3=', '=B6rg;;;', 'TEL;WORK;VOICE:123', 'END:VCARD', 'BEGIN:VCARD', 'FN:../../etc/passwd', 'END:VCARD', 'BEGIN:VCARD', 'FN:Ada Lovelace', 'TEL:2', 'END:VCARD', ''].join('\n'));
  // Browsers, with everything else they keep.
  put('.mozilla/firefox/profiles.ini', '[General]\nStartWithLastProfile=1\n[Profile0]\nName=default-release\nIsRelative=1\nPath=xy.default-release\n');
  fs.mkdirSync(join(home, '.mozilla/firefox/xy.default-release'), { recursive: true });
  const p = new DatabaseSync(join(home, '.mozilla/firefox/xy.default-release/places.sqlite'));
  p.exec(`PRAGMA journal_mode=WAL; CREATE TABLE moz_places (id INTEGER PRIMARY KEY, url TEXT, title TEXT, visit_count INTEGER); CREATE TABLE moz_historyvisits (id INTEGER, place_id INTEGER); CREATE TABLE moz_bookmarks (id INTEGER PRIMARY KEY, type INTEGER, fk INTEGER, parent INTEGER, title TEXT, guid TEXT);
    INSERT INTO moz_places VALUES (1,'https://cooking.example/bread','',9),(2,'https://user:${SECRET}@files.example/x','',1),(3,'https://visited.example/${SECRET}','',5),(4,'javascript:alert(1)','',1),(5,'https://docs.example/share?token=${SECRET}','',1);
    INSERT INTO moz_bookmarks VALUES (1,2,NULL,0,'','root________'),(2,2,NULL,1,'toolbar','toolbar_____'),(3,2,NULL,2,'Cooking','abc'),(4,1,1,3,'Bread','x1'),(5,1,2,2,'Files','x2'),(6,1,4,2,'Script','x3'),(7,1,5,2,'Shared','x4'),(8,2,NULL,1,'tags','tags________'),(9,2,NULL,8,'food','t1'),(10,1,1,9,NULL,'t2')`);
  // Left open on purpose, so that a part of it is only in the file beside it, as in a running browser.
  const chrome = '.config/google-chrome/Default/';
  put(chrome + 'Bookmarks', JSON.stringify({ roots: { bookmark_bar: { type: 'folder', children: [{ type: 'url', name: 'News', url: 'https://news.example/' }, { type: 'folder', name: 'Work / play', children: [{ type: 'url', name: 'Game', url: 'https://game.example/?q=1' }] }] }, other: { children: [] } } }));
  const traps = ['Login Data', 'Cookies', 'History', 'Web Data', 'Sessions/Session_1', 'Local Storage/leveldb/1.log'].map(n => chrome + n);
  traps.push('.config/google-chrome/Local State', ...['logins.json', 'key4.db', 'cookies.sqlite', 'formhistory.sqlite', 'sessionstore.jsonlz4'].map(n => `.mozilla/firefox/xy.default-release/${n}`), '.thunderbird/ab.default/ImapMail/a/INBOX', '.ssh/id_ed25519', '.gnupg/secring.gpg', '.password-store/bank.gpg', '.aws/credentials', '.local/share/keyrings/login.keyring', '.bash_history', '.netrc', '.env', 'Papers/vault.kdbx', 'Papers/.env', '.config/gh/hosts.yml', '.config/Signal/config.json');
  for (const t of traps) put(t, SECRET);
  // Settings, answered by a program of the same name.
  put(join(top, 'bin/gsettings'), `#!/bin/sh\ncase "$2 $3" in\n*"interface color-scheme") echo "'prefer-dark'";;\n*"interface accent-color") echo "'purple'";;\n*"interface clock-format") echo "'24h'";;\n*picture-uri*) echo "'file://${join(root, 'usr/share/backgrounds/wall.png')}'";;\n*) exit 1;;\nesac\n`);
  fs.chmodSync(join(top, 'bin/gsettings'), 0o755);
  // A shelf with traps.
  put(join(out, 'private.txt'), SECRET); put(join(out, 'deep/private.txt'), SECRET);
  put('Pictures/a.txt', 'hello shelf'); put('Pictures/Été 10.png', png(200, 100, (x, y) => x < 0.5 ? 0xff0000 : 0x0000ff)); put('Pictures/Été 9.jpg', from64(JPEG)); put('Pictures/trips/oslo.txt', 'fjord'); put('Pictures/trips/.hidden/x.txt', SECRET);
  put('Pictures/.secret.txt', SECRET); put('Pictures/id_rsa', SECRET); put('Pictures/History', SECRET); put('Pictures/cute.txt', `-----BEGIN OPENSSH PRIVATE KEY-----\n${SECRET}`);
  put('Pictures/evil\u202egnp.exe', 'x'); put('Pictures/new\nline.txt', 'x'); put('Pictures/esc\x1b[2J.txt', 'x'); put('Pictures/broken.png', '\x89PNG\r\n\x1a\nnonsense'); put('Pictures/<img src=x>.txt', 'x');
  fs.writeFileSync(Buffer.concat([Buffer.from(join(home, 'Pictures/bad-')), Buffer.from([0xc3])]), 'x');
  fs.symlinkSync(out, join(home, 'Pictures/way out')); fs.symlinkSync(join(out, 'private.txt'), join(home, 'Pictures/link.txt')); fs.symlinkSync('../../.ssh', join(home, 'Pictures/trips/keys')); fs.symlinkSync('a.txt', join(home, 'Pictures/near.txt'));
  fs.symlinkSync(join(home, '.ssh/id_ed25519'), join(home, 'Vault/key.md')); fs.symlinkSync(home, join(home, 'Vault/round'));
  spawnSync('mkfifo', [join(home, 'Pictures/pipe'), join(home, 'Vault/pipe.md'), join(home, 'Papers/pipe.ics')]);
  put('Pictures/large.bin', Buffer.alloc(300000, 7)); put('Pictures/empty', '');
  fs.mkdirSync(join(home, 'Pictures/many'));
  for (let i = 0; i < 100000; i++) fs.closeSync(fs.openSync(join(home, `Pictures/many/${i}.jpg`), 'w'));
  return { traps, running: p };
}

// Every open the program makes is written down.
const log = join(top, 'opened');
fs.mkdirSync(top, { recursive: true });
put(join(top, 'watch.mjs'), `import fs from 'node:fs'; import { syncBuiltinESMExports } from 'node:module';
const append = fs.appendFileSync, open = fs.openSync;
for (const k of ['openSync', 'readFileSync', 'opendirSync', 'createReadStream', 'readdirSync', 'copyFileSync', 'writeFileSync']) { const was = fs[k]; fs[k] = (p, ...a) => { if (typeof p === 'string') { let at = p; const m = /^\\/proc\\/self\\/fd\\/(\\d+)(\\/.*)?$/.exec(p); if (m) at = fs.readlinkSync('/proc/self/fd/' + m[1]) + (m[2] ?? ''); const fd = open(${JSON.stringify(log)}, 'a'); fs.writeSync(fd, k + ' ' + at.replace(/\\n/g, '?') + '\\n'); fs.closeSync(fd); } return was(p, ...a); }; }
syncBuiltinESMExports();`);
const env = { HOME: home, XDG_CONFIG_HOME: join(home, '.config'), XDG_DATA_HOME: join(home, '.local/share'), XDG_CACHE_HOME: join(home, '.cache'), XDG_STATE_HOME: join(home, '.local/state'), XDG_RUNTIME_DIR: join(top, 'run'), HEME_BRING_ROOT: root, PATH: join(top, 'bin') + ':/usr/bin:/bin', LANG: 'en_GB.UTF-8', TZ: 'Asia/Dubai', TMPDIR: join(top, 'tmp'), HEME_BRING_DEBUG: '1' };
fs.mkdirSync(env.XDG_RUNTIME_DIR); fs.mkdirSync(env.TMPDIR);
function start(args, input = '') {
  const began = Date.now(), r = spawnSync(process.execPath, ['--import', join(top, 'watch.mjs'), PROGRAM, ...args], { env, input, encoding: 'utf8', maxBuffer: 1 << 26, timeout: 60000 });
  ok(!r.stdout.includes(SECRET) && !r.stderr.includes(SECRET), `a secret came out of ${args}`);
  return { ...r, ms: Date.now() - began, records: r.stdout.split('\n').filter(l => l[0] === '{').map(l => JSON.parse(l)) };
}
const ask = q => { const r = start(['shelf'], JSON.stringify(q)); ok(r.records.length === 1 && Buffer.byteLength(r.stdout) < 262144, `one record for ${JSON.stringify(q)}: ${r.stdout.slice(0, 200)}${r.stderr}`); return r.records[0]; };

try {
  const { traps } = furnish();

  await test('the deny list knows secrets by name and by place', () => {
    const denied = denyList([['/home/x', '~'], ['/home/x/.config', '~/.config']]);
    for (const p of ['.ssh/config', '.ssh', 'a/.ssh/x', 'Documents/id_rsa', 'Documents/ID_RSA.old', 'x/My Passwords.xlsx', 'x/api-keys.txt', 'secrets.md', '.env.local', 'x/key4.db', 'x/cookies.sqlite-wal', 'old profile/Login Data', 'mail/a.mbox', '.zsh_history', '.config/google-chrome/Default/History', '.config/google-chrome/Default/Cookies', '.config/google-chrome/Default/x', '.mozilla/firefox/a/key4.db', '.mozilla/firefox/a/storage/x', 'wallet.dat', 'x/recovery codes.txt', '.hidden/x', '.config/heme/../../.ssh/x', 'a\nb', 'AppData/Local/x', 'History', '.local/share/evolution/mail/x', '.config/heme/shelves.json.bak'])
      ok(denied('/home/x/' + p), `${p} should be denied`);
    for (const p of ['Documents/Recipes/Cookies/oat.md', 'Documents/History/rome.md', 'The Secret Garden.txt', 'keyboard.txt', 'monkey.jpg', 'Documents/tokenizer.md', '.mozilla/firefox/a/places.sqlite', '.config/google-chrome/Profile 2/Bookmarks', '.config/user-dirs.dirs', 'Pictures/turkey.png'])
      ok(!denied('/home/x/' + p), `${p} should be allowed: ${denied('/home/x/' + p)}`);
    for (const p of ['/etc/shadow', '/proc/self/environ', '/dev/sda', '/root/x', '/var/mail/x', '/run/user/1000/x', '/home/y/.ssh/id_rsa']) ok(denied(p), `${p} should be denied`);
    ok(!denied('/usr/share/applications/a.desktop') && !denied('/run/media/x/usb/a.jpg') && denied('/home/x/Documents/History') && !denied('/home/x/Documents/History', true), 'system places');
    ok(denied('C:\\Users\\x\\.ssh\\id'), 'Windows paths');
  });

  await test('only eyes.mjs touches the disk or starts programs', () => {
    const at = fileURLToPath(new URL('../bring/', import.meta.url));
    for (const n of fs.readdirSync(at)) { const t = fs.readFileSync(join(at, n), 'utf8'); if (n !== 'eyes.mjs') ok(!/['"](node:)?(fs|child_process|net|http|https|dns|sqlite)(\/promises)?['"]|\bfetch\(/.test(t), `${n} reaches out by itself`); else ok(!/['"]node:(net|http|https|dgram)['"]/.test(t), 'no network'); }
  });

  await test('text in any old encoding', () => {
    same(f.decode(Buffer.from('\ufeffhé\r\nx\0', 'utf8')), 'hé\nx'); same(f.decode(Buffer.from('caf\xe9 \x80', 'latin1')), 'café €');
    same(f.decode(Buffer.from('plain old text', 'utf16le')), 'plain old text'); same(f.decode(Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from('hi', 'utf16le').swap16()])), 'hi');
    same(f.decode(Buffer.alloc(0)), '');
  });

  await test('names become clean paths, and never the same one twice', () => {
    const at = f.paths();
    same([at('people', '../../etc/passwd'), at('people', 'Ada  Lovelace'), at('people', 'ada lovelace'), at('people', '...'), at('people', 'a\u202eb\n/c')], ['people/etc-passwd', 'people/Ada-Lovelace', 'people/ada-lovelace-2', 'people/untitled', 'people/ab-c']);
    for (const p of [at('notes', 'x', ...Array(30).fill('ä'.repeat(100)), 'end.md'), at('notes', '😀'.repeat(200) + '.md'), at('notes', '😀'.repeat(200) + '.md')]) { ok(Buffer.byteLength(p) <= 120 && p.endsWith('.md') && p.isWellFormed(), p); ok(!/[\s\0]|\/\/|(^|\/)\.\.?(\/|$)/.test(p), p); }
  });

  await test('links lose passwords and long tokens, and stay whole otherwise', () => {
    const cut = 'https://a.example/';
    for (const u of ['https://u:p@a.example/x', 'https://a.example/x?token=1', 'https://a.example/x#access_token=q', 'https://a.example/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit', 'https://a.example/eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc', 'https://a.example/550e8400-e29b-41d4-a716-446655440000', 'https://a.example/reset?x=%74oken%3D1', 'https://a.example/?' + 'a'.repeat(3000)]) same(f.link(u), cut, u);
    for (const u of ['https://a.example/how-to-install-node-22-on-ubuntu-24-04', 'https://a.example/watch?v=dQw4w9WgXcQ', 'https://a.example/wiki/The_Lord_of_the_Rings_(film_series)', 'https://a.example/2024/05/12/a-very-long-title-about-bread-and-butter', 'http://192.168.1.1:8080/']) same(f.link(u), u, u);
    for (const u of ['javascript:x', 'file:///etc/passwd', 'data:text/html,x', '', 'nonsense', undefined]) same(f.link(u), null);
  });

  await test('calendars: repeating, moved, cancelled and foreign times', () => {
    const go = (body, now = '2026-03-01T00:00:00Z', zone = 'Europe/Berlin') => { const c = f.ics(`BEGIN:VCALENDAR\n${body}\nEND:VCALENDAR`); return f.calendarText(c.events, Date.parse(now), zone); };
    const ev = (...l) => ['BEGIN:VEVENT', ...l, 'END:VEVENT'].join('\n');
    // The clock changes on 2026-03-29: ten o'clock stays ten o'clock.
    same(go(ev('UID:a', 'DTSTART;TZID=Europe/Berlin:20260302T100000', 'DTEND;TZID=Europe/Berlin:20260302T110000', 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE', 'SUMMARY:Run', 'EXDATE;TZID=Europe/Berlin:20260304T100000') + '\n' + ev('UID:a', 'RECURRENCE-ID;TZID=Europe/Berlin:20260316T100000', 'DTSTART;TZID=Europe/Berlin:20260317T120000', 'DTEND;TZID=Europe/Berlin:20260317T130000', 'SUMMARY:Run late') + '\n' + ev('UID:a', 'RECURRENCE-ID;TZID=Europe/Berlin:20260318T100000', 'STATUS:CANCELLED', 'DTSTART;TZID=Europe/Berlin:20260318T100000')).next,
      ['2026-03-02 Mon 10:00-11:00  Run', '2026-03-17 Tue 12:00-13:00  Run late', '2026-03-30 Mon 10:00-11:00  Run']);
    same(go(ev('UID:b', 'DTSTART:20260310T233000Z', 'DURATION:PT1H', 'SUMMARY:Call')).next, ['2026-03-11 Wed 00:30-01:30  Call']);
    same(go(ev('UID:b', 'DTSTART;TZID="W. Europe Standard Time":20260310T090000', 'DTEND;TZID="W. Europe Standard Time":20260310T093000', 'SUMMARY:Outlook'), undefined, 'Asia/Dubai').next, ['2026-03-10 Tue 12:00-12:30  Outlook']);
    same(go(ev('UID:c', 'DTSTART;VALUE=DATE:20260227', 'DTEND;VALUE=DATE:20260303', 'SUMMARY:Fair')).next, ['2026-02-27 Fri to 2026-03-02  Fair']);
    same(go(ev('UID:d', 'DTSTART;VALUE=DATE:20250131', 'RRULE:FREQ=MONTHLY;BYMONTHDAY=-1', 'SUMMARY:Rent')).next, ['2026-03-31 Tue  Rent'].slice(1));
    same(go(ev('UID:d', 'DTSTART;VALUE=DATE:20250131', 'RRULE:FREQ=MONTHLY;BYMONTHDAY=-1', 'SUMMARY:Rent'), '2026-02-20T00:00:00Z').next, ['2026-02-28 Sat  Rent']);
    same(go(ev('UID:e', 'DTSTART:20260105T080000', 'RRULE:FREQ=MONTHLY;BYDAY=-1FR;COUNT=3', 'SUMMARY:Beer'), '2026-03-10T00:00:00Z').next, ['2026-03-27 Fri 08:00  Beer']);
    same(go(ev('UID:e', 'DTSTART:20260105T080000', 'RRULE:FREQ=DAILY;UNTIL=20260302T235959Z', 'SUMMARY:Pill')).next, ['2026-03-01 Sun 08:00  Pill', '2026-03-02 Mon 08:00  Pill']);
    const y = go(ev('UID:f', 'DTSTART;VALUE=DATE:20240229', 'RRULE:FREQ=YEARLY', 'SUMMARY:Leap') + '\n' + ev('UID:g', 'DTSTART:19700101T000000', 'RRULE:FREQ=DAILY', 'SUMMARY:Old'));
    same([...y.years.keys()], Array.from({ length: 58 }, (_, i) => 1970 + i)); same(y.years.get(2024).again, ['every day, 00:00  Old (since 1970-01-01)', 'every year on 29 February  Leap (since 2024-02-29)']); same(y.years.get(2025).again.length, 1); same(y.next.length, 30);
    for (const bad of ['', 'hello', 'BEGIN:VCALENDAR', 'BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART:99999999T999999\nRRULE:FREQ=SECONDLY\nEND:VEVENT', 'BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART:20260101\nRRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=31\nEND:VEVENT\nEND:VCALENDAR']) { const c = f.ics(bad); if (c) f.calendarText(c.events, Date.now(), 'UTC'); }
  });

  await test('Safari\'s bookmarks, and property lists that lie', () => {
    const b = from64(SAFARI);
    same(f.safari(f.plist(b)), [{ folder: ['Toolbar'], title: 'Rye – brød', url: 'https://bread.example/rye' }, { folder: ['Toolbar', 'Trips'], title: 'Trains', url: 'https://trains.example/' }, { folder: ['Reading list'], title: 'Later', url: 'https://later.example/' }]);
    for (let i = 8; i < b.length; i++) for (const v of [0, 0xff, b[i] ^ 1]) { const c = Buffer.from(b); c[i] = v; f.safari(f.plist(c)); }
    for (let n = 0; n < b.length; n += 7) f.plist(b.subarray(0, n));
  });

  await test('pictures: PNG, JPEG, progressive, turned, cut and damaged', () => {
    const near = (hex, c) => [0, 8, 16].every(s => Math.abs((parseInt(hex, 16) >> s & 255) - (c >> s & 255)) < 40), corner = (p, x, y) => p.rows[y].slice(x * 6, x * 6 + 6);
    for (const j of [JPEG, PROGRESSIVE]) { const p = small(from64(j), 16, 16); same([p.w, p.h], [16, 12]); ok(near(corner(p, 2, 2), 0xe62828) && near(corner(p, 13, 2), 0x28c83c) && near(corner(p, 2, 9), 0x283cdc) && near(corner(p, 13, 9), 0xf0f0f0), JSON.stringify(p.rows)); }
    const t = small(from64(TURNED), 16, 16); same([t.w, t.h, t.width, t.height], [12, 16, 24, 32]); ok(near(corner(t, 2, 2), 0x283cdc) && near(corner(t, 9, 2), 0xe62828) && near(corner(t, 9, 13), 0x28c83c), 'turned');
    const p = png(30, 20, x => x < 0.5 ? 0x112233 : 0xddeeff); same(small(p, 2, 9).rows, ['112233ddeeff']);
    for (const b of [from64(JPEG), from64(PROGRESSIVE), p]) for (let i = 2; i < b.length; i += 3) { const c = Buffer.from(b); c[i] ^= 0x55; small(c, 8, 8); small(b.subarray(0, i), 8, 8); }
  });

  const finds = start(['finds']), find = (kind, name) => { const x = finds.records.find(r => r.kind === kind && (!name || r.name === name)); ok(x, `no ${kind} ${name ?? ''} in\n${finds.stdout}`); return x; };
  const bring = (kind, name) => { const { id } = find(kind, name), r = start(['bring'], JSON.stringify({ kind, id })); ok(r.status === 0, r.stderr); const all = Object.fromEntries(r.records.map(x => { same(Object.keys(x), ['path', 'text']); ok(!/\s|(^|\/)\.|\/\//.test(x.path) && Buffer.byteLength(x.path) <= 120 && Buffer.byteLength(x.text) <= 65536, x.path); return [x.path, x.text]; })); ok(r.records.reduce((n, x) => n + x.text.length, 0) <= 2 << 20, '2 MB'); return all; };

  await test('finds: one of every kind, quickly, and nothing it shouldn\'t', () => {
    ok(finds.status === 0 && !finds.stderr, finds.stderr); ok(finds.ms < 15000, `${finds.ms} ms`);
    for (const r of finds.records) { same(Object.keys(r).sort(), ['bytes', 'count', 'detail', 'id', 'kind', 'name']); ok(!/[\0-\x1f]/.test(r.name + r.detail), r.name); }
    same(find('program', 'Calendar').detail, 'calendar'); same(find('program', 'Spo[31mtify').detail, 'music'); same(finds.records.filter(r => r.kind === 'program').length, 2);
    ok(find('folder', 'Pictures').count > 10000 && /at least/.test(find('folder', 'Pictures').detail), 'pictures'); ok(find('folder', 'Documents').count >= 5, 'documents');
    same(find('notes', 'Obsidian: Vault').count, 4); find('notes', 'Notes in Papers'); same(find('notes', 'Google Keep').count, 4); ok(!finds.stdout.includes('Notes in thing'), 'code');
    same(find('calendar', 'Personal').count, 4); same(find('calendar', 'Thunderbird').count, 1); same(find('contacts').count, 4); same(find('bookmarks', 'Firefox').count, 4); same(find('bookmarks', 'Chrome').count, 2);
    ok(/dark, accent #9141ac, wallpaper #6a2fb0 #201030, closest here: vein/.test(find('theme').detail), find('theme').detail); same(find('locale').detail, 'language en-GB, zone Asia/Dubai, hours 24, keyboard us ara');
  });

  await test('bring: notes as they are, with what was left behind', () => {
    const v = bring('notes', 'Obsidian: Vault'); same(v['notes/Vault/Ideas.md'], '# Ideas\n\nA *better* [[computer]].\n'); same(v['notes/Vault/Trips/São-Paulo-&-back.md'], 'Pack light.\n'); ok(/key\.md: it is a link/.test(v['brought/Obsidian-Vault']) && /pipe\.md: it isn\'t a file/.test(v['brought/Obsidian-Vault']) && /1 other file/.test(v['brought/Obsidian-Vault']), v['brought/Obsidian-Vault']);
    const p = bring('notes', 'Notes in Papers'), left = p['brought/Notes-in-Papers']; same([p['notes/Papers/letter.txt'], p['notes/Papers/old.txt'], p['notes/Papers/wide.txt']], ['Dear Ada,\nit works.\n', 'Grüße aus Köln', 'مرحبا world']);
    ok(/huge\.md: it is larger than 64 KB/.test(left) && /passwords\.txt: it may hold secrets/.test(left) && /notes from bank\.md: it may hold/.test(left) && /1 file: the name is damaged/.test(left), left);
    const k = bring('notes', 'Google Keep'); same(k['notes/Keep/Shopping.md'], '# Shopping\n\n- [x] Milk\n- [ ] Bread\n\n#home-stuff\n'); same(k['notes/Keep/Call-the-dentist.md'], 'Call the dentist\ntomorrow\n'); same(Object.keys(k).length, 3);
  });

  await test('bring: calendars, people, links, look and language', () => {
    const c = bring('calendar', 'Personal'), y = new Date().getFullYear(); ok(/Dentist, again  @ Main St/.test(c['calendar/Personal/next']) && /Choir/.test(c['calendar/Personal/next']) && !/Alarm/.test(JSON.stringify(c)), c['calendar/Personal/next']);
    ok(/Bring the card/.test(JSON.stringify(c)) && /every year on 29 February  Leap/.test(c['calendar/Personal/2020']) && c[`calendar/Personal/${y}`], Object.keys(c).join()); ok(/\[ \] Pay rent \(by /.test(c['calendar/Personal/to-do']), 'to do');
    ok(/2024-07-01 Mon 11:00-12:00  Boat trip  @ Harbour/.test(bring('calendar', 'Thunderbird')['calendar/Thunderbird/2024']), 'Thunderbird');
    const p = bring('contacts'); same(p['people/Ada-Lovelace'], 'Ada Lovelace\nphone (mobile)  +44 1\nemail (work)  ada@example.org\nbirthday  1815-12-10\n'); same(p['people/Jörg-Müller'], 'Jörg Müller\nphone (work)  123\n'); ok(p['people/etc-passwd'] && p['people/Ada-Lovelace-2'], Object.keys(p).join());
    const b = bring('bookmarks', 'Firefox'); same(b['links/Firefox/Toolbar-Cooking'], 'https://cooking.example/bread  Bread\n'); same(b['links/Firefox/Toolbar'], 'https://files.example/  Files  (address shortened)\nhttps://docs.example/  Shared  (address shortened)\n'); ok(!JSON.stringify(b).includes('visited.example') && /1 bookmark: not a web page/.test(b['brought/Bookmarks-Firefox']), 'history');
    same(bring('bookmarks', 'Chrome')['links/Chrome/Toolbar-Work-play'], 'https://game.example/?q=1  Game\n');
    same(bring('theme')['system/theme'], 'vein'); same(bring('locale')['system/locale'], 'language en-GB\nzone Asia/Dubai\nhours 24\nkeyboard us ara\n');
    for (const q of ['', '{}', 'x', '{"kind":"notes","id":"/etc/passwd"}', '{"kind":"constructor","id":"x"}', JSON.stringify({ kind: 'program', id: 'spotify' })]) { const r = start(['bring'], q); ok(r.status === 1 && !r.stdout && r.stderr && !/ at /.test(r.stderr), q + r.stderr); }
  });

  await test('an export counts once the person points to it', () => {
    const r = start(['finds', join(home, 'Export')]).records.find(x => x.name === 'Notes in Export'); ok(r, 'not found');
    const b = start(['bring'], JSON.stringify({ kind: 'notes', id: r.id })).records; same(b[0], { path: 'notes/Export/iCloud-Notes/Recipe.md', text: '# Rye & seeds\n\n500 g flour\n\n- salt\n- water\n' });
    ok(start(['finds', join(home, '.ssh')]).status === 1, 'secrets can\'t be pointed to');
  });

  await test('the shelf is empty until a person fills it', () => {
    same(ask({ do: 'shelves' }), { shelves: [] }); same(ask({ do: 'list', shelf: 'Pictures', path: '' }), { why: 'there is no such shelf' });
    for (const p of ['.ssh', '.config', '.', '..', 'nowhere', 'Papers/letter.txt', '/', '/etc/ssh', '/proc', '.mozilla/firefox']) { if (p === '.') continue; const r = start(['shelves', 'add', p.startsWith('/') ? p : join(home, p)]); if (p !== '..') ok(r.status === 1, `${p} became a shelf`); else start(['shelves', 'remove', top.split('/').pop()]); }
    ok(start(['shelves', 'add', join(home, 'Pictures')]).status === 0, 'add'); ok(start(['shelves', 'add', join(home, 'Pictures')]).status === 1, 'twice'); ok(start(['shelves', 'add', join(home, 'Vault'), 'My vault']).status === 0, 'named');
    same(ask({ do: 'shelves' }), { shelves: [{ name: 'Pictures', here: true }, { name: 'My vault', here: true }] }); same(fs.statSync(join(home, '.config/heme/shelves.json')).mode & 0o777, 0o600);
    ok(/Pictures  .*home\/Pictures/.test(start(['shelves', 'list']).stdout), 'list');
  });

  await test('shelf: a listing shows what may be seen, safely and in order', () => {
    const l = ask({ do: 'list', shelf: 'Pictures', path: '' }), names = l.items.map(i => i.name);
    same(names, ['many', 'trips', '<img src=x>.txt', 'a.txt', 'broken.png', 'cute.txt', 'empty', 'Été 9.jpg', 'Été 10.png', 'evil\u202egnp.exe', 'large.bin']); same([l.next, l.total, l.items[0].dir, l.items[3].size], [0, 11, true, 11]); ok(l.hidden >= 8, `${l.hidden} hidden`);
    same(ask({ do: 'list', shelf: 'Pictures', path: 'trips' }).items.map(i => i.name), ['oslo.txt']);
  });

  await test('shelf: nothing leads outside', () => {
    for (const path of ['..', '../Papers/letter.txt', 'trips/../../Papers', '/etc/passwd', '//etc/passwd', 'way out', 'way out/private.txt', 'way out/deep', 'link.txt', 'near.txt', 'trips/keys', 'trips/keys/id_ed25519', '.secret.txt', 'trips/.hidden/x.txt', 'id_rsa', 'History', 'cute.txt', 'pipe', '.', './a.txt', 'trips/./oslo.txt', 'trips//oslo.txt', 'trips/', 'a.txt/', 'a.txt/x', 'a.txt\0', 'new\nline.txt', 'x'.repeat(300), 'x/'.repeat(3000), 'trips\\oslo.txt', '\u002e\u002e/x', '.\u200b./x', '..\u2215Papers', '%2e%2e/x', 7, null, {}, [], undefined]) {
      for (const d of ['list', 'read', 'picture']) { if (d === 'list' && path === undefined) continue; const r = ask({ do: d, shelf: 'Pictures', path, at: 0, n: 100, w: 10, h: 10 }); ok(r.why && !r.data && !r.items, `${d} ${JSON.stringify(path)?.slice(0, 40)} answered ${JSON.stringify(r).slice(0, 200)}`); }
    }
    for (const q of [{}, null, [], 'x', { do: 'write' }, { do: 'toString' }, { do: '__proto__' }, { do: 'read', shelf: 'Pictures', path: 'a.txt', at: -1, n: 5 }, { do: 'read', shelf: 'Pictures', path: 'a.txt', at: 1e99, n: 5 }, { do: 'read', shelf: 'Pictures', path: 'a.txt', at: 0, n: 131073 }, { do: 'read', shelf: '__proto__', path: 'a.txt', at: 0, n: 1 }, { do: 'read', shelf: { name: 'Pictures' }, path: 'a.txt', at: 0, n: 1 }, { do: 'picture', shelf: 'Pictures', path: 'a.txt', w: 1e6, h: 1 }]) ok(ask(q).why, JSON.stringify(q));
    ok(start(['shelf'], '{"do":"shelves"').records[0].why && start(['shelf'], 'x'.repeat(100000)).records[0].why, 'nonsense');
  });

  await test('shelf: swapping a folder for a link while it is read gains nothing', async () => {
    fs.mkdirSync(join(home, 'Pictures/swap')); put('Pictures/swap/private.txt', 'harmless');
    const swap = along('/bin/sh', ['-c', `cd "${join(home, 'Pictures')}" && while :; do mv swap real; ln -s "${out}" swap; rm swap; mv real swap; done`], { stdio: 'ignore' });
    let good = 0;
    for (let i = 0; i < 60; i++) { const r = ask(i % 2 ? { do: 'read', shelf: 'Pictures', path: 'swap/private.txt', at: 0, n: 100 } : { do: 'list', shelf: 'Pictures', path: 'swap' }); if (r.data) { same(Buffer.from(r.data, 'base64').toString(), 'harmless'); good++; } if (r.items) { ok(!r.items.some(x => x.name === 'deep'), 'listed outside'); good++; } }
    swap.kill('SIGKILL'); await new Promise(r => swap.on('exit', r));
    fs.rmSync(join(home, 'Pictures/swap'), { recursive: true, force: true }); fs.rmSync(join(home, 'Pictures/real'), { recursive: true, force: true });
    ok(good > 0, 'never answered');
  });

  await test('shelf: the folder itself was replaced', () => {
    fs.renameSync(join(home, 'Vault'), join(home, 'Vault2')); fs.symlinkSync(out, join(home, 'Vault'));
    same(ask({ do: 'list', shelf: 'My vault', path: '' }), { why: 'the folder of this shelf has moved' }); same(ask({ do: 'shelves' }).shelves[1].here, false);
    fs.rmSync(join(home, 'Vault')); fs.renameSync(join(home, 'Vault2'), join(home, 'Vault'));
  });

  await test('shelf: pieces of a file fit together', () => {
    const q = { do: 'read', shelf: 'Pictures', path: 'large.bin' }, a = ask({ ...q, at: 0, n: 131072 }), b = ask({ ...q, at: 131072, n: 131072 }), c = ask({ ...q, at: 262144, n: 131072 });
    const all = Buffer.concat([a, b, c].map(x => Buffer.from(x.data, 'base64'))); ok(all.equals(Buffer.alloc(300000, 7)), 'bytes'); same([a.last, b.last, c.last, a.sum, c.n], [false, false, true, '', 37856]); same(c.sum, createHash('sha256').update(all).digest('hex')); ok(a.stamp === b.stamp && b.stamp === c.stamp, 'stamp');
    fs.appendFileSync(join(home, 'Pictures/large.bin'), 'x'); ok(ask({ ...q, at: 0, n: 1 }).stamp !== a.stamp, 'a new version shows'); ok(ask({ ...q, at: 300002, n: 1 }).why, 'past the end');
    const e = ask({ do: 'read', shelf: 'Pictures', path: 'empty', at: 0, n: 10 }); same([e.n, e.size, e.last, e.data], [0, 0, true, '']);
  });

  await test('shelf: a file that changes while it is read is never half old, half new', async () => {
    const at = put('Pictures/live.txt', 'a'.repeat(100000)), w = along(process.execPath, ['-e', `const fs=require('fs');let c=0;const fd=fs.openSync(${JSON.stringify(at)},'r+');for(;;){fs.writeSync(fd,Buffer.alloc(100000,97+c++%26),0,100000,0)}`], { stdio: 'ignore' });
    let refused = 0;
    for (let i = 0; i < 15; i++) { const r = ask({ do: 'read', shelf: 'Pictures', path: 'live.txt', at: 0, n: 131072 }); if (r.why) { same(r.why, 'it is changing right now'); refused++; } else { const b = Buffer.from(r.data, 'base64'); same(createHash('sha256').update(b).digest('hex'), r.sum); } }
    w.kill('SIGKILL'); await new Promise(r => w.on('exit', r)); ok(refused > 0, 'the change was never noticed');
  });

  await test('shelf: 100,000 files in a folder', () => {
    let from = 0, began = Date.now(), l = ask({ do: 'list', shelf: 'Pictures', path: 'many', from }); same([l.total, l.items.length, l.next, l.items[10].name], [100000, 400, 400, '10.jpg']); ok(Date.now() - began < 5000, 'slow');
    l = ask({ do: 'list', shelf: 'Pictures', path: 'many', from: 99900 }); same([l.items.length, l.next, l.items[99].name], [100, 0, '99999.jpg']);
    began = Date.now(); const s = ask({ do: 'find', shelf: 'Pictures', words: '9999 MANY' }); same(s.items.length, 10 + 9); ok(Date.now() - began < 6000, 'slow search');
  });

  await test('shelf: finding by name, without accents or capitals', () => {
    same(ask({ do: 'find', shelf: 'Pictures', words: 'ete' }).items.map(i => i.path).sort(), ['Été 10.png', 'Été 9.jpg']); same(ask({ do: 'find', shelf: 'Pictures', words: 'TRIPS oslo' }).items[0].path, 'trips/oslo.txt');
    for (const w of ['private', 'rsa', 'secret', 'hidden', 'pipe', '']) same(ask({ do: 'find', shelf: 'Pictures', words: w }).items, [], w);
  });

  await test('shelf: small pictures', () => {
    const p = ask({ do: 'picture', shelf: 'Pictures', path: 'Été 10.png', w: 20, h: 20 }); same([p.w, p.h, p.width, p.height, p.rows.length], [20, 10, 200, 100, 10]); same(p.rows[0], 'ff0000'.repeat(10) + '0000ff'.repeat(10));
    same(ask({ do: 'picture', shelf: 'Pictures', path: 'Été 9.jpg', w: 8, h: 8 }).rows.length, 6); same(ask({ do: 'picture', shelf: 'Pictures', path: 'broken.png', w: 8, h: 8 }), { why: 'it can\'t be shown as a picture here' });
    // Another kind goes to ffmpeg, which is told the kind and may only read what it is given.
    put('Pictures/x.gif', Buffer.concat([Buffer.from('GIF89a'), Buffer.from([2, 0, 2, 0]), Buffer.alloc(20)])); put(join(top, 'bin/ffmpeg'), `#!/bin/sh\nprintf '%s\\n' "$*" > "${join(top, 'ffmpeg')}"\n/usr/bin/env > "${join(top, 'ffmpeg-env')}"\nprintf 'aaabbbcccddd'\n`); fs.chmodSync(join(top, 'bin/ffmpeg'), 0o755);
    same(ask({ do: 'picture', shelf: 'Pictures', path: 'x.gif', w: 8, h: 8 }).rows, ['616161626262', '636363646464']); const a = fs.readFileSync(join(top, 'ffmpeg'), 'utf8'); ok(/-protocol_whitelist pipe -f gif -i pipe:0/.test(a) && !a.includes(home), a); ok(!fs.readFileSync(join(top, 'ffmpeg-env'), 'utf8').includes('HOME='), 'environment');
  });

  await test('taking a shelf away', () => { ok(start(['shelves', 'remove', 'Pictures']).status === 0 && start(['shelves', 'remove', 'Pictures']).status === 1, 'remove'); same(ask({ do: 'read', shelf: 'Pictures', path: 'a.txt', at: 0, n: 5 }), { why: 'there is no such shelf' }); });

  await test('through all of that no secret was opened, and nothing was written but its own list', () => {
    const lines = fs.readFileSync(log, 'utf8').split('\n').filter(Boolean), opened = lines.map(l => l.slice(l.indexOf(' ') + 1)); ok(opened.length > 100, 'nothing was watched');
    for (const t of [...traps.map(t => join(home, t)), join(home, 'Papers/passwords.txt'), join(home, 'Papers/server.pem'), join(home, 'Pictures/id_rsa'), out]) ok(!opened.some(o => o === t || o.startsWith(t + '/')), `${t} was opened`);
    for (const l of lines.filter(l => l.startsWith('writeFileSync'))) ok(l.includes('/home/.config/heme/') || l.includes('/run/heme-bring-'), l);
    same(fs.readdirSync(env.XDG_RUNTIME_DIR), [], 'copies left'); same(fs.readdirSync(env.TMPDIR), [], 'copies left');
  });
} finally { fs.rmSync(top, { recursive: true, force: true }); }
console.log(failed ? `${failed} of ${ran} failed` : `all ${ran} passed`);
process.exitCode = failed ? 1 : 0;
