/* The Windows body: one window, or only a tray icon. No installer, no C library, one file. */
#include "win.h"
#include <dpapi.h>
#include <shellapi.h>
#include <shlobj.h>
#include <knownfolders.h>

kernel_t K;
uint32_t age = 1;
HANDLE wake;
bool quiet;

/* What other threads learned, oldest first. */
static SRWLOCK queue_lock = SRWLOCK_INIT;
static item_t *first, **last = &first;
static volatile LONG64 waiting;
size_t posted(void) { return (size_t)waiting; }
void post(what_t what, uint32_t its_age, uint32_t id, uint32_t status, const void* data, size_t len) {
  item_t* i = take(sizeof *i + len);
  i->what = what; i->age = its_age; i->id = id; i->status = status; i->len = (uint32_t)len;
  if (len) memcpy(i->data, data, len);
  AcquireSRWLockExclusive(&queue_lock);
  *last = i; last = &i->next; waiting += (LONG64)len + 64;
  ReleaseSRWLockExclusive(&queue_lock);
  SetEvent(wake);
}
static item_t* next_item(void) {
  AcquireSRWLockExclusive(&queue_lock);
  item_t* i = first;
  if (i) { first = i->next; if (!first) last = &first; waiting -= (LONG64)i->len + 64; }
  ReleaseSRWLockExclusive(&queue_lock);
  return i;
}

/* Words for the person. When the output goes to a file or a pipe, they go there. */
static HANDLE console(void) {
  HANDLE h = GetStdHandle(STD_OUTPUT_HANDLE);
  if (h && h != INVALID_HANDLE_VALUE) return h;
  if (!AttachConsole(ATTACH_PARENT_PROCESS)) return 0;
  return CreateFileW(L"CONOUT$", GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, 0, OPEN_EXISTING, 0, 0);
}
static bool print(const wchar_t* s) {
  HANDLE h = console(); DWORD n;
  if (!h || h == INVALID_HANDLE_VALUE) return false;
  char* t = narrow(s); bool good = WriteFile(h, t, (DWORD)str_len(t), &n, 0) && WriteFile(h, "\r\n", 2, &n, 0);
  drop(t); return good;
}
/* A message box has its own loop; the timer keeps Heme going behind it. */
static int box(const wchar_t* s, UINT how) {
  if (window) SetTimer(window, 1, 15, 0);
  int r = MessageBoxW(window, s, L"Heme", how | MB_SETFOREGROUND);
  if (window) KillTimer(window, 1);
  return r;
}
void explain(const wchar_t* s) { if (!print(s)) box(s, MB_ICONINFORMATION); }
bool agree(const wchar_t* s) { return box(s, MB_YESNO | MB_ICONQUESTION | MB_DEFBUTTON2) == IDYES; }

/* The ledger. It holds the circle's secret, so on the disk it is sealed for this Windows user. An
   unsealed one, from another kind of Heme, is read too, and sealed when it is next saved. */
