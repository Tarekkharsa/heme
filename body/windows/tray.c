/* The icon in the tray: it shows when another device has something done here, and it can stop that. */
#include "win.h"
#include <shellapi.h>

volatile LONG stopped;
static volatile LONG64 used_at; static char used[40]; static SRWLOCK used_lock = SRWLOCK_INIT;
static bool there, busy; static NOTIFYICONDATAW icon;

void tray_used(const char* action) {
  AcquireSRWLockExclusive(&used_lock); size_t n = str_len(action); if (n > 39) n = 39; memcpy(used, action, n); used[n] = 0; ReleaseSRWLockExclusive(&used_lock);
  used_at = (LONG64)GetTickCount64(); SetEvent(wake);
}
static void fill(void) {
  icon.cbSize = sizeof icon; icon.hWnd = window; icon.uID = 1; icon.uCallbackMessage = WM_TRAY; icon.uFlags = NIF_ICON | NIF_TIP | NIF_MESSAGE | NIF_SHOWTIP;
  icon.hIcon = LoadImageW(GetModuleHandleW(0), MAKEINTRESOURCEW(busy ? 2 : 1), IMAGE_ICON, GetSystemMetrics(SM_CXSMICON), GetSystemMetrics(SM_CYSMICON), LR_SHARED);
  wchar_t* o = icon.szTip;
  if (stopped) wput(o, L"Heme: stopped. Devices can't use this computer.");
  else if (busy) { AcquireSRWLockShared(&used_lock); wchar_t* w = wide(used, str_len(used)); ReleaseSRWLockShared(&used_lock); wput(wput(o, L"Heme: a device is using this computer: "), w); drop(w); }
  else wput(o, L"Heme");
}
void tray_add(void) {
  if (there) return;
  fill(); there = Shell_NotifyIconW(NIM_ADD, &icon);
  icon.uVersion = NOTIFYICON_VERSION_4; if (there) Shell_NotifyIconW(NIM_SETVERSION, &icon);
}
void tray_remove(void) { if (there) Shell_NotifyIconW(NIM_DELETE, &icon); there = false; }
static void refresh(void) { fill(); if (there) Shell_NotifyIconW(NIM_MODIFY, &icon); }
/* Someone counts as using it for ten seconds after the last thing done. */
void tray_tick(uint64_t now) {
  bool is = used_at && now - (uint64_t)used_at < 10000; static LONG64 shown;
  static uint64_t again; /* at the start of Windows the taskbar may not be there yet */
  if ((is || quiet) && !there && now >= again) { again = now + 2000; tray_add(); }
  if (is == busy && shown == used_at) return;
  busy = is; shown = used_at; refresh();
}
void tray_balloon(const wchar_t* title, const wchar_t* text) {
  tray_add(); fill(); icon.uFlags |= NIF_INFO; icon.dwInfoFlags = NIIF_NONE;
  lstrcpynW(icon.szInfoTitle, title, 64); lstrcpynW(icon.szInfo, text, 256);
  Shell_NotifyIconW(NIM_MODIFY, &icon); icon.uFlags &= ~(UINT)NIF_INFO;
}
enum { SHOW = 1, STOP, QUIT, LINKS };
void tray_command(uint32_t id) {
  if (id == SHOW) window_show();
  else if (id == STOP) { InterlockedExchange(&stopped, !stopped); if (stopped) jobs_stop(); refresh(); }
  else if (id == LINKS) links_ask();
  else if (id == QUIT) { save_now(); quit(0); }
}
void tray_menu(void) {
  HMENU m = CreatePopupMenu(); POINT p; GetCursorPos(&p);
  AppendMenuW(m, MF_STRING | MF_GRAYED, 0, stopped ? L"Devices can't use this computer" : busy ? L"A device is using this computer" : L"No device is using this computer");
  AppendMenuW(m, MF_STRING, STOP, stopped ? L"Allow devices again" : L"Stop devices using this computer");
  AppendMenuW(m, MF_SEPARATOR, 0, 0);
  AppendMenuW(m, MF_STRING, SHOW, L"Show Heme");
  AppendMenuW(m, MF_STRING | (links_on() ? MF_CHECKED : 0), LINKS, L"Open heme:// invitations here\x2026");
  AppendMenuW(m, MF_STRING, QUIT, L"Quit");
  SetForegroundWindow(window);
  TrackPopupMenu(m, TPM_RIGHTBUTTON, p.x, p.y, 0, window, 0); PostMessageW(window, WM_NULL, 0, 0);
  DestroyMenu(m);
}
void tray_event(LPARAM l) { UINT m = LOWORD(l); if (m == WM_CONTEXTMENU) tray_menu(); else if (m == NIN_SELECT || m == NIN_KEYSELECT || m == NIN_BALLOONUSERCLICK) window_show(); }
