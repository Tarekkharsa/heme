/* The desktop body: a Wayland compositor whose window manager is the kernel. This file has the
   start, the screens, the ledger and the round that keeps the kernel going. */
#include "session.h"
#include "battery.h"
#include "strain.h"
#include "keep_posix.h"
#include <poll.h>
#include <sys/epoll.h>
#include <drm_fourcc.h>
#include <errno.h>
#include <fcntl.h>
#include <math.h>
#include <stdarg.h>
#include <sys/file.h>
#include <sys/mman.h>
#include <sys/random.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <time.h>
#include <unistd.h>
#include <wlr/backend.h>
#include <wlr/backend/session.h>
#include <wlr/backend/wayland.h>
#include <wlr/backend/x11.h>
#include <wlr/interfaces/wlr_buffer.h>
#include <wlr/render/allocator.h>
#include <wlr/render/wlr_renderer.h>
#include <wlr/render/wlr_texture.h>
#include <wlr/types/wlr_alpha_modifier_v1.h>
#include <wlr/types/wlr_compositor.h>
#include <wlr/types/wlr_data_device.h>
#include <wlr/types/wlr_fractional_scale_v1.h>
#include <wlr/types/wlr_output_layout.h>
#include <wlr/types/wlr_presentation_time.h>
#include <wlr/types/wlr_primary_selection_v1.h>
#include <wlr/types/wlr_single_pixel_buffer_v1.h>
#include <wlr/types/wlr_subcompositor.h>
#include <wlr/types/wlr_viewporter.h>
#include <wlr/types/wlr_xdg_output_v1.h>
#include <wlr/util/log.h>
#include <zlib.h>

kernel_t K;
volatile sig_atomic_t in_kernel;
bool hurry;
struct wl_display* display; struct wl_event_loop* loop; struct wlr_scene* scene;
struct wlr_scene_tree *layer_guests, *layer_dialogs, *layer_popups, *layer_drag;
struct wlr_output_layout* layout; struct wlr_renderer* renderer; struct wlr_allocator* allocator;
struct wlr_backend* backend; struct wlr_compositor* compositor;
static struct wlr_session* session;
glass_t glass;
static bool running = true, dial_due; static int code;
static char ledger[600];
static keep_t sealed; static const char* shut; /* why the ledger stays shut, and then nothing is written */

/* Small things */

uint64_t clock_ms(int id) { struct timespec t; clock_gettime(id, &t); return (uint64_t)t.tv_sec * 1000 + (uint64_t)t.tv_nsec / 1000000; }
const char* getvar(const char* name) { return getenv(name); }
bool same(const char* a, const char* b) { return !strcmp(a, b); }
char* text_of(const char* format, ...) {
  char* s = 0; va_list l; va_start(l, format);
  if (vasprintf(&s, format, l) < 0) abort();
  va_end(l); return s;
}
void event(const char* what, const char* more) {
  char line[700]; snprintf(line, sizeof line, "heme: %s %s", what, more ? more : "");
  for (char* c = line; *c; c++) if ((uint8_t)*c < 32) *c = ' '; /* a title must not forge lines in the log */
  fprintf(stderr, "%s\n", line);
}
bool tell(const char* note) { event("note:", note); return ok(kernel_note(&K, note)); }
void stop(const char* why) { if (running) event("stopping:", why); running = false; }

typedef struct held { struct wl_listener listener; struct held* next; } held_t;
static held_t* held;
void listen_to(struct wl_signal* signal, wl_notify_func_t what) {
  held_t* h = calloc(1, sizeof *h); if (!h) abort();
  h->listener.notify = what; h->next = held; held = h;
  wl_signal_add(signal, &h->listener);
}
void listen_one(struct wl_signal* signal, struct wl_listener* with, wl_notify_func_t what) { with->notify = what; wl_signal_add(signal, with); }
void unlisten(struct wl_listener* with) { if (with->notify) { wl_list_remove(&with->link); with->notify = 0; } }

/* A kernel that is stuck gets the same end as one that trapped. The timer interrupts it in the
   middle of plain arithmetic: it holds no lock and has nothing open, so leaving it is safe. */
void wasm_rt_trap(int why) __attribute__((noreturn));
static void watch(int sig) {
  static int late; static const uint8_t* last;
  (void)sig; (void)last;
  if (!in_kernel) { late = 0; return; }
  if (in_kernel == 1) { in_kernel = 2; late = 0; return; } /* every new call puts the 1 back */
  if (++late < 6) return;
  late = 0; in_kernel = 0;
  static const char no[] = "heme: the kernel is stuck\n"; if (write(2, no, sizeof no - 1) < 0) {}
  wasm_rt_trap(5);
}
static void watchdog(void) {
  struct sigaction a = {.sa_handler = watch, .sa_flags = SA_NODEFER | SA_RESTART}; sigaction(SIGRTMIN + 3, &a, 0);
  struct sigevent e = {.sigev_notify = SIGEV_THREAD_ID, .sigev_signo = SIGRTMIN + 3}; e._sigev_un._tid = (pid_t)syscall(SYS_gettid);
  struct itimerspec every = {{1, 0}, {1, 0}}; timer_t t;
  if (!timer_create(CLOCK_MONOTONIC, &e, &t)) timer_settime(t, 0, &every, 0);
}

/* If this program itself breaks, Linux takes the screen back. The guests go with it. */
static void broken(int sig) {
  static const char why[] = "heme: the desktop crashed\n"; if (write(2, why, sizeof why - 1) < 0) {}
  programs_end(SIGTERM);
  signal(sig, SIG_DFL); raise(sig);
}

/* Gives the screen and the keyboard back. wlroots insists that nobody still listens by then. */
static void leave_screen(void) {
  while (held) { held_t* h = held; held = h->next; wl_list_remove(&h->listener.link); free(h); }
  if (backend) wlr_backend_destroy(backend);
  backend = 0;
}

