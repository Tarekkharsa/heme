/* A stand-in for the circle: the invitation is the address to dial (or several, tried in turn).
   When linked it sends a run of frames, checks their echoes, and then does what the server says. */
#include "body.h"
#undef kernel_start
#undef kernel_tick
#undef kernel_pointer

enum { RUN = 24 };
static const uint32_t sizes[8] = {1, 5, 1400, 1461, 20000, 65535, 65536, 300};
static char list[512], given[64], asked_for[64];
static uint32_t at, sent, back, passes, run; static bool up, hello, bad;
static uint64_t alone_since, now;
static char notes[32][80]; static uint32_t notes_in, notes_out;

static uint8_t part(uint32_t n, uint32_t i) { return (uint8_t)(n * 31 + i * 7 + (i >> 8) * 13 + run); }
static void pick(void) { char* o = given; for (uint32_t i = at; list[i] && list[i] != ' ' && o < given + 63; i++) *o++ = list[i]; *o = 0; }
static bool same(const char* a, const char* b) { while (*a && *a == *b) a++, b++; return *a == *b; }
static char* note(void) { return notes[notes_in++ % 32]; }

bool test_start(kernel_t* k, uint64_t wall, bool crashed, uint32_t* r) { asked_for[0] = 0; up = false; alone_since = now; return kernel_start(k, wall, crashed, r); }
bool test_join(kernel_t* k, const char* s) { uint32_t n = 0; while (s[n] && n < sizeof list - 1) { list[n] = s[n]; n++; } list[n] = 0; at = 0; pick(); return true; }
bool test_dial(kernel_t* k, uint32_t* len) {
  memcpy(asked_for, given, sizeof given); *len = (uint32_t)str_len(given); memcpy(kernel_at(k, k->buf), given, *len);
  return true;
}
bool test_linked(kernel_t* k, uint32_t is) {
  if (up == (is != 0)) say("HEME linktest: BAD told twice\r\n");
  up = is != 0; hello = up; sent = back = 0; bad = false; run++; alone_since = now;
  say(up ? "HEME linktest: linked\r\n" : "HEME linktest: unlinked\r\n");
  return true;
}
bool test_link_out(kernel_t* k, uint32_t* len) {
  uint8_t* p = kernel_at(k, k->buf);
  if (hello) { hello = false; memcpy(p, "HEME1", 5); memset(p + 5, 0x5a, 32); *len = 37; return true; }
  if (sent < RUN) {
    *len = sizes[sent % 8]; p[0] = 'D';
    for (uint32_t i = 1; i < *len; i++) p[i] = part(sent, i);
    sent++; return true;
  }
  *len = 0;
  if (notes_out != notes_in) { char* s = notes[notes_out++ % 32]; *len = (uint32_t)str_len(s); memcpy(p, s, *len); }
  return true;
}

/* A pointer device of each kind, to try the firmware protocols where the firmware has none. */
static struct { uint64_t v[6]; uint32_t attr; } abs_mode = {{100, 100, 0, 1100, 1100, 0}, 0};
static struct { uint64_t v[3]; uint8_t b[2]; } rel_mode = {{16, 16, 0}, {1, 1}};
static uint64_t abs_x, abs_y; static int32_t rel_x, rel_y; static uint32_t abs_b, rel_b; static bool abs_new, rel_new;
typedef struct { uint64_t x, y, z; uint32_t b; } A;
typedef struct { int32_t x, y, z; uint8_t l, r; } R;
static ST API abs_get(void* self, A* s) { if (!abs_new) return 1ull << 63 | 6; abs_new = false; *s = (A){abs_x, abs_y, 0, abs_b}; return 0; }
static ST API rel_get(void* self, R* s) { if (!rel_new) return 1ull << 63 | 6; rel_new = false; *s = (R){rel_x, rel_y, 0, rel_b, 0}; return 0; }
static struct { void *reset, *get, *event, *mode; } abs_dev = {0, abs_get, 0, &abs_mode}, rel_dev = {0, rel_get, 0, &rel_mode};
static void devices(void) {
  static GUID g_abs = {0x8d59d32b, 0xc655, 0x4ae9, {0x9b, 0x15, 0xf2, 0x59, 0x04, 0x99, 0x2a, 0x43}};
  static GUID g_rel = {0x31878c87, 0x0b75, 0x11d5, {0x9a, 0x4f, 0x00, 0x90, 0x27, 0x3f, 0xc1, 0x4d}};
  static H a, r;
  if (a) return;
  bs->install(&a, &g_abs, 0, &abs_dev); bs->install(&r, &g_rel, 0, &rel_dev);
}
static int64_t num(const char** s) {
  int64_t v = 0; bool neg = false;
  while (**s == ' ') (*s)++;
  if (**s == '-') { neg = true; (*s)++; }
  while (**s >= '0' && **s <= '9') v = v * 10 + *(*s)++ - '0';
  return neg ? -v : v;
}
bool test_link_in(kernel_t* k, const void* data, uint32_t len) {
  const uint8_t* p = data;
  if (p[0] == 'D') {
    if (len != sizes[back % 8] || back >= RUN) bad = true;
    for (uint32_t i = 1; i < len && !bad; i++) if (p[i] != part(back, i)) bad = true;
    if (bad) say("HEME linktest: BAD echo\r\n");
    if (++back == RUN && !bad) {
      char line[80]; put_str(put_num(put_str(line, "HEME linktest: pass "), ++passes), "\r\n"); say(line);
      put_num(put_str(note(), "Ppass "), passes);
    }
    return true;
  }
  char s[200]; uint32_t n = len < 199 ? len : 199; memcpy(s, p, n); s[n] = 0;
  const char* rest = s + 5;
  if (!memcmp(s, "!dial", 5)) { test_join(k, s + 6); return true; }
  if (!memcmp(s, "!trap", 5)) { k->trap = "asked to"; return false; }
  if (!memcmp(s, "!abs ", 5)) { devices(); abs_x = (uint64_t)num(&rest); abs_y = (uint64_t)num(&rest); abs_b = (uint32_t)num(&rest); abs_new = true; }
  if (!memcmp(s, "!rel ", 5)) { devices(); rel_x = (int32_t)num(&rest); rel_y = (int32_t)num(&rest); rel_b = (uint32_t)num(&rest); rel_new = true; }
  return true;
}
bool test_pointer(kernel_t* k, uint32_t kind, uint32_t x, uint32_t y) {
  put_num(put_str(put_num(put_str(put_num(put_str(note(), "Pptr "), kind), " "), x), " "), y);
  return kernel_pointer(k, kind, x, y);
}
bool test_tick(kernel_t* k, uint64_t t, uint32_t* want) {
  now = t;
  if (!kernel_tick(k, t, want)) return false;
  /* An address that leads nowhere is left for the next one. */
  if (!up && given[0] && now - alone_since > 6000) {
    uint32_t i = at; while (list[i] && list[i] != ' ') i++;
    if (list[i]) { at = i + 1; pick(); alone_since = now; }
  }
  if (!same(given, asked_for)) *want |= WANT_DIAL;
  if (up && (hello || sent < RUN || notes_in != notes_out)) *want |= WANT_LINK;
  return true;
}
