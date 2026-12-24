/* A stand-in for the kernel, for testing the desktop body: it has the kernel's exports, writes
   down everything the body does (its ledger is that list), and gives guests places by itself.
   A note that starts with ! is an order:

     !place ID X Y W H   !hide ID   !focus ID   !close ID   !start PROGRAM   !lines TEXT|TEXT
     !job KIND BYTES   !stop NUMBER   !net URL   !trap   !hang   !manual   !off   !ringing 1 or 0 */
typedef unsigned char u8; typedef unsigned int u32; typedef unsigned long long u64;
#define EXPORT(name) __attribute__((export_name(#name))) name

extern u8 __heap_base;
static u32 top;
u32 EXPORT(blood_alloc)(u32 n, u32 align) {
  if (!top) top = (u32)&__heap_base;
  u32 p = (top + align - 1) & -align; top = p + n;
  u32 have = __builtin_wasm_memory_size(0);
  if (top > have * 65536 && __builtin_wasm_memory_grow(0, (top + 65535) / 65536 - have) == (u32)-1) return 0;
  return p;
}
void EXPORT(blood_free)(u32 p, u32 n) { if (p + n == top) top = p; }

#include "fake_seal.h"
enum { CAP = 1 << 20, MOST = 64 };
static u8 log[CAP]; static u32 len, cols, rows, powers, letters; static int dirty, drew, off, manual, ringing;
static struct { u32 id, x, y, w, h; int placed; } guests[MOST]; static u32 count, focus;
static char out[8192]; static u32 out_len; static char job[70000]; static u32 job_len, job_id, stop_id; static char url[600]; static u32 url_len;

static void ch(u8 c) { if (len < CAP) log[len++] = c; }
static void str(const char* s) { while (*s) ch((u8)*s++); }
static void num(u64 n) { char t[24]; int i = 0; do t[i++] = (char)('0' + n % 10); while (n /= 10); while (i) ch((u8)t[--i]); }
static void nums(const char* what, u32 a, u32 b, u32 c) { str(what); ch(' '); num(a); ch(' '); num(b); ch(' '); num(c); }
static void text(const u8* p, u32 n, u32 most) { ch(' '); for (u32 i = 0; i < n && i < most; i++) ch(p[i] >= 32 && p[i] != 127 ? p[i] : p[i] == '\n' ? '|' : '~'); }
static void end(void) { ch('\n'); dirty = drew = 1; }
static u32 give(u8* to, u32 cap, const void* s, u32 n) { if (n > cap) return 0; for (u32 i = 0; i < n; i++) to[i] = ((const u8*)s)[i]; return n; }

static void o(const char* s) { while (*s && out_len < sizeof out) out[out_len++] = *s++; }
static void on(u32 n) { char t[12]; int i = 11; t[i] = 0; do t[--i] = (char)('0' + n % 10); while (n /= 10); o(" "); o(t + i); }
static void place(u32 i) { o("place"); on(guests[i].id); on(guests[i].x); on(guests[i].y); on(guests[i].w); on(guests[i].h); o("\n"); guests[i].placed = 1; }
static void set_focus(u32 id) { focus = id; o("focus"); on(id); o("\n"); }
static void arrange(void) {
  if (manual) return;
  for (u32 i = 0; i < count; i++) {
    u32 w = count > 1 ? cols / 2 : cols, h = count > 2 ? (rows - 2) / 2 : rows - 2;
    guests[i].x = (i & 1) * w + 1; guests[i].y = 2 + (i >> 1 & 1) * h; guests[i].w = w - 2; guests[i].h = h - 2; place(i);
  }
}
static int starts(const u8* s, u32 n, const char* w) { u32 i = 0; for (; w[i]; i++) if (i >= n || s[i] != (u8)w[i]) return 0; return (int)i; }
static u32 number(const u8* s, u32 n, u32* at) { u32 v = 0; while (*at < n && s[*at] == ' ') ++*at; while (*at < n && s[*at] >= '0' && s[*at] <= '9') v = v * 10 + s[(*at)++] - '0'; return v; }
static void order(const u8* s, u32 n) {
  u32 at; int k;
  if ((k = starts(s, n, "!lines "))) { for (at = (u32)k; at < n && out_len < sizeof out; at++) out[out_len++] = s[at] == '|' ? '\n' : (char)s[at]; o("\n"); }
  else if ((k = starts(s, n, "!job "))) { job_len = 0; for (at = (u32)k; at < n; at++) job[job_len++] = (char)s[at]; for (u32 i = 0; i < job_len; i++) if (job[i] == ' ') { job[i] = '\n'; break; } job_id++; }
  else if ((k = starts(s, n, "!stop "))) { at = (u32)k; stop_id = number(s, n, &at); }
  else if ((k = starts(s, n, "!net "))) url_len = give((u8*)url, sizeof url, s + k, n - (u32)k);
  else if ((k = starts(s, n, "!letters "))) { at = (u32)k; letters = number(s, n, &at); }
  else if (starts(s, n, "!trap")) __builtin_trap();
  else if (starts(s, n, "!hang")) for (volatile u32 i = 0;; i++) {}
  else if (starts(s, n, "!manual")) manual = 1;
  else if (starts(s, n, "!off")) off = 1;
  else if ((k = starts(s, n, "!ringing "))) ringing = s[k] == '1';
  else if ((k = starts(s, n, "!place "))) { at = (u32)k; u32 id = number(s, n, &at); for (u32 i = 0; i < count; i++) if (guests[i].id == id) { guests[i].x = number(s, n, &at); guests[i].y = number(s, n, &at); guests[i].w = number(s, n, &at); guests[i].h = number(s, n, &at); place(i); } }
  else if ((k = starts(s, n, "!focus "))) { at = (u32)k; set_focus(number(s, n, &at)); }
  else { for (at = 1; at < n && out_len < sizeof out; at++) out[out_len++] = (char)s[at]; o("\n"); if ((k = starts(s, n, "!hide "))) { at = (u32)k; u32 id = number(s, n, &at); for (u32 i = 0; i < count; i++) if (guests[i].id == id) guests[i].placed = 0; } }
  drew = 1;
}

