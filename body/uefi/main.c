/* The bare-metal body. One source for x86-64, ARM64 and RISC-V: the firmware's own drivers
   give the screen, the keyboard, the clock and the disk, so it starts on any UEFI machine. */
#include "kernel.h"

typedef uint64_t UN;
typedef uint16_t C16;
typedef void* H;
typedef struct { uint32_t a; uint16_t b, c; uint8_t d[8]; } GUID;
typedef UN ST;
#define EFI_ERR(s) ((s) >> 63)
#if defined(__x86_64__)
#define API __attribute__((ms_abi))
#define ARCH "x86-64"
#elif defined(__aarch64__)
#define API
#define ARCH "arm64"
#else
#define API
#define ARCH "riscv64"
#endif

typedef struct { uint64_t sig; uint32_t rev, size, crc, res; } HDR;
typedef struct { uint16_t scan; C16 ch; } KEY;
typedef struct { KEY key; uint32_t shift; uint8_t toggle; } KEYX;
typedef struct TEXTIN { ST (API *reset)(struct TEXTIN*, uint8_t); ST (API *read)(struct TEXTIN*, KEY*); H event; } TEXTIN;
typedef struct TEXTINX { ST (API *reset)(struct TEXTINX*, uint8_t); ST (API *read)(struct TEXTINX*, KEYX*); H event; } TEXTINX;
typedef struct { uint16_t y; uint8_t mo, d, h, mi, s, p1; uint32_t ns; int16_t tz; uint8_t dl, p2; } TIME;
typedef struct {
  HDR hdr; ST (API *get_time)(TIME*, void*); void* a[9];
  void (API *reset)(uint32_t kind, ST, UN, void*);
} RT;
typedef struct {
  HDR hdr;
  void *raise, *restore;
  ST (API *alloc_pages)(uint32_t type, uint32_t mem, UN pages, uint64_t* at); void *free_pages, *memmap, *alloc_pool, *free_pool;
  ST (API *create_event)(uint32_t type, UN tpl, void* fn, void* ctx, H* ev);
  ST (API *set_timer)(H ev, uint32_t kind, uint64_t t100ns);
  ST (API *wait)(UN n, H* evs, UN* i);
  void *signal, *close_event, *check;
  void *install, *reinstall, *uninstall;
  ST (API *handle)(H, GUID*, void**); void *res, *regnotify, *locate_handle, *locate_path, *install_table;
  void *load, *start, *exit, *unload, *exit_bs;
  void *mono; ST (API *stall)(UN us); ST (API *watchdog)(UN, uint64_t, UN, C16*);
  void *connect, *disconnect, *open, *close, *open_info, *per_handle, *locate_buffer;
  ST (API *locate)(GUID*, void*, void**);
} BS;
typedef struct { HDR hdr; C16* vendor; uint32_t rev; H in_h; TEXTIN* in; H out_h; void* out; H err_h; void* err; RT* rt; BS* bs; } SYS;
typedef struct { uint32_t ver, w, h, fmt, mask[4], stride; } GMODE;
typedef struct { uint32_t max, mode; GMODE* info; UN info_size; uint64_t fb; UN fb_size; } GSTATE;
typedef struct GOP {
  ST (API *query)(struct GOP*, uint32_t, UN*, GMODE**); ST (API *set)(struct GOP*, uint32_t);
  ST (API *blt)(struct GOP*, void* buf, uint32_t op, UN sx, UN sy, UN dx, UN dy, UN w, UN h, UN delta); GSTATE* st;
} GOP;
typedef struct FILE_ {
  uint64_t rev; ST (API *open)(struct FILE_*, struct FILE_**, C16*, uint64_t mode, uint64_t attr); ST (API *close)(struct FILE_*);
  ST (API *del)(struct FILE_*); ST (API *read)(struct FILE_*, UN*, void*); ST (API *write)(struct FILE_*, UN*, void*);
  void *getpos, *setpos, *info, *setinfo; ST (API *flush)(struct FILE_*);
} FILE_;
typedef struct FS { uint64_t rev; ST (API *volume)(struct FS*, FILE_**); } FS;
typedef struct { uint32_t rev; H parent; SYS* sys; H device; } IMAGE;
typedef struct SERIAL { uint32_t rev; void *reset, *attr, *setc, *getc; ST (API *write)(struct SERIAL*, UN*, void*); } SERIAL;

