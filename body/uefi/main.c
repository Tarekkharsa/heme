/* The bare-metal body. One source for x86-64, ARM64 and RISC-V: the firmware's own drivers
   give the screen, the keyboard, the clock and the disk, so it starts on any UEFI machine. */
#include "body.h"

static GUID g_gop = {0x9042a9de, 0x23dc, 0x4a38, {0x96, 0xfb, 0x7a, 0xde, 0xd0, 0x80, 0x51, 0x6a}};
static GUID g_inx = {0xdd9e7534, 0x7762, 0x4698, {0x8c, 0x14, 0xf5, 0x85, 0x17, 0xa6, 0x25, 0xaa}};
static GUID g_image = {0x5b1b31a1, 0x9562, 0x11d2, {0x8e, 0x3f, 0x00, 0xa0, 0xc9, 0x69, 0x72, 0x3b}};
GUID g_fs = {0x964e5b22, 0x6459, 0x11d2, {0x8e, 0x39, 0x00, 0xa0, 0xc9, 0x69, 0x72, 0x3b}};
static GUID g_serial = {0xbb25cf6f, 0xf1d4, 0x11d2, {0x9a, 0x0c, 0x00, 0x90, 0x27, 0x3f, 0xc1, 0xfd}};

static GUID g_rng = {0x3152bca5, 0xeade, 0x433d, {0x86, 0x2e, 0xc0, 0x1c, 0xdc, 0x29, 0x1f, 0x44}};
static GUID g_pci = {0x4cf5b200, 0x68b8, 0x4ca5, {0x9e, 0xec, 0xb2, 0x3e, 0x3f, 0x50, 0x02, 0x9a}};
/* The firmware's name for "a clock pretending to be random". */
static GUID g_unsafe = {0x869f728c, 0x409d, 0x4ab4, {0xac, 0x03, 0x71, 0xd3, 0x09, 0xc1, 0xb3, 0xf4}};

SYS* sys;
BS* bs;
kernel_t K;
static SERIAL* serial;
FILE_* root;
IMAGE* image;
static uint64_t hz, t0;

void say(const char* s) { if (serial) { UN n = str_len(s); serial->write(serial, &n, (void*)s); } }

static uint64_t ticks(void) {
#if defined(__x86_64__)
  uint32_t a, d; __asm__ volatile("lfence\nrdtsc" : "=a"(a), "=d"(d)); return (uint64_t)d << 32 | a;
#elif defined(__aarch64__)
  uint64_t t; __asm__ volatile("isb\nmrs %0, cntvct_el0" : "=r"(t)); return t;
#else
  uint64_t t; __asm__ volatile("rdtime %0" : "=r"(t)); return t;
#endif
}
uint64_t ms(void) { uint64_t t = ticks() - t0; return t / hz * 1000 + t % hz * 1000 / hz; }

UN handles(GUID* g, H** list) {
  UN n = 0;
  return EFI_ERR(bs->locate_buffer(2, g, 0, &n, list)) ? 0 : n;
}

void wake(uint32_t pci_class) {
  typedef struct PCI { void* a[6]; ST (API *read)(struct PCI*, uint32_t width, uint32_t at, UN n, void*); } PCI;
  H* list; UN n = handles(&g_pci, &list);
  for (UN i = 0; i < n; i++) {
    PCI* p; uint32_t v = 0;
    if (!EFI_ERR(bs->handle(list[i], &g_pci, (void**)&p)) && !EFI_ERR(p->read(p, 2, 8, 1, &v)) && v >> 24 == pci_class) bs->connect(list[i], 0, 0, true);
  }
  if (n) bs->free_pool(list);
}

uint64_t wall(void) {
  TIME t;
  if (EFI_ERR(sys->rt->get_time(&t, 0)) || t.y < 1970) return 0;
  int64_t y = t.y - (t.mo <= 2), era = y / 400, yoe = y - era * 400;
  int64_t doy = (153 * (t.mo + (t.mo > 2 ? -3 : 9)) + 2) / 5 + t.d - 1;
  int64_t days = era * 146097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719468;
  return (uint64_t)(days * 86400 + t.h * 3600 + t.mi * 60 + t.s) * 1000;
}

