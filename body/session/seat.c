/* Keys, pointer and touch. Each goes to one of two: the guest in focus, or the kernel. Super
   always means the kernel. */
#include "session.h"
#include <errno.h>
#include <fcntl.h>
#include <linux/input-event-codes.h>
#include <math.h>
#include <poll.h>
#include <unistd.h>
#include <wlr/backend/multi.h>
#include <wlr/backend/session.h>
#include <wlr/interfaces/wlr_keyboard.h>
#include <wlr/types/wlr_cursor.h>
#include <wlr/types/wlr_cursor_shape_v1.h>
#include <wlr/types/wlr_data_device.h>
#include <wlr/types/wlr_input_device.h>
#include <wlr/types/wlr_output_layout.h>
#include <wlr/types/wlr_pointer.h>
#include <wlr/types/wlr_primary_selection.h>
#include <wlr/types/wlr_primary_selection_v1.h>
#include <wlr/types/wlr_subcompositor.h>
#include <wlr/types/wlr_touch.h>
#include <wlr/types/wlr_xcursor_manager.h>
#include <xkbcommon/xkbcommon-compose.h>
#include <xkbcommon/xkbcommon.h>

struct wlr_seat* seat; uint64_t last_input;
static struct wlr_cursor* cursor; static struct wlr_xcursor_manager* shapes;
static struct xkb_context* xkb; static struct xkb_compose_state* compose; static bool alt_super;
typedef struct { struct wlr_keyboard* k; struct wl_listener key, modifiers, destroy; } keyboard_t;
static struct wlr_keyboard* real_keyboard; /* the last one a person touched */
static uint32_t keyboards, pointers, touches;

/* Keys */

static uint32_t super_bit(void) { return WLR_MODIFIER_LOGO | (alt_super ? WLR_MODIFIER_ALT : 0); }
/* A guest is never shown that Super is down. */
static struct wlr_keyboard_modifiers for_guests(struct wlr_keyboard* k) {
  struct wlr_keyboard_modifiers m = k ? k->modifiers : (struct wlr_keyboard_modifiers){0};
  for (uint32_t i = 0; k && i < WLR_MODIFIER_COUNT; i++) if (super_bit() & 1u << i && k->mod_indexes[i] != XKB_MOD_INVALID) m.depressed &= ~(1u << k->mod_indexes[i]);
  return m;
}
static uint32_t given[32], given_count; /* keys a guest saw going down: it must see them come up */
void seat_focus_keys(struct wlr_surface* to) {
  if (to == seat->keyboard_state.focused_surface) return;
  given_count = 0;
  if (!to) { wlr_seat_keyboard_notify_clear_focus(seat); return; }
  struct wlr_keyboard_modifiers m = for_guests(real_keyboard);
  wlr_seat_keyboard_notify_enter(seat, to, 0, 0, &m);
}

static uint32_t code_of(xkb_keysym_t s) {
  switch (s) {
    case XKB_KEY_Return: case XKB_KEY_KP_Enter: case XKB_KEY_ISO_Enter: return 13; case XKB_KEY_Escape: return 27; case XKB_KEY_BackSpace: return 8;
    case XKB_KEY_Tab: case XKB_KEY_ISO_Left_Tab: case XKB_KEY_KP_Tab: return 9;
    case XKB_KEY_Up: case XKB_KEY_KP_Up: return K_UP; case XKB_KEY_Down: case XKB_KEY_KP_Down: return K_DOWN;
    case XKB_KEY_Left: case XKB_KEY_KP_Left: return K_LEFT; case XKB_KEY_Right: case XKB_KEY_KP_Right: return K_RIGHT;
    case XKB_KEY_Home: case XKB_KEY_KP_Home: return K_HOME; case XKB_KEY_End: case XKB_KEY_KP_End: return K_END;
    case XKB_KEY_Prior: case XKB_KEY_KP_Prior: return K_PGUP; case XKB_KEY_Next: case XKB_KEY_KP_Next: return K_PGDN;
    case XKB_KEY_Delete: case XKB_KEY_KP_Delete: return K_DELETE;
  }
  return s >= XKB_KEY_F1 && s <= XKB_KEY_F12 ? K_F0 + 1 + s - XKB_KEY_F1 : 0;
}
/* The letter on a key without its modifiers. On a Greek or Russian keyboard a shortcut means the
   Latin letter of the layout beside it. */
static uint32_t plain_of(struct wlr_keyboard* k, uint32_t key) {
  xkb_layout_index_t now = xkb_state_key_get_layout(k->xkb_state, key), all = xkb_keymap_num_layouts_for_key(k->keymap, key); uint32_t own = 0;
  for (xkb_layout_index_t i = 0; i <= all; i++) {
    const xkb_keysym_t* s; xkb_layout_index_t at = i ? i - 1 : now;
    if (xkb_keymap_key_get_syms_by_level(k->keymap, key, at, 0, &s) != 1) continue;
    uint32_t c = code_of(s[0]) ? code_of(s[0]) : xkb_keysym_to_utf32(s[0]);
    if ((c >= 32 && c < 127) || c > 0xFFFF || (c && c < 32)) return c;
    if (!own) own = c;
  }
  return own;
}

