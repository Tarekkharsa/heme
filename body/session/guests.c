/* Windows of other programs. The kernel says where each one goes; here they are fitted into
   those places, and what belongs to a window (dialogs, menus) is kept with it. */
#include "session.h"
#include <drm_fourcc.h>
#include <unistd.h>
#include <wlr/render/allocator.h>
#include <wlr/render/drm_format_set.h>
#include <wlr/render/pass.h>
#include <wlr/render/wlr_renderer.h>
#include <wlr/render/wlr_texture.h>
#include <wlr/types/wlr_compositor.h>
#include <wlr/types/wlr_idle_inhibit_v1.h>
#include <wlr/types/wlr_output_layout.h>
#include <wlr/types/wlr_server_decoration.h>
#include <wlr/types/wlr_xdg_activation_v1.h>
#include <wlr/types/wlr_xdg_decoration_v1.h>
#include <wlr/types/wlr_xdg_dialog_v1.h>
#include <wlr/types/wlr_xdg_shell.h>
#include <wlr/util/edges.h>
#include <wlr/xwayland.h>

enum { MOVE_MS = 130, MOST = 64, MOST_EACH = 24, MOST_POPUPS = 48, TITLE = 300 };

struct guest {
  struct wl_list link; uint32_t id;       /* 0 while the kernel has nothing to do with it */
  struct wlr_xdg_toplevel* top; struct wlr_xwayland_surface* x11;
  guest_t* owner;                         /* the window this dialog belongs to */
  struct wlr_scene_tree *tree, *content, *pops;
  struct wlr_scene_rect* edge;            /* only dialogs: Heme draws the frames of all others */
  bool shown, told, dirty, attention, hung, placed, fullscreen;
  struct { uint32_t x, y, w, h; } cells;
  struct wlr_box at, asked; int from_x, from_y; uint64_t moved_at; /* where it goes, and where it came from */
  uint32_t serial; uint64_t told_at, close_at;
  int seen_w, seen_h;
  char program[130];
  struct wl_listener map, unmap, commit, destroy, title, app, parent, full, maximize, ping,
    associate, dissociate, configure, activate, urgent, hints;
};
typedef struct { struct wlr_xdg_popup* popup; struct wl_listener commit, destroy, reposition; } popup_t;
/* Menus and tooltips of X11 programs: they say themselves where they go. */
typedef struct { struct wlr_xwayland_surface* x11; struct wlr_scene_tree* tree; struct wl_listener map, unmap, destroy, associate, dissociate, geometry, configure, change; } loose_t;

static struct wl_list guests; static uint32_t last_id, focus_id, popups;
static struct wlr_xdg_shell* shell; static struct wlr_xwayland* xwayland; static struct wlr_idle_inhibit_manager_v1* awake;

static struct wlr_surface* surface_of(guest_t* g) { return g->top ? g->top->base->surface : g->x11 ? g->x11->surface : 0; }
static bool mapped(guest_t* g) { struct wlr_surface* s = surface_of(g); return s && s->mapped; }
static guest_t* by_id(uint32_t id) { guest_t* g; if (id) wl_list_for_each(g, &guests, link) if (g->id == id) return g; return 0; }
static guest_t* root_of(guest_t* g) { while (g->owner) g = g->owner; return g; }
/* The dialog on top of it that is waiting for an answer, or itself. */
static guest_t* front_of(guest_t* g) {
  guest_t* d;
  wl_list_for_each_reverse(d, &guests, link) if (d->owner == g && mapped(d)) return front_of(d);
  return g;
}
uint32_t guest_id(guest_t* g) { return root_of(g)->id; }
const char* guest_program(guest_t* g) { return root_of(g)->program; }
guest_t* guest_focused(void) { return by_id(focus_id); }
struct wlr_surface* guest_keys(void) { guest_t* g = by_id(focus_id); return g && mapped(g) ? surface_of(front_of(g)) : 0; }
guest_t* guest_next(guest_t* after) {
  struct wl_list* l = after ? after->link.next : guests.next;
  for (; l != &guests; l = l->next) { guest_t* g = wl_container_of(l, g, link); if (g->id && mapped(g)) return g; }
  return 0;
}
size_t guests_count(void) { size_t n = 0; guest_t* g; wl_list_for_each(g, &guests, link) n += mapped(g); return n; }
guest_t* guest_of_node(struct wlr_scene_node* n) {
  for (; n; n = n->parent ? &n->parent->node : 0) if (n->data) return n->data;
  return 0;
}
static void natural(guest_t* g, int* w, int* h) {
  if (g->top) { *w = g->top->base->geometry.width; *h = g->top->base->geometry.height; }
  else { *w = g->x11->width; *h = g->x11->height; }
}
static pid_t pid_of(guest_t* g) {
  pid_t pid = 0;
  if (g->x11) return g->x11->pid;
  wl_client_get_credentials(wl_resource_get_client(g->top->resource), &pid, 0, 0);
  return pid;
}

