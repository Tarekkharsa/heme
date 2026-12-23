// Reads what other programs wrote. Pure: bytes and text in, plain values out, so all of it can be
// tested with sample files. Nothing here trusts what it reads.

/// Text from bytes: UTF-8, UTF-16, or the old Windows alphabet, which also covers Latin-1.
export function decode(b) {
  const as = (name, from = 0) => new TextDecoder(name).decode(b.subarray(from));
  let t;
  if (b[0] === 0xff && b[1] === 0xfe) t = as('utf-16le', 2);
  else if (b[0] === 0xfe && b[1] === 0xff) t = as('utf-16be', 2);
  else {
    let even = 0, odd = 0;
    const n = Math.min(b.length, 2000);
    for (let i = 0; i < n; i++) if (!b[i]) i & 1 ? odd++ : even++;
    if (n > 7 && odd > n / 5 && !even) t = as('utf-16le');
    else if (n > 7 && even > n / 5 && !odd) t = as('utf-16be');
    else try { t = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { t = as('windows-1252'); }
  }
  return t.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/[\0-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').toWellFormed();
}

/// One line: no breaks, no invisible marks, not too long.
export const line = (s, most = 300) => {
  const t = (typeof s === 'string' || typeof s === 'number' ? String(s) : '').replace(/[\0-\x1f\x7f-\x9f\u2028\u2029]+/g, ' ').replace(/[\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').replace(/\s+/g, ' ').trim().toWellFormed();
  return t.length > most ? t.slice(0, most - 1).toWellFormed().replace(/\uFFFD$/, '') + '…' : t;
};

/// A name that can be one part of a path in Heme: no spaces, no slashes, not hidden.
export function part(s, most = 48) {
  let t = line(s, 1000).normalize('NFC').replace(/[\s/\\:*?"<>|#%{}]+/g, '-').replace(/-{2,}/g, '-').replace(/^[-.]+|[-.]+$/g, '');
  if (Buffer.byteLength(t) > most) {
    const end = t.match(/\.[a-z0-9]{1,8}$/i)?.[0] ?? '';
    while (Buffer.byteLength(t + end) > most) t = [...t].slice(0, -1).join('');
    t = t.replace(/[-.]+$/, '') + end;
  }
  return t || 'untitled';
}
/// Makes paths of at most 120 bytes and never the same one twice.
export function paths() {
  const used = new Set();
  return (...parts) => {
    let p = parts.map(x => part(x));
    while (p.length > 2 && Buffer.byteLength(p.join('/')) > 116) p.splice(p.length - 2, 1);
    let at = p.join('/'), end = at.match(/\.[a-z0-9]{1,8}$/i)?.[0] ?? '';
    if (Buffer.byteLength(at) > 116) at = [...p[0]].slice(0, 20).join('') + '/' + part(p.at(-1), 60);
    for (let n = 2, base = at.slice(0, at.length - end.length); used.has(at.toLowerCase()); n++) at = `${base}-${n}${end}`;
    used.add(at.toLowerCase());
    return at;
  };
}

/// Sections of an INI-like file: {section: {key: value}}. The first of a repeated key wins.
export function ini(text) {
  const out = Object.create(null);
  let now = out[''] = Object.create(null);
  for (const l of text.split('\n')) {
    const s = l.trim();
    if (!s || s[0] === '#' || s[0] === ';') continue;
    if (s[0] === '[' && s.endsWith(']')) { const name = s.slice(1, -1); now = out[name] ??= Object.create(null); continue; }
    const e = s.indexOf('=');
    if (e > 0) now[s.slice(0, e).trim()] ??= s.slice(e + 1).trim();
  }
  return out;
}

/// A program from its .desktop file, or null when it isn't one to show.
export function desktop(text, language = '') {
  const d = ini(text)['Desktop Entry'];
  if (!d || d.Type && d.Type !== 'Application' || d.NoDisplay === 'true' || d.Hidden === 'true' || !d.Name) return null;
  const [full] = language.split('.'), [short] = full.split(/[_-]/);
  const said = k => d[`${k}[${full.replace('-', '_')}]`] ?? d[`${k}[${short}]`] ?? d[k];
  const kinds = { WebBrowser: 'web browser', Email: 'mail', Calendar: 'calendar', Chat: 'chat', InstantMessaging: 'chat', Game: 'game', TextEditor: 'text editor', WordProcessor: 'word processor', Spreadsheet: 'spreadsheet', Presentation: 'presentation', Photography: 'photos', Music: 'music', Audio: 'sound', Video: 'video', Graphics: 'pictures', IDE: 'programming', Development: 'programming', TerminalEmulator: 'terminal', FileManager: 'files', Finance: 'money', Settings: 'settings', Office: 'office', Education: 'learning', System: 'system', Utility: 'tool', Network: 'network' };
  const has = new Set((d.Categories ?? '').split(';'));
  return { name: line(said('Name'), 60), detail: line(Object.entries(kinds).find(([k]) => has.has(k))?.[1] ?? said('GenericName') ?? '', 60) };
}

/// Folders from user-dirs.dirs: {DOCUMENTS: "/home/x/Documents"}.
export function userDirs(text, home) {
  const out = {};
  for (const m of text.matchAll(/^\s*XDG_(\w+)_DIR="((?:[^"\\]|\\.)*)"/gm)) {
    const at = m[2].replace(/\\(.)/g, '$1').replace(/^\$HOME(?=\/|$)/, home).replace(/(.)\/$/, '$1');
    if (at.startsWith('/') && at !== home) out[m[1]] = at;
  }
  return out;
}

/// The profiles of profiles.ini as {name, path, relative}.
export const profiles = text => Object.entries(ini(text)).filter(([k, p]) => /^Profile/.test(k) && p.Path)
  .map(([, p]) => ({ name: line(p.Name ?? '', 40), path: p.Path, relative: p.IsRelative !== '0' })).filter(p => !p.path.split(/[/\\]/).includes('..'));

// iCalendar and vCard share their lines: NAME;PARAM=VALUE:VALUE, long ones folded.
function* contentLines(text) {
  for (const l of text.replace(/\n[ \t]/g, '').split('\n')) {
    let quoted = false, at = -1;
    for (let i = 0; i < l.length; i++) { if (l[i] === '"') quoted = !quoted; else if (l[i] === ':' && !quoted) { at = i; break; } }
    if (at < 1) continue;
    const [name, ...rest] = l.slice(0, at).match(/(?:[^;"]|"[^"]*")+/g) ?? [''];
    const params = Object.create(null);
    for (const r of rest) { const e = r.indexOf('='), k = (e < 0 ? 'TYPE' : r.slice(0, e)).toUpperCase(), v = r.slice(e + 1).replace(/"/g, ''); params[k] = params[k] ? `${params[k]},${v}` : v; }
    yield { name: name.toUpperCase().replace(/^[^.]*\./, ''), params, value: l.slice(at + 1) };
  }
}
const unescape = s => s.replace(/\\([nN,;:\\])/g, (_, c) => c === 'n' || c === 'N' ? '\n' : c);

/// A moment as written: `wall` is the clock on the wall as if it were UTC, `zone` where that wall is.
export function when(value, params = {}) {
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/.exec(value.trim());
  if (!m || m[2] > 12 || m[2] < 1 || m[3] < 1 || m[3] > 31 || m[4] > 24) return null;
  return { wall: Date.UTC(m[1], m[2] - 1, m[3], m[4] ?? 0, m[5] ?? 0), day: m[4] === undefined, zone: m[7] ? 'UTC' : params.TZID?.replace(/^\/[^/]+\/[^/]+\/(?=\w+\/)/, '') ?? '' };
}
function lasts(s) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(s.trim());
  return m && m[1] !== '-' ? ((((m[2] ?? 0) * 7 + +(m[3] ?? 0)) * 24 + +(m[4] ?? 0)) * 60 + +(m[5] ?? 0)) * 60000 : 0;
}
export function rule(value) {
  const r = Object.create(null);
  for (const p of value.split(';')) { const [k, v] = p.split('='); if (v) r[k.toUpperCase()] = v.toUpperCase(); }
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(r.FREQ)) return null;
  const list = k => (r[k] ?? '').split(',').filter(Boolean);
  return {
    every: r.FREQ, step: Math.max(1, Math.min(1000, parseInt(r.INTERVAL) || 1)), count: parseInt(r.COUNT) || 0, until: r.UNTIL ? when(r.UNTIL) : null,
    days: list('BYDAY').map(d => /^([+-]?\d{0,2})(SU|MO|TU|WE|TH|FR|SA)$/.exec(d)).filter(Boolean).map(m => [parseInt(m[1]) || 0, DAYS.indexOf(m[2])]),
    dates: list('BYMONTHDAY').map(Number).filter(n => n && Math.abs(n) < 32), months: list('BYMONTH').map(Number).filter(n => n > 0 && n < 13),
    places: list('BYSETPOS').map(Number).filter(Boolean), first: Math.max(0, DAYS.indexOf(r.WKST ?? 'MO')),
  };
}
const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/// {name, events, tasks} of an .ics file, or null when it isn't one.
export function ics(text) {
  if (!/^\s*BEGIN:VCALENDAR/i.test(text)) return null;
  const out = { name: '', events: [], tasks: [] }, stack = [];
  let e = null;
  for (const { name, params, value } of contentLines(text)) {
    if (name === 'BEGIN') { stack.push(value.trim().toUpperCase()); if (['VEVENT', 'VTODO'].includes(stack.at(-1))) e = { uid: '', title: '', where: '', about: '', start: null, end: null, rule: null, not: [], also: [], instead: null, off: false, due: null, done: false }; continue; }
    if (name === 'END') {
      const was = stack.pop();
      if (was === 'VEVENT' && e) { if (e.start && !e.off) finish(e, out.events); else if (e.instead) out.events.push({ ...e, off: true, start: e.instead }); e = null; }
      if (was === 'VTODO' && e) { if (e.title) out.tasks.push(e); e = null; }
      continue;
    }
    const inside = stack.at(-1);
    if (inside === 'VCALENDAR' && name === 'X-WR-CALNAME') out.name = line(unescape(value), 60);
    // An alarm inside an event has a DESCRIPTION too.
    if (!e || inside !== 'VEVENT' && inside !== 'VTODO') continue;
    if (name === 'UID') e.uid = value.trim(); else if (name === 'SUMMARY') e.title = line(unescape(value), 200);
    else if (name === 'LOCATION') e.where = line(unescape(value), 120); else if (name === 'DESCRIPTION') e.about = line(unescape(value).replace(/<[^>]{1,200}>/g, ' '), 300);
    else if (name === 'DTSTART') e.start = when(value, params); else if (name === 'DTEND') e.end = when(value, params);
    else if (name === 'DURATION') e.long = lasts(value); else if (name === 'RRULE') e.rule = rule(value);
    else if (name === 'EXDATE') e.not.push(...value.split(',').map(v => when(v, params)).filter(Boolean)); else if (name === 'RDATE') e.also.push(...value.split(',').map(v => when(v.split('/')[0], params)).filter(Boolean));
    else if (name === 'RECURRENCE-ID') e.instead = when(value, params); else if (name === 'STATUS') { e.off = value.trim() === 'CANCELLED'; e.done = value.trim() === 'COMPLETED'; }
    else if (name === 'DUE') e.due = when(value, params);
  }
  return out;
}
function finish(e, into) {
  // Both ends in the same clock, so that the length is right.
  if (!e.end) e.end = e.start.wall + (e.long ?? (e.start.day ? 86400000 : 0));
  else e.end = e.end.zone === e.start.zone || e.end.day ? e.end.wall : e.start.wall + (toUtc(e.end) - toUtc(e.start));
  if (e.end < e.start.wall) e.end = e.start.wall;
  into.push(e);
}

/// Events from the tables of Thunderbird's calendar store.
export function thunderbird(events, more, rules) {
  const out = [], key = r => `${r.cal_id}\n${r.item_id ?? r.id}`, by = new Map(), rows = new Map();
  for (const m of more) { if (m.recurrence_id) continue; const k = key(m); (by.get(k) ?? by.set(k, {}).get(k))[m.key] = m.value instanceof Uint8Array ? Buffer.from(m.value).toString() : m.value; }
  for (const r of rules) { const k = key(r); (rows.get(k) ?? rows.set(k, []).get(k)).push(String(r.icalString ?? '')); }
  const at = (us, zone, day) => {
    if (typeof us !== 'number' || !Number.isFinite(us)) return null;
    const ms = Math.floor(us / 1000), z = day || !zone || zone === 'floating' ? '' : zone;
    return { wall: z && z !== 'UTC' ? toWall(ms, z) : ms, day, zone: z };
  };
  for (const r of events) {
    const day = !!(r.flags & 8), start = at(r.event_start, r.event_start_tz, day), end = at(r.event_end, r.event_end_tz, day), p = by.get(key(r)) ?? {};
    if (!start || p.STATUS === 'CANCELLED') continue;
    const e = { uid: `${r.cal_id}\n${r.id}`, title: line(r.title, 200), where: line(p.LOCATION, 120), about: line(p.DESCRIPTION, 300), start, end, rule: null, not: [], also: [], instead: r.recurrence_id ? at(r.recurrence_id, r.recurrence_id_tz, day) : null, off: false };
    if (!e.instead) for (const t of rows.get(key(r)) ?? []) for (const l of contentLines(t)) {
      if (l.name === 'RRULE') e.rule = rule(l.value); else if (l.name === 'EXDATE') e.not.push(...l.value.split(',').map(v => when(v, l.params)).filter(Boolean)); else if (l.name === 'RDATE') e.also.push(...l.value.split(',').map(v => when(v, l.params)).filter(Boolean));
    }
    finish(e, out);
  }
  return out;
}

// Outlook writes its own names for zones.
const WINDOWS_ZONES = { 'W. Europe Standard Time': 'Europe/Berlin', 'Central Europe Standard Time': 'Europe/Budapest', 'Romance Standard Time': 'Europe/Paris', 'GMT Standard Time': 'Europe/London', 'Eastern Standard Time': 'America/New_York', 'Central Standard Time': 'America/Chicago', 'Mountain Standard Time': 'America/Denver', 'Pacific Standard Time': 'America/Los_Angeles', 'Arabian Standard Time': 'Asia/Dubai', 'Arab Standard Time': 'Asia/Riyadh', 'India Standard Time': 'Asia/Kolkata', 'China Standard Time': 'Asia/Shanghai', 'Tokyo Standard Time': 'Asia/Tokyo', 'AUS Eastern Standard Time': 'Australia/Sydney', 'Turkey Standard Time': 'Europe/Istanbul', 'Egypt Standard Time': 'Africa/Cairo', 'Russian Standard Time': 'Europe/Moscow', 'E. South America Standard Time': 'America/Sao_Paulo', 'FLE Standard Time': 'Europe/Kyiv', 'GTB Standard Time': 'Europe/Athens', 'Singapore Standard Time': 'Asia/Singapore' };
const formats = new Map(), offsets = new Map();
function offset(utc, zone) {
  // Zones change at whole quarter hours, so one answer serves the quarter.
  const k = `${zone} ${Math.floor(utc / 900000)}`;
  let o = offsets.get(k);
  if (o === undefined) {
    let f = formats.get(zone);
    if (f === undefined) {
      try { f = new Intl.DateTimeFormat('en-US', { timeZone: WINDOWS_ZONES[zone] ?? zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }); } catch { f = null; }
      formats.set(zone, f);
    }
    if (!f) o = null;
    else { const p = Object.fromEntries(f.formatToParts(utc).map(x => [x.type, +x.value])); o = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(utc / 60000) * 60000; }
    if (offsets.size > 100000) offsets.clear();
    offsets.set(k, o);
  }
  return o;
}
/// A real moment on the clock of `zone`. Without a zone, or with an unknown one, it is left as it is.
export const toWall = (utc, zone) => zone && zone !== 'UTC' ? utc + (offset(utc, zone) ?? 0) : utc;
export function toUtc({ wall, zone }) {
  if (!zone || zone === 'UTC') return wall;
  const guess = wall - (offset(wall, zone) ?? 0);
  return wall - (offset(guess, zone) ?? 0);
}
/// `t` on the clock of the person's own zone. Whole days and times without a zone stay as written.
export const local = (t, home) => t.day || !t.zone || t.zone !== 'UTC' && offset(t.wall, t.zone) === null ? t.wall : toWall(toUtc(t), home);

const DAY = 86400000, date = ms => new Date(ms);
/// The starts of a repeating event between two walls, in its own clock.
export function repeats(e, from, to, most = 400) {
  const s = e.start.wall, out = [], r = e.rule;
  const not = new Set(e.not.map(x => x.day ? date(x.wall).toISOString().slice(0, 10) : x.zone === e.start.zone ? x.wall : toWall(toUtc(x), e.start.zone)));
  const skip = w => not.has(w) || not.has(date(w).toISOString().slice(0, 10)), add = w => { if (w >= from && w < to && !skip(w) && out.length < most) out.push(w); };
  if (!r) add(s);
  else {
    const clock = s % DAY < 0 ? s % DAY + DAY : s % DAY, first = date(s), Y = first.getUTCFullYear(), M = first.getUTCMonth(), D = first.getUTCDate();
    const last = r.until ? r.until.day ? r.until.wall + DAY - 1 : r.until.zone === 'UTC' && e.start.zone && !e.start.day ? toWall(r.until.wall, e.start.zone) : r.until.wall + (e.start.day ? DAY - 1 : 0) : Infinity;
    const month = (y, m) => {
      const n = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(), start = Date.UTC(y, m, 1), all = [];
      for (let d = 1; d <= n; d++) {
        const w = date(start + (d - 1) * DAY).getUTCDay();
        if (r.dates.length ? !r.dates.some(x => x === d || x < 0 && n + 1 + x === d) : !r.days.length && d !== D) continue;
        if (r.days.length && !r.days.some(([k, v]) => v === w && (!k || (k > 0 ? Math.ceil(d / 7) === k : Math.ceil((n - d + 1) / 7) === -k)))) continue;
        all.push(start + (d - 1) * DAY);
      }
      return all;
    };
    const sets = k => {
      if (r.every === 'DAILY') { const d = s - clock + k * r.step * DAY, w = date(d); return (!r.days.length || r.days.some(x => x[1] === w.getUTCDay())) && (!r.months.length || r.months.includes(w.getUTCMonth() + 1)) && (!r.dates.length || r.dates.includes(w.getUTCDate())) ? [d] : []; }
      if (r.every === 'WEEKLY') {
        const back = (first.getUTCDay() - r.first + 7) % 7, week = s - clock - back * DAY + k * r.step * 7 * DAY;
        return (r.days.length ? r.days.map(x => (x[1] - r.first + 7) % 7) : [back]).sort((a, b) => a - b).map(d => week + d * DAY).filter(d => !r.months.length || r.months.includes(date(d).getUTCMonth() + 1));
      }
      if (r.every === 'MONTHLY') { const m = M + k * r.step, y = Y + Math.floor(m / 12); return r.months.length && !r.months.includes(m % 12 + 1) ? [] : month(y, m % 12); }
      return (r.months.length ? r.months : [M + 1]).flatMap(m => month(Y + k * r.step, m - 1)).sort((a, b) => a - b);
    };
    const span = { DAILY: 1, WEEKLY: 7, MONTHLY: 28, YEARLY: 365 }[r.every] * r.step * DAY;
    // Without a count the years in between needn't be gone through.
    const longest = { DAILY: 1, WEEKLY: 7, MONTHLY: 31, YEARLY: 366 }[r.every] * r.step * DAY;
    let n = 0;
    for (let k = r.count ? 0 : Math.max(0, Math.floor((from - s) / longest) - 1), tries = 0; tries < 40000; k++, tries++) {
      if (s + (k - 1) * span > Math.min(to, last)) break;
      let set = sets(k);
      if (r.places.length) set = r.places.map(p => set.at(p > 0 ? p - 1 : p)).filter(x => x !== undefined).sort((a, b) => a - b);
      for (const d of set) {
        const w = d + clock;
        if (w < s) continue;
        if (w > last || r.count && n >= r.count) { k = Infinity; break; }
        n++;
        add(w);
      }
      if (k === Infinity || r.count && n >= r.count) break;
    }
  }
  for (const a of e.also) add(a.zone === e.start.zone || a.day ? a.wall : toWall(toUtc(a), e.start.zone));
  return [...new Set(out)].sort((a, b) => a - b);
}

const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const ymd = w => date(w).toISOString().slice(0, 10), hm = w => date(w).toISOString().slice(11, 16);
/// "every 2 weeks on Mon, Wed until 2026-03-01"
export function ruleWords(e) {
  const r = e.rule, unit = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' }[r.every], nth = n => n === -1 ? 'last ' : n ? `${n < 0 ? `${-n}. last` : `${n}.`} ` : '', s = date(e.start.wall);
  let t = r.step === 1 ? `every ${unit}` : `every ${r.step} ${unit}s`;
  const on = r.days.length ? r.days.map(([n, d]) => nth(n) + WEEK[d]).join(', ') : r.dates.length ? `the ${r.dates.map(d => d === -1 ? 'last day' : `${d}.`).join(', ')}` : r.every === 'WEEKLY' ? WEEK[s.getUTCDay()] : r.every === 'MONTHLY' ? `the ${s.getUTCDate()}.` : r.every === 'YEARLY' ? `${s.getUTCDate()} ${MONTHS[s.getUTCMonth()]}` : '';
  if (on) t += ` on ${r.places.length === 1 ? nth(r.places[0]) : ''}${on}`;
  if (r.months.length && r.every !== 'YEARLY') t += ` in ${r.months.map(m => MONTHS[m - 1]).join(', ')}`;
  if (r.until) t += ` until ${ymd(r.until.wall)}`; else if (r.count) t += `, ${r.count} times`;
  return t;
}

function eventLine(e, start, length, year) {
  const two = !e.start.day && length < DAY && length > 0, day = date(start);
  const when = `${ymd(start)} ${WEEK[day.getUTCDay()]}${e.start.day ? '' : ` ${hm(start)}`}${two ? `-${hm(start + length)}` : ''}${length > DAY ? ` to ${ymd(start + length - (e.start.day ? DAY : 0))}${e.start.day ? '' : ` ${hm(start + length)}`}` : ''}`;
  return `${when}  ${e.title || 'Untitled'}${e.where ? `  @ ${e.where}` : ''}${year && e.about ? `\n    ${e.about}` : ''}`;
}

/// A calendar as {years: Map(year → lines), next: lines}. Times are on the clock of `home`.
export function calendarText(events, now, home) {
  const years = new Map(), today = Math.floor(toWall(now, home) / DAY) * DAY, thisYear = date(today).getUTCFullYear(), next = [];
  const put = (y, at, text, again) => { const v = years.get(y) ?? years.set(y, { single: [], again: [] }).get(y); (again ? v.again : v.single).push([at, text]); };
  // One moved or cancelled time of a repeating event is an event of its own that replaces that time.
  const moved = new Map();
  for (const e of events) if (e.instead) (moved.get(e.uid) ?? moved.set(e.uid, []).get(e.uid)).push(e.instead);
  const seen = new Set();
  for (const e of events) {
    const id = `${e.uid}\n${e.instead?.wall ?? ''}\n${e.start.wall}\n${e.title}`;
    if (e.off || seen.has(id)) continue;
    seen.add(id);
    const length = e.end - e.start.wall, shift = local(e.start, home) - e.start.wall;
    const many = (e.rule || e.also.length) && !e.instead;
    const x = many ? { ...e, not: [...e.not, ...moved.get(e.uid) ?? []] } : e;
    if (!many) put(date(e.start.wall + shift).getUTCFullYear(), e.start.wall + shift, eventLine(e, e.start.wall + shift, length, true));
    else {
      const from = date(e.start.wall).getUTCFullYear();
      for (let y = Math.max(from, thisYear - 60); y <= thisYear + 1; y++) {
        const hits = repeats(x, Date.UTC(y, 0, 1), Date.UTC(y + 1, 0, 1), 1);
        if (hits.length) put(y, e.start.wall % DAY, `${e.rule ? ruleWords(e) : 'on several days'}${e.start.day ? '' : `, ${hm(e.start.wall + shift)}${length && length < DAY ? `-${hm(e.start.wall + shift + length)}` : ''}`}  ${e.title || 'Untitled'}${e.where ? `  @ ${e.where}` : ''} (since ${ymd(e.start.wall)})`, true);
      }
    }
    // A day more on both sides, since the other clock may be on another day.
    for (const w of repeats(many ? x : { ...x, rule: null, also: [] }, today - DAY - length, today + 31 * DAY)) {
      const at = local({ ...e.start, wall: w }, home);
      if (at < today + 30 * DAY && at + Math.max(length, 1) > today) next.push([at, eventLine(e, at, length)]);
    }
  }
  const sorted = l => l.sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1)).map(x => x[1]);
  return { years: new Map([...years].sort((a, b) => a[0] - b[0]).map(([y, v]) => [y, { single: sorted(v.single), again: sorted(v.again) }])), next: sorted(next), today: ymd(today) };
}

/// The people of a .vcf file as {name, lines}.
export function vcf(text) {
  const out = [];
  // Version 2.1 breaks long values with "=" at the end of a line.
  const joined = [];
  for (const l of text.split('\n')) if (/^[^:]*QUOTED-PRINTABLE[^]*=$/i.test(joined.at(-1) ?? '')) joined.push(joined.pop().slice(0, -1) + l); else joined.push(l);
  let c = null;
  for (const { name, params, value } of contentLines(joined.join('\n'))) {
    if (name === 'BEGIN' && /^vcard$/i.test(value.trim())) { c = { fn: '', n: '', org: '', nick: '', lines: [] }; continue; }
    if (!c) continue;
    if (name === 'END') {
      const title = c.fn || c.n || c.nick || c.org || c.lines[0]?.replace(/^\S+( \([^)]*\))?\s+/, '') || '';
      if (title) out.push({ name: title, lines: [...(c.nick && c.nick !== title ? [`called  ${c.nick}`] : []), ...(c.org && c.org !== title ? [`works at  ${c.org}`] : []), ...c.lines] });
      c = null;
      continue;
    }
    let v = value;
    if (/QUOTED-PRINTABLE/i.test(`${params.ENCODING ?? ''},${params.TYPE ?? ''}`)) {
      const raw = Buffer.from(v.replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))), /[^\0-\xff]/.test(v) ? 'utf8' : 'latin1');
      try { v = new TextDecoder(params.CHARSET ?? 'utf-8', { fatal: !params.CHARSET }).decode(raw); } catch { v = new TextDecoder('windows-1252').decode(raw); }
    }
    const one = line(unescape(v), 300), fields = v.split(/(?<!\\);/).map(x => line(unescape(x), 120));
    if (!one) continue;
    const kinds = (params.TYPE ?? '').toLowerCase().split(',').map(x => ({ cell: 'mobile', mobile: 'mobile', home: 'home', work: 'work', fax: 'fax', main: 'main' })[x]).filter(Boolean), kind = kinds.length ? ` (${[...new Set(kinds)].join(', ')})` : '';
    if (name === 'FN') c.fn ||= one; else if (name === 'N') c.n = line([fields[3], fields[1], fields[2], fields[0], fields[4]].filter(Boolean).join(' '), 120);
    else if (name === 'NICKNAME') c.nick = one; else if (name === 'ORG') c.org = fields.filter(Boolean).join(', ');
    else if (name === 'TEL') c.lines.push(`phone${kind}  ${one.replace(/^tel:/i, '')}`); else if (name === 'EMAIL') c.lines.push(`email${kind}  ${one}`);
    else if (name === 'ADR') { const a = fields.filter(Boolean).join(', '); if (a) c.lines.push(`address${kind}  ${a}`); }
    else if (name === 'BDAY') c.lines.push(`birthday  ${one.replace(/^(\d{4})(\d\d)(\d\d)(T.*)?$/, '$1-$2-$3').replace(/^--(\d\d)-?(\d\d)$/, '$1-$2').replace(/T00.*$/, '')}`);
    else if (name === 'TITLE') c.lines.push(`does  ${one}`); else if (name === 'URL') c.lines.push(`page  ${link(one) ?? ''}`.trim()); else if (name === 'NOTE') c.lines.push(`note  ${one}`);
  }
  return out.map(p => ({ name: p.name, lines: [...new Set(p.lines)] }));
}