/* The kernel */

static int zone(void) { time_t t = time(0); struct tm at; localtime_r(&t, &at); return (int)at.tm_gmtoff; }
static bool store(void) { return shut || keep_store(&sealed, &K); }
static void keep(void) {
  static bool told;
  if (ok(kernel_save(&K)) && !store() && !told) { told = true; tell("@keep.disk"); }
}
/* Two at once would overwrite each other's ledger. The lock is a file of its own, the same the
   terminal body uses, because the ledger is replaced whenever it is written. */
static bool alone(void) {
  char* path = text_of("%s.lock", ledger); int fd = open(path, O_WRONLY | O_CREAT | O_CLOEXEC, 0600); free(path);
  return fd < 0 || !flock(fd, LOCK_EX | LOCK_NB) || errno != EWOULDBLOCK;
}
/* The language this desktop's settings name, as glibc picks it for messages: "@language de_DE.UTF-8". The kernel keeps
   only the languages it speaks, and what the person says wins. */
static const char* language(void) {
  static char note[64]; static const char* const names[] = {"LANGUAGE", "LC_ALL", "LC_MESSAGES", "LANG"}; const char* v = "";
  for (int i = 0; i < 4 && !*v; i++) { const char* x = getenv(names[i]); if (x) v = x; }
  snprintf(note, sizeof note, "@language %.*s", (int)(strcspn(v, ":") < 40 ? strcspn(v, ":") : 40), v);
  return note;
}
/* Fresh randomness for every start: a restarted kernel must not repeat what it used before. */
static bool born(bool crashed, uint32_t* result) {
  int off = zone();
  K.zone = off / 60; K.seeded = getrandom(K.seed, 32, 0) == 32;
  in_kernel = 1; bool good = kernel_start(&K, clock_ms(CLOCK_REALTIME) + (uint64_t)((int64_t)off * 1000), crashed, result) && kernel_note(&K, language()); in_kernel = 0;
  return good;
}
bool kernel_done(bool worked) {
  in_kernel = 0;
  if (worked) return true;
  event("the kernel crashed and starts again:", K.trap);
  link_drop(); helpers_drop(); hands_drop(); seat_reset(); guests_forget(); dial_due = hurry = true;
  /* A desktop that can't be steered is worse than none: back to the login screen. */
  do if (kernel_hopeless(&K, clock_ms(CLOCK_MONOTONIC))) { event("the kernel keeps crashing. The ledger is untouched.", 0); programs_end(SIGTERM); running = false; leave_screen(); _exit(3); } while (!born(true, 0));
  return false;
}

/* Plain memory to draw into, for when there is no graphics card to ask. wlroots has this too, but
   0.19.2 frees such a buffer without saying so, and after a change of size old memory is shown. */
typedef struct { struct wlr_buffer base; struct wlr_shm_attributes shm; void* data; size_t size; } plain_t;
static void plain_destroy(struct wlr_buffer* b) { plain_t* p = wl_container_of(b, p, base); wlr_buffer_finish(b); munmap(p->data, p->size); close(p->shm.fd); free(p); }
static bool plain_shm(struct wlr_buffer* b, struct wlr_shm_attributes* to) { plain_t* p = wl_container_of(b, p, base); *to = p->shm; return true; }
static bool plain_begin(struct wlr_buffer* b, uint32_t flags, void** data, uint32_t* format, size_t* stride) {
  plain_t* p = wl_container_of(b, p, base); (void)flags;
  *data = p->data; *format = p->shm.format; *stride = (size_t)p->shm.stride; return true;
}
static void plain_end(struct wlr_buffer* b) { (void)b; }
static const struct wlr_buffer_impl plain_impl = {.destroy = plain_destroy, .get_shm = plain_shm, .begin_data_ptr_access = plain_begin, .end_data_ptr_access = plain_end};
static struct wlr_buffer* plain_new(struct wlr_allocator* a, int w, int h, const struct wlr_drm_format* f) {
  (void)a;
  if (w < 1 || h < 1 || w > 16384 || h > 16384) return 0;
  if (f->format != DRM_FORMAT_XRGB8888 && f->format != DRM_FORMAT_ARGB8888 && f->format != DRM_FORMAT_XBGR8888 && f->format != DRM_FORMAT_ABGR8888) return 0;
  plain_t* p = calloc(1, sizeof *p); if (!p) return 0;
  p->size = (size_t)w * (size_t)h * 4; int fd = memfd_create("heme-picture", MFD_CLOEXEC); p->data = MAP_FAILED;
  if (fd >= 0 && !ftruncate(fd, (off_t)p->size)) p->data = mmap(0, p->size, PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0);
  if (p->data == MAP_FAILED) { if (fd >= 0) close(fd); free(p); return 0; }
  wlr_buffer_init(&p->base, &plain_impl, w, h);
  p->shm = (struct wlr_shm_attributes){.fd = fd, .format = f->format, .width = w, .height = h, .stride = w * 4};
  return &p->base;
}
static void plain_gone(struct wlr_allocator* a) { free(a); }
static const struct wlr_allocator_interface plain_maker = {.create_buffer = plain_new, .destroy = plain_gone};
static struct wlr_allocator* allocator_for(struct wlr_renderer* with) {
  struct wlr_allocator* a = wlr_allocator_autocreate(backend, with);
  if (!a || !(a->buffer_caps & WLR_BUFFER_CAP_SHM)) return a;
  uint32_t caps = a->buffer_caps; wlr_allocator_destroy(a);
  if ((a = calloc(1, sizeof *a))) wlr_allocator_init(a, &plain_maker, caps);
  return a;
}

/* The glass: the kernel's picture, below everything else. */

