/* The connection to the hub. A hub at home gets a raw pipe: after `HEME1\n` every frame is a
   little-endian u32 length and that many bytes. A hub with a certificate gets a WebSocket. One
   thread serves a connection; the main thread hands it frames one at a time. */
#include "win.h"
#include <winhttp.h>

enum { FRAME = 1 << 16, MUCH = 8 << 20 };
typedef struct {
  volatile LONG held; uint32_t id, age; bool secure; char host[256], port[8];
  HANDLE stop, more;
  volatile LONG full; uint32_t len; uint8_t out[FRAME + 4]; /* belongs to the thread while `full` */
} pipe_t;

/* Both threads hold a pipe; the one that lets go last throws it away. */
static void let_go(pipe_t* p) { if (InterlockedDecrement(&p->held)) return; CloseHandle(p->stop); CloseHandle(p->more); drop(p); }

static pipe_t* now_on; static bool up, told;
static char target[300]; static uint32_t count, tries; static uint64_t next_try, since;

/* The thread. `stop` is the only thing that ends it from outside. */
static void say_frame(pipe_t* p, const void* b, size_t n) {
  while (posted() > MUCH && WaitForSingleObject(p->stop, 5) == WAIT_TIMEOUT) {} /* a flood waits, it does not pile up */
  post(I_FRAME, p->age, p->id, 0, b, n);
}
static const char* raw(pipe_t* p) {
  ADDRINFOA hint = {0, AF_UNSPEC, SOCK_STREAM, IPPROTO_TCP, 0, 0, 0, 0}, *found = 0; const char* why = "nobody knows that name.";
  if (getaddrinfo(p->host, p->port, &hint, &found)) return why;
  SOCKET s = INVALID_SOCKET; HANDLE happened = WSACreateEvent(), all[3] = {p->stop, happened, p->more};
  for (ADDRINFOA* a = found; a && s == INVALID_SOCKET; a = a->ai_next) {
    s = WSASocketW(a->ai_family, a->ai_socktype, a->ai_protocol, 0, 0, WSA_FLAG_OVERLAPPED | WSA_FLAG_NO_HANDLE_INHERIT);
    if (s == INVALID_SOCKET) continue;
    WSANETWORKEVENTS e; bool good = false; WSAResetEvent(happened); WSAEventSelect(s, happened, FD_CONNECT);
    if (!connect(s, a->ai_addr, (int)a->ai_addrlen)) good = true;
    else if (WSAGetLastError() == WSAEWOULDBLOCK) {
      DWORD w = WaitForMultipleObjects(2, all, FALSE, 10000);
      if (w == WAIT_OBJECT_0) { closesocket(s); freeaddrinfo(found); WSACloseEvent(happened); return ""; }
      good = w == WAIT_OBJECT_0 + 1 && !WSAEnumNetworkEvents(s, happened, &e) && e.lNetworkEvents & FD_CONNECT && !e.iErrorCode[FD_CONNECT_BIT];
    }
    if (!good) { closesocket(s); s = INVALID_SOCKET; }
  }
  freeaddrinfo(found);
  if (s == INVALID_SOCKET) { WSACloseEvent(happened); return "nothing answers there."; }
  /* No delay for small frames, and a peer that vanished is noticed within 40 seconds. */
  static const DWORD options[][3] = {{IPPROTO_TCP, TCP_NODELAY, 1}, {SOL_SOCKET, SO_KEEPALIVE, 1}, {IPPROTO_TCP, TCP_KEEPIDLE, 20}, {IPPROTO_TCP, TCP_KEEPINTVL, 5}, {IPPROTO_TCP, TCP_KEEPCNT, 4}};
  for (int i = 0; i < 5; i++) setsockopt(s, (int)options[i][0], (int)options[i][1], (const char*)&options[i][2], 4);
  WSAEventSelect(s, happened, FD_READ | FD_WRITE | FD_CLOSE);
  uint8_t* in = take(FRAME + 4); size_t have = 0; uint32_t at = 0, len = 0;
  bool done = send(s, "HEME1\n", 6, 0) != 6; /* six bytes always fit into a fresh connection */
  if (!done) post(I_UP, p->age, p->id, 0, 0, 0);
  while (!done) {
    if (at < len) {
      int n = send(s, (char*)p->out + at, (int)(len - at), 0);
      if (n == SOCKET_ERROR) { if (WSAGetLastError() != WSAEWOULDBLOCK) break; }
      else { at += (uint32_t)n; if (at < len) continue; at = len = 0; InterlockedExchange(&p->full, 0); SetEvent(wake); }
    }
    DWORD w = WaitForMultipleObjects(at < len ? 2 : 3, all, FALSE, INFINITE);
    if (w == WAIT_OBJECT_0 + 2) { len = p->len; at = 0; continue; }
    if (w != WAIT_OBJECT_0 + 1) break;
    WSANETWORKEVENTS e; if (WSAEnumNetworkEvents(s, happened, &e)) break;
    for (;;) {
      int n = recv(s, (char*)in + have, (int)(FRAME + 4 - have), 0);
      if (n == SOCKET_ERROR && WSAGetLastError() == WSAEWOULDBLOCK) break;
      if (n <= 0) { done = true; break; }
      have += (size_t)n;
      size_t from = 0; uint32_t size;
      while (have - from >= 4) {
        memcpy(&size, in + from, 4);
        if (size > FRAME) { done = true; break; } /* not a hub */
        if (have - from - 4 < size) break;
        if (size) say_frame(p, in + from + 4, size);
        from += 4 + size;
      }
      if (done) break;
      memmove(in, in + from, have - from); have -= from;
      if (WaitForSingleObject(p->stop, 0) == WAIT_OBJECT_0) { done = true; break; }
    }
  }
  closesocket(s); WSACloseEvent(happened); drop(in);
  return "";
}

