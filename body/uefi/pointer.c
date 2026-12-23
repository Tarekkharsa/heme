/* Mouse, tablet and touch screen, and the arrow on the screen. The firmware's own pointer
   protocols come first. Many firmwares only have a keyboard driver, so this also reads USB
   mice itself through the firmware's USB. */
#include "body.h"

typedef struct { uint64_t x, y, z; uint32_t buttons; } ABSSTATE;
typedef struct { uint64_t x0, y0, z0, x1, y1, z1; uint32_t attr; } ABSMODE;
typedef struct ABS { void* reset; ST (API *state)(struct ABS*, ABSSTATE*); H event; ABSMODE* mode; } ABS;
typedef struct { int32_t x, y, z; uint8_t left, right; } RELSTATE;
typedef struct { uint64_t x, y, z; uint8_t left, right; } RELMODE;
typedef struct REL { void* reset; ST (API *state)(struct REL*, RELSTATE*); H event; RELMODE* mode; } REL;
typedef struct { uint8_t type, code; uint16_t value, index, length; } USBASK;
typedef struct USB {
  ST (API *control)(struct USB*, USBASK*, uint32_t way, uint32_t ms, void*, UN, uint32_t*); void* bulk;
  ST (API *listen)(struct USB*, uint8_t end, uint8_t on, UN gap, UN len, void* fn, void* ctx);
  void *sync, *iso, *aiso;
  ST (API *device)(struct USB*, uint8_t[18]); void* config; ST (API *interface)(struct USB*, uint8_t[9]); ST (API *endpoint)(struct USB*, uint8_t, uint8_t[8]);
} USB;

static GUID g_abs = {0x8d59d32b, 0xc655, 0x4ae9, {0x9b, 0x15, 0xf2, 0x59, 0x04, 0x99, 0x2a, 0x43}};
static GUID g_rel = {0x31878c87, 0x0b75, 0x11d5, {0x9a, 0x4f, 0x00, 0x90, 0x27, 0x3f, 0xc1, 0x4d}};
static GUID g_usb = {0x2b2f68d6, 0x0cd2, 0x44cf, {0x8e, 0x8b, 0xbb, 0xa2, 0x0b, 0x1b, 0x5b, 0x75}};

enum { DEVICES = 12, REPORTS = 64 };
typedef struct { H h; enum { NONE, ABSOLUTE, RELATIVE, MOUSE, TABLET } kind; ABSSTATE last; bool down, other, seen; volatile bool lost; uint8_t end; } DEVICE;
static DEVICE dev[DEVICES];

/* USB reports come in between two pictures. They are kept in order, so a quick click is not lost. */
typedef struct { DEVICE* d; uint8_t b[6]; } REPORT;
static REPORT ring[REPORTS]; static volatile uint32_t ring_in, ring_out;

static uint32_t wide, high, cell = 10, scale = 1; /* the pixels the arrow may be on */
static int64_t px, py, rest_x, rest_y;
static bool shown, moved, down;
static uint32_t cell_x, cell_y;
static int64_t was_x, was_y; static bool was_shown;

static void API report(void* data, UN len, void* ctx, uint32_t status) {
  DEVICE* d = ctx; const uint8_t* b = data;
  if (status || !b) { d->lost = true; return; }
  if (len < 3 || (d->kind == TABLET && len < 5)) return;
  uint32_t at = ring_in;
  if (at - ring_out >= REPORTS) return;
  REPORT* r = &ring[at % REPORTS];
  r->d = d;
  for (UN i = 0; i < 6; i++) r->b[i] = i < len ? b[i] : 0;
  __atomic_store_n(&ring_in, at + 1, __ATOMIC_RELEASE);
}

static bool known(H h) { for (int i = 0; i < DEVICES; i++) if (dev[i].kind && dev[i].h == h) return true; return false; }
static DEVICE* room(H h, int kind) {
  for (int i = 0; i < DEVICES; i++) if (!dev[i].kind) { dev[i] = (DEVICE){.h = h, .kind = kind}; return &dev[i]; }
  return 0;
}