typedef struct { struct wlr_buffer base; uint32_t* data; } picture_t;
static void picture_destroy(struct wlr_buffer* b) { picture_t* p = wl_container_of(b, p, base); wlr_buffer_finish(b); free(p->data); free(p); }
static bool picture_begin(struct wlr_buffer* b, uint32_t flags, void** data, uint32_t* format, size_t* stride) {
  picture_t* p = wl_container_of(b, p, base); (void)flags;
  *data = p->data; *format = DRM_FORMAT_XRGB8888; *stride = (size_t)b->width * 4; return true;
}
static void picture_end(struct wlr_buffer* b) { (void)b; }
static const struct wlr_buffer_impl picture_impl = {.destroy = picture_destroy, .begin_data_ptr_access = picture_begin, .end_data_ptr_access = picture_end};
static picture_t* picture; static struct wlr_scene_buffer* picture_node; static bool repaint;
static double wanted_scale; static uint32_t painted;

struct wlr_box glass_box(uint32_t x, uint32_t y, uint32_t w, uint32_t h) {
  if (x > K.cols) x = K.cols; if (y > K.rows) y = K.rows;
  if (w > K.cols - x) w = K.cols - x; if (h > K.rows - y) h = K.rows - y;
  double cw = glass.cell / glass.scale, ch = 2 * cw, l = glass.left / glass.scale, t = glass.top / glass.scale;
  int x0 = (int)round(l + x * cw), y0 = (int)round(t + y * ch), x1 = (int)round(l + (x + w) * cw), y1 = (int)round(t + (y + h) * ch);
  return (struct wlr_box){x0, y0, x1 - x0, y1 - y0};
}
bool glass_cell(double lx, double ly, uint32_t* x, uint32_t* y) {
  double cx = (lx * glass.scale - glass.left) / glass.cell, cy = (ly * glass.scale - glass.top) / (2 * glass.cell);
  bool in = cx >= 0 && cy >= 0 && cx < K.cols && cy < K.rows;
  *x = cx < 0 ? 0 : cx >= K.cols ? K.cols - 1 : (uint32_t)cx; *y = cy < 0 ? 0 : cy >= K.rows ? K.rows - 1 : (uint32_t)cy;
  return in;
}
void glass_frame(void) { if (glass.output) wlr_output_schedule_frame(glass.output); }

/* Fits the kernel's cells to the screen, a whole number of pixels each, so that the letters stay
   sharp; what is left over is a thin edge. */
static uint32_t letters, letters_were;
static void glass_fit(void) {
  struct wlr_output* o = glass.output; int w, h;
  if (!o) return;
  wlr_output_transformed_resolution(o, &w, &h);
  if (w < 1 || h < 1 || (w == glass.width && h == glass.height && glass.scale == o->scale && letters == letters_were)) return;
  int s = (int)(o->scale + 0.5f); if (s < 1) s = 1;
  while (w / (10 * s) > 400 || h / (20 * s) > 150) s++;
  s = (int)kernel_cell(10 * (uint32_t)s, letters, (uint32_t)w); letters_were = letters;
  uint32_t cols = (uint32_t)(w / s), rows = (uint32_t)(h / (2 * s));
  if (cols < 20) cols = 20; if (rows < 8) rows = 8;
  glass.width = w; glass.height = h; glass.scale = o->scale; glass.cell = s;
  glass.left = (w - (int)cols * s) / 2; glass.top = (h - (int)rows * 2 * s) / 2;
  if (glass.left < 0) glass.left = 0; if (glass.top < 0) glass.top = 0;
  picture_t* p = calloc(1, sizeof *p); if (!p) abort();
  p->data = calloc((size_t)w * (size_t)h, 4); if (!p->data) abort();
  wlr_buffer_init(&p->base, &picture_impl, w, h);
  if (picture) wlr_buffer_drop(&picture->base);
  picture = p; repaint = true;
  int lw, lh; wlr_output_effective_resolution(o, &lw, &lh);
  wlr_scene_buffer_set_buffer(picture_node, &p->base);
  wlr_scene_buffer_set_dest_size(picture_node, lw, lh);
  if (K.h) ok(kernel_resize(&K, cols, rows)); else { K.cols = cols; K.rows = rows; }
  guests_refit(); hurry = true;
}
static void glass_paint(void) {
  if (!picture) return;
  uint32_t s = (uint32_t)glass.cell, stride = K.cols * s, rows = 0, need = stride * K.rows * 2 * s, room = 1 << 20;
  while (room < need) room *= 2; /* the kernel can't give pixels back, so it is asked seldom */
  if (room > need && room > (128u << 20) / 4) room = need;
  if (K.px_len < need && !ok(kernel_pixels(&K, room))) return;
  if (!ok(kernel_paint(&K, stride, s, 0, &rows)) || !rows) return;
  int y0 = (int)((rows >> 16) * 2 * s), y1 = (int)((rows & 0xffff) * 2 * s), w = (int)stride;
  if (y1 > (int)(K.rows * 2 * s)) y1 = (int)(K.rows * 2 * s);
  const uint32_t* px = (const uint32_t*)kernel_at(&K, K.px); struct wlr_buffer* b = &picture->base;
  if (repaint) for (size_t i = 0, n = (size_t)b->width * (size_t)b->height; i < n; i++) picture->data[i] = px[0];
  if (w > b->width - glass.left) w = b->width - glass.left;
  if (y1 > b->height - glass.top) y1 = b->height - glass.top;
  for (int y = y0; y < y1; y++) memcpy(picture->data + (size_t)(y + glass.top) * (size_t)b->width + glass.left, px + (size_t)y * stride, (size_t)w * 4);
  pixman_region32_t damage; pixman_region32_init(&damage);
  if (y1 > y0 && !repaint) pixman_region32_union_rect(&damage, &damage, 0, y0 + glass.top, (unsigned)b->width, (unsigned)(y1 - y0));
  if (repaint) pixman_region32_union_rect(&damage, &damage, 0, 0, (unsigned)b->width, (unsigned)b->height);
  wlr_scene_buffer_set_buffer_with_damage(picture_node, b, &damage);
  pixman_region32_fini(&damage); repaint = false; painted++;
}

