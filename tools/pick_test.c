/* The installer's choices on odd disks (body/linux/pick.c), without any disk:
   docker run --rm -u "$(id -u):$(id -g)" -v "$PWD:$PWD" -w "$PWD" heme-linux-build sh -c 'r=/opt/x86_64/sysroot; clang-22 --target=x86_64-alpine-linux-musl \
     --sysroot=$r --gcc-toolchain=$r/usr -static -fuse-ld=lld -std=gnu2x -Wall -Wextra -Werror tools/pick_test.c -o out/pick_test && out/pick_test' */
#include "../body/linux/pick.c"
#include <stdlib.h>

static int bad;
#define CHECK(what, ok) do { bool ok_ = (ok); printf("%s %s\n", ok_ ? "ok  " : "FAIL", what); bad += !ok_; } while (0)

static uint8_t head[PICK_HEAD];
static void put64(uint8_t* p, uint64_t v) { for (int i = 0; i < 8; i++) p[i] = (uint8_t)(v >> (8 * i)); }
static void mbr_entry(int i, uint8_t type, uint32_t first, uint32_t count) {
  uint8_t* e = head + 446 + 16 * i; e[4] = type; put32(e + 8, first); put32(e + 12, count); head[510] = 0x55; head[511] = 0xAA;
}
static void gpt(uint32_t sector, int n, const uint8_t (*kinds)[16]) {
  memset(head, 0, sizeof head); mbr_entry(0, 0xEE, 1, 0xFFFFFFFF);
  uint8_t* h = head + sector; memcpy(h, "EFI PART", 8); put64(h + 72, 2); put32(h + 80, 128); put32(h + 84, 128);
  for (int i = 0; i < n; i++) { uint8_t* e = head + 2 * sector + 128 * i; memcpy(e, kinds[i], 16); e[16] = (uint8_t)(i + 1); put64(e + 32, 2048 + 1000 * i); put64(e + 40, 2048 + 1000 * i + 999); }
}
static disk_t disk(uint64_t bytes, uint32_t sector) { disk_t d = {.bytes = bytes, .sector = sector}; strcpy(d.name, "sda"); return d; }
static int what_of(uint32_t sector, const int* fs) {
  part_t parts[PICK_PARTS]; int n = pick_table(head, sizeof head, sector, 1ull << 30, parts, PICK_PARTS);
  for (int i = 0; i < n && fs; i++) parts[i].fs = fs[i];
  return pick_what(n, parts, pick_at_start(head, sizeof head), pick_fs(head, sizeof head));
}

