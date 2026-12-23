/* What another device may ask of this desktop, when the kernel has checked that it may. The
   names, words and risks are those of the companion program, which can't do these on Wayland;
   here they need nobody's leave, because this body is what shows the windows. Only the kernel can
   ask, by a job. No other program has a way in. */
#include "session.h"
#include <errno.h>
#include <sys/stat.h>
#include <time.h>

bool hands_all_keys;
enum { A_LIST, A_OPEN, A_FOCUS, A_TYPE, A_KEYS, A_ALL_KEYS, A_CLOSE, A_PICTURE, ACTIONS };
static const struct { const char *name, *risk, *about, *arg, *arg_about; int max; } actions[ACTIONS] = {
  [A_LIST] = {"list_windows", "look", "The windows that are open here", 0, 0, 0},
  [A_OPEN] = {"open_app", "safe", "Open a program, or bring it to the front", "name", "The program's name", 100},
  [A_FOCUS] = {"focus_window", "safe", "Bring a window to the front", "title", "Words from the window's title, as in list_windows", 200},
  [A_TYPE] = {"type_text", "ask", "Type text into the window in front on this computer", "text", "The exact text, one line", 1000},
  [A_KEYS] = {"press_keys", "safe", "Press a key that only moves around", "keys", "One of: up, down, left, right, pageup, pagedown, home, end, ctrl+pageup, ctrl+pagedown, ctrl+tab, ctrl+shift+tab, alt+tab", 40},
  [A_ALL_KEYS] = {"press_other_keys", "ask", "Press any key or combination of keys", "keys", "Such as enter or ctrl+s", 40},
  [A_CLOSE] = {"close_window", "ask", "Close a window. The program may ask about unsaved work first", "title", "Words from the window's title, as in list_windows", 200},
  [A_PICTURE] = {"picture_of_window", "ask", "Save a picture of one window on this computer", "title", "Words from the window's title, as in list_windows", 200},
};
static int action_of(const char* name) { for (int i = 0; i < ACTIONS; i++) if (same(actions[i].name, name) && (i != A_ALL_KEYS || hands_all_keys)) return i; return -1; }

/* JSON, as much as one record needs. Anything else in it is refused. */
typedef struct { const char *at, *end; bool bad; } json_t;
static void space(json_t* j) { while (j->at < j->end && strchr(" \t\r\n", *j->at) && *j->at) j->at++; }
static bool take(json_t* j, char c) { space(j); if (j->at < j->end && *j->at == c) { j->at++; return true; } return false; }
static int hex4(json_t* j) {
  int v = 0;
  if (j->end - j->at < 4) return -1;
  for (int i = 0; i < 4; i++) { char c = *j->at++; int d = c >= '0' && c <= '9' ? c - '0' : (c | 32) >= 'a' && (c | 32) <= 'f' ? (c | 32) - 'a' + 10 : -1; if (d < 0) return -1; v = v << 4 | d; }
  return v;
}
static void utf8(FILE* f, uint32_t c) {
  if (c < 0x80) fputc((int)c, f);
  else if (c < 0x800) { fputc((int)(0xC0 | c >> 6), f); fputc((int)(0x80 | (c & 63)), f); }
  else if (c < 0x10000) { fputc((int)(0xE0 | c >> 12), f); fputc((int)(0x80 | (c >> 6 & 63)), f); fputc((int)(0x80 | (c & 63)), f); }
  else { fputc((int)(0xF0 | c >> 18), f); fputc((int)(0x80 | (c >> 12 & 63)), f); fputc((int)(0x80 | (c >> 6 & 63)), f); fputc((int)(0x80 | (c & 63)), f); }
}
/* A text or a number, as text. */
static char* word(json_t* j) {
  char* s = 0; size_t n = 0; FILE* f = open_memstream(&s, &n); if (!f) abort();
  if (!take(j, '"')) {
    while (j->at < j->end && strchr("+-.0123456789eE", *j->at) && *j->at) fputc(*j->at++, f);
    fclose(f); if (!n) j->bad = true; return s;
  }
  for (;;) {
    if (j->at >= j->end || (uint8_t)*j->at < 32) { j->bad = true; break; }
    char c = *j->at++; if (c == '"') break;
    if (c != '\\') { fputc(c, f); continue; }
    c = j->at < j->end ? *j->at++ : 0;
    static const char from[] = "\"\\/bfnrt", to[] = "\"\\/\b\f\n\r\t"; const char* k = c ? strchr(from, c) : 0;
    if (k) { fputc(to[k - from], f); continue; }
    int v = c == 'u' ? hex4(j) : -1; uint32_t u = (uint32_t)v;
    if (v >= 0xD800 && v < 0xDC00 && j->end - j->at >= 6 && j->at[0] == '\\' && j->at[1] == 'u') { j->at += 2; int low = hex4(j); if (low < 0xDC00 || low > 0xDFFF) v = -1; else u = 0x10000 + ((uint32_t)(v - 0xD800) << 10) + (uint32_t)(low - 0xDC00); }
    else if (v >= 0xD800 && v < 0xE000) v = -1;
    if (v <= 0) { j->bad = true; break; }
    utf8(f, u);
  }
  fclose(f); return s;
}
static void quote(FILE* f, const char* s) {
  fputc('"', f);
  for (; *s; s++) if (*s == '"' || *s == '\\') { fputc('\\', f); fputc(*s, f); } else if ((uint8_t)*s < 32) fprintf(f, "\\u%04x", (uint8_t)*s); else fputc(*s, f);
  fputc('"', f);
}