/* Screens. The kernel has one glass, so one screen shows it and the others stay black. Only that
   one is in the layout, which also keeps the pointer from getting lost on a black one. */

typedef struct { struct wlr_output* output; struct wlr_scene_output* view; struct wl_list link; struct wl_listener frame, state, destroy; bool off; } screen_t;
static struct wl_list screens; static struct wlr_scene* black;
static uint64_t blank_after; static bool blanked;

static void screen_frame(struct wl_listener* l, void* data) {
  screen_t* s = wl_container_of(l, s, frame); (void)data;
  struct timespec now; clock_gettime(CLOCK_MONOTONIC, &now);
  bool moving = s->output == glass.output && guests_move(clock_ms(CLOCK_MONOTONIC));
  wlr_scene_output_commit(s->view, 0);
  wlr_scene_output_send_frame_done(s->view, &now);
  if (moving) wlr_output_schedule_frame(s->output);
}
static void give_glass(screen_t* s) {
  if (s->view) wlr_scene_output_destroy(s->view);
  glass.output = s->output; glass.width = 0;
  struct wlr_output_layout_output* place = wlr_output_layout_add(layout, s->output, 0, 0);
  s->view = wlr_scene_output_create(scene, s->output); wlr_scene_output_set_position(s->view, 0, 0); (void)place;
  glass_fit(); seat_attach_outputs(); event("the glass is on screen", s->output->name);
}
static void screen_state(struct wl_listener* l, void* data) {
  screen_t* s = wl_container_of(l, s, state); const struct wlr_output_event_request_state* e = data;
  wlr_output_commit_state(s->output, e->state);
  if (s->output == glass.output) glass_fit();
}
static void screen_gone(struct wl_listener* l, void* data) {
  screen_t* s = wl_container_of(l, s, destroy); (void)data;
  unlisten(&s->frame); unlisten(&s->state); unlisten(&s->destroy); wl_list_remove(&s->link);
  bool had = s->output == glass.output, window = wlr_output_is_wl(s->output) || wlr_output_is_x11(s->output);
  if (had) { wlr_output_layout_remove(layout, s->output); glass.output = 0; }
  free(s);
  if (had && running && !wl_list_empty(&screens)) { screen_t* next = wl_container_of(screens.next, next, link); give_glass(next); }
  if (window && wl_list_empty(&screens)) stop("its window was closed"); /* a real screen may come back */
}
static double scale_for(struct wlr_output* o, int width, int height) {
  if (wanted_scale > 0) return wanted_scale;
  double inch = o->phys_width > 0 ? o->phys_width / 25.4 : 0; /* some screens say 16 by 9 mm */
  if (inch > 5 && width / inch > 170) return 2;
  return inch <= 5 && height >= 2000 ? 2 : 1;
}
static void screen_new(struct wl_listener* l, void* data) {
  struct wlr_output* o = data; (void)l;
  if (o->non_desktop || !wlr_output_init_render(o, allocator, renderer)) return;
  struct wlr_output_state state; wlr_output_state_init(&state);
  wlr_output_state_set_enabled(&state, true);
  struct wlr_output_mode* mode = wlr_output_preferred_mode(o);
  if (mode) wlr_output_state_set_mode(&state, mode);
  wlr_output_state_set_scale(&state, (float)scale_for(o, mode ? mode->width : o->width, mode ? mode->height : o->height));
  bool good = wlr_output_commit_state(o, &state);
  if (!good && mode) wl_list_for_each(mode, &o->modes, link) { /* a cable may not carry the best one */
    wlr_output_state_set_mode(&state, mode);
    if ((good = wlr_output_commit_state(o, &state))) break;
  }
  wlr_output_state_finish(&state);
  if (!good) { event("this screen can't be used:", o->name); return; }
  screen_t* s = calloc(1, sizeof *s); if (!s) return;
  s->output = o; wl_list_insert(screens.prev, &s->link);
  listen_one(&o->events.frame, &s->frame, screen_frame);
  listen_one(&o->events.request_state, &s->state, screen_state);
  listen_one(&o->events.destroy, &s->destroy, screen_gone);
  if (!glass.output) give_glass(s);
  else { s->view = wlr_scene_output_create(black, o); event("black, because there is one glass:", o->name); }
}
/* A dark screen after a while without a hand on it, unless a guest shows a film. */
static void blank(uint64_t now) {
  bool want = blank_after && now - last_input > blank_after && !guest_watching();
  if (want == blanked) return;
  blanked = want; screen_t* s; ok(kernel_leaving(&K, want));
  wl_list_for_each(s, &screens, link) {
    struct wlr_output_state state; wlr_output_state_init(&state); wlr_output_state_set_enabled(&state, !want);
    wlr_output_commit_state(s->output, &state); wlr_output_state_finish(&state);
    if (!want) wlr_output_schedule_frame(s->output);
  }
}

void session_console(unsigned number) { if (session) wlr_session_change_vt(session, number); }

/* The graphics card was reset: everything on it is gone, but not the windows. */
static void lost(struct wl_listener* l, void* data) {
  (void)data; event("the graphics card was reset", 0);
  struct wlr_renderer* fresh = wlr_renderer_autocreate(backend);
  struct wlr_allocator* room = fresh ? allocator_for(fresh) : 0;
  if (!room) { stop("no graphics"); return; }
  struct wlr_renderer* old = renderer; struct wlr_allocator* old_room = allocator; screen_t* s;
  wl_list_remove(&l->link); wl_signal_add(&fresh->events.lost, l);
  renderer = fresh; allocator = room;
  wlr_compositor_set_renderer(compositor, fresh);
  wl_list_for_each(s, &screens, link) { wlr_output_init_render(s->output, room, fresh); wlr_output_schedule_frame(s->output); }
  wlr_allocator_destroy(old_room); wlr_renderer_destroy(old);
}

