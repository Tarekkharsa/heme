/* Child processes that work for Heme itself: the model, web requests, voice, hands and sound.
   The same options and the same behaviour as in the terminal body. Nothing here waits. */
#include "session.h"
#include <errno.h>
#include <fcntl.h>
#include <sys/prctl.h>
#include <sys/resource.h>
#include <sys/wait.h>
#include <unistd.h>

/* A child in a session of its own, so it ends as a whole. Each end that isn't asked for is
   /dev/null, except that messages go to our own log. */
pid_t start_program(const start_t* s) {
  int p[3][2] = {{-1, -1}, {-1, -1}, {-1, -1}}; int* want[3] = {s->in, s->out, s->err}; bool good = true;
  int null = open("/dev/null", O_RDWR | O_CLOEXEC);
  for (int i = 0; i < 3; i++) if (want[i] && pipe2(p[i], O_CLOEXEC)) good = false;
  pid_t pid = good && null >= 0 ? fork() : -1;
  if (!pid) {
    for (int i = 0; i < 3; i++) { int fd = want[i] ? p[i][i != 0] : i == 2 ? 2 : null; if (fd == i) fcntl(fd, F_SETFD, 0); else dup2(fd, i); }
    setsid();
    if (s->own_death) prctl(PR_SET_PDEATHSIG, SIGTERM);
    sigset_t none; sigemptyset(&none); sigprocmask(SIG_SETMASK, &none, 0);
    for (int i = 1; i < 32; i++) signal(i, SIG_DFL);
    close_range(3, ~0u, 0);
    if (s->dir && chdir(s->dir)) {}
    if (s->way) { int f = open("/proc/self/oom_score_adj", O_WRONLY | O_CLOEXEC); if (f >= 0 && write(f, "500", 3) < 0) {} if (f >= 0) close(f); }
    if (s->way == LATE_ON) setpriority(PRIO_PROCESS, 0, 10);
    execve(s->path, s->argv, s->env); _exit(127);
  }
  for (int i = 0; i < 3; i++) if (want[i]) {
    int mine = p[i][i == 0], other = p[i][i != 0];
    if (other >= 0) close(other);
    if (pid < 0) { if (mine >= 0) close(mine); mine = -1; } else fcntl(mine, F_SETFL, O_NONBLOCK);
    *want[i] = mine;
  }
  if (null >= 0) close(null);
  return pid < 0 ? 0 : pid;
}
bool find_program(const char* name, char* to, size_t cap) {
  const char* dirs = getenv("PATH"); size_t n = strlen(name);
  if (!n) return false;
  if (strchr(name, '/')) { if (n >= cap || access(name, X_OK)) return false; memmove(to, name, n + 1); return true; }
  for (const char* d = dirs ? dirs : "/usr/local/bin:/usr/bin:/bin"; *d;) {
    size_t k = strcspn(d, ":");
    if (*d == '/' && k + n + 2 <= cap) { char at[4200]; snprintf(at, sizeof at, "%.*s/%s", (int)k, d, name); if (!access(at, X_OK)) { snprintf(to, cap, "%s", at); return true; } }
    d += k + (d[k] == ':');
  }
  return false;
}