/* A name from outside: one line, no control characters, whole characters only. */
static void plain(const char* s, char* to, size_t cap) {
  size_t n = 0;
  for (const uint8_t* c = (const uint8_t*)(s ? s : ""); *c;) {
    int more = *c < 0x80 ? 0 : *c < 0xC2 ? -1 : *c < 0xE0 ? 1 : *c < 0xF0 ? 2 : *c < 0xF5 ? 3 : -1;
    bool good = more >= 0 && *c != 127 && (*c >= 32);
    for (int i = 1; good && i <= more; i++) good = (c[i] & 0xC0) == 0x80;
    if (good && *c == 0xC2 && c[1] < 0xA0) good = false;
    if (!good) { if (n + 1 >= cap) break; if (n && to[n - 1] != ' ') to[n++] = ' '; c++; continue; }
    if (n + (size_t)more + 1 >= cap) break;
    for (int i = 0; i <= more; i++) to[n++] = (char)*c++;
  }
  while (n && to[n - 1] == ' ') n--;
  to[n] = 0;
}
/* Most small X11 programs never learned to answer, so silence says nothing about them. */
static xcb_atom_t ping_atom;
static void ask(guest_t* g) {
  if (g->top) { if (g->top->base->initialized) wlr_xdg_surface_ping(g->top->base); return; }
  for (size_t i = 0; ping_atom && g->x11->surface && i < g->x11->protocols_len; i++) if (g->x11->protocols[i] == ping_atom) { wlr_xwayland_surface_ping(g->x11); return; }
}
static const char* title_of(guest_t* g) { return g->top ? g->top->title : g->x11->title; }
void guest_line(guest_t* g, char* to, size_t cap) {
  char title[TITLE]; plain(title_of(g), title, sizeof title);
  snprintf(to, cap, "%s - %s%s", g->program, title, g->hung ? " (not answering)" : "");
}

/* Places */

static struct wlr_box whole(void) { struct wlr_box b = {0}; if (glass.output) wlr_output_layout_get_box(layout, glass.output, &b); return b; }
static void put(guest_t* g, int x, int y) {
  wlr_scene_node_set_position(&g->tree->node, x, y);
  if (g->pops) wlr_scene_node_set_position(&g->pops->node, x, y);
}
/* The window inside its place: cut off where it is larger, in the middle where it stays smaller. */
static void settle(guest_t* g) {
  if (!g->content) return;
  int w, h, x = 0, y = 0; natural(g, &w, &h);
  struct wlr_box clip = {0, 0, g->at.width, g->at.height};
  if (g->top) {
    clip.x = g->top->base->geometry.x; clip.y = g->top->base->geometry.y;
    bool settled = (int32_t)(g->top->base->current.configure_serial - g->serial) >= 0; /* else the answer is still on its way */
    if (settled && w < g->at.width) x = (g->at.width - w) / 2;
    if (settled && h < g->at.height) y = (g->at.height - h) / 2;
  }
  if (g->at.width > 0) wlr_scene_subsurface_tree_set_clip(&g->content->node, &clip);
  wlr_scene_node_set_position(&g->content->node, x, y);
}
static void size_to(guest_t* g, struct wlr_box b) {
  if (g->top) {
    if (g->asked.width != b.width || g->asked.height != b.height) g->serial = wlr_xdg_toplevel_set_size(g->top, b.width, b.height);
  } else if (g->x11 && (g->asked.width != b.width || g->asked.height != b.height || g->asked.x != b.x || g->asked.y != b.y))
    wlr_xwayland_surface_configure(g->x11, (int16_t)b.x, (int16_t)b.y, (uint16_t)b.width, (uint16_t)b.height);
  g->asked = b;
}
static void show(guest_t* g, bool on) {
  guest_t* d;
  bool visible = on && mapped(g);
  wlr_scene_node_set_enabled(&g->tree->node, visible);
  if (g->pops) wlr_scene_node_set_enabled(&g->pops->node, visible);
  if (g->shown != visible) {
    g->shown = visible;
    if (g->top && g->top->base->initialized) wlr_xdg_toplevel_set_suspended(g->top, !visible);
  }
  wl_list_for_each(d, &guests, link) if (d->owner == g) show(d, on);
}
/* A dialog keeps the size it wants, in the middle of its window, and never leaves the screen. */
static void place_dialog(guest_t* g) {
  struct wlr_box all = whole(), over = g->owner->at; int w, h; natural(g, &w, &h);
  if (g->owner->at.width < 1) over = all;
  struct wlr_box b = {over.x + (over.width - w) / 2, over.y + (over.height - h) / 2, w, h};
  if (b.width > all.width || b.height > all.height) {
    if (b.width > all.width) b.width = all.width;
    if (b.height > all.height) b.height = all.height;
    if (g->top) size_to(g, b);
  }
  if (b.x + b.width > all.width) b.x = all.width - b.width;
  if (b.y + b.height > all.height) b.y = all.height - b.height;
  if (b.x < 0) b.x = 0; if (b.y < 0) b.y = 0;
  if (g->x11) size_to(g, b);
  g->at = b; put(g, b.x, b.y); settle(g);
  /* Told to leave out its shadow, it would melt into the window below. */
  if (!g->edge && (g->edge = wlr_scene_rect_create(g->tree, 1, 1, (float[]){0.45f, 0.45f, 0.45f, 1}))) { wlr_scene_node_lower_to_bottom(&g->edge->node); wlr_scene_node_set_position(&g->edge->node, -2, -2); }
  if (g->edge) wlr_scene_rect_set_size(g->edge, b.width + 4, b.height + 4);
}
static void place_family(guest_t* g) {
  guest_t* d; wl_list_for_each(d, &guests, link) if (d->owner == g && mapped(d)) { place_dialog(d); place_family(d); }
}
static void place(guest_t* g, struct wlr_box b) {
  bool was = g->shown && g->at.width > 0; uint64_t now = clock_ms(CLOCK_MONOTONIC);
  if (b.width < 1 || b.height < 1) { show(g, false); return; }
  if (!memcmp(&b, &g->at, sizeof b) && g->shown) return;
  g->from_x = was ? g->tree->node.x : b.x; g->from_y = was ? g->tree->node.y : b.y;
  g->moved_at = was && (g->from_x != b.x || g->from_y != b.y) ? now : 0;
  g->at = b; size_to(g, b);
  if (!g->moved_at) put(g, b.x, b.y);
  settle(g); show(g, true); place_family(g); glass_frame(); seat_look(0);
}
bool guests_move(uint64_t now) {
  bool moving = false; guest_t* g;
  wl_list_for_each(g, &guests, link) if (g->moved_at) {
    double t = now >= g->moved_at + MOVE_MS ? 1 : (double)(now - g->moved_at) / MOVE_MS, left = (1 - t) * (1 - t) * (1 - t);
    put(g, g->at.x + (int)((g->from_x - g->at.x) * left), g->at.y + (int)((g->from_y - g->at.y) * left));
    if (t >= 1) { g->moved_at = 0; seat_look(0); } else moving = true;
  }
  return moving;
}
static void bounds(guest_t* g) {
  struct wlr_box all = whole();
  if (wl_resource_get_version(g->top->resource) >= XDG_TOPLEVEL_CONFIGURE_BOUNDS_SINCE_VERSION) wlr_xdg_toplevel_set_bounds(g->top, all.width, all.height);
}
void guests_refit(void) {
  guest_t* g; struct wlr_box all = whole();
  if (xwayland && xwayland->xwm) wlr_xwayland_set_workareas(xwayland, &all, 1);
  wl_list_for_each(g, &guests, link) {
    if (g->top && g->top->base->initialized) bounds(g);
    if (!g->owner && g->placed) { place(g, glass_box(g->cells.x, g->cells.y, g->cells.w, g->cells.h)); g->moved_at = 0; put(g, g->at.x, g->at.y); }
  }
}

