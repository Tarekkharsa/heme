/* The web, through WinHTTP: plain reading, without anything that says who is asking. */
#include "win.h"
#include <winhttp.h>

enum { AT_ONCE = 4, BODY = 1 << 18, SECONDS = 15 };

/* WinHTTP tells this from threads of its own; whoever started the call waits for the events. */
static void CALLBACK told(HINTERNET h, DWORD_PTR context, DWORD what, void* info, DWORD len) {
  call_t* c = (call_t*)context; (void)h;
  if (!c) return;
  switch (what) {
    case WINHTTP_CALLBACK_STATUS_SENDREQUEST_COMPLETE: case WINHTTP_CALLBACK_STATUS_HEADERS_AVAILABLE: SetEvent(c->ready); break;
    case WINHTTP_CALLBACK_STATUS_READ_COMPLETE:
      if (c->socket) { WINHTTP_WEB_SOCKET_STATUS* s = info; c->got = s->dwBytesTransferred; c->kind = s->eBufferType; } else c->got = len;
      SetEvent(c->ready); break;
    case WINHTTP_CALLBACK_STATUS_WRITE_COMPLETE: SetEvent(c->wrote); break;
    case WINHTTP_CALLBACK_STATUS_REQUEST_ERROR: {
      WINHTTP_ASYNC_RESULT* r = info; DWORD e = r->dwError ? r->dwError : ERROR_GEN_FAILURE;
      if (c->socket && ((WINHTTP_WEB_SOCKET_ASYNC_RESULT*)info)->Operation == WINHTTP_WEB_SOCKET_SEND_OPERATION) { c->write_error = e; SetEvent(c->wrote); }
      else { c->error = e; SetEvent(c->ready); }
      break;
    }
    case WINHTTP_CALLBACK_STATUS_HANDLE_CLOSING: SetEvent(c->closed); break;
  }
}
void call_make(call_t* c, bool socket) {
  memset(c, 0, sizeof *c); c->socket = socket;
  c->ready = CreateEventW(0, FALSE, FALSE, 0); c->wrote = CreateEventW(0, FALSE, FALSE, 0); c->closed = CreateEventW(0, TRUE, FALSE, 0);
}
void call_end(call_t* c, void* h) {
  if (h) { WinHttpCloseHandle(h); WaitForSingleObject(c->closed, INFINITE); }
  CloseHandle(c->ready); CloseHandle(c->wrote); CloseHandle(c->closed);
}
void* net_session(void) {
  HINTERNET s = WinHttpOpen(L"", WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, 0, 0, WINHTTP_FLAG_ASYNC);
  if (!s) s = WinHttpOpen(L"", WINHTTP_ACCESS_TYPE_NO_PROXY, 0, 0, WINHTTP_FLAG_ASYNC);
  if (!s) return 0;
  WinHttpSetStatusCallback(s, told, WINHTTP_CALLBACK_FLAG_ALL_COMPLETIONS | WINHTTP_CALLBACK_FLAG_HANDLES, 0);
  WinHttpSetTimeouts(s, SECONDS * 1000, SECONDS * 1000, SECONDS * 1000, SECONDS * 1000);
  return s;
}
const char* net_why(DWORD e) {
  switch (e) {
    case ERROR_WINHTTP_NAME_NOT_RESOLVED: return "Nobody knows that name.";
    case ERROR_WINHTTP_CANNOT_CONNECT: return "It is not possible to connect.";
    case ERROR_WINHTTP_CONNECTION_ERROR: return "The connection broke off.";
    case ERROR_WINHTTP_TIMEOUT: case WAIT_TIMEOUT: return "No answer within 15 seconds.";
    case ERROR_WINHTTP_SECURE_FAILURE: return "Its certificate is not one this computer trusts.";
    case ERROR_WINHTTP_INVALID_SERVER_RESPONSE: return "The answer is not from a web server.";
    case ERROR_WINHTTP_CLIENT_AUTH_CERT_NEEDED: return "It asks for a certificate that says who you are, and it does not get one.";
  }
  return 0;
}

static void* session; static volatile LONG running;
void net_start(void) { session = net_session(); }

typedef struct { uint32_t age, id; char url[]; } ask_t;

/* Splits an address and makes it plain: no spaces, no user names, and other letters written as %XX. */
static const char* split(const char* url, wchar_t* host, size_t cap, uint16_t* port, bool* secure, wchar_t** path) {
  static const char hex[] = "0123456789ABCDEF"; char low[9] = {0};
  for (int i = 0; i < 8 && url[i]; i++) low[i] = url[i] >= 'A' && url[i] <= 'Z' ? url[i] + 32 : url[i];
  *secure = starts(low, "https://");
  if (!*secure && !starts(low, "http://")) return "That is not a web address.";
  const char *h = url + (*secure ? 8 : 7), *e = h, *p; uint32_t n = 0;
  for (const char* c = url; *c; c++) if ((uint8_t)*c <= 32 || *c == 127 || *c == '\\') return "That is not a web address.";
  while (*e && *e != '/' && *e != '?' && *e != '#') if (*e++ == '@') return "An address with a user name in it is not used.";
  const char* colon = e; while (colon > h && colon[-1] >= '0' && colon[-1] <= '9') colon--;
  p = e; *port = *secure ? 443 : 80;
  if (colon > h && colon[-1] == ':') {
    for (const char* c = colon; c < e && n < 100000; c++) n = n * 10 + (uint32_t)(*c - '0');
    if (colon < e) { if (!n || n > 65535) return "That is not a web address."; *port = (uint16_t)n; }
    e = colon - 1;
  }
  wchar_t* w = wide(h, (size_t)(e - h)); bool fits = e > h && wlen(w) < cap; if (fits) wput(host, w); drop(w);
  if (!fits) return "That is not a web address.";
  wchar_t* o = *path = take((str_len(p) * 3 + 2) * 2);
  if (*p != '/') *o++ = '/';
  for (; *p && *p != '#'; p++) if ((uint8_t)*p < 128) *o++ = (wchar_t)*p; else { *o++ = '%'; *o++ = hex[(uint8_t)*p >> 4]; *o++ = hex[*p & 15]; }
  return 0;
}

