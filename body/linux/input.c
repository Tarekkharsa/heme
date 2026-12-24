/* Keyboards, mice, touchscreens and touchpads, straight from the kernel's event devices. */
#include "init.h"
#include <dirent.h>
#include <linux/input.h>
#include <sys/inotify.h>
#include <sys/ioctl.h>
#include <uchar.h>

enum { DEVICES = 48 };
typedef enum { KEYS, MOUSE, TABLET, TOUCH, PAD } kind_t;
typedef struct {
  int fd; char name[24]; kind_t kind; bool multi, keys;
  struct input_absinfo ax, ay;
  int slot, finger;          /* the contact that is followed, or -1 */
  int x, y; bool down, was_down, moved, lost;
  int last_x, last_y, from_x, from_y; uint64_t since; bool seen; /* touchpad */
  double dx, dy; int wheel; int button;                          /* -1 none, else its new state */
  bool menu;                                                    /* the right button went down */
} device_t;
static device_t dev[DEVICES];
static int watch = -1;

/* Layouts: what the keys give plain, with shift and with AltGr. The order is the 12 keys after
   Esc, the 12 after Tab, the 11 after Caps Lock, then the key left of 1, the backslash key, the
   10 after left shift and the extra key beside it. */
typedef struct { const char* name; char16_t plain[49], shift[49], third[49]; } layout_t;
static const layout_t layouts[] = {
  {"us", u"1234567890-=qwertyuiop[]asdfghjkl;'`\\zxcvbnm,./\\", u"!@#$%^&*()_+QWERTYUIOP{}ASDFGHJKL:\"~|ZXCVBNM<>?|", u""},
  {"uk", u"1234567890-=qwertyuiop[]asdfghjkl;'`#zxcvbnm,./\\", u"!\"£$%^&*()_+QWERTYUIOP{}ASDFGHJKL:@¬~ZXCVBNM<>?|", u"   €                               ¦            "},
  {"de", u"1234567890ß´qwertzuiopü+asdfghjklöä^#yxcvbnm,.-<", u"!\"§$%&/()=?`QWERTZUIOPÜ*ASDFGHJKLÖÄ°'YXCVBNM;:_>", u" ²³   {[]}\\ @ €        ~                   µ   |"},
  {"fr", u"&é\"'(-è_çà)=azertyuiop^$qsdfghjklmù²*wxcvbn,;:!<", u"1234567890°+AZERTYUIOP¨£QSDFGHJKLM%~µWXCVBN?./§>", u" ~#{[|`\\^@]}  €        ¤                        "},
  {"es", u"1234567890'¡qwertyuiop`+asdfghjklñ´ºçzxcvbnm,.-<", u"!\"·$%&/()=?¿QWERTYUIOP^*ASDFGHJKLÑ¨ªÇZXCVBNM;:_>", u"|@#~€¬        €       []          {\\}           "},
  {"dvorak", u"1234567890[]',.pyfgcrl/=aoeuidhtns-`\\;qjkxbmwvz\\", u"!@#$%^&*(){}\"<>PYFGCRL?+AOEUIDHTNS_~|:QJKXBMWVZ|", u""},
};
static const layout_t* layout = &layouts[0];
static bool shift_l, shift_r, ctrl_l, ctrl_r, alt_l, alt_r, super_l, super_r, caps, num = true;

static int place(int code) {
  if (code >= KEY_1 && code <= KEY_EQUAL) return code - KEY_1;
  if (code >= KEY_Q && code <= KEY_RIGHTBRACE) return 12 + code - KEY_Q;
  if (code >= KEY_A && code <= KEY_APOSTROPHE) return 24 + code - KEY_A;
  if (code == KEY_GRAVE) return 35;
  if (code == KEY_BACKSLASH) return 36;
  if (code >= KEY_Z && code <= KEY_SLASH) return 37 + code - KEY_Z;
  return code == KEY_102ND ? 47 : -1;
}
static void clear_mods(void) { shift_l = shift_r = ctrl_l = ctrl_r = alt_l = alt_r = super_l = super_r = false; }

