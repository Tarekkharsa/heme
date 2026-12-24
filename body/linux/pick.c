/* See pick.h. Everything here reads bytes that came from a disk, so nothing is trusted: every offset is
   checked against what was read. */
#include "pick.h"
#include <stdio.h>
#include <string.h>

static uint32_t le32(const uint8_t* p) { return (uint32_t)p[0] | (uint32_t)p[1] << 8 | (uint32_t)p[2] << 16 | (uint32_t)p[3] << 24; }
static uint64_t le64(const uint8_t* p) { return le32(p) | (uint64_t)le32(p + 4) << 32; }
static void put32(uint8_t* p, uint32_t v) { for (int i = 0; i < 4; i++) p[i] = (uint8_t)(v >> (8 * i)); }

/* Kinds of GPT parts, as their bytes stand on the disk. */
static const uint8_t ESP[16] = {0x28, 0x73, 0x2A, 0xC1, 0x1F, 0xF8, 0xD2, 0x11, 0xBA, 0x4B, 0x00, 0xA0, 0xC9, 0x3E, 0xC9, 0x3B};
static const uint8_t MS_DATA[16] = {0xA2, 0xA0, 0xD0, 0xEB, 0xE5, 0xB9, 0x33, 0x44, 0x87, 0xC0, 0x68, 0xB6, 0xB7, 0x26, 0x99, 0xC7};
static const uint8_t MS_RESERVED[16] = {0x16, 0xE3, 0xC9, 0xE3, 0x5C, 0x0B, 0xB8, 0x4D, 0x81, 0x7D, 0xF9, 0x2D, 0xF0, 0x02, 0x15, 0xAE};
static const uint8_t MS_RECOVERY[16] = {0xA4, 0xBB, 0x94, 0xDE, 0xD1, 0x06, 0x40, 0x4D, 0xA1, 0x6A, 0xBF, 0xD5, 0x01, 0x79, 0xD6, 0xAC};
static const uint8_t LINUX_FS[16] = {0xAF, 0x3D, 0xC6, 0x0F, 0x83, 0x84, 0x72, 0x47, 0x8E, 0x79, 0x3D, 0x69, 0xD8, 0x47, 0x7D, 0xE4};
static const uint8_t LINUX_SWAP[16] = {0x6D, 0xFD, 0x57, 0x06, 0xAB, 0xA4, 0xC4, 0x43, 0x84, 0xE5, 0x09, 0x33, 0xC8, 0x4B, 0x4F, 0x4F};
static const uint8_t APPLE_APFS[16] = {0xEF, 0x57, 0x34, 0x7C, 0x00, 0x00, 0xAA, 0x11, 0xAA, 0x11, 0x00, 0x30, 0x65, 0x43, 0xEC, 0xAC};
static const uint8_t APPLE_HFS[16] = {0x00, 0x53, 0x46, 0x48, 0x00, 0x00, 0xAA, 0x11, 0xAA, 0x11, 0x00, 0x30, 0x65, 0x43, 0xEC, 0xAC};

int pick_table(const uint8_t* head, size_t len, uint32_t sector, uint64_t sectors, part_t* out, int most) {
  if (len < 512 || head[510] != 0x55 || head[511] != 0xAA || pick_at_start(head, len)) return -1;
  int n = 0; bool gpt = false, any = false;
  for (int i = 0; i < 4; i++) {
    const uint8_t* e = head + 446 + 16 * i;
    if (e[4] == 0xEE) gpt = true;
    if (e[4] && le32(e + 12)) any = true;
  }
  if (gpt) {
    /* A GPT that can't be read is still something: one part of a kind nobody knows. */
    part_t odd = {.mbr_type = 0xEE};
    if (sector < 512 || (uint64_t)sector * 2 > len) { if (most > 0) out[0] = odd; return most > 0; }
    const uint8_t* h = head + sector;
    uint64_t at = le64(h + 72); uint32_t count = le32(h + 80), size = le32(h + 84);
    if (memcmp(h, "EFI PART", 8) || size < 128 || size > 4096 || count > 1024 || at < 2 || at > len / sector) { if (most > 0) out[0] = odd; return most > 0; }
    for (uint32_t i = 0; i < count && n < most; i++) {
      uint64_t off = at * sector + (uint64_t)i * size;
      if (off + 128 > len) break;
      const uint8_t* e = head + off; static const uint8_t none[16];
      if (!memcmp(e, none, 16)) continue;
      uint64_t first = le64(e + 32), last = le64(e + 40);
      if (last < first) continue;
      out[n] = (part_t){.first = first, .count = last - first + 1};
      memcpy(out[n].guid, e, 16); n++;
    }
    return n;
  }
  if (!any) return 0;
  for (int i = 0; i < 4 && n < most; i++) {
    const uint8_t* e = head + 446 + 16 * i; uint32_t first = le32(e + 8), count = le32(e + 12);
    if (!e[4] || !count) continue;
    if (sectors && first >= sectors) continue; /* pointing past the end: nothing that can be looked at */
    out[n++] = (part_t){.first = first, .count = count, .mbr_type = e[4]};
  }
  return n;
}

