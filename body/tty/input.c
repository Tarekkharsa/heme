/* Terminal bytes to keys. Bytes come in any grouping, so a sequence that is not complete yet
   waits for the rest. */
#include "sys.h"

static uint8_t held[8192]; static size_t have; static uint64_t since;
static bool pasting, down; static uint8_t newline; /* a pasted line end not passed on yet */

static bool key(uint32_t code, uint32_t mods) { return ok(kernel_key(&K, code, mods)); }

/* One character. Answers the bytes used, 0 when more are needed. */
static size_t decode(const uint8_t* b, size_t n, uint32_t* c) {
  size_t more = b[0] < 0xC0 ? 0 : b[0] < 0xE0 ? 1 : b[0] < 0xF0 ? 2 : 3;
  *c = more ? b[0] & (0x3F >> more) : b[0];
  for (size_t i = 1; i <= more; i++) {
    if (i >= n) return 0;
    if ((b[i] & 0xC0) != 0x80) { *c = 0xFFFD; return i; }
    *c = *c << 6 | (b[i] & 63);
  }
  if (b[0] >= 0x80 && b[0] < 0xC0) *c = 0xFFFD;
  *c = typed(*c);
  return more + 1;
}

/* Pasted text is only ever text: no Esc, no Ctrl, and a Tab must not move the focus. */
static size_t paste(const uint8_t* b, size_t n, bool force) {
  static const char end[] = "\x1b[201~";
  if (b[0] == 27) {
    size_t i = 0; while (i < 6 && i < n && b[i] == (uint8_t)end[i]) i++;
    if (i == 6) { pasting = false; return 6; } /* a last line end would press Enter: dropped */
    return i == n && !force ? 0 : 1;
  }
  uint32_t c; size_t used = decode(b, n, &c);
  if (!used) return force ? n : 0;
  if (newline == 13 && c == 10) { newline = 10; return used; }
  if (newline) { newline = 0; key(13, 0); }
  if (c == 13 || c == 10) newline = (uint8_t)c;
  else if (c == 9) { key(' ', 0); key(' ', 0); }
  else if (c >= 32 && c != 127) key(c, 0);
  return used;
}

static void mouse(uint32_t b, uint32_t x, uint32_t y, bool press) {
  if (!x || !y) return;
  if (b & 64) { if (press && (b & 3) < 2) key(b & 1 ? K_PGDN : K_PGUP, 0); return; }
  if ((b & 35) == 2 && press) { down = false; ok(kernel_pointer(&K, 4, x - 1, y - 1)); return; } /* the right button: the menu */
  if (b & 3) return;
  if (!press) { if (down) { down = false; ok(kernel_pointer(&K, 2, x - 1, y - 1)); } }
  else if (b & 32) { if (down) ok(kernel_pointer(&K, 1, x - 1, y - 1)); }
  else { down = true; ok(kernel_pointer(&K, 0, x - 1, y - 1)); }
}

/* A terminal doesn't say when a key is let go. So F9 is down and up at once, which listens until the
   person is silent. Only a key that repeats is one that is held, and it's up once it stops. */
static uint64_t talked; static bool talking;
void talk_pump(uint64_t now) { if (talking && now > talked + 200) { talking = false; key(K_TALKED, 0); } }
static void talk(void) {
  uint64_t now = clock_ms(1); bool repeats = now < talked + 120;
  talked = now;
  if (talking) return;
  key(K_F0 + 9, 0);
  if (repeats) talking = true; else key(K_TALKED, 0);
}

