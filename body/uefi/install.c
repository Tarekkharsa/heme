/* The setup screen: puts Heme on a computer's own disk, beside what is there or instead of it.
   Plain firmware text, because it must work before and without the kernel. */
#include "body.h"

typedef struct { GUID interface; ST (API *inquiry)(void*, void*, uint32_t*); ST (API *identify)(void*, void*, uint32_t*); } DISKINFO;
typedef struct { uint64_t size, bytes, physical; TIME made, read, changed; uint64_t attr; C16 name[128]; } FILEINFO;
typedef struct { uint64_t size; uint8_t readonly; uint64_t bytes, free; uint32_t block; C16 label[64]; } VOLINFO;
typedef struct { GUID type, id; uint64_t first, last, attr; C16 name[36]; } GPART;
typedef struct { uint8_t sig[8]; uint32_t rev, size, crc, zero; uint64_t at, other, first, last; GUID disk; uint64_t table; uint32_t count, each, table_crc; } GHEAD;
_Static_assert(sizeof(GPART) == 128 && sizeof(GHEAD) == 96, "as on the disk");

static GUID g_block = {0x964e5b21, 0x6459, 0x11d2, {0x8e, 0x39, 0x00, 0xa0, 0xc9, 0x69, 0x72, 0x3b}};
static GUID g_path = {0x09576e91, 0x6d3f, 0x11d2, {0x8e, 0x39, 0x00, 0xa0, 0xc9, 0x69, 0x72, 0x3b}};
static GUID g_diskinfo = {0xd432a67f, 0x14dc, 0x484b, {0xb3, 0xbb, 0x3f, 0x02, 0x91, 0x84, 0x93, 0x27}};
static GUID g_fileinfo = {0x09576e92, 0x6d3f, 0x11d2, {0x8e, 0x39, 0x00, 0xa0, 0xc9, 0x69, 0x72, 0x3b}};
static GUID g_volinfo = {0x09576e93, 0x6d3f, 0x11d2, {0x8e, 0x39, 0x00, 0xa0, 0xc9, 0x69, 0x72, 0x3b}};
static GUID g_global = {0x8be4df61, 0x93ca, 0x11d2, {0xaa, 0x0d, 0x00, 0xe0, 0x98, 0x03, 0x2b, 0x8c}};
static GUID t_esp = {0xc12a7328, 0xf81f, 0x11d2, {0xba, 0x4b, 0x00, 0xa0, 0xc9, 0x3e, 0xc9, 0x3b}};

#if defined(__x86_64__)
#define BOOTFILE u"\\EFI\\BOOT\\BOOTX64.EFI"
#elif defined(__aarch64__)
#define BOOTFILE u"\\EFI\\BOOT\\BOOTAA64.EFI"
#else
#define BOOTFILE u"\\EFI\\BOOT\\BOOTRISCV64.EFI"
#endif
#define FOLDER u"\\EFI\\heme"
#define PROGRAM u"\\EFI\\heme\\heme.efi"
#define NOTE u"\\EFI\\heme\\beside.txt" /* only the "beside" way leaves this, and "remove" asks for it */
static const char note[] = "Heme put this folder here, beside the other systems on this disk.\r\nTo take it away, start Heme, press F12 at once and choose Remove.\r\n";

#define NOT_FOUND (1ull << 63 | 14)
enum { DISKS = 16, PARTS = 128, TABLE = 128 * 128, STEP = 1 << 20, KEEP = 2 * (LEDGER_MAX + 4096) };
typedef struct { H h; BLOCK* b; uint8_t* path; uint64_t bytes; char model[48]; bool start, inside; uint32_t parts; GPART part[PARTS]; } DISK;
static DISK* disk; static uint32_t disks;
static uint8_t *work, *proof;          /* STEP bytes each */
static uint8_t* program; static UN program_len;

/* ---- the screen and the keys ---- */

static void show(const char* s) {
  C16 out[130]; uint32_t n = 0;
  for (; *s; s++) {
    if (*s == '\n') out[n++] = '\r';
    out[n++] = (uint8_t)*s;
    if (n > 126 || !s[1]) { out[n] = 0; sys->out->print(sys->out, out); n = 0; }
  }
}
static void show_num(uint64_t v) { char t[24]; put_num(t, v); show(t); }
static void show_size(uint64_t bytes) {
  uint64_t mb = bytes / 1000000;
  if (mb < 10000) { show_num(mb); show(" MB"); } else { show_num(mb / 1000); show(" GB"); }
}
/* A letter as typed, 13 for Enter, 8 for backspace, 27 for Escape. */
static uint32_t key(void) {
  for (;;) {
    KEY k;
    if (EFI_ERR(sys->in->read(sys->in, &k))) { bs->stall(10000); continue; }
    if (k.scan == 0x17) return 27;
    if (k.ch) return k.ch;
  }
}
/* A typed line. Escape empties it. */
static void ask(const char* prompt, char out[16]) {
  uint32_t n = 0;
  show(prompt);
  for (;;) {
    uint32_t c = key();
    if (c == 27) n = 0;
    if (c == 27 || c == 13) { out[n] = 0; show("\n"); return; }
    if (c == 8 && n) { n--; show("\b \b"); }
    if (c > ' ' && c < 127 && n < 15) { char t[2] = {(char)c, 0}; out[n++] = t[0]; show(t); }
  }
}
static bool is(const char* a, const char* b) { UN n = str_len(a); return n == str_len(b) && !memcmp(a, b, n); }
/* 0 when it is not one of the numbers shown. */
static uint32_t number(const char* s, uint32_t most) {
  uint32_t v = 0;
  if (!*s || str_len(s) > 3) return 0;
  for (; *s; s++) { if (*s < '0' || *s > '9') return 0; v = v * 10 + (uint32_t)(*s - '0'); }
  return v <= most ? v : 0;
}
static void flush_keys(void) { KEY k; for (int i = 0; i < 64 && !EFI_ERR(sys->in->read(sys->in, &k)); i++) {} }
static void wait_key(void) { show("\nPress a key.\n"); key(); }