/* Ours first. A line of the companion for something we do ourselves is left out. */
char* hands_offers(const char* others) {
  char* s = 0; size_t n = 0; FILE* f = open_memstream(&s, &n); if (!f) abort();
  for (int i = 0; i < ACTIONS; i++) {
    if (action_of(actions[i].name) < 0) continue;
    fprintf(f, "{\"name\":\"%s\",\"risk\":\"%s\",\"about\":", actions[i].name, actions[i].risk); quote(f, actions[i].about); fputs(",\"args\":[", f);
    if (actions[i].arg) { fprintf(f, "{\"name\":\"%s\",\"about\":", actions[i].arg); quote(f, actions[i].arg_about); fprintf(f, ",\"max\":%d}", actions[i].max); }
    fputs("]}\n", f);
  }
  for (const char* l = others; *l;) {
    size_t len = strcspn(l, "\n"); json_t j = {l, l + len, false}; char* name = 0;
    if (take(&j, '{')) { char* key = word(&j); if (!j.bad && same(key, "name") && take(&j, ':')) name = word(&j); free(key); }
    if (len && !(name && !j.bad && action_of(name) >= 0)) fprintf(f, "%.*s\n", (int)len, l);
    free(name); l += len + (l[len] == '\n');
  }
  fclose(f); return s;
}

/* The one window that fits these words. */
static guest_t* window(const char* words, char* why, size_t cap) {
  char line[600]; guest_t *g = 0, *fit = 0; int fits = 0;
  while ((g = guest_next(g))) { guest_line(g, line, sizeof line); if (!strcasecmp(line, words)) return g; if (*words && strcasestr(line, words)) { fit = g; fits++; } }
  if (fits == 1) return fit;
  if (fits) snprintf(why, cap, "%d windows fit. Say more of the title.", fits); else snprintf(why, cap, "No window has that title.");
  return 0;
}
static struct { uint32_t job, id; uint64_t until; } waiting; /* a focus the kernel has still to give */

