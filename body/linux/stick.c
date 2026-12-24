/* A USB stick as a shelf, on a computer that is only Heme: found when it is put in, mounted to be
   read and for nothing else, asked about by the kernel in the questions of docs/BRING.md, and let
   go when told. Its names and what is in its files are anybody's. */
#include "init.h"
#include <dirent.h>
#include <string.h>
#include <strings.h>
#include <sys/mount.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <linux/openat2.h>

#define STICK RUN "/stick"
#define MOST_LISTED 4000
#define MOST_ANSWER 150000
#define MOST_SUMMED (8u << 20)
static char disk[40], left[40], bad[40]; static int root = -1, tries; static bool in, fresh = true; static uint64_t looked;

/* A disk that came by USB and that Heme doesn't run from: it may itself have been started from a stick. */
static bool usable(const char* name) {
  char path[300], real[600], text[8192]; size_t n;
  if (strncmp(name, "sd", 2) || strlen(name) > 16 || !strcmp(name, left)) return false;
  snprintf(path, sizeof path, "/sys/block/%s", name);
  ssize_t r = readlink(path, real, sizeof real - 1); if (r <= 0) return false;
  real[r] = 0; if (!strstr(real, "/usb")) return false;
  snprintf(path, sizeof path, "/sys/block/%s/size", name);
  if (!read_text(path, text, 32) || atoll(text) <= 0 || !read_text("/proc/mounts", text, sizeof text)) return false;
  n = (size_t)snprintf(path, sizeof path, "/dev/%s", name);
  for (const char* l = text; l; l = strchr(l, '\n'), l = l ? l + 1 : 0) if (!strncmp(l, path, n)) return false;
  return true;
}

/* Only the two kinds every stick has, which know no links, devices or rights. Nothing on it can
   be run, and nothing is written, so pulling it out can't hurt it. */
static bool mount_one(const char* name) {
  static const char* const kinds[2][2] = {{"vfat", "utf8,umask=077"}, {"exfat", "iocharset=utf8,umask=077"}};
  char dev[300]; snprintf(dev, sizeof dev, "/dev/%s", name);
  for (int i = 0; i < 2; i++) if (mount(dev, STICK, kinds[i][0], MS_RDONLY | MS_NOSUID | MS_NODEV | MS_NOEXEC | MS_NOATIME, kinds[i][1]) == 0) return true;
  return false;
}

static void let_go(void) {
  if (root >= 0) close(root);
  root = -1;
  if (in && umount2(STICK, 0) != 0) umount2(STICK, MNT_DETACH);
  in = false;
}

static void look(void) {
  DIR* d = opendir("/sys/block"); struct dirent* e; char sys[300];
  if (!d) return;
  while (!in && (e = readdir(d))) {
    if (!usable(e->d_name) || (!strcmp(bad, e->d_name) && !tries)) continue;
    size_t n = strlen(e->d_name); mkdir(STICK, 0700);
    snprintf(sys, sizeof sys, "/sys/block/%s", e->d_name);
    DIR* p = opendir(sys); struct dirent* q;
    while (p && !in && (q = readdir(p))) if (!strncmp(q->d_name, e->d_name, n) && strlen(q->d_name) < 30) in = mount_one(q->d_name);
    if (p) closedir(p);
    if (!in) in = mount_one(e->d_name);
    if (in && (root = open(STICK, O_RDONLY | O_DIRECTORY | O_CLOEXEC)) < 0) let_go();
    if (in) { snprintf(disk, sizeof disk, "%s", e->d_name); bad[0] = 0; say("HEME stick: in"); on_machine("stick in\n"); }
    /* Its parts show up a moment after the disk does, so it gets a few tries before it is called unreadable. */
    else if (strcmp(bad, e->d_name)) { snprintf(bad, sizeof bad, "%s", e->d_name); tries = 1; }
    else if (tries > 0 && ++tries == 4) { tries = 0; say("HEME stick: it can't be read"); on_machine("stick unreadable\n"); }
  }
  closedir(d);
}

void stick_fresh(void) { fresh = true; }

