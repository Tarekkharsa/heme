/* Helper programs, and the jobs of the kernel. A program is started directly, never through a
   shell, and dies with everything it started when it takes too long or this program ends. */
#include "win.h"
#include <objbase.h>

const wchar_t *model_command, *ears_command, *voice_command, *hands_command, *needs_command;
bool sapi;

/* One argument, written so that the program reads back exactly this text. */
void quote(wchar_t** to, const wchar_t* a) {
  wchar_t* o = *to; bool plain = *a != 0;
  for (const wchar_t* c = a; *c; c++) if (*c == ' ' || *c == '\t' || *c == '"' || *c == '\n' || *c == '\v') plain = false;
  if (plain) { *to = wput(o, a); return; }
  *o++ = '"';
  for (;; a++) {
    size_t slashes = 0; while (*a == '\\') { slashes++; a++; }
    size_t n = *a == '"' ? slashes * 2 + 1 : *a ? slashes : slashes * 2; /* they only count before a quote */
    while (n--) *o++ = '\\';
    if (!*a) break;
    *o++ = *a;
  }
  *o++ = '"'; *o = 0; *to = o;
}

/* Finds the program: a path, or a name in PATH. Never the current folder, and never a batch file,
   since Windows would hand its arguments to a shell. */
static const char* locate(const wchar_t* name, wchar_t* full, size_t cap) {
  static const char sorry[] = "There is no program of that name.";
  size_t n = wlen(name); bool path = false, dot = false; wchar_t file[300];
  for (size_t i = 0; i < n; i++) if (name[i] == '\\' || name[i] == '/' || name[i] == ':') { path = true; dot = false; } else if (name[i] == '.') dot = true;
  if (!n || n > 290) return sorry;
  wchar_t* o = wput(file, name); if (!dot) wput(o, L".exe");
  size_t m = wlen(file); if (m < 4 || (!wsame(file + m - 4, L".exe") && !wsame(file + m - 4, L".com"))) return "Only programs (.exe) can be started, no scripts.";
  if (m >= 7 && wsame(file + m - 7, L"cmd.exe") && (m == 7 || file[m - 8] == '\\' || file[m - 8] == '/')) return "The command prompt is not started: it reads its arguments in its own way.";
  DWORD kind;
  if (path) {
    if (!GetFullPathNameW(file, (DWORD)cap, full, 0)) return sorry;
    kind = GetFileAttributesW(full); return kind == INVALID_FILE_ATTRIBUTES || kind & FILE_ATTRIBUTE_DIRECTORY ? sorry : 0;
  }
  DWORD size = GetEnvironmentVariableW(L"PATH", 0, 0); wchar_t* dirs = take((size + 1) * 2); GetEnvironmentVariableW(L"PATH", dirs, size + 1);
  const char* why = sorry;
  for (wchar_t* d = dirs; *d && why;) {
    size_t e = 0; while (d[e] && d[e] != ';') e++;
    wchar_t* s = d; size_t k = e; if (k > 1 && s[0] == '"' && s[k - 1] == '"') { s++; k -= 2; }
    if (k > 2 && s[1] == ':' && k + m + 2 < cap) {
      memcpy(full, s, k * 2); full[k] = 0; if (full[k - 1] != '\\') { full[k++] = '\\'; full[k] = 0; }
      wput(full + k, file); kind = GetFileAttributesW(full); if (kind != INVALID_FILE_ATTRIBUTES && !(kind & FILE_ATTRIBUTE_DIRECTORY)) why = 0;
    }
    d += e; if (*d) d++;
  }
  drop(dirs); return why;
}
LPWSTR* WINAPI CommandLineToArgvW(LPCWSTR, int*);
const char* command_check(const wchar_t* c) {
  int n = 0; wchar_t full[1000], **v = CommandLineToArgvW(c, &n);
  const char* why = !*c || !v || n < 1 ? "That is not a command." : locate(v[0], full, 1000); LocalFree(v); return why;
}