static void key(device_t* d, int code, int value) {
  bool down = value != 0;
  switch (code) {
    case KEY_LEFTSHIFT: shift_l = down; return;
    case KEY_RIGHTSHIFT: shift_r = down; return;
    case KEY_LEFTCTRL: ctrl_l = down; return;
    case KEY_RIGHTCTRL: ctrl_r = down; return;
    case KEY_LEFTALT: alt_l = down; return;
    case KEY_RIGHTALT: alt_r = down; return;
    case KEY_LEFTMETA: super_l = down; return;
    case KEY_RIGHTMETA: super_r = down; return;
    case KEY_POWER: case KEY_POWER2: if (value == 1) on_power(); return;
    /* The keys of a laptop for the computer itself. Held down, the light goes on changing. */
    case KEY_BRIGHTNESSUP: case KEY_BRIGHTNESSDOWN: if (down) on_machine_key(code == KEY_BRIGHTNESSUP ? "brighter" : "darker"); return;
    case KEY_VOLUMEUP: case KEY_VOLUMEDOWN: case KEY_MUTE: if (value == 1) on_machine_key(code == KEY_VOLUMEUP ? "louder" : code == KEY_VOLUMEDOWN ? "quieter" : "mute"); return;
    case KEY_SLEEP: if (value == 1) on_machine_key("sleep"); return;
    case KEY_CAPSLOCK: case KEY_NUMLOCK:
      if (value == 1) {
        if (code == KEY_CAPSLOCK) caps = !caps; else num = !num;
        struct input_event e[2] = {{.type = EV_LED, .code = code == KEY_CAPSLOCK ? LED_CAPSL : LED_NUML, .value = code == KEY_CAPSLOCK ? caps : num}, {.type = EV_SYN}};
        (void)!write(d->fd, e, sizeof e);
      }
      return;
  }
  if (!down) return;
  bool shift = shift_l || shift_r, third = alt_r && layout->third[0];
  uint32_t mods = (shift ? M_SHIFT : 0) | (ctrl_l || ctrl_r ? M_CTRL : 0) | (alt_l || (alt_r && !third) ? M_ALT : 0) | (super_l || super_r ? M_SUPER : 0);
  static const struct { uint16_t code; uint32_t to; } fixed[] = {
    {KEY_ESC, 27}, {KEY_BACKSPACE, 8}, {KEY_TAB, 9}, {KEY_ENTER, 13}, {KEY_KPENTER, 13}, {KEY_SPACE, ' '}, {KEY_UP, K_UP}, {KEY_DOWN, K_DOWN}, {KEY_LEFT, K_LEFT}, {KEY_RIGHT, K_RIGHT},
    {KEY_HOME, K_HOME}, {KEY_END, K_END}, {KEY_PAGEUP, K_PGUP}, {KEY_PAGEDOWN, K_PGDN}, {KEY_DELETE, K_DELETE}, {KEY_KPSLASH, '/'}, {KEY_KPASTERISK, '*'}, {KEY_KPMINUS, '-'}, {KEY_KPPLUS, '+'}, {KEY_KPEQUAL, '='},
    {KEY_F11, K_F0 + 11}, {KEY_F12, K_F0 + 12}};
  for (size_t i = 0; i < sizeof fixed / sizeof *fixed; i++) if (fixed[i].code == code) { on_key(fixed[i].to, mods); return; }
  if (code >= KEY_F1 && code <= KEY_F10) { on_key(K_F0 + 1 + code - KEY_F1, mods); return; }
  if (code >= KEY_KP7 && code <= KEY_KPDOT) {
    static const char digits[] = "789-456+1230."; static const uint32_t moves[] = {K_HOME, K_UP, K_PGUP, 0, K_LEFT, 0, K_RIGHT, 0, K_END, K_DOWN, K_PGDN, 0, K_DELETE};
    uint32_t c = num ? (uint32_t)digits[code - KEY_KP7] : moves[code - KEY_KP7]; if (c) on_key(c, mods); return;
  }
  int at = place(code); if (at < 0) return;
  uint32_t c = layout->plain[at], up = layout->shift[at];
  if (third) { c = layout->third[at]; if (c == ' ' || !c) return; on_key(c, mods & ~(uint32_t)(M_SHIFT | M_CTRL)); return; }
  bool letter = (up != c && c >= 'a' && c <= 'z') || (c >= 0xE0 && c <= 0xFE && up == c - 32);
  if (mods & (M_CTRL | M_ALT | M_SUPER) && c >= 'a' && c <= 'z') { on_key(c, mods); return; }
  if (shift != (caps && letter)) c = up;
  on_key(c, mods);
}