static GUID g_gop = {0x9042a9de, 0x23dc, 0x4a38, {0x96, 0xfb, 0x7a, 0xde, 0xd0, 0x80, 0x51, 0x6a}};
static GUID g_inx = {0xdd9e7534, 0x7762, 0x4698, {0x8c, 0x14, 0xf5, 0x85, 0x17, 0xa6, 0x25, 0xaa}};
static GUID g_image = {0x5b1b31a1, 0x9562, 0x11d2, {0x8e, 0x3f, 0x00, 0xa0, 0xc9, 0x69, 0x72, 0x3b}};
static GUID g_fs = {0x964e5b22, 0x6459, 0x11d2, {0x8e, 0x39, 0x00, 0xa0, 0xc9, 0x69, 0x72, 0x3b}};
static GUID g_serial = {0xbb25cf6f, 0xf1d4, 0x11d2, {0x9a, 0x0c, 0x00, 0x90, 0x27, 0x3f, 0xc1, 0xfd}};

static SYS* sys;
static BS* bs;
static SERIAL* serial;
static FILE_* root;
static uint64_t hz, t0;
static kernel_t K;

static void say(const char* s) { if (serial) { UN n = str_len(s); serial->write(serial, &n, (void*)s); } }

static uint64_t ticks(void) {
#if defined(__x86_64__)
  uint32_t a, d; __asm__ volatile("lfence\nrdtsc" : "=a"(a), "=d"(d)); return (uint64_t)d << 32 | a;
#elif defined(__aarch64__)
  uint64_t t; __asm__ volatile("isb\nmrs %0, cntvct_el0" : "=r"(t)); return t;
#else
  uint64_t t; __asm__ volatile("rdtime %0" : "=r"(t)); return t;
#endif
}
static uint64_t ms(void) { uint64_t t = ticks() - t0; return t / hz * 1000 + t % hz * 1000 / hz; }

static uint64_t wall(void) {
  TIME t;
  if (EFI_ERR(sys->rt->get_time(&t, 0)) || t.y < 1970) return 0;
  int64_t y = t.y - (t.mo <= 2), era = y / 400, yoe = y - era * 400;
  int64_t doy = (153 * (t.mo + (t.mo > 2 ? -3 : 9)) + 2) / 5 + t.d - 1;
  int64_t days = era * 146097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719468;
  return (uint64_t)(days * 86400 + t.h * 3600 + t.mi * 60 + t.s) * 1000;
}

/* The ledger is kept twice, each copy numbered. A save replaces the older one, so losing
   power while saving still leaves the other. */
static C16* const names[2] = {u"\\heme-a.ledger", u"\\heme-b.ledger"};
static uint64_t seq;
static uint8_t* disk;
static size_t disk_cap;

static bool read_copy(int i, uint64_t* number, size_t* len) {
  FILE_* f;
  if (!root || EFI_ERR(root->open(root, &f, names[i], 1, 0))) return false;
  UN n = disk_cap;
  ST s = f->read(f, &n, disk);
  f->close(f);
  if (EFI_ERR(s) || n < 16 || memcmp(disk, "HEMELOG1", 8)) return false;
  memcpy(number, disk + 8, 8);
  *len = n - 16;
  return true;
}

static bool write_copy(const uint8_t* data, size_t len) {
  if (!root || len + 16 > disk_cap) return false;
  seq++;
  FILE_* f;
  C16* name = names[seq & 1];
  if (!EFI_ERR(root->open(root, &f, name, 3, 0))) f->del(f); /* a shorter ledger must not keep an old tail */
  if (EFI_ERR(root->open(root, &f, name, 3ull | 1ull << 63, 0))) return false;
  memcpy(disk, "HEMELOG1", 8); memcpy(disk + 8, &seq, 8); memcpy(disk + 16, data, len);
  UN n = len + 16;
  bool ok = !EFI_ERR(f->write(f, &n, disk)) && n == len + 16;
  f->flush(f);
  f->close(f);
  return ok;
}

