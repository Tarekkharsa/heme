/* Signed updates of the installed image, which go back by themselves. Only on a PC for now.

   HEME-BOOT has two places: heme/ (a) and heme/b/ (b). The one that runs never changes. Once a day, when the
   person allowed it (the settings file `updates` holds an address), the manifest is fetched with nothing
   that tells who asks. A newer one, signed by the key in this program (body/rt/update.h), is kept, and
   at the next start the person is asked. On yes, the files go into the other place and are checked; the
   ledger is copied; and this Linux hands over to the new one directly (kexec), with heme.trial. The
   bootloader still starts the old place. Only when the new one has started well (ledger opened, kernel
   started, picture up, a save done) does it make its own place the one that starts. If it doesn't, the
   next start (by PID 1 after three minutes, by panic, or by hand) is the old one again, which finds the
   copy of the ledger, puts it back and says so. The old place stays in the boot menu as "Heme from before". */
#include "init.h"
#include "update.h"
#include <sys/mount.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <sys/wait.h>

#define BOOT "/boot"
#define OFFER "/data/update.offer"
#define TRIAL "/data/update.trial"
#define SEEN "/data/updates-seen"
#define FETCHED RUN "/update.manifest"
/* Alpine's kernel refuses kexec unless it was started with kexec_load_disabled=0; update_before locks it again. Its
   modules are signed, but it loads unsigned ones too unless told otherwise. */
#define USUAL "quiet loglevel=3 vt.global_cursor_default=0 consoleblank=0 panic=20 kexec_load_disabled=0 module.sig_enforce=1"

const char* update_note;
static char kind[32], refused[24];
static uint64_t last;

static bool pc(void) {
  if (!kind[0]) { read_text("/etc/heme-kind", kind, sizeof kind); kind[strcspn(kind, "\n")] = 0; }
  return opt.system && !strcmp(kind, "pc");
}
static char slot(void) { char v[8]; return boot_option("heme.slot", v, sizeof v) && v[0] == 'b' ? 'b' : 'a'; }
static bool trial(void) { char v[8]; return boot_option("heme.trial", v, sizeof v); }
static const char* place(char s) { return s == 'b' ? BOOT "/heme/b" : BOOT "/heme"; }
const char* update_version(void) { static char v[24]; uint8_t key[32]; update_mine(v, key); return v; }

static void seen_read(void) {
  char t[64]; if (!read_text(SEEN, t, sizeof t)) return;
  last = strtoull(t, 0, 10); char* s = strchr(t, ' ');
  if (s && s[1] != '-') snprintf(refused, sizeof refused, "%.*s", (int)strcspn(s + 1, " \n"), s + 1);
}
static void seen_write(const char* said_no) {
  char t[64], no[24]; snprintf(no, sizeof no, "%s", said_no); /* it may be `refused` itself */
  last = unix_ms() / 1000; snprintf(refused, sizeof refused, "%s", no);
  snprintf(t, sizeof t, "%llu %s\n", (unsigned long long)last, no[0] ? no : "-"); write_text(SEEN, t);
}
static bool writable(bool yes) {
  unsigned long f = MS_REMOUNT | MS_NOSUID | MS_NODEV | MS_NOEXEC | MS_NOATIME | (yes ? 0 : MS_RDONLY);
  if (!yes) sync();
  bool ok = mount(0, BOOT, 0, f, "umask=077,utf8") == 0;
  if (!ok) say("HEME update: the boot partition can't be made %s: %s", yes ? "writable" : "read-only", strerror(errno));
  return ok;
}
static bool copy(const char* from, const char* to) {
  int a = open(from, O_RDONLY | O_CLOEXEC); if (a < 0) return errno == ENOENT;
  int b = open(to, O_WRONLY | O_CREAT | O_TRUNC | O_CLOEXEC, 0600); bool ok = b >= 0; char buf[65536]; ssize_t n;
  while (ok && (n = read(a, buf, sizeof buf)) > 0) ok = write(b, buf, (size_t)n) == n;
  ok = ok && fsync(b) == 0; close(a); if (b >= 0) ok = close(b) == 0 && ok;
  return ok;
}
static int finish(pid_t p) { int status; if (p <= 0) return -1; while (waitpid(p, &status, 0) < 0 && errno == EINTR) {} return WIFEXITED(status) ? WEXITSTATUS(status) : -1; }
/* With no user agent, no cookie, no version: every machine asks the same. */
static pid_t fetch(const char* url, const char* to, uint64_t most) {
  char limit[24]; snprintf(limit, sizeof limit, "%llu", (unsigned long long)most);
  const char* const argv[] = {"curl", "-q", "-g", "-fsS", "--connect-timeout", "10", "--max-time", most > 8192 ? "900" : "20", "--max-filesize", limit,
                              "--proto", "=http,https", "--proto-redir", "=https", "-H", "User-Agent:", "-o", to, "--", url, 0};
  return start(argv, 0, 0, false);
}
static bool sha_of(const char* path, const uint8_t want[32]) {
  const char* const argv[] = {"busybox", "sha256sum", path, 0}; int out = -1; char hex[80] = ""; uint8_t got[32];
  if (finish(start(argv, &out, 0, false)) != 0 || out < 0) { if (out >= 0) close(out); return false; }
  ssize_t n = read(out, hex, 64); close(out);
  return n == 64 && update_unhex(hex, 32, got) && !memcmp(got, want, 32);
}

