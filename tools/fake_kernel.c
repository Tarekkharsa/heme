/* A stand-in for the kernel, for testing the bodies: it has the kernel's exports, writes down
   everything the body does, and does what a typed line says. Its ledger is that list, so a test
   reads the file (or localStorage) instead of the screen.

     dial HOST:PORT   send TEXT   burst COUNT SIZE   get URL   ask TEXT   trap   off
     listen on|off    play COUNT SIZE   hush   job KIND TEXT   bigjob KIND SIZE   unlock
     rings TEXT       what rings, with ^ for a tab and | for a line end   ringing on|off
     open ADDRESS     for an app of the system
     say TEXT         new words for who listens

   A frame `run LINE` from the hub does the same, for a body without a keyboard. F9 held is `listen`. */
typedef unsigned char u8; typedef unsigned int u32; typedef unsigned long long u64;
#define EXPORT(name) __attribute__((export_name(#name))) name

extern u8 __heap_base;
static u32 top;
u32 EXPORT(blood_alloc)(u32 n, u32 align) {
  if (!top) top = (u32)&__heap_base;
  u32 p = (top + align - 1) & -align;
  top = p + n;
  u32 have = __builtin_wasm_memory_size(0);
  if (top > have * 65536 && __builtin_wasm_memory_grow(0, (top + 65535) / 65536 - have) == (u64)-1) return 0;
  return p;
}
void EXPORT(blood_free)(u32 p, u32 n) { if (p + n == top) top = p; }

#include "fake_seal.h"
enum { CAP = 1 << 20 };
static u8 log[CAP]; static u32 len; static int dirty, drew;
static char line[4096]; static u32 line_len;
static char dial[300]; static u32 dial_len; static int dial_due;
static char asks[40][400]; static u32 ask_id[40], ask_len[40], ask_count, last_id;
static char question[400]; static u32 question_len;
static u8 out[8][4096]; static u32 out_len[8], out_count, burst, burst_size, burst_at;
static int off, listening, unlocking; static u32 letters;
static u32 heard, most, rises, peak, jump; static int before, below;
static u32 play_count, play_size, play_at;
static char rings[4096]; static u32 rings_len; static int rings_new, ringing;
static char address[4096]; static u32 address_len;
static char told[400]; static u32 told_len;
static char jobs[24][420]; static u32 job_id[24], job_len[24], job_big[24], job_count, last_job;

static void ch(u8 c) { if (len < CAP) log[len++] = c; }
static void str(const char* s) { while (*s) ch(*s++); }
static void num(u64 n) { char t[24]; int i = 0; do t[i++] = '0' + n % 10; while (n /= 10); while (i) ch(t[--i]); }
static void field(const char* name, u64 n) { ch(' '); str(name); ch('='); num(n); }
static void text(const u8* p, u32 n) { ch(' '); for (u32 i = 0; i < n && i < 240; i++) ch(p[i] >= 32 && p[i] < 127 ? p[i] : '~'); }
static u32 sum(const u8* p, u32 n) { u32 h = 2166136261u; for (u32 i = 0; i < n; i++) h = (h ^ p[i]) * 16777619; return h; }
static void end(void) { ch('\n'); dirty = drew = 1; }
static u32 give(u8* to, u32 cap, const void* s, u32 n) { if (n > cap) return 0; for (u32 i = 0; i < n; i++) to[i] = ((const u8*)s)[i]; return n; }
static int starts(const char* w, u32* at) { u32 i = 0; while (w[i]) { if (i >= line_len || line[i] != w[i]) return 0; i++; } *at = i; return 1; }
static u32 number(u32* at) { u32 n = 0; while (*at < line_len && line[*at] == ' ') ++*at; while (*at < line_len && line[*at] >= '0' && line[*at] <= '9') n = n * 10 + line[(*at)++] - '0'; return n; }

static void add_job(u32 at, int big) {
  if (job_count >= 24) return;
  u32 n = 0; char* j = jobs[job_count];
  while (at < line_len && line[at] != ' ') j[n++] = line[at++];
  j[n++] = '\n'; at++;
  job_big[job_count] = big ? number(&at) : 0;
  while (!big && at < line_len && n < 420) j[n++] = line[at++];
  job_len[job_count] = n; job_id[job_count++] = ++last_job;
}
/* What was heard, summed up: enough to know a tone, its loudness and whether pieces are missing. */
static void hear(int on) {
  if (listening && !on) { str("heard"); field("size", heard); field("most", most); field("rises", rises); field("peak", peak); field("jump", jump); end(); }
  if (!listening && on) heard = most = rises = peak = jump = before = below = 0;
  listening = on;
}

