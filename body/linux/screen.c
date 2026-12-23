/* The screen: DRM/KMS with a plain buffer, or an old framebuffer device. The picture is made in
   ordinary memory and copied here, since reading a graphics card's memory is slow. */
#include "init.h"
#include <dirent.h>
#include <drm/drm.h>
#include <drm/drm_mode.h>
#include <linux/fb.h>
#include <signal.h>
#include <sys/ioctl.h>
#include <sys/mman.h>

screen_t screen;
char screen_why[160] = "No screen was found.";
static struct {
  int fd; char path[64]; bool drm;
  uint32_t w, h, pitch, crtc, connector, fb, handle, depth; /* w and h as the panel has them */
  size_t size; uint8_t* at; int turn; /* quarter turns: 0, 1 left side up, 2 upside down, 3 right side up */
  uint8_t r_at, r_len, g_at, g_len, b_at, b_len;
  struct drm_mode_modeinfo mode;
} s = {.fd = -1};
static int cur_x, cur_y, cur_scale = 1; static bool cur_on;

/* A card can vanish under the program, for instance when a real driver takes over from the
   bootloader's picture. Then its memory is replaced by some of our own until the next look. */
static void on_bus(int sig, siginfo_t* i, void* u) {
  (void)u; uint8_t* a = i->si_addr;
  if (s.at && a >= s.at && a < s.at + s.size && mmap(s.at, s.size, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS | MAP_FIXED, -1, 0) == s.at) return;
  signal(sig, SIG_DFL);
}

static int ask(int fd, unsigned long what, void* arg) { int r; do r = ioctl(fd, what, arg); while (r < 0 && (errno == EINTR || errno == EAGAIN)); return r; }

static int wanted_turn(int panel) {
  char t[16];
  if (setting("turn", t, sizeof t) || boot_option("heme.turn", t, sizeof t)) return atoi(t) / 90 & 3;
  return panel;
}
static uint64_t property(int fd, uint32_t object, const char* name, bool* found) {
  uint32_t ids[64]; uint64_t values[64];
  struct drm_mode_obj_get_properties g = {.props_ptr = (uintptr_t)ids, .prop_values_ptr = (uintptr_t)values, .count_props = 64, .obj_id = object, .obj_type = DRM_MODE_OBJECT_CONNECTOR};
  *found = false;
  if (ask(fd, DRM_IOCTL_MODE_OBJ_GETPROPERTIES, &g) < 0) return 0;
  for (uint32_t i = 0; i < g.count_props && i < 64; i++) {
    struct drm_mode_get_property p = {.prop_id = ids[i]};
    if (ask(fd, DRM_IOCTL_MODE_GETPROPERTY, &p) == 0 && !strcmp(p.name, name)) { *found = true; return values[i]; }
  }
  return 0;
}

typedef struct { char path[64]; uint32_t crtc, connector, mm_w, mm_h; int turn; bool inner; struct drm_mode_modeinfo mode; } choice_t;

static bool look_at_card(const char* path, choice_t* best) {
  int fd = open(path, O_RDWR | O_CLOEXEC | O_NONBLOCK); bool got = false;
  if (fd < 0) { if (errno != ENOENT) snprintf(screen_why, sizeof screen_why, "The screen can't be opened: %s.", strerror(errno)); return false; }
  uint32_t crtcs[32], connectors[32];
  struct drm_mode_card_res r = {.crtc_id_ptr = (uintptr_t)crtcs, .connector_id_ptr = (uintptr_t)connectors, .count_crtcs = 32, .count_connectors = 32};
  if (ask(fd, DRM_IOCTL_MODE_GETRESOURCES, &r) == 0 && r.count_crtcs)
    for (uint32_t i = 0; i < r.count_connectors && i < 32; i++) {
      /* Asking without room for modes first makes the driver look at the cable again. */
      struct drm_mode_get_connector c = {.connector_id = connectors[i]};
      if (ask(fd, DRM_IOCTL_MODE_GETCONNECTOR, &c) < 0 || c.connection != 1 || !c.count_modes) continue;
      uint32_t n = c.count_modes, encoders[8]; struct drm_mode_modeinfo* modes = calloc(n, sizeof *modes);
      if (!modes) continue;
      struct drm_mode_get_connector d = {.connector_id = connectors[i], .modes_ptr = (uintptr_t)modes, .count_modes = n, .encoders_ptr = (uintptr_t)encoders, .count_encoders = 8};
      if (ask(fd, DRM_IOCTL_MODE_GETCONNECTOR, &d) == 0 && d.count_modes) {
        uint32_t m = 0, crtc = 0; if (d.count_modes < n) n = d.count_modes;
        for (uint32_t k = n; k--;) if (modes[k].type & DRM_MODE_TYPE_PREFERRED) m = k;
        bool inner = d.connector_type == DRM_MODE_CONNECTOR_LVDS || d.connector_type == DRM_MODE_CONNECTOR_eDP || d.connector_type == DRM_MODE_CONNECTOR_DSI;
        struct drm_mode_get_encoder e = {.encoder_id = d.encoder_id};
        if (d.encoder_id && ask(fd, DRM_IOCTL_MODE_GETENCODER, &e) == 0) crtc = e.crtc_id;
        for (uint32_t k = 0; !crtc && k < d.count_encoders && k < 8; k++) {
          e.encoder_id = encoders[k];
          if (ask(fd, DRM_IOCTL_MODE_GETENCODER, &e) == 0) for (uint32_t b = 0; b < r.count_crtcs && b < 32 && !crtc; b++) if (e.possible_crtcs >> b & 1) crtc = crtcs[b];
        }
        if (crtc && (!got || (inner && !best->inner))) {
          bool has; uint64_t v = property(fd, connectors[i], "panel orientation", &has);
          got = true; snprintf(best->path, sizeof best->path, "%s", path);
          best->crtc = crtc; best->connector = connectors[i]; best->mm_w = d.mm_width; best->mm_h = d.mm_height;
          best->turn = wanted_turn(!has || v > 3 ? 0 : (int[]){0, 2, 1, 3}[v]) /* normal, upside down, left side up, right side up */;
          best->inner = inner; best->mode = modes[m];
        }
      }
      free(modes);
    }
  close(fd);
  return got;
}

