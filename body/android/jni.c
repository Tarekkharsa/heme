/* The native half of the Android body: it hands events to the kernel and its picture to a
   Surface. Only the kernel's own thread calls it, so nothing here needs a lock. */
#include "kernel.h"
#include <android/native_window_jni.h>
#include <stdlib.h>
#include <sys/mman.h>
#include <time.h>

/* Built only when the kernel has heme_shape and heme_text. */
bool kernel_shape(kernel_t*, uint32_t round);
bool kernel_text(kernel_t*, uint32_t* len);

enum { KEY, POINTER, RESIZE, NOTE, JOIN, LINKED, LINK_IN, NET_IN, REPLY, HEAR, JOB_IN, UNLOCKED, NOW, BATTERY, STRAIN, RANG, MEDIA_IN, LEAVING };  /* Core.java has the same lists */
enum { SAVE, DIAL, LINK_OUT, NET_OUT, OUTBOX, PLAY, JOB_OUT, TEXT, LOG, RINGS, OPEN, PARTS, SHEET, MEDIA_OUT, PICTURES };
enum { ROOM = 1 << 18, WIDEST = 8192 };

static kernel_t K;
static uint8_t data[ROOM + 1];
static char name[41];
static uint32_t line[WIDEST];
static uint32_t edge;  /* the colour around the cells: whatever the first pixel has */
/* A person's photo as the system decoded it, laid over the small one the kernel paints. Places are in pixels
   from the first cell; only what is inside one of its parts is seen, and nothing while it has none. */
enum { PICS = 6, PARTS = 8 }; /* PARTS as MEDIA_PARTS in core/media.blood */
static struct { uint32_t* px; int32_t w, h, x, y, parts, part[PARTS][4]; } pics[PICS];

#define FN(r, n) JNIEXPORT r JNICALL Java_os_heme_Core_##n
static uint64_t ms(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return (uint64_t)t.tv_sec * 1000 + t.tv_nsec / 1000000; }
static uint32_t copy_in(JNIEnv* e, jbyteArray from, void* to, uint32_t cap) {
  uint32_t n = from ? (uint32_t)(*e)->GetArrayLength(e, from) : 0;
  if (n > cap) n = cap;
  if (n) (*e)->GetByteArrayRegion(e, from, 0, (jsize)n, to);
  return n;
}
static jbyteArray copy_out(JNIEnv* e, const void* from, uint32_t n) {
  jbyteArray a = (*e)->NewByteArray(e, (jsize)n);
  if (a) (*e)->SetByteArrayRegion(e, a, 0, (jsize)n, from);
  return a;
}

/* Memory and the ledger of last time, once for each process. */
FN(jboolean, boot)(JNIEnv* e, jclass c, jbyteArray saved, jbyteArray label) {
  if (!K.arena) {
    K.arena_size = 96u << 20; K.saved_cap = LEDGER_MAX;
    void* a = mmap(0, K.arena_size, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS | MAP_NORESERVE, -1, 0);
    void* s = mmap(0, K.saved_cap, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS | MAP_NORESERVE, -1, 0);
    if (a == MAP_FAILED || s == MAP_FAILED) return false;
    K.arena = a; K.saved = s;
  }
  K.saved_len = copy_in(e, saved, K.saved, (uint32_t)K.saved_cap);
  name[copy_in(e, label, name, 40)] = 0; K.name = name;
  return true;
}
/* Answers what heme_load did with the ledger, or -1 when the kernel can't start.
   The seed must be fresh each time: a restarted kernel may not repeat its random numbers. */