static wchar_t ledger[1100], partial[1110], locked[1110], damaged[1110];
static HANDLE lock;
static const char seal[8] = {'H', 'E', 'M', 'E', 'W', 'I', 'N', '1'};
static bool store(void) {
  DATA_BLOB in = {(DWORD)K.saved_len, K.saved}, out = {0, 0}; DWORD n = 0, m = 0;
  if (!CryptProtectData(&in, L"Heme ledger", 0, 0, 0, CRYPTPROTECT_UI_FORBIDDEN, &out)) return false;
  HANDLE f = CreateFileW(partial, GENERIC_WRITE, 0, 0, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, 0);
  bool good = f != INVALID_HANDLE_VALUE;
  if (good) {
    good = WriteFile(f, seal, sizeof seal, &n, 0) && n == sizeof seal && WriteFile(f, out.pbData, out.cbData, &m, 0) && m == out.cbData && FlushFileBuffers(f);
    good = CloseHandle(f) && good;
    /* A virus scanner or a backup may be reading the old one just now. */
    for (int i = 0; good && !MoveFileExW(partial, ledger, MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH); i++) if (i < 10) Sleep(10); else good = false;
  }
  LocalFree(out.pbData);
  return good;
}
/* False when there is a ledger that can't be read. Then nothing may be written over it. */
static bool restore(void) {
  HANDLE f = CreateFileW(ledger, GENERIC_READ, FILE_SHARE_READ, 0, OPEN_EXISTING, 0, 0);
  if (f == INVALID_HANDLE_VALUE) { DWORD e = GetLastError(); return e == ERROR_FILE_NOT_FOUND; }
  LARGE_INTEGER size; DWORD n = 0; bool good = false;
  if (GetFileSizeEx(f, &size) && size.QuadPart <= LEDGER_MAX + (1 << 20)) {
    uint8_t* b = take((size_t)size.QuadPart);
    if (ReadFile(f, b, (DWORD)size.QuadPart, &n, 0) && n == size.QuadPart) {
      DATA_BLOB in = {n - 8, b + 8}, out = {0, 0};
      if (n < 8 || memcmp(b, seal, 8)) { if (n <= K.saved_cap) { memcpy(K.saved, b, n); K.saved_len = n; good = true; } }
      else if (CryptUnprotectData(&in, 0, 0, 0, 0, CRYPTPROTECT_UI_FORBIDDEN, &out)) {
        if (out.cbData <= K.saved_cap) { memcpy(K.saved, out.pbData, out.cbData); K.saved_len = out.cbData; good = true; }
        SecureZeroMemory(out.pbData, out.cbData); LocalFree(out.pbData);
      }
    }
    drop(b);
  }
  CloseHandle(f);
  return good;
}
void save_now(void) { if (ok(kernel_save(&K))) store(); }

void quit(int code) {
  tray_remove(); jobs_stop();
  ExitProcess((UINT)code);
}

/* Minutes east of UTC, now. */
static int32_t zone_now(void) {
  TIME_ZONE_INFORMATION z; DWORD d = GetTimeZoneInformation(&z);
  return -(int32_t)(z.Bias + (d == TIME_ZONE_ID_DAYLIGHT ? z.DaylightBias : d == TIME_ZONE_ID_STANDARD ? z.StandardBias : 0));
}
static uint64_t utc_ms(void) {
  FILETIME t; GetSystemTimeAsFileTime(&t);
  uint64_t v = ((uint64_t)t.dwHighDateTime << 32 | t.dwLowDateTime) / 10000;
  return v > 11644473600000ull ? v - 11644473600000ull : 0;
}
static uint64_t born_utc, born_at;
/* Windows' own language, so that Heme speaks it from the first screen; what the person says wins. Any other is left to them. */
static const char* language(void) {
  switch (GetUserDefaultUILanguage() & 0x3ff) { case 0x09: return "@language en"; case 0x01: return "@language ar"; case 0x07: return "@language de"; case 0x0c: return "@language fr"; case 0x0a: return "@language es"; }
  return "@language ";
}
/* Fresh randomness for every start: a restarted kernel must not repeat what it used before. */
static bool born(bool crashed, uint32_t* result) {
  K.seeded = random_bytes(K.seed, 32); K.zone = zone_now(); born_utc = utc_ms(); born_at = GetTickCount64();
  return kernel_start(&K, born_utc + (int64_t)K.zone * 60000, crashed, result) && kernel_note(&K, language());
}
static bool dial_due = true;
static void forget(void) { age++; link_drop(); jobs_stop(); sound_drop(); window_reset(); dial_due = true; }
bool ok(bool worked) {
  if (worked) return true;
  forget();
  do if (kernel_hopeless(&K, GetTickCount64())) { tray_remove(); explain(L"Heme keeps crashing, so it stopped. The ledger is untouched."); quit(3); } while (!born(true, 0));
  return false;
}

/* The kernel keeps time from its start. When the zone or the clock was changed it needs a new
   start; that waits until nobody has typed for a while. */
