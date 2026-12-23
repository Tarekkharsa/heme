/* For people who hear the screen: Narrator, NVDA and JAWS ask the window for an IAccessible. Each thing on
   the screen is a child of it, with its words and its place, and pressing one is a click in its middle.
   The kernel's list is only made once somebody has asked: docs/DESIGN.md, For people who don't see it. */
#include "win.h"
#include <oleacc.h>

typedef struct { LONG role, state; int x, y, w, h; const char* text; size_t len; } part_t;
typedef struct { char* list; size_t len; int count; part_t all[400]; } page_t;
static page_t pages[2], *now = &pages[0], *old = &pages[1];
static bool wanted, due, keys; static uint64_t next;
static wchar_t* told; /* what the last child says: news, that is read out at once */

void reader_input(bool by_keys) { keys = by_keys; }
void reader_drew(void) { due = true; }

static LONG number(const char** s, const char* end) { LONG n = 0; for (; *s < end && **s >= '0' && **s <= '9' && n < 100000; (*s)++) n = n * 10 + (**s - '0'); if (*s < end && **s == ' ') (*s)++; return n; }
static bool word(const char* s, size_t n, const char* is) { return n == str_len(is) && !memcmp(s, is, n); }
static bool same_text(const char* a, size_t n, const char* b, size_t m) { return n == m && !memcmp(a, b, n); }
/* The same words, also when a number in them moved. */
static bool alike(const char* a, size_t n, const char* b, size_t m) {
#define DIGIT(c) ((c) >= '0' && (c) <= '9')
  const char *ae = a + n, *be = b + m;
  while (a < ae && b < be) {
    if (DIGIT(*a) && DIGIT(*b)) { while (a < ae && DIGIT(*a)) a++; while (b < be && DIGIT(*b)) b++; }
    else if (*a++ != *b++) return false;
  }
  return a == ae && b == be;
}
/* The next line of a list, in up to three fields. */
static int line(const char** at, const char* end, const char* f[3], size_t n[3]) {
  int k = 0; const char* s = *at; f[0] = s;
  for (; s < end && *s != '\n'; s++) if (*s == '\t' && k < 2) { n[k] = (size_t)(s - f[k]); f[++k] = s + 1; }
  n[k] = (size_t)(s - f[k]); *at = s < end ? s + 1 : s;
  return k + 1;
}
static void parse(page_t* p) {
  const char *s = p->list, *end = s + p->len, *f[3]; size_t n[3]; p->count = 0;
  while (s < end && p->count < 400) {
    if (line(&s, end, f, n) != 3) continue;
    part_t* t = &p->all[p->count++]; const char *c = f[1], *stop = c + n[1];
    t->x = number(&c, stop); t->y = number(&c, stop); t->w = number(&c, stop); t->h = number(&c, stop); t->text = f[2]; t->len = n[2];
    bool on = word(f[0], n[0], "on"); t->state = 0;
    if (on || word(f[0], n[0], "off")) { t->role = ROLE_SYSTEM_CHECKBUTTON; t->state = on ? STATE_SYSTEM_CHECKED : 0; }
    else if (word(f[0], n[0], "button")) t->role = ROLE_SYSTEM_PUSHBUTTON;
    else if (word(f[0], n[0], "field")) t->role = ROLE_SYSTEM_TEXT;
    else if (word(f[0], n[0], "picture")) t->role = ROLE_SYSTEM_GRAPHIC;
    else { t->role = ROLE_SYSTEM_STATICTEXT; t->state = STATE_SYSTEM_READONLY; }
  }
}
static bool pressable(const part_t* p) { return p->role == ROLE_SYSTEM_PUSHBUTTON || p->role == ROLE_SYSTEM_CHECKBUTTON || p->role == ROLE_SYSTEM_TEXT; }
/* What is said now and wasn't before, as one text. */
static char* news(size_t* len) {
  char* out = take(now->len + 1); size_t n = 0; const char *s = now->list, *end = s + now->len, *f[3], *g[3]; size_t l[3], m[3];
  while (s < end) {
    if (line(&s, end, f, l) != 2) continue;
    bool focus = word(f[0], l[0], "focus"), had = focus && !keys;
    for (const char *o = old->list, *stop = o + old->len; !had && o < stop;) if (line(&o, stop, g, m) == 2 && same_text(f[0], l[0], g[0], m[0])) had = focus ? same_text(f[1], l[1], g[1], m[1]) : alike(f[1], l[1], g[1], m[1]);
    if (had || !l[1]) continue;
    if (n) out[n++] = ' ';
    memcpy(out + n, f[1], l[1]); n += l[1];
  }
  *len = n; return out;
}
/* After a tick, from the main loop, four times a second at most. */
void reader_tick(uint64_t at) {
  uint32_t n = 0;
  if (!wanted || !due || at < next || !window_visible()) return;
  due = false; next = at + 250;
  if (!ok(kernel_parts(&K, &n))) return;
  const char* s = (const char*)kernel_at(&K, K.buf);
  if (now->list && same_text(now->list, now->len, s, n)) return;
  page_t* t = old; old = now; now = t;
  if (now->list) drop(now->list);
  now->list = take(n + 1u); memcpy(now->list, s, n); now->len = n; parse(now);
  bool moved = now->count != old->count;
  for (int i = 0; i < now->count && !moved; i++) moved = now->all[i].role != old->all[i].role;
  if (moved) NotifyWinEvent(EVENT_OBJECT_REORDER, window, OBJID_CLIENT, CHILDID_SELF);
  else for (int i = 0; i < now->count; i++) {
    const part_t *a = &now->all[i], *b = &old->all[i];
    if (a->state != b->state) NotifyWinEvent(EVENT_OBJECT_STATECHANGE, window, OBJID_CLIENT, i + 1);
    if (!same_text(a->text, a->len, b->text, b->len)) NotifyWinEvent(EVENT_OBJECT_NAMECHANGE, window, OBJID_CLIENT, i + 1);
  }
  if (!old->list) return; /* the first list is read by whoever asked for it */
  size_t len; char* fresh = news(&len);
  if (len) { if (told) drop(told); told = wide(fresh, len); NotifyWinEvent(EVENT_SYSTEM_ALERT, window, OBJID_CLIENT, now->count + 1); }
  drop(fresh);
}