static struct wl_event_source* repeater; static uint32_t repeat_code, repeat_mods, repeat_key;
static bool to_kernel(uint32_t code, uint32_t mods) { hurry = true; return ok(kernel_key(&K, code, mods)); }
static int repeat(void* data) { (void)data; if (repeat_code && to_kernel(repeat_code, repeat_mods)) wl_event_source_timer_update(repeater, 40); return 0; }
static void repeat_stop(void) { repeat_code = 0; wl_event_source_timer_update(repeater, 0); }

/* The clipboard reaches Heme only here, when the person pastes. As text it is only ever text: no
   Esc, no Ctrl, and a last line end doesn't press Enter. */
static int paste_fd = -1; static struct wl_event_source* paste_event; static char* paste_text; static size_t paste_len; static uint64_t paste_until;
enum { PASTE = 1 << 16 };
static void paste_end(void) { if (paste_event) wl_event_source_remove(paste_event); paste_event = 0; if (paste_fd >= 0) close(paste_fd); paste_fd = -1; free(paste_text); paste_text = 0; paste_len = 0; }
static void paste_give(void) {
  char* s = paste_text; size_t n = paste_len, i = 0; paste_text = 0; paste_end();
  while (n && (s[n - 1] == '\n' || s[n - 1] == '\r')) n--;
  while (i < n) {
    uint32_t c = (uint8_t)s[i++]; int more = c < 0xC0 ? 0 : c < 0xE0 ? 1 : c < 0xF0 ? 2 : 3;
    if (more) { c &= 0x3Fu >> more; while (more-- && i < n && (s[i] & 0xC0) == 0x80) c = c << 6 | ((uint8_t)s[i++] & 63); }
    if (c == '\r') { if (i < n && s[i] == '\n') continue; c = '\n'; }
    if (c == '\t') c = ' ';
    if (c == '\n') c = 13; else if (c < 32 || c == 127) continue;
    if (!to_kernel(typed(c), 0)) break;
  }
  free(s);
}
static int paste_more(int fd, uint32_t mask, void* data) {
  (void)mask; (void)data;
  for (;;) {
    ssize_t r = paste_len < PASTE ? read(fd, paste_text + paste_len, PASTE - paste_len) : 0;
    if (r > 0) { paste_len += (size_t)r; continue; }
    if (r < 0 && (errno == EAGAIN || errno == EINTR)) return 0;
    paste_give(); return 0;
  }
}
static void paste(bool primary) {
  static const char* const kinds[] = {"text/plain;charset=utf-8", "UTF8_STRING", "text/plain", "STRING"};
  struct wl_array* types = primary ? (seat->primary_selection_source ? &seat->primary_selection_source->mime_types : 0) : seat->selection_source ? &seat->selection_source->mime_types : 0;
  const char* kind = 0; char** t; int p[2];
  if (paste_fd >= 0 || !types) return;
  for (size_t i = 0; i < 4 && !kind; i++) wl_array_for_each(t, types) if (same(*t, kinds[i])) { kind = kinds[i]; break; }
  if (!kind || !(paste_text = malloc(PASTE)) || pipe2(p, O_CLOEXEC | O_NONBLOCK)) { free(paste_text); paste_text = 0; return; }
  fcntl(p[1], F_SETFL, 0); /* the guest that writes expects an ordinary pipe */
  if (primary) wlr_primary_selection_source_send(seat->primary_selection_source, kind, p[1]); else wlr_data_source_send(seat->selection_source, kind, p[1]);
  paste_fd = p[0]; paste_len = 0; paste_until = clock_ms(CLOCK_MONOTONIC) + 2000;
  paste_event = wl_event_loop_add_fd(loop, paste_fd, WL_EVENT_READABLE, paste_more, 0);
}