static int gives_way = SPARE;
typedef struct { pid_t pid; int in, out, err, status; bool ended; uint32_t id; const char* what; uint8_t *give, *got; size_t give_len, give_at, len, room, most; char why[400]; size_t why_len; uint64_t until; uint32_t seconds; char kind[16]; } task_t;
static bool isdigit_c(char c) { return c >= '0' && c <= '9'; }
enum { BUSY, DONE, FLOOD, LATE };
static void shut(int* fd) { if (*fd >= 0) close(*fd); *fd = -1; }
static bool task_start(task_t* t, const char* path, char** argv, const void* give, size_t n, size_t most, uint32_t seconds, uint64_t now) {
  uint32_t id = t->id; const char* what = t->what; memset(t, 0, sizeof *t); t->id = id; t->what = what; t->in = t->out = t->err = -1;
  if (give && n) { if (!(t->give = malloc(n))) return false; memcpy(t->give, give, n); t->give_len = n; }
  t->most = most; t->seconds = seconds; t->until = now + seconds * 1000;
  t->pid = start_program(&(start_t){.argv = argv, .env = environ, .path = path, .in = give ? &t->in : 0, .out = &t->out, .err = &t->err, .own_death = true, .way = gives_way});
  if (!t->pid) { free(t->give); t->give = 0; }
  return t->pid != 0;
}
static void task_end(task_t* t, int sig) {
  if (t->pid) { if (sig) kill(-t->pid, sig); if (!t->ended) waitpid(t->pid, 0, 0); }
  t->pid = 0; shut(&t->in); shut(&t->out); shut(&t->err); free(t->give); free(t->got); t->give = t->got = 0;
}
static int task_pump(task_t* t, uint64_t now) {
  if (!t->ended) { pid_t r = waitpid(t->pid, &t->status, WNOHANG); if (r == t->pid) t->ended = true; else if (r < 0 && errno == ECHILD) { t->ended = true; t->status = 0; } }
  bool ended = t->ended; /* asked first: then nothing it wrote can be missed */
  while (t->in >= 0) {
    ssize_t r = t->give_at < t->give_len ? write(t->in, t->give + t->give_at, t->give_len - t->give_at) : 0;
    if (r > 0) t->give_at += (size_t)r; else if (r < 0 && errno == EINTR) continue; else if (r < 0 && errno == EAGAIN) break; else shut(&t->in);
  }
  while (t->out >= 0) {
    if (t->len == t->room) { size_t more = t->room ? t->room * 2 : 16384; uint8_t* p = realloc(t->got, more); if (!p) return FLOOD; t->got = p; t->room = more; }
    ssize_t r = read(t->out, t->got + t->len, t->room - t->len);
    if (r > 0) { t->len += (size_t)r; if (t->len > t->most) return FLOOD; } else if (r < 0 && errno == EINTR) continue; else if (r < 0 && errno == EAGAIN) break; else shut(&t->out);
  }
  while (t->err >= 0) {
    char spare[512]; size_t room = sizeof t->why - 1 - t->why_len; ssize_t r = read(t->err, room ? t->why + t->why_len : spare, room ? room : sizeof spare);
    if (r > 0) { if (!room) break; t->why_len += (size_t)r; t->why[t->why_len] = 0; } else if (r < 0 && errno == EINTR) continue; else if (r < 0 && errno == EAGAIN) break; else shut(&t->err);
  }
  return ended ? DONE : t->until && now > t->until ? LATE : BUSY;
}
static const char* reason(task_t* t) {
  char* s = t->why; s += strspn(s, " \n\r\t"); s[strcspn(s, "\r\n")] = 0;
  if (*s) return s;
  snprintf(t->why, sizeof t->why, WIFSIGNALED(t->status) ? "It was ended by signal %d." : "It ended with status %d.", WIFSIGNALED(t->status) ? WTERMSIG(t->status) : WEXITSTATUS(t->status));
  return t->why;
}

/* Asked to end, and made to two seconds later: a helper may have programs of its own to end first. */
static struct { pid_t pid; uint64_t at; } fading[8];
static void retire(pid_t pid, uint64_t now) {
  kill(-pid, SIGTERM);
  for (int i = 0; i < 8; i++) if (!fading[i].pid) { fading[i].pid = pid; fading[i].at = now + 2000; return; }
  kill(-pid, SIGKILL); waitpid(pid, 0, 0);
}
static void fade(uint64_t now) { for (int i = 0; i < 8; i++) if (fading[i].pid && now > fading[i].at) { kill(-fading[i].pid, SIGKILL); waitpid(fading[i].pid, 0, 0); fading[i].pid = 0; } }