/* Minutes east of UTC. The firmware counts westward, and 2047 means it was never told. */
static int32_t zone(void) {
  TIME t;
  return EFI_ERR(sys->rt->get_time(&t, 0)) || t.tz < -1440 || t.tz > 1440 ? 0 : -t.tz;
}

/* One random number from the processor's own source, if it has one. */
#if defined(__x86_64__)
static void cpuid(uint32_t leaf, uint32_t r[4]) { __asm__ volatile("cpuid" : "=a"(r[0]), "=b"(r[1]), "=c"(r[2]), "=d"(r[3]) : "a"(leaf), "c"(0)); }
static bool cpu_random(uint64_t* v) {
  uint32_t r[4]; bool seeder = false; uint8_t ok = 0;
  cpuid(0, r);
  uint32_t top = r[0];
  if (top >= 7) { cpuid(7, r); seeder = r[1] >> 18 & 1; }
  cpuid(1, r);
  for (int i = 0; i < 1000 && seeder && !ok; i++) __asm__ volatile("rdseed %0\nsetc %1\npause" : "=r"(*v), "=qm"(ok) : : "cc");
  for (int i = 0; i < 100 && r[2] >> 30 & 1 && !ok; i++) __asm__ volatile("rdrand %0\nsetc %1" : "=r"(*v), "=qm"(ok) : : "cc");
  return ok;
}
#elif defined(__aarch64__)
static bool cpu_random(uint64_t* v) {
  uint64_t have, ok = 0;
  __asm__ volatile("mrs %0, id_aa64isar0_el1" : "=r"(have));
  for (int i = 0; i < 100 && have >> 60 && !ok; i++) __asm__ volatile("mrs %0, s3_3_c2_c4_0\ncset %1, ne" : "=r"(*v), "=r"(ok) : : "cc"); /* RNDR */
  return ok;
}
#else
static bool cpu_random(uint64_t* v) { (void)v; return false; }
#endif

static bool alike(const uint64_t v[4]) { return v[0] == v[1] && v[1] == v[2] && v[2] == v[3]; }

const char* random32(uint8_t out[32]) {
  const char* from = 0;
  uint64_t v[4] = {0};
  H* list; UN n = handles(&g_rng, &list);
  for (UN i = 0; i < n && !from; i++) {
    RNG* rng; static GUID kinds[16]; UN size = sizeof kinds;
    if (EFI_ERR(bs->handle(list[i], &g_rng, (void**)&rng))) continue;
    if (EFI_ERR(rng->info(rng, &size, kinds))) continue;
    for (UN k = 0; k < size / sizeof(GUID) && !from; k++)
      if (memcmp(&kinds[k], &g_unsafe, sizeof(GUID)) && !EFI_ERR(rng->get(rng, &kinds[k], 32, (uint8_t*)v)) && !alike(v)) from = "firmware";
  }
  if (n) bs->free_pool(list);
  if (!from && cpu_random(&v[0]) && cpu_random(&v[1]) && cpu_random(&v[2]) && cpu_random(&v[3]) && !alike(v)) from = "processor";
  if (from) memcpy(out, v, 32);
  return from;
}

/* Without true randomness the kernel gets none, and then there is no circle. */
static const char* seed(void) {
  const char* from = random32(K.seed);
  K.seeded = from != 0;
  return from;
}

/* The ledger is kept twice, each copy numbered. A save replaces the older one, so losing
   power while saving still leaves the other. */
static C16* names[2] = {u"\\heme-a.ledger", u"\\heme-b.ledger"};
static C16* const installed[2] = {u"\\EFI\\heme\\heme-a.ledger", u"\\EFI\\heme\\heme-b.ledger"};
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

void* pages(size_t bytes) {
  uint64_t at = 0;
  return EFI_ERR(bs->alloc_pages(0, 2, (bytes + 4095) / 4096, &at)) ? 0 : (void*)at;
}

static uint32_t scan_key(uint16_t s) {
  static const uint32_t map[] = {0, K_UP, K_DOWN, K_RIGHT, K_LEFT, K_HOME, K_END, 0, K_DELETE, K_PGUP, K_PGDN};
  if (s <= 10) return map[s];
  if (s >= 0x0b && s <= 0x16) return K_F0 + s - 0x0a;
  return s == 0x17 ? 27 : 0;
}

