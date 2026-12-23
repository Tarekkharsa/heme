/* What another device of the circle may have done here. Every action has a name; nothing outside
   this list exists. Who may use which is decided in the kernel, by the risk written here:
     look  only reads
     safe  can be undone with a click, takes nothing with it that a stranger could have chosen
     ask   the person must say yes to the exact words, on a card
   Input never goes to a window that runs as administrator, to the lock screen or a security
   question, to Heme itself (where it could press "allow"), or to a window that starts programs. */
#include "win.h"
#include <shellapi.h>
#include <shlobj.h>
#include <shobjidl.h>
#include <shlguid.h>
#include <knownfolders.h>
#include <dwmapi.h>
#include <mmdeviceapi.h>
#include <endpointvolume.h>

bool commands_allowed;
const char* hands_off;

typedef struct { char text[9000]; size_t n; } out_t;
static void add(out_t* o, const char* s) { size_t n = str_len(s); if (o->n + n < sizeof o->text) { memcpy(o->text + o->n, s, n); o->n += n; o->text[o->n] = 0; } }
static void add_wide(out_t* o, const wchar_t* w) { char* s = narrow(w); add(o, s); drop(s); }
static bool no(out_t* o, const char* why) { o->n = 0; add(o, why); return false; }

/* The name of the program that owns a window, without .exe. */
static bool program(HANDLE p, wchar_t* name, size_t cap) {
  wchar_t path[1100]; DWORD n = 1099;
  if (!QueryFullProcessImageNameW(p, 0, path, &n)) return false;
  size_t from = n; while (from && path[from - 1] != '\\') from--;
  if (n - from > 4 && wsame(path + n - 4, L".exe")) n -= 4;
  path[n] = 0; if (n - from >= cap) return false;
  wput(name, path + from); return true;
}
/* Why a window is left alone, or 0. */
static const char* untouchable(HWND w, bool input) {
  static const wchar_t* const starters[] = {L"cmd", L"powershell", L"pwsh", L"powershell_ise", L"WindowsTerminal", L"OpenConsole", L"conhost", L"wsl", L"bash", L"mintty", L"putty", L"alacritty", L"wezterm-gui",
    L"explorer", L"SearchHost", L"SearchApp", L"StartMenuExperienceHost", L"ShellExperienceHost", L"TextInputHost", L"Taskmgr", L"regedit", L"mmc", L"PowerToys.PowerLauncher"};
  static const wchar_t* const guards[] = {L"LockApp", L"LogonUI", L"consent", L"CredentialUIBroker", L"WWAHost", L"SecHealthUI", L"SecurityHealthHost"};
  DWORD pid = 0, n = 0, level = 0xffffffff; const char* why = 0; wchar_t name[80] = {0};
  if (!GetWindowThreadProcessId(w, &pid)) return "That window is gone.";
  if (pid == GetCurrentProcessId()) return input ? "The window in front is Heme itself. A device can't press its keys: it could allow itself more." : 0;
  HANDLE p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid), t = 0;
  if (p && OpenProcessToken(p, TOKEN_QUERY, &t)) {
    union { TOKEN_MANDATORY_LABEL label; uint8_t room[80]; } l;
    if (GetTokenInformation(t, TokenIntegrityLevel, &l, sizeof l, &n)) level = *GetSidSubAuthority(l.label.Label.Sid, (DWORD)*GetSidSubAuthorityCount(l.label.Label.Sid) - 1);
    CloseHandle(t);
  }
  if (level >= SECURITY_MANDATORY_HIGH_RID) why = "That window runs as administrator or belongs to Windows, and is left alone.";
  else if (input) {
    if (!program(p, name, 80)) why = "It is not clear what that window is, so it is left alone.";
    for (size_t i = 0; i < sizeof guards / sizeof *guards && !why; i++) if (wsame(name, guards[i])) why = "Windows itself is asking something there, or the screen is locked.";
    for (size_t i = 0; i < sizeof starters / sizeof *starters && !why; i++) if (wsame(name, starters[i])) why = "The window in front can start programs with what is typed, so nothing is typed there.";
  }
  if (p) CloseHandle(p);
  return why;
}
static const char* desk_closed(void) {
  static const char locked[] = "The screen is locked or shows a security question."; wchar_t name[64]; DWORD n = 0;
  HDESK d = OpenInputDesktop(0, FALSE, DESKTOP_READOBJECTS); if (!d) return locked;
  bool mine = GetUserObjectInformationW(d, UOI_NAME, name, sizeof name, &n) && wsame(name, L"Default");
  CloseDesktop(d); return mine ? 0 : locked;
}
static const char* in_front(HWND* w) {
  const char* why = desk_closed(); if (why) return why;
  if (stopped) return "Stopped at the computer.";
  HWND now = GetForegroundWindow(); if (!now) return "No window is in front.";
  if (*w && now != *w) return "Another window came to the front, so it stopped there.";
  *w = now; return untouchable(now, true);
}

