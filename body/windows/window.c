/* The window: the kernel's pixels, keys, mouse, touch and the clipboard. */
#include "win.h"
#include <windowsx.h>
#include <dwmapi.h>
#include <imm.h>
#include <shellapi.h>

HWND window;
static HDC canvas; static HBITMAP picture; static uint32_t* bits;
static uint32_t cell = 10, letters, wide_px, high_px; /* of the picture */
static int left, top, client_w, client_h;    /* where the picture lies in the window */

static UINT dpi(void) { UINT d = window ? GetDpiForWindow(window) : 96; return d ? d : 96; }
static uint32_t scale_for(UINT d) { uint32_t s = (d + 48) / 96; return s < 1 ? 1 : s > 8 ? 8 : s; }
bool window_visible(void) { return IsWindowVisible(window) && !IsIconic(window); }

/* The kernel does not take back pixels, so it is asked once for as many as all screens have. */
static bool pixels(void) {
  uint32_t n = wide_px * high_px, all = (uint32_t)GetSystemMetrics(SM_CXVIRTUALSCREEN) * (uint32_t)GetSystemMetrics(SM_CYVIRTUALSCREEN);
  return ok(kernel_pixels(&K, n > all ? n : all));
}
void window_size(void) {
  RECT r; GetClientRect(window, &r);
  if (r.right < 1 || r.bottom < 1 || IsIconic(window)) return;
  uint32_t s = kernel_cell(10 * scale_for(dpi()), letters, (uint32_t)r.right), c = (uint32_t)r.right / s, h = (uint32_t)r.bottom / (2 * s);
  if (c > 400) c = 400; if (h > 150) h = 150; if (c < 20) c = 20; if (h < 8) h = 8;
  client_w = r.right; client_h = r.bottom;
  uint32_t w = c * s, t = h * 2 * s;
  left = client_w > (int)w ? (client_w - (int)w) / 2 : 0; top = client_h > (int)t ? (client_h - (int)t) / 2 : 0;
  InvalidateRect(window, 0, FALSE);
  if (picture && w == wide_px && t == high_px && s == cell) return;
  BITMAPINFO b = {{sizeof b.bmiHeader, (LONG)w, -(LONG)t, 1, 32, BI_RGB, 0, 0, 0, 0, 0}, {{0, 0, 0, 0}}};
  HBITMAP fresh = CreateDIBSection(canvas, &b, DIB_RGB_COLORS, (void**)&bits, 0, 0);
  if (!fresh) return;
  SelectObject(canvas, fresh); if (picture) DeleteObject(picture);
  picture = fresh; wide_px = w; high_px = t; cell = s;
  if (!K.h) { K.cols = c; K.rows = h; return; }
  if (ok(kernel_resize(&K, c, h))) pixels();
  soon();
}
void window_letters(void) { uint32_t size = letters; if (ok(kernel_letters(&K, &size)) && size != letters) { letters = size; window_size(); } }

static bool down; static uint32_t held_x, held_y; static UINT32 finger;
void window_reset(void) { down = false; finger = 0; if (picture && K.h) pixels(); }

void window_paint(void) {
  uint32_t rows = 0;
  if (!picture || !window_visible() || !K.px || !ok(kernel_paint(&K, wide_px, cell, 0, &rows)) || !rows) return;
  uint32_t y = (rows >> 16) * 2 * cell, end = (rows & 0xffff) * 2 * cell;
  if (end > high_px) end = high_px;
  if (y >= end) return;
  GdiFlush(); memcpy(bits + (size_t)y * wide_px, (uint32_t*)kernel_at(&K, K.px) + (size_t)y * wide_px, (size_t)(end - y) * wide_px * 4);
  RECT r = {left, top + (int)y, left + (int)wide_px, top + (int)end};
  InvalidateRect(window, &r, FALSE); UpdateWindow(window);
}
/* The strip around the cells has the colour of the picture's corner. */
static void draw(HDC to) {
  BitBlt(to, left, top, (int)wide_px, (int)high_px, canvas, 0, 0, SRCCOPY);
  uint32_t c = bits ? bits[0] : 0x0a0a0a; HBRUSH b = CreateSolidBrush(RGB(c >> 16 & 255, c >> 8 & 255, c & 255));
  int r = left + (int)wide_px, l = top + (int)high_px;
  RECT edge[4] = {{0, 0, client_w, top}, {0, l, client_w, client_h}, {0, top, left, l}, {r, top, client_w, l}};
  for (int i = 0; i < 4; i++) if (edge[i].right > edge[i].left && edge[i].bottom > edge[i].top) FillRect(to, &edge[i], b);
  DeleteObject(b);
}