static uint64_t touched_at;
static void check_clock(uint64_t now) {
  static uint64_t next;
  if (now < next || now - touched_at < 10000) return;
  next = now + 5000;
  int64_t off = (int64_t)(utc_ms() - born_utc) - (int64_t)(now - born_at);
  if (zone_now() == K.zone && off < 60000 && off > -60000) return;
  if (!ok(kernel_save(&K))) return;
  store(); forget(); ok(born(false, 0));
}

static bool due = true, beating; static uint64_t drew_at, beat_at, ticked, t0, charged; static uint32_t rest;
void soon(void) { due = true; touched_at = GetTickCount64(); }
static void arrived(uint64_t now) {
  for (item_t* i; (i = next_item());) {
    if (i->age == age) switch (i->what) {
      case I_NET: ok(kernel_net_in(&K, i->id, i->status, i->data, i->len)); break;
      case I_MODEL: ok(kernel_reply(&K, i->data, i->len)); break;
      case I_JOB: ok(kernel_job_in(&K, i->id, i->status, i->data, i->len)); break;
      case I_HEAR: ok(kernel_hear(&K, i->data, i->len)); break;
      case I_NOTE: ok(kernel_note(&K, (char*)i->data)); break;
      default: link_item(i, now);
    }
    drop(i);
  }
}
/* The kernel makes the sound and shows the card. Whoever works in another window also gets a note at the
   tray, which opens Heme when it is pressed. */
static void ring(bool now) {
  static bool was; bool begins = now && !was; uint32_t n = 0; was = now;
  if (!begins || GetForegroundWindow() == window || !ok(kernel_rings(&K, &n)) || !n) return;
  /* "words TITLE ..." and then the first that is due: "KEY AT 0 TEXT", with tabs between them. */
  const char *s = (const char*)kernel_at(&K, K.buf), *end = s + n, *title = 0, *text = 0; size_t title_len = 0, text_len = 0; int tabs = 0, line = 0;
  for (const char* c = s; c < end && line < 2; c++) {
    if (*c == '\n') { line++; tabs = 0; }
    else if (*c == '\t') { tabs++; if (!line && tabs == 1) title = c + 1; if (line && tabs == 3) text = c + 1; }
    else if (!line && tabs == 1) title_len++;
    else if (line && tabs == 3) text_len++;
  }
  if (!title || !text) return;
  wchar_t *a = wide(title, title_len), *b = wide(text, text_len); tray_balloon(a, b); drop(a); drop(b);
}
/* A message from somebody (a line whose key begins with "letter-") while Heme runs and another window is in front: a note
   at the tray, once each. What came while Heme was in front was seen there. */