/* What runs now, so that it can be ended from the main thread. */
enum { RUNS = 12 };
static struct { HANDLE job; uint64_t until; bool late, ended; } runs[RUNS]; static SRWLOCK runs_lock = SRWLOCK_INIT;
static int enrol(HANDLE job, uint32_t seconds) {
  int at = -1; AcquireSRWLockExclusive(&runs_lock);
  for (int i = 0; i < RUNS && at < 0; i++) if (!runs[i].job) { at = i; runs[i].job = job; runs[i].until = GetTickCount64() + seconds * 1000; runs[i].late = runs[i].ended = false; }
  ReleaseSRWLockExclusive(&runs_lock); return at;
}
void jobs_stop(void) {
  AcquireSRWLockExclusive(&runs_lock);
  for (int i = 0; i < RUNS; i++) if (runs[i].job) { runs[i].ended = true; TerminateJobObject(runs[i].job, 1); }
  ReleaseSRWLockExclusive(&runs_lock);
}
static DWORD WINAPI watch(void* with) {
  (void)with;
  for (;;) {
    Sleep(200); uint64_t now = GetTickCount64(); AcquireSRWLockExclusive(&runs_lock);
    for (int i = 0; i < RUNS; i++) if (runs[i].job && now > runs[i].until) { runs[i].late = true; TerminateJobObject(runs[i].job, 1); }
    ReleaseSRWLockExclusive(&runs_lock);
  }
}

typedef struct { HANDLE to; const char* text; size_t len; } feed_t;
static DWORD WINAPI feed(void* with) {
  feed_t* f = with; size_t at = 0; DWORD n;
  while (at < f->len && WriteFile(f->to, f->text + at, (DWORD)(f->len - at > 65536 ? 65536 : f->len - at), &n, 0)) at += n;
  CloseHandle(f->to); return 0;
}
ran_t run(const wchar_t* command, const wchar_t* one_more, const void* in, size_t in_len, size_t cap, uint32_t seconds, bool with_errors, const char** why) {
  static volatile LONG watched; if (!InterlockedExchange(&watched, 1)) CloseHandle(thread(watch, 0));
  ran_t r = {0}; int argc = 0; wchar_t full[1000], **argv = CommandLineToArgvW(command, &argc);
  *why = !*command || !argv || argc < 1 ? "That is not a command." : locate(argv[0], full, 1000);
  if (*why) { LocalFree(argv); return r; }
  size_t size = (wlen(command) + (one_more ? wlen(one_more) : 0) + 1000) * 2 + 16; for (int i = 0; i < argc; i++) size += 4;
  wchar_t *line = take(size * 2), *o = line; quote(&o, full);
  for (int i = 1; i < argc; i++) { *o++ = ' '; quote(&o, argv[i]); }
  if (one_more) { *o++ = ' '; quote(&o, one_more); }
  LocalFree(argv);
  /* Only these three handles go to the program, and it lives inside a job from its first moment. */
  SECURITY_ATTRIBUTES pass = {sizeof pass, 0, TRUE}; HANDLE in_r = 0, in_w = 0, out_r = 0, out_w = 0, null = CreateFileW(L"NUL", GENERIC_WRITE, FILE_SHARE_WRITE | FILE_SHARE_READ, &pass, OPEN_EXISTING, 0, 0);
  CreatePipe(&in_r, &in_w, &pass, 0); CreatePipe(&out_r, &out_w, &pass, 0);
  SetHandleInformation(in_w, HANDLE_FLAG_INHERIT, 0); SetHandleInformation(out_r, HANDLE_FLAG_INHERIT, 0);
  HANDLE job = CreateJobObjectW(0, 0); JOBOBJECT_EXTENDED_LIMIT_INFORMATION limit = {0}; limit.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION;
  SetInformationJobObject(job, JobObjectExtendedLimitInformation, &limit, sizeof limit);
  HANDLE give[3] = {in_r, out_w, null}; uint8_t room[256]; SIZE_T need = sizeof room; STARTUPINFOEXW s = {0}; PROCESS_INFORMATION p = {0};
  s.StartupInfo.cb = sizeof s; s.StartupInfo.dwFlags = STARTF_USESTDHANDLES | STARTF_USESHOWWINDOW; s.StartupInfo.wShowWindow = SW_SHOWNORMAL;
  s.StartupInfo.hStdInput = in_r; s.StartupInfo.hStdOutput = out_w; s.StartupInfo.hStdError = with_errors ? out_w : null; s.lpAttributeList = (void*)room;
  int at = enrol(job, seconds); bool good = at >= 0 && in_r && out_r && null != INVALID_HANDLE_VALUE
    && InitializeProcThreadAttributeList(s.lpAttributeList, 1, 0, &need) && UpdateProcThreadAttribute(s.lpAttributeList, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST, give, sizeof give, 0, 0)
    && CreateProcessW(full, line, 0, 0, TRUE, CREATE_SUSPENDED | CREATE_NO_WINDOW | EXTENDED_STARTUPINFO_PRESENT | CREATE_UNICODE_ENVIRONMENT, 0, 0, &s.StartupInfo, &p);
  if (good && (!AssignProcessToJobObject(job, p.hProcess) || runs[at].ended)) { TerminateProcess(p.hProcess, 1); good = false; } /* what can't be stopped is not started */
  CloseHandle(in_r); CloseHandle(out_w); if (null != INVALID_HANDLE_VALUE) CloseHandle(null);
  drop(line);
  if (good) {
    feed_t f = {in_w, in, in_len}; HANDLE t = thread(feed, &f); if (!t) CloseHandle(in_w);
    ResumeThread(p.hThread); r.started = true; r.text = take(cap + 1); DWORD n;
    while (r.len <= cap && ReadFile(out_r, r.text + r.len, (DWORD)(cap + 1 - r.len), &n, 0) && n) r.len += n;
    if (r.len > cap) { r.len = cap; r.cut = true; }
    if (r.cut) TerminateJobObject(job, 1);
    WaitForSingleObject(p.hProcess, INFINITE); DWORD code = 1; GetExitCodeProcess(p.hProcess, &code); r.ended_well = code == 0;
    TerminateJobObject(job, 1); /* and what it left behind */
    if (t) { WaitForSingleObject(t, INFINITE); CloseHandle(t); }
  } else { *why = "The program could not be started."; CloseHandle(in_w); }
  if (p.hProcess) { CloseHandle(p.hProcess); CloseHandle(p.hThread); }
  if (at >= 0) { AcquireSRWLockExclusive(&runs_lock); runs[at].job = 0; r.late = runs[at].late; ReleaseSRWLockExclusive(&runs_lock); }
  CloseHandle(job); CloseHandle(out_r);
  if (r.started && r.late) *why = "It took too long and was stopped.";
  return r;
}
void lines_only(char* s, size_t* n) { size_t o = 0; for (size_t i = 0; i < *n; i++) if (s[i] != '\r' || (i + 1 < *n && s[i + 1] != '\n')) s[o++] = s[i]; *n = o; }