static void run(void) {
  u32 at;
  if (starts("dial ", &at)) { dial_len = give((u8*)dial, sizeof dial, line + at, line_len - at); dial_due = 1; }
  else if (starts("send ", &at) && out_count < 8) out_len[out_count] = give(out[out_count], 4096, line + at, line_len - at), out_count++;
  else if (starts("burst ", &at)) { burst = number(&at); burst_size = number(&at); burst_at = 0; }
  else if (starts("get ", &at) && ask_count < 40) { ask_id[ask_count] = ++last_id; ask_len[ask_count] = give((u8*)asks[ask_count], 400, line + at, line_len - at); ask_count++; }
  else if (starts("ask ", &at)) question_len = give((u8*)question, sizeof question, line + at, line_len - at);
  else if (starts("listen on", &at)) hear(1);
  else if (starts("listen off", &at)) hear(0);
  else if (starts("play ", &at)) { play_count = number(&at); play_size = number(&at); }
  else if (starts("hush", &at)) play_count = 0;
  else if (starts("job ", &at)) add_job(at, 0);
  else if (starts("bigjob ", &at)) add_job(at, 1);
  else if (starts("unlock", &at)) unlocking = 1;
  else if (starts("rings ", &at)) { rings_len = give((u8*)rings, sizeof rings, line + at, line_len - at); rings_new = 1; for (u32 i = 0; i < rings_len; i++) if (rings[i] == '^') rings[i] = '\t'; else if (rings[i] == '|') rings[i] = '\n'; }
  else if (starts("ringing on", &at)) ringing = 1;
  else if (starts("ringing off", &at)) ringing = 0;
  else if (starts("open ", &at)) address_len = give((u8*)address, sizeof address, line + at, line_len - at);
  else if (starts("say ", &at)) { told_len = give((u8*)told, sizeof told, line + at, line_len - at); drew = 1; }
  else if (starts("trap", &at)) __builtin_trap();
  else if (starts("letters ", &at)) letters = number(&at);
  else if (starts("off", &at)) off = 1;
}