/* The model */
const char* model_command; static task_t model;
void model_start(uint32_t len) {
  if (model.pid) return;
  char* argv[] = {"sh", "-c", (char*)model_command, 0}; model.what = "model";
  static const char sorry[] = "FAIL Its program didn't start.";
  if (!task_start(&model, "/bin/sh", argv, kernel_at(&K, K.buf), len, 1 << 18, 0, 0)) ok(kernel_reply(&K, sorry, sizeof sorry - 1));
  model.until = 0;
}
static void model_pump(uint64_t now) {
  if (!model.pid) return;
  int r = task_pump(&model, now); if (r == BUSY && model.out < 0 && !model.until) model.until = now + 1000; /* it said all, so its end comes soon */
  if (r == BUSY) return;
  size_t n = model.len < 1 << 18 ? model.len : 1 << 18; uint8_t* text = model.got; model.got = 0;
  if (r == DONE && model.status) { /* its last words, or how it ended */
    char* said = strndup(text ? (char*)text : "", n); char* line = said + strspn(said, " \r\n\t"); line[strcspn(line, "\r\n")] = 0;
    char* sorry = text_of("FAIL %.400s", *line ? line : reason(&model)); free(said); free(text);
    task_end(&model, SIGKILL); event("model failed", ""); ok(kernel_reply(&K, sorry, (uint32_t)strlen(sorry))); free(sorry); return;
  }
  task_end(&model, SIGKILL); ok(kernel_reply(&K, text ? text : (uint8_t*)"", (uint32_t)n)); free(text);
}

/* The web. An address is foreign text, so it is one argument of its own. */
enum { NETS = 4, BODY = 1 << 18 };
static task_t nets[NETS]; static char net_path[600];
bool net_find(const char* command) { return find_program(command, net_path, sizeof net_path); }
static bool web_address(const char* u) {
  size_t n = !strncasecmp(u, "https://", 8) ? 8 : !strncasecmp(u, "http://", 7) ? 7 : 0;
  for (const uint8_t* c = (const uint8_t*)u; *c; c++) if (*c <= 32 || *c == 127) return false;
  return n && u[n];
}
static bool net_fail(uint32_t id, const char* why) { event("web request failed:", why); return ok(kernel_net_in(&K, id, 0, why, (uint32_t)strlen(why))); }
void net_take(uint64_t now) {
  for (int i = 0; i < NETS; i++) {
    task_t* t = &nets[i]; uint32_t len = 0, id = 0, at = 0; if (t->pid) continue;
    if (!ok(kernel_net_out(&K, &len)) || !len) return;
    const char *s = (const char*)kernel_at(&K, K.buf), *why = 0;
    while (at < len && isdigit_c(s[at])) id = id * 10 + (uint32_t)(s[at++] - '0');
    if (at < len && s[at] == '\n') at++;
    char* url = strndup(s + at, len - at);
    if (!net_path[0]) why = "This device has no way to the web: curl was not found, or --no-net was given.";
    else if (len - at >= 8192) why = "The address is too long.";
    else if (!web_address(url)) why = "That is not a web address.";
    char* argv[] = {net_path, "-q", "-g", "-sS", "--max-time", "15", "--max-filesize", "262144", "--proto", "=http,https", "--proto-redir", "=https", "--max-redirs", "0", "-w", "\n%{http_code}", "--", url, 0};
    t->id = id; t->what = "web request";
    if (!why && !task_start(t, net_path, argv, 0, 0, BODY + 8, 16, now)) why = "The web request could not be started.";
    free(url);
    if (why) { if (!net_fail(id, why)) return; i--; }
  }
}
static void net_pump(task_t* t, uint64_t now) {
  int r = task_pump(t, now); if (r == BUSY) return;
  uint32_t id = t->id, status = 0; size_t line = t->len; int code = WIFEXITED(t->status) ? WEXITSTATUS(t->status) : 1; char why[400] = "";
  while (line && t->got[line - 1] != '\n') line--;
  if (line) for (size_t c = line; c < t->len && c < line + 3 && isdigit_c((char)t->got[c]); c++) status = status * 10 + (uint32_t)(t->got[c] - '0');
  if (r == FLOOD || code == 63) strcpy(why, "The answer is larger than 256 KB.");
  else if (r == LATE || code == 28) strcpy(why, "No answer within 15 seconds.");
  else if (t->status || !status) { const char *s = reason(t), *c = strstr(s, ") "); snprintf(why, sizeof why, "%s", !strncmp(s, "curl: (", 7) && c ? c + 2 : s); }
  else if (status >= 300 && status < 400 && status != 304) strcpy(why, "The address sends readers on to another one, and that is not followed.");
  uint8_t* text = t->got; t->got = 0; task_end(t, r == DONE ? 0 : SIGKILL);
  if (*why) net_fail(id, why); else ok(kernel_net_in(&K, id, status, text, (uint32_t)(line - 1)));
  free(text);
}