void window_full(void) {
  static WINDOWPLACEMENT before; static bool full;
  LONG_PTR style = GetWindowLongPtrW(window, GWL_STYLE);
  if (!full) {
    MONITORINFO m = {sizeof m, {0, 0, 0, 0}, {0, 0, 0, 0}, 0}; before.length = sizeof before;
    if (!GetWindowPlacement(window, &before) || !GetMonitorInfoW(MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST), &m)) return;
    SetWindowLongPtrW(window, GWL_STYLE, style & ~(LONG_PTR)WS_OVERLAPPEDWINDOW);
    SetWindowPos(window, HWND_TOP, m.rcMonitor.left, m.rcMonitor.top, m.rcMonitor.right - m.rcMonitor.left, m.rcMonitor.bottom - m.rcMonitor.top, SWP_NOOWNERZORDER | SWP_FRAMECHANGED);
  } else {
    SetWindowLongPtrW(window, GWL_STYLE, style | WS_OVERLAPPEDWINDOW); SetWindowPlacement(window, &before);
    SetWindowPos(window, 0, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOOWNERZORDER | SWP_FRAMECHANGED);
  }
  full = !full;
}

/* Keys. Named keys and shortcuts are taken from the key itself; everything that makes text comes
   as characters, so that layouts, dead keys and input methods do their work. */
static void key(uint32_t code, uint32_t mods) { reader_input(true); ok(kernel_key(&K, code, mods)); soon(); }
static bool pressed(int vk) { return GetKeyState(vk) < 0; }
static bool eaten; /* the key that is down was used, so the character Windows makes of it is not */

static int hex(char c) { return c >= '0' && c <= '9' ? c - '0' : c >= 'A' && c <= 'F' ? c - 'A' + 10 : c >= 'a' && c <= 'f' ? c - 'a' + 10 : -1; }
/* A text the person here asked for, for another program to paste. It comes with its signs as %XX. */
void window_copy(const char* s, size_t n) {
  char* plain = take(n + 1); size_t m = 0;
  for (size_t i = 0; i < n; i++) if (s[i] == '%' && i + 2 < n && hex(s[i + 1]) >= 0 && hex(s[i + 2]) >= 0) { plain[m++] = (char)(hex(s[i + 1]) << 4 | hex(s[i + 2])); i += 2; } else plain[m++] = s[i];
  wchar_t* w = wide(plain, m); size_t size = (wlen(w) + 1) * 2; bool done = false;
  if (OpenClipboard(window)) {
    HGLOBAL h = EmptyClipboard() ? GlobalAlloc(GMEM_MOVEABLE, size) : 0; void* to = h ? GlobalLock(h) : 0;
    if (to) { memcpy(to, w, size); GlobalUnlock(h); done = SetClipboardData(CF_UNICODETEXT, h) != 0; } /* from then on it is Windows' */
    if (h && !done) GlobalFree(h);
    CloseClipboard();
  }
  drop(w); drop(plain);
  if (!done) ok(kernel_note(&K, "Another program holds the clipboard. Try it once more."));
}
static void paste(void) {
  if (!OpenClipboard(window)) return;
  HANDLE h = GetClipboardData(CF_UNICODETEXT); const wchar_t* s = h ? GlobalLock(h) : 0;
  if (s) {
    /* Pasted text is only ever text: no control characters, a Tab must not move the focus, and a
       last line end would press Enter. */
    size_t n = 0, max = GlobalSize(h) / 2, i = 0; while (n < max && s[n]) n++;
    if (n && s[n - 1] == '\n') n--; if (n && s[n - 1] == '\r') n--;
    bool cut = n > 65536; if (cut) n = 65536;
    uint32_t its = age;
    for (; i < n && its == age; i++) {
      uint32_t c = s[i];
      if (c == '\r') { if (i + 1 < n && s[i + 1] == '\n') continue; c = '\n'; }
      if (c == '\n') key(13, 0);
      else if (c == '\t') { key(' ', 0); key(' ', 0); }
      else if (c >= 0xD800 && c < 0xDC00) { if (i + 1 < n && s[i + 1] >= 0xDC00 && s[i + 1] < 0xE000) { key(typed(0x10000 + ((c - 0xD800) << 10) + (s[i + 1] - 0xDC00u)), 0); i++; } }
      else if (c >= 32 && c != 127 && !(c >= 0x80 && c < 0xA0) && !(c >= 0xDC00 && c < 0xE000)) key(c, 0);
    }
    if (cut) ok(kernel_note(&K, "Only the first 64 KB were pasted."));
    GlobalUnlock(h);
  }
  CloseClipboard();
}