static const char* start(const wchar_t* what) {
  SHELLEXECUTEINFOW s = {0}; s.cbSize = sizeof s; s.fMask = SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI; s.lpFile = what; s.nShow = SW_SHOWNORMAL;
  return ShellExecuteExW(&s) ? 0 : "Windows could not open it.";
}

/* Programs, by the names the Start menu has for them. */
typedef struct { wchar_t *name, *what; } app_t;
typedef struct { app_t* all; size_t n; } apps_t;
enum { APPS = 3000 };
static void app(apps_t* a, const wchar_t* name, size_t n, const wchar_t* before, const wchar_t* what) {
  if (a->n >= APPS || !n) return;
  wchar_t* w = take((n + 1) * 2); memcpy(w, name, n * 2);
  if (wfind(w, L"uninstall") || wfind(w, L"deinstall")) { drop(w); return; } /* nobody means those */
  for (size_t i = 0; i < a->n; i++) if (wsame(a->all[i].name, w)) { drop(w); return; }
  wchar_t* v = take((wlen(before) + wlen(what) + 1) * 2); wput(wput(v, before), what);
  a->all[a->n++] = (app_t){w, v};
}
static void shortcuts(apps_t* a, const wchar_t* folder, int deep) {
  WIN32_FIND_DATAW f; size_t n = wlen(folder); if (n > 700 || deep > 6) return;
  wchar_t path[1024]; wput(wput(path, folder), L"\\*"); HANDLE h = FindFirstFileW(path, &f); if (h == INVALID_HANDLE_VALUE) return;
  do {
    if (f.cFileName[0] == '.' && (!f.cFileName[1] || f.cFileName[1] == '.')) continue;
    size_t m = wlen(f.cFileName); wput(path + n + 1, f.cFileName);
    if (f.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) continue;
    if (f.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) shortcuts(a, path, deep + 1);
    else if (m > 4 && wsame(f.cFileName + m - 4, L".lnk")) app(a, f.cFileName, m - 4, L"", path);
  } while (FindNextFileW(h, &f));
  FindClose(h);
}
/* Programs from the Store have no shortcut; Windows lists them in a folder of its own. */
static void store_apps(apps_t* a) {
  IShellItem *folder = 0, *item = 0; IEnumShellItems* e = 0; ULONG n;
  if (SHGetKnownFolderItem(&FOLDERID_AppsFolder, KF_FLAG_DONT_VERIFY, 0, &IID_IShellItem, (void**)&folder) < 0) return;
  if (folder->lpVtbl->BindToHandler(folder, 0, &BHID_EnumItems, &IID_IEnumShellItems, (void**)&e) >= 0) {
    while (e->lpVtbl->Next(e, 1, &item, &n) == S_OK) {
      PWSTR name = 0, id = 0;
      if (item->lpVtbl->GetDisplayName(item, SIGDN_NORMALDISPLAY, &name) >= 0 && item->lpVtbl->GetDisplayName(item, SIGDN_PARENTRELATIVEPARSING, &id) >= 0) app(a, name, wlen(name), L"shell:AppsFolder\\", id);
      CoTaskMemFree(name); CoTaskMemFree(id); item->lpVtbl->Release(item);
    }
    e->lpVtbl->Release(e);
  }
  folder->lpVtbl->Release(folder);
}
/* The best match by name: the same, then at its start, then within. More than one as good is a question. */
static int fit(const wchar_t* name, const wchar_t* wanted) { const wchar_t* at = wfind(name, wanted); return wsame(name, wanted) ? 3 : at == name ? 2 : at ? 1 : 0; }
static bool open_app(wchar_t** v, out_t* o) {
  apps_t a = {take(APPS * sizeof(app_t)), 0}; PWSTR path; int best = 0; size_t at = 0, same_good = 0;
  const GUID* const folders[] = {&FOLDERID_Programs, &FOLDERID_CommonPrograms};
  for (int i = 0; i < 2; i++) { path = 0; if (SHGetKnownFolderPath(folders[i], 0, 0, &path) >= 0) shortcuts(&a, path, 0); CoTaskMemFree(path); }
  store_apps(&a);
  for (size_t i = 0; i < a.n; i++) { int f = fit(a.all[i].name, v[0]); if (f > best) { best = f; at = i; same_good = 1; } else if (f && f == best) same_good++; }
  bool good = false;
  if (!best) no(o, "There is no program of that name in the Start menu.");
  else if (same_good > 1) {
    add(o, "Several programs fit: "); int told = 0;
    for (size_t i = 0; i < a.n && told < 8; i++) if (fit(a.all[i].name, v[0]) == best) { if (told++) add(o, ", "); add_wide(o, a.all[i].name); }
    add(o, same_good > 8 ? " and more. Say which one." : ". Say which one.");
  } else { const char* why = start(a.all[at].what); if (why) no(o, why); else { add(o, "Opened "); add_wide(o, a.all[at].name); add(o, "."); good = true; } }
  for (size_t i = 0; i < a.n; i++) { drop(a.all[i].name); drop(a.all[i].what); }
  drop(a.all); return good;
}