/* The model: any program that reads a prompt and writes a reply. One at a time. */
typedef struct { uint32_t age, id; char kind[16]; size_t len; char text[]; } job_t;
static volatile LONG thinking;
static DWORD WINAPI think(void* with) {
  job_t* j = with; const char* why; ran_t r = run(model_command, 0, j->text, j->len, 1 << 18, 300, false, &why);
  if (!r.started) { static const char sorry[] = "FAIL Its program didn't start."; post(I_MODEL, j->age, 0, 0, sorry, sizeof sorry - 1); }
  else if (r.late || !r.ended_well) { /* its last words, or how it ended */
    static char sorry[420]; size_t n = 5, at = 0; memcpy(sorry, "FAIL ", 5);
    while (at < r.len && (uint8_t)r.text[at] <= ' ') at++;
    while (at < r.len && n < 400 && r.text[at] != '\r' && r.text[at] != '\n') sorry[n++] = r.text[at++];
    const char* how = r.late ? "It took too long and was stopped." : "Its program reported a failure."; if (n == 5 || r.late) { n = 5 + str_len(how); memcpy(sorry + 5, how, n - 5); }
    post(I_MODEL, j->age, 0, 0, sorry, n);
  }
  else { lines_only(r.text, &r.len); post(I_MODEL, j->age, 0, 0, r.text, r.len); }
  drop(r.text); drop(j); InterlockedExchange(&thinking, 0); return 0;
}
void model_start(uint32_t len) {
  if (InterlockedExchange(&thinking, 1)) return;
  job_t* j = take(sizeof *j + len + 1); j->age = age; j->len = len; memcpy(j->text, kernel_at(&K, K.buf), len);
  HANDLE t = thread(think, j); if (t) CloseHandle(t); else { drop(j); thinking = 0; }
}