u64 EXPORT(heme_boot)(u32 cols, u32 rows, u64 wall, u32 powers, const u8* body, u32 n) {
  str("boot"); field("cols", cols); field("rows", rows); field("wall", wall); field("powers", powers); text(body, n); end();
  return 1;
}
/* The new lines come first in memory, so the saved ones are put in front of them. */
u32 EXPORT(heme_load)(u64 h, const u8* raw, u32 n, u32 crashed) {
  u32 fresh = len;
  if (n + fresh < CAP) { for (u32 i = fresh; i--;) log[n + i] = log[i]; for (u32 i = 0; i < n; i++) log[i] = raw[i]; len = n + fresh; }
  /* Like the real one, it still knows its circle after a restart. */
  for (u32 i = 0; i + 9 < n; i++) if ((!i || raw[i - 1] == '\n') && raw[i] == 'c' && raw[i + 4] == 'd' && raw[i + 5] == 'i' && raw[i + 8] == ' ') { u32 e = i + 9; while (e < n && raw[e] != '\n') e++; dial_len = give((u8*)dial, sizeof dial, raw + i + 9, e - i - 9); }
  dial_due = dial_len > 0;
  str("load"); field("size", n); field("crashed", crashed); end();
  return n > 0;
}
void EXPORT(heme_resize)(u64 h, u32 c, u32 r) { str("resize"); field("cols", c); field("rows", r); end(); }
void EXPORT(heme_key)(u64 h, u32 code, u32 mods) {
  str("key "); num(code); ch(' '); num(mods); end();
  if (code == 13) { str("cmd "); for (u32 i = 0; i < line_len; i++) ch(line[i]); end(); dirty = 1; run(); line_len = 0; }
  else if (code == 0x10029) hear(1);
  else if (code == 0x10049) hear(0);
  else if (code >= 32 && code < 127 && line_len < sizeof line) line[line_len++] = code;
}
void EXPORT(heme_touch)(u64 h, u32 x, u32 y) { str("touch "); num(x); ch(' '); num(y); end(); }
void EXPORT(heme_pointer)(u64 h, u32 kind, u32 x, u32 y) { str("pointer "); num(kind); ch(' '); num(x); ch(' '); num(y); end(); }
u32 EXPORT(heme_typing)(u64 h, u32 x, u32 y) { return 0; }
u32 EXPORT(heme_tick)(u64 h, u64 now) {
  static u64 last;
  if (now <= last) { str("TIME WENT BACK"); end(); }
  last = now;
  u32 r = dirty | (question_len > 0) << 1 | off << 2 | drew << 3 | dial_due << 4 | (out_count + burst > 0) << 5 | (ask_count > 0) << 6
    | listening << 7 | (play_count > 0) << 8 | (job_count > 0) << 9 | unlocking << 10 | ringing << 12 | rings_new << 13 | (address_len > 0) << 14;
  drew = 0;
  return r;
}
/* Long sleeps, so that a body which misses what should wake it is found out. */
u32 EXPORT(heme_letters)(u64 h) { return letters; }
u32 EXPORT(heme_rest)(u64 h) { return dirty | drew | off | dial_due | unlocking | listening | rings_new || question_len || address_len || out_count + burst + ask_count + play_count + job_count ? 10 : ringing ? 500 : 8000; }
void EXPORT(heme_now)(u64 h, u64 now) {}
void EXPORT(heme_strain)(u64 h, u32 cpu, u32 memory, u32 heat) {}
u32 EXPORT(heme_log_out)(u64 h, u8* to, u32 cap) { return 0; }
void EXPORT(heme_leaving)(u64 h, u32 how) { str("leaving"); field("how", how); end(); }
void EXPORT(heme_battery)(u64 h, u32 percent, u32 state) { if (state) { str("battery"); field("percent", percent); field("state", state); end(); } }
u32 EXPORT(heme_paint)(u64 h, u32* px, u32 n, u32 stride, u32 scale, u32 mode) { return 0; }
u32 EXPORT(heme_ansi)(u64 h, u8* to, u32 cap) { static const char s[] = "\x1b[1;1Hfake kernel"; return give(to, cap, s, sizeof s - 1); }
u32 EXPORT(heme_save)(u64 h, u8* to, u32 cap) { dirty = 0; return give(to, cap, log, len); }
void EXPORT(heme_note)(u64 h, const u8* s, u32 n) { str("note"); text(s, n); end(); }
u32 EXPORT(heme_outbox)(u64 h, u8* to, u32 cap) { u32 n = question_len; question_len = 0; return give(to, cap, question, n); }
void EXPORT(heme_reply)(u64 h, const u8* s, u32 n) { str("reply"); text(s, n); end(); }
void EXPORT(heme_seed)(u64 h, const u8* s, u32 n) { str("seed"); field("size", n); field("sum", sum(s, n)); end(); }
void EXPORT(heme_zone)(u64 h, u32 m) { str("zone "); num(m); end(); }
void EXPORT(heme_hear)(u64 h, const u8* s, u32 n) {
  if (!listening || n & 1) { str("BAD SOUND"); field("size", n); end(); }
  if (n > most) most = n;
  for (u32 i = 0; i + 1 < n; i += 2) {
    int v = (short)(s[i] | s[i + 1] << 8), d = v - before;
    if (heard && (d < 0 ? -d : d) > jump) jump = d < 0 ? -d : d;
    if ((v < 0 ? -v : v) > peak) peak = v < 0 ? -v : v;
    if (v < -300) below = 1; else if (v > 300 && below) { below = 0; rises++; }
    before = v; heard += 2;
  }
}
/* A 600 Hz tone at 24,000 a second. */
u32 EXPORT(heme_play_out)(u64 h, u8* to, u32 cap) {
  if (!play_count) return 0;
  for (u32 i = 0; i + 1 < play_size; i += 2, play_at++) { int k = play_at % 40, v = (k < 20 ? k - 10 : 30 - k) * 800; to[i] = v; to[i + 1] = v >> 8; }
  play_count--; return play_size;
}
u32 EXPORT(heme_job_out)(u64 h, u8* to, u32 cap) {
  if (!job_count) return 0;
  u32 n = 0, id = job_id[0]; char t[12]; int i = 0;
  do t[i++] = '0' + id % 10; while (id /= 10); while (i) to[n++] = t[--i];
  to[n++] = ' '; n += give(to + n, cap - n, jobs[0], job_len[0]);
  for (u32 k = 0; k < job_big[0]; k++) to[n++] = (u8)(k * 31 + (k >> 8));
  job_count--;
  for (u32 k = 0; k < job_count; k++) { job_id[k] = job_id[k + 1]; job_len[k] = job_len[k + 1]; job_big[k] = job_big[k + 1]; give((u8*)jobs[k], 420, jobs[k + 1], job_len[k]); }
  return n;
}
void EXPORT(heme_job_in)(u64 h, u32 id, u32 status, const u8* s, u32 n) { str("job "); num(id); ch(' '); num(status); field("size", n); field("sum", sum(s, n)); text(s, n); end(); }
void EXPORT(heme_unlocked)(u64 h, u32 ok) { str("unlocked "); num(ok); end(); unlocking = 0; }
u32 EXPORT(heme_rings)(u64 h, u8* to, u32 cap) { rings_new = 0; return give(to, cap, rings, rings_len); }
/* The same few things always, and what was told last. */
u32 EXPORT(heme_parts)(u64 h, u8* to, u32 cap) {
  static const char rest[] = "focus\tthe box: press me, button\nhead\t2 1 10 1\tthe box\nbutton\t2 3 10 2\tpress me\non\t2 6 10 1\tdone already\noff\t2 7 10 1\tstill to do\nfield\t2 9 12 1\twrite here\n";
  u32 n = 0; if (cap < 5000) return 0;
  if (told_len) { n += give(to, cap, "said\t", 5); n += give(to + n, cap - n, told, told_len); to[n++] = '\n'; }
  return n + give(to + n, cap - n, rest, sizeof rest - 1);
}
u32 EXPORT(heme_open)(u64 h, u8* to, u32 cap) { u32 n = address_len; address_len = 0; return give(to, cap, address, n); }
u32 EXPORT(heme_sheet)(u64 h, u8* to, u32 cap) { static const char s[] = "<!doctype html><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'\"><title>Sheet</title><style>p{color:#123456}</style><p>A sheet</p>"; return give(to, cap, s, sizeof s - 1); }
void EXPORT(heme_rang)(u64 h, const u8* s, u32 n) { str("rang"); text(s, n); end(); }
u32 EXPORT(heme_machine_out)(u64 h, u8* to, u32 cap) { return 0; }
void EXPORT(heme_machine_in)(u64 h, const u8* s, u32 n) {}
u32 EXPORT(heme_media_out)(u64 h, u8* to, u32 cap) { return 0; }
void EXPORT(heme_media_in)(u64 h, const u8* s, u32 n) {}
u32 EXPORT(heme_pictures)(u64 h, u8* to, u32 cap) { return 0; }
void EXPORT(heme_guest)(u64 h, u32 id, u32 state, u32 w, u32 hh, const u8* s, u32 n) { str("guest "); num(id); ch(' '); num(state); text(s, n); end(); }
void EXPORT(heme_guest_programs)(u64 h, const u8* s, u32 n) { str("programs"); text(s, n); end(); }
u32 EXPORT(heme_guest_out)(u64 h, u8* to, u32 cap) { return 0; }
void EXPORT(heme_hub)(u64 h, const u8* s, u32 n) { str("hub"); text(s, n); end(); }
void EXPORT(heme_join)(u64 h, const u8* s, u32 n) { str("join"); text(s, n); end(); }
u32 EXPORT(heme_dial)(u64 h, u8* to, u32 cap) { dial_due = 0; return give(to, cap, dial, dial_len); }
void EXPORT(heme_linked)(u64 h, u32 up) {
  str("linked "); num(up); end();
  out_count = 0; burst = 0;
  if (up) { for (u32 i = 0; i < 37; i++) out[0][i] = i < 5 ? "HEME1"[i] : 'r'; out_len[0] = 37; out_count = 1; }
}
u32 EXPORT(heme_link_out)(u64 h, u8* to, u32 cap) {
  if (out_count) {
    u32 n = give(to, cap, out[0], out_len[0]);
    for (u32 i = 1; i < out_count; i++) { give(out[i - 1], 4096, out[i], out_len[i]); out_len[i - 1] = out_len[i]; }
    out_count--; return n;
  }
  if (!burst) return 0;
  for (u32 i = 0; i < burst_size; i++) to[i] = (u8)(burst_at * 7 + i * 31 + (i >> 8));
  burst--; burst_at++;
  return burst_size;
}
void EXPORT(heme_link_in)(u64 h, const u8* s, u32 n) { str("in"); field("size", n); field("sum", sum(s, n)); text(s, n < 60 ? n : 60); end(); if (n > 4 && s[0] == 'r' && s[1] == 'u' && s[2] == 'n' && s[3] == ' ') { line_len = give((u8*)line, sizeof line, s + 4, n - 4); run(); line_len = 0; } }
u32 EXPORT(heme_net_out)(u64 h, u8* to, u32 cap) {
  if (!ask_count) return 0;
  u32 n = 0, id = ask_id[0]; char t[12]; int i = 0;
  do t[i++] = '0' + id % 10; while (id /= 10); while (i) to[n++] = t[--i];
  to[n++] = '\n'; n += give(to + n, cap - n, asks[0], ask_len[0]);
  ask_count--;
  for (u32 k = 0; k < ask_count; k++) { ask_id[k] = ask_id[k + 1]; ask_len[k] = ask_len[k + 1]; give((u8*)asks[k], 400, asks[k + 1], ask_len[k]); }
  return n;
}
void EXPORT(heme_net_in)(u64 h, u32 id, u32 status, const u8* s, u32 n) { str("net "); num(id); ch(' '); num(status); field("size", n); text(s, n); end(); }
u64 EXPORT(heme_selftest)(void) { return 0xFA4E; }