static uint32_t named(WPARAM vk) {
  switch (vk) {
    case VK_UP: return K_UP; case VK_DOWN: return K_DOWN; case VK_LEFT: return K_LEFT; case VK_RIGHT: return K_RIGHT;
    case VK_HOME: return K_HOME; case VK_END: return K_END; case VK_PRIOR: return K_PGUP; case VK_NEXT: return K_PGDN; case VK_DELETE: return K_DELETE;
    case VK_RETURN: return 13; case VK_ESCAPE: return 27; case VK_BACK: return 8; case VK_TAB: return 9;
  }
  return vk >= VK_F1 && vk <= VK_F12 ? K_F0 + 1 + (uint32_t)(vk - VK_F1) : 0;
}
/* F9 talks: a tap or held. When another window takes the keys, Windows doesn't say that it was let go. */
static bool talking;
static void talked(void) { if (talking) { talking = false; key(K_TALKED, 0); } }
/* True when the key was used. */
static bool key_down(WPARAM vk, LPARAM l) {
  bool again = l >> 30 & 1, shift = pressed(VK_SHIFT), ctrl = pressed(VK_CONTROL), alt = pressed(VK_MENU) || l >> 29 & 1;
  uint32_t mods = (shift ? M_SHIFT : 0) | (ctrl ? M_CTRL : 0) | (alt ? M_ALT : 0);
  if (vk == VK_PROCESSKEY || vk == VK_PACKET) return false;
  if ((vk == VK_F11 && !ctrl && !alt) || (vk == VK_RETURN && alt && !ctrl)) { if (!again) window_full(); return true; }
  if (vk == VK_F4 && alt) return false; /* Windows closes the window */
  if ((vk == 'V' && ctrl && !alt) || (vk == VK_INSERT && shift && !ctrl && !alt)) { paste(); return true; }
  if (vk == VK_F9 && !mods) { if (!talking) { talking = true; key(K_F0 + 9, 0); } return true; }
  uint32_t c = named(vk);
  if (c) { key(c, mods); return true; }
  if (ctrl == alt) return false; /* plain text; Ctrl and Alt together are AltGr */
  if ((vk >= 'A' && vk <= 'Z') || (vk >= '0' && vk <= '9')) c = (uint32_t)vk; else c = MapVirtualKeyW((UINT)vk, MAPVK_VK_TO_CHAR) & 0x7fffffff;
  if (c < 32 || c > 0xffff) return false;
  if (c >= 'A' && c <= 'Z') c += 32;
  key(c, mods); return true;
}
static void character(uint32_t c) {
  static uint32_t high;
  if (c >= 0xD800 && c < 0xDC00) { high = c; return; }
  if (c >= 0xDC00 && c < 0xE000) { if (!high) return; c = 0x10000 + ((high - 0xD800) << 10) + (c - 0xDC00); }
  high = 0;
  if (c >= 32 && c != 127 && !(c >= 0x80 && c < 0xA0)) key(typed(c), 0);
}