/* What the person here asked for: a page or a letter, in the browser and the mail program. */
static DWORD WINAPI opening(void* what) { CoInitializeEx(0, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE); start(what); drop(what); CoUninitialize(); return 0; }
void hands_open(const char* s, size_t n) {
  if (n > 2000 || !((n > 8 && !memcmp(s, "https://", 8)) || (n > 7 && !memcmp(s, "mailto:", 7)))) return;
  for (size_t i = 0; i < n; i++) if (s[i] <= 32 || s[i] >= 127 || s[i] == '"') return;
  wchar_t* w = wide(s, n); HANDLE t = CreateThread(0, 0, opening, w, 0, 0); /* starting a browser can take a second */
  if (t) CloseHandle(t); else drop(w);
}
static bool open_url(wchar_t** v, out_t* o) {
  const wchar_t* u = v[0]; size_t scheme = wfind(u, L"https://") == u ? 8 : wfind(u, L"http://") == u ? 7 : 0; bool host = true;
  if (!scheme || !u[scheme]) return no(o, "Only http and https addresses are opened.");
  for (const wchar_t* c = u + scheme; *c; c++) {
    if (*c == '/' || *c == '?' || *c == '#') host = false;
    if (*c == '@' && host) return no(o, "An address with a user name in it is not opened.");
    if (*c <= 32 || *c >= 127 || *c == '"' || *c == '\'' || *c == '<' || *c == '>' || *c == '\\' || *c == '^' || *c == '`' || *c == '{' || *c == '|' || *c == '}') return no(o, "That address has letters in it that don't belong there.");
  }
  const char* why = start(u); if (why) return no(o, why);
  add(o, "Opened "); add_wide(o, u); return true;
}
static bool web_search(wchar_t** v, out_t* o) {
  static const char hex[] = "0123456789ABCDEF"; char* s = narrow(v[0]); wchar_t* u = take((str_len(s) * 3 + 60) * 2); wchar_t* w = wput(u, L"https://duckduckgo.com/?q=");
  for (const char* c = s; *c; c++) if ((*c >= 'a' && *c <= 'z') || (*c >= 'A' && *c <= 'Z') || (*c >= '0' && *c <= '9')) *w++ = (wchar_t)*c; else { *w++ = '%'; *w++ = hex[(uint8_t)*c >> 4]; *w++ = hex[*c & 15]; }
  const char* why = start(u); drop(u);
  if (why) { drop(s); return no(o, why); }
  add(o, "Searching for "); add(o, s); drop(s); return true;
}