/* PNG, enough for a picture of a window. */
static bool png_part(FILE* f, const char* kind, const uint8_t* data, uint32_t n) {
  uint8_t head[8] = {(uint8_t)(n >> 24), (uint8_t)(n >> 16), (uint8_t)(n >> 8), (uint8_t)n}; memcpy(head + 4, kind, 4);
  uLong sum = crc32(crc32(0, head + 4, 4), data ? data : (const uint8_t*)"", n);
  uint8_t tail[4] = {(uint8_t)(sum >> 24), (uint8_t)(sum >> 16), (uint8_t)(sum >> 8), (uint8_t)sum};
  return fwrite(head, 8, 1, f) == 1 && (!n || fwrite(data, n, 1, f) == 1) && fwrite(tail, 4, 1, f) == 1;
}
bool picture_save(struct wlr_buffer* buffer, int w, int h, const char* path) {
  struct wlr_texture* t = wlr_texture_from_buffer(renderer, buffer); if (!t) return false;
  size_t line = (size_t)w * 4 + 1, all = line * (size_t)h; uint32_t* px = malloc((size_t)w * (size_t)h * 4); uint8_t* raw = malloc(all);
  uLongf n = compressBound(all); uint8_t* small = malloc(n); bool good = false; FILE* f = 0; int fd = -1;
  struct wlr_texture_read_pixels_options o = {.data = px, .format = DRM_FORMAT_XRGB8888, .stride = (uint32_t)w * 4, .src_box = {0, 0, w, h}};
  if (px && raw && small && wlr_texture_read_pixels(t, &o)) {
    for (int y = 0; y < h; y++) {
      uint8_t* to = raw + (size_t)y * line; *to++ = 0;
      for (int x = 0; x < w; x++) { uint32_t c = px[(size_t)y * (size_t)w + (size_t)x]; *to++ = (uint8_t)(c >> 16); *to++ = (uint8_t)(c >> 8); *to++ = (uint8_t)c; *to++ = 255; }
    }
    fd = open(path, O_WRONLY | O_CREAT | O_EXCL | O_CLOEXEC | O_NOFOLLOW, 0600);
    if (fd >= 0 && compress2(small, &n, raw, all, 3) == Z_OK && (f = fdopen(fd, "wb"))) {
      uint8_t head[13] = {(uint8_t)(w >> 24), (uint8_t)(w >> 16), (uint8_t)(w >> 8), (uint8_t)w, (uint8_t)(h >> 24), (uint8_t)(h >> 16), (uint8_t)(h >> 8), (uint8_t)h, 8, 6};
      good = fwrite("\x89PNG\r\n\x1a\n", 8, 1, f) == 1 && png_part(f, "IHDR", head, 13) && png_part(f, "IDAT", small, (uint32_t)n) && png_part(f, "IEND", 0, 0);
      good &= !fclose(f);
    } else if (fd >= 0) close(fd);
  }
  free(px); free(raw); free(small); wlr_texture_destroy(t);
  return good;
}

/* One round: whatever came in has been handed over, now the kernel's turn. */
static uint64_t t0, ticked;
static size_t slurp(const char* path, void* to, size_t cap) {
  int fd = open(path, O_RDONLY | O_CLOEXEC); if (fd < 0) return 0;
  ssize_t n = read(fd, to, cap); close(fd); return n > 0 ? (size_t)n : 0;
}
static uint32_t rest;
void woke(void) { uint64_t now = clock_ms(CLOCK_MONOTONIC) - t0; if (now > ticked) ok(kernel_now(&K, now)); }

/* The hub's connection changes and isn't part of the event loop, so it waits in a set of its own,
   which is. */
static int others = -1;
static int nothing(int fd, uint32_t mask, void* data) { (void)fd; (void)mask; (void)data; return 0; }
void wait_for(int fd, unsigned events) {
  if (others < 0 && ((others = epoll_create1(EPOLL_CLOEXEC)) < 0 || !wl_event_loop_add_fd(loop, others, WL_EVENT_READABLE, nothing, 0))) return;
  struct epoll_event e = {.events = events, .data.fd = fd};
  if (epoll_ctl(others, EPOLL_CTL_MOD, fd, &e) && errno == ENOENT) epoll_ctl(others, EPOLL_CTL_ADD, fd, &e);
}
/* How long the desktop may sleep. What Heme waits for by itself is looked at once a second, and
   what other programs do ten times a second. */
static int sleep_ms(void) {
  uint64_t now = clock_ms(CLOCK_MONOTONIC); struct pollfd p[4]; int n = link_poll(p), soon = link_rest(now);
  for (int i = 0; i < n; i++) wait_for(p[i].fd, (p[i].events & POLLIN ? EPOLLIN : 0) | (p[i].events & POLLOUT ? EPOLLOUT : 0));
  if (hurry) return 0;
  int ms = rest > 1000 ? 1000 : (int)rest;
  if (soon >= 0 && soon < ms) ms = soon;
  if (guests_count() && ms > 100) ms = 100;
  if ((helpers_busy() || seat_busy() || others < 0) && ms > 16) ms = 16;
  return session && !session->active && ms < 100 ? 100 : ms;
}