static uint64_t super_at; static bool super_alone; static uint32_t talk_key; /* held down to talk, or 0 */
static void touched(void) { last_input = clock_ms(CLOCK_MONOTONIC); woke(); }
static void on_key(struct wl_listener* l, void* data) {
  keyboard_t* kb = wl_container_of(l, kb, key); struct wlr_keyboard* k = kb->k; const struct wlr_keyboard_key_event* e = data;
  uint32_t mods = wlr_keyboard_get_modifiers(k), key = e->keycode + 8; bool down = e->state == WL_KEYBOARD_KEY_STATE_PRESSED;
  xkb_keysym_t sym = xkb_state_key_get_one_sym(k->xkb_state, key);
  bool is_super = sym == XKB_KEY_Super_L || sym == XKB_KEY_Super_R || (alt_super && (sym == XKB_KEY_Alt_L || sym == XKB_KEY_Meta_L));
  touched(); real_keyboard = k;
  if (is_super) {
    if (down) { super_at = last_input; super_alone = true; }
    else if (super_alone && last_input - super_at < 400) { super_alone = false; to_kernel(' ', M_SUPER); }
    return;
  }
  if (down) super_alone = false;
  if (down && mods & WLR_MODIFIER_CTRL && mods & WLR_MODIFIER_ALT) {
    if (sym == XKB_KEY_BackSpace || sym == XKB_KEY_Terminate_Server) { stop("Ctrl+Alt+Backspace"); return; }
  }
  if (sym >= XKB_KEY_XF86Switch_VT_1 && sym <= XKB_KEY_XF86Switch_VT_12) {
    if (down) session_console(sym - XKB_KEY_XF86Switch_VT_1 + 1); return;
  }
  if (!down) {
    if (talk_key && e->keycode == talk_key) { talk_key = 0; to_kernel(K_TALKED, 0); return; }
    for (uint32_t i = 0; i < given_count; i++) if (given[i] == e->keycode) { given[i] = given[--given_count]; wlr_seat_set_keyboard(seat, k); wlr_seat_keyboard_notify_key(seat, e->time_msec, e->keycode, e->state); return; }
    if (e->keycode == repeat_key) repeat_stop();
    return;
  }
  if (!(mods & super_bit()) && guest_keys()) {
    if (given_count < 32) given[given_count++] = e->keycode;
    wlr_seat_set_keyboard(seat, k); wlr_seat_keyboard_notify_key(seat, e->time_msec, e->keycode, e->state);
    return;
  }
  uint32_t m = (mods & WLR_MODIFIER_SHIFT ? M_SHIFT : 0) | (mods & WLR_MODIFIER_CTRL ? M_CTRL : 0) | (mods & WLR_MODIFIER_ALT && !alt_super ? M_ALT : 0) | (mods & super_bit() ? M_SUPER : 0);
  uint32_t code = code_of(sym);
  if (!code && m & (M_CTRL | M_ALT | M_SUPER)) code = plain_of(k, key);
  else if (!code) {
    /* Dead keys and the Compose key. */
    enum xkb_compose_status at = XKB_COMPOSE_NOTHING;
    if (compose && xkb_compose_state_feed(compose, sym) == XKB_COMPOSE_FEED_ACCEPTED) at = xkb_compose_state_get_status(compose);
    if (at == XKB_COMPOSE_COMPOSING) return;
    if (at == XKB_COMPOSE_COMPOSED) sym = xkb_compose_state_get_one_sym(compose);
    if (at == XKB_COMPOSE_COMPOSED || at == XKB_COMPOSE_CANCELLED) xkb_compose_state_reset(compose);
    if (at == XKB_COMPOSE_CANCELLED) return;
    code = typed(xkb_keysym_to_utf32(sym)); if (code < 32 || code == 127) code = 0;
    m = 0;
  }
  if (!code) return;
  if (code == K_F0 + 9 && helper_known(H_MIC)) { talk_key = e->keycode; repeat_stop(); to_kernel(code, m); return; } /* the talk button: down and up, and never again by itself */
  if ((m == M_CTRL && code == 'v') || (m == M_SHIFT && sym == XKB_KEY_Insert)) { paste(false); return; }
  repeat_code = code; repeat_mods = m; repeat_key = e->keycode; wl_event_source_timer_update(repeater, 400);
  to_kernel(code, m);
}
static void on_modifiers(struct wl_listener* l, void* data) {
  keyboard_t* kb = wl_container_of(l, kb, modifiers); struct wlr_keyboard_modifiers m = for_guests(kb->k); (void)data;
  real_keyboard = kb->k; wlr_seat_set_keyboard(seat, kb->k); wlr_seat_keyboard_notify_modifiers(seat, &m);
}
static void abilities(void) { wlr_seat_set_capabilities(seat, (keyboards ? WL_SEAT_CAPABILITY_KEYBOARD : 0) | WL_SEAT_CAPABILITY_POINTER | (touches ? WL_SEAT_CAPABILITY_TOUCH : 0)); }
static void keyboard_gone(struct wl_listener* l, void* data) {
  keyboard_t* kb = wl_container_of(l, kb, destroy); (void)data;
  if (real_keyboard == kb->k) { real_keyboard = 0; repeat_stop(); }
  unlisten(&kb->key); unlisten(&kb->modifiers); unlisten(&kb->destroy); free(kb); keyboards--; abilities();
}
static struct xkb_keymap* keymap(void) {
  struct xkb_keymap* map = xkb_keymap_new_from_names(xkb, 0, XKB_KEYMAP_COMPILE_NO_FLAGS); /* reads XKB_DEFAULT_LAYOUT and its sisters */
  if (map) return map;
  event("the keyboard settings make no sense, so this is a US keyboard", 0);
  return xkb_keymap_new_from_names(xkb, &(struct xkb_rule_names){.rules = "evdev", .model = "pc105", .layout = "us", .variant = "", .options = ""}, XKB_KEYMAP_COMPILE_NO_FLAGS);
}

/* Pointer */