/* A file is opened by what it really is: links are followed first, then the place and the kind are looked at. */
static bool real_path(const wchar_t* path, wchar_t* to, size_t cap, bool* folder) {
  HANDLE h = CreateFileW(path, 0, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, 0, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS, 0); if (h == INVALID_HANDLE_VALUE) return false;
  DWORD n = GetFinalPathNameByHandleW(h, to, (DWORD)cap, 0); BY_HANDLE_FILE_INFORMATION i; bool good = n && n < cap && GetFileInformationByHandle(h, &i);
  if (good && folder) *folder = i.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY;
  CloseHandle(h); return good;
}
static bool open_file(wchar_t** v, out_t* o) {
  static const wchar_t* const kinds[] = {L"txt", L"md", L"log", L"csv", L"json", L"pdf", L"rtf", L"docx", L"xlsx", L"pptx", L"odt", L"ods", L"odp", L"epub", L"png", L"jpg", L"jpeg", L"gif", L"webp", L"bmp", L"heic", L"mp3", L"m4a", L"wav", L"flac", L"ogg", L"mp4", L"mov", L"mkv", L"webm", L"avi"};
  const GUID* const folders[] = {&FOLDERID_Documents, &FOLDERID_Desktop, &FOLDERID_Downloads, &FOLDERID_Pictures, &FOLDERID_Music, &FOLDERID_Videos};
  const wchar_t* name = v[0]; bool absolute = name[0] && name[1] == ':', folder = false, inside = false; wchar_t path[1300], real[1300], home[1300];
  for (const wchar_t* c = name; *c; c++) if (*c == ':' && c != name + 1) return no(o, "That is not a file name.");
  if (name[0] == '\\' || name[0] == '/' || (absolute && name[2] != '\\' && name[2] != '/')) return no(o, "Give the name of a file in Documents, Desktop, Downloads, Pictures, Music or Videos.");
  for (int i = 0; i < 6 && !inside; i++) {
    PWSTR f = 0; if (SHGetKnownFolderPath(folders[i], 0, 0, &f) < 0) { CoTaskMemFree(f); continue; }
    if (wlen(f) + wlen(name) < 1200) {
      if (absolute) wput(path, name); else wput(wput(wput(path, f), L"\\"), name);
      if (real_path(f, home, 1300, 0) && real_path(path, real, 1300, &folder)) { size_t n = wlen(home); wchar_t after = wlen(real) >= n ? real[n] : 0; if (wlen(real) > n) { real[n] = 0; inside = wsame(real, home) && after == '\\'; real[n] = after; } }
    }
    CoTaskMemFree(f);
  }
  if (!inside) return no(o, "There is no such file in Documents, Desktop, Downloads, Pictures, Music or Videos.");
  bool known = folder; size_t n = wlen(real), dot = n; while (dot && real[dot - 1] != '.' && real[dot - 1] != '\\') dot--;
  for (size_t i = 0; i < sizeof kinds / sizeof *kinds && !known; i++) known = dot && real[dot - 1] == '.' && wsame(real + dot, kinds[i]);
  if (!known) return no(o, "Files of that kind can run something, or are not known here, so they are not opened.");
  wchar_t* open = real; if (wfind(real, L"\\\\?\\UNC\\") == real) { open = real + 6; open[0] = '\\'; } else if (wfind(real, L"\\\\?\\") == real) open = real + 4;
  const char* why = start(open); if (why) return no(o, why);
  add(o, "Opened "); add_wide(o, open); return true;
}

static bool media(wchar_t** v, out_t* o) {
  static const struct { const wchar_t* name; int command; } all[] = {{L"play_pause", 14}, {L"next", 11}, {L"previous", 12}, {L"stop", 13}};
  /* Told to Windows as the media keys tell it, without pressing any key in the window in front. */
  for (int i = 0; i < 4; i++) if (wsame(v[0], all[i].name)) { SendMessageTimeoutW(window, WM_APPCOMMAND, (WPARAM)window, all[i].command << 16, SMTO_ABORTIFHUNG, 3000, 0); add(o, "Done."); return true; }
  return no(o, "It is one of play_pause, next, previous, stop.");
}
static bool volume(wchar_t** v, out_t* o) {
  IMMDeviceEnumerator* all = 0; IMMDevice* d = 0; IAudioEndpointVolume* e = 0; int to = -1; float now = 0; HRESULT r = -1; char* s = narrow(v[0]); size_t n = str_len(s);
  bool up = same(s, "up"), low = same(s, "down"), mute = same(s, "mute"), loud = same(s, "unmute");
  if (n && n < 4) { to = 0; for (size_t i = 0; i < n; i++) if (s[i] < '0' || s[i] > '9') { to = -1; break; } else to = to * 10 + s[i] - '0'; }
  drop(s);
  if (!up && !low && !mute && !loud && (to < 0 || to > 100)) return no(o, "It is a number from 0 to 100, up, down, mute or unmute.");
  if (CoCreateInstance(&CLSID_MMDeviceEnumerator, 0, CLSCTX_ALL, &IID_IMMDeviceEnumerator, (void**)&all) >= 0 && all->lpVtbl->GetDefaultAudioEndpoint(all, eRender, eMultimedia, &d) >= 0
    && d->lpVtbl->Activate(d, &IID_IAudioEndpointVolume, CLSCTX_ALL, 0, (void**)&e) >= 0) {
    if (mute || loud) r = e->lpVtbl->SetMute(e, mute, 0);
    else if ((r = e->lpVtbl->GetMasterVolumeLevelScalar(e, &now)) >= 0) {
      float want = up ? now + 0.1f : low ? now - 0.1f : (float)to / 100; if (want < 0) want = 0; if (want > 1) want = 1;
      r = e->lpVtbl->SetMasterVolumeLevelScalar(e, want, 0); if (r >= 0 && want > 0) e->lpVtbl->SetMute(e, FALSE, 0);
      to = (int)(want * 100 + 0.5f);
    }
  }
  if (e) e->lpVtbl->Release(e); if (d) d->lpVtbl->Release(d); if (all) all->lpVtbl->Release(all);
  if (r < 0) return no(o, "This computer has no speaker to set.");
  if (mute || loud) add(o, mute ? "The sound is off." : "The sound is on."); else { char t[40]; put_str(put_num(put_str(t, "The volume is "), (uint64_t)to), " percent."); add(o, t); }
  return true;
}
static bool lock_screen(wchar_t** v, out_t* o) { (void)v; if (!LockWorkStation()) return no(o, "Windows did not lock the screen."); add(o, "The screen is locked."); return true; }
static bool notify(wchar_t** v, out_t* o) { SendMessageW(window, WM_BALLOON, (WPARAM)L"From your circle", (LPARAM)v[0]); add(o, "Shown."); return true; }

