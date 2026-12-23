/* The connection to the hub: plain TCP that never blocks. After `HEME1\n` every frame is a
   little-endian u32 length and that many bytes, both ways. */
#include "sys.h"

enum { FRAME = 1 << 16 };
static enum { IDLE, ASKING, OPENING, UP } state;
static int fd = -1;
static char target[300], host[256]; static uint32_t port;
static uint64_t next_try, until, since; static uint32_t tries;
static bool told, down;
static uint8_t in[FRAME + 4], waiting[FRAME + 4]; static size_t in_len, out_len, out_at;

static void drop_socket(void) { if (fd >= 0) SYS(close, fd, 0, 0, 0); fd = -1; state = IDLE; in_len = out_len = out_at = 0; }
void link_drop(void) { drop_socket(); target[0] = 0; next_try = 0; tries = 0; told = false; }

/* Half a second, doubling up to half a minute, and spread so that a hub which comes back is not
   met by every device at once. */
static void later(uint64_t now) {
  uint32_t dice; fill_random(&dice, sizeof dice);
  uint64_t wait = tries >= 6 ? 30000 : 500u << tries;
  if (tries < 6) tries++;
  next_try = now + wait / 2 + dice % (wait / 2 + 1);
}
static void lost(uint64_t now) {
  bool was = state == UP;
  if (was && now - since > 10000) tries = 0; /* a hub that hangs up at once must not be hammered */
  if (was) event("connection lost:", target); else if (!down) event("hub not reached, trying again:", target);
  down = !was;
  drop_socket(); later(now);
  if (was) ok(kernel_linked(&K, 0));
}
/* Said once for each address, since trying goes on. */
static void explain(const char* why) {
  char line[400];
  if (told) return;
  told = true;
  put_str(put_str(put_str(put_str(line, "Can't reach the hub "), target), ": "), why);
  tell(line);
}

typedef struct { uint16_t family, port; uint32_t ip; uint8_t zero[8]; } address_t;
static bool dotted(const char* s, uint8_t* ip) {
  for (int i = 0; i < 4; i++) {
    uint32_t v = 0, n = 0;
    for (; *s >= '0' && *s <= '9' && n < 4; n++) v = v * 10 + *s++ - '0';
    if (!n || v > 255 || *s != (i < 3 ? '.' : 0)) return false;
    ip[i] = (uint8_t)v; s++;
  }
  return true;
}
static long open_socket(int type, const uint8_t* ip, uint32_t to) {
  address_t a = {2, (uint16_t)(to << 8 | to >> 8), 0, {0}}; memcpy(&a.ip, ip, 4);
  drop_socket();
  long s = SYS(socket, 2, type | O_NONBLOCK_ | O_CLOEXEC_, 0, 0);
  if (s < 0) return s;
  fd = (int)s;
  return SYS(connect, fd, &a, sizeof a, 0);
}
static void open_hub(const uint8_t* ip, uint64_t now) {
  long r = open_socket(1, ip, port);
  if (r < 0 && r != INPROGRESS) { lost(now); return; }
  state = OPENING; until = now + 10000;
}

/* The next word of a line. Comments end the line. */
static const char* word(const char* s, char* to, size_t cap) {
  size_t n = 0;
  while (*s == ' ' || *s == '\t') s++;
  while ((uint8_t)*s > 32 && *s != '#') { if (n + 1 < cap) to[n++] = *s; s++; }
  to[n] = 0; return s;
}
static char file[65536];
static const char* next_line(const char* s) { while (*s && *s != '\n') s++; return *s ? s + 1 : s; }
static bool alike(const char* a, const char* b) {
  for (; *a && *b; a++, b++) { char x = *a >= 'A' && *a <= 'Z' ? *a + 32 : *a, y = *b >= 'A' && *b <= 'Z' ? *b + 32 : *b; if (x != y) return false; }
  return *a == *b;
}
static bool from_hosts(uint8_t* ip) {
  char w[256];
  file[slurp("/etc/hosts", file, sizeof file - 1)] = 0;
  for (const char* s = file; *s; s = next_line(s)) {
    const char* c = word(s, w, sizeof w);
    if (!dotted(w, ip)) continue;
    for (;;) { c = word(c, w, sizeof w); if (!*w) break; if (alike(w, host)) return true; }
  }
  return false;
}