static void letters(void) {
  static char told[32][24]; static int told_n;
  uint32_t n = 0;
  if (!ok(kernel_rings(&K, &n)) || !n) return;
  /* The first line holds the words for the body; the title of messages is its tenth field. */
  const char *s = (const char*)kernel_at(&K, K.buf), *end = s + n, *title = 0; size_t title_len = 0;
  char now[32][24]; int now_n = 0; bool front = GetForegroundWindow() == window;
  for (const char* line = s; line < end; ) {
    const char* stop = line; while (stop < end && *stop != '\n') stop++;
    const char* f[4] = {line}; size_t fl[4] = {0}; int k = 0;
    for (const char* c = line; c < stop; c++) { if (*c == '\t') { if (++k < 4) f[k] = c + 1; else if (line == s && k == 9) title = c + 1; } else if (k < 4) fl[k]++; else if (line == s && k == 9) title_len++; }
    if (line != s && k >= 3 && fl[0] > 7 && fl[0] < 24 && !memcmp(f[0], "letter-", 7) && now_n < 32) {
      memcpy(now[now_n], f[0], fl[0]); now[now_n][fl[0]] = 0;
      bool was = false; for (int i = 0; i < told_n; i++) was |= same(told[i], now[now_n]);
      if (!was && !front) { wchar_t *a = title && title_len ? wide(title, title_len) : wide("Heme", 4), *b = wide(f[3], (size_t)(stop - f[3])); tray_balloon(a, b); drop(a); drop(b); }
      now_n++;
    }
    line = stop + 1;
  }
  memcpy(told, now, sizeof now); told_n = now_n;
}
void beat(void) {
  uint64_t now = GetTickCount64();
  if (beating || !K.h || (!due && now == beat_at)) return;
  beating = true; due = false; beat_at = now;
  arrived(now); link_tick(now); check_clock(now); tray_tick(now);
  if (!charged || now - charged > 50000) {
    SYSTEM_POWER_STATUS s; bool has = GetSystemPowerStatus(&s) && s.BatteryFlag < 128 && s.BatteryLifePercent <= 100; /* 128 is no battery, 255 unknown */
    charged = now; ok(kernel_battery(&K, has ? s.BatteryLifePercent : 0, !has ? 0 : s.ACLineStatus == 1 ? 2 : 1));
  }
  static uint64_t looked, had[2];
  if (!looked || now - looked > 10000) {
    /* Windows doesn't say how long anybody waited, so what counts is how little is left of each. */
    FILETIME idle, kern, user; MEMORYSTATUSEX m = {.dwLength = sizeof m}; uint32_t cpu = 0, memory = 0;
    if (GetSystemTimes(&idle, &kern, &user)) {
#define BOTH(t) ((uint64_t)(t).dwHighDateTime << 32 | (t).dwLowDateTime)
      uint64_t none = BOTH(idle), all = BOTH(kern) + BOTH(user), done = all - had[1];
      if (looked && done) { uint64_t busy = 100 - (none - had[0]) * 100 / done; cpu = busy <= 60 ? 0 : busy > 100 ? 100 : (uint32_t)(busy - 60) * 5 / 2; }
      had[0] = none; had[1] = all;
    }
    if (GlobalMemoryStatusEx(&m) && m.dwMemoryLoad > 80) memory = (m.dwMemoryLoad - 80) * 5;
    looked = now; ok(kernel_strain(&K, cpu, memory, 0));
  }
  uint32_t want = 0, len = 0; rest = 0;
  ticked = now - t0 > ticked ? now - t0 : ticked + 1; /* two rounds may share a millisecond */
  if (!ok(kernel_tick(&K, ticked, &want))) { beating = false; due = true; return; }
  uint32_t mine = age;
  if (want & DREW) { drew_at = now; window_paint(); reader_drew(); }
#define STILL (mine == age)
  if (STILL && want & WANT_SAVE) { static bool told; if (ok(kernel_save(&K)) && !store() && !told) { told = true; ok(kernel_note(&K, "@keep.disk")); } }
  if (STILL && want & WANT_MODEL) { if (ok(kernel_outbox(&K, &len)) && len && model_command) model_start(len); }
  if (dial_due || (STILL && want & WANT_DIAL)) { dial_due = false; link_dial(now); }
  if (STILL && want & WANT_LINK) link_send();
  if (STILL && want & WANT_NET) net_take();
  if (STILL && want & WANT_JOB) jobs_take();
  if (STILL) { sound_listen(want & WANT_LISTEN); sound_play(want & WANT_PLAY); }
  if (STILL) ring(want & RINGING);
  if (STILL && want & WANT_RINGS) letters();
  if (STILL && want & WANT_OPEN && ok(kernel_open(&K, &len)) && len && !hands_off && IsWindowVisible(window)) {
    const char* at = (const char*)kernel_at(&K, K.buf);
    if (len > 5 && !memcmp(at, "copy:", 5)) window_copy(at + 5, len - 5); else hands_open(at, len);
  }
  if (STILL && want & WANT_OFF) { save_now(); quit(0); }
  if (STILL && !quiet) window_letters();
  if (STILL) reader_tick(now);
  if (STILL) ok(kernel_rest(&K, &rest));
  beating = false;
}