/* The windows a person would count. */
typedef struct { out_t* o; const wchar_t* wanted; HWND found; wchar_t name[300]; int best, fits, told; } windows_t;
static BOOL CALLBACK look_at(HWND w, LPARAM with) {
  windows_t* s = (windows_t*)with; wchar_t title[300], owner[80] = L"?"; DWORD hidden = 0, pid = 0;
  if (!IsWindowVisible(w) || GetWindow(w, GW_OWNER) || GetWindowLongPtrW(w, GWL_EXSTYLE) & WS_EX_TOOLWINDOW || GetWindowTextW(w, title, 300) < 1) return TRUE;
  DwmGetWindowAttribute(w, DWMWA_CLOAKED, &hidden, sizeof hidden); if (hidden) return TRUE;
  GetWindowThreadProcessId(w, &pid); HANDLE p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid); if (p) { program(p, owner, 80); CloseHandle(p); }
  if (wsame(owner, L"explorer") && wsame(title, L"Program Manager")) return TRUE;
  if (s->wanted) {
    int f = fit(title, s->wanted) * 2, g = fit(owner, s->wanted) * 2 - 1; if (g > f) f = g;
    if (f > 0 && f > s->best) { s->best = f; s->found = w; wput(s->name, title); s->fits = 1; } else if (f > 0 && f == s->best) s->fits++;
  } else if (s->told < 40) { if (s->told++) add(s->o, "\n"); add_wide(s->o, owner); add(s->o, ": "); add_wide(s->o, title); }
  return TRUE;
}
static bool list_windows(wchar_t** v, out_t* o) { windows_t s = {0}; (void)v; s.o = o; EnumWindows(look_at, (LPARAM)&s); if (!s.told) add(o, "No windows are open."); return true; }
static bool focus_window(wchar_t** v, out_t* o) {
  windows_t s = {0}; const char* why = desk_closed(); if (why) return no(o, why);
  s.o = o; s.wanted = v[0]; EnumWindows(look_at, (LPARAM)&s);
  if (!s.fits) return no(o, "No window has that name."); if (s.fits > 1) return no(o, "Several windows fit. Say more of the title.");
  why = untouchable(s.found, false); if (why) return no(o, why);
  if (IsIconic(s.found)) ShowWindowAsync(s.found, SW_RESTORE);
  if (GetForegroundWindow() != s.found) { SetForegroundWindow(s.found); Sleep(100); }
  if (GetForegroundWindow() != s.found) { SwitchToThisWindow(s.found, TRUE); Sleep(200); }
  if (GetForegroundWindow() != s.found) return no(o, "Windows did not let that window come to the front.");
  add(o, "In front: "); add_wide(o, s.name); return true;
}