/* Focus. It belongs to the kernel; here it only gets to the right window. */

static void light(guest_t* g, bool on) {
  if (g->top && g->top->base->initialized && g->top->scheduled.activated != on) wlr_xdg_toplevel_set_activated(g->top, on);
  if (g->x11 && g->x11->surface) wlr_xwayland_surface_activate(g->x11, on);
}
/* Menus don't outlive the focus: one left open could cover a question the kernel asks. */
static void drop_popups(guest_t* g) {
  guest_t* d;
  if (g->top) { struct wlr_xdg_popup *p, *next; wl_list_for_each_safe(p, next, &g->top->base->popups, link) wlr_xdg_popup_destroy(p); }
  wl_list_for_each(d, &guests, link) if (d->owner == g) drop_popups(d);
}
static void raise_up(guest_t* g) { if (g->owner) raise_up(g->owner); wlr_scene_node_raise_to_top(&g->tree->node); wlr_scene_node_raise_to_top(&g->pops->node); }
static void refocus(void) {
  guest_t *g = by_id(focus_id), *front = g && mapped(g) ? front_of(g) : 0, *o;
  wl_list_for_each(o, &guests, link) if (o != front && mapped(o)) light(o, false);
  if (!front) { seat_focus_keys(0); return; }
  raise_up(front);
  light(front, true);
  if (front->x11) wlr_xwayland_surface_restack(front->x11, 0, XCB_STACK_MODE_ABOVE);
  seat_focus_keys(surface_of(front));
}
static void focus(uint32_t id) {
  guest_t *old = by_id(focus_id), *g = by_id(id);
  if (!g) id = 0;
  if (id == focus_id) { refocus(); return; }
  if (old) drop_popups(old);
  focus_id = id;
  if (g && g->attention) { g->attention = false; g->dirty = true; }
  if (g) ask(g);
  refocus();
}

/* What the kernel is told */

static void say(guest_t* g) { root_of(g)->dirty = true; hurry = true; }
void guest_attention(guest_t* g) { g = root_of(g); if (g->id && g->id != focus_id) { g->attention = true; g->dirty = true; hurry = true; } }
void guests_tell(uint64_t now) {
  guest_t* g;
  wl_list_for_each(g, &guests, link) {
    if (!g->id || !g->dirty || !mapped(g)) continue;
    if (g->told && now - g->told_at < 200) continue; /* a title may change a thousand times a second */
    char title[TITLE], text[TITLE + 200]; int w, h; natural(g, &w, &h); plain(title_of(g), title, sizeof title);
    snprintf(text, sizeof text, "%s\n%s", g->program, title);
    uint32_t state = (g->hung ? 3 : g->attention ? 2 : 1) + (g->fullscreen ? 16 : 0);
    g->dirty = false; g->told_at = now;
    /* In the kernel's pixels, where a cell is always 10 by 20. */
    double k = glass.scale > 0 ? glass.scale / glass.cell_scale : 1;
    if (w < 0) w = 0; if (h < 0) h = 0;
    bool first = !g->told; g->told = true;
    if (!ok(kernel_guest(&K, g->id, state, (uint32_t)(w * k + 0.999), (uint32_t)(h * k + 0.999), text))) return;
    if (first) event("a guest came:", g->program);
  }
}
static void gone(guest_t* g) {
  uint32_t id = g->id; g->id = 0;
  if (focus_id == id) { focus_id = 0; seat_focus_keys(0); }
  if (id && g->told) { g->told = false; hurry = true; ok(kernel_guest(&K, id, 0, 0, 0, "")); }
}
void guests_forget(void) {
  guest_t* g; focus_id = 0; seat_focus_keys(0);
  wl_list_for_each(g, &guests, link) { g->told = false; g->dirty = true; g->placed = false; if (!g->owner) { drop_popups(g); show(g, false); light(g, false); } }
  programs_tell(0, true);
}
void guests_order(void) {
  static char* lines; uint32_t n = 0;
  if (!lines && !(lines = malloc(65537))) return;
  for (int round = 0; round < 64; round++) {
    if (!ok(kernel_guest_out(&K, &n)) || !n) return;
    if (n > 65536) n = 65536;
    memcpy(lines, kernel_at(&K, K.buf), n); lines[n] = 0;
    uint64_t crashes = K.restarts;
    for (char *l = lines, *end; *l; l = end) {
      end = l + strcspn(l, "\n"); if (*end) *end++ = 0;
      uint32_t id, x, y, w, h; guest_t* g;
      if (sscanf(l, "place %u %u %u %u %u", &id, &x, &y, &w, &h) == 5) {
        if (!(g = by_id(id)) || g->owner) continue;
        g->placed = true; g->cells.x = x; g->cells.y = y; g->cells.w = w; g->cells.h = h;
        place(g, glass_box(x, y, w, h));
      }
      else if (sscanf(l, "hide %u", &id) == 1) { if ((g = by_id(id))) { g->placed = false; drop_popups(g); show(g, false); glass_frame(); seat_look(0); } }
      else if (sscanf(l, "focus %u", &id) == 1) focus(id);
      else if (sscanf(l, "close %u", &id) == 1) { if ((g = by_id(id))) guest_close(g); }
      else if (!strncmp(l, "start ", 6)) { char* why = programs_start(l + 6); if (why) tell(why); free(why); }
      else if (*l) event("the kernel wants something unknown:", l);
      if (K.restarts != crashes) return;
    }
  }
}