/* Helper programs, given as a command whose quotes keep words together and nothing else means anything. */
static struct { char path[600]; char* argv[34]; int count; } programs[HELPERS];
bool helper_known(int which) { return programs[which].count > 0; }
bool helper_set(int which, const char* command, const char* kind) {
  char *text = malloc(strlen(command) + 1), *o = text; int n = 0; char** argv = programs[which].argv; programs[which].count = 0;
  if (!text) return false;
  if (kind) { strcpy(text, command); argv[n++] = text; if (*kind) argv[n++] = (char*)kind; }
  else for (const char* c = command;;) {
    while (*c == ' ' || *c == '\t') c++;
    if (!*c) break;
    if (n == 30) return false;
    argv[n++] = o;
    for (char quote = 0; *c && (quote || (*c != ' ' && *c != '\t')); c++) { if (quote ? *c == quote : *c == '"' || *c == '\'') quote = quote ? 0 : *c; else *o++ = *c; }
    *o++ = 0;
  }
  if (!n || !find_program(argv[0], programs[which].path, sizeof programs[which].path)) return false;
  programs[which].count = n; return true;
}
static char** helper_words(int which, const char* kind) { static char* a[36]; int n = programs[which].count; memcpy(a, programs[which].argv, (size_t)n * sizeof *a); if (kind) a[n++] = (char*)kind; a[n] = 0; return a; }

enum { JOBS = 4, JOB_MOST = 20 << 20 }; /* the kernel has three at work, so there is always a place to read a stop from */
static task_t jobs[JOBS];
static const struct { const char* kind; int program; uint32_t seconds; int way; } kinds[] = {{"ears", H_EARS, 120, SPARE}, {"voice", H_VOICE, 120, SPARE}, {"offers", H_HANDS, 30, LATE_ON}, {"do", H_HANDS, 330, EQUAL}, {"needs", H_HANDS, 120, EQUAL},
  {"finds", H_BRING, 25, LATE_ON}, {"bring", H_BRING, 40, LATE_ON}, {"shelf", H_BRING, 20, LATE_ON}};
