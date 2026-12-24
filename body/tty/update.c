/* Signed updates for the terminal body, which go back by themselves.

   Only when the person allowed them (--updates URL), at most once a day, and never without their yes. The
   request is the same for everybody: no version, no name, no user agent. A new program is checked against
   the key in this one (body/rt/update.h) and put in place as a whole. Once it has started well, the old one
   is kept beside it as PROGRAM.old, for --go-back. This program then starts the new one and waits: the new one settles it when it has started
   well (ledger opened, kernel started, first screen drawn, a save done). If it doesn't, the old program is put
   back, with the ledger as it was before, and this one goes on. If this one is ended meanwhile, by a closed
   window or a power cut, PROGRAM.before-update is still there, and the next start puts it back. */
#include "sys.h"
#include "update.h"

int update_trial = -1;
static char exe[600], curl[600];

static void say(const char* s) { size_t n = str_len(s); while (n) { long r = SYS(write, 1, s, n, 0); if (r == INTR) continue; if (r <= 0) return; s += r; n -= (size_t)r; } }
static char* join(char* o, const char* a, const char* b) { return put_str(put_str(o, a), b); }
const char* update_version(void) { static char v[24]; uint8_t key[32]; update_mine(v, key); return v; }

static size_t read_all(const char* path, void* to, size_t cap) {
  long fd = SYS(openat, CWD, path, O_CLOEXEC_, 0); size_t n = 0;
  if (fd < 0) return 0;
  while (n < cap) { long r = SYS(read, fd, (char*)to + n, cap - n, 0); if (r == INTR) continue; if (r <= 0) break; n += (size_t)r; }
  SYS(close, fd, 0, 0, 0);
  return n;
}
static bool write_all(const char* path, const void* b, size_t len, int mode) {
  long fd = SYS(openat, CWD, path, O_WR | O_CREAT_ | O_TRUNC_ | O_CLOEXEC_, mode);
  if (fd < 0) return false;
  size_t at = 0;
  while (at < len) { long r = SYS(write, fd, (const char*)b + at, len - at, 0); if (r == INTR) continue; if (r <= 0) break; at += (size_t)r; }
  bool good = at == len && SYS(fsync, fd, 0, 0, 0) == 0;
  return SYS(close, fd, 0, 0, 0) == 0 && good;
}
static bool rename_(const char* a, const char* b) { return sys6(S_renameat, CWD, (long)a, CWD, (long)b, 0, 0) == 0; }
static void unlink_(const char* a) { SYS(unlinkat, CWD, a, 0, 0); }

/* Runs a program to its end; its output goes to `out` when given. */
static int run(const char** argv, char* out, size_t cap, size_t* got) {
  int p[2] = {-1, -1}; if (out && SYS(pipe2, p, O_CLOEXEC_, 0, 0) < 0) return -1;
  long pid = sys6(S_clone, 17, 0, 0, 0, 0, 0);
  if (pid == 0) {
    long null = SYS(openat, CWD, "/dev/null", 2 | O_CLOEXEC_, 0);
    SYS(dup3, null, 0, 0, 0); SYS(dup3, out ? p[1] : null, 1, 0, 0); SYS(dup3, null, 2, 0, 0);
    SYS(execve, argv[0], argv, env, 0); SYS(exit, 127, 0, 0, 0);
  }
  if (out) SYS(close, p[1], 0, 0, 0);
  size_t n = 0;
  if (out) { while (pid > 0 && n < cap) { long r = SYS(read, p[0], out + n, cap - n, 0); if (r == INTR) continue; if (r <= 0) break; n += (size_t)r; } SYS(close, p[0], 0, 0, 0); }
  if (got) *got = n;
  int status = 0;
  if (pid < 0) return -1;
  while (SYS(wait4, pid, &status, 0, 0) == INTR) {}
  return (status & 0x7f) ? -1 : (status >> 8) & 255;
}
/* Asks for an address with nothing that tells who asks. */
static int fetch(const char* url, const char* to, char* out, size_t cap, size_t* got, uint64_t most) {
  char limit[24], *o = put_num(limit, most); (void)o;
  const char* argv[] = {curl, "-q", "-g", "-fsS", "--connect-timeout", "10", "--max-time", to ? "900" : "20", "--max-filesize", limit,
                        "--proto", "=http,https", "--proto-redir", "=https", "-H", "User-Agent:", "-o", to ? to : "-", "--", url, 0};
  return run(argv, out, cap, got);
}

static bool yes(const char* question) {
  char b[64]; say(question);
  long r; do r = SYS(read, 0, b, sizeof b, 0); while (r == INTR);
  return r > 0 && (b[0] == 'y' || b[0] == 'Y');
}

