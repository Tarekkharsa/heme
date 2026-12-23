/* What the terminal body's link.c expects to find around it. */
#include "tie.h"
#include <fcntl.h>
#include <sys/random.h>
#include <unistd.h>

size_t slurp(const char* path, void* to, size_t cap) {
  int fd = open(path, O_RDONLY | O_CLOEXEC); size_t n = 0;
  if (fd < 0) return 0;
  for (ssize_t r; n < cap && (r = read(fd, (char*)to + n, cap - n)) > 0;) n += (size_t)r;
  close(fd);
  return n;
}
void fill_random(void* to, size_t n) { if (getrandom(to, n, 0) != (ssize_t)n) memset(to, 0, n); }