static bool bit(const unsigned long* b, int n) { return b[n / (8 * sizeof *b)] >> (n % (8 * sizeof *b)) & 1; }
static void drop(device_t* d) {
  if (d->kind == TOUCH && d->was_down) on_finger(2, -1, -1);
  if (d->keys) clear_mods();
  close(d->fd); d->fd = -1;
}
static void add(const char* name) {
  char path[64]; unsigned long ev[4] = {0}, keys[16] = {0}, rel[4] = {0}, abs[4] = {0}, prop[4] = {0}, sw[4] = {0}; int free_ = -1;
  for (int i = 0; i < DEVICES; i++) { if (dev[i].fd >= 0 && !strcmp(dev[i].name, name)) return; if (dev[i].fd < 0 && free_ < 0) free_ = i; }
  if (free_ < 0) return;
  snprintf(path, sizeof path, "/dev/input/%.23s", name);
  int fd = open(path, O_RDWR | O_NONBLOCK | O_CLOEXEC);
  if (fd < 0) fd = open(path, O_RDONLY | O_NONBLOCK | O_CLOEXEC);
  if (fd < 0) return;
  ioctl(fd, EVIOCGBIT(0, sizeof ev), ev); ioctl(fd, EVIOCGBIT(EV_KEY, sizeof keys), keys); ioctl(fd, EVIOCGBIT(EV_REL, sizeof rel), rel);
  ioctl(fd, EVIOCGBIT(EV_ABS, sizeof abs), abs); ioctl(fd, EVIOCGPROP(sizeof prop), prop); ioctl(fd, EVIOCGBIT(EV_SW, sizeof sw), sw);
  device_t d = {.fd = fd, .finger = -1, .button = -1}; snprintf(d.name, sizeof d.name, "%s", name);
  d.keys = bit(ev, EV_KEY) && (bit(keys, KEY_A) || bit(keys, KEY_ENTER) || bit(keys, KEY_POWER) || bit(keys, KEY_POWER2));
  /* A laptop's keys for the light, the sound and sleep, and its lid, are often devices of their own. */
  d.keys = d.keys || (bit(ev, EV_KEY) && (bit(keys, KEY_BRIGHTNESSUP) || bit(keys, KEY_VOLUMEUP) || bit(keys, KEY_SLEEP))) || (bit(ev, EV_SW) && bit(sw, SW_LID));
  d.multi = bit(abs, ABS_MT_SLOT) && bit(abs, ABS_MT_POSITION_X);
  bool place_ = d.multi || (bit(abs, ABS_X) && bit(abs, ABS_Y)), direct = bit(prop, INPUT_PROP_DIRECT);
  if (place_ && !bit(prop, INPUT_PROP_ACCELEROMETER) && (bit(keys, BTN_TOUCH) || bit(keys, BTN_LEFT) || direct)) {
    ioctl(fd, EVIOCGABS(d.multi ? ABS_MT_POSITION_X : ABS_X), &d.ax); ioctl(fd, EVIOCGABS(d.multi ? ABS_MT_POSITION_Y : ABS_Y), &d.ay);
    /* A finger tool without "direct" is a touchpad. A mouse button on something that knows where it
       is makes it a pointer, as virtual machines have; what is left is glass. */
    d.kind = !direct && (bit(prop, INPUT_PROP_POINTER) || bit(keys, BTN_TOOL_FINGER)) ? PAD : !d.multi && bit(keys, BTN_LEFT) ? TABLET : TOUCH;
    if (d.multi) { struct input_absinfo at; if (ioctl(fd, EVIOCGABS(ABS_MT_SLOT), &at) == 0) d.slot = at.value; }
  } else if (bit(rel, REL_X) && bit(rel, REL_Y)) d.kind = MOUSE;
  else if (d.keys) d.kind = KEYS;
  else { close(fd); return; }
  static const char* const what[] = {"keyboard", "mouse", "tablet", "touchscreen", "touchpad"};
  dev[free_] = d;
  say("HEME input %s: %s%s", name, what[d.kind], d.multi ? ", many fingers" : "");
}
void input_scan(void) {
  DIR* d = opendir("/dev/input"); struct dirent* e;
  if (watch >= 0 && d) inotify_add_watch(watch, "/dev/input", IN_CREATE | IN_ATTRIB);
  if (!d) return;
  while ((e = readdir(d))) if (!strncmp(e->d_name, "event", 5)) add(e->d_name);
  closedir(d);
}
void input_open(void) {
  char want[32];
  for (int i = 0; i < DEVICES; i++) dev[i].fd = -1;
  if (setting("layout", want, sizeof want) || boot_option("heme.layout", want, sizeof want)) {
    if (!strcmp(want, "gb")) strcpy(want, "uk");
    for (size_t i = 0; i < sizeof layouts / sizeof *layouts; i++) if (!strcmp(layouts[i].name, want)) layout = &layouts[i];
  }
  /* /dev is watched too, since the first device makes /dev/input. */
  watch = inotify_init1(IN_NONBLOCK | IN_CLOEXEC);
  if (watch >= 0) inotify_add_watch(watch, "/dev", IN_CREATE);
  input_scan();
}

static double part(const struct input_absinfo* a, int v) { return a->maximum > a->minimum ? (double)(v - a->minimum) / (a->maximum - a->minimum) : 0; }