static void done(void) {
  screen = (screen_t){.open = true, .w = s.turn & 1 ? s.h : s.w, .h = s.turn & 1 ? s.w : s.h};
  static bool ready; if (!ready) { struct sigaction a = {.sa_sigaction = on_bus, .sa_flags = SA_SIGINFO}; sigaction(SIGBUS, &a, 0); ready = true; }
}

static bool open_card(const choice_t* c) {
  s.fd = open(c->path, O_RDWR | O_CLOEXEC);
  if (s.fd < 0) return false;
  s.drm = true; s.mode = c->mode; s.crtc = c->crtc; s.connector = c->connector; s.turn = c->turn; s.w = c->mode.hdisplay; s.h = c->mode.vdisplay;
  snprintf(s.path, sizeof s.path, "%s", c->path);
  for (int bits = 32; bits >= 16; bits -= 16) { /* old cards with little memory only manage 16 */
    struct drm_mode_create_dumb d = {.width = s.w, .height = s.h, .bpp = bits};
    if (ask(s.fd, DRM_IOCTL_MODE_CREATE_DUMB, &d) < 0) continue;
    struct drm_mode_fb_cmd f = {.width = s.w, .height = s.h, .pitch = d.pitch, .bpp = bits, .depth = bits == 32 ? 24 : 16, .handle = d.handle};
    struct drm_mode_map_dumb m = {.handle = d.handle};
    s.handle = d.handle; s.pitch = d.pitch; s.size = d.size; s.depth = bits; s.fb = 0;
    if (ask(s.fd, DRM_IOCTL_MODE_ADDFB, &f) == 0 && ask(s.fd, DRM_IOCTL_MODE_MAP_DUMB, &m) == 0) {
      s.fb = f.fb_id;
      void* at = mmap(0, s.size, PROT_READ | PROT_WRITE, MAP_SHARED, s.fd, m.offset);
      if (at != MAP_FAILED) {
        s.at = at; memset(at, 0, s.size);
        struct drm_mode_crtc set = {.crtc_id = s.crtc, .fb_id = s.fb, .set_connectors_ptr = (uintptr_t)&s.connector, .count_connectors = 1, .mode = s.mode, .mode_valid = 1};
        if (ask(s.fd, DRM_IOCTL_MODE_SETCRTC, &set) == 0) {
          if (bits == 32) { s.r_at = 16; s.g_at = 8; s.b_at = 0; s.r_len = s.g_len = s.b_len = 8; }
          else { s.r_at = 11; s.g_at = 5; s.b_at = 0; s.r_len = s.b_len = 5; s.g_len = 6; }
          done(); screen.mm_w = s.turn & 1 ? c->mm_h : c->mm_w; screen.mm_h = s.turn & 1 ? c->mm_w : c->mm_h;
          return true;
        }
        snprintf(screen_why, sizeof screen_why, errno == EACCES || errno == EPERM ? "Another program has the screen. Start this from a text console." : "The screen can't be set up: %s.", strerror(errno));
        munmap(s.at, s.size); s.at = 0;
      }
    }
    if (s.fb) ask(s.fd, DRM_IOCTL_MODE_RMFB, &s.fb);
    struct drm_mode_destroy_dumb k = {.handle = s.handle}; ask(s.fd, DRM_IOCTL_MODE_DESTROY_DUMB, &k);
  }
  close(s.fd); s.fd = -1;
  return false;
}