void stick_run(uint64_t now) {
  char path[300];
  if (!opt.system) return;
  if (fresh) { fresh = false; if (in) on_machine("stick here\n"); }
  if (looked && now - looked < 1500) return;
  looked = now;
  if (left[0]) { snprintf(path, sizeof path, "/sys/block/%s", left); if (access(path, F_OK) != 0) left[0] = 0; }
  if (bad[0]) { snprintf(path, sizeof path, "/sys/block/%s", bad); if (access(path, F_OK) != 0) bad[0] = 0; }
  if (in) {
    snprintf(path, sizeof path, "/sys/block/%s", disk);
    if (access(path, F_OK) != 0) { let_go(); say("HEME stick: out"); on_machine("stick out\n"); }
  } else look();
}

/* What is said back, as it grows. */
typedef struct { char* s; size_t n, cap; bool failed; } text_t;
static void put(text_t* t, const char* s, size_t n) {
  if (t->failed) return;
  if (t->n + n + 1 > t->cap) {
    size_t cap = (t->n + n + 1) * 2; char* s2 = realloc(t->s, cap);
    if (!s2) { t->failed = true; return; }
    t->s = s2; t->cap = cap;
  }
  memcpy(t->s + t->n, s, n); t->n += n; t->s[t->n] = 0;
}
static void word(text_t* t, const char* s) { put(t, s, strlen(s)); }
static void number(text_t* t, uint64_t v) { char b[24]; snprintf(b, sizeof b, "%llu", (unsigned long long)v); word(t, b); }
static void quoted(text_t* t, const char* s) {
  word(t, "\"");
  for (; *s; s++) {
    if (*s == '"' || *s == '\\') { put(t, "\\", 1); put(t, s, 1); }
    else if ((unsigned char)*s < 32) { char b[8]; snprintf(b, sizeof b, "\\u%04x", (unsigned)*s); word(t, b); }
    else put(t, s, 1);
  }
  word(t, "\"");
}

/* A name that can be shown: whole characters, none that can't be seen, not hidden. */
static bool plain(const char* s) {
  size_t n = strlen(s); const unsigned char* u = (const unsigned char*)s;
  if (!n || n > 255 || s[0] == '.') return false;
  for (size_t i = 0; i < n;) {
    int more = u[i] < 0x80 ? 0 : (u[i] & 0xE0) == 0xC0 ? 1 : (u[i] & 0xF0) == 0xE0 ? 2 : (u[i] & 0xF8) == 0xF0 ? 3 : -1;
    if (more < 0 || u[i] < 32 || u[i] == 127 || u[i] == '/' || u[i] == '\\' || i + (size_t)more >= n + (more ? 0 : 1)) return false;
    for (int k = 1; k <= more; k++) if ((u[i + (size_t)k] & 0xC0) != 0x80) return false;
    i += (size_t)more + 1;
  }
  return true;
}

/* A path as the kernel asks for it: names with / between them, each one showable, none going up. */
static bool path_fits(const char* path) {
  char part[256]; size_t n = 0;
  if (strlen(path) > 1000) return false;
  for (const char* p = path;; p++) {
    if (*p && *p != '/') { if (n + 1 >= sizeof part) return false; part[n++] = *p; continue; }
    part[n] = 0;
    if ((n || *p || p != path) && !plain(part)) return false;
    if (!*p) return true;
    n = 0;
  }
}

/* Opens below the stick's own folder and nowhere else, whatever the stick holds. */
static int open_in(const char* path, int flags) {
  struct open_how how = {.flags = (uint64_t)(flags | O_CLOEXEC | O_NOFOLLOW), .resolve = RESOLVE_BENEATH | RESOLVE_NO_SYMLINKS | RESOLVE_NO_XDEV | RESOLVE_NO_MAGICLINKS};
  if (root < 0 || !path_fits(path)) return -1;
  return (int)syscall(SYS_openat2, root, *path ? path : ".", &how, sizeof how);
}

static void why(text_t* t, const char* code) { t->n = 0; word(t, "{\"why\":\""); word(t, code); word(t, "\"}"); }

typedef struct { char name[256]; bool dir; uint64_t size, at; } entry_t;
static int in_order(const void* a, const void* b) {
  const entry_t* x = a; const entry_t* y = b; int c = strcasecmp(x->name, y->name);
  return x->dir != y->dir ? (int)y->dir - (int)x->dir : c ? c : strcmp(x->name, y->name);
}