/* The end of a guest. One that answers may ask about unsaved work; one that doesn't is ended. */
static void slay(guest_t* g) {
  pid_t pid = pid_of(g); event("a guest that doesn't answer is ended:", g->program);
  if (g->x11) { xcb_connection_t* c = wlr_xwayland_get_xwm_connection(xwayland); xcb_kill_client(c, g->x11->window_id); xcb_flush(c); }
  if (pid > 1 && pid != getpid()) kill(pid, SIGKILL);
}
void guest_close(guest_t* g) {
  g = front_of(g);
  if (g->hung) { slay(g); return; }
  g->close_at = clock_ms(CLOCK_MONOTONIC);
  if (g->top) wlr_xdg_toplevel_send_close(g->top); else wlr_xwayland_surface_close(g->x11);
  ask(g);
}
void guests_close_all(void) { guest_t* g; wl_list_for_each(g, &guests, link) if (mapped(g) && !g->owner && !g->hung) guest_close(g); }
static void no_answer(struct wl_listener* l, void* data) {
  guest_t* g = wl_container_of(l, g, ping); (void)data;
  if (g->close_at) { slay(g); return; }
  if (!g->hung) { g->hung = true; say(g); }
}
void guests_watch(uint64_t now) {
  static uint64_t last; guest_t* g = by_id(focus_id);
  if (now - last < 3000 || !g) return;
  last = now; ask(front_of(g));
}

bool guest_center(guest_t* g, uint32_t* x, uint32_t* y) {
  g = root_of(g); if (!g->shown || !g->placed) return false;
  if (g->cells.x >= K.cols || g->cells.y >= K.rows) return false;
  uint32_t w = K.cols - g->cells.x, h = K.rows - g->cells.y; /* only the part that is on the glass */
  *x = g->cells.x + (g->cells.w < w ? g->cells.w : w) / 2; *y = g->cells.y + (g->cells.h < h ? g->cells.h : h) / 2; return true;
}

/* A picture of one window and nothing behind or before it. */
typedef struct { struct wlr_render_pass* pass; int dx, dy; } sheet_t;
static void sheet_add(struct wlr_surface* s, int x, int y, void* data) {
  sheet_t* p = data; struct wlr_texture* t = wlr_surface_get_texture(s); if (!t) return;
  struct wlr_render_texture_options o = {.texture = t, .dst_box = {x - p->dx, y - p->dy, s->current.width, s->current.height}, .transform = s->current.transform};
  wlr_surface_get_buffer_source_box(s, &o.src_box);
  wlr_render_pass_add_texture(p->pass, &o);
}
bool guest_picture(guest_t* g, const char* path) {
  int w, h; g = front_of(root_of(g)); if (!mapped(g)) return false;
  natural(g, &w, &h); if (w < 1 || h < 1 || w > 8192 || h > 8192) return false;
  const struct wlr_drm_format_set* set = glass.output ? wlr_output_get_primary_formats(glass.output, allocator->buffer_caps) : 0;
  const struct wlr_drm_format* f = set ? wlr_drm_format_set_get(set, DRM_FORMAT_XRGB8888) : 0; if (!f && set && set->len) f = &set->formats[0];
  struct wlr_drm_format any = {.format = DRM_FORMAT_XRGB8888};
  struct wlr_buffer* b = wlr_allocator_create_buffer(allocator, w, h, f ? f : &any); if (!b) return false;
  struct wlr_render_pass* pass = wlr_renderer_begin_buffer_pass(renderer, b, 0); bool good = false;
  if (pass) {
    sheet_t p = {pass, g->top ? g->top->base->geometry.x : 0, g->top ? g->top->base->geometry.y : 0};
    wlr_render_pass_add_rect(pass, &(struct wlr_render_rect_options){.box = {0, 0, w, h}, .color = {0, 0, 0, 1}, .blend_mode = WLR_RENDER_BLEND_MODE_NONE});
    if (g->top) wlr_xdg_surface_for_each_surface(g->top->base, sheet_add, &p); else wlr_surface_for_each_surface(g->x11->surface, sheet_add, &p);
    good = wlr_render_pass_submit(pass) && picture_save(b, w, h, path);
  }
  wlr_buffer_drop(b);
  return good;
}