/* An invitation left on the disk. It holds a secret, so it is used once, then wiped and deleted. */
static void join(void) {
  static char text[4097];
  static C16 name[] = u"\\heme-join";
  FILE_* f; bool kept = false;
  if (!K.seeded || !root) return; /* no circle can be joined without a seed, so the file stays for later */
  if (EFI_ERR(root->open(root, &f, name, 3, 0))) { if (EFI_ERR(root->open(root, &f, name, 1, 0))) return; kept = true; }
  UN size = sizeof text - 1;
  if (EFI_ERR(f->read(f, &size, text))) { say("HEME: the invitation can't be read\r\n"); f->close(f); return; }
  UN n = size;
  while (n && (uint8_t)text[n - 1] <= ' ') n--;
  text[n] = 0;
  if (n) TRY(kernel_join(&K, text));
  memset(text, 0, sizeof text);
  if (!kept && !EFI_ERR(f->setpos(f, 0))) { f->write(f, &size, text); f->flush(f); }
  if (kept) f->close(f); else kept = f->del(f) != 0;
  say(kept ? "HEME: invitation read, but this disk would not delete it\r\n" : "HEME: invitation read and deleted\r\n");
}

static void off(void) { link_stop(); sys->rt->reset(2, 0, 0, 0); for (;;) bs->stall(1000000); }

/* Restarts a trapped kernel from the newest ledger. */
void revive(void) {
  char line[160]; char* o = put_str(line, "HEME kernel trapped: ");
  o = put_str(o, K.trap ? K.trap : "?"); put_str(o, "; restarting from the ledger\r\n");
  say(line);
  uint64_t a = ticks();
  if (kernel_hopeless(&K, ms())) { say("HEME keeps crashing, stopping here; the ledger is untouched\r\n"); bs->stall(5000000); off(); }
  seed(); /* the same randomness must not be used twice */
  if (!kernel_start(&K, wall(), true, 0)) { say("HEME restart failed\r\n"); off(); }
  o = put_str(line, "HEME restarted in "); o = put_num(o, (ticks() - a) * 1000000 / hz); put_str(o, " us\r\n");
  say(line);
  link_forget();
}

