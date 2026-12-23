/* The terminal body: Heme inside any Linux terminal, SSH session or Termux. It talks to
   Linux directly, so one static file runs on every distribution. */
#include "kernel.h"

#if defined(__x86_64__)
enum { S_read = 0, S_write = 1, S_close = 3, S_ioctl = 16, S_exit = 60, S_wait4 = 61, S_kill = 62, S_fcntl = 72, S_fsync = 74, S_clock = 228, S_openat = 257, S_mkdirat = 258, S_renameat = 264, S_ppoll = 271, S_dup3 = 292, S_pipe2 = 293, S_clone = 56, S_execve = 59, S_mmap = 9 };
static long sys6(long n, long a, long b, long c, long d, long e, long f) {
  long r; register long r10 __asm__("r10") = d; register long r8 __asm__("r8") = e; register long r9 __asm__("r9") = f;
  __asm__ volatile("syscall" : "=a"(r) : "a"(n), "D"(a), "S"(b), "d"(c), "r"(r10), "r"(r8), "r"(r9) : "rcx", "r11", "memory");
  return r;
}
__asm__(".globl _start\n_start:\nmov %rsp,%rdi\nand $-16,%rsp\ncall start_c\n");
#define ARCH "x86-64"
#else
enum { S_read = 63, S_write = 64, S_close = 57, S_ioctl = 29, S_exit = 93, S_wait4 = 260, S_kill = 129, S_fcntl = 25, S_fsync = 82, S_clock = 113, S_openat = 56, S_mkdirat = 34, S_renameat = 276, S_ppoll = 73, S_dup3 = 24, S_pipe2 = 59, S_clone = 220, S_execve = 221, S_mmap = 222 };
#if defined(__aarch64__)
static long sys6(long n, long a, long b, long c, long d, long e, long f) {
  register long x8 __asm__("x8") = n, x0 __asm__("x0") = a, x1 __asm__("x1") = b, x2 __asm__("x2") = c, x3 __asm__("x3") = d, x4 __asm__("x4") = e, x5 __asm__("x5") = f;
  __asm__ volatile("svc 0" : "+r"(x0) : "r"(x8), "r"(x1), "r"(x2), "r"(x3), "r"(x4), "r"(x5) : "memory");
  return x0;
}
__asm__(".globl _start\n_start:\nmov x0,sp\nand sp,x0,#-16\nbl start_c\n");
#define ARCH "arm64"
#else
static long sys6(long n, long a, long b, long c, long d, long e, long f) {
  register long a7 __asm__("a7") = n, a0 __asm__("a0") = a, a1 __asm__("a1") = b, a2 __asm__("a2") = c, a3 __asm__("a3") = d, a4 __asm__("a4") = e, a5 __asm__("a5") = f;
  __asm__ volatile("ecall" : "+r"(a0) : "r"(a7), "r"(a1), "r"(a2), "r"(a3), "r"(a4), "r"(a5) : "memory");
  return a0;
}
__asm__(".globl _start\n_start:\nmv a0,sp\nandi sp,sp,-16\ncall start_c\n");
#define ARCH "riscv64"
#endif
#endif
#define SYS(n, a, b, c, d) sys6(S_##n, (long)(a), (long)(b), (long)(c), (long)(d), 0, 0)
enum { CWD = -100, O_WR = 1, O_CREAT_ = 0100, O_TRUNC_ = 01000, O_NONBLOCK_ = 04000, O_CLOEXEC_ = 02000000 };

static kernel_t K;
static char **env;
static char ledger[600], partial[610];
static uint32_t old_tio[16];
static bool raw;

static void out(const char* s, size_t n) { while (n) { long r = SYS(write, 1, s, n, 0); if (r == -4 || r == -11) continue; if (r <= 0) return; s += r; n -= r; } }
static void say(const char* s) { out(s, str_len(s)); }
static void quit(int code) {
  if (raw) { say("\x1b[0m\x1b[?1000l\x1b[?1006l\x1b[?25h\x1b[?1049l"); SYS(ioctl, 0, 0x5402, old_tio, 0); }
  SYS(exit, code, 0, 0, 0); __builtin_unreachable();
}
static uint64_t clock_ms(int id) { int64_t t[2]; SYS(clock, id, t, 0, 0); return (uint64_t)t[0] * 1000 + t[1] / 1000000; }
static const char* getvar(const char* k) {
  size_t n = str_len(k);
  for (char** e = env; *e; e++) if (!memcmp(*e, k, n) && (*e)[n] == '=') return *e + n + 1;
  return 0;
}
static bool same(const char* a, const char* b) { size_t n = str_len(a); return n == str_len(b) && !memcmp(a, b, n); }
static void* map(size_t n) { long p = sys6(S_mmap, 0, (long)n, 3, 0x22, -1, 0); return p < 0 && p > -4096 ? 0 : (void*)p; }