static bool fat_label(const uint8_t* b, const char* label) {
  size_t n = strlen(label);
  for (int at = 43; at <= 71; at += 28)
    if (!memcmp(b + at + 11, at == 43 ? "FAT1" : "FAT3", 4) && !memcmp(b + at, label, n)) {
      bool rest = true; for (size_t i = n; i < 11; i++) rest = rest && b[at + i] == ' ';
      if (rest) return true;
    }
  return false;
}

int pick_fs(const uint8_t* b, size_t len) {
  if (len < 512) return FS_NONE;
  if (!memcmp(b, "LUKS\xba\xbe", 6)) return FS_LUKS;
  if (!memcmp(b + 3, "NTFS    ", 8)) return FS_NTFS;
  if (!memcmp(b + 3, "-FVE-FS-", 8)) return FS_BITLOCKER;
  if (!memcmp(b + 3, "EXFAT   ", 8)) return FS_EXFAT;
  if (b[510] == 0x55 && b[511] == 0xAA && (!memcmp(b + 54, "FAT1", 4) || !memcmp(b + 82, "FAT3", 4))) {
    uint32_t bps = (uint32_t)b[11] | (uint32_t)b[12] << 8;
    if (bps >= 512 && bps <= 4096 && !(bps & (bps - 1))) return fat_label(b, "HEME-BOOT") ? FS_HEME : FS_FAT;
  }
  if (len >= 40 && !memcmp(b + 32, "NXSB", 4)) return FS_APFS;
  if (len >= 2048) {
    if (b[1080] == 0x53 && b[1081] == 0xEF) return !strncmp((const char*)b + 1144, "HEME-DATA", 16) ? FS_HEME : FS_EXT;
    if (!memcmp(b + 1024, "H+", 2) || !memcmp(b + 1024, "HX", 2)) return FS_HFS;
  }
  if (len >= 4096 && !memcmp(b + 4086, "SWAPSPACE2", 10)) return FS_SWAP;
  return FS_NONE;
}

bool pick_blank(const uint8_t* b, size_t len) {
  for (size_t i = 0; i < len; i++) if (b[i] != b[0]) return false;
  return len > 0 && (b[0] == 0 || b[0] == 0xFF); /* some memory says all ones where nothing was written */
}

bool pick_at_start(const uint8_t* head, size_t len) {
  int fs = pick_fs(head, len);
  return fs != FS_NONE;
}

int pick_what(int table, const part_t* parts, bool fs_at_start, int fs_at_start_kind) {
  if (fs_at_start) {
    int k = fs_at_start_kind;
    return k == FS_FAT || k == FS_EXFAT ? WHAT_FILES : k == FS_NTFS || k == FS_BITLOCKER ? WHAT_WINDOWS : k == FS_HEME ? WHAT_HEME
         : k == FS_EXT || k == FS_SWAP || k == FS_LUKS ? WHAT_LINUX : k == FS_HFS || k == FS_APFS ? WHAT_MAC : WHAT_UNKNOWN;
  }
  if (table < 0) return WHAT_EMPTY;
  bool windows = false, mac = false, linux_ = false, heme = false, files = false, unknown = false;
  for (int i = 0; i < table; i++) {
    const part_t* p = &parts[i]; int fs = p->fs; uint8_t t = p->mbr_type;
    if (fs == FS_NTFS || fs == FS_BITLOCKER || (!t && (!memcmp(p->guid, MS_RESERVED, 16) || !memcmp(p->guid, MS_RECOVERY, 16))) || t == 0x27) windows = true;
    else if (fs == FS_HFS || fs == FS_APFS || (!t && (!memcmp(p->guid, APPLE_APFS, 16) || !memcmp(p->guid, APPLE_HFS, 16))) || t == 0xAF) mac = true;
    else if (fs == FS_HEME) heme = true;
    else if (fs == FS_EXT || fs == FS_SWAP || fs == FS_LUKS || (!t && (!memcmp(p->guid, LINUX_FS, 16) || !memcmp(p->guid, LINUX_SWAP, 16))) || t == 0x83 || t == 0x82 || t == 0x8E) linux_ = true;
    else if (fs == FS_FAT || fs == FS_EXFAT) files = true;
    /* an empty part of a known kind is no news; anything else is something we don't know */
    else if (!(!t && (!memcmp(p->guid, ESP, 16) || !memcmp(p->guid, MS_DATA, 16))) && t != 0xEF) unknown = true;
  }
  return windows ? WHAT_WINDOWS : mac ? WHAT_MAC : linux_ ? WHAT_LINUX : unknown ? WHAT_UNKNOWN : heme ? WHAT_HEME : files ? WHAT_FILES : table > 0 ? WHAT_UNKNOWN : WHAT_EMPTY;
}