/* One question to one name server, for an IPv4 address. A failed one is asked again, at the next
   server, when the connection is tried again. */
static uint16_t asked; static uint32_t turn;
static bool ask_name(uint64_t now) {
  uint8_t servers[4][4], q[300]; uint32_t n = 0, len = 12; char w[64];
  file[slurp("/etc/resolv.conf", file, sizeof file - 1)] = 0;
  for (const char* s = file; *s && n < 4; s = next_line(s)) { const char* c = word(s, w, sizeof w); if (same(w, "nameserver")) { word(c, w, sizeof w); if (dotted(w, servers[n])) n++; } }
  if (!n) return false;
  fill_random(&asked, sizeof asked);
  memset(q, 0, 12); memcpy(q, &asked, 2); q[2] = 1; q[5] = 1;
  for (const char* s = host; *s;) {
    uint32_t part = 0; while (s[part] && s[part] != '.') part++;
    if (!part || part > 63 || len + part > 270) return false;
    q[len++] = (uint8_t)part; memcpy(q + len, s, part); len += part;
    s += part; if (*s) s++;
  }
  memcpy(q + len, "\0\0\1\0\1", 5); len += 5;
  if (open_socket(2, servers[turn++ % n], 53) < 0 || SYS(write, fd, q, len, 0) != len) return false;
  state = ASKING; until = now + 3000;
  return true;
}
static uint32_t skip_name(const uint8_t* b, uint32_t at, uint32_t n) {
  while (at < n) { if (!b[at]) return at + 1; if (b[at] >= 192) return at + 2; at += b[at] + 1; }
  return n;
}
static bool read_answer(const uint8_t* b, uint32_t n, uint8_t* ip) {
  if (n < 12 || !(b[2] & 128) || b[3] & 15) return false;
  uint32_t at = skip_name(b, 12, n) + 4;
  for (uint32_t left = b[6] << 8 | b[7]; left; left--) {
    at = skip_name(b, at, n);
    if (at + 10 > n) return false;
    uint32_t size = b[at + 8] << 8 | b[at + 9];
    if (at + 10 + size > n) return false;
    if (b[at] == 0 && b[at + 1] == 1 && size == 4) { memcpy(ip, b + at + 10, 4); return true; }
    at += 10 + size;
  }
  return false;
}

/* Splits HOST:PORT. */
static bool split(void) {
  size_t n = str_len(target), c = n; uint32_t p = 0;
  while (c && target[c - 1] != ':') c--;
  if (c < 2 || c == n || c > sizeof host || n - c > 5) return false;
  for (size_t i = c; i < n; i++) { if (target[i] < '0' || target[i] > '9') return false; p = p * 10 + target[i] - '0'; }
  memcpy(host, target, c - 1); host[c - 1] = 0; port = p;
  for (char* s = host; *s; s++) if ((uint8_t)*s <= 32 || *s == ':' || *s == '/' || *s == 127) return false;
  return p && p < 65536;
}
static void try_now(uint64_t now) {
  uint8_t ip[4] = {127, 0, 0, 1};
  next_try = 0;
  if (!split()) { explain(target[0] == '[' ? "this version has no IPv6." : "it is not HOST:PORT."); return; }
  if (dotted(host, ip) || same(host, "localhost") || from_hosts(ip)) open_hub(ip, now);
  else if (!ask_name(now)) { lost(now); explain("no name server can be asked."); }
}

void link_dial(uint64_t now) {
  uint32_t n = 0; char to[sizeof target];
  if (!ok(kernel_dial(&K, &n))) return;
  if (n >= sizeof to) n = 0;
  memcpy(to, kernel_at(&K, K.buf), n); to[n] = 0;
  if (same(to, target)) return;
  bool was = state == UP;
  if (was) event("connection closed:", target);
  link_drop(); put_str(target, to); down = false;
  if (was && !ok(kernel_linked(&K, 0))) return;
  if (n) next_try = now;
}