static bool list(text_t* t, const char* path, uint64_t from) {
  int fd = open_in(path, O_RDONLY | O_DIRECTORY); DIR* d = fd >= 0 ? fdopendir(fd) : 0; struct dirent* e; struct stat st, own;
  entry_t* all = 0; size_t n = 0, cap = 0, hidden = 0, at; bool cut = false;
  if (!d || fstat(fd, &own) != 0) { if (d) closedir(d); else if (fd >= 0) close(fd); return false; }
  while ((e = readdir(d))) {
    if (!strcmp(e->d_name, ".") || !strcmp(e->d_name, "..")) continue;
    if (!plain(e->d_name) || fstatat(fd, e->d_name, &st, AT_SYMLINK_NOFOLLOW) != 0 || !(S_ISREG(st.st_mode) || S_ISDIR(st.st_mode))) { hidden++; continue; }
    if (n >= MOST_LISTED) { cut = true; continue; }
    if (n == cap) { size_t more = cap ? cap * 2 : 64; entry_t* a2 = realloc(all, more * sizeof *all); if (!a2) { cut = true; continue; } all = a2; cap = more; }
    snprintf(all[n].name, sizeof all[n].name, "%s", e->d_name);
    all[n].dir = S_ISDIR(st.st_mode); all[n].size = all[n].dir ? 0 : (uint64_t)st.st_size; all[n].at = st.st_mtime > 0 ? (uint64_t)st.st_mtime : 0; n++;
  }
  closedir(d);
  if (n) qsort(all, n, sizeof *all, in_order);
  text_t items = {0};
  for (at = from; at < n && at < from + 400 && items.n < MOST_ANSWER; at++) {
    word(&items, at > from ? ",{\"name\":" : "{\"name\":"); quoted(&items, all[at].name);
    word(&items, all[at].dir ? ",\"dir\":true,\"size\":" : ",\"dir\":false,\"size\":"); number(&items, all[at].size); word(&items, ",\"at\":"); number(&items, all[at].at); word(&items, "}");
  }
  word(t, "{\"path\":"); quoted(t, path); word(t, ",\"from\":"); number(t, from); word(t, ",\"next\":"); number(t, at < n ? at : 0);
  word(t, ",\"total\":"); number(t, n); word(t, ",\"hidden\":"); number(t, hidden); word(t, cut ? ",\"cut\":true" : ",\"cut\":false");
  word(t, ",\"stamp\":\""); number(t, (uint64_t)own.st_mtime); word(t, "-"); number(t, n); word(t, "\",\"items\":[");
  if (items.s) put(t, items.s, items.n);
  word(t, "]}"); t->failed = t->failed || items.failed;
  free(items.s); free(all);
  return true;
}