static bool pressing; static uint32_t press_x, press_y; static struct wlr_surface* held_by; static double held_dx, held_dy; static uint32_t buttons;
static const char* shape;
static void set_shape(const char* name) { if (shape && same(shape, name)) return; shape = name; wlr_cursor_set_xcursor(cursor, shapes, name); }
static struct wlr_surface* under(double x, double y, double* sx, double* sy, guest_t** g) {
  struct wlr_scene_node* n = wlr_scene_node_at(&scene->tree.node, x, y, sx, sy); *g = 0;
  if (!n || n->type != WLR_SCENE_NODE_BUFFER) return 0;
  struct wlr_scene_surface* s = wlr_scene_surface_try_from_buffer(wlr_scene_buffer_from_node(n));
  if (!s) return 0;
  *g = guest_of_node(n); return s->surface;
}
static void moved(uint32_t time) {
  double sx, sy; guest_t* g;
  if (seat->drag && seat->drag->icon) wlr_scene_node_set_position(&layer_drag->node, (int)cursor->x, (int)cursor->y);
  if (pressing) {
    uint32_t x, y; glass_cell(cursor->x, cursor->y, &x, &y);
    if (x != press_x || y != press_y) { press_x = x; press_y = y; hurry = true; ok(kernel_pointer(&K, 1, x, y)); }
    return;
  }
  /* While a button is down the window it went down in keeps the pointer, also outside of it. */
  if (held_by && buttons && !seat->drag) { wlr_seat_pointer_notify_motion(seat, time, cursor->x - held_dx, cursor->y - held_dy); return; }
  struct wlr_surface* s = under(cursor->x, cursor->y, &sx, &sy, &g);
  if (!s) { set_shape("default"); wlr_seat_pointer_notify_clear_focus(seat); return; }
  wlr_seat_pointer_notify_enter(seat, s, sx, sy); wlr_seat_pointer_notify_motion(seat, time, sx, sy);
}
void seat_look(uint32_t time) { if (cursor && !pressing && !buttons) moved(time ? time : (uint32_t)clock_ms(CLOCK_MONOTONIC)); }
static void on_move(struct wl_listener* l, void* data) { struct wlr_pointer_motion_event* e = data; (void)l; touched(); wlr_cursor_move(cursor, &e->pointer->base, e->delta_x, e->delta_y); moved(e->time_msec); }
static void on_move_to(struct wl_listener* l, void* data) { struct wlr_pointer_motion_absolute_event* e = data; (void)l; touched(); wlr_cursor_warp_absolute(cursor, &e->pointer->base, e->x, e->y); moved(e->time_msec); }
static bool super_down(void) { return real_keyboard && wlr_keyboard_get_modifiers(real_keyboard) & super_bit(); }
/* A touch on a window that isn't in focus: the kernel is told as if its cell was tapped, and
   answers with the focus. */
static void ask_focus(guest_t* g, double x, double y) {
  uint32_t cx, cy;
  if (!g || !guest_id(g) || g == guest_focused() || guest_id(g) == (guest_focused() ? guest_id(guest_focused()) : 0)) return;
  if (!glass_cell(x, y, &cx, &cy)) return;
  hurry = true; if (ok(kernel_pointer(&K, 0, cx, cy))) ok(kernel_pointer(&K, 2, cx, cy));
}
static void on_button(struct wl_listener* l, void* data) {
  struct wlr_pointer_button_event* e = data; double sx, sy; guest_t* g; (void)l;
  touched(); super_alone = false;
  if (e->state == WL_POINTER_BUTTON_STATE_RELEASED) {
    if (pressing && e->button == BTN_LEFT) { pressing = false; uint32_t x, y; glass_cell(cursor->x, cursor->y, &x, &y); hurry = true; ok(kernel_pointer(&K, 2, x, y)); seat_look(e->time_msec); return; }
    wlr_seat_pointer_notify_button(seat, e->time_msec, e->button, e->state);
    if (buttons && !--buttons) { held_by = 0; seat_look(e->time_msec); }
    return;
  }
  struct wlr_surface* s = under(cursor->x, cursor->y, &sx, &sy, &g);
  if (!s || super_down()) {
    if (wlr_seat_pointer_has_grab(seat)) { wlr_seat_pointer_notify_clear_focus(seat); wlr_seat_pointer_notify_button(seat, e->time_msec, e->button, e->state); } /* closes an open menu */
    uint32_t x, y; if (buttons || !glass_cell(cursor->x, cursor->y, &x, &y)) return;
    if (e->button == BTN_MIDDLE && !guest_keys()) paste(true);
    if (e->button == BTN_RIGHT) { pressing = false; hurry = true; ok(kernel_pointer(&K, 4, x, y)); return; } /* the menu */
    if (e->button != BTN_LEFT) return;
    pressing = true; press_x = x; press_y = y; hurry = true; ok(kernel_pointer(&K, 0, x, y));
    return;
  }
  ask_focus(g, cursor->x, cursor->y);
  if (!buttons++) { held_by = s; held_dx = cursor->x - sx; held_dy = cursor->y - sy; }
  wlr_seat_pointer_notify_enter(seat, s, sx, sy);
  wlr_seat_pointer_notify_button(seat, e->time_msec, e->button, e->state);
}
static void on_axis(struct wl_listener* l, void* data) {
  struct wlr_pointer_axis_event* e = data; double sx, sy; guest_t* g; static double turned; (void)l;
  touched();
  if (under(cursor->x, cursor->y, &sx, &sy, &g) && !super_down()) { wlr_seat_pointer_notify_axis(seat, e->time_msec, e->orientation, e->delta, e->delta_discrete, e->source, e->relative_direction); return; }
  if (e->orientation != WL_POINTER_AXIS_VERTICAL_SCROLL) return;
  if (turned * e->delta < 0) turned = 0;
  for (turned += e->delta; fabs(turned) >= 15; turned -= turned > 0 ? 15 : -15) if (!to_kernel(turned > 0 ? K_PGDN : K_PGUP, 0)) break;
}
static void on_frame(struct wl_listener* l, void* data) { (void)l; (void)data; wlr_seat_pointer_notify_frame(seat); }