/* A speed as a factor, such as 1.2, or in percent. 0 when it is neither. */
static uint32_t percent(const char* s, size_t n) {
  uint32_t v = 0, after = 0; bool dot = false;
  if (!n || n > 6) return 0;
  for (size_t i = 0; i < n; i++) {
    if (s[i] == '.' && !dot) dot = true;
    else if (s[i] < '0' || s[i] > '9') return 0;
    else if (after < 2) { v = v * 10 + (uint32_t)(s[i] - '0'); after += dot; }
  }
  if (dot || v < 10) for (; after < 2; after++) v *= 10;
  return v;
}
/* `VOICE SPEED\n` + text. */
static const char* say(job_t* j, void** wav, size_t* len) {
  size_t n = 0; while (n < j->len && j->text[n] != '\n') n++;
  size_t s = n, from = n < j->len ? n + 1 : n; while (s && j->text[s - 1] != ' ') s--;
  uint32_t speed = percent(j->text + s, n - s); size_t name = speed ? s ? s - 1 : 0 : n;
  wchar_t *voice = wide(j->text, name), *text = wide(j->text + from, j->len - from);
  bool good = speak(voice, speed ? speed : 100, text, wav, len); drop(voice); drop(text);
  return good ? 0 : "Windows has no voice that can say it.";
}
static volatile LONG busy; static SRWLOCK one_deed = SRWLOCK_INIT;
static DWORD WINAPI work(void* with) {
  job_t* j = with; const char* why = 0; char* text = 0; size_t len = 0; bool good = false;
  /* Opening things wants a thread of its own kind; a voice that speaks into a file waits for others. */
  CoInitializeEx(0, same(j->kind, "voice") ? COINIT_MULTITHREADED : COINIT_APARTMENTTHREADED);
  const wchar_t* command = same(j->kind, "ears") ? ears_command : same(j->kind, "voice") ? voice_command : same(j->kind, "needs") ? needs_command : 0;
  if (same(j->kind, "offers")) { text = hands_offers(); len = str_len(text); good = true; }
  else if (same(j->kind, "do")) { AcquireSRWLockExclusive(&one_deed); text = hands_do(j->text, &good); ReleaseSRWLockExclusive(&one_deed); len = str_len(text); }
  else if (command) {
    bool sound = same(j->kind, "voice"); ran_t r = run(command, 0, j->text, j->len, sound ? 6 << 20 : 1 << 18, sound || same(j->kind, "ears") ? 120 : 30, false, &why);
    text = r.text; len = r.len; good = r.started && r.ended_well && !r.cut && !why;
    if (!good && !why) why = r.cut ? "The helper program said too much." : len ? 0 : "The helper program failed.";
    if (!sound && text) lines_only(text, &len);
  }
  else if (same(j->kind, "voice") && sapi) { why = say(j, (void**)&text, &len); good = !why; }
  else if (same(j->kind, "needs")) good = true;
  else why = "This device has no helper program for that.";
  if (why) post(I_JOB, j->age, j->id, 0, why, str_len(why)); else post(I_JOB, j->age, j->id, good, text, len);
  drop(text); drop(j); CoUninitialize(); InterlockedDecrement(&busy); SetEvent(wake); return 0;
}
void jobs_take(void) {
  while (busy < 6) {
    uint32_t len = 0, at = 0, id = 0;
    if (!ok(kernel_job_out(&K, &len)) || !len) return;
    const char* s = (const char*)kernel_at(&K, K.buf);
    while (at < len && s[at] >= '0' && s[at] <= '9') id = id * 10 + (uint32_t)(s[at++] - '0');
    if (at < len && s[at] == ' ') at++;
    job_t* j = take(sizeof *j + len + 1); j->age = age; j->id = id;
    for (uint32_t k = 0; at < len && s[at] != '\n'; at++) if (k < 15) j->kind[k++] = s[at];
    if (at < len) at++;
    j->len = len - at; memcpy(j->text, s + at, j->len);
    InterlockedIncrement(&busy); HANDLE t = thread(work, j);
    if (t) { CloseHandle(t); continue; }
    InterlockedDecrement(&busy); drop(j);
    if (!ok(kernel_job_in(&K, id, 0, "It could not be started.", 24))) return;
  }
}