/* A window appears and goes */

static void adopt(guest_t* g, guest_t* owner) {
  if (owner == g || (owner && root_of(owner) == g)) owner = 0;
  if (g->owner == owner && (owner || g->id)) return;
  g->owner = owner;
  wlr_scene_node_reparent(&g->tree->node, owner ? layer_dialogs : layer_guests);
  if (!owner && g->edge) { wlr_scene_node_destroy(&g->edge->node); g->edge = 0; }
  if (owner) { gone(g); g->placed = false; if (!mapped(g)) return; place_dialog(g); show(g, owner->shown); if (by_id(focus_id) == root_of(owner)) refocus(); }
  else if (mapped(g)) { g->id = ++last_id; g->told = false; g->dirty = true; g->at = (struct wlr_box){0}; show(g, false); hurry = true; }
}
static guest_t* owner_of(guest_t* g) {
  if (g->top) return g->top->parent ? g->top->parent->base->data : 0;
  return g->x11->parent && !g->x11->parent->override_redirect ? g->x11->parent->data : 0;
}
static void on_map(struct wl_listener* l, void* data) {
  guest_t* g = wl_container_of(l, g, map); (void)data;
  char says[130]; plain(g->top ? g->top->app_id : g->x11->class, says, sizeof says);
  programs_name(pid_of(g), says, g->program, sizeof g->program); programs_shown(pid_of(g));
  if (g->x11) {
    if (g->content) wlr_scene_node_destroy(&g->content->node);
    g->content = wlr_scene_subsurface_tree_create(g->tree, g->x11->surface);
    if (g->x11->fullscreen) g->fullscreen = true;
  }
  natural(g, &g->seen_w, &g->seen_h);
  guest_t* owner = owner_of(g); g->owner = 0; g->id = 0;
  if (owner && mapped(owner)) adopt(g, owner);
  else { g->id = ++last_id; g->told = false; g->dirty = true; hurry = true; show(g, false); }
}
static void on_unmap(struct wl_listener* l, void* data) {
  guest_t *g = wl_container_of(l, g, unmap), *d, *next, *owner = g->owner; (void)data;
  bool front = by_id(focus_id) && by_id(focus_id) == root_of(g);
  if (g->pops) drop_popups(g);
  g->shown = false; g->placed = g->attention = g->hung = false; g->close_at = 0;
  wlr_scene_node_set_enabled(&g->tree->node, false);
  if (g->edge) { wlr_scene_node_destroy(&g->edge->node); g->edge = 0; }
  gone(g); g->owner = 0; g->at = g->asked = (struct wlr_box){0}; g->moved_at = 0;
  /* A dialog that outlives its window becomes a window. */
  wl_list_for_each_safe(d, next, &guests, link) if (d->owner == g) adopt(d, owner);
  if (g->x11 && g->content) { wlr_scene_node_destroy(&g->content->node); g->content = 0; }
  if (owner && front) refocus();
  glass_frame(); seat_look(0);
}
static void on_commit(struct wl_listener* l, void* data) {
  guest_t* g = wl_container_of(l, g, commit); (void)data;
  if (g->top && g->top->base->initial_commit) {
    if (wl_resource_get_version(g->top->resource) >= XDG_TOPLEVEL_WM_CAPABILITIES_SINCE_VERSION) wlr_xdg_toplevel_set_wm_capabilities(g->top, WLR_XDG_TOPLEVEL_WM_CAPABILITIES_FULLSCREEN);
    bounds(g);
    /* Tiled on all sides: no shadow and no round corners, since Heme draws the frame. */
    wlr_xdg_toplevel_set_tiled(g->top, WLR_EDGE_TOP | WLR_EDGE_BOTTOM | WLR_EDGE_LEFT | WLR_EDGE_RIGHT);
    wlr_xdg_toplevel_set_size(g->top, 0, 0); /* the size it wants */
    return;
  }
  if (!mapped(g)) return;
  if (g->hung) { g->hung = false; say(g); }
  int w, h; natural(g, &w, &h);
  bool changed = w != g->seen_w || h != g->seen_h; g->seen_w = w; g->seen_h = h;
  if (g->owner) { if (changed) place_dialog(g); else settle(g); }
  else if (g->placed) settle(g);
}
static void on_name(guest_t* g) { if (mapped(g)) say(g); }
static void on_title(struct wl_listener* l, void* data) { guest_t* g = wl_container_of(l, g, title); (void)data; on_name(g); }
static void on_app(struct wl_listener* l, void* data) {
  guest_t* g = wl_container_of(l, g, app); (void)data; if (!mapped(g)) return;
  char says[130]; plain(g->top ? g->top->app_id : g->x11->class, says, sizeof says);
  programs_name(pid_of(g), says, g->program, sizeof g->program); on_name(g);
}
static void on_parent(struct wl_listener* l, void* data) {
  guest_t* g = wl_container_of(l, g, parent); (void)data; if (!mapped(g)) return;
  guest_t* owner = owner_of(g); adopt(g, owner && mapped(owner) ? owner : 0);
}
/* The program gets its wish at once: a film loses its buttons. Whether it also gets the whole glass,
   the kernel decides, by the place it gives. */
