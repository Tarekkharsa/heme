/* The terminal body: Heme inside any Linux terminal, SSH session or Termux. It talks to
   Linux directly, so one static file runs on every distribution. */
#include "sys.h"
#include "battery.h"
#include "strain.h"
#include "keep.h"
#include "zone.h"

#if defined(__x86_64__)
__asm__(".globl _start\n_start:\nmov %rsp,%rdi\nand $-16,%rsp\ncall start_c\n");
#elif defined(__aarch64__)
__asm__(".globl _start\n_start:\nmov x0,sp\nand sp,x0,#-16\nbl start_c\n");
#else
__asm__(".globl _start\n_start:\nmv a0,sp\nandi sp,sp,-16\ncall start_c\n");
#endif

kernel_t K;
char** env;
static char ledger[600];
static uint32_t old_tio[16];
static bool raw, quiet;
static int log_to = -1;

static void out(const char* s, size_t n) { while (n) { long r = SYS(write, 1, s, n, 0); if (r == INTR || r == AGAIN) continue; if (r <= 0) return; s += r; n -= r; } }
static void say(const char* s) { out(s, str_len(s)); }
/* CSI 8 h: the terminal may order Arabic and Hebrew by itself again, which heme_ansi switched off. */
static void restore(void) {
  if (!raw) return;
  raw = false;
  say("\x1b[0m\x1b[8h\x1b[?2004l\x1b[?1006l\x1b[?1002l\x1b[?25h\x1b[?1049l");
  SYS(ioctl, 0, 0x5404, old_tio, 0); /* and forget unread input: a late mouse report is not for the shell */
}
void quit(int code) {
  children_drop(); restore();
  SYS(exit, code, 0, 0, 0); __builtin_unreachable();
}
uint64_t clock_ms(int id) { int64_t t[2]; SYS(clock, id, t, 0, 0); return (uint64_t)t[0] * 1000 + t[1] / 1000000; }
static char** find(const char* k) {
  size_t n = str_len(k);
  for (char** e = env; *e; e++) if (!memcmp(*e, k, n) && (*e)[n] == '=') return e;
  return 0;
}
const char* getvar(const char* k) { char** e = find(k); return e ? *e + str_len(k) + 1 : 0; }
bool same(const char* a, const char* b) { size_t n = str_len(a); return n == str_len(b) && !memcmp(a, b, n); }
/* Reserved, not used: pages cost nothing until they are touched. */
void* map(size_t n) { long p = sys6(S_mmap, 0, (long)n, 3, 0x4022, -1, 0); return p < 0 && p > -4096 ? 0 : (void*)p; }

void event(const char* what, const char* more) {
  char line[700]; size_t n = str_len(what), m = str_len(more);
  if (!quiet) return;
  if (m > 500) m = 500;
  char* o = put_str(line, "heme: "); memcpy(o, what, n); o += n;
  if (m) { *o++ = ' '; memcpy(o, more, m); for (size_t i = 0; i < m; i++, o++) if ((uint8_t)*o < 32) *o = ' '; }
  *o++ = '\n'; SYS(write, 2, line, o - line, 0);
}
/* What a person could ask about later. When the file can't take more, that is said once and not again. */
void log_take(void) {
  uint32_t len = 0;
  while (log_to >= 0 && ok(kernel_log_out(&K, &len)) && len) {
    const char* s = (const char*)kernel_at(&K, K.buf);
    while (len) { long r = SYS(write, log_to, s, len, 0); if (r == INTR) continue; if (r <= 0) { log_to = -1; tell("The log file can't be written."); return; } s += r; len -= (uint32_t)r; }
  }
}
bool tell(const char* note) { event("note:", note); return ok(kernel_note(&K, note)); }

/* Handlers never return here, so none needs the way back that a C library would give. */
void on_signal(int sig, void (*what)(int)) {
  struct { void (*what)(int); unsigned long flags;
#if !defined(__riscv)
    void* back;
#endif
    uint64_t mask; } a;
  memset(&a, 0, sizeof a); a.what = what;
#if !defined(__riscv)
  a.flags = 0x04000000;
#endif
  SYS(sigaction, sig, &a, 0, 8);
}
static void caught(int sig) { quit(128 + sig); }

