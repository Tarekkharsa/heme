// Finds a Chrome, starts it without a window and with an empty profile of its own, and talks to it over
// two pipes that no other program can reach.
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import path from 'node:path';
import { No, runDir } from './own.mjs';

const NAMES = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'microsoft-edge-stable'];
const APPS = ['Google Chrome.app/Contents/MacOS/Google Chrome', 'Chromium.app/Contents/MacOS/Chromium', 'Microsoft Edge.app/Contents/MacOS/Microsoft Edge'].map(x => `/Applications/${x}`);

export function findChrome() {
  const all = [process.env.HEME_BROWSER, ...(process.env.PATH ?? '').split(path.delimiter).flatMap(d => NAMES.map(n => path.join(d, n))), ...APPS];
  // In the order of names, not of folders: the same browser is taken whatever PATH says.
  const rank = p => p === process.env.HEME_BROWSER ? -1 : NAMES.indexOf(path.basename(p));
  const there = all.filter(p => { try { fs.accessSync(p, fs.constants.X_OK); return fs.statSync(p).isFile(); } catch { return false; } });
  return there.sort((a, b) => rank(a) - rank(b))[0];
}

const FLAGS = [
  '--headless=new', '--remote-debugging-pipe', '--no-first-run', '--no-default-browser-check', '--mute-audio', '--hide-scrollbars',
  '--disable-sync', '--disable-extensions', '--disable-default-apps', '--disable-component-update', '--disable-background-networking', '--disable-domain-reliability', '--disable-breakpad', '--no-pings',
  '--password-store=basic', '--use-mock-keychain', '--deny-permission-prompts', '--disable-notifications', '--disable-save-password-bubble', '--disable-quic', '--disable-smooth-scrolling', '--font-render-hinting=none',
  // What looks for televisions and speakers at home, and what tells others about the pages.
  '--disable-features=MediaRouter,DialMediaRouteProvider,GlobalMediaControls,Translate,OptimizationHints,AutofillServerCommunication,InterestFeedContentSuggestions,CertificateTransparencyComponentUpdater',
  '--disk-cache-size=50000000', '--js-flags=--max-old-space-size=512',
];

/// Starts the browser. Everything it loads goes through the gate at `port`, also what is on this computer.
export async function startChrome(port, gone) {
  const exe = findChrome();
  if (!exe) throw new No('There is no Chrome, Chromium or Edge on this computer.');
  for (const old of fs.readdirSync(runDir())) if (old.startsWith('profile-')) fs.rmSync(path.join(runDir(), old), { recursive: true, force: true });
  const profile = fs.mkdtempSync(path.join(runDir(), 'profile-'));
  fs.mkdirSync(path.join(profile, 'Default'));
  // Calls between browsers look for a way around the proxy, and their offers name the addresses at home.
  fs.writeFileSync(path.join(profile, 'Default', 'Preferences'), JSON.stringify({ webrtc: { ip_handling_policy: 'disable_non_proxied_udp' }, credentials_enable_service: false, profile: { password_manager_enabled: false } }));
  const child = spawn(exe, [...FLAGS, `--user-data-dir=${profile}`, `--proxy-server=http://127.0.0.1:${port}`, '--proxy-bypass-list=<-loopback>', '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', 'about:blank'],
    { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], detached: true });
  const say = child.stdio[3], hear = child.stdio[4], waiting = new Map(), on = new Map();
  let next = 1, dead = false, rest = [];
  const end = () => {
    if (!dead) { dead = true; for (const w of waiting.values()) w.no(new No('The browser ended.')); waiting.clear(); gone(); }
    try { process.kill(-child.pid, 'SIGKILL'); } catch {}
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {}
  };
  child.on('error', end).on('exit', end);
  say.on('error', () => {}); hear.on('error', () => {});
  hear.on('data', d => {
    for (let i; (i = d.indexOf(0)) >= 0; d = d.subarray(i + 1)) {
      const m = JSON.parse(Buffer.concat([...rest, d.subarray(0, i)]).toString()); rest = [];
      if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); if (w) { clearTimeout(w.late); m.error ? w.no(new Error(`${w.method}: ${m.error.message}`)) : w.yes(m.result); } }
      else on.get(m.sessionId ?? '')?.(m.method, m.params);
    }
    if (d.length) rest.push(d);
  });
  const send = (method, params = {}, sessionId, patience = 10_000) => new Promise((yes, no) => {
    if (dead) return no(new No('The browser ended.'));
    const id = next++, late = setTimeout(() => { waiting.delete(id); no(Object.assign(new No('The page doesn’t answer.'), { method })); }, patience);
    waiting.set(id, { yes, no, late, method });
    say.write(JSON.stringify({ id, method, params, sessionId }) + '\0');
  });
  return { send, on, end, get dead() { return dead; } };
}
