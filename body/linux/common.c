#include "init.h"
#include <arpa/inet.h>
#include <ctype.h>
#include <grp.h>
#include <ifaddrs.h>
#include <linux/kd.h>
#include <linux/netlink.h>
#include <net/if.h>
#include <signal.h>
#include <stdarg.h>
#include <sys/ioctl.h>
#include <sys/prctl.h>
#include <sys/socket.h>

options_t opt;

void say(const char* format, ...) {
  char line[400]; va_list a;
  if (!opt.system && !getenv("HEME_LOG")) return;
  va_start(a, format); int n = vsnprintf(line, sizeof line - 1, format, a); va_end(a);
  if (n < 0) return;
  if (n > (int)sizeof line - 2) n = sizeof line - 2;
  line[n++] = '\n';
  (void)!write(2, line, n); /* in one piece, since other processes write here too */
}
uint64_t now_ms(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return (uint64_t)t.tv_sec * 1000 + t.tv_nsec / 1000000; }
uint64_t unix_ms(void) { struct timespec t; clock_gettime(CLOCK_REALTIME, &t); return t.tv_sec < 0 ? 0 : (uint64_t)t.tv_sec * 1000 + t.tv_nsec / 1000000; }

bool clock_right(void) { return !shared->guessed && unix_ms() / 1000 >= BUILT; }

bool read_text(const char* path, char* out, size_t size) {
  int fd = open(path, O_RDONLY | O_CLOEXEC); size_t n = 0;
  out[0] = 0;
  if (fd < 0) return false;
  while (n < size - 1) { ssize_t r = read(fd, out + n, size - 1 - n); if (r <= 0) break; n += r; }
  close(fd); out[n] = 0;
  return true;
}
bool write_text(const char* path, const char* text) {
  int fd = open(path, O_WRONLY | O_CREAT | O_TRUNC | O_CLOEXEC, 0644);
  if (fd < 0) return false;
  ssize_t n = write(fd, text, strlen(text));
  return close(fd) == 0 && n == (ssize_t)strlen(text);
}
bool setting_file(const char* name, char* out, size_t size) {
  char path[700];
  for (int i = 0; i < 3; i++) if (opt.conf[i][0]) {
    snprintf(path, sizeof path, "%s/%s", opt.conf[i], name);
    if (read_text(path, out, size)) return true;
  }
  return false;
}
bool setting(const char* name, char* out, size_t size) {
  if (!setting_file(name, out, size)) return false;
  char* s = out;
  if (!memcmp(s, "\xEF\xBB\xBF", 3)) s += 3; /* Notepad's mark */
  while (isspace((unsigned char)*s)) s++;
  size_t n = strcspn(s, "\r\n");
  while (n && isspace((unsigned char)s[n - 1])) n--;
  memmove(out, s, n); out[n] = 0;
  return n > 0;
}
bool boot_option(const char* name, char* out, size_t size) {
  char line[4096]; size_t n = strlen(name);
  out[0] = 0;
  if (!read_text("/proc/cmdline", line, sizeof line)) return false;
  for (char* w = strtok(line, " \n"); w; w = strtok(0, " \n"))
    if (!strncmp(w, name, n) && (w[n] == 0 || w[n] == '=')) { snprintf(out, size, "%s", w[n] ? w + n + 1 : ""); return true; }
  return false;
}

/* `zone` holds hours east of UTC as +4, -03:30 or +5:45, or plain minutes as 240m. */
int64_t zone_minutes(void) {
  char t[64]; const char* s = t;
  if (!setting("zone", t, sizeof t)) return 0;
  if (!strncasecmp(s, "UTC", 3)) s += 3;
  bool west = *s == '-'; if (*s == '-' || *s == '+') s++;
  char* end; long a = strtol(s, &end, 10), v = a * 60;
  if (*end == ':') v += strtol(end + 1, 0, 10); else if (*end == 'm') v = a;
  if (v < 0 || v > 14 * 60) return 0;
  return west ? -v : v;
}