/* One finger or the left button: down, moves from cell to cell, up. */
static void point(uint32_t kind, int x, int y) {
  int s = (int)cell; x = (x - left) / s; y = (y - top) / (2 * s);
  if (x < 0) x = 0; if (y < 0) y = 0; if (x >= (int)K.cols) x = (int)K.cols - 1; if (y >= (int)K.rows) y = (int)K.rows - 1;
  if (kind == 0) down = true;
  else if (kind == 4) down = false; /* the right button: the menu */
  else if (!down) return;
  else if (kind == 1 && held_x == (uint32_t)x && held_y == (uint32_t)y) return;
  if (kind == 2) down = false;
  held_x = (uint32_t)x; held_y = (uint32_t)y; reader_input(false);
  ok(kernel_pointer(&K, kind + (finger ? 0 : 8), held_x, held_y)); soon(); /* 8: it was a mouse */
}
static void let_go(void) { if (down) { down = false; ok(kernel_pointer(&K, 2, held_x, held_y)); soon(); } }
RECT window_cells(int x, int y, int w, int h) {
  int s = (int)cell; POINT p = {left + x * s, top + y * 2 * s}; ClientToScreen(window, &p);
  return (RECT){p.x, p.y, p.x + w * s, p.y + h * 2 * s};
}
void window_press(uint32_t x, uint32_t y) {
  let_go();
  if (x >= K.cols || y >= K.rows || !ok(kernel_pointer(&K, 0, x, y))) return;
  ok(kernel_pointer(&K, 2, x, y)); soon();
}
static bool touch(UINT m, WPARAM w, LPARAM l) {
  POINTER_INPUT_TYPE type = 0; UINT32 id = GET_POINTERID_WPARAM(w);
  if (!GetPointerType(id, &type) || (type != PT_TOUCH && type != PT_PEN)) return false; /* a mouse comes as a mouse */
  POINT p = {GET_X_LPARAM(l), GET_Y_LPARAM(l)}; ScreenToClient(window, &p);
  if (m == WM_POINTERDOWN && !finger) { finger = id; let_go(); point(0, p.x, p.y); }
  else if (id == finger && m == WM_POINTERUPDATE) point(1, p.x, p.y);
  else if (id == finger && m == WM_POINTERUP) { point(1, p.x, p.y); point(2, p.x, p.y); finger = 0; }
  return true;
}