static void on_full(struct wl_listener* l, void* data) {
  guest_t* g = wl_container_of(l, g, full); (void)data;
  if (g->top) { g->fullscreen = g->top->requested.fullscreen; if (g->top->base->initialized) wlr_xdg_toplevel_set_fullscreen(g->top, g->fullscreen); }
  else { g->fullscreen = g->x11->fullscreen; wlr_xwayland_surface_set_fullscreen(g->x11, g->fullscreen); if (g->placed) { struct wlr_box b = g->at; g->asked.width = 0; size_to(g, b); } }
  if (mapped(g)) say(g);
}
static void on_maximize(struct wl_listener* l, void* data) { guest_t* g = wl_container_of(l, g, maximize); (void)data; if (g->top && g->top->base->initialized) wlr_xdg_surface_schedule_configure(g->top->base); }
static void forget(guest_t* g) {
  struct wl_listener* all[] = {&g->map, &g->unmap, &g->commit, &g->destroy, &g->title, &g->app, &g->parent, &g->full, &g->maximize, &g->ping, &g->associate, &g->dissociate, &g->configure, &g->activate, &g->urgent, &g->hints};
  for (size_t i = 0; i < sizeof all / sizeof *all; i++) unlisten(all[i]);
}
static void on_destroy(struct wl_listener* l, void* data) {
  guest_t *g = wl_container_of(l, g, destroy), *d, *next; (void)data;
  gone(g); forget(g); wl_list_remove(&g->link);
  wl_list_for_each_safe(d, next, &guests, link) if (d->owner == g) { d->owner = g->owner; if (!g->owner) { d->owner = g; adopt(d, 0); } }
  if (g->top) g->top->base->data = 0; else g->x11->data = 0;
  wlr_scene_node_destroy(&g->tree->node); if (g->pops) wlr_scene_node_destroy(&g->pops->node);
  free(g); glass_frame();
}
static guest_t* guest_new(void) {
  guest_t* g = calloc(1, sizeof *g); if (!g) return 0;
  g->tree = wlr_scene_tree_create(layer_guests); g->pops = wlr_scene_tree_create(layer_popups);
  g->tree->node.data = g->pops->node.data = g;
  wlr_scene_node_set_enabled(&g->tree->node, false); wlr_scene_node_set_enabled(&g->pops->node, false);
  wl_list_insert(guests.prev, &g->link);
  return g;
}

static void new_toplevel(struct wl_listener* l, void* data) {
  struct wlr_xdg_toplevel* top = data; struct wl_client* client = wl_resource_get_client(top->resource); (void)l;
  size_t all = 0, his = 0; guest_t* g;
  wl_list_for_each(g, &guests, link) { all++; his += g->top && wl_resource_get_client(g->top->resource) == client; }
  if (his >= MOST_EACH || all >= MOST) { event("a guest opens too many windows and is sent away", 0); wl_client_post_no_memory(client); return; }
  if (!(g = guest_new())) return;
  g->top = top; top->base->data = g;
  g->content = wlr_scene_xdg_surface_create(g->tree, top->base);
  struct wlr_surface* s = top->base->surface;
  listen_one(&s->events.map, &g->map, on_map); listen_one(&s->events.unmap, &g->unmap, on_unmap); listen_one(&s->events.commit, &g->commit, on_commit);
  listen_one(&top->events.destroy, &g->destroy, on_destroy); listen_one(&top->events.set_title, &g->title, on_title); listen_one(&top->events.set_app_id, &g->app, on_app);
  listen_one(&top->events.set_parent, &g->parent, on_parent); listen_one(&top->events.request_fullscreen, &g->full, on_full); listen_one(&top->events.request_maximize, &g->maximize, on_maximize);
  listen_one(&top->base->events.ping_timeout, &g->ping, no_answer);
}

/* Popups of Wayland programs */

static void unconstrain(popup_t* p) {
  struct wlr_scene_tree* tree = p->popup->base->data;
  guest_t* g = guest_of_node(&tree->node); if (!g) return;
  struct wlr_box all = whole();
  all.x -= g->at.x; all.y -= g->at.y;
  if (g->content) { all.x -= g->content->node.x; all.y -= g->content->node.y; }
  wlr_xdg_popup_unconstrain_from_box(p->popup, &all);
}
static void popup_commit(struct wl_listener* l, void* data) { popup_t* p = wl_container_of(l, p, commit); (void)data; if (p->popup->base->initial_commit) unconstrain(p); }
static void popup_again(struct wl_listener* l, void* data) { popup_t* p = wl_container_of(l, p, reposition); (void)data; if (p->popup->base->initialized) unconstrain(p); }
static void popup_destroy(struct wl_listener* l, void* data) {
  popup_t* p = wl_container_of(l, p, destroy); (void)data;
  unlisten(&p->commit); unlisten(&p->destroy); unlisten(&p->reposition); popups--; free(p); seat_look(0);
}
static void new_popup(struct wl_listener* l, void* data) {
  struct wlr_xdg_popup* popup = data; (void)l;
  struct wlr_xdg_surface* over = popup->parent ? wlr_xdg_surface_try_from_wlr_surface(popup->parent) : 0;
  struct wlr_scene_tree* tree = 0;
  if (over && over->role == WLR_XDG_SURFACE_ROLE_POPUP) tree = over->data;
  if (over && over->role == WLR_XDG_SURFACE_ROLE_TOPLEVEL && over->data) tree = ((guest_t*)over->data)->pops;
  if (!tree) { wlr_xdg_popup_destroy(popup); return; }
  if (popups >= MOST_POPUPS) { wl_client_post_no_memory(wl_resource_get_client(popup->resource)); return; }
  popup_t* p = calloc(1, sizeof *p); if (!p) return;
  p->popup = popup; popups++; popup->base->data = wlr_scene_xdg_surface_create(tree, popup->base);
  listen_one(&popup->base->surface->events.commit, &p->commit, popup_commit);
  listen_one(&popup->events.reposition, &p->reposition, popup_again); listen_one(&popup->events.destroy, &p->destroy, popup_destroy);
}