/* heme:// links. Windows is only told about them when the person says so. */
static const wchar_t scheme[] = L"Software\\Classes\\heme";
static wchar_t* link_command(void) {
  static wchar_t me[1200], line[1300];
  GetModuleFileNameW(0, me, 1100);
  wput(wput(wput(line, L"\""), me), L"\" --link \"%1\"");
  return line;
}
bool links_on(void) {
  wchar_t v[1300]; DWORD n = sizeof v;
  return RegGetValueW(HKEY_CURRENT_USER, L"Software\\Classes\\heme\\shell\\open\\command", 0, RRF_RT_REG_SZ, 0, v, &n) == 0 && wsame(v, link_command());
}
void links_ask(void) {
  if (links_on()) { if (agree(L"Stop opening heme:// invitations with this program?")) RegDeleteTreeW(HKEY_CURRENT_USER, scheme); return; }
  if (!agree(L"Open heme:// invitations with this program?\n\nA click on one then starts Heme, which still asks before it joins anything. This is remembered for your Windows user only and can be undone in the same place.")) return;
  const wchar_t* c = link_command();
  bool good = !RegSetKeyValueW(HKEY_CURRENT_USER, scheme, 0, REG_SZ, L"URL:Heme invitation", 40)
    && !RegSetKeyValueW(HKEY_CURRENT_USER, scheme, L"URL Protocol", REG_SZ, L"", 2)
    && !RegSetKeyValueW(HKEY_CURRENT_USER, L"Software\\Classes\\heme\\shell\\open\\command", 0, REG_SZ, c, (DWORD)(wlen(c) + 1) * 2);
  if (!good) explain(L"Windows did not accept that.");
}

/* An invitation, from the command line, a browser or a second start. It is a secret and foreign text. */
static wchar_t invitation[2048]; static bool from_browser;
void invited(const wchar_t* s, bool by_browser) {
  size_t n = wlen(s); bool good = n > 0 && n < 2000;
  for (size_t i = 0; i < n; i++) if (s[i] <= 32 || s[i] >= 127 || s[i] == '"' || s[i] == '\\' || s[i] == '<' || s[i] == '>') good = false;
  if (!good) { ok(kernel_note(&K, "That is not an invitation to a circle.")); return; }
  wchar_t* o = invitation;
  if (s[0] == 'h' && s[1] == 'e' && s[2] == 'm' && s[3] == 'e' && s[4] == ':') { s += 5; if (s[0] == '/') o = wput(o, L"http:"); }
  wput(o, s); from_browser = by_browser;
  PostMessageW(window, WM_ASK, 0, 0);
}
void join_ask(void) {
  static bool asking;
  if (!invitation[0] || asking) return;
  asking = true;
  wchar_t text[700], host[260]; const wchar_t* h = invitation; size_t n = 0;
  for (const wchar_t* c = invitation; *c && *c != '#'; c++) if (c[0] == ':' && c[1] == '/' && c[2] == '/') { h = c + 3; break; }
  while (h[n] && h[n] != '/' && h[n] != '#' && n < 200) { host[n] = h[n]; n++; }
  host[n] = 0;
  wchar_t* o = wput(text, from_browser ? L"A link asks this computer to join a circle through " : L"Join a circle through ");
  o = wput(wput(o, host), L"?\n\nThe devices of a circle share everything in Heme. Say yes only if you made this invitation yourself, just now.");
  if (agree(text)) { char* s = narrow(invitation); ok(kernel_join(&K, s)); SecureZeroMemory(s, str_len(s)); drop(s); }
  SecureZeroMemory(invitation, sizeof invitation); asking = false; soon();
}

/* One Heme for each ledger. The first holds a file open and writes its window into it; a second
   one asks the first to show itself, hands over an invitation, and leaves. */