static void base64(text_t* t, const uint8_t* raw, size_t n) {
  static const char set[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  for (size_t i = 0; i < n; i += 3) {
    uint32_t v = (uint32_t)raw[i] << 16 | (i + 1 < n ? (uint32_t)raw[i + 1] << 8 : 0) | (i + 2 < n ? raw[i + 2] : 0);
    char four[4] = {set[v >> 18], set[v >> 12 & 63], i + 1 < n ? set[v >> 6 & 63] : '=', i + 2 < n ? set[v & 63] : '='};
    put(t, four, 4);
  }
}

static bool piece(text_t* t, const char* path, uint64_t at, uint64_t n) {
  int fd = *path ? open_in(path, O_RDONLY | O_NONBLOCK) : -1; struct stat st; bool ok = false;
  if (fd < 0) return false;
  if (n > 131072) n = 131072;
  if (fstat(fd, &st) == 0 && S_ISREG(st.st_mode) && at <= (uint64_t)st.st_size) {
    uint64_t size = (uint64_t)st.st_size, want = size - at < n ? size - at : n, got = 0; uint8_t* raw = malloc(want + 1);
    while (raw && got < want) { ssize_t r = pread(fd, raw + got, want - got, (off_t)(at + got)); if (r <= 0) break; got += (uint64_t)r; }
    /* The last piece says what the whole file adds up to, so that the kernel knows the pieces belong together. */
    char sum[65] = ""; bool last = at + want >= size;
    if (raw && got == want && last && size <= MOST_SUMMED) {
      uint8_t* whole = malloc(size + 1); uint8_t hash[32]; uint64_t have = 0;
      while (whole && have < size) { ssize_t r = pread(fd, whole + have, size - have, (off_t)have); if (r <= 0) break; have += (uint64_t)r; }
      if (whole && have == size && on_hash(whole, size, hash)) for (int i = 0; i < 32; i++) snprintf(sum + i * 2, 3, "%02x", hash[i]);
      free(whole);
      if (!sum[0]) got = want + 1;
    }
    if (raw && got == want) {
      word(t, "{\"path\":"); quoted(t, path); word(t, ",\"at\":"); number(t, at); word(t, ",\"n\":"); number(t, n); word(t, ",\"size\":"); number(t, size);
      word(t, last ? ",\"last\":true" : ",\"last\":false");
      if (sum[0]) { word(t, ",\"sum\":\""); word(t, sum); word(t, "\""); }
      word(t, ",\"stamp\":\""); number(t, (uint64_t)st.st_mtime); word(t, "-"); number(t, size); word(t, "\",\"data\":\""); base64(t, raw, want); word(t, "\"}");
      ok = true;
    }
    free(raw);
  }
  close(fd);
  return ok;
}

/* One string of a question the kernel wrote. A quote inside a string is written \", so the key can't be found in one. */
static bool field(const char* q, const char* name, char* out, size_t size) {
  char key[32]; snprintf(key, sizeof key, "\"%s\":\"", name);
  const char* p = strstr(q, key); size_t n = 0;
  if (!p) return false;
  for (p += strlen(key); *p && *p != '"'; p++) {
    char c = *p;
    if (c == '\\') {
      c = *++p;
      if (c == 'u' && p[1] == '0' && p[2] == '0' && p[3] && p[4]) { char hex[3] = {p[3], p[4], 0}; long v = strtol(hex, 0, 16); if (v >= 128) return false; c = (char)v; p += 4; }
      else if (c != '"' && c != '\\' && c != '/') return false;
    }
    if (!c || n + 1 >= size) return false;
    out[n++] = c;
  }
  out[n] = 0;
  return *p == '"';
}
static uint64_t count(const char* q, const char* name) {
  char key[32]; snprintf(key, sizeof key, "\"%s\":", name);
  const char* p = strstr(q, key);
  return p ? strtoull(p + strlen(key), 0, 10) : 0;
}

/* `stick ask ID`, a new line, the question; or `stick out`. True when the order was for this. */
bool stick_order(const char* text) {
  if (strncmp(text, "stick ", 6)) return false;
  if (!strcmp(text, "stick out")) {
    if (in) { snprintf(left, sizeof left, "%s", disk); let_go(); say("HEME stick: let go"); }
    on_machine("stick safe\n");
    return true;
  }
  const char* q = strchr(text, '\n'); char what[16], path[1024]; text_t t = {0}; char head[64];
  if (strncmp(text, "stick ask ", 10) || !q) return true;
  unsigned long id = strtoul(text + 10, 0, 10);
  bool good = in && field(q, "do", what, sizeof what);
  if (!good) why(&t, "gone");
  else if (!strcmp(what, "picture") || !strcmp(what, "find")) { good = false; why(&t, what); }
  else if (!field(q, "path", path, sizeof path)) { good = false; why(&t, "gone"); }
  else if (!strcmp(what, "list")) { good = list(&t, path, count(q, "from")); if (!good) why(&t, "gone"); }
  else if (!strcmp(what, "read")) { good = piece(&t, path, count(q, "at"), count(q, "n")); if (!good) why(&t, "gone"); }
  else { good = false; why(&t, "gone"); }
  if (t.failed || !t.s) { free(t.s); t = (text_t){0}; good = false; why(&t, "gone"); }
  if (t.s) {
    size_t n = (size_t)snprintf(head, sizeof head, "stick answer %lu %d\n", id, good ? 1 : 2); char* all = malloc(n + t.n + 1);
    if (all) { memcpy(all, head, n); memcpy(all + n, t.s, t.n + 1); on_machine(all); free(all); }
  }
  free(t.s);
  return true;
}