static LRESULT CALLBACK handle(HWND w, UINT m, WPARAM a, LPARAM l) {
  static int turned; static UINT taskbar;
  if (!K.h && m != WM_CREATE) return DefWindowProcW(w, m, a, l);
  switch (m) {
    case WM_CREATE: taskbar = RegisterWindowMessageW(L"TaskbarCreated"); return 0;
    case WM_GETOBJECT: if ((LONG)l == OBJID_CLIENT) return reader_object(a); break;
    case WM_ERASEBKGND: return 1;
    case WM_PAINT: { PAINTSTRUCT p; HDC d = BeginPaint(w, &p); draw(d); EndPaint(w, &p); return 0; }
    case WM_SIZE: ok(kernel_leaving(&K, a == SIZE_MINIMIZED)); if (a != SIZE_MINIMIZED) window_size(); else soon(); return 0;
    case WM_SHOWWINDOW: ok(kernel_leaving(&K, !a)); soon(); break;
    case WM_GETMINMAXINFO: {
      RECT r = {0, 0, 20 * (LONG)cell, 16 * (LONG)cell};
      AdjustWindowRectExForDpi(&r, WS_OVERLAPPEDWINDOW, FALSE, 0, dpi());
      ((MINMAXINFO*)l)->ptMinTrackSize = (POINT){r.right - r.left, r.bottom - r.top}; return 0;
    }
    case WM_DPICHANGED: { RECT* r = (RECT*)l; SetWindowPos(w, 0, r->left, r->top, r->right - r->left, r->bottom - r->top, SWP_NOZORDER | SWP_NOACTIVATE); window_size(); return 0; }
    case WM_KEYDOWN: eaten = key_down(a, l); return 0;
    case WM_SYSKEYDOWN: eaten = key_down(a, l); if (eaten || a == VK_MENU || a == VK_F10) return 0; break;
    case WM_KILLFOCUS: talked(); break;
    case WM_KEYUP: eaten = false; if (a == VK_F9) talked(); return 0;
    case WM_SYSKEYUP: eaten = false; if (a == VK_F9) talked(); if (a == VK_MENU || a == VK_F10) return 0; break; /* or the next key would go to a menu */
    case WM_CHAR: if (!eaten) character((uint32_t)a); return 0;
    case WM_SYSCHAR: return 0; /* no beep */
    case WM_DEADCHAR: case WM_SYSDEADCHAR: return 0;
    case WM_IME_STARTCOMPOSITION: { /* what is being composed appears in the lower part, where the prompt usually is */
      HIMC c = ImmGetContext(w);
      if (c) { COMPOSITIONFORM f = {CFS_POINT, {left + 2 * (int)cell, top + (int)high_px - 6 * (int)cell}, {0, 0, 0, 0}}; ImmSetCompositionWindow(c, &f); ImmReleaseContext(w, c); }
      eaten = false; break;
    }
    case WM_LBUTTONDOWN: case WM_LBUTTONDBLCLK: if (finger) return 0; SetCapture(w); point(0, GET_X_LPARAM(l), GET_Y_LPARAM(l)); return 0;
    case WM_RBUTTONDOWN: case WM_RBUTTONDBLCLK: if (!finger) point(4, GET_X_LPARAM(l), GET_Y_LPARAM(l)); return 0;
    case WM_MOUSEMOVE: if (down && !finger) point(1, GET_X_LPARAM(l), GET_Y_LPARAM(l)); return 0;
    case WM_LBUTTONUP: if (!finger) { point(2, GET_X_LPARAM(l), GET_Y_LPARAM(l)); ReleaseCapture(); } return 0;
    case WM_CAPTURECHANGED: case WM_CANCELMODE: if (!finger) let_go(); break;
    case WM_MOUSEWHEEL:
      if (GET_KEYSTATE_WPARAM(a) & MK_CONTROL) return 0;
      turned += GET_WHEEL_DELTA_WPARAM(a);
      for (; turned >= WHEEL_DELTA; turned -= WHEEL_DELTA) key(K_PGUP, 0);
      for (; turned <= -WHEEL_DELTA; turned += WHEEL_DELTA) key(K_PGDN, 0);
      return 0;
    case WM_POINTERDOWN: case WM_POINTERUPDATE: case WM_POINTERUP: if (touch(m, a, l)) return 0; break;
    case WM_POINTERCAPTURECHANGED: if (finger) { finger = 0; let_go(); } break;
    /* While Windows runs a loop of its own, for a menu or a window being moved, a timer keeps Heme going. */
    case WM_ENTERSIZEMOVE: case WM_ENTERMENULOOP: SetTimer(w, 1, 15, 0); return 0;
    case WM_EXITSIZEMOVE: case WM_EXITMENULOOP: KillTimer(w, 1); return 0;
    case WM_TIMER: soon(); beat(); return 0;
    case WM_SYSCOMMAND: if ((a & 0xfff0) == SC_KEYMENU) return 0; if ((a & 0xfff0) == 0x100) { links_ask(); return 0; } break;
    case WM_INITMENUPOPUP: CheckMenuItem(GetSystemMenu(w, FALSE), 0x100, links_on() ? MF_CHECKED : MF_UNCHECKED); break;
    case WM_CLOSE: save_now(); if (quiet) ShowWindow(w, SW_HIDE); else quit(0); return 0;
    case WM_QUERYENDSESSION: return TRUE;
    case WM_ENDSESSION: if (a) { save_now(); quit(0); } return 0;
    case WM_POWERBROADCAST:
      if (a == PBT_APMSUSPEND) {
        /* Windows waits two seconds for this. The other devices have to ask once for what was in front here. */
        ok(kernel_leaving(&K, 2));
        for (int i = 0; i < 24; i++) { soon(); beat(); if (!link_on()) break; Sleep(50); }
        save_now();
      }
      if (a == PBT_APMRESUMEAUTOMATIC) { ok(kernel_leaving(&K, 0)); link_hurry(GetTickCount64()); soon(); }
      return TRUE;
    case WM_COPYDATA: { /* a second start, or a browser */
      COPYDATASTRUCT* c = (COPYDATASTRUCT*)l; const wchar_t* s = c->lpData; size_t n = c->cbData / 2;
      if (c->dwData != 1 && c->dwData != 2) return FALSE;
      if (n && n < 2048 && !s[n - 1]) invited(s, c->dwData == 2);
      else if (!n) PostMessageW(w, WM_COMMAND, 1, 0);
      return TRUE;
    }
    case WM_ASK: join_ask(); return 0;
    case WM_COMMAND: tray_command(LOWORD(a)); return 0;
    case WM_TRAY: tray_event(l); return 0;
    case WM_BALLOON: tray_balloon((const wchar_t*)a, (const wchar_t*)l); return 0;
    default: if (taskbar && m == taskbar && quiet) { tray_remove(); tray_add(); return 0; }
  }
  return DefWindowProcW(w, m, a, l);
}

