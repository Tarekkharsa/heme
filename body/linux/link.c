/* The connection to the hub: plain TCP that never makes the picture wait. After `HEME1\n` every
   frame is a little-endian u32 length and that many bytes, both ways. */
#include "init.h"
#include <netdb.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <signal.h>
#include <sys/random.h>
#include <sys/socket.h>
#include <sys/wait.h>

enum { FRAME = 1 << 16, QUEUE = 1 << 20 };
typedef struct { socklen_t len; int family; struct sockaddr_storage at; } found_t;
static enum { IDLE, ASKING, OPENING, UP } state;
static int fd = -1; static pid_t asker;
static char target[300];
static uint64_t next_try, until, since; static unsigned tries;
static uint8_t in[FRAME + 4], queue[QUEUE]; static size_t in_len, out_len, out_at;

static void hang_up(void) {
  if (fd >= 0) close(fd);
  if (asker > 0) { kill(asker, SIGKILL); waitpid(asker, 0, 0); }
  fd = -1; asker = 0; state = IDLE; in_len = out_len = out_at = 0;
}
/* Half a second, doubling up to half a minute, spread so that a hub that comes back is not met by
   every device at once. */
static void lost(uint64_t now) {
  bool was = state == UP; uint32_t dice = 0; (void)!getrandom(&dice, sizeof dice, GRND_NONBLOCK);
  if (was && now - since > 10000) tries = 0;
  uint64_t wait = tries >= 6 ? 30000 : 500u << tries;
  if (tries < 6) tries++;
  hang_up(); next_try = now + wait / 2 + dice % (wait / 2 + 1);
  if (was) on_link(false);
}
void link_to(const char* to) {
  if (!strcmp(target, to)) return;
  bool was = state == UP;
  hang_up(); snprintf(target, sizeof target, "%s", to); next_try = 0; tries = 0;
  if (was) on_link(false);
}

/* Looking up a name can take seconds, so another process does it. */
static bool look_up(uint64_t now) {
  int p[2]; if (pipe2(p, O_CLOEXEC | O_NONBLOCK) < 0) return false;
  if ((asker = fork()) == 0) {
    char host[300]; found_t f = {0}; struct addrinfo want = {.ai_socktype = SOCK_STREAM}, *got = 0;
    signal(SIGTERM, SIG_DFL);
    snprintf(host, sizeof host, "%s", target);
    char* port = strrchr(host, ':'); if (!port) _exit(1);
    *port++ = 0; char* name = host;
    if (name[0] == '[' && port - name > 2 && port[-2] == ']') { port[-2] = 0; name++; }
    if (getaddrinfo(name, port, &want, &got) || !got) _exit(1);
    f.len = got->ai_addrlen; f.family = got->ai_family; memcpy(&f.at, got->ai_addr, got->ai_addrlen);
    (void)!write(p[1], &f, sizeof f); _exit(0);
  }
  close(p[1]);
  if (asker < 0) { asker = 0; close(p[0]); return false; }
  fd = p[0]; state = ASKING; until = now + 15000;
  return true;
}
static void found(uint64_t now) {
  found_t f; ssize_t n = read(fd, &f, sizeof f);
  if (n < 0 && (errno == EAGAIN || errno == EINTR)) return;
  hang_up();
  if (n != sizeof f) { say("HEME link: no address for %s", target); lost(now); return; }
  fd = socket(f.family, SOCK_STREAM | SOCK_NONBLOCK | SOCK_CLOEXEC, 0); state = OPENING; until = now + 10000;
  if (fd < 0 || (connect(fd, (struct sockaddr*)&f.at, f.len) < 0 && errno != EINPROGRESS)) { say("HEME link: %s: %s", target, strerror(errno)); lost(now); }
}

bool link_room(void) { return state == UP && out_len + FRAME + 4 <= QUEUE; }
void link_send(const void* frame, uint32_t len) {
  if (state != UP || !len || len > FRAME || out_len + len + 4 > QUEUE) return;
  uint8_t head[4] = {(uint8_t)len, (uint8_t)(len >> 8), (uint8_t)(len >> 16), 0};
  memcpy(queue + out_len, head, 4); memcpy(queue + out_len + 4, frame, len); out_len += len + 4;
}
int link_poll(struct pollfd* p) {
  if (fd < 0) return 0;
  *p = (struct pollfd){fd, (state == ASKING || state == UP ? POLLIN : 0) | (state == OPENING || out_at < out_len ? POLLOUT : 0), 0};
  return 1;
}
static bool push(void) {
  while (out_at < out_len) {
    ssize_t n = send(fd, queue + out_at, out_len - out_at, MSG_NOSIGNAL);
    if (n < 0) return errno == EAGAIN || errno == EINTR;
    out_at += n;
  }
  out_at = out_len = 0;
  return true;
}
void link_run(uint64_t now) {
  if (state == IDLE) {
    if (!target[0] || now < next_try) return;
    if (!has_address()) next_try = now + 1000; else if (!look_up(now)) lost(now);
    return;
  }
  if (state == ASKING) { found(now); if (state == ASKING && now > until) lost(now); return; }
  if (state == OPENING) {
    struct pollfd p = {fd, POLLOUT, 0}; int bad = 0, one = 1; socklen_t n = sizeof bad;
    if (poll(&p, 1, 0) <= 0) { if (now > until) lost(now); return; }
    if (getsockopt(fd, SOL_SOCKET, SO_ERROR, &bad, &n) < 0 || bad) { say("HEME link: %s: %s", target, strerror(bad)); lost(now); return; }
    setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &one, sizeof one); setsockopt(fd, SOL_SOCKET, SO_KEEPALIVE, &one, sizeof one);
    state = UP; since = now; memcpy(queue, "HEME1\n", 6); out_len = 6; out_at = 0;
    say("HEME link: connected to %s", target);
    on_link(true);
  }
  for (int rounds = 0; rounds < 32 && state == UP; rounds++) { /* a busy hub must not hold up the picture */
    ssize_t n = recv(fd, in + in_len, sizeof in - in_len, 0);
    if (n < 0 && (errno == EAGAIN || errno == EINTR)) break;
    if (n <= 0) { lost(now); return; }
    in_len += n;
    size_t at = 0;
    while (state == UP && in_len - at >= 4) {
      uint32_t len = in[at] | in[at + 1] << 8 | in[at + 2] << 16 | (uint32_t)in[at + 3] << 24;
      if (len > FRAME) { say("HEME link: a frame of %u bytes is too large", len); lost(now); return; }
      if (in_len - at - 4 < len) break;
      if (len) on_frame(in + at + 4, len);
      at += len + 4;
    }
    if (state != UP) return;
    memmove(in, in + at, in_len - at); in_len -= at;
  }
  if (state == UP && !push()) lost(now);
  /* What was sent makes room again. */
  if (state == UP && out_at) { memmove(queue, queue + out_at, out_len - out_at); out_len -= out_at; out_at = 0; }
}