static uint64_t local_ms(void) { /* Seconds east of UTC may be given; there is no time zone database here. */
  uint64_t t = clock_ms(0); const char* z = getvar("HEME_UTC_OFFSET"); if (!z) return t;
  bool neg = *z == '-'; if (neg || *z == '+') z++;
  uint64_t n = 0; while (*z >= '0' && *z <= '9') n = n * 10 + *z++ - '0';
  return neg ? t - n * 1000 : t + n * 1000;
}

static void load(void) {
  long fd = SYS(openat, CWD, ledger, O_CLOEXEC_, 0);
  K.saved_len = 0;
  if (fd < 0) return;
  for (;;) { long r = SYS(read, fd, K.saved + K.saved_len, K.saved_cap - K.saved_len, 0); if (r <= 0) break; K.saved_len += r; }
  SYS(close, fd, 0, 0, 0);
}
static bool store(void) {
  long fd = SYS(openat, CWD, partial, O_WR | O_CREAT_ | O_TRUNC_ | O_CLOEXEC_, 0600);
  if (fd < 0) return false;
  size_t at = 0;
  while (at < K.saved_len) { long r = SYS(write, fd, K.saved + at, K.saved_len - at, 0); if (r <= 0) { SYS(close, fd, 0, 0, 0); return false; } at += r; }
  SYS(fsync, fd, 0, 0, 0); SYS(close, fd, 0, 0, 0);
  return sys6(S_renameat, CWD, (long)partial, CWD, (long)ledger, 0, 0) >= 0;
}

static void revive(void) { if (kernel_hopeless(&K, clock_ms(1))) { quit(3); } if (!kernel_start(&K, local_ms(), true, 0)) { quit(3); } }
#define TRY(call) do { if (!(call)) revive(); } while (0)

/* The model: any command that reads a prompt and writes a reply. */
static const char* model;
static int to = -1, from = -1; static long child;
static char *ask_text, *reply_text; static size_t ask_len, ask_at, reply_len;
enum { TEXT = 1 << 18 };

static void model_start(uint32_t len) {
  int in[2], ot[2];
  if (child) return;
  memcpy(ask_text, kernel_at(&K, K.buf), len < TEXT ? len : TEXT); ask_len = len < TEXT ? len : TEXT; ask_at = reply_len = 0;
  if (SYS(pipe2, in, O_CLOEXEC_, 0, 0) < 0 || SYS(pipe2, ot, O_CLOEXEC_, 0, 0) < 0) return;
  long pid = sys6(S_clone, 17, 0, 0, 0, 0, 0);
  if (pid == 0) {
    SYS(dup3, in[0], 0, 0, 0); SYS(dup3, ot[1], 1, 0, 0);
    long null = SYS(openat, CWD, "/dev/null", O_WR, 0); if (null >= 0) SYS(dup3, null, 2, 0, 0);
    const char* argv[] = {"sh", "-c", model, 0};
    SYS(execve, "/bin/sh", argv, env, 0); SYS(exit, 127, 0, 0, 0);
  }
  SYS(close, in[0], 0, 0, 0); SYS(close, ot[1], 0, 0, 0);
  if (pid < 0) { SYS(close, in[1], 0, 0, 0); SYS(close, ot[0], 0, 0, 0); TRY(kernel_reply(&K, "SAY The model command didn't start.\nDONE", 39)); return; }
  child = pid; to = in[1]; from = ot[0];
  SYS(fcntl, to, 4, O_NONBLOCK_, 0); SYS(fcntl, from, 4, O_NONBLOCK_, 0);
}
static void model_pump(void) {
  if (!child) return;
  if (to >= 0) {
    long r = SYS(write, to, ask_text + ask_at, ask_len - ask_at, 0);
    if (r > 0) ask_at += r;
    if (ask_at >= ask_len || (r < 0 && r != -11)) { SYS(close, to, 0, 0, 0); to = -1; }
  }
  for (;;) {
    long r = reply_len < TEXT ? SYS(read, from, reply_text + reply_len, TEXT - reply_len, 0) : 0;
    if (r > 0) { reply_len += r; continue; }
    if (r == -11) return;
    break;
  }
  SYS(close, from, 0, 0, 0); if (to >= 0) SYS(close, to, 0, 0, 0);
  SYS(kill, child, 15, 0, 0); SYS(wait4, child, 0, 0, 0);
  child = 0; to = from = -1;
  TRY(kernel_reply(&K, reply_text, (uint32_t)reply_len));
}