static void to_front(uint32_t job, guest_t* g, uint32_t x, uint32_t y) {
  if (waiting.job) { job_answer(job, false, "Another window is coming to the front."); return; }
  waiting.job = job; waiting.id = guest_id(g); waiting.until = clock_ms(CLOCK_MONOTONIC) + 1000; hurry = true;
  /* The same as a tap on it: the kernel decides. */
  if (ok(kernel_pointer(&K, 0, x, y))) ok(kernel_pointer(&K, 2, x, y));
}
static void perform(uint32_t job, int what, const char* value) {
  char why[200] = "", line[600]; guest_t* g = 0; const char* wrong; char* out = 0; size_t n = 0;
  if (what == A_FOCUS || what == A_CLOSE || what == A_PICTURE) { g = window(value, why, sizeof why); if (!g) { job_answer(job, false, why); return; } guest_line(g, line, sizeof line); }
  switch (what) {
    case A_LIST: {
      FILE* f = open_memstream(&out, &n); if (!f) abort();
      while ((g = guest_next(g))) { guest_line(g, line, sizeof line); fprintf(f, "%s\n", line); }
      if (!ftell(f)) fputs("No window is open.\n", f);
      fclose(f); break;
    }
    case A_OPEN: {
      const char* id = programs_named(value, why, sizeof why); uint32_t x, y; if (!id) { job_answer(job, false, why); return; }
      while ((g = guest_next(g))) if (same(guest_program(g), id) && g != guest_focused() && guest_center(g, &x, &y)) { to_front(job, g, x, y); return; }
      if ((out = programs_start(id))) { job_answer(job, false, out); free(out); return; }
      out = text_of("Opening %s.", value); break;
    }
    case A_FOCUS: {
      uint32_t x, y;
      if (g != guest_focused()) {
        if (!guest_center(g, &x, &y)) { guest_attention(g); job_answer(job, false, "That window is not on the glass now. Heme was told that it is wanted."); return; }
        to_front(job, g, x, y); return;
      }
      out = text_of("In front: %s", line); break;
    }
    case A_TYPE:
      if (!guest_keys()) { job_answer(job, false, "No window is in front. Text is never typed into Heme itself."); return; }
      if (!*value) { job_answer(job, false, "There is no text."); return; }
      if (!seat_type(value, job)) job_answer(job, false, "The text could not be typed.");
      return;
    case A_KEYS: case A_ALL_KEYS:
      if ((wrong = seat_chord(value, what == A_ALL_KEYS))) { job_answer(job, false, wrong); return; }
      out = text_of("Pressed %s.", value); break;
    case A_CLOSE: guest_close(g); out = text_of("Asked to close: %s", line); break;
    case A_PICTURE: {
      const char *home = getenv("HOME"), *made = getenv("XDG_PICTURES_DIR"); time_t t = time(0); struct tm at; char when[40]; localtime_r(&t, &at); strftime(when, sizeof when, "%Y-%m-%d %H.%M.%S", &at);
      char *dir = made && *made == '/' ? strdup(made) : text_of("%s/Pictures", home ? home : "."), *path = 0; bool good = false; mkdir(dir, 0755);
      for (int i = 0; i < 9 && !good; i++) { free(path); path = i ? text_of("%s/Heme %s (%d).png", dir, when, i + 1) : text_of("%s/Heme %s.png", dir, when); errno = 0; good = guest_picture(g, path); if (!good && errno != EEXIST) break; }
      if (good) out = text_of("Saved a picture of %s as %s", line, path); else job_answer(job, false, "The picture could not be saved.");
      free(dir); free(path); if (!good) return;
      break;
    }
  }
  job_answer(job, true, out); free(out);
}
void hands_pump(uint64_t now) {
  if (!waiting.job) return;
  bool there = guest_focused() && guest_id(guest_focused()) == waiting.id;
  if (!there && now < waiting.until) return;
  uint32_t job = waiting.job; waiting.job = 0; char line[600] = ""; if (there) guest_line(guest_focused(), line, sizeof line);
  char* said = there ? text_of("In front: %s", line) : strdup("Heme did not bring it to the front."); job_answer(job, there, said); free(said);
}
void hands_drop(void) { waiting.job = 0; }
void hands_stop(uint32_t job) { if (waiting.job == job) waiting.job = 0; seat_type_stop(job); }

bool hands_do(uint32_t job, const char* record, size_t len) {
  json_t j = {record, record + len, false}; char *name = 0, *id = 0, *value = 0, *arg = 0; int args = 0, what;
  if (take(&j, '{') && !take(&j, '}')) do {
    char* key = word(&j); if (j.bad || !take(&j, ':')) { j.bad = true; free(key); break; }
    if (same(key, "name") && !name) name = word(&j);
    else if (same(key, "id") && !id) id = word(&j);
    else if (same(key, "args") && take(&j, '{')) {
      if (!take(&j, '}')) do { args++; free(arg); free(value); value = 0; arg = word(&j); if (j.bad || !take(&j, ':')) { j.bad = true; break; } value = word(&j); } while (!j.bad && take(&j, ','));
      if (args && !take(&j, '}')) j.bad = true;
    } else j.bad = true;
    free(key);
  } while (!j.bad && take(&j, ','));
  if (!take(&j, '}')) j.bad = true;
  bool ours = name && (what = action_of(name)) >= 0;
  if (ours) {
    const char* want = actions[what].arg; char* why = 0;
    if (j.bad) why = strdup("The request is not a valid record.");
    else if (want ? args != 1 || !same(arg, want) : args != 0) why = want ? text_of("This action takes one thing: %s.", want) : strdup("This action takes nothing.");
    else if (value) {
      size_t n = 0; bool plain = true;
      for (const uint8_t* c = (const uint8_t*)value; *c; c++) { n += (*c & 0xC0) != 0x80; plain &= *c >= 32 && *c != 127; }
      if (n > (size_t)actions[what].max) why = text_of("That is longer than %d characters.", actions[what].max); else if (!plain) why = strdup("It must be one line of plain text.");
    }
    event("hands:", name);
    if (why) job_answer(job, false, why); else perform(job, what, value ? value : "");
    free(why);
  }
  free(name); free(id); free(value); free(arg);
  return ours;
}