static void* pages(size_t bytes) {
  uint64_t at = 0;
  return EFI_ERR(bs->alloc_pages(0, 2, (bytes + 4095) / 4096, &at)) ? 0 : (void*)at;
}

static uint32_t scan_key(uint16_t s) {
  static const uint32_t map[] = {0, K_UP, K_DOWN, K_RIGHT, K_LEFT, K_HOME, K_END, 0, K_DELETE, K_PGUP, K_PGDN};
  if (s <= 10) return map[s];
  if (s >= 0x0b && s <= 0x16) return K_F0 + s - 0x0a;
  return s == 0x17 ? 27 : 0;
}

static void off(void) { sys->rt->reset(2, 0, 0, 0); for (;;) bs->stall(1000000); }

/* Restarts a trapped kernel from the newest ledger. */
static void revive(void) {
  char line[160]; char* o = put_str(line, "HEME kernel trapped: ");
  o = put_str(o, K.trap ? K.trap : "?"); put_str(o, "; restarting from the ledger\r\n");
  say(line);
  uint64_t a = ticks();
  if (kernel_hopeless(&K, ms())) { say("HEME keeps crashing, stopping here; the ledger is untouched\r\n"); bs->stall(5000000); off(); }
  if (!kernel_start(&K, wall(), true, 0)) { say("HEME restart failed\r\n"); off(); }
  o = put_str(line, "HEME restarted in "); o = put_num(o, (ticks() - a) * 1000000 / hz); put_str(o, " us\r\n");
  say(line);
}
#define TRY(call) do { if (!(call)) revive(); } while (0)