/* Touch: one finger drives the kernel, all of them a guest. */
static int32_t finger = -1; static double finger_x, finger_y;
static void where(struct wlr_touch* t, double x, double y, double* lx, double* ly) { wlr_cursor_absolute_to_layout_coords(cursor, &t->base, x, y, lx, ly); }
static void on_touch(struct wl_listener* l, void* data) {
  struct wlr_touch_down_event* e = data; double x, y, sx, sy; guest_t* g; uint32_t cx, cy; (void)l;
  touched(); where(e->touch, e->x, e->y, &x, &y);
  struct wlr_surface* s = under(x, y, &sx, &sy, &g);
  if (s && wlr_surface_accepts_touch(s, seat)) { ask_focus(g, x, y); wlr_seat_touch_notify_down(seat, s, e->time_msec, e->touch_id, sx, sy); return; }
  if (finger >= 0) return;
  if (s) { /* a program that knows only the mouse */
    ask_focus(g, x, y); wlr_cursor_warp_closest(cursor, 0, x, y); wlr_seat_pointer_notify_enter(seat, s, sx, sy);
    wlr_seat_pointer_notify_button(seat, e->time_msec, BTN_LEFT, WL_POINTER_BUTTON_STATE_PRESSED); wlr_seat_pointer_notify_frame(seat);
    wlr_seat_pointer_notify_button(seat, e->time_msec, BTN_LEFT, WL_POINTER_BUTTON_STATE_RELEASED); wlr_seat_pointer_notify_frame(seat);
    return;
  }
  if (!glass_cell(x, y, &cx, &cy)) return;
  finger = e->touch_id; finger_x = x; finger_y = y; press_x = cx; press_y = cy; hurry = true; ok(kernel_pointer(&K, 0, cx, cy));
}
static void on_touch_move(struct wl_listener* l, void* data) {
  struct wlr_touch_motion_event* e = data; double x, y, sx, sy; guest_t* g; uint32_t cx, cy; (void)l;
  touched(); where(e->touch, e->x, e->y, &x, &y);
  if (e->touch_id == finger) { finger_x = x; finger_y = y; glass_cell(x, y, &cx, &cy); if (cx != press_x || cy != press_y) { press_x = cx; press_y = cy; hurry = true; ok(kernel_pointer(&K, 1, cx, cy)); } return; }
  struct wlr_touch_point* p = wlr_seat_touch_get_point(seat, e->touch_id); if (!p) return;
  if (under(x, y, &sx, &sy, &g) == p->surface) wlr_seat_touch_notify_motion(seat, e->time_msec, e->touch_id, sx, sy);
}
static void on_touch_up(struct wl_listener* l, void* data) {
  struct wlr_touch_up_event* e = data; uint32_t cx, cy; (void)l;
  if (e->touch_id == finger) { finger = -1; glass_cell(finger_x, finger_y, &cx, &cy); hurry = true; ok(kernel_pointer(&K, 2, cx, cy)); return; }
  if (wlr_seat_touch_get_point(seat, e->touch_id)) wlr_seat_touch_notify_up(seat, e->time_msec, e->touch_id);
}
static void on_touch_cancel(struct wl_listener* l, void* data) {
  struct wlr_touch_cancel_event* e = data; (void)l;
  if (e->touch_id == finger) { finger = -1; return; }
  struct wlr_touch_point* p = wlr_seat_touch_get_point(seat, e->touch_id); if (p && p->client) wlr_seat_touch_notify_cancel(seat, p->client);
}
static void on_touch_frame(struct wl_listener* l, void* data) { (void)l; (void)data; wlr_seat_touch_notify_frame(seat); }

static void new_input(struct wl_listener* l, void* data) {
  struct wlr_input_device* d = data; (void)l;
  if (d->type == WLR_INPUT_DEVICE_KEYBOARD) {
    keyboard_t* kb = calloc(1, sizeof *kb); struct xkb_keymap* map = keymap(); if (!kb) return;
    kb->k = wlr_keyboard_from_input_device(d);
    if (map) wlr_keyboard_set_keymap(kb->k, map); /* no map at all: the keys are dead, but nothing breaks */
    xkb_keymap_unref(map); wlr_keyboard_set_repeat_info(kb->k, 25, 400);
    listen_one(&kb->k->events.key, &kb->key, on_key); listen_one(&kb->k->events.modifiers, &kb->modifiers, on_modifiers); listen_one(&d->events.destroy, &kb->destroy, keyboard_gone);
    keyboards++; if (!real_keyboard) real_keyboard = kb->k;
    wlr_seat_set_keyboard(seat, kb->k);
  }
  else if (d->type == WLR_INPUT_DEVICE_POINTER) { wlr_cursor_attach_input_device(cursor, d); pointers++; }
  else if (d->type == WLR_INPUT_DEVICE_TOUCH) { wlr_cursor_attach_input_device(cursor, d); touches++; if (glass.output) wlr_cursor_map_input_to_output(cursor, d, glass.output); }
  abilities();
}
void seat_attach_outputs(void) { int w, h; if (!glass.output) return; wlr_xcursor_manager_load(shapes, glass.output->scale); wlr_output_effective_resolution(glass.output, &w, &h); wlr_cursor_warp(cursor, 0, w / 2.0, h / 2.0); shape = 0; set_shape("default"); }