/* ---- device paths ---- */

static uint32_t node_len(const uint8_t* n) { return n[2] | (uint32_t)n[3] << 8; }
static bool node_end(const uint8_t* n) { return n[0] == 0x7f || node_len(n) < 4; }
static uint32_t path_len(const uint8_t* p) { uint32_t n = 0; while (!node_end(p + n) && n < 4096) n += node_len(p + n); return n; }
static uint8_t* path_of(H h) { uint8_t* p; return EFI_ERR(bs->handle(h, &g_path, (void**)&p)) ? 0 : p; }
static bool under(const uint8_t* whole, const uint8_t* p) { uint32_t n = path_len(whole); return n && path_len(p) >= n && !memcmp(whole, p, n); }
/* The node that names a GPT partition by its own number, which stays right when cables move. */
static const uint8_t* part_node(const uint8_t* p) {
  const uint8_t* found = 0;
  for (; !node_end(p); p += node_len(p)) if (p[0] == 4 && p[1] == 1 && node_len(p) == 42 && p[40] == 2 && p[41] == 2) found = p;
  return found;
}
/* USB, FireWire and SD, which people pull out, and disks that are only memory. */
static bool pluggable(const uint8_t* p) {
  for (; !node_end(p); p += node_len(p)) if ((p[0] == 3 && (p[1] == 4 || p[1] == 5 || p[1] == 15 || p[1] == 16 || p[1] == 26)) || (p[0] == 4 && p[1] == 9)) return true;
  return false;
}

/* ---- disks ---- */

static bool get(DISK* d, uint64_t at, UN bytes, void* to) { return !EFI_ERR(d->b->read(d->b, d->b->media->id, at, bytes, to)); }
/* Writes, then reads it back and compares. */
static bool put(DISK* d, uint64_t at, UN bytes, void* from) {
  return !EFI_ERR(d->b->write(d->b, d->b->media->id, at, bytes, from)) && !EFI_ERR(d->b->flush(d->b)) &&
         get(d, at, bytes, proof) && !memcmp(from, proof, bytes);
}

/* NVMe disks don't say their name through DISKINFO, so their controller is asked. */
static uint32_t nvme_model(uint8_t* path, uint8_t* page, char* out) {
  static GUID g = {0x52c78312, 0x8edc, 0x4233, {0x98, 0xf2, 0x1a, 0x1a, 0xa5, 0xe3, 0x88, 0xa5}};
  typedef struct { uint32_t op, flags, nsid, d2, d3, d10, d11, d12, d13, d14, d15; } ASK;
  typedef struct { uint64_t timeout; void* data; uint32_t len; void* meta; uint32_t meta_len; uint8_t queue; ASK* ask; uint32_t* answer; } PACKET;
  struct NVME { void* mode; ST (API *pass)(struct NVME*, uint32_t nsid, PACKET*, H); }* nv;
  H h;
  if (EFI_ERR(bs->locate_path(&g, &path, &h)) || EFI_ERR(bs->handle(h, &g, (void**)&nv))) return 0;
  static uint32_t answer[4]; static ASK ask;
  ask = (ASK){.op = 6, .flags = 4, .d10 = 1}; /* identify, d10 is valid, the controller */
  PACKET p = {.timeout = 50000000, .data = page, .len = 4096, .ask = &ask, .answer = answer};
  if (EFI_ERR(nv->pass(nv, 0, &p, 0))) return 0;
  memcpy(out, page + 24, 40);
  return 40;
}