static bool type_text(wchar_t** v, out_t* o) {
  HWND w = 0; const wchar_t* s = v[0]; size_t n = wlen(s), at = 0; INPUT in[32];
  while (at < n) { /* a few letters at a time, and looking again before each few */
    const char* why = in_front(&w); if (why) return no(o, why);
    UINT k = 0; memset(in, 0, sizeof in);
    for (; k < 32 && at < n; at++) for (int i = 0; i < 2; i++, k++) { in[k].type = INPUT_KEYBOARD; in[k].ki.wScan = s[at]; in[k].ki.dwFlags = KEYEVENTF_UNICODE | (i ? KEYEVENTF_KEYUP : 0); }
    if (SendInput(k, in, sizeof *in) != k) return no(o, "Windows did not accept the typing.");
    Sleep(15);
  }
  add(o, "Typed."); return true;
}
/* Nothing here closes a program, reaches the Windows key or leaves the window in front. */
static const struct { const wchar_t* name; WORD with, vk; } presses[] = {
  {L"enter", 0, VK_RETURN}, {L"escape", 0, VK_ESCAPE}, {L"tab", 0, VK_TAB}, {L"shift+tab", VK_SHIFT, VK_TAB}, {L"space", 0, VK_SPACE}, {L"backspace", 0, VK_BACK}, {L"delete", 0, VK_DELETE},
  {L"up", 0, VK_UP}, {L"down", 0, VK_DOWN}, {L"left", 0, VK_LEFT}, {L"right", 0, VK_RIGHT}, {L"home", 0, VK_HOME}, {L"end", 0, VK_END}, {L"pageup", 0, VK_PRIOR}, {L"pagedown", 0, VK_NEXT},
  {L"ctrl+a", VK_CONTROL, 'A'}, {L"ctrl+c", VK_CONTROL, 'C'}, {L"ctrl+v", VK_CONTROL, 'V'}, {L"ctrl+x", VK_CONTROL, 'X'}, {L"ctrl+z", VK_CONTROL, 'Z'}, {L"ctrl+y", VK_CONTROL, 'Y'}, {L"ctrl+s", VK_CONTROL, 'S'}, {L"ctrl+f", VK_CONTROL, 'F'},
  {L"f5", 0, VK_F5}, {L"f11", 0, VK_F11}, {L"alt+left", VK_MENU, VK_LEFT}, {L"alt+right", VK_MENU, VK_RIGHT}};
static bool press_keys(wchar_t** v, out_t* o) {
  for (size_t i = 0; i < sizeof presses / sizeof *presses; i++) if (wsame(v[0], presses[i].name)) {
    HWND w = 0; const char* why = in_front(&w); if (why) return no(o, why);
    INPUT in[4]; UINT k = 0; memset(in, 0, sizeof in); WORD all[4] = {presses[i].with, presses[i].vk, presses[i].vk, presses[i].with};
    for (int j = 0; j < 4; j++) if (all[j]) {
      in[k].type = INPUT_KEYBOARD; in[k].ki.wVk = all[j]; in[k].ki.wScan = (WORD)MapVirtualKeyW(all[j], MAPVK_VK_TO_VSC);
      in[k++].ki.dwFlags = (j > 1 ? KEYEVENTF_KEYUP : 0) | (all[j] >= VK_PRIOR && all[j] <= VK_DELETE ? KEYEVENTF_EXTENDEDKEY : 0);
    }
    if (SendInput(k, in, sizeof *in) != k) return no(o, "Windows did not accept the key.");
    add(o, "Pressed "); add_wide(o, presses[i].name); add(o, "."); return true;
  }
  return no(o, "That key is not on the list.");
}
static bool run_command(wchar_t** v, out_t* o) {
  const char* why; ran_t r = run(v[0], 0, "", 0, 4096, 60, true, &why); if (!r.started) return no(o, why);
  /* Console programs write in the old alphabet of this Windows, newer ones in UTF-8. */
  int utf8 = r.len ? MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, r.text, (int)r.len, 0, 0) : 1;
  if (!utf8) { int n = MultiByteToWideChar(CP_OEMCP, 0, r.text, (int)r.len, 0, 0); wchar_t* w = take(((size_t)n + 1) * 2); MultiByteToWideChar(CP_OEMCP, 0, r.text, (int)r.len, w, n); drop(r.text); r.text = narrow(w); r.len = str_len(r.text); drop(w); }
  lines_only(r.text, &r.len); r.text[r.len] = 0;
  if (why) { add(o, why); add(o, "\n"); } add(o, r.text); if (r.cut) add(o, "\nIt said more than fits here and was stopped."); if (!o->n) add(o, r.ended_well ? "Done." : "It failed.");
  drop(r.text); return r.ended_well;
}

