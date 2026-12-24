/* Loads drivers: a small modprobe that reads the kernel's own modules.dep, modules.alias and
   modules.softdep. It runs as a process of its own, since a driver may take its time. */
#include "init.h"
#include <dirent.h>
#include <fnmatch.h>
#include <linux/netlink.h>
#include <signal.h>
#include <sys/socket.h>
#include <sys/syscall.h>
#include <sys/utsname.h>

typedef struct { char *name, *path, *needs, *before, *after; bool done; } module_t;
typedef struct { char *pattern, *name; size_t plain; } alias_t; /* plain: how much of it is no wildcard */
static module_t* mods; static int mod_count;
static alias_t* aliases; static int alias_count;
static char base[300]; static bool simple_graphics;

static char* whole(const char* name) {
  char path[400]; snprintf(path, sizeof path, "%s/%s", base, name);
  int fd = open(path, O_RDONLY | O_CLOEXEC); if (fd < 0) return 0;
  off_t size = lseek(fd, 0, SEEK_END); lseek(fd, 0, SEEK_SET);
  char* s = malloc(size + 1); off_t n = 0;
  while (s && n < size) { ssize_t r = read(fd, s + n, size - n); if (r <= 0) break; n += r; }
  close(fd); if (s) s[n] = 0;
  return s;
}
static int lines(const char* s) { int n = 1; for (; *s; s++) n += *s == '\n'; return n; }
static void plain_name(char* s) { for (; *s; s++) if (*s == '-') *s = '_'; }
static int by_name(const void* a, const void* b) { return strcmp(((const module_t*)a)->name, ((const module_t*)b)->name); }
static module_t* find(const char* name) {
  char n[128]; module_t want = {.name = n};
  snprintf(n, sizeof n, "%s", name); plain_name(n);
  return mods ? bsearch(&want, mods, mod_count, sizeof *mods, by_name) : 0;
}

static bool read_lists(void) {
  struct utsname u; char dir[300], *s, *line, *at; char off[8];
  uname(&u); snprintf(dir, sizeof dir, "/lib/modules/%s", u.release); strcpy(base, dir);
  simple_graphics = boot_option("heme.simple", off, sizeof off);
  if (!(s = whole("modules.dep"))) return false;
  mods = calloc(lines(s), sizeof *mods);
  for (line = strtok_r(s, "\n", &at); mods && line; line = strtok_r(0, "\n", &at)) {
    char* colon = strchr(line, ':'); if (!colon) continue;
    *colon = 0;
    char* file = strrchr(line, '/'); file = strdup(file ? file + 1 : line);
    file[strcspn(file, ".")] = 0; plain_name(file);
    mods[mod_count++] = (module_t){.name = file, .path = line, .needs = colon + 1};
  }
  if (mods) qsort(mods, mod_count, sizeof *mods, by_name);
  if ((s = whole("modules.alias"))) {
    aliases = calloc(lines(s), sizeof *aliases);
    for (line = strtok_r(s, "\n", &at); aliases && line; line = strtok_r(0, "\n", &at)) {
      char* in; char* word = strtok_r(line, " ", &in); if (!word || strcmp(word, "alias")) continue;
      char *pattern = strtok_r(0, " ", &in), *name = strtok_r(0, " ", &in); if (!name) continue;
      aliases[alias_count++] = (alias_t){pattern, name, strcspn(pattern, "*?[")};
    }
  }
  if ((s = whole("modules.softdep")))
    for (line = strtok_r(s, "\n", &at); line; line = strtok_r(0, "\n", &at)) {
      char *in, *word = strtok_r(line, " ", &in); if (!word || strcmp(word, "softdep")) continue;
      module_t* m = find(strtok_r(0, " ", &in)); if (!m || !in) continue;
      char *pre = strstr(in, "pre:"), *post = strstr(in, "post:");
      if (pre) m->before = pre + 4;
      if (post) m->after = post + 5;
      if (pre) pre[0] = 0;
      if (post) post[0] = 0;
    }
  return true;
}