/* What was seen: when last looked, and a version the person said no to, or that didn't start. */
static char seen_path[620];
static void seen_write(const char* refused) {
  char line[64]; int64_t t[2]; SYS(clock, 0, t, 0, 0);
  char* o = put_num(line, (uint64_t)t[0]); *o++ = ' '; o = put_str(o, refused[0] ? refused : "-"); *o++ = '\n';
  write_all(seen_path, line, (size_t)(o - line), 0600);
}

/* The ledger is held from the question until the new one takes it: another Heme started meanwhile would
   otherwise write to it, and lose that when the try is undone. */
static int held = -1;
static bool hold(const char* ledger) {
  char path[620]; join(path, ledger, ".lock");
  long fd = SYS(openat, CWD, path, O_WR | O_CREAT_ | O_CLOEXEC_, 0600);
  if (fd < 0) return true;
  if (SYS(flock, fd, 2 | 4, 0, 0) == AGAIN) { SYS(close, fd, 0, 0, 0); return false; }
  held = (int)fd; return true;
}
static void let_go(void) { if (held >= 0) SYS(close, held, 0, 0, 0); held = -1; }

/* The new program's own run, watched. True when it started well, with its process in `started`. */
static bool trial(char** argv, int seconds, long* started) {
  int p[2]; if (SYS(pipe2, p, 0, 0, 0) < 0) return false;
  SYS(fcntl, p[0], 2, 1, 0); /* the reading end stays here */
  char var[32]; put_num(put_str(var, "HEME_TRIAL="), (uint64_t)p[1]);
  static const char* next[512]; size_t n = 0;
  for (char** e = env; *e && n < 510; e++) next[n++] = *e;
  next[n++] = var; next[n] = 0;
  let_go();
  /* Keys go to the new one, and a closed window ends it: this one stays to undo the try. */
  void (*ignore)(int) = (void (*)(int))1, (*usual)(int) = 0;
  on_signal(1, ignore); on_signal(2, ignore); on_signal(3, ignore); on_signal(20, ignore);
  long pid = sys6(S_clone, 17, 0, 0, 0, 0, 0);
  if (pid == 0) { on_signal(1, usual); on_signal(2, usual); on_signal(3, usual); on_signal(20, usual); SYS(execve, exe, argv, next, 0); SYS(exit, 127, 0, 0, 0); }
  SYS(close, p[1], 0, 0, 0);
  if (pid < 0) { SYS(close, p[0], 0, 0, 0); return false; }
  poll_t w = {p[0], POLL_IN, 0}; int64_t t[2] = {seconds, 0}; char b[4] = {0};
  long r = sys6(S_ppoll, (long)&w, 1, (long)t, 0, 8, 0);
  bool good = r > 0 && SYS(read, p[0], b, 2, 0) == 2 && b[0] == 'o' && b[1] == 'k';
  SYS(close, p[0], 0, 0, 0);
  int status = 0;
  if (!good) {
    SYS(kill, pid, SIGTERM_, 0, 0);
    for (int i = 0; i < 20; i++) { int64_t z[2] = {0, 100000000}; if (SYS(wait4, pid, &status, 1, 0) == pid) { pid = 0; break; } sys6(S_ppoll, 0, 0, (long)z, 0, 8, 0); }
    if (pid) { SYS(kill, pid, SIGKILL_, 0, 0); SYS(wait4, pid, &status, 0, 0); }
    return false;
  }
  *started = pid;
  return true;
}

/* The new one started well. It settles that itself, since the one that waits may be gone. */
void update_started(const char* ledger) {
  if (update_trial < 0) return;
  char keep[640], old[620], before[640];
  long r = sys6(S_readlinkat, CWD, (long)"/proc/self/exe", (long)exe, sizeof exe - 8, 0, 0);
  exe[r > 0 ? r : 0] = 0;
  join(keep, exe, ".before-update"); join(old, exe, ".old"); join(before, ledger, ".before-update"); join(seen_path, ledger, ".updates-seen");
  if (r > 0 && rename_(keep, old)) { unlink_(before); seen_write(""); }
  SYS(write, update_trial, "ok", 2, 0); SYS(close, update_trial, 0, 0, 0); update_trial = -1;
}

/* A try that nobody saw the end of: the program from before is put back, with the ledger as it was, and
   starts instead of this one. Not while somebody still watches the try, or runs with this ledger. */