static void frame(device_t* d) {
  int x, y;
  switch (d->kind) {
    case KEYS: break;
    case MOUSE:
      if (d->dx != 0 || d->dy != 0) on_mouse_move(d->dx, d->dy);
      break;
    case TABLET:
      if (d->moved) { screen_from_panel(part(&d->ax, d->x), part(&d->ay, d->y), &x, &y); on_mouse_at(x, y); }
      break;
    case TOUCH:
      screen_from_panel(part(&d->ax, d->x), part(&d->ay, d->y), &x, &y);
      if (d->down != d->was_down) on_finger(d->down ? 0 : 2, x, y); else if (d->down && d->moved) on_finger(1, x, y);
      break;
    case PAD: {
      uint64_t now = now_ms();
      if (d->down && !d->was_down) { d->since = now; d->from_x = d->x; d->from_y = d->y; d->seen = false; }
      double w = d->ax.maximum - d->ax.minimum + 1.0, h = d->ay.maximum - d->ay.minimum + 1.0;
      if (d->down && d->seen && d->moved) on_mouse_move((d->x - d->last_x) / w * screen.w * 0.9, (d->y - d->last_y) / h * screen.h * 0.9);
      if (d->down) { d->last_x = d->x; d->last_y = d->y; d->seen = true; }
      else if (d->was_down && now - d->since < 220 && abs(d->x - d->from_x) < w / 40 && abs(d->y - d->from_y) < h / 30) { on_mouse_button(true); on_mouse_button(false); }
    }
  }
  if (d->button >= 0) on_mouse_button(d->button);
  if (d->menu) on_mouse_menu();
  for (; d->wheel > 0; d->wheel--) on_key(K_PGUP, 0);
  for (; d->wheel < 0; d->wheel++) on_key(K_PGDN, 0);
  d->was_down = d->down; d->moved = false; d->dx = d->dy = 0; d->button = -1; d->menu = false;
}
static void event(device_t* d, const struct input_event* e) {
  if (d->lost) { /* some events were dropped: let go of everything and go on from the next whole one */
    if (e->type == EV_SYN && e->code == SYN_REPORT) { d->lost = false; if (d->keys) clear_mods(); d->down = false; d->finger = -1; frame(d); }
    return;
  }
  if (e->type == EV_SYN) { if (e->code == SYN_DROPPED) d->lost = true; else if (e->code == SYN_REPORT) frame(d); return; }
  if (e->type == EV_REL) {
    if (e->code == REL_X) d->dx += e->value; else if (e->code == REL_Y) d->dy += e->value; else if (e->code == REL_WHEEL) d->wheel += e->value;
    return;
  }
  if (e->type == EV_SW) { if (e->code == SW_LID && e->value == 1) on_machine_key("sleep"); return; }
  if (e->type == EV_KEY) {
    if (e->code == BTN_LEFT) { if (e->value < 2) d->button = e->value; }
    else if (e->code == BTN_RIGHT) { if (e->value == 1) d->menu = true; }
    else if (e->code == BTN_TOUCH) { if (!d->multi) d->down = e->value; }
    else if (e->code < BTN_MISC || e->code >= KEY_OK) key(d, e->code, e->value);
    return;
  }
  if (e->type != EV_ABS) return;
  if (!d->multi) {
    if (e->code == ABS_X) { d->x = e->value; d->moved = true; } else if (e->code == ABS_Y) { d->y = e->value; d->moved = true; }
    return;
  }
  if (e->code == ABS_MT_SLOT) d->slot = e->value;
  else if (e->code == ABS_MT_TRACKING_ID) {
    if (e->value >= 0 && d->finger < 0) { d->finger = d->slot; d->down = true; }
    else if (e->value < 0 && d->finger == d->slot) { d->finger = -1; d->down = false; }
  } else if (d->slot == d->finger) {
    if (e->code == ABS_MT_POSITION_X) { d->x = e->value; d->moved = true; } else if (e->code == ABS_MT_POSITION_Y) { d->y = e->value; d->moved = true; }
  }
}

int input_poll(struct pollfd* p, int room) {
  int n = 0;
  if (watch >= 0 && n < room) p[n++] = (struct pollfd){watch, POLLIN, 0};
  for (int i = 0; i < DEVICES && n < room; i++) if (dev[i].fd >= 0) p[n++] = (struct pollfd){dev[i].fd, POLLIN, 0};
  return n;
}
bool input_read(const struct pollfd* p, int n) {
  bool used = false;
  for (int k = 0; k < n; k++) {
    if (!p[k].revents) continue;
    if (p[k].fd == watch) { char skip[4096]; while (read(watch, skip, sizeof skip) > 0) {} input_scan(); continue; }
    for (int i = 0; i < DEVICES; i++) if (dev[i].fd == p[k].fd) {
      struct input_event e[64]; ssize_t r;
      while ((r = read(dev[i].fd, e, sizeof e)) > 0) { used = true; for (size_t j = 0; j < r / sizeof *e; j++) event(&dev[i], &e[j]); }
      if (r == 0 || (r < 0 && errno != EAGAIN && errno != EINTR)) drop(&dev[i]);
      break;
    }
  }
  return used;
}