typedef struct { const char *name, *risk, *about, *arg, *arg_about; uint32_t max; bool (*run)(wchar_t**, out_t*); } action_t;
static const action_t actions[] = {
  /* Reads titles only. They can tell what someone is working on, which is what "look" allows. */
  {"list_windows", "look", "Lists the open windows", 0, 0, 0, list_windows},
  /* Starts only what is installed already, with no arguments. */
  {"open_app", "safe", "Opens a program from the Start menu", "name", "its name in the Start menu", 80, open_app},
  /* The words can only ever become a search on one fixed site. */
  {"web_search", "safe", "Searches the web in the browser", "words", "what to look for", 200, web_search},
  {"media", "safe", "Controls the music or video that plays", "do", "play_pause, next, previous or stop", 12, media},
  {"volume", "safe", "Sets how loud the computer is", "to", "0 to 100, up, down, mute or unmute", 6, volume},
  /* Makes the computer safer, never less so. */
  {"lock_screen", "safe", "Locks the screen", 0, 0, 0, lock_screen},
  {"notify", "safe", "Shows a short message on the computer", "text", "the message", 200, notify},
  {"focus_window", "safe", "Brings an open window to the front", "title", "a part of its title, or its program", 120, focus_window},
  /* An address opens with everything the person is signed in to, and may come from outside. */
  {"open_url", "ask", "Opens a web page in the browser", "address", "an http or https address", 2000, open_url},
  /* A document can hold more than it shows, and Downloads is full of what others sent. */
  {"open_file", "ask", "Opens a document, picture, sound or video", "file", "its name in Documents, Desktop, Downloads, Pictures, Music or Videos", 400, open_file},
  /* Typing can do whatever the window in front can do. */
  {"type_text", "ask", "Types into the window in front", "text", "one line of text", 500, type_text},
  {"press_keys", "ask", "Presses a key in the window in front", "key", "enter, escape, tab, space, arrows, home, end, pageup, pagedown, delete, ctrl+a, ctrl+c, ctrl+v, ctrl+z, ctrl+s or a few more", 12, press_keys},
  /* Can do anything the person can. Only there with --allow-commands. */
  {"run_command", "ask", "Runs a program with arguments, without a shell", "command", "the program and its arguments", 1000, run_command},
};
enum { ACTIONS = sizeof actions / sizeof *actions };
static const action_t* named(const char* s) { for (int i = 0; i < ACTIONS; i++) if (same(actions[i].name, s) && (commands_allowed || actions[i].run != run_command)) return &actions[i]; return 0; }

/* Reading one JSON record. Strings are written out into `pool`; anything unusual is refused. */
typedef struct { const char* s; char* pool; } json_t;
static void space(json_t* j) { while (*j->s == ' ' || *j->s == '\t' || *j->s == '\n' || *j->s == '\r') j->s++; }
static bool sign(json_t* j, char c) { space(j); if (*j->s != c) return false; j->s++; return true; }
static bool hex4(json_t* j, uint32_t* v) { *v = 0; for (int i = 0; i < 4; i++) { char c = *j->s; uint32_t d = c >= '0' && c <= '9' ? (uint32_t)(c - '0') : (c | 32) >= 'a' && (c | 32) <= 'f' ? (uint32_t)((c | 32) - 'a' + 10) : 16; if (d > 15) return false; *v = *v << 4 | d; j->s++; } return true; }
static bool string(json_t* j, char** out) {
  if (!sign(j, '"')) return false;
  char* o = *out = j->pool;
  while (*j->s != '"') {
    uint32_t c = (uint8_t)*j->s++;
    if (c < 32) return false; /* also the end */
    if (c != '\\') { *o++ = (char)c; continue; }
    c = (uint8_t)*j->s++;
    if (c == '"' || c == '\\' || c == '/') *o++ = (char)c;
    else if (c == 'n') *o++ = '\n'; else if (c == 't') *o++ = '\t'; else if (c == 'r') *o++ = '\r'; else if (c == 'b') *o++ = '\b'; else if (c == 'f') *o++ = '\f';
    else if (c == 'u') {
      uint32_t low; if (!hex4(j, &c) || !c || (c >= 0xDC00 && c < 0xE000)) return false;
      if (c >= 0xD800 && c < 0xDC00) { if (*j->s++ != '\\' || *j->s++ != 'u' || !hex4(j, &low) || low < 0xDC00 || low > 0xDFFF) return false; c = 0x10000 + ((c - 0xD800) << 10) + (low - 0xDC00); }
      if (c < 0x80) *o++ = (char)c; else if (c < 0x800) { *o++ = (char)(0xC0 | c >> 6); *o++ = (char)(0x80 | (c & 63)); }
      else if (c < 0x10000) { *o++ = (char)(0xE0 | c >> 12); *o++ = (char)(0x80 | (c >> 6 & 63)); *o++ = (char)(0x80 | (c & 63)); }
      else { *o++ = (char)(0xF0 | c >> 18); *o++ = (char)(0x80 | (c >> 12 & 63)); *o++ = (char)(0x80 | (c >> 6 & 63)); *o++ = (char)(0x80 | (c & 63)); }
    } else return false;
  }
  j->s++; *o++ = 0; j->pool = o; return true;
}
static bool simple(json_t* j, char** out) { /* a string, a number, true, false or null */
  space(j); if (*j->s == '"') return string(j, out);
  char* o = *out = j->pool; while ((*j->s >= '0' && *j->s <= '9') || (*j->s >= 'a' && *j->s <= 'z') || *j->s == '.' || *j->s == '-' || *j->s == '+' || *j->s == 'E') *o++ = *j->s++;
  if (o == j->pool) return false; *o++ = 0; j->pool = o; return true;
}
enum { GIVEN = 4 };
typedef struct { char *name, *keys[GIVEN], *values[GIVEN]; int n; } deed_t;
static bool read_deed(json_t* j, deed_t* d) {
  char *key, *value; bool args = false;
  if (!sign(j, '{')) return false; if (sign(j, '}')) return false;
  do {
    if (!string(j, &key) || !sign(j, ':')) return false;
    if (same(key, "args")) {
      if (args || !sign(j, '{')) return false; args = true;
      if (!sign(j, '}')) { do { if (d->n >= GIVEN || !string(j, &d->keys[d->n]) || !sign(j, ':') || !simple(j, &d->values[d->n])) return false; d->n++; } while (sign(j, ',')); if (!sign(j, '}')) return false; }
    } else { if (!simple(j, &value)) return false; if (same(key, "name")) { if (d->name) return false; d->name = value; } }
  } while (sign(j, ','));
  if (!sign(j, '}') || !d->name) return false;
  space(j); return !*j->s;
}