static bool open_framebuffer(void) {
  struct fb_var_screeninfo v; struct fb_fix_screeninfo f; char t[16];
  int fd = open("/dev/fb0", O_RDWR | O_CLOEXEC);
  if (fd < 0) return false;
  if (ask(fd, FBIOGET_VSCREENINFO, &v) < 0 || ask(fd, FBIOGET_FSCREENINFO, &f) < 0 || f.type != FB_TYPE_PACKED_PIXELS || (v.bits_per_pixel != 16 && v.bits_per_pixel != 24 && v.bits_per_pixel != 32) || !v.xres || !v.yres) {
    snprintf(screen_why, sizeof screen_why, "The framebuffer has a format that Heme can't draw."); close(fd); return false;
  }
  if (v.xoffset || v.yoffset) { v.xoffset = v.yoffset = 0; ask(fd, FBIOPAN_DISPLAY, &v); }
  size_t shift = f.smem_start & (sysconf(_SC_PAGESIZE) - 1), size = shift + (size_t)f.line_length * v.yres;
  uint8_t* at = mmap(0, size, PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0);
  if (at == MAP_FAILED) { close(fd); return false; }
  s.fd = fd; s.drm = false; s.at = at; s.size = size; s.w = v.xres; s.h = v.yres; s.pitch = f.line_length; s.depth = v.bits_per_pixel;
  s.r_at = v.red.offset; s.r_len = v.red.length; s.g_at = v.green.offset; s.g_len = v.green.length; s.b_at = v.blue.offset; s.b_len = v.blue.length;
  strcpy(s.path, "/dev/fb0");
  s.turn = wanted_turn(read_text("/sys/class/graphics/fbcon/rotate", t, sizeof t) ? (4 - (atoi(t) & 3)) & 3 : 0);
  ask(fd, FBIOBLANK, (void*)0);
  done(); if ((int)v.width > 0 && (int)v.height > 0) { screen.mm_w = s.turn & 1 ? v.height : v.width; screen.mm_h = s.turn & 1 ? v.width : v.height; }
  return true;
}

void screen_close(void) {
  if (s.fd >= 0) {
    if (s.at) munmap(s.at, s.size);
    if (s.drm) { struct drm_mode_destroy_dumb k = {.handle = s.handle}; ask(s.fd, DRM_IOCTL_MODE_RMFB, &s.fb); ask(s.fd, DRM_IOCTL_MODE_DESTROY_DUMB, &k); }
    close(s.fd);
  }
  s.at = 0; s.fd = -1; screen = (screen_t){0};
}

bool screen_find(void) {
  choice_t best = {0}; bool got = false; DIR* d = opendir("/dev/dri"); struct dirent* e;
  if (d) {
    char high[64] = ""; /* the newest card with a picture: a real driver comes after the bootloader's */
    while ((e = readdir(d))) if (!strncmp(e->d_name, "card", 4)) {
      choice_t c = {0}; char path[64]; snprintf(path, sizeof path, "/dev/dri/%.40s", e->d_name);
      if (look_at_card(path, &c) && (!got || (c.inner && !best.inner) || (c.inner == best.inner && strcmp(c.path, high) > 0))) { got = true; best = c; strcpy(high, c.path); }
    }
    closedir(d);
  }
  if (got) {
    if (s.fd >= 0 && s.drm && !strcmp(s.path, best.path) && s.connector == best.connector && s.turn == best.turn && s.w == best.mode.hdisplay && s.h == best.mode.vdisplay) return false;
    screen_close();
    if (open_card(&best)) { say("HEME screen %s %ux%u, %u bits, turn %d", s.path, s.w, s.h, s.depth, s.turn * 90); return true; }
  } else if (s.fd >= 0) {
    /* A monitor that was switched off keeps its picture for when it comes back. */
    if (access(s.path, F_OK) == 0) return false;
    screen_close();
  }
  if (open_framebuffer()) { say("HEME screen %s %ux%u, %u bits, turn %d", s.path, s.w, s.h, s.depth, s.turn * 90); return true; }
  return false;
}

/* The arrow: 1 is its edge, 2 its inside. */
static const char arrow[17][12] = {
  "1          ", "11         ", "121        ", "1221       ", "12221      ", "122221     ", "1222221    ", "12222221   ", "122222221  ",
  "1222222221 ", "12222211111", "122122 1   ", "121 1221   ", "11  1221   ", "1    1221  ", "     1221  ", "      11   "};