static DWORD WINAPI fetch(void* with) {
  ask_t* a = with; wchar_t host[256], *path = 0; uint16_t port; bool secure; char* body = 0; uint32_t len = 0; DWORD status = 0, n = sizeof status;
  uint64_t end = GetTickCount64() + SECONDS * 1000; call_t c; HINTERNET site = 0, r = 0; char line[100];
  const char* why = split(a->url, host, 256, &port, &secure, &path); DWORD e = 0;
  call_make(&c, false);
#define LEFT (GetTickCount64() < end ? (DWORD)(end - GetTickCount64()) : 0)
/* Starts one step and waits for it, as long as there is time. */
#define STEP(start) (!e && ((c.error = 0), (start) || ((e = GetLastError()), false)) && (WaitForSingleObject(c.ready, LEFT) == WAIT_OBJECT_0 || ((e = WAIT_TIMEOUT), false)) && !(e = c.error))
  if (!why) {
    static LPCWSTR any[] = {L"*/*", 0}; DWORD off = WINHTTP_DISABLE_COOKIES | WINHTTP_DISABLE_REDIRECTS | WINHTTP_DISABLE_AUTHENTICATION | WINHTTP_DISABLE_KEEP_ALIVE, high = WINHTTP_AUTOLOGON_SECURITY_LEVEL_HIGH;
    DWORD_PTR context = (DWORD_PTR)&c;
    site = session ? WinHttpConnect(session, host, port, 0) : 0;
    r = site ? WinHttpOpenRequest(site, L"GET", path, 0, 0, any, (secure ? WINHTTP_FLAG_SECURE : 0) | WINHTTP_FLAG_ESCAPE_DISABLE | WINHTTP_FLAG_ESCAPE_DISABLE_QUERY) : 0;
    if (!r) e = GetLastError();
    else if (!WinHttpSetOption(r, WINHTTP_OPTION_CONTEXT_VALUE, &context, sizeof context) || !WinHttpSetOption(r, WINHTTP_OPTION_DISABLE_FEATURE, &off, sizeof off)
      || !WinHttpSetOption(r, WINHTTP_OPTION_AUTOLOGON_POLICY, &high, sizeof high)) e = GetLastError();
    if (STEP(WinHttpSendRequest(r, 0, 0, 0, 0, 0, context)) && STEP(WinHttpReceiveResponse(r, 0))) {
      if (!WinHttpQueryHeaders(r, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, 0, &status, &n, 0)) e = GetLastError();
      else if (status >= 300 && status < 400 && status != 304) why = "The address sends readers on to another one, and that is not followed.";
      else {
        body = take(BODY + 1);
        while (len <= BODY && STEP(WinHttpReadData(r, body + len, BODY + 1 - len, 0)) && c.got) len += c.got;
        if (len > BODY) why = "The answer is larger than 256 KB.";
      }
    }
    if (e && !why) { why = net_why(e); if (!why) { put_str(put_num(put_str(line, "The web request failed with code "), e), "."); why = line; } }
  }
  if (r) call_end(&c, r); else call_end(&c, 0);
  if (site) WinHttpCloseHandle(site);
  if (why) post(I_NET, a->age, a->id, 0, why, str_len(why)); else post(I_NET, a->age, a->id, status, body, len);
  drop(body); drop(path); drop(a);
  InterlockedDecrement(&running); SetEvent(wake);
  return 0;
}

/* Starts what waits, as far as there is room. The rest stays in the kernel, which asks again. */
void net_take(void) {
  while (running < AT_ONCE) {
    uint32_t len = 0, at = 0, id = 0;
    if (!ok(kernel_net_out(&K, &len)) || !len) return;
    const char* s = (const char*)kernel_at(&K, K.buf);
    while (at < len && s[at] >= '0' && s[at] <= '9') id = id * 10 + (uint32_t)(s[at++] - '0');
    if (at < len && s[at] == '\n') at++;
    const char* why = !(K.powers & 2) ? "This device may not read the web: --no-net was given." : len - at > 8192 ? "The address is too long." : 0;
    if (!why) {
      ask_t* a = take(sizeof *a + len - at + 1); a->age = age; a->id = id; memcpy(a->url, s + at, len - at);
      InterlockedIncrement(&running);
      HANDLE t = thread(fetch, a);
      if (t) { CloseHandle(t); continue; }
      InterlockedDecrement(&running); drop(a); why = "The web request could not be started.";
    }
    if (!ok(kernel_net_in(&K, id, 0, why, (uint32_t)str_len(why)))) return;
  }
}