void update_recover(char** argv, const char* ledger) {
  char keep[640], before[640];
  long r = sys6(S_readlinkat, CWD, (long)"/proc/self/exe", (long)exe, sizeof exe - 8, 0, 0);
  if (r <= 0) return;
  exe[r] = 0; join(keep, exe, ".before-update"); join(before, ledger, ".before-update"); join(seen_path, ledger, ".updates-seen");
  long fd = SYS(openat, CWD, keep, O_CLOEXEC_, 0);
  if (fd < 0) return;
  if (SYS(flock, fd, 2 | 4, 0, 0) == AGAIN || !hold(ledger)) { SYS(close, fd, 0, 0, 0); return; }
  if (rename_(keep, exe)) {
    if (SYS(faccessat, CWD, before, 0, 0) == 0) rename_(before, ledger);
    seen_write(update_version());
    let_go();
    say("Heme "); say(update_version()); say(" was being tried and didn't get to say that it started well, so the one from before is back, with your things as they were.\n");
    SYS(execve, exe, argv, env, 0);
    quit(1);
  }
  let_go(); SYS(close, fd, 0, 0, 0);
}

static void take(char** argv, const char* ledger, const char* base, manifest_t* m, const uint32_t* tio) {
  /* PROGRAM.old stays what it was until the new one has started well: a failed try changes nothing. */
  char neu[620], keep[640], url[1100], before[640], *was = 0;
  join(neu, exe, ".new"); join(keep, exe, ".before-update"); join(before, ledger, ".before-update");
  const char* mine = update_version();
  unlink_(neu);
  if (str_len(base) + str_len(m->file[0].name) + 2 > sizeof url) return;
  put_str(join(url, base, "/"), m->file[0].name);
  say("Fetching Heme "); say(m->version); say("…\n");
  if (fetch(url, neu, 0, 0, 0, m->file[0].size) != 0) { unlink_(neu); say("It could not be fetched. Nothing was changed.\n"); return; }
  uint64_t size = m->file[0].size; uint8_t got[32];
  uint8_t* b = map(size + 1); size_t n = b ? read_all(neu, b, size + 1) : 0;
  bool fits = b && n == size && kernel_sha256(&K, b, n, got) && !memcmp(got, m->file[0].sha, 32);
  if (b) SYS(munmap, b, size + 1, 0, 0);
  if (!fits) { unlink_(neu); say("What came is not what was signed. Nothing was changed.\n"); return; }
  if (SYS(fchmodat, CWD, neu, 0755, 0) < 0) { unlink_(neu); return; }
  /* The ledger as it is now, so the old program finds what it knows if it has to come back. */
  size_t most = LEDGER_MAX + SEAL_MORE + 1, ln = 0; bool copied = SYS(faccessat, CWD, ledger, 0, 0) == -2; /* there is none */
  if (!copied) { /* one that is there but can't be read must not look like none: a failed try would remove it */
    uint8_t* l = map(most); ln = l ? read_all(ledger, l, most) : 0;
    copied = ln && ln < most && write_all(before, l, ln, 0600);
    if (l) SYS(munmap, l, most, 0, 0);
    was = before;
  }
  if (!copied) { unlink_(neu); unlink_(before); say("The ledger could not be copied. Nothing was changed.\n"); return; }
  unlink_(keep);
  if (sys6(S_linkat, CWD, (long)exe, CWD, (long)keep, 0, 0) < 0 || !rename_(neu, exe)) {
    unlink_(neu); if (was) unlink_(was);
    say("Heme can't replace itself at "); say(exe); say(". Nothing was changed.\n"); return;
  }
  long watched = SYS(openat, CWD, keep, O_CLOEXEC_, 0);
  if (watched >= 0) SYS(flock, watched, 2 | 4, 0, 0); /* says that somebody sees the end of this try */
  const char* s = getvar("HEME_TRIAL_SECONDS"); int seconds = 0;
  while (s && *s >= '0' && *s <= '9' && seconds < 10000) seconds = seconds * 10 + *s++ - '0';
  long pid = 0;
  if (trial(argv, seconds ? seconds : 90, &pid)) {
    int status = 0; while (SYS(wait4, pid, &status, 0, 0) == INTR) {} /* this one only waits now, and ends as the new one does */
    quit((status & 0x7f) ? 128 + (status & 0x7f) : (status >> 8) & 255);
  }
  /* It didn't start well: everything as before. */
  SYS(ioctl, 0, 0x5402, tio, 0);
  say("\x1b[0m\x1b[8h\x1b[?2004l\x1b[?1006l\x1b[?1002l\x1b[?25h\x1b[?1049l");
  if (!rename_(keep, exe)) { say("Heme "); say(m->version); say(" started well at the last moment. Start Heme again to use it.\n"); quit(1); }
  if (watched >= 0) SYS(close, watched, 0, 0, 0);
  on_signal(1, 0);
  if (!hold(ledger)) { say("Another Heme runs with your things now, so they were left alone. The one from before is back.\n"); quit(4); }
  if (was) rename_(was, ledger); else unlink_(ledger);
  seen_write(m->version);
  say("Heme "); say(m->version); say(" didn't start well, so Heme "); say(mine); say(" is back, with your things as they were before.\n");
}

