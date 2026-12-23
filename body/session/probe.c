/* Only in test builds: hands, eyes and a voice for tools/session_test.py, over a socket. The
   devices are made here and enter where real ones do. */
#include "session.h"
#include <fcntl.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <unistd.h>
#include <wlr/backend.h>
#include <wlr/interfaces/wlr_keyboard.h>
#include <wlr/interfaces/wlr_pointer.h>
#include <wlr/interfaces/wlr_touch.h>
#include <wlr/types/wlr_input_device.h>
#include <wlr/backend/headless.h>

static struct wlr_keyboard board; static struct wlr_pointer mouse; static struct wlr_touch glassy;
static const struct wlr_keyboard_impl board_impl = {.name = "probe"}; static const struct wlr_pointer_impl mouse_impl = {.name = "probe"}; static const struct wlr_touch_impl touch_impl = {.name = "probe"};
static int door = -1, line = -1;

void probe_setup(void) {
  struct sockaddr_un a = {.sun_family = AF_UNIX}; const char* path = getenv("HEME_PROBE"); if (!path) return;
  snprintf(a.sun_path, sizeof a.sun_path, "%s", path); unlink(path);
  door = socket(AF_UNIX, SOCK_SEQPACKET | SOCK_NONBLOCK | SOCK_CLOEXEC, 0);
  if (bind(door, (struct sockaddr*)&a, sizeof a) || listen(door, 1)) abort();
  wlr_keyboard_init(&board, &board_impl, "probe"); wlr_pointer_init(&mouse, &mouse_impl, "probe"); wlr_touch_init(&glassy, &touch_impl, "probe");
  wl_signal_emit_mutable(&backend->events.new_input, &board.base); wl_signal_emit_mutable(&backend->events.new_input, &mouse.base); wl_signal_emit_mutable(&backend->events.new_input, &glassy.base);
}
static void size(int* w, int* h) { wlr_output_effective_resolution(glass.output, w, h); }
static void answer(char* c, char* out, size_t cap) {
  uint32_t t = (uint32_t)clock_ms(CLOCK_MONOTONIC), code, down; double x, y; int w = 1, h = 1, id; char path[300]; float s;
  if (glass.output) size(&w, &h);
  snprintf(out, cap, "ok");
  if (sscanf(c, "key %u %u", &code, &down) == 2) { struct wlr_keyboard_key_event e = {t, code, true, down ? WL_KEYBOARD_KEY_STATE_PRESSED : WL_KEYBOARD_KEY_STATE_RELEASED}; wlr_keyboard_notify_key(&board, &e); }
  else if (sscanf(c, "move %lf %lf", &x, &y) == 2) { struct wlr_pointer_motion_absolute_event e = {&mouse, t, x / w, y / h}; wl_signal_emit_mutable(&mouse.events.motion_absolute, &e); wl_signal_emit_mutable(&mouse.events.frame, &mouse); }
  else if (sscanf(c, "button %u %u", &code, &down) == 2) { struct wlr_pointer_button_event e = {&mouse, t, code, down ? WL_POINTER_BUTTON_STATE_PRESSED : WL_POINTER_BUTTON_STATE_RELEASED}; wl_signal_emit_mutable(&mouse.events.button, &e); wl_signal_emit_mutable(&mouse.events.frame, &mouse); }
  else if (sscanf(c, "wheel %lf", &x) == 1) { struct wlr_pointer_axis_event e = {.pointer = &mouse, .time_msec = t, .source = WL_POINTER_AXIS_SOURCE_WHEEL, .orientation = WL_POINTER_AXIS_VERTICAL_SCROLL, .delta = x * 15, .delta_discrete = (int32_t)(x * 120)}; wl_signal_emit_mutable(&mouse.events.axis, &e); wl_signal_emit_mutable(&mouse.events.frame, &mouse); }
  else if (sscanf(c, "touch %u %d %lf %lf", &down, &id, &x, &y) == 4) {
    if (down == 0) { struct wlr_touch_down_event e = {&glassy, t, id, x / w, y / h}; wl_signal_emit_mutable(&glassy.events.down, &e); }
    if (down == 1) { struct wlr_touch_motion_event e = {&glassy, t, id, x / w, y / h}; wl_signal_emit_mutable(&glassy.events.motion, &e); }
    if (down == 2) { struct wlr_touch_up_event e = {&glassy, t, id}; wl_signal_emit_mutable(&glassy.events.up, &e); }
    wl_signal_emit_mutable(&glassy.events.frame, 0);
  }
  else if (sscanf(c, "shot %299[^\n]", path) == 1) {
    struct wlr_scene_output* view = wlr_scene_get_scene_output(scene, glass.output); struct wlr_output_state state; wlr_output_state_init(&state); unlink(path);
    bool good = view && wlr_scene_output_build_state(view, &state, 0) && state.buffer && picture_save(state.buffer, state.buffer->width, state.buffer->height, path);
    wlr_output_state_finish(&state); if (!good) snprintf(out, cap, "no picture");
  }
  else if (sscanf(c, "screen %d %d %f", &w, &h, &s) == 3) {
    struct wlr_output_state state; wlr_output_state_init(&state); wlr_output_state_set_custom_mode(&state, w, h, 0); wlr_output_state_set_scale(&state, s);
    struct wlr_output_event_request_state e = {glass.output, &state}; wl_signal_emit_mutable(&glass.output->events.request_state, &e); wlr_output_state_finish(&state);
  }
  else if (same(c, "unplug")) wlr_output_destroy(glass.output);
  else if (!strncmp(c, "tell ", 5)) { hurry = true; ok(kernel_note(&K, c + 5)); }
  else if (same(c, "crash")) raise(SIGSEGV);
  else if (same(c, "list")) {
    int n = snprintf(out, cap, "glass %s %d %d scale %.2f cells %u %u keys %d inhibit %d dark %d\n", glass.output ? glass.output->name : "-", w, h, glass.scale, K.cols, K.rows, guest_keys() != 0, guest_watching(), glass.output && !glass.output->enabled); guest_t* g = 0;
    while ((g = guest_next(g)) && (size_t)n < cap) { char text[600]; uint32_t cx = 0, cy = 0; guest_line(g, text, sizeof text); bool seen = guest_center(g, &cx, &cy); n += snprintf(out + n, cap - (size_t)n, "%u %s %u %u %s%s\n", guest_id(g), seen ? "shown" : "hidden", cx, cy, g == guest_focused() ? "* " : "", text); }
  }
  else snprintf(out, cap, "what?");
}
void probe_pump(uint64_t now) {
  char in[4096], out[8192]; (void)now;
  if (door < 0) return;
  wait_for(door, 1);
  if (line < 0) line = accept4(door, 0, 0, SOCK_NONBLOCK | SOCK_CLOEXEC);
  if (line >= 0) wait_for(line, 1);
  for (ssize_t n; line >= 0 && (n = recv(line, in, sizeof in - 1, 0)) >= 0;) {
    if (!n) { close(line); line = -1; break; }
    in[n] = 0; answer(in, out, sizeof out); if (send(line, out, strlen(out), MSG_NOSIGNAL) < 0) {}
  }
}