static const char* sealed(pipe_t* p) {
  static void* session; const char* why = ""; DWORD e = 0, n; static char line[80];
  if (!session) session = net_session();
  wchar_t* host = wide(p->host, str_len(p->host)); uint32_t port = 0; for (const char* c = p->port; *c; c++) port = port * 10 + (uint32_t)(*c - '0');
  call_t c, s; call_make(&c, false); call_make(&s, true); DWORD_PTR context = (DWORD_PTR)&c;
  HINTERNET site = session ? WinHttpConnect(session, host, (INTERNET_PORT)port, 0) : 0, r = site ? WinHttpOpenRequest(site, L"GET", L"/ws", 0, 0, 0, WINHTTP_FLAG_SECURE) : 0, ws = 0;
  HANDLE first[2] = {p->stop, c.ready};
  DWORD off = WINHTTP_DISABLE_COOKIES | WINHTTP_DISABLE_REDIRECTS | WINHTTP_DISABLE_AUTHENTICATION, high = WINHTTP_AUTOLOGON_SECURITY_LEVEL_HIGH, beat_ms = 20000, status = 0;
  if (!r) e = GetLastError();
  else if (!WinHttpSetOption(r, WINHTTP_OPTION_CONTEXT_VALUE, &context, sizeof context) || !WinHttpSetOption(r, WINHTTP_OPTION_DISABLE_FEATURE, &off, sizeof off)
    || !WinHttpSetOption(r, WINHTTP_OPTION_AUTOLOGON_POLICY, &high, sizeof high) || !WinHttpSetOption(r, WINHTTP_OPTION_UPGRADE_TO_WEB_SOCKET, 0, 0)) e = GetLastError();
  for (int step = 0; step < 2 && !e; step++) {
    if (!(step ? WinHttpReceiveResponse(r, 0) : WinHttpSendRequest(r, 0, 0, 0, 0, 0, context))) { e = GetLastError(); break; }
    DWORD w = WaitForMultipleObjects(2, first, FALSE, 15000);
    if (w == WAIT_OBJECT_0) { e = ERROR_CANCELLED; break; }
    e = w == WAIT_OBJECT_0 + 1 ? c.error : WAIT_TIMEOUT;
  }
  n = sizeof status;
  if (!e && (!WinHttpQueryHeaders(r, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, 0, &status, &n, 0) || status != 101)) { why = "it is a web server, but no hub."; e = ERROR_CANCELLED; }
  if (!e && !(ws = WinHttpWebSocketCompleteUpgrade(r, (DWORD_PTR)&s))) e = GetLastError();
  if (r) call_end(&c, r); else call_end(&c, 0);
  if (ws) {
    WinHttpSetOption(ws, WINHTTP_OPTION_WEB_SOCKET_KEEPALIVE_INTERVAL, &beat_ms, sizeof beat_ms);
    HANDLE all[4] = {p->stop, s.ready, s.wrote, p->more}; bool good = true; uint8_t* in = take(FRAME); size_t have = 0;
    WinHttpSetTimeouts(ws, 15000, 15000, 15000, 0); /* a quiet hub is not a dead one */
    post(I_UP, p->age, p->id, 0, 0, 0);
    good = !WinHttpWebSocketReceive(ws, in, FRAME, 0, 0);
    while (good) {
      DWORD w = WaitForMultipleObjects(4, all, FALSE, INFINITE);
      if (w == WAIT_OBJECT_0 + 1) {
        if (s.error || s.kind == WINHTTP_WEB_SOCKET_CLOSE_BUFFER_TYPE) break;
        have += s.got;
        bool part = s.kind == WINHTTP_WEB_SOCKET_BINARY_FRAGMENT_BUFFER_TYPE || s.kind == WINHTTP_WEB_SOCKET_UTF8_FRAGMENT_BUFFER_TYPE;
        if (part && have >= FRAME) break; /* no hub sends a longer frame */
        if (!part) { if (s.kind == WINHTTP_WEB_SOCKET_BINARY_MESSAGE_BUFFER_TYPE && have) say_frame(p, in, have); have = 0; }
        good = !WinHttpWebSocketReceive(ws, in + have, (DWORD)(FRAME - have), 0, 0);
      } else if (w == WAIT_OBJECT_0 + 2) { if (s.write_error) break; InterlockedExchange(&p->full, 0); SetEvent(wake); }
      else if (w == WAIT_OBJECT_0 + 3) good = !WinHttpWebSocketSend(ws, WINHTTP_WEB_SOCKET_BINARY_MESSAGE_BUFFER_TYPE, p->out + 4, p->len - 4);
      else break;
    }
    call_end(&s, ws); drop(in);
  } else {
    call_end(&s, 0);
    if (!*why && e != ERROR_CANCELLED) { why = net_why(e); if (!why) { put_str(put_num(put_str(line, "error "), e), "."); why = line; } }
  }
  if (site) WinHttpCloseHandle(site);
  drop(host); return why;
}
static DWORD WINAPI serve(void* with) {
  pipe_t* p = with; const char* why = p->secure ? sealed(p) : raw(p);
  post(I_DOWN, p->age, p->id, 0, why, str_len(why) + 1);
  let_go(p);
  return 0;
}