static void round_once(void) {
  uint64_t now = clock_ms(CLOCK_MONOTONIC); static uint64_t last;
  helpers_pump(now); link_pump(now); seat_pump(now); hands_pump(now); programs_watch(now); guests_watch(now); blank(now);
#ifdef HEME_TEST
  probe_pump(now);
#endif
  if (!hurry && now - last < 8) { rest = 8; return; } /* a guest that draws all the time wakes this up all the time */
  hurry = false; last = now; rest = 0; woke();
  static uint64_t charged;
  if (!charged || now - charged > 50000) { uint32_t percent, state = battery_look(getenv("HEME_POWER_SUPPLY"), slurp, &percent); charged = now; ok(kernel_battery(&K, percent, state)); }
  static uint64_t strained;
  if (!strained || now - strained > 10000) { uint32_t cpu, memory, heat; strain_look(getenv("HEME_STRAIN"), slurp, &cpu, &memory, &heat); strained = now; ok(kernel_strain(&K, cpu, memory, heat)); }
  programs_tell(now, false); guests_tell(now);
  uint32_t want = 0;
  ticked = now - t0 > ticked ? now - t0 : ticked + 1; /* two rounds may share a millisecond */
  if (!ok(kernel_tick(&K, ticked, &want))) return;
  if (want & WANT_GUESTS) guests_order();
  static bool owed; owed |= (want & DREW) != 0 || repaint;
  if (owed && !blanked) { owed = false; glass_paint(); }
  if (want & WANT_SAVE) keep();
  if (want & WANT_MODEL) { uint32_t n = 0; if (ok(kernel_outbox(&K, &n)) && n && model_command) model_start(n); }
  if (want & WANT_DIAL || dial_due) { dial_due = false; link_dial(now); }
  if (want & WANT_LINK) link_send(now);
  if (want & WANT_NET) net_take(now);
  if (want & WANT_JOB) jobs_take(now);
  sound(want & WANT_LISTEN, want & WANT_PLAY, now);
  if (want & RINGING) last_input = now; /* a dark screen would hide the card */
  if (want & WANT_UNLOCK) ok(kernel_unlocked(&K, 0)); /* nothing here can prove who sits in front of it yet */
  if (want & WANT_OFF) stop("switched off");
  ok(kernel_rest(&K, &rest));
  if (ok(kernel_letters(&K, &letters)) && letters != letters_were) glass_fit();
}

/* Options, from the command line and before that from a file, since a login screen gives none. */
static const char help[] =
  "heme-session [OPTIONS]\n\n"
  "Heme as the desktop. From a login screen or a console it takes the whole screen. Started inside\n"
  "another desktop it is a window there, which is the safe way to try it.\n\n"
  "  --ledger FILE    where everything is kept (~/.heme/ledger), sealed with the key in FILE.key\n"
  "  --start-over     when the ledger can't be opened: set it aside and begin a new one\n"
  "  --model COMMAND  answers the agent: reads a prompt, writes a reply\n"
  "  --hub HOST:PORT  the hub for a circle started here\n"
  "  --net COMMAND    the program that fetches web pages, called like curl (curl, if it is found)\n"
  "  --no-net         no web requests by Heme itself\n"
  "  --bring PATH     looks at the old system for Heme (bring/heme-bring)\n"
  "  --companion PATH, --ears, --voice, --hands, --mic, --speaker COMMAND\n"
  "                   helper programs, as in the terminal version. With a companion the microphone\n"
  "                   and the speaker are arecord and aplay, unless you name others\n\n"
  "  --scale NUMBER   1, 1.5, 2: the size of everything (from the screen's own size)\n"
  "  --mod alt        Alt works as the Super key, for trying it inside a desktop that keeps Super\n"
  "  --no-x11         no old X11 programs\n"
  "  --blank MINUTES  dark after so long without a key or the mouse, 0 for never (15 on a real screen)\n"
  "  --all-keys       hands may also press Enter, Ctrl+S and so on. Each one asks\n"
  "  --programs [ID]  list the programs it would offer, or what starting ID would run\n"
  "  --selftest       check that this machine computes what the others do\n\n"
  "The same options can stand in ~/.config/heme/session, one on a line, without the dashes.\n"
  "HEME_JOIN=LINK joins the circle of an invitation. XKB_DEFAULT_LAYOUT=de and its sisters choose the keyboard.\n\n"
  "Leave with Ctrl+Alt+Backspace, whatever happens.\n";
static char *companion_path, *path_option, *net_option, *invitation; static bool no_net, no_x11, companion, alt_mod, selftest, list, over; static const char* list_id; static double blank_minutes = -1;
static void usage(const char* wrong) { if (wrong) fprintf(stderr, "heme-session: %s\n", wrong); fputs(help, wrong ? stderr : stdout); exit(wrong ? 2 : 0); }
static bool host_port(const char* s) { const char* c = strchr(s, ':'); return c && c[1] && c[1 + strspn(c + 1, "0123456789")] == 0; }
/* Answers how many words it used, 0 when it doesn't know the option. */
static int option(const char* name, char* value) {
  static const char* const commands[HELPERS] = {"ears", "voice", "hands", "mic", "speaker", "bring"};
  if (same(name, "no-net")) return no_net = true, 1;
  if (same(name, "no-x11")) return no_x11 = true, 1;
  if (same(name, "all-keys")) return hands_all_keys = true, 1;
  if (same(name, "selftest")) return selftest = true, 1;
  if (same(name, "start-over")) return over = true, 1;
  if (same(name, "programs")) { list = true; list_id = value; return value ? 2 : 1; }
  if (!value) return 0;
  if (same(name, "ledger")) path_option = value;
  else if (same(name, "model")) model_command = value;
  else if (same(name, "net")) net_option = value;
  else if (same(name, "hub")) { if (!host_port(value)) usage("--hub needs HOST:PORT"); K.hub = value; }
  else if (same(name, "scale")) { wanted_scale = atof(value); if (!(wanted_scale >= 0.5 && wanted_scale <= 8)) usage("--scale needs a number from 0.5 to 8"); }
  else if (same(name, "blank")) blank_minutes = atof(value);
  else if (same(name, "mod")) { if (!same(value, "alt") && !same(value, "super")) usage("--mod needs alt or super"); alt_mod = same(value, "alt"); }
  else if (same(name, "companion")) { if (!helper_set(H_EARS, value, "ears") || !helper_set(H_VOICE, value, "voice") || !helper_set(H_HANDS, value, "")) event("there is no companion", value); else { companion = true; companion_path = value; } }
  else {
    for (int i = 0; i < HELPERS; i++) if (same(name, commands[i])) { if (!helper_set(i, value, i == H_BRING ? "" : 0)) event("there is no such helper program:", value); return 2; }
    return 0;
  }
  return 2;
}
static void options_file(void) {
  const char *config = getenv("XDG_CONFIG_HOME"), *home = getenv("HOME");
  char* path = config && *config == '/' ? text_of("%s/heme/session", config) : text_of("%s/.config/heme/session", home ? home : ".");
  FILE* f = fopen(path, "re"); free(path);
  if (!f) return;
  char* line = 0; size_t cap = 0;
  while (getline(&line, &cap, f) > 0) {
    line[strcspn(line, "\r\n")] = 0;
    char* name = line + strspn(line, " \t-"); if (!*name || *name == '#') continue;
    char* value = name + strcspn(name, " \t"); if (*value) { *value++ = 0; value += strspn(value, " \t"); }
    if (!option(name, *value ? strdup(value) : 0)) event("~/.config/heme/session has a line nobody understands:", name);
  }
  free(line); fclose(f);
}