size_t slurp(const char* path, void* to, size_t cap) {
  long fd = SYS(openat, CWD, path, O_CLOEXEC_, 0); size_t n = 0;
  if (fd < 0) return 0;
  while (n < cap) { long r = SYS(read, fd, (char*)to + n, cap - n, 0); if (r <= 0) break; n += r; }
  SYS(close, fd, 0, 0, 0);
  return n;
}
static bool randomness(void* to, size_t n) { return SYS(getrandom, to, n, 0, 0) == (long)n || slurp("/dev/urandom", to, n) == n; }
void fill_random(void* to, size_t n) { if (!randomness(to, n)) memset(to, 0, n); }

/* Seconds east of UTC: given, or the computer's own time zone at the start (zone.h). A reminder at 8 rings at 8 on this clock. */
static int64_t zone_at_start = 1 << 30;
static int64_t offset(void) {
  if (zone_at_start != 1 << 30) return zone_at_start;
  const char* z = getvar("HEME_UTC_OFFSET");
  if (!z) return zone_at_start = zone_here((int64_t)(clock_ms(0) / 1000), getvar("TZ"), slurp);
  bool neg = *z == '-'; if (neg || *z == '+') z++;
  int64_t n = 0; while (*z >= '0' && *z <= '9' && n < 86400) n = n * 10 + *z++ - '0';
  if (n > 86400) n = 86400;
  return zone_at_start = neg ? -n : n;
}
static uint64_t local_ms(void) { return clock_ms(0) + offset() * 1000; }

/* The ledger is sealed on the disk, with its key in a file beside it: body/rt/keep.h. */
static keep_t keep;
static size_t disk_read(const char* path, void* to, size_t cap) {
  long fd = SYS(openat, CWD, path, O_CLOEXEC_, 0); size_t n = 0;
  if (fd < 0) return fd == -2 ? 0 : KEEP_CANT; /* only "there is none" is no ledger */
  while (n < cap) { long r = SYS(read, fd, (char*)to + n, cap - n, 0); if (r == INTR) continue; if (r < 0) { n = KEEP_CANT; break; } if (!r) break; n += r; }
  SYS(close, fd, 0, 0, 0);
  return n;
}
static bool disk_put(const char* path, const void* b, size_t len) {
  char part[640], dir[640]; put_str(put_str(part, path), ".new");
  long fd = SYS(openat, CWD, part, O_WR | O_CREAT_ | O_TRUNC_ | O_CLOEXEC_, 0600);
  if (fd < 0) return false;
  size_t at = 0;
  while (at < len) { long r = SYS(write, fd, (const char*)b + at, len - at, 0); if (r == INTR) continue; if (r <= 0) { SYS(close, fd, 0, 0, 0); return false; } at += r; }
  bool good = SYS(fsync, fd, 0, 0, 0) == 0; good = SYS(close, fd, 0, 0, 0) == 0 && good;
  if (!good || sys6(S_renameat, CWD, (long)part, CWD, (long)path, 0, 0) < 0) return false;
  size_t n = str_len(path); while (n && path[n - 1] != '/') n--; /* the folder, so that the new name is kept too */
  if (!n) put_str(dir, "."); else { n = n > 1 ? n - 1 : 1; memcpy(dir, path, n); dir[n] = 0; }
  if ((fd = SYS(openat, CWD, dir, O_CLOEXEC_, 0)) >= 0) { SYS(fsync, fd, 0, 0, 0); SYS(close, fd, 0, 0, 0); }
  return true;
}
static bool store(void) { return keep_store(&keep, &K); }
/* Never deleted: with the key that fits, or the old one back, it opens again. */
static bool set_aside(const char* why) {
  char to[700], key_to[720]; int64_t t[2]; SYS(clock, 0, t, 0, 0);
  put_num(put_str(put_str(to, ledger), why), (uint64_t)t[0]); put_str(put_str(key_to, to), ".key");
  if (sys6(S_renameat, CWD, (long)ledger, CWD, (long)to, 0, 0) < 0) return false;
  if (why[1] == 'l') { sys6(S_renameat, CWD, (long)keep.key_path, CWD, (long)key_to, 0, 0); say("Set aside as "); say(to); say("\n"); }
  event("the ledger was set aside as", to);
  return true;
}

/* Fresh randomness for every start: a restarted kernel must not repeat what it used before. */
/* The language this terminal's settings name, as glibc picks it for messages: "@language de_DE.UTF-8". The kernel keeps
   only the languages it speaks, and what the person says wins. */