static void load(module_t* m, int depth);
static void load_named(char* list, int depth) {
  char copy[2048], *at; if (!list) return;
  snprintf(copy, sizeof copy, "%s", list);
  for (char* w = strtok_r(copy, " ", &at); w; w = strtok_r(0, " ", &at)) { module_t* m = find(w); if (m) load(m, depth + 1); }
}
static void load(module_t* m, int depth) {
  char path[700];
  if (m->done || depth > 20) return;
  /* The bootloader's own picture still works when a graphics driver doesn't. */
  if (simple_graphics && strstr(m->path, "/gpu/drm/")) return;
  snprintf(path, sizeof path, "%s/%s", base, m->path);
  int fd = open(path, O_RDONLY | O_CLOEXEC);
  if (fd < 0) return; /* one of those that come later, with the boot partition */
  m->done = true;
  load_named(m->before, depth);
  /* The last one named is the one the others need. */
  char* list = strdup(m->needs); char* end;
  while (list && (end = strrchr(list, ' '))) {
    char* file = strrchr(end, '/'); if (file) { char n[128]; snprintf(n, sizeof n, "%s", file + 1); n[strcspn(n, ".")] = 0; module_t* d = find(n); if (d) load(d, depth + 1); }
    *end = 0;
  }
  free(list);
  /* Without the firmware for Intel's sound processor, its sound still plays the older HDA way. */
  const char* options = !strcmp(m->name, "snd_intel_dspcfg") ? "dsp_driver=1" : "";
  if (syscall(SYS_finit_module, fd, options, 0) < 0 && errno != EEXIST && errno != ENODEV) say("HEME driver %s: %s", m->name, strerror(errno));
  close(fd);
  load_named(m->after, depth);
}
static bool load_alias(const char* want) {
  bool any = false;
  for (int i = 0; i < alias_count; i++)
    if (!strncmp(aliases[i].pattern, want, aliases[i].plain) && fnmatch(aliases[i].pattern, want, 0) == 0) { module_t* m = find(aliases[i].name); if (m) { load(m, 0); any = true; } }
  return any;
}

static void coldplug(char* path, size_t n, int depth) {
  DIR* d = opendir(path); struct dirent* e; char text[1024];
  if (!d) return;
  while ((e = readdir(d))) {
    if (e->d_name[0] == '.') continue;
    size_t more = strlen(e->d_name); if (n + more + 2 > 1000) continue;
    path[n] = '/'; strcpy(path + n + 1, e->d_name);
    if (e->d_type == DT_DIR && depth < 24) coldplug(path, n + 1 + more, depth + 1);
    else if (!strcmp(e->d_name, "modalias") && read_text(path, text, sizeof text)) { text[strcspn(text, "\n")] = 0; if (text[0]) load_alias(text); }
    path[n] = 0;
  }
  closedir(d);
}
static volatile sig_atomic_t more = 1;
static void on_more(int s) { (void)s; more = 1; }

void modules_main(int events) {
  static char m[1 << 16]; char path[1024]; sigset_t none;
  struct sigaction act = {.sa_handler = on_more}; sigaction(SIGUSR1, &act, 0);
  sigemptyset(&none); sigprocmask(SIG_SETMASK, &none, 0);
  if (!read_lists()) { say("HEME no driver modules for this kernel"); for (;;) pause(); }
  static const char* const always[] = {"evdev", "loop", "squashfs", "ext4", "vfat", "nls_cp437", "nls_iso8859_1", "nls_utf8", "af_packet", "usbhid", "hid_generic", "hid_multitouch", "sd_mod", "sr_mod", 0};
  for (int i = 0; always[i]; i++) { module_t* x = find(always[i]); if (x) load(x, 0); }
  for (;;) {
    if (more) { more = 0; strcpy(path, "/sys/devices"); coldplug(path, strlen(path), 0); }
    struct pollfd p = {events, POLLIN, 0};
    struct timespec sleep = {5, 0};
    if (more || ppoll(&p, 1, &sleep, 0) <= 0) continue; /* a signal just before this is seen five seconds late */
    ssize_t n = recv(events, m, sizeof m - 1, 0);
    if (n < 0) { if (errno == ENOBUFS) more = 1; continue; } /* some were missed: look at everything */
    m[n] = 0;
    const char* alias = 0; bool add = !strncmp(m, "add@", 4) || !strncmp(m, "change@", 7) || !strncmp(m, "bind@", 5);
    for (char* s = m; s < m + n; s += strlen(s) + 1) if (!strncmp(s, "MODALIAS=", 9)) alias = s + 9;
    if (add && alias) load_alias(alias);
  }
}

/* The kernel itself asks for drivers by calling `modprobe -q -- NAME`. */
int modprobe_main(int argc, char** argv) {
  bool any = false;
  if (!read_lists()) return 1;
  for (int i = 1; i < argc; i++) {
    if (argv[i][0] == '-') continue;
    module_t* m = find(argv[i]);
    if (m) { load(m, 0); any = true; } else any = load_alias(argv[i]) || any;
  }
  return any ? 0 : 1;
}