/* Terminal bytes to keys. */
static void feed(const uint8_t* b, long n) {
  for (long i = 0; i < n;) {
    uint32_t c = b[i++], mods = 0;
    if (c == 27) {
      if (i >= n) { TRY(kernel_key(&K, 27, 0)); break; }
      if (b[i] == '[' || b[i] == 'O') {
        bool ss3 = b[i++] == 'O'; uint32_t p[4] = {0, 0, 0, 0}, np = 0; bool sgr = false;
        if (i < n && b[i] == '<') { sgr = true; i++; }
        while (i < n && ((b[i] >= '0' && b[i] <= '9') || b[i] == ';')) { if (b[i] == ';') { if (np < 3) np++; } else p[np] = p[np] * 10 + b[i] - '0'; i++; }
        if (i >= n) break;
        uint32_t f = b[i++], k = 0;
        if (sgr) { if (f == 'M' && p[0] == 0 && p[1] && p[2]) TRY(kernel_touch(&K, p[1] - 1, p[2] - 1)); continue; }
        if (p[1] > 1) { uint32_t m = p[1] - 1; mods = (m & 1 ? M_SHIFT : 0) | (m & 2 ? M_ALT : 0) | (m & 4 ? M_CTRL : 0); }
        switch (f) {
          case 'A': k = K_UP; break; case 'B': k = K_DOWN; break; case 'C': k = K_RIGHT; break; case 'D': k = K_LEFT; break;
          case 'H': k = K_HOME; break; case 'F': k = K_END; break; case 'P': case 'Q': case 'R': case 'S': k = K_F0 + 1 + f - 'P'; break;
          case 'Z': k = 9; mods = M_SHIFT; break;
          case '~': {
            static const uint8_t fn[] = {1, 2, 3, 4, 5, 0, 6, 7, 8, 9, 10, 0, 11, 12};
            uint32_t v = p[0];
            k = v == 1 || v == 7 ? K_HOME : v == 4 || v == 8 ? K_END : v == 3 ? K_DELETE : v == 5 ? K_PGUP : v == 6 ? K_PGDN : v >= 11 && v <= 24 && fn[v - 11] ? K_F0 + fn[v - 11] : 0;
          }
        }
        (void)ss3;
        if (k) TRY(kernel_key(&K, k, mods));
        continue;
      }
      c = b[i++]; mods = M_ALT;
      if (c >= 'A' && c <= 'Z') { c += 32; mods |= M_SHIFT; }
    }
    if (c == 127) c = 8;
    else if (c == 10) c = 13;
    else if (c < 27 && c != 8 && c != 9 && c != 13) { c += 96; mods |= M_CTRL; }
    else if (c >= 0xC0) { int more = c >= 0xF0 ? 3 : c >= 0xE0 ? 2 : 1; c &= 0x3F >> more; while (more-- && i < n) c = c << 6 | (b[i++] & 63); }
    TRY(kernel_key(&K, c, mods));
  }
}

static void size(uint32_t* c, uint32_t* r) {
  uint16_t w[4] = {0, 0, 0, 0}; SYS(ioctl, 1, 0x5413, w, 0);
  *c = w[1] ? w[1] : 100; *r = w[0] ? w[0] : 30;
  if (*c > 400) *c = 400; if (*r > 150) *r = 150; if (*c < 20) *c = 20; if (*r < 8) *r = 8;
}

