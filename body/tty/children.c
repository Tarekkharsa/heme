/* Child processes: the model, and web requests through curl. Nothing here waits for a child. */
#include "sys.h"

/* A child in its own session, so it can't touch this terminal and dies as a whole. Each of the
   three is the end for this side; a null one is /dev/null. */
static long spawn(const char* path, const char** argv, int* in, int* out, int* err) {
  int p[3][2] = {{-1, -1}, {-1, -1}, {-1, -1}}; int* end[3] = {in, out, err}; bool good = true;
  for (int i = 0; i < 3; i++) if (end[i] && SYS(pipe2, p[i], O_CLOEXEC_, 0, 0) < 0) good = false;
  long pid = good ? sys6(S_clone, 17, 0, 0, 0, 0, 0) : -1;
  if (pid == 0) {
    long null = SYS(openat, CWD, "/dev/null", 2, 0);
    for (int i = 0; i < 3; i++) SYS(dup3, end[i] ? p[i][i != 0] : null, i, 0, 0);
    if (null > 2) SYS(close, null, 0, 0, 0);
    SYS(setsid, 0, 0, 0, 0);
    SYS(prctl, 1, SIGTERM_, 0, 0); /* if this program is killed, the child ends too */
    on_signal(SIGPIPE_, 0);
    SYS(execve, path, argv, env, 0); SYS(exit, 127, 0, 0, 0);
  }
  for (int i = 0; i < 3; i++) if (end[i]) {
    int mine = p[i][i == 0], other = p[i][i != 0];
    if (other >= 0) SYS(close, other, 0, 0, 0);
    if (pid < 0) { if (mine >= 0) SYS(close, mine, 0, 0, 0); *end[i] = -1; }
    else { SYS(fcntl, mine, 4, O_NONBLOCK_, 0); *end[i] = mine; }
  }
  return pid < 0 ? 0 : pid;
}
static void shut(int* fd) { if (*fd >= 0) SYS(close, *fd, 0, 0, 0); *fd = -1; }
static void slay(long pid, int sig) { if (pid) SYS(kill, -pid, sig, 0, 0); } /* the whole session */

/* The model: any command that reads a prompt and writes a reply. */
const char* model_command;
enum { TEXT = 1 << 18 };
static int to = -1, from = -1; static long model, fading; static uint64_t fade_at;
static char ask_text[TEXT], reply_text[TEXT]; static size_t ask_len, ask_at, reply_len;

void model_start(uint32_t len) {
  if (from >= 0) return;
  ask_len = len < TEXT ? len : TEXT; ask_at = reply_len = 0;
  memcpy(ask_text, kernel_at(&K, K.buf), ask_len);
  const char* argv[] = {"sh", "-c", model_command, 0};
  model = spawn("/bin/sh", argv, &to, &from, 0);
  static const char sorry[] = "SAY The model command didn't start.\nDONE";
  if (!model) ok(kernel_reply(&K, sorry, sizeof sorry - 1));
}
static void model_end(uint64_t now) {
  shut(&to); shut(&from);
  if (fading) slay(fading, SIGKILL_);
  fading = model; fade_at = now + 2000; model = 0;
  slay(fading, SIGTERM_);
}
static void model_pump(uint64_t now) {
  if (from < 0) return;
  if (to >= 0) {
    long r = SYS(write, to, ask_text + ask_at, ask_len - ask_at, 0);
    if (r > 0) ask_at += r;
    if (ask_at >= ask_len || (r < 0 && r != AGAIN)) shut(&to);
  }
  for (;;) {
    long r = reply_len < TEXT ? SYS(read, from, reply_text + reply_len, TEXT - reply_len, 0) : 0;
    if (r > 0) { reply_len += r; continue; }
    if (r == AGAIN) return;
    break;
  }
  model_end(now);
  ok(kernel_reply(&K, reply_text, (uint32_t)reply_len));
}