void window_listening(bool on) { SetWindowTextW(window, on ? L"Heme \x25CF listening" : L"Heme"); }

void window_make(void) {
  HINSTANCE me = GetModuleHandleW(0);
  WNDCLASSEXW c = {sizeof c, CS_DBLCLKS, handle, 0, 0, me, LoadIconW(me, MAKEINTRESOURCEW(1)), LoadCursorW(0, (LPCWSTR)IDC_ARROW), 0, 0, L"Heme", 0};
  canvas = CreateCompatibleDC(0); RegisterClassExW(&c);
  window = CreateWindowExW(0, L"Heme", L"Heme", WS_OVERLAPPEDWINDOW, CW_USEDEFAULT, CW_USEDEFAULT, 800, 600, 0, 0, me, 0);
  if (!window) ExitProcess(1);
  /* 120 by 36 cells, or what the screen has room for. */
  UINT d = dpi(); LONG s = (LONG)scale_for(d); RECT r = {0, 0, 1200 * s, 720 * s}, was; MONITORINFO m = {sizeof m, {0, 0, 0, 0}, {0, 0, 0, 0}, 0};
  AdjustWindowRectExForDpi(&r, WS_OVERLAPPEDWINDOW, FALSE, 0, d); GetWindowRect(window, &was); GetMonitorInfoW(MonitorFromWindow(window, MONITOR_DEFAULTTOPRIMARY), &m);
  LONG w = r.right - r.left, h = r.bottom - r.top, room_w = m.rcWork.right - m.rcWork.left, room_h = m.rcWork.bottom - m.rcWork.top;
  if (w > room_w) w = room_w; if (h > room_h) h = room_h;
  if (was.left + w > m.rcWork.right) was.left = m.rcWork.right - w; if (was.top + h > m.rcWork.bottom) was.top = m.rcWork.bottom - h;
  SetWindowPos(window, 0, was.left, was.top, w, h, SWP_NOZORDER | SWP_NOACTIVATE);
  BOOL dark = TRUE; DwmSetWindowAttribute(window, 20, &dark, sizeof dark);
  HMENU menu = GetSystemMenu(window, FALSE);
  if (menu) { InsertMenuW(menu, SC_CLOSE, MF_BYCOMMAND | MF_STRING, 0x100, L"Open heme:// invitations here\x2026"); InsertMenuW(menu, SC_CLOSE, MF_BYCOMMAND | MF_SEPARATOR, 0, 0); }
}
void window_show(void) {
  if (!picture) { window_size(); }
  ShowWindow(window, IsIconic(window) ? SW_RESTORE : SW_SHOW); SetForegroundWindow(window); soon();
}