enum { KINDS = sizeof kinds / sizeof *kinds };
void job_answer(uint32_t id, bool good, const char* text) { if (!good) event("helper failed:", text); hurry = true; ok(kernel_job_in(&K, id, good ? 200 : 0, text, (uint32_t)strlen(text))); }
void jobs_take(uint64_t now) {
  for (int i = 0; i < JOBS; i++) {
    task_t* t = &jobs[i]; uint32_t len = 0, at = 0, id = 0, n = 0, crashes = K.restarts; char kind[16]; if (t->pid) continue;
    if (!ok(kernel_job_out(&K, &len)) || !len) return;
    const char* s = (const char*)kernel_at(&K, K.buf);
    while (at < len && isdigit_c(s[at])) id = id * 10 + (uint32_t)(s[at++] - '0');
    if (at < len && s[at] == ' ') at++;
    while (at < len && s[at] != '\n') { if (n < sizeof kind - 1) kind[n++] = s[at]; at++; }
    kind[n] = 0; if (at < len) at++;
    if (same(kind, "stop")) {
      hands_stop(id);
      for (int j = 0; j < JOBS; j++) if (jobs[j].pid && jobs[j].id == id) { event("helper stopped:", jobs[j].kind); if (!jobs[j].ended) retire(jobs[j].pid, now); jobs[j].pid = 0; task_end(&jobs[j], 0); }
      i--; continue;
    }
    size_t k = 0; while (k < KINDS && !same(kinds[k].kind, kind)) k++;
    bool offers = same(kind, "offers"), known = k < KINDS && helper_known(kinds[k].program);
    if (same(kind, "do")) { char* record = strndup(s + at, len - at); bool ours = hands_do(id, record, len - at); free(record); if (K.restarts != crashes) return; if (ours) { i--; continue; } s = (const char*)kernel_at(&K, K.buf); }
    if (offers && !known) { char* mine = hands_offers(""); job_answer(id, true, mine); free(mine); if (K.restarts != crashes) return; i--; continue; }
    if (same(kind, "needs") && !known) { job_answer(id, true, ""); if (K.restarts != crashes) return; i--; continue; }
    const char* why = known ? len - at > JOB_MOST ? "That is more than 20 MB." : 0 : "This device has no helper program for that.";
    t->id = id; t->what = "helper program";
    if (!why) gives_way = kinds[k].way;
    if (!why && !task_start(t, programs[kinds[k].program].path, helper_words(kinds[k].program, kinds[k].program == H_HANDS || kinds[k].program == H_BRING ? kinds[k].kind : 0), s + at, len - at, JOB_MOST, kinds[k].seconds, now)) why = "The helper program did not start.";
    gives_way = SPARE;
    if (!why) snprintf(t->kind, sizeof t->kind, "%s", kind);
    if (why) { job_answer(id, false, why); if (K.restarts != crashes) return; i--; }
  }
}
static void job_pump(task_t* t, uint64_t now) {
  int r = task_pump(t, now); if (r == BUSY) return;
  bool good = r == DONE && !t->status, offers = same(t->kind, "offers"); uint32_t id = t->id; char why[420]; size_t n = t->len; uint8_t* text = t->got; t->got = 0;
  if (r == DONE) snprintf(why, sizeof why, "%s", good ? "" : reason(t)); else snprintf(why, sizeof why, r == FLOOD ? "The helper program answered with more than 20 MB." : "The helper program gave no answer within %u seconds.", t->seconds);
  task_end(t, r == DONE ? 0 : SIGKILL); /* one that ended by itself may have opened a program, and that stays */
  if (offers) { /* ours work also when the companion doesn't */
    char *theirs = good ? strndup((char*)text, n) : strdup(""), *all = hands_offers(theirs); if (!good) event("the companion offers nothing:", why);
    job_answer(id, true, all); free(theirs); free(all);
  } else if (r == DONE && !good && n && same(t->kind, "shelf")) { event("helper refused:", t->kind); hurry = true; ok(kernel_job_in(&K, id, 0, text, (uint32_t)n)); }
  else if (good) { hurry = true; ok(kernel_job_in(&K, id, 200, text ? text : (uint8_t*)"", (uint32_t)n)); }
  else job_answer(id, false, why);
  free(text);
}