/* The object. There is one for as long as the program runs, and Windows calls it on the main thread. Its
   children are numbers: 1 is the first thing, and the one after the last is the news. */
static bool child(VARIANT v, const part_t** p, bool* self, bool* last) {
  *p = 0; *self = *last = false;
  if (v.vt != VT_I4 || v.lVal < 0 || v.lVal > now->count + 1) return false;
  if (!v.lVal) *self = true; else if (v.lVal == now->count + 1) *last = true; else *p = &now->all[v.lVal - 1];
  return true;
}
#define CHILD(v) const part_t* p; bool self, last; if (!child(v, &p, &self, &last)) return E_INVALIDARG
static HRESULT text(BSTR* out, const wchar_t* s) { *out = s ? SysAllocString(s) : 0; return *out ? S_OK : S_FALSE; }
static HRESULT STDMETHODCALLTYPE query(IAccessible* me, REFIID id, void** out) {
  bool mine = IsEqualGUID(id, &IID_IUnknown) || IsEqualGUID(id, &IID_IDispatch) || IsEqualGUID(id, &IID_IAccessible);
  *out = mine ? me : 0; return mine ? S_OK : E_NOINTERFACE;
}
static ULONG STDMETHODCALLTYPE stays(IAccessible* me) { (void)me; return 1; }
static HRESULT STDMETHODCALLTYPE types(IAccessible* me, UINT* n) { (void)me; *n = 0; return S_OK; }
static HRESULT STDMETHODCALLTYPE type(IAccessible* me, UINT i, LCID l, ITypeInfo** t) { (void)me; (void)i; (void)l; *t = 0; return E_NOTIMPL; }
static HRESULT STDMETHODCALLTYPE ids(IAccessible* me, REFIID r, LPOLESTR* s, UINT n, LCID l, DISPID* d) { (void)me; (void)r; (void)s; (void)n; (void)l; (void)d; return E_NOTIMPL; }
static HRESULT STDMETHODCALLTYPE invoke(IAccessible* me, DISPID d, REFIID r, LCID l, WORD w, DISPPARAMS* p, VARIANT* v, EXCEPINFO* e, UINT* n) { (void)me; (void)d; (void)r; (void)l; (void)w; (void)p; (void)v; (void)e; (void)n; return E_NOTIMPL; }
static HRESULT STDMETHODCALLTYPE parent(IAccessible* me, IDispatch** out) { (void)me; *out = 0; return AccessibleObjectFromWindow(window, (DWORD)OBJID_WINDOW, &IID_IDispatch, (void**)out); }
static HRESULT STDMETHODCALLTYPE count(IAccessible* me, LONG* n) { (void)me; *n = now->count + 1; return S_OK; }
static HRESULT STDMETHODCALLTYPE get(IAccessible* me, VARIANT v, IDispatch** out) { (void)me; *out = 0; CHILD(v); return S_FALSE; } /* a child is only a number */
static HRESULT STDMETHODCALLTYPE name(IAccessible* me, VARIANT v, BSTR* out) {
  (void)me; *out = 0; CHILD(v);
  if (self) return text(out, L"Heme");
  if (last) return text(out, told);
  wchar_t* s = wide(p->text, p->len); HRESULT r = text(out, s); drop(s); return r;
}
static HRESULT STDMETHODCALLTYPE none(IAccessible* me, VARIANT v, BSTR* out) { (void)me; (void)v; *out = 0; return S_FALSE; }
static HRESULT STDMETHODCALLTYPE role(IAccessible* me, VARIANT v, VARIANT* out) { (void)me; out->vt = VT_EMPTY; CHILD(v); out->vt = VT_I4; out->lVal = self ? ROLE_SYSTEM_CLIENT : last ? ROLE_SYSTEM_ALERT : p->role; return S_OK; }
static HRESULT STDMETHODCALLTYPE state(IAccessible* me, VARIANT v, VARIANT* out) {
  (void)me; out->vt = VT_EMPTY; CHILD(v); out->vt = VT_I4;
  out->lVal = self ? STATE_SYSTEM_FOCUSABLE | (GetForegroundWindow() == window ? STATE_SYSTEM_FOCUSED : 0) : last ? STATE_SYSTEM_READONLY | (told ? 0 : STATE_SYSTEM_INVISIBLE) : p->state;
  return S_OK;
}
static HRESULT STDMETHODCALLTYPE topic(IAccessible* me, BSTR* file, VARIANT v, LONG* n) { (void)me; (void)v; *file = 0; *n = 0; return S_FALSE; }
static HRESULT STDMETHODCALLTYPE focused(IAccessible* me, VARIANT* out) { (void)me; bool here = GetForegroundWindow() == window; out->vt = here ? VT_I4 : VT_EMPTY; out->lVal = 0; return here ? S_OK : S_FALSE; }
static HRESULT STDMETHODCALLTYPE selection(IAccessible* me, VARIANT* out) { (void)me; out->vt = VT_EMPTY; return S_FALSE; }
static HRESULT STDMETHODCALLTYPE action(IAccessible* me, VARIANT v, BSTR* out) { (void)me; *out = 0; CHILD(v); return text(out, p && pressable(p) ? p->role == ROLE_SYSTEM_TEXT ? L"Write here" : L"Press" : 0); }
static HRESULT STDMETHODCALLTYPE choose(IAccessible* me, LONG how, VARIANT v) { (void)me; CHILD(v); if (!(how & SELFLAG_TAKEFOCUS)) return E_INVALIDARG; SetForegroundWindow(window); return S_OK; }
static HRESULT STDMETHODCALLTYPE place(IAccessible* me, LONG* x, LONG* y, LONG* w, LONG* h, VARIANT v) {
  (void)me; *x = *y = *w = *h = 0; CHILD(v);
  if (last) return S_FALSE;
  RECT r = p ? window_cells(p->x, p->y, p->w, p->h) : window_cells(0, 0, (int)K.cols, (int)K.rows);
  *x = r.left; *y = r.top; *w = r.right - r.left; *h = r.bottom - r.top; return S_OK;
}
static HRESULT STDMETHODCALLTYPE step(IAccessible* me, LONG way, VARIANT v, VARIANT* out) {
  (void)me; out->vt = VT_EMPTY; CHILD(v); LONG to = -1;
  if (self) to = way == NAVDIR_FIRSTCHILD ? 1 : way == NAVDIR_LASTCHILD ? now->count + 1 : -1;
  else if (way == NAVDIR_NEXT || way == NAVDIR_DOWN) to = v.lVal + 1; else if (way == NAVDIR_PREVIOUS || way == NAVDIR_UP) to = v.lVal - 1;
  if (to < 1 || to > now->count + 1) return S_FALSE;
  out->vt = VT_I4; out->lVal = to; return S_OK;
}
static HRESULT STDMETHODCALLTYPE hit(IAccessible* me, LONG x, LONG y, VARIANT* out) {
  (void)me; POINT at = {x, y}; RECT r = window_cells(0, 0, (int)K.cols, (int)K.rows); out->vt = VT_EMPTY;
  if (!PtInRect(&r, at)) return S_FALSE;
  out->vt = VT_I4; out->lVal = 0;
  /* The last one found lies on top. */
  for (int i = 0; i < now->count; i++) { const part_t* p = &now->all[i]; r = window_cells(p->x, p->y, p->w, p->h); if (PtInRect(&r, at)) out->lVal = i + 1; }
  return S_OK;
}
static HRESULT STDMETHODCALLTYPE press(IAccessible* me, VARIANT v) {
  (void)me; CHILD(v);
  if (!p || !pressable(p)) return DISP_E_MEMBERNOTFOUND;
  window_press((uint32_t)(p->x + p->w / 2), (uint32_t)(p->y + p->h / 2)); return S_OK;
}
static HRESULT STDMETHODCALLTYPE put(IAccessible* me, VARIANT v, BSTR s) { (void)me; (void)v; (void)s; return DISP_E_MEMBERNOTFOUND; }
static IAccessibleVtbl table = {query, stays, stays, types, type, ids, invoke, parent, count, get, name, none, none, role, state, none, topic, none, focused, selection, action, choose, place, step, hit, press, put, put};
static IAccessible object = {&table};

LRESULT reader_object(WPARAM w) { if (!wanted) { wanted = due = true; soon(); } return LresultFromObject(&IID_IAccessible, w, (IUnknown*)&object); }