static int on_stop(int sig, void* data) { (void)data; stop(strsignal(sig)); return 0; }
static void inactive(struct wl_listener* l, void* data) { (void)l; (void)data; hurry = true; }
static void backend_gone(struct wl_listener* l, void* data) { (void)l; (void)data; stop("the screen went away"); }

int main(int argc, char** argv) {
  char* secret = getenv("HEME_JOIN"); /* an invitation is a secret, and /proc shows the environment */
  if (secret) { invitation = strdup(secret); memset(secret, 0, strlen(secret)); unsetenv("HEME_JOIN"); }
  options_file();
  for (int i = 1; i < argc; i++) {
    if (same(argv[i], "--help") || strncmp(argv[i], "--", 2)) usage(same(argv[i], "--help") ? 0 : argv[i]);
    int used = option(argv[i] + 2, i + 1 < argc ? argv[i + 1] : 0);
    if (!used) usage(argv[i]);
    i += used - 1;
  }
  programs_setup();
  if (list) return programs_print(list_id);
  K.arena_size = 512u << 20; K.saved_cap = LEDGER_MAX;
  K.arena = mmap(0, K.arena_size, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS | MAP_NORESERVE, -1, 0); K.saved = malloc(K.saved_cap);
  if (K.arena == MAP_FAILED || !K.saved) { event("not enough memory", 0); return 1; }
  if (selftest) {
    uint64_t h, a = clock_ms(CLOCK_MONOTONIC);
    if (!kernel_selftest(&K, &h)) { printf("HEME selftest trapped: %s\n", K.trap); return 1; }
    printf("HEME selftest %016llx in %llu ms\n", (unsigned long long)h, (unsigned long long)(clock_ms(CLOCK_MONOTONIC) - a)); return 0;
  }
  bool web = !no_net && net_find(net_option ? net_option : "curl");
#if defined(__aarch64__)
  K.name = "Linux arm64";
#elif defined(__riscv)
  K.name = "Linux riscv64";
#else
  K.name = "Linux x86-64";
#endif
  /* With a companion there is somebody to understand and to speak, so the usual sound programs do. */
  if (companion && !helper_known(H_MIC) && !helper_set(H_MIC, "arecord -q -t raw -f S16_LE -r 16000 -c 1", 0)) helper_set(H_MIC, "pw-record --raw --format s16 --rate 16000 --channels 1 -", 0);
  /* The speaker also without one, or a reminder would come in silence. */
  if (!helper_known(H_SPEAKER) && !helper_set(H_SPEAKER, "aplay -q -t raw -f S16_LE -r 24000 -c 1", 0)) helper_set(H_SPEAKER, "pw-play --raw --format s16 --rate 24000 --channels 1 -", 0);
  /* It answers too once an AI was chosen for it, which `setup ai` marks with a file. */
  if (companion && !model_command && !strchr(companion_path, '\'')) {
    const char *data = getenv("XDG_DATA_HOME"), *home = getenv("HOME"); bool own = data && *data == '/';
    char* mark = text_of("%s%s/heme-companion/thinks", own ? data : home ? home : "", own ? "" : "/.local/share");
    if (!access(mark, R_OK)) model_command = text_of("exec '%s' think", companion_path);
    free(mark);
  }
  K.powers = (model_command != 0) | (web ? 2 : 0) | 16 | 256 | POWER_LETTERS; /* hands: this body has its own */
  for (int i = 0; i < HELPERS; i++) if (helper_known(i)) K.powers |= i == H_BRING ? 512u : 4u << i;
  if (path_option) snprintf(ledger, sizeof ledger, "%s", path_option);
  else {
    const char* home = getenv("HOME"); snprintf(ledger, sizeof ledger, "%s/.heme", home ? home : ".");
    mkdir(ledger, 0700); strncat(ledger, "/ledger", sizeof ledger - strlen(ledger) - 1);
  }
  if (!alone()) { event("Heme is already running with this ledger:", ledger); return 4; }
  keep_posix(&sealed, ledger);
  if (!sealed.room) { event("not enough memory", 0); return 1; }
  int was = keep_open(&sealed, &K); char aside[700];
  if (was >= KEEP_NO_KEY && was != KEEP_UNREADABLE && over && keep_set_aside(&sealed, ".locked-", true, aside, sizeof aside)) { event("the ledger that can't be opened was set aside as", aside); was = keep_open(&sealed, &K); }
  /* From a login screen nobody would read why it ended, so it starts and says so, and keeps nothing. */
  if (was >= KEEP_NO_KEY) { shut = keep_why(was); K.saved_len = 0; event(shut, ledger); }
  if (!getenv("XDG_RUNTIME_DIR")) { event("XDG_RUNTIME_DIR is not set, so programs could not find this desktop", 0); return 1; }

  signal(SIGPIPE, SIG_IGN); /* a child or a hub that hung up is an ordinary error */
  static char spare[65536]; stack_t alt = {.ss_sp = spare, .ss_size = sizeof spare}; sigaltstack(&alt, 0);
  static const int fatal[] = {SIGSEGV, SIGBUS, SIGFPE, SIGILL, SIGABRT};
  for (size_t i = 0; i < 5; i++) { struct sigaction a = {.sa_handler = broken, .sa_flags = SA_ONSTACK | SA_RESETHAND}; sigaction(fatal[i], &a, 0); }

  wlr_log_init(getenv("HEME_LOG") ? WLR_DEBUG : WLR_ERROR, 0);
  display = wl_display_create(); loop = wl_display_get_event_loop(display);
  wl_display_set_default_max_buffer_size(display, 1 << 20); /* a guest that naps isn't cut off */
  static const int ends[] = {SIGINT, SIGTERM, SIGHUP};
  for (size_t i = 0; i < 3; i++) wl_event_loop_add_signal(loop, ends[i], on_stop, 0);
  backend = wlr_backend_autocreate(loop, &session);
  if (!backend) { event("there is no screen to use. From a console, seatd or logind must be running", 0); return 1; }
  renderer = wlr_renderer_autocreate(backend);
  allocator = renderer ? allocator_for(renderer) : 0;
  if (!allocator) { event("no way to draw was found", 0); return 1; }
  wlr_renderer_init_wl_display(renderer, display);

  /* What guests are offered. Not here on purpose: capture of the screen, virtual keyboards and
     pointers, the clipboard behind a person's back, and lists of other windows. */
  compositor = wlr_compositor_create(display, 6, renderer);
  wlr_subcompositor_create(display); wlr_data_device_manager_create(display); wlr_primary_selection_v1_device_manager_create(display);
  wlr_viewporter_create(display); wlr_single_pixel_buffer_manager_v1_create(display); wlr_alpha_modifier_v1_create(display);
  wlr_presentation_create(display, backend, 2); wlr_fractional_scale_manager_v1_create(display, 1);
  layout = wlr_output_layout_create(display); wlr_xdg_output_manager_v1_create(display, layout);
  scene = wlr_scene_create(); black = wlr_scene_create(); wl_list_init(&screens);
  picture_node = wlr_scene_buffer_create(&scene->tree, 0); wlr_scene_buffer_set_filter_mode(picture_node, WLR_SCALE_FILTER_NEAREST);
  layer_guests = wlr_scene_tree_create(&scene->tree); layer_dialogs = wlr_scene_tree_create(&scene->tree);
  layer_popups = wlr_scene_tree_create(&scene->tree); layer_drag = wlr_scene_tree_create(&scene->tree);
  last_input = clock_ms(CLOCK_MONOTONIC);
  seat_setup(alt_mod); guests_setup(!no_x11);
  listen_to(&backend->events.new_output, screen_new); listen_to(&backend->events.destroy, backend_gone);
  listen_to(&renderer->events.lost, lost);
  if (session) listen_to(&session->events.active, inactive);
  blank_after = blank_minutes >= 0 ? (uint64_t)(blank_minutes * 60000) : session ? 15 * 60000 : 0;

  const char* socket = wl_display_add_socket_auto(display);
  if (!socket) { event("no socket for programs could be made in", getenv("XDG_RUNTIME_DIR")); leave_screen(); return 1; }
  setenv("WAYLAND_DISPLAY", socket, 1); setenv("XDG_CURRENT_DESKTOP", "Heme", 1); setenv("XDG_SESSION_TYPE", "wayland", 1);
  if (x11_display()) setenv("DISPLAY", x11_display(), 1); else unsetenv("DISPLAY");

  K.cols = 100; K.rows = 30; t0 = clock_ms(CLOCK_MONOTONIC); dial_due = true;
  watchdog();
  uint32_t result = 0;
  if (!born(false, &result)) kernel_done(false);
  else if (result == 2 && keep_set_aside(&sealed, ".damaged-", false, aside, sizeof aside)) event("the ledger was damaged and is kept as", aside);
  if (shut) { char* s = text_of("%s Start over with a line start-over in ~/.config/heme/session. Until then nothing is kept.", shut); tell(s); free(s); }
  if (!wlr_backend_start(backend)) { event("the screen could not be started", 0); leave_screen(); return 1; }
  if (invitation) { ok(kernel_join(&K, invitation)); memset(invitation, 0, strlen(invitation)); }
#ifdef HEME_TEST
  probe_setup();
#endif
  /* Programs that the system starts by itself, such as file pickers, must find this desktop. Only
     in a session of our own: inside another desktop it would take that one's programs away. */
  if (session) {
    char at[600];
    if (find_program("dbus-update-activation-environment", at, sizeof at)) {
      char* args[] = {at, "--systemd", "WAYLAND_DISPLAY", "XDG_CURRENT_DESKTOP", "XDG_SESSION_TYPE", x11_display() ? "DISPLAY" : 0, 0};
      start_program(&(start_t){.argv = args, .env = environ, .path = at, .own_death = true});
    }
  }
  event("ready on", socket);

  while (running) {
    round_once();
    wl_display_flush_clients(display);
    wl_event_loop_dispatch(loop, sleep_ms());
  }

  /* The ledger first, then a moment for guests to end by themselves. */
  if (kernel_save(&K)) store();
  guests_close_all();
  for (uint64_t until = clock_ms(CLOCK_MONOTONIC) + 1500; guests_count() && clock_ms(CLOCK_MONOTONIC) < until;) { wl_display_flush_clients(display); wl_event_loop_dispatch(loop, 20); }
  helpers_drop(); programs_end(SIGTERM);
  guests_finish();
  wl_display_destroy_clients(display);
  leave_screen();
  usleep(200000); programs_end(SIGKILL);
  event("stopped", 0);
  return code; /* the rest goes with the process */
}