int pick_judge(const disk_t* d) {
  if (d->gone || !d->bytes) return PICK_GONE;
  if (d->self) return PICK_SELF;
  if (d->busy) return PICK_BUSY;
  if (d->readonly) return PICK_READONLY;
  if ((d->sector != 512 && d->sector != 4096) || d->bytes % d->sector) return PICK_ODD;
  if (d->bytes < PICK_NEED) return PICK_TINY;
  layout_t l; if (!pick_layout(d->bytes, d->sector, &l)) return PICK_TINY;
  return PICK_FITS;
}

bool pick_holds(const disk_t* d) { return d->what != WHAT_EMPTY; }

bool pick_layout(uint64_t bytes, uint32_t sector, layout_t* l) {
  if ((sector != 512 && sector != 4096) || bytes % sector) return false;
  uint64_t align = PICK_MIB / sector, sectors = bytes / sector, limit = 0xFFFFFFFFull;
  if (sectors < align * 2) return false;
  l->boot_at = align; l->boot_len = PICK_BOOT_MIB * align; l->data_at = l->boot_at + l->boot_len;
  /* The last MiB stays outside: an old table kept a copy of itself there, and it is wiped. */
  uint64_t end = sectors - align; if (end > limit) end = limit;
  if (end <= l->data_at) return false;
  l->data_len = (end - l->data_at) / align * align;
  return l->data_len >= PICK_DATA_MIB * align && l->data_at + l->data_len <= limit;
}

void pick_mbr(uint8_t s[512], const layout_t* l, const uint8_t mark[4]) {
  memcpy(s + 440, mark, 4); s[444] = s[445] = 0; memset(s + 446, 0, 64);
  uint8_t* e = s + 446;
  e[0] = 0x80; memcpy(e + 1, "\xfe\xff\xff", 3); e[4] = 0x0C; memcpy(e + 5, "\xfe\xff\xff", 3); put32(e + 8, (uint32_t)l->boot_at); put32(e + 12, (uint32_t)l->boot_len);
  e += 16;
  e[0] = 0x00; memcpy(e + 1, "\xfe\xff\xff", 3); e[4] = 0x83; memcpy(e + 5, "\xfe\xff\xff", 3); put32(e + 8, (uint32_t)l->data_at); put32(e + 12, (uint32_t)l->data_len);
  s[510] = 0x55; s[511] = 0xAA;
}

bool pick_mbr_is(const uint8_t s[512], const layout_t* l, const uint8_t mark[4]) {
  uint8_t want[512]; memcpy(want, s, 512); pick_mbr(want, l, mark);
  return !memcmp(want + 440, s + 440, 72);
}

void pick_token(const disk_t* d, char out[80]) {
  uint32_t h = 2166136261u;
  const char* parts[3] = {d->maker, d->model, d->serial};
  for (int i = 0; i < 3; i++) { for (const char* c = parts[i]; *c; c++) { h ^= (uint8_t)*c; h *= 16777619u; } h ^= '|'; h *= 16777619u; }
  snprintf(out, 80, "%.31s:%llu:%u:%08x", d->name, (unsigned long long)d->bytes, d->sector, h);
}

void pick_clean(const char* in, char* out, size_t size) {
  size_t n = 0; bool space = false;
  if (!size) return;
  for (const unsigned char* c = (const unsigned char*)in; *c && n + 1 < size; c++) {
    if (*c == ' ' || *c == '\t' || *c == '\n' || *c == '_') { space = n > 0; continue; }
    if (*c < 33 || *c > 126) continue; /* anybody can name a disk anything: only letters that can't hide or turn text */
    if (space && n + 2 < size) out[n++] = ' ';
    space = false; out[n++] = (char)*c;
  }
  out[n] = 0;
}

void pick_hex(const char* in, char* out, size_t size) {
  size_t n = 0;
  for (; *in && n + 3 <= size; in++) n += (size_t)snprintf(out + n, size - n, "%02x", (unsigned char)*in);
  if (!n && size >= 2) { out[0] = '-'; n = 1; }
  if (size) out[n] = 0;
}

bool pick_conf(const char* in, const char* mark, char* out, size_t size) {
  size_t n = 0;
  for (const char* l = in; *l;) {
    size_t len = strcspn(l, "\n"); const char* s = l;
    while (s < l + len && (*s == ' ' || *s == '\t')) s++;
    char line[1024]; if (len >= sizeof line) return false;
    memcpy(line, l, len); line[len] = 0;
    if (!strncmp(s, "cmdline:", 8)) {
      char* old = strstr(line, " heme.disk=");
      if (old) { char* end = old + 1 + strcspn(old + 1, " "); memmove(old, end, strlen(end) + 1); }
      int w = snprintf(out + n, size - n, "%s heme.disk=%s\n", line, mark);
      if (w < 0 || (size_t)w >= size - n) return false;
      n += (size_t)w;
    } else {
      int w = snprintf(out + n, size - n, "%s\n", line);
      if (w < 0 || (size_t)w >= size - n) return false;
      n += (size_t)w;
    }
    l += len; if (*l == '\n') l++;
  }
  return true;
}