static void read_model(DISK* d) {
  static uint16_t raw[2048] __attribute__((aligned(4096)));
  DISKINFO* di; uint32_t n = sizeof raw; char t[41]; uint32_t len = 0;
  put_str(d->model, "unknown model");
  if (EFI_ERR(bs->handle(d->h, &g_diskinfo, (void**)&di))) return;
  memset(raw, 0, sizeof raw);
  uint8_t* b = (uint8_t*)raw;
  if (di->interface.a == 0x3ab14680) len = nvme_model(d->path, b, t);
  else if ((di->interface.a == 0x5e948fe3 || di->interface.a == 0x9e498932) && !EFI_ERR(di->identify(di, raw, &n))) {   /* ATA keeps its letters in swapped pairs */
    for (int i = 0; i < 40; i += 2) { t[i] = (char)b[54 + i + 1]; t[i + 1] = (char)b[54 + i]; }
    len = 40;
  } else { n = 96; if (!EFI_ERR(di->inquiry(di, raw, &n))) { memcpy(t, b + 8, 24); len = 24; } }
  while (len && (t[len - 1] == ' ' || !t[len - 1])) len--;
  if (!len) return;
  for (uint32_t i = 0; i < len; i++) d->model[i] = t[i] >= ' ' && t[i] < 127 ? t[i] : '?';
  d->model[len] = 0;
}

static void read_parts(DISK* d) {
  uint32_t bl = d->b->media->block;
  d->parts = 0;
  GHEAD* g = (GHEAD*)work;
  if (get(d, 1, bl, work) && !memcmp(g->sig, "EFI PART", 8) && g->each == 128 && g->table > 1 && g->table < d->b->media->last) {
    uint32_t count = g->count < PARTS ? g->count : PARTS; uint64_t at = g->table;
    if (!get(d, at, (TABLE + bl - 1) / bl * bl, work)) return;
    static GUID none;
    for (uint32_t i = 0; i < count; i++) {
      GPART* p = (GPART*)work + i;
      if (memcmp(&p->type, &none, 16)) d->part[d->parts++] = *p;
    }
  } else if (get(d, 0, bl, work) && work[510] == 0x55 && work[511] == 0xaa) { /* the old kind of table */
    for (int i = 0; i < 4; i++) {
      uint8_t* e = work + 446 + 16 * i; uint32_t first, n;
      memcpy(&first, e + 8, 4); memcpy(&n, e + 12, 4);
      if (!e[4] || !n) continue;
      d->part[d->parts++] = (GPART){.type = {.a = e[4]}, .first = first, .last = (uint64_t)first + n - 1};
    }
  }
}

static void find_disks(void) {
  wake(1); wake(8);
  disks = 0;
  uint8_t* from = image ? path_of(image->device) : 0;
  H* list; UN n = handles(&g_block, &list);
  for (UN i = 0; i < n && disks < DISKS; i++) {
    DISK* d = &disk[disks];
    if (EFI_ERR(bs->handle(list[i], &g_block, (void**)&d->b))) continue;
    MEDIA* m = d->b->media;
    if (m->part || !m->present || (m->block != 512 && m->block != 4096) || !m->last) continue;
    d->h = list[i]; d->path = path_of(list[i]);
    if (!d->path || !path_len(d->path)) continue;
    d->bytes = (m->last + 1) * m->block;
    /* Without knowing where Heme came from, every disk might be that one. */
    d->start = !from || !path_len(from) || under(d->path, from);
    d->inside = !m->removable && !m->readonly && !pluggable(d->path);
    read_model(d); read_parts(d);
    disks++;
  }
  if (n) bs->free_pool(list);
}

static void show_part(GPART* p, uint32_t block) {
  static const struct { uint32_t a; const char* name; } kinds[] = {
    {0xc12a7328, "EFI system"}, {0xe3c9e316, "Microsoft reserved"}, {0xebd0a0a2, "Windows data"}, {0xde94bba4, "Windows recovery"},
    {0x48465300, "Apple HFS+"}, {0x7c3457ef, "Apple APFS"}, {0x53746f72, "Apple storage"}, {0x426f6f74, "Apple boot"},
    {0x0fc63daf, "Linux"}, {0x4f68bce3, "Linux"}, {0x0657fd6d, "Linux swap"}, {0xe6d6d379, "Linux LVM"}, {7, "Windows (NTFS)"},
    {0xb, "FAT"}, {0xc, "FAT"}, {0x83, "Linux"}, {0xaf, "Apple HFS+"}, {0xef, "EFI system"}};
  const char* name = "something else";
  for (uint32_t i = 0; i < sizeof kinds / sizeof *kinds; i++) if (kinds[i].a == p->type.a) name = kinds[i].name;
  show("        "); show(name);
  char t[37]; uint32_t n = 0;
  while (n < 36 && p->name[n]) { t[n] = p->name[n] >= ' ' && p->name[n] < 127 ? (char)p->name[n] : '?'; n++; }
  t[n] = 0;
  if (n) { show(" \""); show(t); show("\""); }
  show(", "); show_size((p->last - p->first + 1) * block); show("\n");
}

static void show_disk(uint32_t no, DISK* d) {
  show("  "); show_num(no); show("   "); show_size(d->bytes); show("  "); show(d->model); show("\n");
  for (uint32_t i = 0; i < d->parts && i < 12; i++) show_part(&d->part[i], d->b->media->block);
  if (d->parts > 12) show("        and more\n");
  if (!d->parts) show("        no partitions found\n");
}