static bool alone(const wchar_t* link, bool by_browser) {
  lock = CreateFileW(locked, GENERIC_READ | GENERIC_WRITE, FILE_SHARE_READ, 0, CREATE_ALWAYS, FILE_FLAG_DELETE_ON_CLOSE, 0);
  if (lock != INVALID_HANDLE_VALUE) return true;
  if (GetLastError() != ERROR_SHARING_VIOLATION) { explain(L"Heme can't write to the folder of its ledger."); ExitProcess(1); }
  uint64_t at = 0; DWORD n = 0; wchar_t name[32] = {0};
  for (int i = 0; i < 50 && !at; i++) { /* the other one may just be starting */
    HANDLE f = CreateFileW(locked, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, 0, OPEN_EXISTING, 0, 0);
    if (f != INVALID_HANDLE_VALUE) { if (!ReadFile(f, &at, 8, &n, 0) || n != 8) at = 0; CloseHandle(f); }
    if (!at) Sleep(100);
  }
  HWND w = (HWND)(uintptr_t)at; DWORD pid = 0;
  if (at && GetClassNameW(w, name, 32) && wsame(name, L"Heme") && GetWindowThreadProcessId(w, &pid)) {
    AllowSetForegroundWindow(pid);
    COPYDATASTRUCT c = {by_browser ? 2 : 1, link ? (DWORD)(wlen(link) + 1) * 2 : 0, (void*)link};
    SendMessageTimeoutW(w, WM_COPYDATA, 0, (LPARAM)&c, SMTO_ABORTIFHUNG, 5000, 0);
  } else explain(L"Heme is already running with this ledger.");
  return false;
}

static const wchar_t help[] =
  L"heme [options]\r\n\r\n"
  L"  --quiet            no window, only an icon in the tray\r\n"
  L"  --full             start with the whole screen\r\n"
  L"  --ledger FILE      where everything is kept (%LOCALAPPDATA%\\Heme\\ledger)\r\n"
  L"  --hub ADDRESS      the hub for a circle started here: HOST:PORT or https://HOST\r\n"
  L"  --join LINK        join the circle of an invitation, after asking\r\n"
  L"  --links            offer to open heme:// invitations with this program\r\n"
  L"  --no-net           no web requests\r\n"
  L"  --no-hands         other devices can't have anything done here\r\n"
  L"  --allow-commands   adds the action run_command, which always asks\r\n"
  L"  --model COMMAND    answers the agent: reads a prompt, writes a reply\r\n"
  L"  --ears COMMAND     turns a WAV file into words\r\n"
  L"  --voice COMMAND    turns words into a WAV file (Windows' own voice, if it has one)\r\n"
  L"  --hands COMMAND    more actions: started with `offers` or `do` as its last argument\r\n"
  L"  --needs COMMAND    lists what waits for you\r\n"
  L"  --selftest         check that this machine computes what the others do\r\n\r\n"
  L"A COMMAND is a program (.exe) and its arguments. No shell reads it.";

static bool hub_good(const wchar_t* s) {
  const wchar_t* c = s; if (wlen(s) > 250) return false;
  for (; *c; c++) if (*c <= 32 || *c >= 127) return false;
  if (wfind(s, L"https://") == s) return s[8] != 0;
  while (c > s && c[-1] >= '0' && c[-1] <= '9') c--;
  return *c && c > s + 1 && c[-1] == ':';
}
static void command_option(const wchar_t* name, const wchar_t* c) {
  const char* why = c ? command_check(c) : 0; wchar_t line[400], *w;
  if (!why) return;
  w = wide(why, str_len(why)); wput(wput(wput(line, name), L": "), w); explain(line); ExitProcess(2);
}

static void places(const wchar_t* path) {
  if (path) { if (!GetFullPathNameW(path, 1000, ledger, 0)) ExitProcess(2); }
  else {
    PWSTR home = 0;
    if (SHGetKnownFolderPath(&FOLDERID_LocalAppData, 0, 0, &home) || wlen(home) > 1000) { explain(L"Windows does not say where to keep the ledger. Use --ledger FILE."); ExitProcess(1); }
    wchar_t* o = wput(wput(ledger, home), L"\\Heme"); CreateDirectoryW(ledger, 0); wput(o, L"\\ledger"); CoTaskMemFree(home);
  }
  wput(wput(partial, ledger), L".new"); wput(wput(locked, ledger), L".lock"); wput(wput(damaged, ledger), L".damaged");
}