/* What guests ask of the seat */

static void wants_shape(struct wl_listener* l, void* data) { struct wlr_seat_pointer_request_set_cursor_event* e = data; (void)l; if (e->seat_client == seat->pointer_state.focused_client) { shape = 0; wlr_cursor_set_surface(cursor, e->surface, e->hotspot_x, e->hotspot_y); } }
static void wants_named(struct wl_listener* l, void* data) { struct wlr_cursor_shape_manager_v1_request_set_shape_event* e = data; (void)l; if (e->device_type == WLR_CURSOR_SHAPE_MANAGER_V1_DEVICE_TYPE_POINTER && e->seat_client == seat->pointer_state.focused_client) { shape = 0; set_shape(wlr_cursor_shape_v1_name(e->shape)); } }
static void wants_copy(struct wl_listener* l, void* data) { struct wlr_seat_request_set_selection_event* e = data; (void)l; wlr_seat_set_selection(seat, e->source, e->serial); }
static void wants_primary(struct wl_listener* l, void* data) { struct wlr_seat_request_set_primary_selection_event* e = data; (void)l; wlr_seat_set_primary_selection(seat, e->source, e->serial); }
static void wants_drag(struct wl_listener* l, void* data) {
  struct wlr_seat_request_start_drag_event* e = data; struct wlr_touch_point* p; (void)l;
  if (wlr_seat_validate_pointer_grab_serial(seat, e->origin, e->serial)) wlr_seat_start_pointer_drag(seat, e->drag, e->serial);
  else if (wlr_seat_validate_touch_grab_serial(seat, e->origin, e->serial, &p)) wlr_seat_start_touch_drag(seat, e->drag, e->serial, p);
  else if (e->drag->source) wlr_data_source_destroy(e->drag->source);
}
static struct wl_listener drag_end;
static void drag_over(struct wl_listener* l, void* data) { (void)data; unlisten(l); held_by = 0; seat_look(0); }
static void drag_on(struct wl_listener* l, void* data) {
  struct wlr_drag* d = data; (void)l;
  if (d->icon) wlr_scene_drag_icon_create(layer_drag, d->icon);
  wlr_scene_node_set_position(&layer_drag->node, (int)cursor->x, (int)cursor->y);
  unlisten(&drag_end); listen_one(&d->events.destroy, &drag_end, drag_over);
}

/* The body's own typing, for hands. It goes to the guest in focus and never to the kernel, so it
   can't answer a question of Heme's. A keyboard is made for the text, with a key for each
   character, because the real one may have no key for some of them. */
static struct wlr_keyboard fake; static bool fake_ready; static const struct wlr_keyboard_impl fake_impl = {.name = "heme-hands"};
static struct { uint32_t* text; size_t len, at; uint32_t job; struct wlr_surface* to; uint32_t map[200]; uint32_t mapped; uint64_t next; } typing;
static bool fake_map(struct xkb_keymap* m) {
  if (!m) return false;
  if (!fake_ready) { wlr_keyboard_init(&fake, &fake_impl, "heme-hands"); fake_ready = true; }
  bool good = wlr_keyboard_set_keymap(&fake, m); xkb_keymap_unref(m); return good;
}
static bool typing_map(void) {
  char* s = 0; size_t n = 0; FILE* f = open_memstream(&s, &n); if (!f) return false;
  typing.mapped = 0;
  for (size_t i = typing.at; i < typing.len; i++) {
    uint32_t c = typing.text[i], k = 0; while (k < typing.mapped && typing.map[k] != c) k++;
    if (k == typing.mapped) { if (k == 200) break; typing.map[typing.mapped++] = c; }
  }
  fprintf(f, "xkb_keymap { xkb_keycodes \"h\" { minimum = 8; maximum = 255;");
  for (uint32_t i = 0; i < typing.mapped; i++) fprintf(f, "<K%u> = %u;", i, i + 9);
  fprintf(f, "}; xkb_types \"h\" { include \"complete\" }; xkb_compatibility \"h\" { include \"complete\" }; xkb_symbols \"h\" {");
  for (uint32_t i = 0; i < typing.mapped; i++) { char name[64]; xkb_keysym_get_name(xkb_utf32_to_keysym(typing.map[i]), name, sizeof name); fprintf(f, "key <K%u> {[%s]};", i, name); }
  fprintf(f, "}; };"); fclose(f);
  bool good = s && fake_map(xkb_keymap_new_from_string(xkb, s, XKB_KEYMAP_FORMAT_TEXT_V1, XKB_KEYMAP_COMPILE_NO_FLAGS));
  free(s); return good;
}
static void hands_off(void) { if (real_keyboard) { struct wlr_keyboard_modifiers m = for_guests(real_keyboard); wlr_seat_set_keyboard(seat, real_keyboard); wlr_seat_keyboard_notify_modifiers(seat, &m); } }
static void typing_end(bool good, const char* say) { uint32_t job = typing.job; free(typing.text); memset(&typing, 0, sizeof typing); hands_off(); if (job) job_answer(job, good, say); }
void seat_type_stop(uint32_t job) { if (typing.text && typing.job == job) { typing.job = 0; typing_end(false, ""); } }
bool seat_type(const char* text, uint32_t job) {
  size_t n = strlen(text); struct wlr_surface* to = guest_keys();
  if (typing.text || !to || !(typing.text = calloc(n + 1, 4))) return false;
  for (const uint8_t* c = (const uint8_t*)text; *c;) {
    int more = *c < 0xC0 ? 0 : *c < 0xE0 ? 1 : *c < 0xF0 ? 2 : 3; uint32_t v = more ? *c & (0x3Fu >> more) : *c; c++;
    while (more-- && (*c & 0xC0) == 0x80) v = v << 6 | (*c++ & 63);
    if (v >= 32 && v != 127) typing.text[typing.len++] = v;
  }
  typing.job = job; typing.to = to;
  if (typing_map()) return true;
  typing.job = 0; typing_end(false, ""); return false;
}
static void typing_pump(uint64_t now) {
  if (!typing.text || now < typing.next) return;
  if (guest_keys() != typing.to) { typing_end(false, "The window changed while typing, so it stopped."); return; }
  wlr_seat_set_keyboard(seat, &fake);
  struct wlr_keyboard_modifiers none = {0}; wlr_seat_keyboard_notify_modifiers(seat, &none);
  for (int i = 0; i < 12 && typing.at < typing.len; i++) {
    uint32_t k = 0; while (k < typing.mapped && typing.map[k] != typing.text[typing.at]) k++;
    if (k == typing.mapped) { if (!typing_map()) { typing_end(false, "This text can't be typed."); return; } typing.next = now + 30; return; }
    wlr_seat_keyboard_notify_key(seat, (uint32_t)now, k + 1, WL_KEYBOARD_KEY_STATE_PRESSED); wlr_seat_keyboard_notify_key(seat, (uint32_t)now, k + 1, WL_KEYBOARD_KEY_STATE_RELEASED);
    typing.at++;
  }
  typing.next = now + 8;
  if (typing.at == typing.len) { char* s = text_of("Typed %zu characters.", typing.len); typing_end(true, s); free(s); }
}

