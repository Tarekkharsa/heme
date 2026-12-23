/* Web requests, each by a curl of its own with no shell between and, as root, no rights left. */
#include "init.h"
#include <signal.h>
#include <sys/wait.h>

enum { JOBS = 4, BODY = 256 << 10, SECONDS = 15 };
static struct { pid_t pid; int out, err; uint32_t id; uint64_t until; size_t len, why_len; char text[BODY + 64], why[300]; } jobs[JOBS];

bool web_ready(void) { for (int i = 0; i < JOBS; i++) if (!jobs[i].pid) return true; return false; }
static void refuse(uint32_t id, const char* why) { on_answer(id, 0, why, (uint32_t)strlen(why)); }
static bool web_address(const char* u) {
  size_t n = !strncasecmp(u, "https://", 8) ? 8 : !strncasecmp(u, "http://", 7) ? 7 : 0;
  if (!n || !u[n]) return false;
  for (; *u; u++) if ((unsigned char)*u <= 32 || *u == 127) return false;
  return true;
}
void web_ask(uint32_t id, const char* from, uint32_t len, uint64_t now) {
  char url[8192]; int i = 0;
  while (i < JOBS && jobs[i].pid) i++;
  if (i == JOBS) { refuse(id, "Too many web requests at once."); return; }
  if (len >= sizeof url) { refuse(id, "The address is too long."); return; }
  memcpy(url, from, len); url[len] = 0;
  if (strlen(url) != len || !web_address(url)) { refuse(id, "That is not a web address."); return; }
  if (!has_address()) { refuse(id, "This device has no network."); return; }
  const char* const argv[] = {"curl", "-q", "-g", "-sS", "--max-time", "15", "--proto", "=http,https", "--max-redirs", "0", "-w", "\n%{http_code}", "--", url, 0};
  jobs[i].len = jobs[i].why_len = 0; jobs[i].id = id; jobs[i].until = now + (SECONDS + 1) * 1000;
  pid_t pid = start(argv, &jobs[i].out, &jobs[i].err, true);
  if (pid < 0) refuse(id, "The web request could not be started."); else jobs[i].pid = pid;
}
int web_poll(struct pollfd* p, int room) {
  int n = 0;
  for (int i = 0; i < JOBS; i++) if (jobs[i].pid) {
    if (jobs[i].out >= 0 && n < room) p[n++] = (struct pollfd){jobs[i].out, POLLIN, 0};
    if (jobs[i].err >= 0 && n < room) p[n++] = (struct pollfd){jobs[i].err, POLLIN, 0};
  }
  return n;
}
static void drain(int* fd, char* to, size_t* len, size_t room) {
  char spare[4096];
  while (*fd >= 0) {
    bool full = *len >= room; ssize_t n = full ? read(*fd, spare, sizeof spare) : read(*fd, to + *len, room - *len);
    if (n > 0) { if (full) return; *len += n; continue; }
    if (n < 0 && errno == EINTR) continue;
    if (n < 0 && errno == EAGAIN) return;
    close(*fd); *fd = -1;
  }
}
static void answer(int i) {
  char* text = jobs[i].text; char* why = jobs[i].why; size_t line = jobs[i].len; int status = 0, code;
  uint32_t id = jobs[i].id; bool big = jobs[i].len > BODY + 4, slow = jobs[i].out >= 0 || jobs[i].err >= 0;
  if (jobs[i].out >= 0) close(jobs[i].out);
  if (jobs[i].err >= 0) close(jobs[i].err);
  if (big || slow) kill(-jobs[i].pid, SIGKILL);
  waitpid(jobs[i].pid, &status, 0); jobs[i].pid = 0;
  why[jobs[i].why_len] = 0; text[jobs[i].len] = 0;
  code = WIFEXITED(status) ? WEXITSTATUS(status) : 128;
  if (big) { refuse(id, "The answer is larger than 256 KB."); return; }
  if (slow || code == 28) { refuse(id, "No answer within 15 seconds."); return; }
  if (code == 127) { refuse(id, "This device has no way to the web: curl was not found."); return; }
  while (line && text[line - 1] != '\n') line--;
  uint32_t http = line ? (uint32_t)atoi(text + line) : 0;
  if (code || !http) {
    why[strcspn(why, "\n")] = 0;
    char* end = !strncmp(why, "curl: (", 7) ? strchr(why, ')') : 0; if (end) why = end + 1 + (end[1] == ' ');
    refuse(id, *why ? why : "The web request failed."); return;
  }
  if (http >= 300 && http < 400 && http != 304) { refuse(id, "The address sends readers on to another one, and that is not followed."); return; }
  on_answer(id, http, text, (uint32_t)line - 1);
}
void web_run(uint64_t now) {
  for (int i = 0; i < JOBS; i++) if (jobs[i].pid) {
    drain(&jobs[i].out, jobs[i].text, &jobs[i].len, BODY + 63);
    drain(&jobs[i].err, jobs[i].why, &jobs[i].why_len, sizeof jobs[i].why - 1);
    if ((jobs[i].out < 0 && jobs[i].err < 0) || jobs[i].len > BODY + 4 || now > jobs[i].until) answer(i);
  }
}