/* A manifest that is signed, for this kind of machine, newer than this, with the two files that start it. */
static const char* judge(kernel_t* k, const char* text, size_t n, manifest_t* m) {
  const char* why = update_read(k, text, n, m);
  bool kernel = false, image = false;
  for (int i = 0; !why && i < m->files; i++) { kernel |= !strcmp(m->file[i].name, "vmlinuz"); image |= !strcmp(m->file[i].name, "initramfs"); }
  if (!why && strcmp(m->kind, "heme-image-pc")) why = "The update is for another kind of machine.";
  if (!why && (!kernel || !image)) why = "The update lacks what starts it.";
  if (!why && update_compare(m->version, update_version()) <= 0) why = "older";
  return why;
}

/* The last options on this start's line that belong to the machine, not to an entry: console=… for example. */
static void machine_options(char* out, size_t size) {
  static const char* const ours[] = {"BOOT_IMAGE=", "initrd=", "quiet", "loglevel=", "vt.global_cursor_default=", "consoleblank=", "panic=", "kexec_load_disabled=", "module.sig_enforce=", "nomodeset", "heme.simple", "heme.slot=", "heme.trial", 0};
  char line[4096]; out[0] = 0; size_t at = 0;
  if (!read_text("/proc/cmdline", line, sizeof line)) return;
  for (char* w = strtok(line, " \n"); w; w = strtok(0, " \n")) {
    bool mine = false; for (int i = 0; ours[i]; i++) mine |= !strncmp(w, ours[i], strlen(ours[i]));
    if (!mine && at + strlen(w) + 2 < size) at += (size_t)snprintf(out + at, size - at, " %s", w);
  }
}

bool update_on_trial(void) { return pc() && trial(); }

/* The new one says it started well: from now on its place starts, and the old one is a choice in the menu. */
void update_started(void) {
  static bool done; if (done || !pc() || !trial()) return;
  done = true;
  char s = slot(), o = s == 'b' ? 'a' : 'b', extra[1024], conf[4096]; const char* here = s == 'b' ? "/heme/b" : "/heme"; const char* there = o == 'b' ? "/heme/b" : "/heme";
  machine_options(extra, sizeof extra);
  const char* base = USUAL;
  int n = snprintf(conf, sizeof conf,
    "# Written by Heme when version %s started well from %s. The entry from before starts the one it replaced.\n"
    "timeout: 2\nquiet: yes\ndefault_entry: 1\n\n"
    "/Heme\n    protocol: linux\n    path: boot():%s/vmlinuz\n    module_path: boot():%s/initramfs\n    cmdline: %s heme.slot=%c%s\n\n"
    "/Heme with simple graphics\n    comment: Draws on the picture that the bootloader set up. For a screen that stays black.\n    protocol: linux\n    path: boot():%s/vmlinuz\n    module_path: boot():%s/initramfs\n    cmdline: %s nomodeset heme.simple heme.slot=%c%s\n\n"
    "/Heme, showing what Linux says\n    protocol: linux\n    path: boot():%s/vmlinuz\n    module_path: boot():%s/initramfs\n    cmdline: loglevel=7 panic=60 kexec_load_disabled=0 module.sig_enforce=1 heme.slot=%c%s\n\n"
    "/Heme from before\n    comment: The version that was here before the last update.\n    protocol: linux\n    path: boot():%s/vmlinuz\n    module_path: boot():%s/initramfs\n    cmdline: %s heme.slot=%c%s\n",
    update_version(), here, here, here, base, s, extra, here, here, base, s, extra, here, here, s, extra, there, there, base, o, extra);
  bool ok = n > 0 && (size_t)n < sizeof conf && writable(true) && write_text(BOOT "/limine.conf.new", conf) && rename(BOOT "/limine.conf.new", BOOT "/limine.conf") == 0;
  writable(false);
  char before[700]; snprintf(before, sizeof before, "%s.before-update", opt.ledger);
  unlink(before); unlink(TRIAL); seen_write("");
  write_text(RUN "/started-well", "yes");
  say("HEME update: version %s started well%s", update_version(), ok ? ", and starts from now on" : ", but the bootloader could not be told");
}