static const char* language(void) {
  static char note[64];
  const char* names[] = {"LANGUAGE", "LC_ALL", "LC_MESSAGES", "LANG"}, *v = "";
  for (int i = 0; i < 4 && !*v; i++) { const char* x = getvar(names[i]); if (x) v = x; }
  char* o = put_str(note, "@language ");
  for (int i = 0; v[i] && v[i] != ':' && i < 40; i++) *o++ = v[i];
  *o = 0;
  return note;
}
static bool born(bool crashed, uint32_t* result) { K.seeded = randomness(K.seed, 32); return kernel_start(&K, local_ms(), crashed, result) && kernel_note(&K, language()); }
static bool dial_due;
bool ok(bool worked) {
  if (worked) return true;
  link_drop(); children_drop(); input_reset(); dial_due = true;
  event("the kernel crashed and starts again:", K.trap ? K.trap : "");
  do if (kernel_hopeless(&K, clock_ms(1))) { restore(); if (quiet) event("the kernel keeps crashing, stopping; the ledger is untouched", ""); else say("Heme keeps crashing, so it stopped. The ledger is untouched.\n"); quit(3); } while (!born(true, 0));
  return false;
}

static void size(uint32_t* c, uint32_t* r) {
  if (quiet) { *c = 120; *r = 40; return; }
  uint16_t w[4] = {0, 0, 0, 0}; SYS(ioctl, 1, 0x5413, w, 0);
  *c = w[1] ? w[1] : 100; *r = w[0] ? w[0] : 30;
  if (*c > 400) *c = 400; if (*r > 150) *r = 150; if (*c < 20) *c = 20; if (*r < 8) *r = 8;
}
static bool host_port(const char* s) { while (*s && *s != ':') s++; if (*s++ != ':' || !*s) return false; while (*s >= '0' && *s <= '9') s++; return !*s; }
/* An invitation is a secret, and arguments and variables can be read from outside: take it and
   wipe it where it was. */
static char invitation[2048];
static void take_secret(char* s) { size_t n = str_len(s); if (n < sizeof invitation) put_str(invitation, s); memset(s, 0, n); }

static const char help[] =
  "heme [OPTIONS]\n\n"
  "  --ledger FILE    where everything is kept (~/.heme/ledger), sealed with the key in FILE.key\n"
  "  --start-over     when the ledger can't be opened: set it aside and begin a new one\n"
  "  --model COMMAND  answers the agent: reads a prompt, writes a reply\n"
  "  --hub HOST:PORT  the hub for a circle started here\n"
  "  --net COMMAND    the program that fetches web pages, called like curl (curl, if it is found)\n"
  "  --no-net         no web requests\n"
  "  --log FILE       writes down what came of each wish, as lines of JSON without any contents; - is stderr\n"
  "  --quiet          no screen and no keys: only lend this computer's powers to the circle\n"
  "  --selftest       check that this machine computes what the others do\n"
  "  --updates URL    allow updates from URL: once a day Heme looks, and asks before it takes one (off: no more)\n"
  "  --update         look for an update now\n"
  "  --go-back        put back the Heme from before the last update\n"
  "  --version        which Heme this is\n\n"
  "Helper programs. They are started directly, not by a shell; quotes keep words together.\n\n"
  "  --companion PATH   does all of these: PATH ears|voice|offers|do|needs, and PATH think once it has an AI\n"
  "  --ears COMMAND     a WAV file in, the words out\n"
  "  --voice COMMAND    `VOICE SPEED`, a line end and text in, a WAV file out\n"
  "  --hands COMMAND    called with offers, do or needs as its last word\n"
  "  --mic COMMAND      raw 16-bit sound out, one channel, 16000 a second:\n"
  "                     'arecord -q -t raw -f S16_LE -r 16000 -c 1'\n"
  "  --bring PATH       looks at the old system for Heme: PATH finds|bring|shelf (bring/heme-bring)\n"
  "  --web PATH         lends this computer's Chrome, with an empty profile: PATH web (browse/heme-web)\n"
  "  --speaker COMMAND  raw 16-bit sound in, one channel, 24000 a second:\n"
  "                     'aplay -q -t raw -f S16_LE -r 24000 -c 1'\n\n"
  "  HEME_JOIN=LINK heme    join the circle of an invitation. There is also --join LINK, but other\n"
  "                         users of this machine may see it, and your shell remembers it\n"
  "  HEME_UTC_OFFSET=3600   seconds east of UTC, in place of this computer's time zone\n";