/* Browsers put a link into the command line. Whatever stands in it must not become an option, so
   everything after --link is that link. */
static wchar_t* browser_link(void) {
  wchar_t* c = GetCommandLineW();
  if (*c == '"') { c++; while (*c && *c != '"') c++; if (*c) c++; } else while (*c && *c != ' ') c++;
  while (*c == ' ') c++;
  if (wfind(c, L"--link ") != c) return 0;
  c += 7; if (*c == '"') c++;
  size_t n = wlen(c); if (n && c[n - 1] == '"') c[n - 1] = 0;
  return c;
}

__attribute__((used)) void start(void) {
  SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_SYSTEM32); /* never a library that lies beside this file */
  HeapSetInformation(0, HeapEnableTerminationOnCorruption, 0, 0);
  int argc = 0; wchar_t** argv = CommandLineToArgvW(GetCommandLineW(), &argc);
  const wchar_t *path = 0, *link = browser_link(); bool test = false, no_net = false, full = false, links = false, by_browser = link != 0;
  char* hub = 0;
  for (int i = 1; i < argc && !by_browser; i++) {
    const wchar_t* a = argv[i]; bool more = i + 1 < argc;
    if (wsame(a, L"--ledger") && more) path = argv[++i];
    else if (wsame(a, L"--model") && more) model_command = argv[++i];
    else if (wsame(a, L"--ears") && more) ears_command = argv[++i];
    else if (wsame(a, L"--voice") && more) voice_command = argv[++i];
    else if (wsame(a, L"--hands") && more) hands_command = argv[++i];
    else if (wsame(a, L"--needs") && more) needs_command = argv[++i];
    else if (wsame(a, L"--join") && more) link = argv[++i];
    else if (wsame(a, L"--hub") && more) { if (!hub_good(argv[++i])) { explain(L"--hub needs HOST:PORT or https://HOST"); ExitProcess(2); } hub = narrow(argv[i]); }
    else if (wsame(a, L"--no-net")) no_net = true;
    else if (wsame(a, L"--no-hands")) hands_off = "Hands are switched off on this computer.";
    else if (wsame(a, L"--allow-commands")) commands_allowed = true;
    else if (wsame(a, L"--quiet")) quiet = true;
    else if (wsame(a, L"--full")) full = true;
    else if (wsame(a, L"--links")) links = true;
    else if (wsame(a, L"--selftest")) test = true;
    else { explain(help); ExitProcess(wsame(a, L"--help") ? 0 : 2); }
  }
  wake = CreateEventW(0, FALSE, FALSE, 0);
  K.saved_cap = LEDGER_MAX; K.saved = VirtualAlloc(0, K.saved_cap, MEM_RESERVE | MEM_COMMIT, PAGE_READWRITE);
  /* The pixels live in the kernel's memory: room for the biggest screen, twice, since a second
     screen may be plugged in later. */
  size_t screen = (size_t)GetSystemMetrics(SM_CXVIRTUALSCREEN) * (size_t)GetSystemMetrics(SM_CYVIRTUALSCREEN) * 4;
  K.arena_size = (256u << 20) + (screen * 2 & ~(size_t)65535);
  K.arena = VirtualAlloc(0, K.arena_size, MEM_RESERVE | MEM_COMMIT, PAGE_READWRITE);
  if (!K.arena || !K.saved || !wake) { explain(L"There is not enough memory."); ExitProcess(1); }
#if defined(__aarch64__)
  K.name = "Windows arm64";
#else
  K.name = "Windows x86-64";