static void add_usb(H h) {
  USB* u; void* taken; uint8_t face[9], id[18], end[8]; uint32_t st;
  if (!EFI_ERR(bs->handle(h, &g_abs, &taken)) || !EFI_ERR(bs->handle(h, &g_rel, &taken))) return; /* the firmware drives it */
  if (EFI_ERR(bs->handle(h, &g_usb, (void**)&u)) || EFI_ERR(u->interface(u, face)) || face[5] != 3 || EFI_ERR(u->device(u, id))) return;
  bool mouse = face[6] == 1 && face[7] == 2;                                   /* any mouse, in its simple mode */
  bool tablet = !face[6] && id[8] == 0x27 && id[9] == 6 && id[10] == 1 && !id[11]; /* QEMU's; its keyboard has the same number but is a boot device */
  if (!mouse && !tablet) return;
  for (uint8_t i = 0; i < face[4]; i++) {
    if (EFI_ERR(u->endpoint(u, i, end)) || !(end[2] & 0x80) || (end[3] & 3) != 3) continue;
    DEVICE* d = room(h, mouse ? MOUSE : TABLET);
    if (!d) return;
    d->end = end[2];
    USBASK simple = {0x21, 11, 0, face[2], 0}, quiet = {0x21, 10, 0, face[2], 0};
    if (mouse) u->control(u, &simple, 2, 100, 0, 0, &st);
    u->control(u, &quiet, 2, 100, 0, 0, &st); /* speak only when something changed */
    if (EFI_ERR(u->listen(u, d->end, 1, 8, end[4] | (end[5] & 7) << 8, report, d))) d->kind = NONE;
    return;
  }
}

static void look(void) {
  static GUID* const kinds[2] = {&g_abs, &g_rel};
  H* list;
  for (int k = 0; k < 2; k++) {
    UN n = handles(kinds[k], &list);
    /* The console's own handle gathers the others, and is there even without any. */
    for (UN i = 0; i < n; i++) if (!known(list[i]) && (list[i] != sys->in_h || n == 1)) room(list[i], k ? RELATIVE : ABSOLUTE);
    if (n) bs->free_pool(list);
  }
  UN n = handles(&g_usb, &list);
  for (UN i = 0; i < n; i++) if (!known(list[i])) add_usb(list[i]);
  if (n) bs->free_pool(list);
}

static void tell(uint32_t kind) { TRY(kernel_pointer(&K, kind, cell_x, cell_y)); }

/* The pointer is here now, with this device's button up or down. */
static void put(DEVICE* d, int64_t x, int64_t y, bool pressed) {
  x = x < 0 ? 0 : x >= wide ? wide - 1 : x; y = y < 0 ? 0 : y >= high ? high - 1 : y;
  if (x != px || y != py || !shown) { px = x; py = y; shown = moved = true; }
  uint32_t cx = (uint32_t)x / cell, cy = (uint32_t)y / (2 * cell);
  bool other = cx != cell_x || cy != cell_y;
  cell_x = cx; cell_y = cy;
  d->down = pressed;
  bool any = false;
  for (int i = 0; i < DEVICES; i++) any = any || (dev[i].kind && dev[i].down);
  if (down && other) tell(1);
  if (any != down) { down = any; tell(any ? 0 : 2); }
}
/* The right button asks for the menu, once for each press. */
static void menu(DEVICE* d, bool pressed) { if (pressed && !d->other) tell(4); d->other = pressed; }
static void push(DEVICE* d, int64_t dx, int64_t dy, bool pressed) { put(d, px + dx * scale, py + dy * scale, pressed); }

