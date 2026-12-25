/* Child processes: the model, web requests through curl, helper programs, microphone and speaker.
   Nothing here waits for a child, and none but the model's own command goes through a shell. */
#include "sys.h"

/* A child in its own session, so it can't touch this terminal and dies as a whole. Each of the
   three is the end for this side; a null one is /dev/null. */
/* How a child gives way. SPARE: when memory runs out the system ends it, not Heme. LATE_ON: it also takes
   the processor only when nobody else wants it. What starts programs for the person is neither, because
   those inherit it. */
enum { EQUAL, SPARE, LATE_ON };
static int gives_way = SPARE;
static long spawn(const char* path, const char** argv, int* in, int* out, int* err) {
  int p[3][2] = {{-1, -1}, {-1, -1}, {-1, -1}}; int* end[3] = {in, out, err}; bool good = true;
  for (int i = 0; i < 3; i++) if (end[i] && SYS(pipe2, p[i], O_CLOEXEC_, 0, 0) < 0) good = false;
  long pid = good ? sys6(S_clone, 17, 0, 0, 0, 0, 0) : -1;
  if (pid == 0) {
    long null = SYS(openat, CWD, "/dev/null", 2 | O_CLOEXEC_, 0); uint64_t none = 0;
    for (int i = 0; i < 3; i++) SYS(dup3, end[i] ? p[i][i != 0] : null, i, 0, 0);
    SYS(setsid, 0, 0, 0, 0);
    SYS(prctl, 1, SIGTERM_, 0, 0); /* if this program is killed, the child ends too */
    if (gives_way) { long f = SYS(openat, CWD, "/proc/self/oom_score_adj", 1 | O_CLOEXEC_, 0); if (f >= 0) SYS(write, f, "500", 3, 0); }
    if (gives_way == LATE_ON) SYS(setpriority, 0, 0, 10, 0);
    on_signal(SIGPIPE_, 0); SYS(sigprocmask, 2, &none, 0, 8);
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

/* Asked to end, and made to two seconds later. */
static struct { long pid; uint64_t at; } fading[8];
static void retire(long pid, uint64_t now) {
  if (!pid) return;
  slay(pid, SIGTERM_);
  for (int i = 0; i < 8; i++) if (!fading[i].pid) { fading[i].pid = pid; fading[i].at = now + 2000; return; }
  slay(pid, SIGKILL_);
}

/* A child with something to read, something to say, and little time. */
typedef struct {
  long pid; int to, from, err; uint32_t id, seconds; const char* what;
  char *give, *text; uint32_t give_len, give_at, len, cap; size_t area;
  char why[256]; uint32_t why_len; bool ended, drained, says /* its answer, not its complaint, says why it refused */, web; int status; uint64_t until;
} task_t;
enum { BUSY, DONE, FLOOD, LATE };
enum { TASKS = 4, HELPERS = 12 }; /* four at work, and the rest for web pages: one waits for each device that looks at one. The kernel has fewer, so there is always a place to read a stop from */
static task_t nets[TASKS], helpers[HELPERS], mic, speaker;

static void task_end(task_t* t, int sig) {
  if (sig) slay(t->pid, sig);
  shut(&t->to); shut(&t->from); shut(&t->err); t->pid = 0;
}
static void task_free(task_t* t) { if (t->area) SYS(munmap, t->give, t->area, 0, 0); t->area = 0; }
static bool task_start(task_t* t, const char* path, const char** argv, bool in, bool out, uint64_t until) {
  t->to = t->from = t->err = -1; t->give_at = t->len = t->why_len = 0; t->ended = t->drained = false; t->status = 0; t->until = until;
  t->pid = spawn(path, argv, in ? &t->to : 0, out ? &t->from : 0, &t->err);
  return t->pid != 0;
}
static void hear_error(task_t* t) {
  while (t->err >= 0) {
    char spare[4096]; uint32_t room = sizeof t->why - 1 - t->why_len;
    long r = room ? SYS(read, t->err, t->why + t->why_len, room, 0) : SYS(read, t->err, spare, sizeof spare, 0);
    if (r > 0) { if (!room) break; t->why_len += r; }
    else if (r == AGAIN) break;
    else if (r != INTR) shut(&t->err);
  }
}
/* The first line it complained with, or else how it ended. */
static char* reason(task_t* t) {
  char* why = t->why; int code = t->status >> 8 & 255, killed = t->status & 127;
  why[t->why_len] = 0;
  while (*why == '\n' || *why == ' ') why++;
  for (char* c = why; *c; c++) if (*c == '\n') { *c = 0; break; }
  if (*why) return why;
  put_str(put_num(put_str(put_str(put_str(t->why, "The "), t->what), killed ? " was ended by signal " : " ended with code "), killed ? killed : code), ".");
  return t->why;
}
static int task_pump(task_t* t, uint64_t now) {
  bool ended = t->ended; /* asked first: then nothing it wrote can be missed */
  while (t->to >= 0) {
    if (t->give_at >= t->give_len) { shut(&t->to); break; }
    long r = SYS(write, t->to, t->give + t->give_at, t->give_len - t->give_at, 0);
    if (r > 0) t->give_at += r;
    else if (r == AGAIN) break;
    else if (r != INTR) shut(&t->to); /* it doesn't want the rest */
  }
  for (uint32_t stop = t->len + (1 << 20); t->from >= 0 && t->len < stop;) { /* a megabyte a round: the screen goes on */
    if (t->len >= t->cap) return FLOOD;
    long r = SYS(read, t->from, t->text + t->len, t->cap - t->len, 0);
    if (r > 0) { t->len += r; continue; }
    if (r == INTR) continue;
    if (r == AGAIN) t->drained = ended; else shut(&t->from);
    break;
  }
  hear_error(t);
  if (ended && (t->drained || t->from < 0)) return DONE;
  return now > t->until ? LATE : BUSY;
}

/* The model: any command that reads a prompt and writes a reply. */
const char* model_command;
/* The companion answers too once an AI was chosen for it, which `setup ai` marks with a file. Its path
   goes to the shell between quotes. Answers 0 when it can't think. */
const char* companion_thinks(const char* program) {
  static char line[1200]; const char *data = getvar("XDG_DATA_HOME"), *home = getvar("HOME");
  if (!data || *data != '/') data = 0;
  if ((!data && !home) || str_len(data ? data : home) > 600 || str_len(program) > 1000) return 0;
  put_str(put_str(line, data ? data : home), data ? "/heme-companion/thinks" : "/.local/share/heme-companion/thinks");
  if (SYS(faccessat, CWD, line, 4, 0) < 0) return 0;
  for (const char* c = program; *c; c++) if (*c == '\'') return 0;
  *put_str(put_str(put_str(line, "exec '"), program), "' think") = 0;
  return line;
}
enum { TEXT = 1 << 18 };
static int to = -1, from = -1; static long model; static bool model_gone; static int model_status; static uint64_t model_until; /* its end is waited for that long, to know how it went */
static char ask_text[TEXT], reply_text[TEXT]; static size_t ask_len, ask_at, reply_len;

void model_start(uint32_t len) {
  if (model) return;
  ask_len = len < TEXT ? len : TEXT; ask_at = reply_len = 0;
  memcpy(ask_text, kernel_at(&K, K.buf), ask_len);
  const char* argv[] = {"sh", "-c", model_command, 0};
  model_gone = false; model = spawn("/bin/sh", argv, &to, &from, 0);
  event("model asked", "");
  static const char sorry[] = "FAIL Its program didn't start.";
  if (!model) ok(kernel_reply(&K, sorry, sizeof sorry - 1));
}
static void model_pump(uint64_t now) {
  if (!model) return;
  if (to >= 0) {
    long r = SYS(write, to, ask_text + ask_at, ask_len - ask_at, 0);
    if (r > 0) ask_at += r;
    if (ask_at >= ask_len || (r < 0 && r != AGAIN)) shut(&to);
  }
  while (from >= 0) {
    long r = reply_len < TEXT ? SYS(read, from, reply_text + reply_len, TEXT - reply_len, 0) : 0;
    if (r > 0) { reply_len += r; continue; }
    if (r == AGAIN) return;
    shut(&to); shut(&from); model_until = now + 1000;
  }
  if (!model_gone && now < model_until) return;
  int status = model_gone ? model_status : 0;
  retire(model, now); model = 0;
  if (status) {
    /* Its last words, or how it ended. */
    static char sorry[600]; uint32_t at = 0, n = 0; char* o = put_str(sorry, "FAIL ");
    while (at < reply_len && (reply_text[at] == ' ' || reply_text[at] == '\n')) at++;
    while (at < reply_len && n < 400 && reply_text[at] != '\n') { *o++ = reply_text[at++]; n++; }
    *o = 0; if (!n) put_str(put_num(put_str(o, "Its program ended with code "), status & 127 ? 128 + (status & 127) : status >> 8 & 255), ".");
    event("model failed", ""); ok(kernel_reply(&K, sorry, (uint32_t)str_len(sorry))); return;
  }
  event("model answered", "");
  ok(kernel_reply(&K, reply_text, (uint32_t)reply_len));
}

bool find_program(const char* name, char* path, size_t cap) {
  size_t n = str_len(name); const char* dirs = getvar("PATH");
  path[0] = 0;
  for (const char* c = name; *c; c++) if (*c == '/') { /* a path, not a name */
    if (n >= cap || SYS(faccessat, CWD, name, 1, 0) < 0) return false;
    put_str(path, name); return true;
  }
  if (!dirs) dirs = "/usr/bin:/bin";
  while (n && *dirs) {
    size_t d = 0; while (dirs[d] && dirs[d] != ':') d++;
    if (d && d + n + 2 < cap) {
      memcpy(path, dirs, d); path[d] = '/'; put_str(path + d + 1, name);
      if (SYS(faccessat, CWD, path, 1, 0) >= 0) return true;
    }
    dirs += d + (dirs[d] == ':');
  }
  path[0] = 0; return false;
}

/* The web. An address is foreign text, so it is one argument of its own. */
enum { BODY = 1 << 18, SECONDS = 15 };
static char net_path[600], net_text[TASKS][BODY + 9], net_url[TASKS][8192];

bool net_find(const char* command) { return find_program(command, net_path, sizeof net_path); }

static bool web_address(const char* u) {
  static const char want[] = "https://"; size_t i = 0, j = 0;
  for (; want[j]; j++) { if ((u[i] | 32) == want[j] || u[i] == want[j]) i++; else if (want[j] != 's') return false; }
  for (const char* c = u; *c; c++) if ((uint8_t)*c <= 32 || *c == 127) return false;
  return u[i] != 0;
}
static bool net_fail(uint32_t id, const char* why) { event("web request failed:", why); return ok(kernel_net_in(&K, id, 0, why, (uint32_t)str_len(why))); }

/* Starts what waits, as far as there is room. The rest stays in the kernel, which asks again. */
void net_take(uint64_t now) {
  for (int i = 0; i < TASKS; i++) {
    task_t* t = &nets[i];
    if (t->pid) continue;
    uint32_t len = 0, at = 0, id = 0;
    if (!ok(kernel_net_out(&K, &len)) || !len) return;
    const char* s = (const char*)kernel_at(&K, K.buf);
    while (at < len && s[at] >= '0' && s[at] <= '9') id = id * 10 + s[at++] - '0';
    if (at < len && s[at] == '\n') at++;
    const char* why = 0; char* url = net_url[i];
    if (!net_path[0]) why = "This device has no way to the web: curl was not found, or --no-net was given.";
    else if (len - at >= sizeof net_url[i]) why = "The address is too long.";
    else { memcpy(url, s + at, len - at); url[len - at] = 0; if (!web_address(url)) why = "That is not a web address."; }
    if (!why) {
      const char* argv[] = {net_path, "-q", "-g", "-sS", "--max-time", "15", "--max-filesize", "262144", "--proto", "=http,https", "--proto-redir", "=https", "--max-redirs", "0", "-w", "\n%{http_code}", "--", url, 0};
      t->id = id; t->what = "web request"; t->text = net_text[i]; t->cap = sizeof net_text[i];
      if (!task_start(t, net_path, argv, false, true, now + (SECONDS + 1) * 1000)) why = "The web request could not be started.";
    }
    if (why) { if (!net_fail(id, why)) return; i--; }
  }
}
static void net_answer(task_t* t) {
  uint32_t len = t->len, status = 0; char* text = t->text; int code = t->status >> 8 & 255;
  uint32_t line = len; while (line && text[line - 1] != '\n') line--;
  if (line) for (uint32_t c = line; c < len && text[c] >= '0' && text[c] <= '9' && c < line + 3; c++) status = status * 10 + text[c] - '0';
  if (code == 63) { net_fail(t->id, "The answer is larger than 256 KB."); return; }
  if (code == 28) { net_fail(t->id, "No answer within 15 seconds."); return; }
  if (t->status || !status) {
    char* why = reason(t);
    if (!memcmp(why, "curl: (", 7)) { char* c = why; while (*c && *c != ')') c++; if (c[0] && c[1]) why = c + 2; }
    net_fail(t->id, why); return;
  }
  if (status >= 300 && status < 400 && status != 304) { net_fail(t->id, "The address sends readers on to another one, and that is not followed."); return; }
  event("web request answered", "");
  ok(kernel_net_in(&K, t->id, status, text, line - 1));
}
static void net_pump(task_t* t, uint64_t now) {
  int r = task_pump(t, now);
  if (r == BUSY) return;
  task_end(t, r == DONE ? 0 : SIGKILL_);
  if (r == DONE) net_answer(t); else net_fail(t->id, r == FLOOD ? "The answer is larger than 256 KB." : "No answer within 15 seconds.");
}

/* Helper programs. */
static struct { char path[600], text[2048]; const char* argv[32]; int count; } programs[PROGRAMS];

bool program_known(int which) { return programs[which].count > 0; }
bool program_set(int which, const char* command, const char* kind) {
  size_t size = sizeof programs[which].text; char* o = programs[which].text; int n = 0;
  if (str_len(command) >= size) return false;
  programs[which].count = 0;
  if (kind) { put_str(o, command); programs[which].argv[n++] = o; if (*kind) programs[which].argv[n++] = kind; }
  /* Quotes keep words together. Nothing else has a meaning: no variables, no patterns, no pipes. */
  else for (const char* c = command;;) {
    while (*c == ' ' || *c == '\t' || *c == '\n') c++;
    if (!*c) break;
    if (n == 30) return false; /* room for the kind and the end */
    programs[which].argv[n++] = o;
    for (char quote = 0; *c && (quote || (*c != ' ' && *c != '\t' && *c != '\n')); c++) {
      if (quote ? *c == quote : *c == '"' || *c == '\'') quote = quote ? 0 : *c; else *o++ = *c;
    }
    *o++ = 0;
  }
  if (!n || !find_program(programs[which].argv[0], programs[which].path, sizeof programs[which].path)) return false;
  programs[which].count = n; return true;
}
static bool program_start(int which, task_t* t, const char* kind, bool in, bool out, uint64_t until) {
  const char* argv[34]; int n = programs[which].count;
  for (int i = 0; i < n; i++) argv[i] = programs[which].argv[i];
  if (kind) argv[n++] = kind;
  argv[n] = 0;
  return task_start(t, programs[which].path, argv, in, out, until);
}

enum { HELP_MAX = 20 << 20 };
static const struct { const char *kind, *what; int program; uint32_t seconds; int way; } kinds[] = {
  {"ears", "ears helper", EARS, 120, SPARE}, {"voice", "voice helper", VOICE, 120, SPARE},
  {"offers", "hands helper", HANDS, 30, LATE_ON}, {"do", "hands helper", HANDS, 330, EQUAL}, {"needs", "hands helper", HANDS, 120, EQUAL},
  {"finds", "bring helper", BRING, 25, LATE_ON}, {"bring", "bring helper", BRING, 40, LATE_ON}, {"shelf", "bring helper", BRING, 20, LATE_ON},
  {"web", "web helper", WEB, 130, SPARE}}; /* it waits up to 100 seconds for a page to change */
enum { KINDS = sizeof kinds / sizeof *kinds };

static bool job_fail(uint32_t id, const char* what, const char* why) { event(what, why); return ok(kernel_job_in(&K, id, 0, why, (uint32_t)str_len(why))); }
void jobs_take(uint64_t now) {
  for (int i = 0; i < HELPERS; i++) {
    task_t* t = &helpers[i]; int work = 0;
    if (t->pid) continue;
    for (int j = 0; j < HELPERS; j++) work += helpers[j].pid && !helpers[j].web;
    if (work >= TASKS) return;
    uint32_t len = 0, at = 0, id = 0, n = 0; char kind[16];
    if (!ok(kernel_job_out(&K, &len)) || !len) return;
    const char* s = (const char*)kernel_at(&K, K.buf);
    while (at < len && s[at] >= '0' && s[at] <= '9') id = id * 10 + s[at++] - '0';
    if (at < len && s[at] == ' ') at++;
    while (at < len && s[at] != '\n') { if (n < sizeof kind - 1) kind[n++] = s[at]; at++; }
    kind[n] = 0; if (at < len) at++;
    if (same(kind, "stop")) {
      /* Asked first: a helper may have others to end, which nothing else would. */
      for (int j = 0; j < HELPERS; j++) if (helpers[j].pid && helpers[j].id == id) { retire(helpers[j].pid, now); task_end(&helpers[j], 0); task_free(&helpers[j]); event("helper stopped:", helpers[j].what); }
      i--; continue;
    }
    size_t k = 0; while (k < KINDS && !same(kinds[k].kind, kind)) k++;
    const char* why = 0;
    if (k == KINDS || !program_known(kinds[k].program)) why = "This device has no helper program for that.";
    else if (len - at > HELP_MAX) why = "That is more than 20 MB.";
    if (!why) {
      t->id = id; t->what = kinds[k].what; t->web = same(kind, "web"); t->says = t->web || same(kind, "shelf"); t->seconds = kinds[k].seconds; t->give_len = len - at; t->cap = HELP_MAX + 1; t->area = t->give_len + t->cap;
      t->give = map(t->area);
      if (!t->give) { t->area = 0; why = "There is not enough memory for the helper program."; }
      else {
        t->text = t->give + t->give_len; memcpy(t->give, s + at, t->give_len);
        gives_way = kinds[k].way;
        bool begun = program_start(kinds[k].program, t, kinds[k].program == HANDS || kinds[k].program == BRING || kinds[k].program == WEB ? kinds[k].kind : 0, true, true, now + kinds[k].seconds * 1000);
        gives_way = SPARE;
        if (!begun) { task_free(t); why = "The helper program did not start."; }
        else event("helper started:", kinds[k].kind);
      }
    }
    if (why) { if (!job_fail(id, "helper failed:", why)) return; i--; }
  }
}
static void job_pump(task_t* t, uint64_t now) {
  int r = task_pump(t, now); char why[120];
  if (r == BUSY) return;
  /* One that ended by itself may have opened a program for the person, and that stays. */
  task_end(t, r == DONE ? 0 : SIGKILL_);
  if (r == DONE && !t->status) { event("helper done:", t->what); ok(kernel_job_in(&K, t->id, 200, t->text, t->len)); }
  else if (r == DONE && t->says && t->len) { event("helper refused:", t->what); ok(kernel_job_in(&K, t->id, 0, t->text, t->len)); }
  else if (r == DONE && t->len && !t->why_len) {
    /* The companion says why on its first line, a plain sentence for the person, and stays quiet on stderr. */
    uint32_t n = 0; while (n < t->len && n < 400 && t->text[n] != '\n') n++;
    t->text[n] = 0; job_fail(t->id, "helper failed:", t->text);
  }
  else if (r == DONE) job_fail(t->id, "helper failed:", reason(t));
  else if (r == FLOOD) { put_str(put_str(put_str(why, "The "), t->what), " answered with more than 20 MB."); job_fail(t->id, "helper failed:", why); }
  else { put_str(put_num(put_str(put_str(put_str(why, "The "), t->what), " gave no answer within "), t->seconds), " seconds."); job_fail(t->id, "helper failed:", why); }
  task_free(t);
}

/* Sound. The microphone program runs only while the kernel listens. */
enum { PIECE = 8192, AHEAD = 48 * 200 }; /* at most 200 ms are given to the speaker before their time, so it falls silent soon */
static bool listening, playing, speaker_broken; static uint64_t mic_since, mic_taken; static uint8_t heard[PIECE]; static uint32_t heard_len;
static uint8_t piece[LEDGER_MAX]; static uint32_t piece_len, piece_at; static uint64_t level, level_at, quiet_since;

static void broke(task_t* t) {
  char line[400]; hear_error(t);
  put_str(put_str(put_str(put_str(line, "The "), t->what), " stopped: "), reason(t));
  task_end(t, SIGKILL_); tell(line);
}
static void mic_pump(uint64_t now) {
  if (!mic.pid) return;
  hear_error(&mic);
  if (mic.from < 0) { if (mic.ended || now > mic.until) broke(&mic); return; }
  /* Not faster than twice real time: a program that isn't a microphone must not drown the kernel. */
  while (mic_taken < (now - mic_since) * 64 + 32768) {
    long r = SYS(read, mic.from, heard + heard_len, PIECE - heard_len, 0);
    if (r == INTR) continue;
    if (r == AGAIN) break;
    if (r <= 0) { shut(&mic.from); mic.until = now + 300; return; } /* why it stopped comes with its end */
    heard_len += r; mic_taken += r;
    uint32_t whole = heard_len & ~1u;
    if (whole && !ok(kernel_hear(&K, heard, whole))) return;
    heard[0] = heard[whole]; heard_len -= whole;
  }
}
static void speaker_pump(uint64_t now) {
  uint64_t gone = (now - level_at) * 48; level = level > gone ? level - gone : 0; level_at = now;
  if (!speaker.pid) return;
  hear_error(&speaker);
  if (speaker.ended) { piece_len = piece_at = 0; if (playing) { speaker_broken = true; broke(&speaker); } else task_end(&speaker, 0); return; }
  while (level < AHEAD) {
    if (piece_at >= piece_len) {
      uint32_t n = 0;
      if (!playing) break;
      if (!ok(kernel_play_out(&K, &n)) || !n) break;
      if (n > sizeof piece) n = sizeof piece;
      memcpy(piece, kernel_at(&K, K.buf), n); piece_len = n; piece_at = 0;
    }
    uint32_t n = piece_len - piece_at, room = AHEAD - (uint32_t)level;
    long r = SYS(write, speaker.to, piece + piece_at, n < room ? n : room, 0);
    if (r <= 0) break; /* full, or gone: then it is reaped soon */
    piece_at += r; level += r;
  }
  if (playing || level || piece_at < piece_len) quiet_since = now;
  else if (now - quiet_since > 300) { event("speaker off", ""); long pid = speaker.pid; task_end(&speaker, 0); retire(pid, now); }
}
void sound(bool listen, bool play, uint64_t now) {
  if (listen && !listening) {
    mic.what = "microphone program"; mic_since = now; mic_taken = heard_len = 0;
    if (!program_known(MIC)) tell("@hear.fails This device has no microphone. Start Heme with --mic COMMAND to give it one.");
    else if (program_start(MIC, &mic, 0, false, true, 0)) event("microphone on", "");
    else tell("@hear.fails The microphone program did not start.");
  }
  if (!listen && mic.pid) { event("microphone off", ""); long pid = mic.pid; task_end(&mic, 0); retire(pid, now); }
  listening = listen;
  playing = play;
  if (!play) speaker_broken = false;
  else if (!program_known(SPEAKER) || speaker_broken) { uint32_t n; for (int i = 0; i < 64 && ok(kernel_play_out(&K, &n)) && n; i++) {} } /* said to nobody */
  else if (!speaker.pid) {
    speaker.what = "speaker program"; level = 0; level_at = quiet_since = now;
    if (program_start(SPEAKER, &speaker, 0, true, false, 0)) event("speaker on", ""); else { speaker_broken = true; tell("The speaker program did not start."); }
  }
}
int children_rest(uint64_t now) {
  if (mic.pid || speaker.pid) return 16;
  int busy = -1;
  if (model > 0 || now < mic.until) busy = 100;
  for (int i = 0; i < 8; i++) if (fading[i].pid) busy = 100;
  for (int i = 0; i < TASKS; i++) if (nets[i].pid) busy = 100;
  for (int i = 0; i < HELPERS; i++) if (helpers[i].pid) busy = 100;
  return busy; /* their pipes wake us, and this is for their ends and their patience */
}

static int task_poll(task_t* t, poll_t* p) {
  int n = 0;
  if (!t->pid) return 0;
  if (t->to >= 0) p[n++] = (poll_t){t->to, POLL_OUT, 0};
  if (t->from >= 0) p[n++] = (poll_t){t->from, POLL_IN, 0};
  if (t->err >= 0) p[n++] = (poll_t){t->err, POLL_IN, 0};
  return n;
}
int children_poll(poll_t* p) {
  int n = 0;
  if (from >= 0) p[n++] = (poll_t){from, POLL_IN, 0};
  if (to >= 0) p[n++] = (poll_t){to, POLL_OUT, 0};
  for (int i = 0; i < TASKS; i++) n += task_poll(&nets[i], p + n);
  for (int i = 0; i < HELPERS; i++) n += task_poll(&helpers[i], p + n);
  return n; /* sound goes by time, not by events */
}
static void reaped(task_t* t, long pid, int status) { if (t->pid == pid) { t->ended = true; t->status = status; } }
void children_pump(uint64_t now) {
  int status; long pid;
  while ((pid = SYS(wait4, -1, &status, 1, 0)) > 0) {
    for (int i = 0; i < TASKS; i++) reaped(&nets[i], pid, status);
    for (int i = 0; i < HELPERS; i++) reaped(&helpers[i], pid, status);
    if (model == pid) { model_gone = true; model_status = status; }
    reaped(&mic, pid, status); reaped(&speaker, pid, status);
  }
  for (int i = 0; i < 8; i++) if (fading[i].pid && now > fading[i].at) { slay(fading[i].pid, SIGKILL_); fading[i].pid = 0; }
  model_pump(now);
  for (int i = 0; i < TASKS; i++) if (nets[i].pid) net_pump(&nets[i], now);
  for (int i = 0; i < HELPERS; i++) if (helpers[i].pid) job_pump(&helpers[i], now);
  mic_pump(now); speaker_pump(now);
}
void children_drop(void) {
  shut(&to); shut(&from); slay(model, SIGKILL_); model = 0;
  for (int i = 0; i < 8; i++) { slay(fading[i].pid, SIGKILL_); fading[i].pid = 0; }
  for (int i = 0; i < TASKS; i++) if (nets[i].pid) task_end(&nets[i], SIGKILL_);
  for (int i = 0; i < HELPERS; i++) if (helpers[i].pid) { task_end(&helpers[i], SIGKILL_); task_free(&helpers[i]); }
  if (mic.pid) task_end(&mic, SIGKILL_);
  if (speaker.pid) task_end(&speaker, SIGKILL_);
  listening = playing = speaker_broken = false; piece_len = piece_at = heard_len = 0;
}