__attribute__((used)) void start_c(long* sp) {
  long argc = sp[0]; char** argv = (char**)(sp + 1); env = argv + argc + 1;
  const char* path = 0; bool test = false;
  for (long i = 1; i < argc; i++) {
    if (same(argv[i], "--model") && i + 1 < argc) model = argv[++i];
    else if (same(argv[i], "--ledger") && i + 1 < argc) path = argv[++i];
    else if (same(argv[i], "--selftest")) test = true;
    else { say("heme [--ledger FILE] [--model COMMAND] [--selftest]\n\n  --ledger FILE    where everything is kept (~/.heme/ledger)\n  --model COMMAND  answers the agent: reads a prompt, writes a reply\n  --selftest       check that this machine computes what the others do\n"); quit(same(argv[i], "--help") ? 0 : 2); }
  }
  K.arena_size = 64u << 20; K.arena = map(K.arena_size); K.saved_cap = LEDGER_MAX; K.saved = map(K.saved_cap);
  ask_text = map(TEXT); reply_text = map(TEXT);
  if (!K.arena || !K.saved || !ask_text || !reply_text) { say("not enough memory\n"); quit(1); }
  K.name = "Linux " ARCH; K.powers = model != 0;
  if (test) {
    uint64_t h, a = clock_ms(1); char line[120];
    if (!kernel_selftest(&K, &h)) { say("HEME selftest trapped: "); say(K.trap); say("\n"); quit(1); }
    char* o = put_hex(put_str(line, "HEME selftest "), h); o = put_num(put_str(o, " in "), clock_ms(1) - a); put_str(o, " ms\n"); say(line); quit(0);
  }
  if (path) { if (str_len(path) > 590) quit(2); put_str(ledger, path); }
  else {
    const char* home = getvar("HOME"); if (!home || str_len(home) > 500) home = ".";
    char* o = put_str(put_str(ledger, home), "/.heme"); SYS(mkdirat, CWD, ledger, 0700, 0); put_str(o, "/ledger");
  }
  put_str(put_str(partial, ledger), ".new");
  if (SYS(ioctl, 0, 0x5401, old_tio, 0) < 0) { say("heme needs a terminal\n"); quit(1); }
  uint32_t t[16]; memcpy(t, old_tio, sizeof t);
  uint8_t* cc = (uint8_t*)t + 17;
  t[0] &= ~(uint32_t)(01 | 02 | 010 | 020 | 040 | 0100 | 0200 | 0400 | 02000); t[1] &= ~1u; t[3] &= ~(uint32_t)(01 | 02 | 010 | 0100 | 0100000); t[2] = (t[2] & ~0460u) | 060;
  cc[6] = 0; cc[5] = 0;
  SYS(ioctl, 0, 0x5402, t, 0); raw = true;
  say("\x1b[?1049h\x1b[?25l\x1b[?1000h\x1b[?1006h\x1b[2J");
  size(&K.cols, &K.rows);
  load();
  uint32_t result = 0; TRY(kernel_start(&K, local_ms(), false, &result));
  uint64_t t0 = clock_ms(1);
  for (;;) {
    struct { int fd; short ev, re; } p[2] = {{0, 1, 0}, {from, 1, 0}};
    int64_t wait[2] = {0, 16000000};
    sys6(S_ppoll, (long)p, child ? 2 : 1, (long)wait, 0, 8, 0);
    uint8_t b[512]; long n = p[0].re ? SYS(read, 0, b, sizeof b, 0) : 0;
    if (n > 0) feed(b, n);
    else if (p[0].re) { if (kernel_save(&K)) store(); quit(0); } /* the terminal went away */
    uint32_t c, r; size(&c, &r);
    if (c != K.cols || r != K.rows) { say("\x1b[0m\x1b[2J"); TRY(kernel_resize(&K, c, r)); }
    model_pump();
    uint32_t want = 0, len = 0;
    TRY(kernel_tick(&K, clock_ms(1) - t0 + 1, &want));
    if (want & DREW) { TRY(kernel_ansi(&K, &len)); out((char*)kernel_at(&K, K.buf), len); }
    if (want & WANT_MODEL) { len = 0; TRY(kernel_outbox(&K, &len)); if (len) model_start(len); }
    if (want & WANT_SAVE) { static bool told; TRY(kernel_save(&K)); if (!store() && !told) { told = true; TRY(kernel_note(&K, "The ledger file can't be written. Changes will be lost.")); } }
    if (want & WANT_OFF) quit(0);
  }
}