bool has_address(void) {
  struct ifaddrs *all, *a; bool found = false;
  if (getifaddrs(&all) < 0) return false;
  for (a = all; a; a = a->ifa_next) {
    if (!a->ifa_addr || a->ifa_flags & IFF_LOOPBACK || !(a->ifa_flags & IFF_UP)) continue;
    if (a->ifa_addr->sa_family == AF_INET) {
      uint32_t ip = ntohl(((struct sockaddr_in*)a->ifa_addr)->sin_addr.s_addr);
      if (ip && ip >> 16 != 0xA9FE) found = true; /* 169.254: nobody gave it one */
    } else if (a->ifa_addr->sa_family == AF_INET6 && !IN6_IS_ADDR_LINKLOCAL(&((struct sockaddr_in6*)a->ifa_addr)->sin6_addr)) found = true;
  }
  freeifaddrs(all);
  return found;
}

pid_t start(const char* const* argv, int* out, int* err, bool humble) {
  int p[2][2] = {{-1, -1}, {-1, -1}}; int* want[2] = {out, err};
  for (int i = 0; i < 2; i++) if (want[i] && pipe2(p[i], O_CLOEXEC) < 0) { if (i) { close(p[0][0]); close(p[0][1]); } return -1; }
  pid_t parent = getpid(), pid = fork();
  if (pid == 0) {
    int null = open("/dev/null", O_RDWR | O_CLOEXEC); sigset_t none;
    dup2(null, 0);
    for (int i = 0; i < 2; i++) if (want[i]) dup2(p[i][1], i + 1); else if (!opt.system) dup2(null, i + 1);
    setsid();
    sigemptyset(&none); sigprocmask(SIG_SETMASK, &none, 0); signal(SIGPIPE, SIG_DFL);
    prctl(PR_SET_PDEATHSIG, SIGTERM); if (getppid() != parent) _exit(127);
    if (humble) { /* it reads what strangers send, so it gets no rights to lose */
      prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0);
      if (geteuid() == 0 && (setgroups(0, 0) < 0 || setgid(65534) < 0 || setuid(65534) < 0)) _exit(127);
    }
    execvp(argv[0], (char* const*)argv);
    _exit(127);
  }
  for (int i = 0; i < 2; i++) if (want[i]) {
    close(p[i][1]);
    if (pid < 0) close(p[i][0]); else { fcntl(p[i][0], F_SETFL, O_NONBLOCK); *want[i] = p[i][0]; }
  }
  return pid;
}

int uevents(void) {
  int fd = socket(AF_NETLINK, SOCK_DGRAM | SOCK_CLOEXEC | SOCK_NONBLOCK, NETLINK_KOBJECT_UEVENT), big = 8 << 20;
  struct sockaddr_nl a = {.nl_family = AF_NETLINK, .nl_groups = 1};
  if (fd < 0) return -1;
  if (setsockopt(fd, SOL_SOCKET, SO_RCVBUFFORCE, &big, sizeof big) < 0) setsockopt(fd, SOL_SOCKET, SO_RCVBUF, &big, sizeof big);
  if (bind(fd, (struct sockaddr*)&a, sizeof a) < 0) { close(fd); return -1; }
  return fd;
}

/* While Heme draws, the text console neither draws nor takes the keys. */
void console_mode(bool graphics) {
  static int keys = -1;
  int fd = opt.system ? open("/dev/tty0", O_RDWR | O_NOCTTY | O_CLOEXEC) : dup(0), was;
  if (fd < 0) return;
  if (graphics) {
    if (keys < 0 && ioctl(fd, KDGKBMODE, &was) == 0 && was != K_OFF) keys = was;
    ioctl(fd, KDSKBMODE, K_OFF); ioctl(fd, KDSETMODE, KD_GRAPHICS);
  } else {
    ioctl(fd, KDSETMODE, KD_TEXT); ioctl(fd, KDSKBMODE, keys < 0 ? K_UNICODE : keys);
    (void)!write(fd, "\033[0m\033[2J\033[H", 11);
  }
  close(fd);
}