ST API efi_main(H image, SYS* st) {
  sys = st; bs = st->bs;
  uint64_t start = ticks();
  bs->watchdog(0, 0, 0, 0);
  bs->stall(20000);
  hz = (ticks() - start) * 50; t0 = start;
  bs->locate(&g_serial, 0, (void**)&serial);
  say("\r\nHEME body: UEFI " ARCH "\r\n");

  GOP* gop;
  if (EFI_ERR(bs->handle(st->out_h, &g_gop, (void**)&gop)) && EFI_ERR(bs->locate(&g_gop, 0, (void**)&gop))) { say("HEME: this machine has no screen\r\n"); return 1; }
  uint32_t w = gop->st->info->w, h = gop->st->info->h, scale = w >= 2400 ? 2 : 1;
  TEXTINX* inx = 0;
  bs->handle(st->in_h, &g_inx, (void**)&inx);
  IMAGE* img; FS* fs;
  if (!EFI_ERR(bs->handle(image, &g_image, (void**)&img)) && !EFI_ERR(bs->handle(img->device, &g_fs, (void**)&fs)))
    if (EFI_ERR(fs->volume(fs, &root))) root = 0;

  uint32_t stride = w;
  disk_cap = LEDGER_MAX + 16;
  K.arena_size = (48u << 20) + (size_t)w * h * 4;
  K.arena = pages(K.arena_size); K.saved_cap = LEDGER_MAX; K.saved = pages(K.saved_cap); disk = pages(disk_cap);
  if (!K.arena || !K.saved || !disk) { say("HEME: not enough memory\r\n"); return 1; }
  K.name = "UEFI " ARCH; K.cols = w / (10 * scale); K.rows = h / (20 * scale);

  char line[200]; char* o;
  uint64_t hash = 0, a = ticks();
  FILE_* marker;
  if (root && !EFI_ERR(root->open(root, &marker, u"\\heme-selftest", 1, 0))) {
    marker->close(marker);
  if (kernel_selftest(&K, &hash)) {
    o = put_str(line, "HEME selftest "); o = put_hex(o, hash); o = put_str(o, " in "); o = put_num(o, (ticks() - a) * 1000 / hz); put_str(o, " ms\r\n");
  } else put_str(put_str(put_str(line, "HEME selftest trapped: "), K.trap), "\r\n");
  say(line);
  }

  /* Newest copy first; if it is damaged, the other one. */
  uint64_t num[2] = {0, 0}; size_t len[2] = {0, 0};
  bool have[2] = {read_copy(0, &num[0], &len[0]), read_copy(1, &num[1], &len[1])};
  int order[2] = {num[1] > num[0], num[1] <= num[0]};
  seq = num[0] > num[1] ? num[0] : num[1];
  uint32_t result = 0;
  a = ticks();
  bool up = false;
  for (int i = 0; i < 2 && !up; i++) {
    int c = order[i];
    if (!have[c] || !read_copy(c, &num[c], &len[c])) continue;
    memcpy(K.saved, disk + 16, len[c]);
    K.saved_len = len[c];
    up = kernel_start(&K, wall(), false, &result) && result == 1;
    if (!up) { put_str(put_str(line, "HEME: a saved ledger is damaged, trying the other copy"), "\r\n"); say(line); }
  }
  if (!up) { if (!have[0] && !have[1]) K.saved_len = 0; TRY(kernel_start(&K, wall(), false, &result)); }
  TRY(kernel_pixels(&K, stride * h));

  static H evs[2]; UN hit;
  bs->create_event(0x80000000u, 0, 0, 0, &evs[0]);
  bs->set_timer(evs[0], 1, 160000);
  evs[1] = inx ? inx->event : st->in->event;
  uint32_t black = 0;
  gop->blt(gop, &black, 0, 0, 0, 0, 0, w, h, 0);

  bool first = true, dirty = false; uint64_t saved_at = 0; uint32_t fails = 0;
  for (;;) {
    for (int n = 0; n < 32; n++) {
      uint32_t code = 0, mods = 0;
      if (inx) {
        KEYX k = {{0, 0}, 0, 0};
        if (EFI_ERR(inx->read(inx, &k))) break;
        code = k.key.scan ? scan_key(k.key.scan) : k.key.ch;
        if (k.shift >> 31) mods = (k.shift & 3 ? M_SHIFT : 0) | (k.shift & 12 ? M_CTRL : 0) | (k.shift & 0x30 ? M_ALT : 0) | (k.shift & 0xc0 ? M_SUPER : 0);
      } else {
        KEY k;
        if (EFI_ERR(st->in->read(st->in, &k))) break;
        code = k.scan ? scan_key(k.scan) : k.ch;
      }
      if (mods & M_ALT && code >= 'A' && code <= 'Z') code += 32;
      if (code) TRY(kernel_key(&K, code, mods));
    }
    uint32_t want = 0, rows = 0;
    TRY(kernel_tick(&K, ms() + 1, &want));
    if (!K.px) TRY(kernel_pixels(&K, stride * h)); /* a restart starts with fresh memory */
    TRY(kernel_paint(&K, stride, scale, 0, &rows));
    if (rows && K.px) {
      uint32_t y0 = (rows >> 16) * 20 * scale, y1 = (rows & 0xffff) * 20 * scale;
      gop->blt(gop, kernel_at(&K, K.px), 2, 0, y0, 0, y0, K.cols * 10 * scale, y1 - y0, stride * 4);
      if (first) {
        first = false;
        o = put_str(line, "HEME desktop up "); o = put_num(o, w); *o++ = 'x'; o = put_num(o, h); o = put_str(o, ", ledger ");
        o = put_str(o, result == 1 ? "restored" : result ? "damaged" : "new"); o = put_str(o, ", "); o = put_num(o, (ticks() - a) * 1000000 / hz); put_str(o, " us from load to picture\r\n");
        say(line);
      }
    }
    if (want & WANT_SAVE) {
      /* Memory now, disk at most once a second. */
      TRY(kernel_save(&K));
      dirty = true;
    }
    if (dirty && (ms() - saved_at > 1000 || want & WANT_OFF)) {
      dirty = false; saved_at = ms();
      if (!write_copy(K.saved, K.saved_len) && !fails++) { say("HEME: this disk can't be written, so nothing is kept\r\n"); TRY(kernel_note(&K, "This disk can't be written. Changes will be lost at power off.")); }
    }
    if (want & WANT_OFF) { say("HEME off\r\n"); off(); }
    bs->wait(2, evs, &hit);
  }
}
