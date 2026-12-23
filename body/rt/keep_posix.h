/* keep.h's disk for a body with a C library: the session and the Linux program. */
#ifndef HEME_KEEP_POSIX_H
#define HEME_KEEP_POSIX_H
#include "keep.h"
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>
#include <sys/random.h>
#include <unistd.h>

static size_t keep_read(const char* path, void* to, size_t cap) {
  int fd = open(path, O_RDONLY | O_CLOEXEC); size_t n = 0;
  if (fd < 0) return errno == ENOENT ? 0 : KEEP_CANT; /* only "there is none" is no ledger */
  while (n < cap) { ssize_t r = read(fd, (char*)to + n, cap - n); if (r < 0 && errno == EINTR) continue; if (r < 0) { n = KEEP_CANT; break; } if (!r) break; n += (size_t)r; }
  close(fd);
  return n;
}
static bool keep_put(const char* path, const void* b, size_t len) {
  char part[700], dir[700]; snprintf(part, sizeof part, "%s.new", path);
  int fd = open(part, O_WRONLY | O_CREAT | O_TRUNC | O_CLOEXEC, 0600);
  if (fd < 0) return false;
  for (size_t at = 0; at < len;) { ssize_t r = write(fd, (const char*)b + at, len - at); if (r < 0 && errno == EINTR) continue; if (r <= 0) { close(fd); return false; } at += (size_t)r; }
  bool good = !fsync(fd); good = !close(fd) && good;
  if (!good || rename(part, path)) return false;
  snprintf(dir, sizeof dir, "%s", path); char* end = strrchr(dir, '/'); /* the folder too, so that the new name is kept */
  if (end) end[end == dir] = 0; else snprintf(dir, sizeof dir, ".");
  if ((fd = open(dir, O_RDONLY | O_DIRECTORY | O_CLOEXEC)) >= 0) { fsync(fd); close(fd); }
  return true;
}
static bool keep_random(void* to, size_t n) { return getrandom(to, n, 0) == (ssize_t)n; }
static void keep_posix(keep_t* d, const char* ledger) {
  keep_init(d, ledger); d->read = keep_read; d->put = keep_put; d->random = keep_random;
  d->room_cap = LEDGER_MAX + SEAL_MORE; d->room = malloc(d->room_cap);
}
/* Never deleted: with the key that fits, or the old one back, it opens again. The key goes along only with a ledger it doesn't open; a damaged one leaves it to the new one. */
static bool keep_set_aside(keep_t* d, const char* why, bool with_key, char* to, size_t size) {
  char key_to[720]; snprintf(to, size, "%s%s%lld", d->ledger, why, (long long)time(0));
  if (rename(d->ledger, to)) return false;
  if (with_key) { snprintf(key_to, sizeof key_to, "%s.key", to); rename(d->key_path, key_to); }
  return true;
}
#endif