// A run of letters and digits that nobody typed: long, mixed, and not words joined by dashes.
function secret(s) {
  for (const run of s.match(/[A-Za-z0-9_\-+/=~.]{20,}/g) ?? []) for (const piece of run.split('/')) {
    if (piece.length < 20) continue;
    if (piece.split(/[-_.+~=]/).every(w => /^([a-z]*|[A-Z]?[a-z]*|[A-Z]*|\d{1,8}|[a-z]{1,12}\d{1,4})$/.test(w) && w.length < 26)) continue;
    if (/\d/.test(piece) && /[A-Za-z]/.test(piece) || piece.length >= 32) return true;
  }
  return false;
}
/// A bookmark's address. One that holds a name and password or a long token keeps only its origin,
/// and one that isn't a web page gives null.
export function link(address) {
  let u;
  try { u = new URL(String(address).trim()); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  let rest = u.pathname + u.search + u.hash;
  try { rest += ' ' + decodeURIComponent(rest); } catch {}
  const named = /[?&;#/=]([\w.-]*(token|secret|passw(or)?d|passwd|pwd|api_?key|apikey|auth|signature|session|sid|credential)|key|sig|code|pw|jwt|otp)=[^&#]/i.test(rest);
  if (u.username || u.password || named || rest.length > 2000 || secret(rest)) return u.origin + '/';
  return u.href;
}

/// Folders of links from Chromium's Bookmarks file: [{folder: [names], title, url}].
export function chromium(text) {
  const out = [], roots = JSON.parse(text)?.roots ?? {};
  const go = (n, at) => {
    if (out.length >= 20000 || at.length > 20 || !n || typeof n !== 'object') return;
    if (n.type === 'url') out.push({ folder: at, title: line(n.name, 200), url: n.url });
    else if (Array.isArray(n.children)) for (const c of n.children) go(c, c?.type === 'folder' ? [...at, line(c.name, 60)] : at);
  };
  go(roots.bookmark_bar, ['Toolbar']); go(roots.other, ['Other']); go(roots.synced, ['Mobile']);
  return out;
}
/// The same from Firefox's two tables.
export function firefox(marks, places) {
  const by = new Map(marks.map(m => [m.id, m])), url = new Map(places.map(p => [p.id, p.url])), out = [];
  const ROOTS = { toolbar_____: 'Toolbar', menu________: 'Menu', unfiled_____: 'Other', mobile______: 'Mobile' };
  for (const m of marks) {
    if (m.type !== 1 || !url.has(m.fk)) continue;
    const at = [];
    let p = by.get(m.parent), root = '';
    for (let n = 0; p && n < 20 && !root; n++) { if (ROOTS[p.guid]) root = ROOTS[p.guid]; else if (p.guid === 'tags________') break; else at.unshift(line(p.title, 60)); p = by.get(p.parent); }
    if (root) out.push({ folder: [root, ...at], title: line(m.title, 200), url: url.get(m.fk) });
  }
  return out;
}
/// The same from Safari's list.
export function safari(top) {
  const out = [];
  const go = (n, at, deep) => {
    if (deep > 20 || out.length >= 20000 || !n || typeof n !== 'object') return;
    if (typeof n.URLString === 'string') out.push({ folder: at, title: line(n.URIDictionary?.title, 200), url: n.URLString });
    if (Array.isArray(n.Children)) for (const c of n.Children) {
      const name = { BookmarksBar: 'Toolbar', BookmarksMenu: 'Menu', 'com.apple.ReadingList': 'Reading list' }[line(c?.Title)] || line(c?.Title, 60);
      go(c, Array.isArray(c?.Children) ? [...at, name || 'Other'] : at, deep + 1);
    }
  };
  go(top, [], 0);
  return out.map(x => x.folder.length ? x : { ...x, folder: ['Other'] });
}

/// Apple's binary property list. Anything odd gives null.
export function plist(b) {
  if (b.toString('latin1', 0, 8) !== 'bplist00' || b.length < 40) return null;
  const t = b.length - 32, wide = b[t + 6], ref = b[t + 7], count = Number(b.readBigUInt64BE(t + 8)), top = Number(b.readBigUInt64BE(t + 16)), table = Number(b.readBigUInt64BE(t + 24));
  const num = (at, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[at + i]; return v; };
  if (![1, 2, 3, 4].includes(wide) || ![1, 2, 3, 4].includes(ref) || count > 2e6 || table + count * wide > b.length) return null;
  let budget = 1e6;
  const read = (i, deep) => {
    if (deep > 60 || i >= count || budget-- < 0) throw new Error();
    let at = num(table + i * wide, wide);
    const kind = b[at] >> 4;
    let n = b[at] & 15;
    at++;
    if (kind === 0) return n === 9 ? true : n === 8 ? false : null;
    if (kind === 1) return num(at, 1 << n);
    if (kind === 2) return n === 3 ? b.readDoubleBE(at) : b.readFloatBE(at);
    if (kind === 3) return null;
    if (n === 15) { const k = 1 << (b[at] & 15); n = num(at + 1, k); at += 1 + k; }
    if (at + n > t) throw new Error();
    if (kind === 5) return b.toString('latin1', at, at + n);
    if (kind === 6) return new TextDecoder('utf-16be').decode(b.subarray(at, at + n * 2));
    if (kind === 10) return Array.from({ length: n }, (_, k) => read(num(at + k * ref, ref), deep + 1));
    if (kind === 13) { const o = Object.create(null); for (let k = 0; k < n; k++) o[read(num(at + k * ref, ref), deep + 1)] = read(num(at + (n + k) * ref, ref), deep + 1); return o; }
    return null;
  };
  try { return read(top, 0); } catch { return null; }
}

/// A note from Google Keep's export, or null when it is in the bin or isn't one.
export function keep(text) {
  let k;
  try { k = JSON.parse(text); } catch { return null; }
  if (!k || typeof k !== 'object' || k.isTrashed || typeof (k.textContent ?? '') !== 'string' || k.textContent === undefined && !Array.isArray(k.listContent)) return null;
  const title = line(k.title, 120), first = line((k.textContent ?? k.listContent?.[0]?.text ?? '').split('\n')[0], 40), made = Number(k.createdTimestampUsec);
  const body = [k.textContent, ...(k.listContent ?? []).map(i => `- [${i?.isChecked ? 'x' : ' '}] ${line(i?.text, 2000)}`)].filter(Boolean).join('\n');
  const tags = (k.labels ?? []).map(l => '#' + part(l?.name ?? '', 30)).join(' ');
  if (!title && !body) return null;
  return { title: title || first || (made ? ymd(made / 1000) : 'note'), text: [title && `# ${title}`, body, tags].filter(Boolean).join('\n\n') + '\n' };
}

/// Plain text of an HTML note.
export function html(text) {
  const names = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '’', nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', hellip: '…', bull: '•' };
  return text.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|head|template)\b[\s\S]*?<\/\1\s*>/gi, '').replace(/\s+/g, ' ')
    .replace(/<h([1-6])\b[^>]*>/gi, (_, n) => `\n\n${'#'.repeat(n)} `).replace(/<li\b[^>]*>/gi, '\n- ').replace(/<(br|\/?(div|p|ul|ol|tr|table|blockquote|\/h[1-6]))\b[^>]*>|<\/h[1-6]>/gi, '\n').replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|\w{2,8});/gi, (m, e) => { if (e[0] !== '#') return names[e.toLowerCase()] ?? m; const c = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1); return c > 31 && c < 0x110000 && (c < 0xd800 || c > 0xdfff) ? String.fromCodePoint(c) : ' '; })
    .split('\n').map(l => l.trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

export const hue = c => {
  const [r, g, b] = [c >> 16 & 255, c >> 8 & 255, c & 255], hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo;
  if (!d) return { h: 0, s: 0, l: hi / 255 };
  const h = hi === r ? (g - b) / d % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: d / hi, l: (hi + lo) / 510 };
};
/// The few colours a small picture is made of, most of it first.
export function colours(rows, most = 4) {
  const bins = new Map();
  for (const r of rows) for (let i = 0; i + 6 <= r.length; i += 6) {
    const c = parseInt(r.slice(i, i + 6), 16), k = c >> 20 << 8 | (c >> 12 & 15) << 4 | c >> 4 & 15, b = bins.get(k) ?? bins.set(k, [0, 0, 0, 0]).get(k);
    b[0] += c >> 16 & 255; b[1] += c >> 8 & 255; b[2] += c & 255; b[3]++;
  }
  const out = [];
  for (const [r, g, b, n] of [...bins.values()].sort((a, b) => b[3] - a[3])) {
    const c = [r / n, g / n, b / n].map(Math.round);
    if (out.every(o => Math.abs(o[0] - c[0]) + Math.abs(o[1] - c[1]) + Math.abs(o[2] - c[2]) > 90)) out.push(c);
    if (out.length === most) break;
  }
  return out.map(c => c[0] << 16 | c[1] << 8 | c[2]);
}

/// The closest of Heme's own looks. Only one of them is light.
export function closest({ light, accent, wallpaper = [] }) {
  if (light === undefined && wallpaper.length) light = hue(wallpaper[0]).l > 0.72;
  if (light) return 'marrow';
  const c = [accent, ...wallpaper].filter(x => x !== undefined && x !== null).map(hue).find(x => x.s > 0.25 && x.l > 0.08);
  if (!c) return 'oxygen';
  return c.h < 18 || c.h >= 335 ? 'hemoglobin' : c.h < 75 ? 'plasma' : c.h < 245 ? 'oxygen' : 'vein';
}