/* ---- files ---- */

static FILE_* open_volume(H h) { FS* fs; FILE_* r; return EFI_ERR(bs->handle(h, &g_fs, (void**)&fs)) || EFI_ERR(fs->volume(fs, &r)) ? 0 : r; }
static bool exists(FILE_* v, C16* name) { FILE_* f; if (EFI_ERR(v->open(v, &f, name, 1, 0))) return false; f->close(f); return true; }
static bool make_folder(FILE_* v, C16* name) {
  FILE_* f;
  if (EFI_ERR(v->open(v, &f, name, 3ull | 1ull << 63, 0x10))) return false;
  f->close(f);
  return true;
}
static bool drop_file(FILE_* v, C16* name) { /* true when it is not there any more */
  FILE_* f; ST s = v->open(v, &f, name, 3, 0);
  return s == NOT_FOUND || (!EFI_ERR(s) && !f->del(f));
}
static bool same_file(FILE_* v, C16* name, const uint8_t* data, UN len) {
  FILE_* f; bool ok = true;
  if (EFI_ERR(v->open(v, &f, name, 1, 0))) return false;
  for (UN at = 0; ok; ) {
    UN n = STEP;
    if (EFI_ERR(f->read(f, &n, proof)) || at + n > len || memcmp(proof, data + at, n)) ok = false;
    at += n;
    if (!n) { ok = ok && at == len; break; }
  }
  f->close(f);
  return ok;
}
static bool write_file(FILE_* v, C16* name, const uint8_t* data, UN len) {
  FILE_* f;
  if (!drop_file(v, name) || EFI_ERR(v->open(v, &f, name, 3ull | 1ull << 63, 0))) return false;
  UN n = len;
  bool ok = !EFI_ERR(f->write(f, &n, (void*)data)) && n == len && !EFI_ERR(f->flush(f));
  f->close(f);
  return ok && same_file(v, name, data, len);
}

static bool read_program_at(C16* name) {
  FILE_* f; static FILEINFO info; UN n = sizeof info;
  if (EFI_ERR(root->open(root, &f, name, 1, 0))) return false;
  bool ok = !EFI_ERR(f->info(f, &g_fileinfo, &n, &info)) && info.bytes > 4096 && info.bytes < 64 << 20 && !(info.attr & 0x10);
  if (ok) {
    program_len = info.bytes; program = pages(program_len); n = program_len;
    ok = program && !EFI_ERR(f->read(f, &n, program)) && n == program_len && program[0] == 'M' && program[1] == 'Z';
  }
  f->close(f);
  if (!ok) program = 0;
  return ok;
}
/* The file this very program was started from. */
static bool read_program(void) {
  if (program) return true;
  if (!root) return false;
  static C16 name[512]; uint32_t n = 0;
  const uint8_t* p = image ? image->path : 0;
  for (; p && !node_end(p); p += node_len(p))
    if (p[0] == 4 && p[1] == 4) for (uint32_t i = 4; i + 1 < node_len(p) && n < 510; i += 2) { C16 c = (C16)(p[i] | p[i + 1] << 8); if (c) name[n++] = c; }
  name[n] = 0;
  return (n && read_program_at(name)) || read_program_at(BOOTFILE) || read_program_at(PROGRAM);
}

/* ---- the firmware's start list ---- */

static uint8_t option[4096]; static C16 var[] = u"Boot0000";
static void var_name(uint32_t no) { for (int i = 0; i < 4; i++) var[4 + i] = (C16)"0123456789ABCDEF"[no >> (12 - 4 * i) & 15]; }
static bool read_option(uint32_t no, UN* n) { var_name(no); *n = sizeof option; return !EFI_ERR(sys->rt->get_var(var, &g_global, 0, n, option)); }

/* The path in a start entry of ours: this partition, this file. */
static uint32_t our_path(const uint8_t* node, uint8_t* out) {
  static const C16 file[] = PROGRAM;
  uint32_t n = 4 + sizeof file;
  memcpy(out, node, 42);
  out[42] = 4; out[43] = 4; out[44] = (uint8_t)n; out[45] = 0; memcpy(out + 46, file, sizeof file);
  memcpy(out + 42 + n, "\x7f\xff\x04\x00", 4);
  return 42 + n + 4;
}
static bool is_ours(const uint8_t* path, uint32_t path_n, UN n) {
  UN at = 6;
  while (at + 1 < n && (option[at] || option[at + 1])) at += 2;
  at += 2;
  if (n < 6 || at + path_n > n) return false;
  /* Everything but where the partition lies, which firmware may write its own way. */
  return !memcmp(option + at + 24, path + 24, path_n - 24);
}

static uint16_t order[1024];
static UN read_order(void) { UN n = sizeof order; return EFI_ERR(sys->rt->get_var(u"BootOrder", &g_global, 0, &n, order)) ? 0 : n / 2; }
static bool write_order(UN count) {
  static uint16_t back[1024]; UN n = sizeof back;
  if (EFI_ERR(sys->rt->set_var(u"BootOrder", &g_global, 7, count * 2, order))) return false;
  if (!count) return true;
  return !EFI_ERR(sys->rt->get_var(u"BootOrder", &g_global, 0, &n, back)) && n == count * 2 && !memcmp(order, back, n);
}