char* hands_do(char* json, bool* good) {
  out_t* o = take(sizeof *o); char* pool = take(str_len(json) + 64); json_t j = {json, pool}; deed_t d = {0}; wchar_t* v[1] = {0}; *good = false;
  const action_t* a = 0;
  if (hands_off) no(o, hands_off);
  else if (stopped) no(o, "Someone at the computer pressed Stop. Only they can allow it again.");
  else if (!read_deed(&j, &d)) no(o, "That request can't be read.");
  else if (!(a = named(d.name))) {
    if (hands_command) {
      const char* why; tray_used("helper"); ran_t r = run(hands_command, L"do", json, str_len(json), 8000, 60, false, &why); *good = r.started && r.ended_well && !why;
      if (r.text) { lines_only(r.text, &r.len); r.text[r.len] = 0; } if (why) add(o, why); else if (r.len) add(o, r.text); else add(o, *good ? "Done." : "It failed."); drop(r.text);
    } else no(o, "This computer has no action of that name.");
  } else {
    const char* why = 0; char* value = 0;
    for (int i = 0; i < d.n && !why; i++) if (!a->arg || !same(d.keys[i], a->arg)) why = "That action doesn't take this."; else if (value) why = "Something is given twice."; else value = d.values[i];
    if (!why && a->arg && (!value || !*value)) why = "Something is missing.";
    if (!why && value) { size_t n = 0; for (const char* c = value; *c; c++) { if ((*c & 0xC0) != 0x80) n++; if ((uint8_t)*c < 32 || *c == 127) why = "Line ends and control characters are not taken."; } if (n > a->max) why = "That is too long."; }
    if (why) no(o, why); else { if (value) v[0] = wide(value, str_len(value)); tray_used(a->name); *good = a->run(v, o); drop(v[0]); }
  }
  drop(pool); size_t n = o->n; char* text = take(n + 1); memcpy(text, o->text, n); drop(o); return text;
}

/* One JSON record in each line. The helper's own come after these, and can't take their names. */
char* hands_offers(void) {
  char *all = take(80000), *o = all, line[700]; if (hands_off) return all;
  for (int i = 0; i < ACTIONS; i++) {
    const action_t* a = &actions[i]; if (!named(a->name)) continue;
    o = put_str(put_str(put_str(put_str(o, "{\"name\":\""), a->name), "\",\"risk\":\""), a->risk); o = put_str(put_str(put_str(o, "\",\"about\":\""), a->about), "\",\"args\":[");
    if (a->arg) { o = put_str(put_str(put_str(put_str(o, "{\"name\":\""), a->arg), "\",\"about\":\""), a->arg_about); o = put_str(put_num(put_str(o, "\",\"max\":"), a->max), "}"); }
    o = put_str(o, "]}\n");
  }
  if (hands_command) {
    const char* why; ran_t r = run(hands_command, L"offers", "", 0, 60000, 15, false, &why);
    if (r.started && r.ended_well && !why && !r.cut) {
      lines_only(r.text, &r.len);
      for (size_t at = 0; at < r.len;) {
        size_t n = 0; while (at + n < r.len && r.text[at + n] != '\n') n++;
        bool clash = false; char* s = r.text + at; s[n] = 0;
        for (int i = 0; i < ACTIONS; i++) { put_str(put_str(put_str(line, "\""), actions[i].name), "\""); size_t m = str_len(line); for (size_t k = 0; k + m <= n; k++) if (!memcmp(s + k, line, m)) clash = true; }
        if (n && !clash) o = put_str(put_str(o, s), "\n");
        at += n + 1;
      }
    }
    drop(r.text);
  }
  return all;
}