/* One key, or one sequence. */
static size_t one(const uint8_t* b, size_t n, bool force) {
  uint32_t c = b[0], mods = 0; size_t i = 1;
  if (c == 27) {
    if (n == 1) { if (!force) return 0; key(27, 0); return 1; }
    if (b[1] == 27) { key(27, 0); return 1; }
    if ((b[1] == '[' || b[1] == 'O') && !(n == 2 && force)) {
      uint32_t p[4] = {0, 0, 0, 0}, np = 0, k = 0; bool sgr = false;
      i = 2;
      if (b[1] == '[' && i < n && b[i] == '[') { /* F1 to F5 on the Linux console */
        if (n < 4) return force ? n : 0;
        if (b[3] >= 'A' && b[3] <= 'E') key(K_F0 + 1 + b[3] - 'A', 0);
        return 4;
      }
      for (; i < n && b[i] >= 0x20 && b[i] < 0x40; i++) {
        if (b[i] == '<') sgr = true;
        else if (b[i] == ';') { if (np < 3) np++; }
        else if (b[i] >= '0' && b[i] <= '9') p[np] = p[np] * 10 + b[i] - '0';
      }
      if (i >= n) return force || n > 64 ? n : 0;
      uint32_t f = b[i++];
      if (sgr) { if (f == 'M' || f == 'm') mouse(p[0], p[1], p[2], f == 'M'); return i; }
      if (p[1] > 1) { uint32_t m = p[1] - 1; mods = (m & 1 ? M_SHIFT : 0) | (m & 2 ? M_ALT : 0) | (m & 4 ? M_CTRL : 0); }
      switch (f) {
        case 'A': k = K_UP; break; case 'B': k = K_DOWN; break; case 'C': k = K_RIGHT; break; case 'D': k = K_LEFT; break;
        case 'H': k = K_HOME; break; case 'F': k = K_END; break; case 'P': case 'Q': case 'R': case 'S': k = K_F0 + 1 + f - 'P'; break;
        case 'M': k = b[1] == 'O' ? 13 : 0; break; /* Enter on the number pad */
        case 'Z': k = 9; mods = M_SHIFT; break;
        case '~': {
          static const uint8_t fn[] = {1, 2, 3, 4, 5, 0, 6, 7, 8, 9, 10, 0, 11, 12};
          uint32_t v = p[0];
          if (v == 200) { pasting = true; newline = 0; return i; }
          k = v == 1 || v == 7 ? K_HOME : v == 4 || v == 8 ? K_END : v == 3 ? K_DELETE : v == 5 ? K_PGUP : v == 6 ? K_PGDN : v >= 11 && v <= 24 && fn[v - 11] ? K_F0 + fn[v - 11] : 0;
        }
      }
      if (k == K_F0 + 9) talk(); else if (k) key(k, mods);
      return i;
    }
    c = b[1]; mods = M_ALT; b++; n--;
    if (c >= 'A' && c <= 'Z') { c += 32; mods |= M_SHIFT; }
  }
  if (c == 127) c = 8;
  else if (c == 10) c = 13;
  else if (c < 27 && c != 8 && c != 9 && c != 13) { c = c ? c + 96 : ' '; mods |= M_CTRL; }
  else if (c >= 0x80) { i = decode(b, n, &c); if (!i) return force ? n + (mods != 0) : 0; }
  key(c, mods);
  return i + (mods & M_ALT ? 1 : 0);
}

static void run(bool force) {
  size_t at = 0;
  while (at < have) {
    size_t used = pasting ? paste(held + at, have - at, force) : one(held + at, have - at, force);
    if (!used) break;
    at += used;
  }
  memmove(held, held + at, have - at); have -= at;
}
void input_feed(const uint8_t* b, size_t n, uint64_t now) {
  if (n > sizeof held - have) n = sizeof held - have; /* never: what waits is short, reads are half of this */
  memcpy(held + have, b, n); have += n; since = now;
  run(false);
}
/* A lone Esc is soon the Esc key. The rest of anything longer may be slow on its way. */
void input_idle(uint64_t now) { if (have && now - since > (have == 1 && held[0] == 27 ? 40 : 500)) run(true); }
bool input_waits(void) { return have > 0; }
void input_reset(void) { down = false; }