/* Two at once would overwrite each other's ledger. The lock is a file of its own, because the
   ledger is replaced by a new one whenever it is written. */
static bool alone(void) {
  char path[620]; put_str(put_str(path, ledger), ".lock");
  long fd = SYS(openat, CWD, path, O_WR | O_CREAT_ | O_CLOEXEC_, 0600);
  return fd < 0 || SYS(flock, fd, 2 | 4, 0, 0) != AGAIN; /* held until this program ends */
}

static void terminal(void) {
  static const uint8_t fatal[] = {1, 2, 3, 4, 6, 7, 8, 11, 15}; /* the terminal is put back whatever ends this */
  for (size_t i = 0; i < sizeof fatal; i++) on_signal(fatal[i], caught);
  uint32_t t[16]; memcpy(t, old_tio, sizeof t);
  uint8_t* cc = (uint8_t*)t + 17;
  t[0] &= ~(uint32_t)(01 | 02 | 010 | 020 | 040 | 0100 | 0200 | 0400 | 02000); t[1] &= ~1u; t[3] &= ~(uint32_t)(01 | 02 | 010 | 0100 | 0100000); t[2] = (t[2] & ~0460u) | 060;
  cc[6] = 0; cc[5] = 0;
  raw = true; SYS(ioctl, 0, 0x5402, t, 0);
  /* Another screen, no cursor, mouse with drags, and pasted text marked as such. */
  say("\x1b[?1049h\x1b[?25l\x1b[?1002h\x1b[?1006h\x1b[?2004h\x1b[2J");
}

static bool helper(const char* option, const char* command) {
  static const char* const names[PROGRAMS] = {"--ears", "--voice", "--hands", "--mic", "--speaker", "--bring", "--web"};
  for (int i = 0; i < PROGRAMS; i++) if (same(option, names[i])) {
    if (!program_set(i, command, i >= BRING ? "" : 0)) { say(option); say(": there is no program "); say(command); say("\n"); quit(2); }
    return true;
  }
  return false;
}