static bool forget_entry(const uint8_t* node) {
  uint8_t path[256]; uint32_t path_n = our_path(node, path); bool ok = true;
  /* Deleting moves the firmware's list along, so look first and delete after. */
  static uint16_t found[64]; uint32_t many = 0;
  static C16 name[256]; GUID who = g_global; UN size = sizeof name;
  name[0] = 0;
  for (uint32_t turns = 0; turns < 4096 && !EFI_ERR(sys->rt->next_var(&size, name, &who)); turns++, size = sizeof name) {
    if (memcmp(&who, &g_global, 16) || memcmp(name, u"Boot", 8) || name[8]) continue;
    uint32_t no = 0; bool hex = true; UN n;
    for (int i = 4; i < 8; i++) { C16 c = name[i]; int v = c >= '0' && c <= '9' ? c - '0' : c >= 'A' && c <= 'F' ? c - 'A' + 10 : -1; if (v < 0) { hex = false; break; } no = no * 16 + (uint32_t)v; }
    if (hex && many < 64 && read_option(no, &n) && is_ours(path, path_n, n)) found[many++] = (uint16_t)no;
  }
  for (uint32_t k = 0; k < many; k++) {
    UN n = read_order(), m = 0;
    for (UN i = 0; i < n; i++) if (order[i] != found[k]) order[m++] = order[i];
    if (m != n && !write_order(m)) ok = false;
    var_name(found[k]);
    if (EFI_ERR(sys->rt->set_var(var, &g_global, 7, 0, 0))) ok = false;
  }
  return ok;
}

static bool add_entry(const uint8_t* node, bool first) {
  if (!forget_entry(node)) return false;
  static uint8_t mine[512]; static const C16 title[] = u"Heme";
  uint32_t no = 0; UN n;
  while (no < 0xffff && (var_name(no), n = sizeof option, sys->rt->get_var(var, &g_global, 0, &n, option) != NOT_FOUND)) no++;
  uint32_t path_n = our_path(node, mine + 6 + sizeof title), all = 6 + sizeof title + path_n;
  mine[0] = 1; mine[1] = mine[2] = mine[3] = 0; mine[4] = (uint8_t)path_n; mine[5] = (uint8_t)(path_n >> 8);
  memcpy(mine + 6, title, sizeof title);
  if (no == 0xffff || EFI_ERR(sys->rt->set_var(var, &g_global, 7, all, mine)) || !read_option(no, &n) || n != all || memcmp(option, mine, n)) return false;
  UN count = read_order();
  if (count >= 1023) return false;
  if (first) { memmove(order + 1, order, count * 2); order[0] = (uint16_t)no; } else order[count] = (uint16_t)no;
  return write_order(count + 1);
}

/* ---- beside what is there ---- */

typedef struct { DISK* d; FILE_* v; const uint8_t* node; uint64_t free; bool ours; } PLACE;
static PLACE place[DISKS]; static uint32_t places;

/* The EFI system partitions of the disks inside this computer. */
static void find_places(bool with_ours) {
  find_disks();
  places = 0;
  H* list; UN n = handles(&g_fs, &list);
  for (UN i = 0; i < n && places < DISKS; i++) {
    const uint8_t* path = path_of(list[i]); const uint8_t* node = path ? part_node(path) : 0;
    if (!node) continue;
    for (uint32_t k = 0; k < disks; k++) {
      DISK* d = &disk[k];
      if (!d->inside || !under(d->path, path) || (d->start && !with_ours)) continue;
      bool esp = false;
      for (uint32_t j = 0; j < d->parts; j++) esp = esp || (!memcmp(&d->part[j].id, node + 24, 16) && !memcmp(&d->part[j].type, &t_esp, 16));
      FILE_* v = esp ? open_volume(list[i]) : 0;
      if (!v) continue;
      static VOLINFO info; UN size = sizeof info;
      bool ours = exists(v, NOTE);
      if (EFI_ERR(v->info(v, &g_volinfo, &size, &info)) || info.readonly || (with_ours && !ours)) { v->close(v); continue; }
      place[places++] = (PLACE){d, v, node, info.free, ours};
    }
  }
  if (n) bs->free_pool(list);
}
static void close_places(void) { for (uint32_t i = 0; i < places; i++) place[i].v->close(place[i].v); places = 0; }

static PLACE* choose(void) {
  for (uint32_t i = 0; i < places; i++) {
    show_disk(i + 1, place[i].d);
    show("        free on its EFI partition: "); show_size(place[i].free); show("\n\n");
  }
  if (places == 1) return &place[0];
  char t[16]; ask("Which number? ", t);
  uint32_t no = number(t, places);
  return no ? &place[no - 1] : 0;
}