/* The web. The program is started directly with the address as one argument, never through a
   shell: an address is foreign text. */
enum { JOBS = 4, BODY = 1 << 18, TAIL = 64, SECONDS = 15 };
static char net_path[600];
static struct { long pid; int out, err; uint32_t id, len, why_len; bool ended; int status; uint64_t until; char text[BODY + TAIL], why[256], url[8192]; } jobs[JOBS];

bool net_find(const char* command) {
  size_t n = str_len(command); const char* dirs = getvar("PATH");
  for (const char* c = command; *c; c++) if (*c == '/') { /* a path, not a name */
    if (n >= sizeof net_path || SYS(faccessat, CWD, command, 1, 0) < 0) return false;
    put_str(net_path, command); return true;
  }
  if (!dirs) dirs = "/usr/bin:/bin";
  while (n && *dirs) {
    size_t d = 0; while (dirs[d] && dirs[d] != ':') d++;
    if (d && d + n + 2 < sizeof net_path) {
      memcpy(net_path, dirs, d); net_path[d] = '/'; put_str(net_path + d + 1, command);
      if (SYS(faccessat, CWD, net_path, 1, 0) >= 0) return true;
    }
    dirs += d + (dirs[d] == ':');
  }
  net_path[0] = 0; return false;
}

static bool web_address(const char* u) {
  static const char want[] = "https://"; size_t i = 0, j = 0;
  for (; want[j]; j++) { if ((u[i] | 32) == want[j] || u[i] == want[j]) i++; else if (want[j] != 's') return false; }
  for (const char* c = u; *c; c++) if ((uint8_t)*c <= 32 || *c == 127) return false;
  return u[i] != 0;
}
static bool net_fail(uint32_t id, const char* why) { return ok(kernel_net_in(&K, id, 0, why, (uint32_t)str_len(why))); }

/* Starts what waits, as far as there is room. The rest stays in the kernel, which asks again. */
void net_take(uint64_t now) {
  for (int i = 0; i < JOBS; i++) {
    if (jobs[i].pid) continue;
    uint32_t len = 0, at = 0, id = 0;
    if (!ok(kernel_net_out(&K, &len)) || !len) return;
    const char* s = (const char*)kernel_at(&K, K.buf);
    while (at < len && s[at] >= '0' && s[at] <= '9') id = id * 10 + s[at++] - '0';
    if (at < len && s[at] == '\n') at++;
    const char* why = 0;
    if (!net_path[0]) why = "This device has no way to the web: curl was not found, or --no-net was given.";
    else if (len - at >= sizeof jobs[i].url) why = "The address is too long.";
    else { memcpy(jobs[i].url, s + at, len - at); jobs[i].url[len - at] = 0; if (!web_address(jobs[i].url)) why = "That is not a web address."; }
    if (!why) {
      const char* argv[] = {net_path, "-q", "-g", "-sS", "--max-time", "15", "--max-filesize", "262144", "--proto", "=http,https", "--proto-redir", "=https", "--max-redirs", "0", "-w", "\n%{http_code}", "--", jobs[i].url, 0};
      jobs[i].pid = spawn(net_path, argv, 0, &jobs[i].out, &jobs[i].err);
      if (!jobs[i].pid) why = "The web request could not be started.";
    }
    if (why) { if (!net_fail(id, why)) return; i--; continue; }
    jobs[i].id = id; jobs[i].len = jobs[i].why_len = 0; jobs[i].ended = false; jobs[i].until = now + (SECONDS + 1) * 1000;
  }
}
static void job_end(int i) { slay(jobs[i].pid, SIGKILL_); shut(&jobs[i].out); shut(&jobs[i].err); jobs[i].pid = 0; }