__attribute__((used)) void start_c(long* sp) {
  long argc = sp[0]; char** argv = (char**)(sp + 1); env = argv + argc + 1;
  const char *path = 0, *net = 0, *log = 0, *companion = 0, *updates = 0; bool test = false, no_net = false, over = false; int update = UPDATE_USUAL;
  char** secret = find("HEME_JOIN");
  if (secret) { take_secret(*secret + 10); do secret[0] = secret[1]; while (*secret++); }
  char** trial = find("HEME_TRIAL"); /* the old program waits to hear that this new one started well */
  if (trial) { int fd = 0; for (const char* c = *trial + 11; *c >= '0' && *c <= '9' && fd < 4096; c++) fd = fd * 10 + *c - '0'; update_trial = fd; SYS(fcntl, fd, 2, 1, 0); do trial[0] = trial[1]; while (*trial++); }
  for (long i = 1; i < argc; i++) {
    bool more = i + 1 < argc;
    if (same(argv[i], "--model") && more) model_command = argv[++i];
    else if (same(argv[i], "--ledger") && more) path = argv[++i];
    else if (same(argv[i], "--log") && more) log = argv[++i];
    else if (same(argv[i], "--join") && more) take_secret(argv[++i]);
    else if (same(argv[i], "--net") && more) net = argv[++i];
    else if (same(argv[i], "--no-net")) no_net = true;
    else if (same(argv[i], "--hub") && more) { K.hub = argv[++i]; if (!host_port(K.hub)) { say("--hub needs HOST:PORT\n"); quit(2); } }
    else if (same(argv[i], "--quiet")) quiet = true;
    else if (same(argv[i], "--start-over")) over = true;
    else if (same(argv[i], "--updates") && more) updates = argv[++i];
    else if (same(argv[i], "--update")) update = UPDATE_NOW;
    else if (same(argv[i], "--go-back")) update = UPDATE_BACK;
    else if (same(argv[i], "--version")) { say("Heme "); say(update_version()); say("\n"); quit(0); }
    else if (same(argv[i], "--companion") && more) {
      char* p = argv[++i];
      if (!program_set(EARS, p, "ears") || !program_set(VOICE, p, "voice") || !program_set(HANDS, p, "")) { say("--companion: there is no program "); say(p); say("\n"); quit(2); }
      companion = p;
    }
    else if (more && helper(argv[i], argv[i + 1])) i++;
    else if (same(argv[i], "--selftest")) test = true;
    else { say(help); quit(same(argv[i], "--help") ? 0 : 2); }
  }
  K.arena_size = 256u << 20; K.arena = map(K.arena_size); K.saved_cap = LEDGER_MAX; K.saved = map(K.saved_cap);
  if (!K.arena || !K.saved) { say("not enough memory\n"); quit(1); }
  bool web = !no_net && net_find(net ? net : "curl");
  if (net && !no_net && !web) { say("--net: there is no program "); say(net); say("\n"); quit(2); }
  if (companion && !model_command) model_command = companion_thinks(companion);
  K.name = "Linux " ARCH; K.powers = (model_command != 0) | (web ? 2 : 0);
  for (int i = 0; i < PROGRAMS; i++) if (program_known(i)) K.powers |= i >= BRING ? 512u << (i - BRING) : 4u << i; /* 512 and 1024: the bits between belong to other bodies */
  K.zone = (int32_t)(offset() / 60);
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
  if (update_trial < 0) update_recover(argv, ledger); /* a try that nobody saw the end of */
  if (update == UPDATE_BACK) update_first(argv, ledger, 0, UPDATE_BACK, 0); /* needs no terminal, and ends here */
  if (!quiet && SYS(ioctl, 0, 0x5401, old_tio, 0) < 0) { say("heme needs a terminal, or --quiet\n"); quit(1); }
  if (!quiet && update_trial < 0) update_first(argv, ledger, updates, update, old_tio); /* nobody would be there to say yes with --quiet */
  if (!alone()) { static const char no[] = "Heme is already running with this ledger: "; if (quiet) event(no, ledger); else { say(no); say(ledger); say("\n"); } quit(4); }
  if (log) {
    log_to = same(log, "-") ? 2 : (int)SYS(openat, CWD, log, O_WR | O_CREAT_ | O_APPEND_ | O_CLOEXEC_, 0600);
    if (log_to < 0) { say("--log can't write "); say(log); say("\n"); quit(2); }
  }
  on_signal(SIGPIPE_, (void (*)(int))1); /* a child or a hub that hung up is an ordinary error */
  uint64_t stops = 1 << (1 - 1) | 1 << (2 - 1) | 1 << (15 - 1);
  keep_init(&keep, ledger); keep.read = disk_read; keep.put = disk_put; keep.random = randomness;
  keep.room_cap = LEDGER_MAX + SEAL_MORE; keep.room = map(keep.room_cap);
  if (!keep.room) { say("not enough memory\n"); quit(1); }
  int was = keep_open(&keep, &K);
  if (was >= KEEP_NO_KEY && over && was != KEEP_UNREADABLE && set_aside(".locked-")) { event("the ledger that can't be opened was set aside, starting a new one", ""); was = keep_open(&keep, &K); }
  else if (over && was < KEEP_NO_KEY) { say("Your things here open as they are, so nothing was set aside.\n"); }
  if (was >= KEEP_NO_KEY) {
    if (quiet) event(keep_why(was), ledger); else { say(keep_why(was)); say("\n  "); say(ledger); say("\n"); }
    if (was != KEEP_STRANGE && was != KEEP_UNREADABLE) say("To start over: heme --start-over\n");
    quit(5);
  }
  if (quiet) SYS(sigprocmask, 0, &stops, 0, 8); /* asked for in the loop, so the ledger is written first */
  else terminal();
  size(&K.cols, &K.rows);
  uint32_t result = 0; dial_due = true;
  ok(born(false, &result));
  if (result == 2) set_aside(".damaged-"); /* the kernel begins anew, and the old one is kept */
  if (invitation[0]) { ok(kernel_join(&K, invitation)); memset(invitation, 0, sizeof invitation); }
  event("started with ledger", ledger);
  uint64_t t0 = clock_ms(1), ticked = 0, battery_at = 0, strain_at = 0; uint32_t rest = 0;
  /* A window of another size, the end of a child and a wish to stop come as something to read, so
     that they end the sleep like everything else. */
  uint64_t told = 1ull << (28 - 1) | 1 << (17 - 1) | (quiet ? stops : 0);
  SYS(sigprocmask, 0, &told, 0, 8);
  int bell = (int)SYS(signalfd, -1, &told, 8, O_CLOEXEC_ | O_NONBLOCK_);
  /* Only the terminal a program belongs to tells it about its size. */
  int group; bool ours = quiet || SYS(ioctl, 0, 0x540F, &group, 0) >= 0;
  for (;;) {
    poll_t p[POLLS] = {{quiet ? -1 : 0, POLL_IN, 0}, {bell < 0 ? -1 : bell, POLL_IN, 0}};
    int n = 2; n += children_poll(p + n); n += link_poll(p + n);
    uint64_t now = clock_ms(1);
    int64_t ms = rest;
    int soon[3] = {children_rest(now), link_rest(now), input_waits() ? 16 : -1};
    for (int i = 0; i < 3; i++) if (soon[i] >= 0 && soon[i] < ms) ms = soon[i];
    if ((bell < 0 || !ours) && ms > 100) ms = 100;
    int64_t wait[2] = {ms / 1000, ms % 1000 * 1000000};
    long woke = sys6(S_ppoll, (long)p, n, (long)wait, 0, 8, 0);
    now = clock_ms(1);
    if (bell >= 0) {
      uint32_t s[32]; /* one of these is 128 bytes long and begins with the signal's number */
      while (SYS(read, bell, s, sizeof s, 0) == sizeof s) if (s[0] < 17) { if (kernel_save(&K)) store(); event("asked to stop, stopped", ""); quit(0); }
    }
    else if (quiet) {
      int64_t none[2] = {0, 0};
      if (SYS(sigtimedwait, &stops, 0, none, 8) > 0) { if (kernel_save(&K)) store(); event("asked to stop, stopped", ""); quit(0); }
    }
    ok(kernel_now(&K, now - t0));
    if (!battery_at || now - battery_at > 50000) {
      uint32_t percent, state = battery_look(getvar("HEME_POWER_SUPPLY"), slurp, &percent);
      battery_at = now; ok(kernel_battery(&K, percent, state));
    }
    if (!strain_at || now - strain_at > 10000) { /* never a reason to wake up */
      uint32_t cpu, memory, heat; strain_look(getvar("HEME_STRAIN"), slurp, &cpu, &memory, &heat);
      strain_at = now; ok(kernel_strain(&K, cpu, memory, heat));
    }
    if (woke > 0 && p[0].got) {
      uint8_t b[4096]; long r = SYS(read, 0, b, sizeof b, 0);
      if (r > 0) input_feed(b, r, now);
      else if (r != INTR && r != AGAIN) { if (kernel_save(&K)) store(); quit(0); } /* the terminal went away */
    }
    input_idle(now);
    uint32_t c, r; size(&c, &r);
    if (c != K.cols || r != K.rows) { say("\x1b[0m\x1b[2J"); ok(kernel_resize(&K, c, r)); }
    children_pump(now); link_pump(now); talk_pump(now);
    uint32_t want = 0, len = 0; rest = 0;
    ticked = now - t0 > ticked ? now - t0 : ticked + 1; /* two rounds may share a millisecond */
    if (!ok(kernel_tick(&K, ticked, &want))) continue;
    if (want & DREW && !quiet && ok(kernel_ansi(&K, &len))) {
      out((char*)kernel_at(&K, K.buf), len);
      if (update_trial >= 0 && ok(kernel_save(&K)) && store()) update_started(ledger); /* a new version that got this far works */
    }
    if (want & WANT_SAVE) { static bool told; ok(kernel_save(&K)); if (!store() && !told) { told = true; tell("@keep.disk"); } }
    if (want & WANT_MODEL) { len = 0; if (ok(kernel_outbox(&K, &len)) && len && model_command) model_start(len); }
    if (want & WANT_DIAL || dial_due) { dial_due = false; link_dial(now); }
    if (want & WANT_LINK) link_send(now);
    if (want & WANT_NET) net_take(now);
    if (want & WANT_JOB) jobs_take(now);
    sound(want & WANT_LISTEN, want & WANT_PLAY, now);
    if (want & WANT_UNLOCK) ok(kernel_unlocked(&K, 0)); /* a terminal has no such proof */
    /* Without a speaker the terminal's own bell rings, which also marks the window it is in. */
    static uint64_t rang_at;
    if (want & RINGING && !quiet && !(K.powers & 64) && now - rang_at >= 2000) { rang_at = now; say("\a"); }
    log_take();
    if (want & WANT_OFF) { event("switched off", ""); quit(0); }
    ok(kernel_rest(&K, &rest));
  }
}