/* X11 programs */

static void x11_new(struct wlr_xwayland_surface* x);
static void on_associate(struct wl_listener* l, void* data) {
  guest_t* g = wl_container_of(l, g, associate); struct wlr_surface* s = g->x11->surface; (void)data;
  listen_one(&s->events.map, &g->map, on_map); listen_one(&s->events.unmap, &g->unmap, on_unmap); listen_one(&s->events.commit, &g->commit, on_commit);
}
static void on_dissociate(struct wl_listener* l, void* data) { guest_t* g = wl_container_of(l, g, dissociate); (void)data; unlisten(&g->map); unlisten(&g->unmap); unlisten(&g->commit); }
static void on_configure(struct wl_listener* l, void* data) {
  guest_t* g = wl_container_of(l, g, configure); struct wlr_xwayland_surface_configure_event* e = data;
  /* Before it has a place it may have any size: that is the one it wants. After that it is told again. */
  if (!mapped(g) || (!g->placed && !g->owner)) { wlr_xwayland_surface_configure(g->x11, e->x, e->y, e->width, e->height); return; }
  if (g->owner) { wlr_xwayland_surface_configure(g->x11, (int16_t)g->at.x, (int16_t)g->at.y, e->width, e->height); return; }
  g->asked.width = 0; size_to(g, g->at);
}
static void on_activate(struct wl_listener* l, void* data) { guest_t* g = wl_container_of(l, g, activate); (void)data; if (mapped(g)) guest_attention(g); }
static void on_urgent(struct wl_listener* l, void* data) { guest_t* g = wl_container_of(l, g, urgent); (void)data; if (mapped(g)) guest_attention(g); }
static void on_hints(struct wl_listener* l, void* data) { guest_t* g = wl_container_of(l, g, hints); (void)data; if (mapped(g) && g->x11->hints && xcb_icccm_wm_hints_get_urgency(g->x11->hints)) guest_attention(g); }

static void loose_place(loose_t* o) {
  if (!o->tree) return;
  wlr_scene_node_set_position(&o->tree->node, o->x11->x, o->x11->y);
}
static void loose_map(struct wl_listener* l, void* data) {
  loose_t* o = wl_container_of(l, o, map); (void)data;
  o->tree = wlr_scene_subsurface_tree_create(layer_popups, o->x11->surface); loose_place(o);
  if (wlr_xwayland_surface_override_redirect_wants_focus(o->x11) && guest_keys() && wlr_xwayland_surface_try_from_wlr_surface(guest_keys())) seat_focus_keys(o->x11->surface);
}
static void loose_unmap(struct wl_listener* l, void* data) {
  loose_t* o = wl_container_of(l, o, unmap); (void)data;
  if (o->tree) wlr_scene_node_destroy(&o->tree->node);
  o->tree = 0; refocus(); seat_look(0);
}
static void loose_associate(struct wl_listener* l, void* data) { loose_t* o = wl_container_of(l, o, associate); (void)data; listen_one(&o->x11->surface->events.map, &o->map, loose_map); listen_one(&o->x11->surface->events.unmap, &o->unmap, loose_unmap); }
static void loose_dissociate(struct wl_listener* l, void* data) { loose_t* o = wl_container_of(l, o, dissociate); (void)data; unlisten(&o->map); unlisten(&o->unmap); }
static void loose_geometry(struct wl_listener* l, void* data) { loose_t* o = wl_container_of(l, o, geometry); (void)data; loose_place(o); }
static void loose_configure(struct wl_listener* l, void* data) { loose_t* o = wl_container_of(l, o, configure); struct wlr_xwayland_surface_configure_event* e = data; wlr_xwayland_surface_configure(o->x11, e->x, e->y, e->width, e->height); }
static void loose_end(loose_t* o) {
  struct wl_listener* all[] = {&o->map, &o->unmap, &o->destroy, &o->associate, &o->dissociate, &o->geometry, &o->configure, &o->change};
  for (size_t i = 0; i < 8; i++) unlisten(all[i]);
  if (o->tree) wlr_scene_node_destroy(&o->tree->node);
  free(o);
}
static void loose_destroy(struct wl_listener* l, void* data) { loose_t* o = wl_container_of(l, o, destroy); (void)data; loose_end(o); }
/* A window may turn into a menu and back. */
static void loose_change(struct wl_listener* l, void* data) { loose_t* o = wl_container_of(l, o, change); struct wlr_xwayland_surface* x = o->x11; (void)data; if (!x->override_redirect) { loose_end(o); x11_new(x); } }