u64 EXPORT(heme_boot)(u32 c, u32 r, u64 wall, u32 p, const u8* body, u32 n) { cols = c; rows = r; powers = p; nums("boot", c, r, p); text(body, n, 60); end(); return 1; }
u32 EXPORT(heme_load)(u64 h, const u8* raw, u32 n, u32 crashed) {
  u32 fresh = len;
  if (n + fresh < CAP) { for (u32 i = fresh; i--;) log[n + i] = log[i]; for (u32 i = 0; i < n; i++) log[i] = raw[i]; len = n + fresh; }
  nums("load", n, crashed, 0); end(); return n > 0;
}
void EXPORT(heme_resize)(u64 h, u32 c, u32 r) { cols = c; rows = r; nums("resize", c, r, 0); arrange(); end(); }
void EXPORT(heme_key)(u64 h, u32 code, u32 mods) { nums("key", code, mods, 0); end(); }
void EXPORT(heme_touch)(u64 h, u32 x, u32 y) {}
u32 EXPORT(heme_typing)(u64 h, u32 x, u32 y) { return 0; }
void EXPORT(heme_pointer)(u64 h, u32 kind, u32 x, u32 y) {
  nums("pointer", kind, x, y); end();
  if (kind) return;
  u32 id = 0; for (u32 i = 0; i < count; i++) if (guests[i].placed && x >= guests[i].x && x < guests[i].x + guests[i].w && y >= guests[i].y && y < guests[i].y + guests[i].h) id = guests[i].id;
  if (id != focus) set_focus(id);
}
u32 EXPORT(heme_tick)(u64 h, u64 now) {
  u32 r = (u32)dirty | (u32)off << 2 | (u32)drew << 3 | (u32)(url_len > 0) << 6 | (u32)(job_len > 0 || stop_id > 0) << 9 | (u32)(out_len > 0) << 11 | (u32)ringing << 12;
  drew = 0; return r;
}
/* Long sleeps, so that what should wake the desktop and doesn't is found out. */
u32 EXPORT(heme_letters)(u64 h) { return letters; }
u32 EXPORT(heme_rest)(u64 h) { return dirty | drew | off || url_len + job_len + stop_id + out_len ? 10 : ringing ? 500 : 8000; }
void EXPORT(heme_now)(u64 h, u64 now) {}
void EXPORT(heme_strain)(u64 h, u32 cpu, u32 memory, u32 heat) {}
u32 EXPORT(heme_log_out)(u64 h, u8* to, u32 cap) { return 0; }
void EXPORT(heme_leaving)(u64 h, u32 how) {}
void EXPORT(heme_battery)(u64 h, u32 percent, u32 state) {}
u32 EXPORT(heme_paint)(u64 h, u32* px, u32 n, u32 stride, u32 scale, u32 mode) {
  u32 s = scale < 10 ? scale * 10 : scale, w = cols * s, hh = rows * 2 * s; scale = s / 10;
  if (n < stride * hh) { str("PIXELS TOO FEW"); end(); return 0; }
  for (u32 y = 0; y < hh; y++) for (u32 x = 0; x < w; x++) px[y * stride + x] = (x % s < scale && y % (2 * s) < scale) ? 0x2c3440 : 0x12161c;
  for (u32 i = 0; i < count; i++) if (guests[i].placed) {
    u32 x0 = guests[i].x * s - s / 2, x1 = (guests[i].x + guests[i].w) * s + s / 2, y0 = guests[i].y * 2 * s - s / 2, y1 = (guests[i].y + guests[i].h) * 2 * s + s / 2, c = guests[i].id == focus ? 0xffb454 : 0x4a5568;
    for (u32 y = y0; y < y1 && y < hh; y++) for (u32 x = x0; x < x1 && x < w; x++) if (y < y0 + 2 * scale || y >= y1 - 2 * scale || x < x0 + 2 * scale || x >= x1 - 2 * scale) px[y * stride + x] = c;
  }
  return rows;
}
u32 EXPORT(heme_ansi)(u64 h, u8* to, u32 cap) { return 0; }
u32 EXPORT(heme_save)(u64 h, u8* to, u32 cap) { dirty = 0; return give(to, cap, log, len); }
void EXPORT(heme_note)(u64 h, const u8* s, u32 n) { if (n && s[0] == '!') { order(s, n); return; } str("note"); text(s, n, 300); end(); }
u32 EXPORT(heme_outbox)(u64 h, u8* to, u32 cap) { return 0; }
void EXPORT(heme_reply)(u64 h, const u8* s, u32 n) { str("reply"); text(s, n, 200); end(); }
void EXPORT(heme_seed)(u64 h, const u8* s, u32 n) { nums("seed", n, 0, 0); end(); }
void EXPORT(heme_zone)(u64 h, u32 m) {}
void EXPORT(heme_hear)(u64 h, const u8* s, u32 n) {}
u32 EXPORT(heme_play_out)(u64 h, u8* to, u32 cap) { return 0; }
u32 EXPORT(heme_job_out)(u64 h, u8* to, u32 cap) {
  int stop = stop_id > 0; if (!stop && !job_len) return 0;
  u32 n = 0, v = stop ? stop_id : job_id; char t[12]; int i = 0; do t[i++] = (char)('0' + v % 10); while (v /= 10); while (i) to[n++] = (u8)t[--i];
  if (stop) { stop_id = 0; return n + give(to + n, cap - n, " stop\n", 6); }
  to[n++] = ' '; n += give(to + n, cap - n, job, job_len); job_len = 0; return n;
}
void EXPORT(heme_job_in)(u64 h, u32 id, u32 status, const u8* s, u32 n) { nums("job", id, status, n); text(s, n, 6000); end(); }
void EXPORT(heme_unlocked)(u64 h, u32 ok) {}
void EXPORT(heme_guest)(u64 h, u32 id, u32 state, u32 w, u32 hh, const u8* s, u32 n) {
  str("guest "); num(id); ch(' '); nums("", state, w, hh); text(s, n, 500); end();
  u32 i = 0; while (i < count && guests[i].id != id) i++;
  if (state && i == count && count < MOST) { guests[count].id = id; guests[count].placed = 0; count++; arrange(); set_focus(id); }
  if (!state && i < count) { for (; i + 1 < count; i++) guests[i] = guests[i + 1]; count--; arrange(); if (focus == id) set_focus(count && !manual ? guests[count - 1].id : 0); }
}
void EXPORT(heme_guest_programs)(u64 h, const u8* s, u32 n) { nums("programs", n, 0, 0); text(s, n, 20000); end(); }
u32 EXPORT(heme_guest_out)(u64 h, u8* to, u32 cap) { u32 n = give(to, cap, out, out_len); out_len = 0; return n; }
void EXPORT(heme_hub)(u64 h, const u8* s, u32 n) {}
void EXPORT(heme_join)(u64 h, const u8* s, u32 n) { str("join"); text(s, n, 200); end(); }
u32 EXPORT(heme_rings)(u64 h, u8* to, u32 cap) { return 0; }
u32 EXPORT(heme_parts)(u64 h, u8* to, u32 cap) { return 0; }
u32 EXPORT(heme_open)(u64 h, u8* to, u32 cap) { return 0; }
u32 EXPORT(heme_sheet)(u64 h, u8* to, u32 cap) { return 0; }
void EXPORT(heme_rang)(u64 h, const u8* s, u32 n) {}
u32 EXPORT(heme_machine_out)(u64 h, u8* to, u32 cap) { return 0; }
void EXPORT(heme_machine_in)(u64 h, const u8* s, u32 n) {}
u32 EXPORT(heme_dial)(u64 h, u8* to, u32 cap) { return 0; }
void EXPORT(heme_linked)(u64 h, u32 up) {}
u32 EXPORT(heme_link_out)(u64 h, u8* to, u32 cap) { return 0; }
void EXPORT(heme_link_in)(u64 h, const u8* s, u32 n) {}
u32 EXPORT(heme_net_out)(u64 h, u8* to, u32 cap) { if (!url_len) return 0; to[0] = '1'; to[1] = '\n'; u32 n = give(to + 2, cap - 2, url, url_len); url_len = 0; return n + 2; }
void EXPORT(heme_net_in)(u64 h, u32 id, u32 status, const u8* s, u32 n) { nums("net", id, status, n); text(s, n, 200); end(); }
u64 EXPORT(heme_selftest)(void) { return 0xFA4E; }
u32 EXPORT(heme_media_out)(u64 h, u8* to, u32 cap) { return 0; }
void EXPORT(heme_media_in)(u64 h, const u8* s, u32 n) {}
u32 EXPORT(heme_pictures)(u64 h, u8* to, u32 cap) { return 0; }