#endif
  if (test) {
    uint64_t h, a = GetTickCount64(); char line[120];
    if (!kernel_selftest(&K, &h)) put_str(put_str(line, "HEME selftest trapped: "), K.trap);
    else { char* o = put_hex(put_str(line, "HEME selftest "), h); o = put_num(put_str(o, " in "), GetTickCount64() - a); put_str(o, " ms"); }
    explain(wide(line, str_len(line))); ExitProcess(K.trap != 0);
  }
  command_option(L"--model", model_command); command_option(L"--ears", ears_command); command_option(L"--voice", voice_command);
  command_option(L"--hands", hands_command); command_option(L"--needs", needs_command);
  places(path);
  if (!alone(link, by_browser)) ExitProcess(0);
  if (!restore()) { explain(L"The ledger can't be opened. It may belong to another Windows user or another computer. It is left as it is. To get your things back, start with another file (--ledger FILE) and join your circle from another of your devices: everything comes back from there."); ExitProcess(4); }
  CoInitializeEx(0, COINIT_APARTMENTTHREADED);
  net_start();
  HANDLE token; DWORD raised = 0, level = 0, n = 0; /* an administrator's hands would be too strong for a phone */
  if (OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token)) {
    union { TOKEN_MANDATORY_LABEL label; uint8_t room[80]; } l;
    if (GetTokenInformation(token, TokenIntegrityLevel, &l, sizeof l, &n)) level = *GetSidSubAuthority(l.label.Label.Sid, 0);
    if (!GetTokenInformation(token, TokenElevation, &raised, sizeof raised, &n)) raised = 1;
    CloseHandle(token);
  }
  if (raised && level >= SECURITY_MANDATORY_HIGH_RID && !hands_off) hands_off = "Heme runs as administrator there, so its hands are off. Start it normally to use them.";
  sapi = !voice_command && speak_can();
  K.powers = (quiet ? 0 : POWER_LETTERS) | (model_command != 0) | (no_net ? 0 : 2) | (ears_command ? 4 : 0) | (voice_command || sapi ? 8 : 0) | (hands_off ? 0 : 16) | (hands_off ? 0 : POWER_WEB | POWER_COPY) | (sound_has(true) ? 32 : 0) | (sound_has(false) ? 64 : 0);
  K.hub = hub; K.cols = 100; K.rows = 30;
  window_make();
  uint64_t at = (uint64_t)(uintptr_t)window; WriteFile(lock, &at, 8, &n, 0);
  uint32_t result = 0; t0 = GetTickCount64() - 1;
  if (!quiet) window_size();
  ok(born(false, &result));
  if (result == 2) CopyFileW(ledger, damaged, FALSE); /* the kernel starts a new one over it */
  window_reset();
  if (quiet) tray_add(); else { window_show(); if (full) window_full(); }
  if (link) { invited(link, by_browser); wchar_t* c = GetCommandLineW(); SecureZeroMemory(c, wlen(c) * 2); SecureZeroMemory((void*)link, wlen(link) * 2); } /* others can read a command line */
  if (links) links_ask();
  for (;;) {
    MSG m;
    while (PeekMessageW(&m, 0, 0, 0, PM_REMOVE)) {
      if (m.message == WM_QUIT) quit(0);
      TranslateMessage(&m); DispatchMessageW(&m);
    }
    beat();
    /* As long as the kernel says, and a second at most, for the hub, the tray and the clock. Keys,
       the hub's words and answers wake it at once. */
    uint64_t now = GetTickCount64(), most = rest < 1000 ? rest : 1000;
    DWORD wait = due || now - beat_at >= most ? 0 : (DWORD)(most - (now - beat_at));
    if (!window_visible() && !due && wait < 500 && rest < 500) wait = 500; /* nobody sees what moves */
    if (MsgWaitForMultipleObjectsEx(1, &wake, wait, QS_ALLINPUT, MWMO_INPUTAVAILABLE) == WAIT_OBJECT_0) due = true;
    now = GetTickCount64();
    if (K.h && now - t0 > ticked) ok(kernel_now(&K, now - t0));
  }
}