ST API efi_main(H self, SYS* st) {
  sys = st; bs = st->bs;
  uint64_t start = ticks();
  bs->watchdog(0, 0, 0, 0);
  bs->stall(20000);
  hz = (ticks() - start) * 50; t0 = start;
  bs->locate(&g_serial, 0, (void**)&serial);
  say("\r\nHEME body: UEFI " ARCH "\r\n");

  GOP* gop;
  if (EFI_ERR(bs->handle(st->out_h, &g_gop, (void**)&gop)) && EFI_ERR(bs->locate(&g_gop, 0, (void**)&gop))) { say("HEME: this machine has no screen\r\n"); return 1; }
  uint32_t w = gop->st->info->w, h = gop->st->info->h, plain = w >= 2400 ? 20 : 10, cell = plain, letters = 0;
  TEXTINX* inx = 0;
  bs->handle(st->in_h, &g_inx, (void**)&inx);
  FS* fs; FILE_* mark;
  if (EFI_ERR(bs->handle(self, &g_image, (void**)&image))) image = 0;
  if (image && !EFI_ERR(bs->handle(image->device, &g_fs, (void**)&fs)))
    if (EFI_ERR(fs->volume(fs, &root))) root = 0;
  /* On a disk it was installed to, Heme keeps to its own folder. */
  if (root && !EFI_ERR(root->open(root, &mark, u"\\EFI\\heme", 1, 0))) { mark->close(mark); names[0] = installed[0]; names[1] = installed[1]; }
  if (root && !EFI_ERR(root->open(root, &mark, u"\\heme-install", 1, 0))) { mark->close(mark); install(); }

  uint32_t stride = w;
  disk_cap = LEDGER_MAX + 16;
  K.arena_size = (48u << 20) + (size_t)w * h * 4;
  K.arena = pages(K.arena_size); K.saved_cap = LEDGER_MAX; K.saved = pages(K.saved_cap); disk = pages(disk_cap);
  if (!K.arena || !K.saved || !disk) { say("HEME: not enough memory\r\n"); return 1; }
  K.name = "UEFI " ARCH; K.powers = POWER_LETTERS; K.cols = w / cell; K.rows = h / (2 * cell);

  K.zone = zone();
  char line[200]; char* o;
  const char* from = seed();
  if (from) { put_str(put_str(put_str(line, "HEME seed from the "), from), "\r\n"); say(line); }
  else say("HEME: no source of randomness here, so no circle\r\n");
  uint64_t hash = 0, a = ticks();
  if (root && !EFI_ERR(root->open(root, &mark, u"\\heme-selftest", 1, 0))) {
    mark->close(mark);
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
  join();

  static H evs[2]; UN hit;
  bs->create_event(0x80000000u, 0, 0, 0, &evs[0]);
  bs->set_timer(evs[0], 1, 160000);
  evs[1] = inx ? inx->event : st->in->event;
  uint32_t black = 0;
  gop->blt(gop, &black, 0, 0, 0, 0, 0, w, h, 0);

  bool first = true, setup = false, dirty = false; uint64_t saved_at = 0; uint32_t fails = 0;
  for (;;) {
    for (int n = 0; n < 32; n++) {
      uint32_t code = 0, mods = 0;
      if (inx) {
        KEYX k = {{0, 0}, 0, 0};
        if (EFI_ERR(inx->read(inx, &k))) break;
        if (ms() < 2000 && (k.key.scan == 7 || k.key.scan == 0x16)) { setup = true; continue; } /* Insert or F12 */
        code = k.key.scan ? scan_key(k.key.scan) : k.key.ch;
        if (k.shift >> 31) mods = (k.shift & 3 ? M_SHIFT : 0) | (k.shift & 12 ? M_CTRL : 0) | (k.shift & 0x30 ? M_ALT : 0) | (k.shift & 0xc0 ? M_SUPER : 0);
      } else {
        KEY k;
        if (EFI_ERR(st->in->read(st->in, &k))) break;
        if (ms() < 2000 && (k.scan == 7 || k.scan == 0x16)) { setup = true; continue; }
        code = k.scan ? scan_key(k.scan) : k.ch;
      }
      if (mods & M_ALT && code >= 'A' && code <= 'Z') code += 32;
      if (code) TRY(kernel_key(&K, code, mods));
    }
    if (setup) {
      setup = false;
      install();
      gop->blt(gop, &black, 0, 0, 0, 0, 0, w, h, 0);
      if (!first) pointer_blt(gop, (uint32_t*)kernel_at(&K, K.px), stride, cell, 0, K.rows * 2 * cell);
    }
    if (!first) pointer_poll(cell);
    uint32_t want = 0, rows = 0;
    TRY(kernel_tick(&K, ms() + 1, &want));
    if (!K.px) TRY(kernel_pixels(&K, stride * h)); /* a restart starts with fresh memory */
    TRY(kernel_paint(&K, stride, cell, 0, &rows));
    if ((rows || pointer_moved()) && K.px) {
      uint32_t y0 = (rows >> 16) * 2 * cell, y1 = (rows & 0xffff) * 2 * cell;
      pointer_blt(gop, (uint32_t*)kernel_at(&K, K.px), stride, cell, y0, y1);
      if (first) {
        first = false;
        o = put_str(line, "HEME desktop up "); o = put_num(o, w); *o++ = 'x'; o = put_num(o, h); o = put_str(o, ", ledger ");
        o = put_str(o, result == 1 ? "restored" : result ? "damaged" : "new"); o = put_str(o, ", "); o = put_num(o, (ticks() - a) * 1000000 / hz); put_str(o, " us from load to picture\r\n");
        say(line);
      }
    }
    uint32_t size = letters;
    TRY(kernel_letters(&K, &size));
    if (size != letters) {
      letters = size; cell = kernel_cell(plain, size, w);
      TRY(kernel_resize(&K, w / cell, h / (2 * cell)));
      gop->blt(gop, &black, 0, 0, 0, 0, 0, w, h, 0);
      o = put_str(line, "HEME letters: size "); o = put_num(o, size); o = put_str(o, ", "); o = put_num(o, K.cols); *o++ = 'x'; o = put_num(o, K.rows); put_str(o, " cells\r\n"); say(line);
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
    /* The network starts after the first picture, so a slow one never holds the desktop back. */
    if (first || !link_step(want)) bs->wait(2, evs, &hit);
  }
}