/* The main thread's side. */
static void hang_up(void) { if (now_on) { SetEvent(now_on->stop); let_go(now_on); now_on = 0; } up = false; }
void link_drop(void) { hang_up(); target[0] = 0; next_try = 0; tries = 0; told = false; }

/* Half a second, doubling up to half a minute, and spread so that a hub which comes back is not
   met by every device at once. */
static void later(uint64_t now) {
  uint32_t dice = 0; random_bytes(&dice, sizeof dice);
  uint64_t wait = tries >= 6 ? 30000 : 500u << tries;
  if (tries < 6) tries++;
  next_try = now + wait / 2 + dice % (wait / 2 + 1);
}
/* Said once for each address, since trying goes on. */
static void complain(const char* why) {
  char line[500]; if (told) return;
  told = true; put_str(put_str(put_str(put_str(line, "Can't reach the hub "), target), ": "), why);
  ok(kernel_note(&K, line));
}
/* HOST:PORT, [IPV6]:PORT or https://HOST[:PORT]. Port 443 means a certificate too. */
static bool split(pipe_t* p) {
  const char* s = target; if (starts(s, "https://")) { p->secure = true; s += 8; } else if (starts(s, "wss://")) { p->secure = true; s += 6; } else if (starts(s, "http://")) s += 7;
  size_t n = 0; while (s[n] && s[n] != '/' && s[n] != '#') n++;
  size_t c = n; while (c && s[c - 1] >= '0' && s[c - 1] <= '9') c--;
  bool port = c > 0 && s[c - 1] == ':' && c < n && n - c < 6 && !(c > 1 && s[0] == '[' && s[c - 2] != ']');
  size_t h = port ? c - 1 : n;
  if (!port && !p->secure) return false;
  if (port) memcpy(p->port, s + c, n - c); else put_str(p->port, "443");
  uint32_t v = 0; for (const char* d = p->port; *d; d++) v = v * 10 + (uint32_t)(*d - '0');
  if (!v || v > 65535 || !h || h > 250) return false;
  if (v == 443) p->secure = true;
  bool six = s[0] == '[' && s[h - 1] == ']';
  for (size_t i = 0; i < h; i++) if ((uint8_t)s[i] <= 32 || (uint8_t)s[i] >= 127 || s[i] == '@' || (s[i] == ':' && !six)) return false;
  if (six && !p->secure) memcpy(p->host, s + 1, h - 2); else memcpy(p->host, s, h);
  return true;
}
static void try_now(void) {
  static bool sockets; WSADATA d; next_try = 0;
  if (!sockets) sockets = !WSAStartup(0x0202, &d);
  pipe_t* p = take(sizeof *p);
  if (!split(p)) { drop(p); complain("it is not HOST:PORT."); return; }
  p->held = 2; p->age = age; p->id = ++count; p->stop = CreateEventW(0, TRUE, FALSE, 0); p->more = CreateEventW(0, FALSE, FALSE, 0);
  HANDLE t = thread(serve, p);
  if (t) { CloseHandle(t); now_on = p; } else { p->held = 1; let_go(p); later(GetTickCount64()); }
}
void link_dial(uint64_t now) {
  uint32_t n = 0; char to[sizeof target];
  if (!ok(kernel_dial(&K, &n))) return;
  if (n >= sizeof to) n = 0;
  memcpy(to, kernel_at(&K, K.buf), n); to[n] = 0;
  if (same(to, target)) return;
  bool was = up; link_drop(); put_str(target, to);
  if (was && !ok(kernel_linked(&K, 0))) return;
  if (n) next_try = now;
}
/* Takes a frame from the kernel only when the one before it has left. */
void link_send(void) {
  uint32_t n = 0;
  if (!up || !now_on || now_on->full || !ok(kernel_link_out(&K, &n)) || !n || n > FRAME || !now_on) return;
  memcpy(now_on->out, &n, 4); memcpy(now_on->out + 4, kernel_at(&K, K.buf), n); now_on->len = n + 4;
  InterlockedExchange(&now_on->full, 1); SetEvent(now_on->more);
}
void link_item(item_t* i, uint64_t now) {
  if (!now_on || i->id != count) return; /* from a connection that was given up */
  if (i->what == I_UP) { up = true; since = now; told = false; ok(kernel_linked(&K, 1)); }
  else if (i->what == I_FRAME) ok(kernel_link_in(&K, i->data, i->len));
  else if (i->what == I_DOWN) {
    bool was = up; hang_up();
    if (was && now - since > 10000) tries = 0; /* a hub that hangs up at once must not be hammered */
    later(now);
    if (i->data[0]) complain((char*)i->data);
    if (was) ok(kernel_linked(&K, 0));
  }
}
void link_tick(uint64_t now) { if (!now_on && next_try && now >= next_try) try_now(); }
bool link_on(void) { return up; }
void link_hurry(uint64_t now) { if (!now_on && target[0]) { tries = 0; next_try = now; } }