static uint32_t pixel(const uint32_t* picture, int x, int y) {
  if (cur_on && x >= cur_x && y >= cur_y) {
    int ax = (x - cur_x) / cur_scale, ay = (y - cur_y) / cur_scale;
    if (ax < 11 && ay < 17 && arrow[ay][ax] != ' ') return arrow[ay][ax] == '1' ? 0x000000 : 0xFFFFFF;
  }
  return picture[(size_t)y * screen.w + x];
}
static uint8_t* put(uint8_t* to, uint32_t c) {
  if (s.depth == 32 && s.r_at == 16 && s.g_at == 8 && s.b_at == 0 && s.r_len == 8) { memcpy(to, &c, 4); return to + 4; }
  uint32_t v = (c >> 16 & 255) >> (8 - s.r_len) << s.r_at | (c >> 8 & 255) >> (8 - s.g_len) << s.g_at | (c & 255) >> (8 - s.b_len) << s.b_at;
  if (s.depth == 16) { uint16_t v2 = (uint16_t)v; memcpy(to, &v2, 2); return to + 2; }
  if (s.depth == 24) { memcpy(to, &v, 3); return to + 3; }
  memcpy(to, &v, 4); return to + 4;
}

void screen_show(const uint32_t* picture, int x0, int y0, int x1, int y1) {
  static uint8_t line[16384 * 4]; int W = (int)screen.w, H = (int)screen.h, PW = (int)s.w, PH = (int)s.h;
  if (!s.at) return;
  if (x0 < 0) x0 = 0;
  if (y0 < 0) y0 = 0;
  if (x1 > W) x1 = W;
  if (y1 > H) y1 = H;
  if (x0 >= x1 || y0 >= y1 || PW > 16384) return;
  /* The same part as the panel has it. */
  int px0 = x0, py0 = y0, px1 = x1, py1 = y1;
  if (s.turn == 1) { px0 = y0; px1 = y1; py0 = W - x1; py1 = W - x0; }
  else if (s.turn == 2) { px0 = PW - x1; px1 = PW - x0; py0 = PH - y1; py1 = PH - y0; }
  else if (s.turn == 3) { px0 = PW - y1; px1 = PW - y0; py0 = x0; py1 = x1; }
  size_t bytes = s.depth / 8;
  for (int py = py0; py < py1; py++) {
    uint8_t* to = line;
    switch (s.turn) {
      case 0: for (int px = px0; px < px1; px++) to = put(to, pixel(picture, px, py)); break;
      case 1: for (int px = px0; px < px1; px++) to = put(to, pixel(picture, W - 1 - py, px)); break;
      case 2: for (int px = px0; px < px1; px++) to = put(to, pixel(picture, PW - 1 - px, PH - 1 - py)); break;
      default: for (int px = px0; px < px1; px++) to = put(to, pixel(picture, py, PW - 1 - px));
    }
    memcpy(s.at + (size_t)py * s.pitch + (size_t)px0 * bytes, line, to - line);
  }
  if (s.drm) { /* cards without a window onto their memory wait to be told; the others refuse, which is fine */
    struct drm_clip_rect clip = {(uint16_t)px0, (uint16_t)py0, (uint16_t)px1, (uint16_t)py1};
    struct drm_mode_fb_dirty_cmd c = {.fb_id = s.fb, .num_clips = 1, .clips_ptr = (uintptr_t)&clip};
    ask(s.fd, DRM_IOCTL_MODE_DIRTYFB, &c);
  }
}
void screen_cursor(const uint32_t* picture, int x, int y, int scale, bool shown) {
  int ox = cur_x, oy = cur_y, os = cur_scale; bool was = cur_on;
  if (x == ox && y == oy && was == shown && os == scale) return;
  cur_x = x; cur_y = y; cur_scale = scale; cur_on = shown;
  if (was) screen_show(picture, ox, oy, ox + 11 * os, oy + 17 * os);
  if (shown) screen_show(picture, x, y, x + 11 * scale, y + 17 * scale);
}
void screen_from_panel(double x, double y, int* lx, int* ly) {
  double a = x, b = y;
  if (s.turn == 1) { a = 1 - y; b = x; } else if (s.turn == 2) { a = 1 - x; b = 1 - y; } else if (s.turn == 3) { a = y; b = 1 - x; }
  int W = (int)screen.w, H = (int)screen.h;
  *lx = (int)(a * W); *ly = (int)(b * H);
  *lx = *lx < 0 ? 0 : *lx >= W ? W - 1 : *lx; *ly = *ly < 0 ? 0 : *ly >= H ? H - 1 : *ly;
}