FN(jint, start)(JNIEnv* e, jclass c, jint powers, jbyteArray seed, jlong wall, jint zone, jint cols, jint rows, jboolean crashed, jboolean round) {
  uint32_t r = 0;
  if (crashed && kernel_hopeless(&K, ms())) return -1;
  K.seeded = copy_in(e, seed, K.seed, 32) == 32; K.powers = (uint32_t)powers; K.zone = zone; K.cols = (uint32_t)cols; K.rows = (uint32_t)rows;
  if (!kernel_start(&K, (uint64_t)wall, crashed, &r)) return -1;
#ifdef HEME_HAS_SHAPE
  if (round && !kernel_shape(&K, 1)) return -1;
#endif
  return (jint)r;
}
FN(jboolean, knowsRound)(JNIEnv* e, jclass c) {
#ifdef HEME_HAS_SHAPE
  return true;
#else
  return false;
#endif
}
/* Everything that goes in. False means the kernel trapped. */
FN(jboolean, call)(JNIEnv* e, jclass c, jint what, jint x, jint y, jint z, jbyteArray bytes) {
  uint32_t n = copy_in(e, bytes, data, ROOM);
  data[n] = 0;
  switch (what) {
    case KEY: return kernel_key(&K, (uint32_t)x, (uint32_t)y);
    case POINTER: return kernel_pointer(&K, (uint32_t)x, (uint32_t)y, (uint32_t)z);
    case RESIZE: return kernel_resize(&K, (uint32_t)x, (uint32_t)y);
    case NOTE: return kernel_note(&K, (char*)data);
    case JOIN: return kernel_join(&K, (char*)data);
    case LINKED: return kernel_linked(&K, (uint32_t)x);
    case LINK_IN: return kernel_link_in(&K, data, n);
    case NET_IN: return kernel_net_in(&K, (uint32_t)x, (uint32_t)y, data, n);
    case REPLY: return kernel_reply(&K, data, n);
    case HEAR: { bool ok = kernel_hear(&K, data, n); memset(data, 0, n); return ok; }
    case JOB_IN: return kernel_job_in(&K, (uint32_t)x, (uint32_t)y, data, n);
    case UNLOCKED: return kernel_unlocked(&K, (uint32_t)x);
    case NOW: return kernel_now(&K, (uint64_t)(uint32_t)y << 32 | (uint32_t)x);
    case BATTERY: return kernel_battery(&K, (uint32_t)x, (uint32_t)y);
    case LEAVING: return kernel_leaving(&K, (uint32_t)x);
    case RANG: return kernel_rang(&K, (char*)data);
    case STRAIN: return kernel_strain(&K, (uint32_t)x, (uint32_t)y, (uint32_t)z);
    case MEDIA_IN: return kernel_media_in(&K, data, n);
  }
  return true;
}
/* Whether a tap there is on something text goes into (1), and whether a call is on (2). */
FN(jint, typing)(JNIEnv* e, jclass c, jint x, jint y) { uint32_t say; return kernel_typing(&K, (uint32_t)x, (uint32_t)y, &say) ? (jint)say : 0; }
/* Everything that comes out: null after a trap, empty when there is nothing. */
FN(jbyteArray, take)(JNIEnv* e, jclass c, jint what) {
  uint32_t n = 0; bool ok = false;
  switch (what) {
    case SAVE: return kernel_save(&K) ? copy_out(e, K.saved, (uint32_t)K.saved_len) : 0;
    case DIAL: ok = kernel_dial(&K, &n); break;
    case LINK_OUT: ok = kernel_link_out(&K, &n); break;
    case NET_OUT: ok = kernel_net_out(&K, &n); break;
    case OUTBOX: ok = kernel_outbox(&K, &n); break;
    case PLAY: ok = kernel_play_out(&K, &n); break;
    case JOB_OUT: ok = kernel_job_out(&K, &n); break;
    case LOG: ok = kernel_log_out(&K, &n); break;
    case RINGS: ok = kernel_rings(&K, &n); break;
    case OPEN: ok = kernel_open(&K, &n); break;
    case PARTS: ok = kernel_parts(&K, &n); break;
    case SHEET: ok = kernel_sheet(&K, &n); break;
    case MEDIA_OUT: ok = kernel_media_out(&K, &n); break;
    case PICTURES: ok = kernel_pictures(&K, &n); break;
    case TEXT:
#ifdef HEME_HAS_TEXT
      ok = kernel_text(&K, &n);
#else
      ok = true;
#endif
      break;
  }
  return ok ? copy_out(e, kernel_at(&K, K.buf), n) : 0;
}
FN(jint, tick)(JNIEnv* e, jclass c, jlong now) { uint32_t want; return kernel_tick(&K, (uint64_t)now, &want) ? (jint)want : -1; }
/* How many ms nothing will happen by itself, or -1 after a trap. */
FN(jint, rest)(JNIEnv* e, jclass c) { uint32_t rest; return kernel_rest(&K, &rest) ? (jint)(rest < 60000 ? rest : 60000) : -1; }
/* How large the person wants the letters, 0 to 2, or -1 after a trap. */
FN(jint, letters)(JNIEnv* e, jclass c) { uint32_t size; return kernel_letters(&K, &size) ? (jint)size : -1; }
FN(jint, wide)(JNIEnv* e, jclass c, jint cell, jint size, jint wide) { return (jint)kernel_cell((uint32_t)cell, (uint32_t)size, (uint32_t)wide); }
FN(jstring, why)(JNIEnv* e, jclass c) { return (*e)->NewStringUTF(e, K.trap ? K.trap : ""); }
/* The dots of a photo for a place, or none. They come as Android has them and are kept as the window wants them. */
FN(void, picture)(JNIEnv* e, jclass c, jint slot, jintArray dots, jint w, jint h) {
  if (slot < 0 || slot >= PICS) return;
  free(pics[slot].px); pics[slot].px = 0; pics[slot].parts = 0;
  if (!dots || w <= 0 || h <= 0 || (int64_t)w * h > 1 << 24 || (*e)->GetArrayLength(e, dots) < w * h) return;
  uint32_t* px = malloc((size_t)w * (size_t)h * 4);
  if (!px) return;
  (*e)->GetIntArrayRegion(e, dots, 0, w * h, (jint*)px);
  for (int32_t i = 0; i < w * h; i++) px[i] = 0xff000000u | (px[i] & 0xff00) | (px[i] >> 16 & 0xff) | (px[i] & 0xff) << 16;
  pics[slot].px = px; pics[slot].w = w; pics[slot].h = h;
}
/* Where it is, and the parts of that place to be seen: x, y, width and height of each, one after another. */
FN(void, place)(JNIEnv* e, jclass c, jint slot, jint x, jint y, jintArray parts) {
  if (slot < 0 || slot >= PICS) return;
  int32_t n = parts ? (*e)->GetArrayLength(e, parts) / 4 : 0;
  if (n > PARTS) n = PARTS;
  pics[slot].x = x; pics[slot].y = y; pics[slot].parts = n;
  if (n) (*e)->GetIntArrayRegion(e, parts, 0, n * 4, (jint*)pics[slot].part);
}
#ifdef HOOKS /* only in heme-debug.apk, for body/android/debug */
JNIEXPORT jlong JNICALL Java_os_heme_Hooks_selftest(JNIEnv* e, jclass c) { uint64_t h = 0; return kernel_selftest(&K, &h) ? (jlong)h : 0; }
#endif