int main(void) {
  const uint64_t GB = 1000ull * 1000 * 1000;
  /* What is on a disk */
  memset(head, 0, sizeof head); CHECK("a disk of zeros is empty", what_of(512, 0) == WHAT_EMPTY);
  { disk_t d = disk(8 * GB, 512); d.what = WHAT_EMPTY; CHECK("and holds nothing that would be lost", !pick_holds(&d)); }
  static const uint8_t win[4][16] = {
    {0x28, 0x73, 0x2A, 0xC1, 0x1F, 0xF8, 0xD2, 0x11, 0xBA, 0x4B, 0x00, 0xA0, 0xC9, 0x3E, 0xC9, 0x3B},
    {0x16, 0xE3, 0xC9, 0xE3, 0x5C, 0x0B, 0xB8, 0x4D, 0x81, 0x7D, 0xF9, 0x2D, 0xF0, 0x02, 0x15, 0xAE},
    {0xA2, 0xA0, 0xD0, 0xEB, 0xE5, 0xB9, 0x33, 0x44, 0x87, 0xC0, 0x68, 0xB6, 0xB7, 0x26, 0x99, 0xC7},
    {0xA4, 0xBB, 0x94, 0xDE, 0xD1, 0x06, 0x40, 0x4D, 0xA1, 0x6A, 0xBF, 0xD5, 0x01, 0x79, 0xD6, 0xAC}};
  gpt(512, 4, win); int fs_win[4] = {FS_FAT, FS_NONE, FS_NTFS, FS_NTFS};
  part_t parts[PICK_PARTS]; int n = pick_table(head, sizeof head, 512, 1ull << 30, parts, PICK_PARTS);
  CHECK("a GPT with four parts is read", n == 4 && parts[2].first == 4048 && parts[2].count == 1000);
  CHECK("Windows is seen on a GPT disk", what_of(512, fs_win) == WHAT_WINDOWS);
  CHECK("by its reserved part alone too", what_of(512, (int[]){FS_FAT, FS_NONE, FS_NONE, FS_NONE}) == WHAT_WINDOWS);
  gpt(4096, 4, win); CHECK("and on a disk with 4K sectors", what_of(4096, fs_win) == WHAT_WINDOWS);
  gpt(512, 4, win); memcpy(head + 512, "EFI PARX", 8); CHECK("a GPT that can't be read is something, not nothing", what_of(512, 0) == WHAT_UNKNOWN);
  gpt(512, 4, win); put32(head + 512 + 80, 0xFFFFFFFF); CHECK("a GPT that claims too many parts is something", what_of(512, 0) == WHAT_UNKNOWN);
  gpt(512, 0, win); CHECK("a GPT with no parts at all is empty", what_of(512, 0) == WHAT_EMPTY);
  memset(head, 0, sizeof head); mbr_entry(0, 0x07, 2048, 100000); CHECK("Windows on an old table", what_of(512, (int[]){FS_NTFS}) == WHAT_WINDOWS);
  CHECK("BitLocker is Windows", what_of(512, (int[]){FS_BITLOCKER}) == WHAT_WINDOWS);
  memset(head, 0, sizeof head); mbr_entry(0, 0x0C, 2048, 100000); mbr_entry(1, 0x83, 104448, 65536);
  CHECK("a Heme stick is Heme", what_of(512, (int[]){FS_HEME, FS_HEME}) == WHAT_HEME);
  CHECK("Linux beside it is Linux", what_of(512, (int[]){FS_HEME, FS_EXT}) == WHAT_LINUX);
  CHECK("a full Linux disk holds something", what_of(512, (int[]){FS_FAT, FS_EXT}) == WHAT_LINUX);
  memset(head, 0, sizeof head); mbr_entry(0, 0x0C, 2048, 100000); CHECK("a stick with photos has files", what_of(512, (int[]){FS_FAT}) == WHAT_FILES);
  memset(head, 0, sizeof head); mbr_entry(0, 0x05, 2048, 100000); CHECK("an extended part is something unknown", what_of(512, (int[]){FS_NONE}) == WHAT_UNKNOWN);
  memset(head, 0, sizeof head); mbr_entry(0, 0x83, 0x7FFFFFFF, 100); n = pick_table(head, sizeof head, 512, 1000000, parts, PICK_PARTS);
  CHECK("a part past the end is not looked into", n == 0);
  memset(head, 0, sizeof head); memcpy(head + 3, "MSDOS5.0", 8); head[11] = 0; head[12] = 2; memcpy(head + 82, "FAT32   ", 8); memcpy(head + 71, "PHOTOS     ", 11); head[510] = 0x55; head[511] = 0xAA;
  CHECK("a stick with no table, as some are sold, has files", what_of(512, 0) == WHAT_FILES && pick_table(head, sizeof head, 512, 0, parts, PICK_PARTS) == -1);
  memcpy(head + 71, "HEME-BOOT  ", 11); CHECK("the boot part of Heme is known by its name", pick_fs(head, sizeof head) == FS_HEME);
  memset(head, 0, sizeof head); head[1080] = 0x53; head[1081] = 0xEF; strcpy((char*)head + 1144, "HEME-DATA"); CHECK("and its data part", pick_fs(head, sizeof head) == FS_HEME);
  strcpy((char*)head + 1144, "home"); CHECK("another ext4 is Linux's", pick_fs(head, sizeof head) == FS_EXT);
  memset(head, 0, sizeof head); memcpy(head + 3, "NTFS    ", 8); CHECK("NTFS", pick_fs(head, sizeof head) == FS_NTFS);
  memset(head, 0, sizeof head); memcpy(head + 32, "NXSB", 4); CHECK("a Mac's APFS", pick_fs(head, sizeof head) == FS_APFS);
  CHECK("too little read is nothing", pick_fs(head, 100) == FS_NONE);

  /* Which disks may be offered */
  disk_t d = disk(8 * GB, 512); CHECK("an 8 GB disk fits", pick_judge(&d) == PICK_FITS);
  d = disk(512ull << 20, 512); CHECK("a tiny one doesn't", pick_judge(&d) == PICK_TINY);
  d = disk(PICK_NEED, 512); CHECK("exactly enough fits", pick_judge(&d) == PICK_FITS);
  d = disk(PICK_NEED - PICK_MIB, 512); CHECK("one MiB less doesn't", pick_judge(&d) == PICK_TINY);
  d = disk(8 * GB, 4096); d.bytes = d.bytes / 4096 * 4096; CHECK("4K sectors fit", pick_judge(&d) == PICK_FITS);
  d = disk(8 * GB, 2048); CHECK("sectors of another size are odd", pick_judge(&d) == PICK_ODD);
  d = disk(8 * GB + 512, 4096); CHECK("a size that isn't whole sectors is odd", pick_judge(&d) == PICK_ODD);
  d = disk(8 * GB, 512); d.readonly = true; CHECK("a read-only disk is not offered", pick_judge(&d) == PICK_READONLY);
  d = disk(8 * GB, 512); d.removable = d.usb = true; CHECK("a removable one is", pick_judge(&d) == PICK_FITS);
  d = disk(8 * GB, 512); d.self = true; d.readonly = true; CHECK("the stick Heme runs from never is, first of all reasons", pick_judge(&d) == PICK_SELF);
  d = disk(8 * GB, 512); d.busy = true; CHECK("nor one that is in use", pick_judge(&d) == PICK_BUSY);
  d = disk(8 * GB, 512); d.gone = true; CHECK("nor one that went away", pick_judge(&d) == PICK_GONE);
  d = disk(0, 512); CHECK("a card reader with no card is gone", pick_judge(&d) == PICK_GONE);
  disk_t a = disk(16 * GB, 512), b = disk(16 * GB, 512); a.usb = b.usb = a.removable = b.removable = true; a.self = true; strcpy(b.name, "sdb");
  CHECK("of two sticks only the other is offered", pick_judge(&a) == PICK_SELF && pick_judge(&b) == PICK_FITS);
  strcpy(a.model, "Cruzer"); strcpy(b.model, "Cruzer"); strcpy(a.serial, "1"); strcpy(b.serial, "2"); char ta[80], tb[80];
  pick_token(&a, ta); pick_token(&b, tb); CHECK("and two of the same kind are told apart", strcmp(ta, tb) != 0);
  strcpy(b.name, "sda"); pick_token(&b, tb); CHECK("even under the same name", strcmp(ta, tb) != 0);
  pick_token(&a, tb); CHECK("while the same disk is the same", !strcmp(ta, tb));

  /* Where the parts go */
  layout_t l;
  CHECK("an 8 GB layout", pick_layout(8 * GB, 512, &l) && l.boot_at == 2048 && l.boot_len == 512 * 2048 && l.data_at == 2048 + 512 * 2048 && (l.data_at + l.data_len) * 512 <= 8 * GB - PICK_MIB && l.data_len % 2048 == 0);
  CHECK("with 4K sectors, in its own sectors", pick_layout(8 * GB / 4096 * 4096, 4096, &l) && l.boot_at == 256 && l.boot_len == 512 * 256);
  CHECK("a 4 TB disk is used up to where an old table can count", pick_layout(4000 * GB, 512, &l) && l.data_at + l.data_len <= 0xFFFFFFFFull && l.data_len > 1000000000ull);
  CHECK("an odd sector size has no layout", !pick_layout(8 * GB, 1024, &l));
  CHECK("a tiny disk has none", !pick_layout(100 * PICK_MIB, 512, &l));
  uint8_t s0[512] = {0}, mark[4] = {1, 2, 3, 4}; pick_layout(8 * GB, 512, &l); s0[10] = 0x33; pick_mbr(s0, &l, mark);
  CHECK("the table is written as planned", pick_mbr_is(s0, &l, mark) && s0[10] == 0x33 && s0[446] == 0x80 && s0[450] == 0x0C && s0[466] == 0x83 && s0[510] == 0x55);
  part_t back[4]; CHECK("and reads back as two parts", pick_table(s0, 512, 512, 8 * GB / 512, back, 4) == 2 && back[1].first == l.data_at);
  s0[458] ^= 1; CHECK("a table changed by one bit is noticed", !pick_mbr_is(s0, &l, mark));

  /* Names anybody can give */
  char out[33];
  pick_clean("  Kingston   DataTraveler 3.0 ", out, sizeof out); CHECK("spaces are tidied", !strcmp(out, "Kingston DataTraveler 3.0"));
  pick_clean("Evil\x1b[2J\xe2\x80\xae" "Disk\n", out, sizeof out); CHECK("nothing that moves or turns text", !strcmp(out, "Evil[2JDisk") && !strchr(out, 0x1b));
  pick_clean("WDC_WD10EZEX-08WN4A0", out, sizeof out); CHECK("underlines are spaces", !strcmp(out, "WDC WD10EZEX-08WN4A0"));
  pick_clean("A very long name of a disk that never ends at all", out, sizeof out); CHECK("long names are cut", strlen(out) == 32);
  { uint8_t b[4096]; memset(b, 0, sizeof b); CHECK("zeros are blank", pick_blank(b, sizeof b)); memset(b, 0xFF, sizeof b); CHECK("and ones are", pick_blank(b, sizeof b));
    b[4095] = 0; CHECK("one other byte is content", !pick_blank(b, sizeof b)); CHECK("nothing read is not blank", !pick_blank(b, 0)); }
  pick_clean("\xc3\x9c\xc3\xab", out, sizeof out); CHECK("a name of letters Heme won't show is empty", !strcmp(out, ""));
  char hex[80]; pick_hex("", hex, sizeof hex); CHECK("an empty name goes over as -", !strcmp(hex, "-"));
  pick_hex("Ab", hex, sizeof hex); CHECK("others in hex", !strcmp(hex, "4162"));

  /* The bootloader's settings name the disk */
  char conf[4096];
  CHECK("each start names its own disk", pick_conf("timeout: 2\n/Heme\n    cmdline: quiet heme.disk=48454d45 panic=20\n/Other\n    cmdline: loglevel=7\n", "0a0b0c0d", conf, sizeof conf)
        && !strcmp(conf, "timeout: 2\n/Heme\n    cmdline: quiet panic=20 heme.disk=0a0b0c0d\n/Other\n    cmdline: loglevel=7 heme.disk=0a0b0c0d\n"));
  CHECK("and doesn't overflow", !pick_conf("cmdline: x\n", "0a0b0c0d", conf, 12));
  printf("%d failed\n", bad);
  return bad != 0;
}