static void job_answer(int i) {
  uint32_t len = jobs[i].len, status = 0; char* text = jobs[i].text; char* why = jobs[i].why;
  int code = jobs[i].status >> 8 & 255, killed = jobs[i].status & 127;
  job_end(i);
  uint32_t line = len; while (line && text[line - 1] != '\n') line--;
  if (line) for (uint32_t c = line; c < len && text[c] >= '0' && text[c] <= '9' && c < line + 3; c++) status = status * 10 + text[c] - '0';
  if (code == 63) { net_fail(jobs[i].id, "The answer is larger than 256 KB."); return; }
  if (code == 28) { net_fail(jobs[i].id, "No answer within 15 seconds."); return; }
  if (code || killed || !line || !status) {
    why[jobs[i].why_len] = 0;
    for (char* c = why; *c; c++) if (*c == '\n') { *c = 0; break; }
    if (!memcmp(why, "curl: (", 7)) { char* c = why; while (*c && *c != ')') c++; if (c[0] && c[1]) why = c + 2; }
    if (!*why) put_str(put_num(put_str(why, "The web request failed with code "), code ? code : killed), ".");
    net_fail(jobs[i].id, why); return;
  }
  if (status >= 300 && status < 400 && status != 304) { net_fail(jobs[i].id, "The address sends readers on to another one, and that is not followed."); return; }
  ok(kernel_net_in(&K, jobs[i].id, status, text, line - 1));
}
static void job_pump(int i, uint64_t now) {
  bool ended = jobs[i].ended; /* asked first: then nothing it wrote can be missed */
  bool big = false;
  while (jobs[i].out >= 0) {
    long r = SYS(read, jobs[i].out, jobs[i].text + jobs[i].len, BODY + TAIL - jobs[i].len, 0);
    if (r > 0) { jobs[i].len += r; if (jobs[i].len > BODY + 8) { big = true; break; } }
    else if (r == AGAIN) break;
    else if (r != INTR) shut(&jobs[i].out);
  }
  while (jobs[i].err >= 0) {
    char spare[512]; uint32_t room = sizeof jobs[i].why - 1 - jobs[i].why_len;
    long r = room ? SYS(read, jobs[i].err, jobs[i].why + jobs[i].why_len, room, 0) : SYS(read, jobs[i].err, spare, sizeof spare, 0);
    if (r > 0) { if (!room) break; jobs[i].why_len += r; }
    else if (r == AGAIN) break;
    else if (r != INTR) shut(&jobs[i].err);
  }
  if (big) { job_end(i); net_fail(jobs[i].id, "The answer is larger than 256 KB."); }
  else if (ended) job_answer(i);
  else if (now > jobs[i].until) { job_end(i); net_fail(jobs[i].id, "No answer within 15 seconds."); }
}

int children_poll(poll_t* p) {
  int n = 0;
  if (from >= 0) p[n++] = (poll_t){from, POLL_IN, 0};
  if (to >= 0) p[n++] = (poll_t){to, POLL_OUT, 0};
  for (int i = 0; i < JOBS; i++) if (jobs[i].pid) {
    if (jobs[i].out >= 0) p[n++] = (poll_t){jobs[i].out, POLL_IN, 0};
    if (jobs[i].err >= 0) p[n++] = (poll_t){jobs[i].err, POLL_IN, 0};
  }
  return n;
}
void children_pump(uint64_t now) {
  int status; long pid;
  while ((pid = SYS(wait4, -1, &status, 1, 0)) > 0) {
    if (pid == fading) fading = 0;
    for (int i = 0; i < JOBS; i++) if (jobs[i].pid == pid) { jobs[i].ended = true; jobs[i].status = status; }
  }
  if (fading && now > fade_at) { slay(fading, SIGKILL_); fade_at = now + 2000; }
  model_pump(now);
  for (int i = 0; i < JOBS; i++) if (jobs[i].pid) job_pump(i, now);
}
void children_drop(void) {
  if (from >= 0) model_end(0);
  if (fading) slay(fading, SIGKILL_);
  for (int i = 0; i < JOBS; i++) if (jobs[i].pid) job_end(i);
}