void pointer_poll(uint32_t size) {
  static uint64_t look_at;
  cell = size; scale = size < 20 ? 1 : 2; wide = K.cols * size; high = K.rows * 2 * size;
  if (!shown && !px) { px = wide / 2; py = high / 2; }
  if (ms() >= look_at) { look(); look_at = ms() + 2000; }
  while (ring_out != ring_in) {
    REPORT r = ring[ring_out % REPORTS];
    __atomic_store_n(&ring_out, ring_out + 1, __ATOMIC_RELEASE);
    if (r.d->kind == MOUSE) push(r.d, (int8_t)r.b[1], (int8_t)r.b[2], r.b[0] & 1);
    if (r.d->kind == TABLET) put(r.d, (int64_t)(r.b[1] | r.b[2] << 8) * wide / 32768, (int64_t)(r.b[3] | r.b[4] << 8) * high / 32768, r.b[0] & 1);
    if (r.d->kind == MOUSE || r.d->kind == TABLET) menu(r.d, r.b[0] & 2);
  }
  for (int i = 0; i < DEVICES; i++) {
    DEVICE* d = &dev[i]; void* p;
    if (!d->kind) continue;
    /* Asked for again each time: whatever was unplugged is gone from here too. */
    GUID* g = d->kind == ABSOLUTE ? &g_abs : d->kind == RELATIVE ? &g_rel : &g_usb;
    bool gone = EFI_ERR(bs->handle(d->h, g, &p));
    if (gone || d->lost) {
      if (!gone) ((USB*)p)->listen(p, d->end, 0, 0, 0, 0, 0);
      bool held = d->down;
      if (held) put(d, px, py, false);
      d->kind = NONE;
    } else if (d->kind == ABSOLUTE) {
      ABS* a = p; ABSSTATE v; ABSMODE* m = a->mode;
      if (EFI_ERR(a->state(a, &v)) || m->x1 <= m->x0 || m->y1 <= m->y0) continue;
      if (d->seen && v.x == d->last.x && v.y == d->last.y && v.buttons == d->last.buttons) continue;
      bool rest = !d->seen && v.x == m->x0 && v.y == m->y0 && !v.buttons; /* how a device looks that nobody has touched */
      d->seen = true; d->last = v;
      if (rest) continue;
      if (v.x < m->x0) v.x = m->x0;
      if (v.y < m->y0) v.y = m->y0;
      put(d, (int64_t)((v.x - m->x0) * wide / (m->x1 - m->x0)), (int64_t)((v.y - m->y0) * high / (m->y1 - m->y0)), v.buttons & 1);
      menu(d, v.buttons & 2);
    } else if (d->kind == RELATIVE) {
      REL* r = p; RELSTATE v;
      if (EFI_ERR(r->state(r, &v))) continue;
      /* Counts per millimetre differ a lot between firmwares; 8 of them make 8 pixels. */
      int64_t rx = r->mode->x ? (int64_t)r->mode->x : 8, ry = r->mode->y ? (int64_t)r->mode->y : 8;
      rest_x += (int64_t)v.x * 8; rest_y += (int64_t)v.y * 8;
      int64_t dx = rest_x / rx, dy = rest_y / ry;
      rest_x -= dx * rx; rest_y -= dy * ry;
      if (v.x || v.y || v.left != d->down) push(d, dx, dy, v.left);
      menu(d, v.right);
    }
  }
}

bool pointer_moved(void) { return moved; }

/* X is the edge, o the inside. */
static const char arrow[17][12] = {
  "X", "XX", "XoX", "XooX", "XoooX", "XooooX", "XoooooX", "XooooooX", "XoooooooX", "XooooooooX", "XoooooXXXX",
  "XooXooX", "XoX XooX", "XX  XooX", "X    XooX", "     XooX", "      XX"};
enum { ARROW_W = 11, ARROW_H = 17 };

static void rows(GOP* gop, uint32_t* p, uint32_t stride, int64_t x, int64_t y) {
  int64_t w = ARROW_W * scale, h = ARROW_H * scale;
  if (w > wide - x) w = wide - x;
  if (h > high - y) h = high - y;
  gop->blt(gop, p, 2, (UN)x, (UN)y, (UN)x, (UN)y, (UN)w, (UN)h, stride * 4);
}

void pointer_blt(GOP* gop, uint32_t* p, uint32_t stride, uint32_t size, uint32_t y0, uint32_t y1) {
  uint32_t s = scale;
  static uint32_t under[ARROW_W * 2 * ARROW_H * 2];
  uint32_t n = 0;
  /* The arrow goes into the picture just for the copy, so it is never seen half drawn. */
  #define EACH(DO) for (uint32_t j = 0; j < ARROW_H * s; j++) for (uint32_t i = 0; i < ARROW_W * s; i++) \
    if (py + j < high && px + i < wide) { uint32_t* at = &p[(py + j) * stride + px + i]; DO; }
  if (shown) EACH(char c = arrow[j / s][i / s]; under[n++] = *at; if (c == 'X') *at = 0x101010; if (c == 'o') *at = 0xffffff)
  if (y1 > y0) gop->blt(gop, p, 2, 0, y0, 0, y0, K.cols * size, y1 - y0, stride * 4);
  if (moved) {
    if (was_shown) rows(gop, p, stride, was_x, was_y);
    rows(gop, p, stride, px, py);
    was_x = px; was_y = py; was_shown = true; moved = false;
  }
  n = 0;
  if (shown) EACH(*at = under[n++])
}