/* Chords such as ctrl+pagedown, by the names the companion program uses. */
const char* seat_chord(const char* keys, bool any) {
  static const struct { const char *name, *also; uint32_t key; } table[] = {
    {"up", "up arrow", KEY_UP}, {"down", "down arrow", KEY_DOWN}, {"left", "left arrow", KEY_LEFT}, {"right", "right arrow", KEY_RIGHT}, {"pageup", "page up", KEY_PAGEUP}, {"pagedown", "page down", KEY_PAGEDOWN},
    {"home", "", KEY_HOME}, {"end", "", KEY_END}, {"tab", "", KEY_TAB}, {"enter", "return", KEY_ENTER}, {"escape", "esc", KEY_ESC}, {"space", "spacebar", KEY_SPACE}, {"backspace", "", KEY_BACKSPACE}, {"delete", "del", KEY_DELETE},
    {"insert", "", KEY_INSERT}, {"minus", "", KEY_MINUS}, {"plus", "", KEY_KPPLUS}, {"comma", "", KEY_COMMA}, {"period", "", KEY_DOT}, {"slash", "", KEY_SLASH},
    {"f1", "", KEY_F1}, {"f2", "", KEY_F2}, {"f3", "", KEY_F3}, {"f4", "", KEY_F4}, {"f5", "", KEY_F5}, {"f6", "", KEY_F6}, {"f7", "", KEY_F7}, {"f8", "", KEY_F8}, {"f9", "", KEY_F9}, {"f10", "", KEY_F10}, {"f11", "", KEY_F11}, {"f12", "", KEY_F12}};
  static const char row[] = "\0\0001234567890\0\0\0\0qwertyuiop\0\0\0\0asdfghjkl\0\0\0\0\0zxcvbnm";
  static const char* const harmless[] = {"up", "down", "left", "right", "pageup", "pagedown", "home", "end", "ctrl+pageup", "ctrl+pagedown", "ctrl+tab", "ctrl+shift+tab", "alt+tab"};
  char s[80], name[90] = ""; size_t n = 0; uint32_t mods = 0, key = 0;
  for (const char* c = keys; *c && n < sizeof s - 1; c++) s[n++] = (char)(*c >= 'A' && *c <= 'Z' ? *c + 32 : *c);
  s[n] = 0; char* rest = s;
  for (char* part; (part = strsep(&rest, "+"));) {
    part += strspn(part, " "); for (size_t e = strlen(part); e && part[e - 1] == ' ';) part[--e] = 0;
    if (rest) {
      if (same(part, "ctrl") || same(part, "control")) mods |= WLR_MODIFIER_CTRL; else if (same(part, "alt") || same(part, "option")) mods |= WLR_MODIFIER_ALT;
      else if (same(part, "shift")) mods |= WLR_MODIFIER_SHIFT; else return "Only ctrl, alt and shift can be held here. Super belongs to Heme.";
      continue;
    }
    for (size_t i = 0; i < sizeof table / sizeof *table; i++) if (same(part, table[i].name) || (*part && same(part, table[i].also))) { key = table[i].key; part = (char*)table[i].name; break; }
    if (!key && part[0] && !part[1]) for (uint32_t i = 2; i < sizeof row; i++) if (row[i] == part[0]) key = i;
    if (!key) return "That is not a key this computer knows. Write it like ctrl+pagedown.";
    snprintf(name, sizeof name, "%s%s%s%s", mods & WLR_MODIFIER_CTRL ? "ctrl+" : "", mods & WLR_MODIFIER_ALT ? "alt+" : "", mods & WLR_MODIFIER_SHIFT ? "shift+" : "", part);
  }
  bool good = any; for (size_t i = 0; i < sizeof harmless / sizeof *harmless; i++) good |= same(name, harmless[i]);
  if (!good) return "That is not one of the harmless keys. press_other_keys asks first, when it is turned on.";
  if (!guest_keys()) return "No window is in front.";
  if (typing.text) return "Something is being typed at the moment.";
  if (!fake_map(xkb_keymap_new_from_names(xkb, &(struct xkb_rule_names){.rules = "evdev", .model = "pc105", .layout = "us", .variant = "", .options = ""}, XKB_KEYMAP_COMPILE_NO_FLAGS))) return "The keys could not be pressed.";
  uint32_t now = (uint32_t)clock_ms(CLOCK_MONOTONIC), codes[] = {KEY_LEFTCTRL, KEY_LEFTALT, KEY_LEFTSHIFT}, bits[] = {WLR_MODIFIER_CTRL, WLR_MODIFIER_ALT, WLR_MODIFIER_SHIFT};
  struct wlr_keyboard_modifiers m = {0}, none = {0};
  wlr_seat_set_keyboard(seat, &fake); wlr_seat_keyboard_notify_modifiers(seat, &none);
  for (int i = 0; i < 3; i++) if (mods & bits[i]) { wlr_seat_keyboard_notify_key(seat, now, codes[i], WL_KEYBOARD_KEY_STATE_PRESSED); m.depressed |= bits[i]; }
  wlr_seat_keyboard_notify_modifiers(seat, &m);
  wlr_seat_keyboard_notify_key(seat, now, key, WL_KEYBOARD_KEY_STATE_PRESSED); wlr_seat_keyboard_notify_key(seat, now, key, WL_KEYBOARD_KEY_STATE_RELEASED);
  for (int i = 2; i >= 0; i--) if (mods & bits[i]) wlr_seat_keyboard_notify_key(seat, now, codes[i], WL_KEYBOARD_KEY_STATE_RELEASED);
  wlr_seat_keyboard_notify_modifiers(seat, &none); hands_off();
  return 0;
}