static bool take_away(PLACE* p) {
  bool ok = forget_entry(p->node);
  ok = drop_file(p->v, u"\\EFI\\heme\\heme-a.ledger") && ok; ok = drop_file(p->v, u"\\EFI\\heme\\heme-b.ledger") && ok;
  ok = drop_file(p->v, PROGRAM) && ok;
  ok = drop_file(p->v, NOTE) && ok;
  return drop_file(p->v, FOLDER) && ok;
}

static void beside(void) {
  show("\nPut Heme beside what is there\n\nThis copies one program into its own folder on the disk's EFI partition and adds\n"
       "a line to the computer's start list. Nothing is formatted, moved or deleted.\n\n");
  find_places(false);
  if (!places) { show("No disk inside this computer has an EFI partition Heme can use.\nThe disk Heme was started from and USB disks are left out.\n"); wait_key(); return; }
  PLACE* p = choose();
  if (!p) { show("Nothing was changed.\n"); wait_key(); close_places(); return; }
  uint64_t need = program_len + KEEP;
  if (!exists(p->v, u"\\EFI")) show("That partition has no EFI folder, so it is not what it seems. Nothing was changed.\n");
  else if (!p->ours && exists(p->v, FOLDER)) show("There is a folder \\EFI\\heme already, and not from this setup. Nothing was changed.\n");
  else if (!p->ours && p->free < need) { show("Not enough room: Heme needs "); show_size(need); show(" there. Nothing was changed.\n"); }
  else {
    show("If Windows locks this disk with BitLocker, have its recovery key at hand first:\nWindows may ask for it once after the start list changed.\n\n"
         "Which should start by itself when the computer is switched on?\n  1   Heme\n  2   What starts now. Heme is then in the computer's start menu\n");
    char t[16]; ask("1 or 2, or Escape to change nothing: ", t);
    uint32_t first = number(t, 2);
    if (!first) show("Nothing was changed.\n");
    else {
      bool files = make_folder(p->v, FOLDER) && write_file(p->v, NOTE, (const uint8_t*)note, sizeof note - 1) && write_file(p->v, PROGRAM, program, program_len);
      if (!files) {
        show("Writing failed. ");
        show(p->ours ? "Choose this again, or remove Heme.\n" : take_away(p) ? "Heme's folder was taken away again.\n" : "Heme's folder could not be taken away again.\n");
      } else {
        show("\nHeme is on the disk, and every byte was read back and compared.\n");
        if (add_entry(p->node, first == 1)) show("It is in the start list.\n");
        else show("But this computer did not keep the new line in its start list. In its own setup, add a\nstart entry for the file \\EFI\\heme\\heme.efi, or go on starting Heme from the stick.\n");
      }
    }
  }
  close_places();
  wait_key();
}

static void restart(void) { link_stop(); sys->rt->reset(0, 0, 0, 0); for (;;) bs->stall(1000000); }

static void remove_heme(void) {
  show("\nRemove Heme\n\nThis deletes the folder \\EFI\\heme, with what you made in Heme on that disk, and\nHeme's line in the start list. Everything else stays as it is.\n\n");
  find_places(true);
  if (!places) { show("Heme was not put beside anything on the disks inside this computer.\n"); wait_key(); return; }
  PLACE* p = choose();
  char t[16] = "";
  if (p) ask("Type REMOVE to go on: ", t);
  bool gone = false, here = p && p->d->start;
  if (!is(t, "REMOVE")) show("Nothing was changed.\n");
  else if (take_away(p)) { gone = true; show("Heme is gone from that disk.\n"); }
  else show("Not all of it could be removed. Look in \\EFI\\heme for files that are not Heme's.\n");
  close_places();
  wait_key();
  if (gone && here) restart(); /* this was the Heme that is running */
}

/* ---- the whole disk ---- */

static uint32_t crc32(const uint8_t* p, UN n) {
  uint32_t c = ~0u;
  while (n--) { c ^= *p++; for (int i = 0; i < 8; i++) c = c >> 1 ^ (c & 1 ? 0xedb88320 : 0); }
  return ~c;
}
static void w16(uint8_t* p, uint32_t v) { p[0] = (uint8_t)v; p[1] = (uint8_t)(v >> 8); }
static void w32(uint8_t* p, uint32_t v) { w16(p, v); w16(p + 2, v >> 16); }

static bool zero_out(DISK* d, uint64_t at, uint64_t blocks) {
  uint32_t bl = d->b->media->block, most = STEP / bl;
  memset(work, 0, STEP);
  while (blocks) { uint64_t n = blocks < most ? blocks : most; if (!put(d, at, n * bl, work)) return false; at += n; blocks -= n; }
  return true;
}

static bool new_id(GUID* g) {
  /* Only has to differ from other disks, so a clock will do where there is no randomness. */
  static uint64_t v[4]; static uint32_t turn;
  if (!random32((uint8_t*)v)) { v[0] = wall() * 0x9e3779b97f4a7c15ull + ms(); v[1] = (v[0] ^ ++turn) * 0xbf58476d1ce4e5b9ull; }
  memcpy(g, v, 16);
  g->c = (uint16_t)((g->c & 0x0fff) | 0x4000); g->d[0] = (uint8_t)((g->d[0] & 0x3f) | 0x80);
  return true;
}