static void look(char** argv, const char* ledger, const char* allow, int mode, const uint32_t* tio) {
  char allowed[620], base[1024];
  join(allowed, ledger, ".updates"); join(seen_path, ledger, ".updates-seen");
  long r = sys6(S_readlinkat, CWD, (long)"/proc/self/exe", (long)exe, sizeof exe - 8, 0, 0);
  exe[r > 0 ? r : 0] = 0;
  if (allow) {
    if (same(allow, "off")) { unlink_(allowed); unlink_(seen_path); say("Heme won't look for updates.\n"); return; }
    if (!update_has_key()) { say("This Heme was built without a key to check updates with, so it takes none.\n"); return; }
    char line[1030]; size_t n = str_len(allow);
    if (n > 1000 || !(update_starts(allow, n, "https://") || update_starts(allow, n, "http://"))) { say("--updates needs an address that begins with https://\n"); quit(2); }
    put_str(put_str(line, allow), "\n");
    if (!write_all(allowed, line, n + 1, 0600)) { say("--updates: can't write "); say(allowed); say("\n"); quit(2); }
    say("Heme looks for updates at "); say(allow); say(" once a day, and asks you before it takes one.\n");
    if (mode == UPDATE_USUAL) mode = UPDATE_NOW;
  }
  if (mode == UPDATE_BACK) {
    char old[620]; join(old, exe, ".old");
    if (!r || sys6(S_renameat2, CWD, (long)exe, CWD, (long)old, 2, 0) < 0) { say("There is no older Heme beside this one to go back to.\n"); quit(1); }
    say("The Heme from before is back. The one you had is kept as "); say(old); say(" and --go-back brings it again.\n");
    quit(0);
  }
  size_t n = read_all(allowed, base, sizeof base - 1); base[n] = 0;
  while (n && (base[n - 1] == '\n' || base[n - 1] == '/')) base[--n] = 0;
  if (!n) { if (mode == UPDATE_NOW) say("Updates are not allowed here. Allow them with --updates URL.\n"); return; }
  char seen[64]; size_t sn = read_all(seen_path, seen, sizeof seen - 1); seen[sn] = 0;
  uint64_t last = 0; size_t i = 0; while (seen[i] >= '0' && seen[i] <= '9') last = last * 10 + (uint64_t)(seen[i++] - '0');
  char refused[24] = {0}; if (seen[i] == ' ') { i++; for (size_t j = 0; j < 23 && seen[i] > ' ' && seen[i] != '-'; ) refused[j++] = seen[i++]; }
  int64_t t[2]; SYS(clock, 0, t, 0, 0);
  if (mode != UPDATE_NOW && last && (uint64_t)t[0] - last < 86400 && (uint64_t)t[0] >= last) return;
  if (!r || !find_program("curl", curl, sizeof curl)) { if (mode == UPDATE_NOW) say("Updates need curl, which isn't here.\n"); return; }
  if (!hold(ledger)) { if (mode == UPDATE_NOW) say("Heme is running with this ledger, so it isn't updated now.\n"); return; }
  static char text[MANIFEST_MAX + 1]; char url[1100]; size_t got = 0;
  put_str(join(url, base, "/"), "heme-linux-" FILE_ARCH ".manifest");
  seen_write(refused);
  if (fetch(url, 0, text, MANIFEST_MAX + 1, &got, MANIFEST_MAX) != 0) { if (mode == UPDATE_NOW) { say("No update could be fetched from "); say(base); say(".\n"); } return; }
  manifest_t m; const char* why = update_read(&K, text, got, &m);
  if (!why && !same(m.kind, "heme-linux-" FILE_ARCH)) why = "The update is for another kind of device.";
  if (!why && m.files != 1) why = "The update has more than one file.";
  if (why) { say(why); say("\n"); return; }
  const char* mine = update_version();
  if (update_compare(m.version, mine) <= 0) { if (mode == UPDATE_NOW) { say("This is the newest Heme ("); say(mine); say(").\n"); } return; }
  if (mode != UPDATE_NOW && same(m.version, refused)) return;
  say("Heme "); say(m.version); say(" is here; you have "); say(mine); say(".\n");
  if (!yes("Take it now? Your things stay as they are, and if it doesn't start well, this one comes back by itself. [y/N] ")) {
    seen_write(m.version); say("Not now. Heme asks again when there is a newer one, or with --update.\n"); return;
  }
  take(argv, ledger, base, &m, tio);
}

void update_first(char** argv, const char* ledger, const char* allow, int mode, const uint32_t* tio) {
  look(argv, ledger, allow, mode, tio);
  let_go(); /* Heme takes it again itself */
}