/* Paints what changed and shows it. A cell is `cell` pixels wide and twice as high. Answers 0 when
   done, 1 when the Surface wasn't ready and everything must be drawn later, -1 after a trap. */
FN(jint, draw)(JNIEnv* e, jclass c, jobject surface, jint left, jint top, jint cell, jint most, jboolean all) {
  /* From 10 to 64 the kernel draws cells of exactly that many pixels. */
  uint32_t s = (uint32_t)cell, rows, changed;
  if (s < 10 || s > 64) return 1;
  uint32_t w = K.cols * s, h = K.rows * 2 * s;
  /* `most` is the whole screen, so that turning it needs no second buffer. */
  uint32_t room = (uint32_t)most;
  if (!kernel_pixels(&K, room > w * h ? room : w * h) || !kernel_paint(&K, w, s, 1, &rows)) return -1;
  changed = rows;
  const uint32_t* px = (const uint32_t*)kernel_at(&K, K.px);
  if (px[0] != edge) { edge = px[0]; all = true; }
  if (!changed && !all) return 0;
  ANativeWindow* win = ANativeWindow_fromSurface(e, surface);
  if (!win) return 1;
  ANativeWindow_Buffer b;
  ARect d = {0, all ? 0 : top + (int32_t)((changed >> 16) * 2 * s), ANativeWindow_getWidth(win), all ? ANativeWindow_getHeight(win) : top + (int32_t)((changed & 0xffff) * 2 * s)};
  if (ANativeWindow_lock(win, &b, &d) < 0) { ANativeWindow_release(win); return 1; }
  /* Android may ask for more rows than were offered, when this buffer is not the last one shown. */
  int32_t wide = b.width < WIDEST ? b.width : WIDEST, x1 = left + (int32_t)w;
  int32_t y1 = d.bottom < b.height ? d.bottom : b.height, held = -1;
  if (x1 > wide || left < 0 || top < 0) { wide = 0; } /* a size that is already out of date: the next one follows */
  for (int32_t y = d.top < 0 ? 0 : d.top; y < y1 && wide; y++) {
    int32_t in = y - top;
    int32_t out = in < 0 || in >= (int32_t)h;
    if (out != held) {
      held = out;
      for (int32_t x = 0; x < wide; x++) line[x] = edge;
    }
    if (!out) {
      memcpy(line + left, px + (size_t)in * w, (size_t)w * 4);
      for (int i = 0; i < PICS; i++) {
        if (!pics[i].px || in < pics[i].y || in >= pics[i].y + pics[i].h) continue;
        for (int32_t k = 0; k < pics[i].parts; k++) {
          const int32_t* p = pics[i].part[k];
          if (in < p[1] || in >= p[1] + p[3]) continue;
          int32_t a = pics[i].x > p[0] ? pics[i].x : p[0], z = pics[i].x + pics[i].w < p[0] + p[2] ? pics[i].x + pics[i].w : p[0] + p[2];
          if (a < 0) a = 0;
          if (z > (int32_t)w) z = (int32_t)w;
          if (z > a) memcpy(line + left + a, pics[i].px + (size_t)(in - pics[i].y) * (size_t)pics[i].w + (size_t)(a - pics[i].x), (size_t)(z - a) * 4);
        }
      }
    }
    memcpy((uint32_t*)b.bits + (size_t)y * (size_t)b.stride, line, (size_t)wide * 4);
  }
  ANativeWindow_unlockAndPost(win); ANativeWindow_release(win);
  return wide ? 0 : 1;
}