/* An empty FAT32 file system on blocks first..first+blocks. */
static bool make_fat(DISK* d, uint64_t first, uint32_t blocks) {
  uint32_t bl = d->b->media->block, per = bl == 512 ? 8 : 1, fat, clusters;
  for (;; per /= 2) {
    fat = (uint32_t)((((uint64_t)blocks - 32) / per + 2) * 4 / bl + 1);
    clusters = (blocks - 32 - 2 * fat) / per;
    if (clusters >= 70000) break;
    if (per == 1) return false; /* below this it would not be FAT32 */
  }
  if (!zero_out(d, first, 32 + 2ull * fat + per)) return false;
  memset(work, 0, STEP);
  uint8_t* b = work;
  memcpy(b, "\xeb\x58\x90HEME    ", 11); w16(b + 11, bl); b[13] = (uint8_t)per; w16(b + 14, 32); b[16] = 2; b[21] = 0xf8; w16(b + 24, 63); w16(b + 26, 255);
  w32(b + 28, (uint32_t)first); w32(b + 32, blocks); w32(b + 36, fat); w32(b + 44, 2); w16(b + 48, 1); w16(b + 50, 6);
  b[64] = 0x80; b[66] = 0x29; w32(b + 67, (uint32_t)wall()); memcpy(b + 71, "HEME       FAT32   ", 19); b[510] = 0x55; b[511] = 0xaa;
  uint8_t* i = work + bl;
  w32(i, 0x41615252); w32(i + 484, 0x61417272); w32(i + 488, clusters - 1); w32(i + 492, 3); w32(i + 508, 0xaa550000);
  if (!put(d, first, 2 * bl, work) || !put(d, first + 6, 2 * bl, work)) return false;
  memset(work, 0, bl);
  w32(work, 0x0ffffff8); w32(work + 4, 0x0fffffff); w32(work + 8, 0x0fffffff);
  if (!put(d, first + 32, bl, work) || !put(d, first + 32 + fat, bl, work)) return false;
  memset(work, 0, bl);
  memcpy(work, "HEME       \x08", 12);
  return put(d, first + 32 + 2ull * fat, bl, work);
}

static bool make_gpt(DISK* d, uint64_t first, uint64_t blocks) {
  uint32_t bl = d->b->media->block, table = (TABLE + bl - 1) / bl; uint64_t last = d->b->media->last;
  static uint8_t ents[TABLE] __attribute__((aligned(16))); GPART* p = (GPART*)ents;
  memset(ents, 0, sizeof ents);
  p->type = t_esp; new_id(&p->id); p->first = first; p->last = first + blocks - 1; memcpy(p->name, u"Heme", 8);
  GHEAD g = {.rev = 0x10000, .size = 92, .first = 2 + table, .last = last - table - 1, .count = PARTS, .each = 128};
  memcpy(g.sig, "EFI PART", 8); new_id(&g.disk); g.table_crc = crc32(ents, TABLE);
  /* The spare copy at the end first, the one that counts after it. */
  for (int k = 0; k < 2; k++) {
    g.at = k ? 1 : last; g.other = k ? last : 1; g.table = k ? 2 : last - table; g.crc = 0; g.crc = crc32((uint8_t*)&g, 92);
    memset(work, 0, STEP); memcpy(work, ents, TABLE);
    if (!put(d, g.table, (UN)table * bl, work)) return false;
    memset(work, 0, bl); memcpy(work, &g, 92);
    if (!put(d, g.at, bl, work)) return false;
  }
  memset(work, 0, bl);
  uint8_t* e = work + 446;
  e[2] = 2; e[4] = 0xee; e[5] = e[6] = e[7] = 0xff; w32(e + 8, 1); w32(e + 12, last > 0xffffffff ? 0xffffffff : (uint32_t)last);
  work[510] = 0x55; work[511] = 0xaa;
  return put(d, 0, bl, work);
}

/* The new partition, once the firmware has noticed it. */
static H find_new(DISK* d, const uint8_t** node) {
  H found = 0; H* list; UN n = handles(&g_fs, &list);
  for (UN i = 0; i < n; i++) { const uint8_t* p = path_of(list[i]); if (p && under(d->path, p) && (*node = part_node(p))) { found = list[i]; break; } }
  if (n) bs->free_pool(list);
  return found;
}