static bool flush(uint64_t now) { /* true when nothing waits */
  while (out_at < out_len) {
    long r = SYS(write, fd, waiting + out_at, out_len - out_at, 0);
    if (r > 0) out_at += r;
    else if (r != INTR) { if (r != AGAIN) lost(now); return false; }
  }
  out_at = out_len = 0; return true;
}
/* Takes a frame from the kernel only when the one before it has left. */
void link_send(uint64_t now) {
  for (int i = 0; i < 64 && state == UP && flush(now); i++) {
    uint32_t n = 0;
    if (!ok(kernel_link_out(&K, &n)) || !n || n > FRAME) return;
    memcpy(waiting, &n, 4); memcpy(waiting + 4, kernel_at(&K, K.buf), n); out_len = n + 4;
  }
}
static void opened(uint64_t now) {
  static const int options[][3] = {{6, 1, 1}, {1, 9, 1}, {6, 4, 20}, {6, 5, 5}, {6, 6, 4}, {6, 18, 40000}};
  /* No delay for small frames, and a peer that vanished is noticed within 40 seconds. */
  for (int i = 0; i < 6; i++) sys6(S_setsockopt, fd, options[i][0], options[i][1], (long)&options[i][2], 4, 0);
  state = UP; since = now; told = down = false; event("connected to", target);
  memcpy(waiting, "HEME1\n", 6); out_len = 6;
  if (flush(now) || state == UP) ok(kernel_linked(&K, 1));
}
static void receive(uint64_t now) {
  for (int i = 0; i < 32; i++) {
    long r = SYS(read, fd, in + in_len, sizeof in - in_len, 0);
    if (r == AGAIN) return;
    if (r == INTR) continue;
    if (r <= 0) { lost(now); return; }
    in_len += r;
    size_t at = 0; uint32_t n;
    while (in_len - at >= 4) {
      memcpy(&n, in + at, 4);
      if (n > FRAME) { lost(now); return; } /* not a hub */
      if (in_len - at - 4 < n) break;
      if (n && !ok(kernel_link_in(&K, in + at + 4, n))) return; /* restarted: this connection is gone */
      at += 4 + n;
    }
    memmove(in, in + at, in_len - at); in_len -= at;
  }
}

int link_rest(uint64_t now) {
  if (state == ASKING || state == OPENING) return 100;
  if (state == IDLE && next_try) return next_try > now ? (int)(next_try - now) : 1;
  return -1;
}
int link_poll(poll_t* p) {
  if (fd < 0) return 0;
  *p = (poll_t){fd, state == OPENING ? POLL_OUT : out_at < out_len ? POLL_IN | POLL_OUT : POLL_IN, 0};
  return 1;
}
void link_pump(uint64_t now) {
  if (state == IDLE) { if (next_try && now >= next_try) try_now(now); }
  else if (state == ASKING) {
    uint8_t b[1500], ip[4]; long n = SYS(read, fd, b, sizeof b, 0);
    if (n >= 2 && !memcmp(b, &asked, 2)) { if (read_answer(b, (uint32_t)n, ip)) open_hub(ip, now); else { lost(now); explain("nobody knows that name."); } }
    else if (now > until || (n < 0 && n != AGAIN)) { lost(now); explain("the name server did not answer."); }
  }
  else if (state == OPENING) {
    poll_t p = {fd, POLL_OUT, 0}; int64_t none[2] = {0, 0}; int bad = 0, size = 4;
    if (sys6(S_ppoll, (long)&p, 1, (long)none, 0, 8, 0) > 0) {
      sys6(S_getsockopt, fd, 1, 4, (long)&bad, (long)&size, 0);
      if (bad) lost(now); else opened(now);
    }
    else if (now > until) lost(now);
  }
  else { receive(now); if (state == UP) flush(now); }
}