/* Fetches the files into the other place, checks them, and hands over. Returns only when that failed. */
static void take(manifest_t* m, const char* base) {
  char o = slot() == 'b' ? 'a' : 'b', tries[40], url[1200], to[400], part[420], before[700], cmd[4096], extra[1024];
  for (int i = 0; i < 180 && !ui_online(); i++) { ui_words("Waiting for the network, to fetch the new Heme."); usleep(500000); }
  if (!ui_online()) { update_note = "The new Heme could not be fetched: there is no network. Heme asks again at the next start."; return; }
  if (!writable(true)) { update_note = "The new Heme can't be written to this disk. Nothing was changed."; return; }
  mkdir(place(o), 0700);
  /* There is room for two versions and not for three, so what an earlier update left there goes first. If
     the new one can't be fetched then, "Heme from before" in the boot menu starts nothing; this one still does. */
  for (int i = 0; i < m->files; i++) { snprintf(to, sizeof to, "%s/%s", place(o), m->file[i].name); unlink(to); }
  bool ok = true;
  for (int i = 0; ok && i < m->files; i++) {
    char words[160]; snprintf(words, sizeof words, "Fetching Heme %s: %d of %d.", m->version, i + 1, m->files); ui_words(words);
    snprintf(url, sizeof url, "%s/%s", base, m->file[i].name); snprintf(to, sizeof to, "%s/%s", place(o), m->file[i].name); snprintf(part, sizeof part, "%s.part", to);
    ok = finish(fetch(url, part, m->file[i].size)) == 0 && sha_of(part, m->file[i].sha) && rename(part, to) == 0;
    if (!ok) unlink(part);
  }
  snprintf(tries, sizeof tries, "%s %c\n", m->version, o);
  snprintf(before, sizeof before, "%s.before-update", opt.ledger);
  ok = ok && copy(opt.ledger, before) && write_text(TRIAL, tries);
  writable(false);
  if (!ok) { unlink(TRIAL); unlink(before); update_note = "The new Heme could not be fetched whole, or wasn't what was signed. Nothing was changed."; return; }
  machine_options(extra, sizeof extra);
  char simple[8]; bool plain = boot_option("heme.simple", simple, sizeof simple); /* a screen that needed it then needs it now */
  snprintf(cmd, sizeof cmd, USUAL "%s%s heme.slot=%c heme.trial", plain ? " nomodeset heme.simple" : "", extra, o);
  snprintf(to, sizeof to, "%s/vmlinuz", place(o)); int kfd = open(to, O_RDONLY | O_CLOEXEC);
  snprintf(to, sizeof to, "%s/initramfs", place(o)); int ifd = open(to, O_RDONLY | O_CLOEXEC);
  long r = -1;
#ifdef SYS_kexec_file_load
  if (kfd >= 0 && ifd >= 0) r = syscall(SYS_kexec_file_load, kfd, ifd, strlen(cmd) + 1, cmd, 0UL);
#endif
  if (r != 0 && kfd >= 0 && ifd >= 0) { /* Alpine's kernel has only the older way, which kexec-tools knows */
    char kernel[440], initrd[460], line[4200];
    snprintf(kernel, sizeof kernel, "%s/vmlinuz", place(o)); snprintf(initrd, sizeof initrd, "--initrd=%s/initramfs", place(o)); snprintf(line, sizeof line, "--command-line=%s", cmd);
    const char* const argv[] = {"kexec", "-l", kernel, initrd, line, 0};
    r = finish(start(argv, 0, 0, false)) == 0 ? 0 : -1; errno = r ? ENOEXEC : 0;
  }
  if (r != 0) {
    say("HEME update: this machine can't start the new Heme directly: %s", strerror(errno));
    unlink(TRIAL); unlink(before);
    update_note = "This machine can't start the new Heme by itself, so it stays as it is.";
    close(kfd); close(ifd); return;
  }
  close(kfd); close(ifd);
  say("HEME update: starting version %s from place %c", m->version, o);
  ui_words("Starting the new Heme.");
  _exit(LEAVE_NEW);
}

/* From here to the next start nothing can put another system in this one's place. */
static void lock_handover(void) { write_text("/proc/sys/kernel/kexec_load_disabled", "1"); }