/* Sound. The microphone program runs only while the kernel listens. */
enum { PIECE = 8192, AHEAD = 48 * 200 }; /* at most 200 ms go to the speaker before their time, so it falls silent soon */
static task_t mic, speaker; static bool listening, playing, speaker_broken; static uint64_t mic_since, mic_taken, level, level_at, quiet_since;
static uint8_t heard[PIECE], *piece; static size_t heard_len, piece_len, piece_at;
static bool sound_start(task_t* t, int which, const char* what, bool in) {
  memset(t, 0, sizeof *t); t->what = what; t->in = t->out = t->err = -1;
  t->pid = start_program(&(start_t){.argv = helper_words(which, 0), .env = environ, .path = programs[which].path, .in = in ? &t->in : 0, .out = in ? 0 : &t->out, .err = &t->err, .own_death = true, .way = SPARE});
  return t->pid != 0;
}
static void hear_error(task_t* t) {
  if (!t->ended && waitpid(t->pid, &t->status, WNOHANG) == t->pid) t->ended = true;
  while (t->err >= 0) { char spare[256]; size_t room = sizeof t->why - 1 - t->why_len; ssize_t r = read(t->err, room ? t->why + t->why_len : spare, room ? room : sizeof spare); if (r <= 0) break; if (room) { t->why_len += (size_t)r; t->why[t->why_len] = 0; } else break; }
}
static void broke(task_t* t) { hear_error(t); char* note = text_of("The %s stopped: %s", t->what, reason(t)); task_end(t, SIGKILL); tell(note); free(note); }
static void mic_pump(uint64_t now) {
  if (!mic.pid) return;
  hear_error(&mic);
  /* Not faster than twice real time: a program that isn't a microphone must not drown the kernel. */
  while (mic_taken < (now - mic_since) * 64 + 32768) {
    ssize_t r = read(mic.out, heard + heard_len, PIECE - heard_len);
    if (r < 0 && errno == EINTR) continue;
    if (r < 0 && errno == EAGAIN) break;
    if (r <= 0) { if (mic.ended || mic_taken > 0) broke(&mic); return; }
    heard_len += (size_t)r; mic_taken += (uint64_t)r; size_t whole = heard_len & ~(size_t)1;
    if (whole && !ok(kernel_hear(&K, heard, (uint32_t)whole))) return;
    heard[0] = heard[whole % PIECE]; heard_len -= whole;
  }
}
static void speaker_pump(uint64_t now) {
  uint64_t gone = (now - level_at) * 48; level = level > gone ? level - gone : 0; level_at = now;
  if (!speaker.pid) return;
  hear_error(&speaker);
  if (speaker.ended) { piece_len = piece_at = 0; if (playing) { speaker_broken = true; broke(&speaker); } else task_end(&speaker, 0); return; }
  while (level < AHEAD) {
    if (piece_at >= piece_len) {
      uint32_t n = 0; if (!playing || !ok(kernel_play_out(&K, &n)) || !n) break;
      free(piece); if (!(piece = malloc(n))) break;
      memcpy(piece, kernel_at(&K, K.buf), n); piece_len = n; piece_at = 0;
    }
    size_t n = piece_len - piece_at, room = AHEAD - (size_t)level; ssize_t r = write(speaker.in, piece + piece_at, n < room ? n : room);
    if (r <= 0) break;
    piece_at += (size_t)r; level += (uint64_t)r;
  }
  if (playing || level || piece_at < piece_len) quiet_since = now; else if (now - quiet_since > 300) task_end(&speaker, SIGKILL);
}
void sound(bool listen, bool play, uint64_t now) {
  if (listen && !listening) {
    mic_since = now; mic_taken = 0; heard_len = 0;
    if (!helper_known(H_MIC)) tell("@hear.fails This device has no microphone. Start Heme with --mic COMMAND to give it one.");
    else if (!sound_start(&mic, H_MIC, "microphone program", false)) tell("@hear.fails The microphone program did not start.");
  }
  if (!listen && mic.pid) task_end(&mic, SIGKILL);
  listening = listen; playing = play;
  if (!play) speaker_broken = false;
  else if (!helper_known(H_SPEAKER) || speaker_broken) { uint32_t n; for (int i = 0; i < 64 && ok(kernel_play_out(&K, &n)) && n; i++) {} } /* said to nobody */
  else if (!speaker.pid) { level = 0; level_at = quiet_since = now; if (!sound_start(&speaker, H_SPEAKER, "speaker program", true)) { speaker_broken = true; tell("The speaker program did not start."); } }
}

bool helpers_busy(void) {
  if (model.pid || mic.pid || speaker.pid) return true;
  for (int i = 0; i < NETS; i++) if (nets[i].pid) return true;
  for (int i = 0; i < JOBS; i++) if (jobs[i].pid) return true;
  return false;
}
void helpers_pump(uint64_t now) {
  model_pump(now);
  for (int i = 0; i < NETS; i++) if (nets[i].pid) net_pump(&nets[i], now);
  for (int i = 0; i < JOBS; i++) if (jobs[i].pid) job_pump(&jobs[i], now);
  mic_pump(now); speaker_pump(now); fade(now);
}
void helpers_drop(void) {
  if (model.pid) task_end(&model, SIGKILL);
  for (int i = 0; i < NETS; i++) if (nets[i].pid) task_end(&nets[i], SIGKILL);
  for (int i = 0; i < JOBS; i++) if (jobs[i].pid) task_end(&jobs[i], SIGKILL);
  if (mic.pid) task_end(&mic, SIGKILL);
  if (speaker.pid) task_end(&speaker, SIGKILL);
  fade(~0ull);
  listening = playing = speaker_broken = false; piece_len = piece_at = heard_len = 0;
}