static void x11_new(struct wlr_xwayland_surface* x) {
  if (x->override_redirect) {
    loose_t* o = calloc(1, sizeof *o); if (!o) return;
    o->x11 = x; x->data = 0;
    listen_one(&x->events.associate, &o->associate, loose_associate); listen_one(&x->events.dissociate, &o->dissociate, loose_dissociate);
    listen_one(&x->events.destroy, &o->destroy, loose_destroy); listen_one(&x->events.set_geometry, &o->geometry, loose_geometry);
    listen_one(&x->events.request_configure, &o->configure, loose_configure); listen_one(&x->events.set_override_redirect, &o->change, loose_change);
    if (x->surface) { loose_associate(&o->associate, 0); if (x->surface->mapped) loose_map(&o->map, 0); }
    return;
  }
  if (wl_list_length(&guests) >= MOST) { event("too many windows, one is left out", 0); return; }
  guest_t* g = guest_new(); if (!g) return;
  g->x11 = x; x->data = g;
  listen_one(&x->events.associate, &g->associate, on_associate); listen_one(&x->events.dissociate, &g->dissociate, on_dissociate);
  listen_one(&x->events.destroy, &g->destroy, on_destroy); listen_one(&x->events.request_configure, &g->configure, on_configure);
  listen_one(&x->events.set_title, &g->title, on_title); listen_one(&x->events.set_class, &g->app, on_app); listen_one(&x->events.set_parent, &g->parent, on_parent);
  listen_one(&x->events.request_fullscreen, &g->full, on_full); listen_one(&x->events.request_activate, &g->activate, on_activate);
  listen_one(&x->events.request_demands_attention, &g->urgent, on_urgent); listen_one(&x->events.set_hints, &g->hints, on_hints); listen_one(&x->events.ping_timeout, &g->ping, no_answer);
  if (x->surface) { on_associate(&g->associate, 0); if (x->surface->mapped) on_map(&g->map, 0); }
}
static void new_x11(struct wl_listener* l, void* data) { (void)l; x11_new(data); }
static void x11_ready(struct wl_listener* l, void* data) {
  xcb_connection_t* c = wlr_xwayland_get_xwm_connection(xwayland); struct wlr_box all = whole(); (void)l; (void)data;
  wlr_xwayland_set_seat(xwayland, seat); wlr_xwayland_set_workareas(xwayland, &all, 1);
  xcb_intern_atom_reply_t* r = xcb_intern_atom_reply(c, xcb_intern_atom(c, 0, 12, "_NET_WM_PING"), 0);
  if (r) ping_atom = r->atom;
  free(r);
}
const char* x11_display(void) { return xwayland ? xwayland->display_name : 0; }

/* The rest of what windows may ask */

typedef struct { struct wlr_xdg_toplevel_decoration_v1* d; struct wl_listener mode, destroy, commit; } frame_t;
static void frame_set(frame_t* f) { if (f->d->toplevel->base->initialized) wlr_xdg_toplevel_decoration_v1_set_mode(f->d, WLR_XDG_TOPLEVEL_DECORATION_V1_MODE_SERVER_SIDE); }
static void frame_mode(struct wl_listener* l, void* data) { frame_t* f = wl_container_of(l, f, mode); (void)data; frame_set(f); }
static void frame_commit(struct wl_listener* l, void* data) { frame_t* f = wl_container_of(l, f, commit); (void)data; if (f->d->toplevel->base->initial_commit) frame_set(f); }
static void frame_destroy(struct wl_listener* l, void* data) { frame_t* f = wl_container_of(l, f, destroy); (void)data; unlisten(&f->mode); unlisten(&f->destroy); unlisten(&f->commit); free(f); }
static void new_frame(struct wl_listener* l, void* data) {
  frame_t* f = calloc(1, sizeof *f); (void)l; if (!f) return;
  f->d = data;
  listen_one(&f->d->events.request_mode, &f->mode, frame_mode); listen_one(&f->d->events.destroy, &f->destroy, frame_destroy);
  listen_one(&f->d->toplevel->base->surface->events.commit, &f->commit, frame_commit); frame_set(f);
}
static guest_t* guest_of_surface(struct wlr_surface* s) {
  s = wlr_surface_get_root_surface(s);
  struct wlr_xdg_surface* x = wlr_xdg_surface_try_from_wlr_surface(s);
  if (x && x->role == WLR_XDG_SURFACE_ROLE_TOPLEVEL) return x->data;
  if (x && x->role == WLR_XDG_SURFACE_ROLE_POPUP && x->data) return guest_of_node(&((struct wlr_scene_tree*)x->data)->node);
  struct wlr_xwayland_surface* o = wlr_xwayland_surface_try_from_wlr_surface(s);
  return o ? o->data : 0;
}
/* A window can't take the focus. It can say that it would like to have it. */
static void wants_front(struct wl_listener* l, void* data) { const struct wlr_xdg_activation_v1_request_activate_event* e = data; (void)l; guest_t* g = guest_of_surface(e->surface); if (g && mapped(g)) guest_attention(g); }
bool guest_watching(void) {
  struct wlr_idle_inhibitor_v1* i;
  wl_list_for_each(i, &awake->inhibitors, link) { guest_t* g = guest_of_surface(i->surface); if (g && root_of(g)->shown) return true; }
  return false;
}

void guests_setup(bool x11) {
  wl_list_init(&guests);
  shell = wlr_xdg_shell_create(display, 6); shell->ping_timeout = 5000;
  listen_to(&shell->events.new_toplevel, new_toplevel); listen_to(&shell->events.new_popup, new_popup);
  listen_to(&wlr_xdg_decoration_manager_v1_create(display)->events.new_toplevel_decoration, new_frame);
  wlr_server_decoration_manager_set_default_mode(wlr_server_decoration_manager_create(display), WLR_SERVER_DECORATION_MANAGER_MODE_SERVER);
  listen_to(&wlr_xdg_activation_v1_create(display)->events.request_activate, wants_front);
  awake = wlr_idle_inhibit_v1_create(display); wlr_xdg_wm_dialog_v1_create(display, 1);
  xwayland = x11 ? wlr_xwayland_create(display, compositor, true) : 0;
  if (xwayland) { listen_to(&xwayland->events.new_surface, new_x11); listen_to(&xwayland->events.ready, x11_ready); }
  else if (x11) event("no Xwayland here, so no old X11 programs", 0);
}
void guests_finish(void) {
  if (!xwayland) return;
  /* Its listeners go first, but they are in the common list: this process is about to end, and the
     X server ends when its connection does. */
  if (xwayland->server && xwayland->server->pid > 0) kill(xwayland->server->pid, SIGTERM);
}