bool seat_busy(void) { return typing.text || paste_fd >= 0; }
void seat_pump(uint64_t now) { typing_pump(now); if (paste_fd >= 0 && now > paste_until) paste_end(); }
void seat_reset(void) { pressing = false; finger = -1; repeat_stop(); paste_end(); if (typing.text) { typing.job = 0; typing_end(false, ""); } }
void seat_setup(bool alt_is_super) {
  alt_super = alt_is_super; xkb = xkb_context_new(XKB_CONTEXT_NO_FLAGS);
  const char* lang = getenv("LC_ALL"); if (!lang || !*lang) lang = getenv("LC_CTYPE"); if (!lang || !*lang) lang = getenv("LANG"); if (!lang || !*lang) lang = "C";
  struct xkb_compose_table* t = xkb_compose_table_new_from_locale(xkb, lang, XKB_COMPOSE_COMPILE_NO_FLAGS);
  if (t) { compose = xkb_compose_state_new(t, XKB_COMPOSE_STATE_NO_FLAGS); xkb_compose_table_unref(t); }
  repeater = wl_event_loop_add_timer(loop, repeat, 0);
  seat = wlr_seat_create(display, "seat0"); cursor = wlr_cursor_create(); wlr_cursor_attach_output_layout(cursor, layout);
  const char* size = getenv("XCURSOR_SIZE"); shapes = wlr_xcursor_manager_create(getenv("XCURSOR_THEME"), size && atoi(size) > 0 ? (uint32_t)atoi(size) : 24);
  abilities();
  listen_to(&backend->events.new_input, new_input);
  listen_to(&cursor->events.motion, on_move); listen_to(&cursor->events.motion_absolute, on_move_to); listen_to(&cursor->events.button, on_button);
  listen_to(&cursor->events.axis, on_axis); listen_to(&cursor->events.frame, on_frame);
  listen_to(&cursor->events.touch_down, on_touch); listen_to(&cursor->events.touch_motion, on_touch_move); listen_to(&cursor->events.touch_up, on_touch_up);
  listen_to(&cursor->events.touch_cancel, on_touch_cancel); listen_to(&cursor->events.touch_frame, on_touch_frame);
  listen_to(&seat->events.request_set_cursor, wants_shape); listen_to(&wlr_cursor_shape_manager_v1_create(display, 1)->events.request_set_shape, wants_named);
  listen_to(&seat->events.request_set_selection, wants_copy); listen_to(&seat->events.request_set_primary_selection, wants_primary);
  listen_to(&seat->events.request_start_drag, wants_drag); listen_to(&seat->events.start_drag, drag_on);
}