/* What failed, or 0. */
static const char* take_disk(DISK* d, bool* listed) {
  uint32_t bl = d->b->media->block; uint64_t last = d->b->media->last;
  /* Whatever the firmware had open on the old partitions is closed first, so it writes nothing later. */
  H* list; UN n = handles(&g_block, &list);
  for (UN i = 0; i < n; i++) {
    BLOCK* b; const uint8_t* p = path_of(list[i]);
    if (list[i] != d->h && p && under(d->path, p) && !EFI_ERR(bs->handle(list[i], &g_block, (void**)&b)) && b->media->part) bs->disconnect(list[i], 0, 0);
  }
  if (n) bs->free_pool(list);
  uint64_t first = STEP / bl, blocks = last - first - 34 - first;
  if (blocks > (2ull << 30) / bl) blocks = (2ull << 30) / bl; /* more than Heme can fill, and small enough for any firmware */
  blocks -= blocks % first;
  if (!zero_out(d, 0, first) || !zero_out(d, last - 63, 64)) return "clearing the old partition table";
  if (!make_fat(d, first, (uint32_t)blocks)) return "making the file system";
  if (!make_gpt(d, first, blocks)) return "writing the partition table";
  bs->reinstall(d->h, &g_block, d->b, d->b); /* tells the firmware to look at the disk again */
  bs->connect(d->h, 0, 0, true);
  const uint8_t* node = 0; H h = 0; FILE_* v = 0;
  for (int i = 0; i < 20 && !h; i++) if (!(h = find_new(d, &node))) { bs->stall(100000); bs->connect(d->h, 0, 0, true); }
  if (!h || !(v = open_volume(h))) return "opening the new file system";
  const char* bad = 0;
  if (!make_folder(v, u"\\EFI") || !make_folder(v, u"\\EFI\\BOOT") || !make_folder(v, FOLDER)) bad = "making the folders";
  else if (!write_file(v, BOOTFILE, program, program_len) || !write_file(v, PROGRAM, program, program_len)) bad = "copying Heme";
  v->close(v);
  d->b->flush(d->b);
  *listed = !bad && add_entry(node, true);
  return bad;
}

static void whole(void) {
  show("\nUse a whole disk\n\nThis ERASES a disk: every system, every file, every partition on it. It can't be undone.\n\n");
  find_disks();
  static DISK* offered[DISKS]; uint32_t n = 0;
  for (uint32_t i = 0; i < disks; i++) if (disk[i].inside && !disk[i].start && disk[i].bytes >= 512000000) { offered[n++] = &disk[i]; show_disk(n, &disk[i]); show("\n"); }
  if (!n) { show("There is no disk to offer. Only disks inside this computer are, and never the one\nHeme was started from.\n"); wait_key(); return; }
  show("The disk Heme was started from and USB disks are not in this list.\n\n");
  char t[16]; ask("Type ERASE to go on, or Escape to change nothing: ", t);
  if (!is(t, "ERASE")) { show("Nothing was changed.\n"); wait_key(); return; }
  ask("Now the number of the disk to erase: ", t);
  uint32_t no = number(t, n);
  DISK* d = no ? offered[no - 1] : 0;
  /* The same disk must still be there. */
  if (d && (!d->b->media->present || (d->b->media->last + 1) * d->b->media->block != d->bytes || path_of(d->h) != d->path)) d = 0;
  if (!d) { show("Nothing was changed.\n"); wait_key(); return; }
  show("Working on disk "); show_num(no); show(". Leave the computer on.\n");
  bool listed = false; const char* bad = take_disk(d, &listed);
  if (bad) { show("\nIt went wrong while "); show(bad); show(".\nThe disk's old contents are gone, and Heme does not start from it. No other disk was touched.\n"); wait_key(); return; }
  show("\nHeme is on the disk, and every write was read back and compared.\n");
  if (!listed) show("This computer did not keep a line for it in its start list, which most don't need.\n");
  show("Take the stick out, then press a key to start again.\n");
  key();
  restart();
}

/* Old Macs start in a mode where text is swallowed. */
static void text_mode(bool on) {
  static GUID g = {0xf42f7782, 0x012e, 0x4c12, {0x99, 0x56, 0x49, 0xf9, 0x43, 0x04, 0xf7, 0x21}};
  struct { void* get; ST (API *set)(void*, uint32_t); }* c;
  if (!EFI_ERR(bs->locate(&g, 0, (void**)&c))) c->set(c, !on);
}

void install(void) {
  if (!disk) { disk = pages(sizeof(DISK) * DISKS); work = pages(STEP); proof = pages(STEP); }
  if (!disk || !work || !proof) { say("HEME setup: not enough memory\r\n"); return; }
  say("HEME setup\r\n");
  text_mode(true);
  flush_keys();
  for (;;) {
    sys->out->colour(sys->out, 7); sys->out->clear(sys->out);
    show("Heme setup\n\nNothing on this computer changes until you say so.\n\n"
         "  1   Put Heme beside what is there (recommended)\n  2   Remove Heme from beside it\n  3   Use a whole disk for Heme, erasing it\n  4   Start Heme\n\nPress a number.\n");
    uint32_t c = key();
    if (c == '4' || c == 27) { sys->out->clear(sys->out); text_mode(false); return; }
    if (c != '1' && c != '2' && c != '3') continue;
    if (c != '2' && !read_program()) { show("\nHeme can't read its own program from the disk it was started from.\n"); wait_key(); continue; }
    if (c == '1') beside();
    if (c == '2') remove_heme();
    if (c == '3') whole();
  }
}