/* Before the ledger is opened: a try that didn't start well is undone, and a waiting offer is asked about. */
static void take_and_tell(manifest_t* m, const char* base) { take(m, base); if (update_note) say("HEME update: %s", update_note); }
static void before_all(kernel_t* k);
void update_before(kernel_t* k) { before_all(k); if (opt.system) lock_handover(); }
static void before_all(kernel_t* k) {
  if (!pc()) return;
  say("HEME version %s, place %c%s", update_version(), slot(), trial() ? ", on trial" : "");
  seen_read();
  char tried[40] = "", before[700];
  if (!trial() && read_text(TRIAL, tried, sizeof tried)) {
    tried[strcspn(tried, "\n")] = 0;
    char* where = strchr(tried, ' '); if (where) *where++ = 0;
    snprintf(before, sizeof before, "%s.before-update", opt.ledger);
    /* The bootloader starts its place, so it did start well: the power went before the rest was tidied. */
    if (where && *where == slot() && !strcmp(tried, update_version())) { unlink(before); unlink(TRIAL); seen_write(""); say("HEME update: version %s had started well before the power went", tried); tried[0] = 0; }
  }
  if (!trial() && tried[0]) {
    bool back = access(before, F_OK) != 0 || rename(before, opt.ledger) == 0;
    unlink(TRIAL); seen_write(tried);
    say("HEME update: version %s didn't start well, the one from before is back%s", tried, back ? "" : ", but the ledger copy could not be put back");
    static char note[300];
    snprintf(note, sizeof note, "Heme %s didn't start well, so this Heme came back, with your things as they were before the update.", tried);
    update_note = note;
  }
  static char text[MANIFEST_MAX + 1], base[1024]; manifest_t m;
  int fd = open(OFFER, O_RDONLY | O_CLOEXEC); if (fd < 0 || trial()) { if (fd >= 0) close(fd); return; }
  ssize_t n = read(fd, text, MANIFEST_MAX + 1); close(fd);
  if (n <= 0 || judge(k, text, (size_t)n, &m) || !setting("updates", base, sizeof base) || !strcmp(m.version, refused)) { unlink(OFFER); return; }
  size_t b = strlen(base); while (b && base[b - 1] == '/') base[--b] = 0;
  char words[700];
  snprintf(words, sizeof words, "Heme %s is here; you have %s.\n\nTake it now? It is fetched, then Heme starts again with it. If it doesn't start well, this one comes back by itself, with your things as they are now.\n\nEnter: yes. Esc: not now.", m.version, update_version());
  bool yes = ui_ask(words);
  if (!yes && ui_leaving()) return; /* asked again next time */
  unlink(OFFER);
  if (!yes) { seen_write(m.version); say("HEME update: not now"); return; }
  take_and_tell(&m, base);
}

/* Once a day, and only when allowed: is there a newer one? Returns something to tell the person. */
const char* update_look(kernel_t* k, bool online) {
  static pid_t looker; static bool done;
  char base[1024], url[1200];
  if (!pc() || trial() || done) return 0;
  if (looker) {
    int status; if (waitpid(looker, &status, WNOHANG) != looker) return 0;
    looker = 0; done = true;
    static char text[MANIFEST_MAX + 1]; manifest_t m; int fd = open(FETCHED, O_RDONLY | O_CLOEXEC); ssize_t n = fd < 0 ? -1 : read(fd, text, MANIFEST_MAX + 1);
    if (fd >= 0) close(fd);
    unlink(FETCHED);
    const char* why = n > 0 && WIFEXITED(status) && !WEXITSTATUS(status) ? judge(k, text, (size_t)n, &m) : "nothing fetched";
    if (!why && !strcmp(m.version, refused)) why = "said no to";
    say("HEME update: looked%s%s", why ? ": " : ", found version ", why ? why : m.version);
    if (!why) {
      fd = open(OFFER, O_WRONLY | O_CREAT | O_TRUNC | O_CLOEXEC, 0600);
      if (fd >= 0 && write(fd, text, (size_t)n) == n && close(fd) == 0) return "A new Heme is here. Heme asks you about it the next time it starts.";
    }
    return 0;
  }
  if (!online || !setting("updates", base, sizeof base)) return 0;
  if (!last) seen_read();
  uint64_t now = unix_ms() / 1000;
  if (last && now >= last && now - last < 86400) { done = true; return 0; }
  size_t b = strlen(base); while (b && base[b - 1] == '/') base[--b] = 0;
  if (strncmp(base, "https://", 8) && strncmp(base, "http://", 7)) { done = true; return 0; }
  seen_write(refused);
  snprintf(url, sizeof url, "%s/heme-image-pc.manifest", base);
  looker = fetch(url, FETCHED, MANIFEST_MAX);
  if (looker < 0) { looker = 0; done = true; }
  return 0;
}
