/* The choices of the installer that can destroy somebody's things, as small functions that touch no disk:
   what seems to be on a disk, whether it may be offered, where the parts go, and the table that says so.
   body/linux/install.c reads and writes; tools/pick_test.c tries these on odd disks. */
#ifndef HEME_PICK_H
#define HEME_PICK_H
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define PICK_MIB (1024ull * 1024)
#define PICK_BOOT_MIB 512ull                   /* two versions of the system and room to grow */
#define PICK_DATA_MIB 256ull                   /* the least for the person's things */
#define PICK_NEED ((1 + PICK_BOOT_MIB + PICK_DATA_MIB + 1) * PICK_MIB)
#define PICK_HEAD (64 * 1024)                  /* what is read of a disk's start: a whole GPT, with 4K sectors too */
#define PICK_PARTS 16

/* What seems to be on a disk, worst news first for the person. */
enum { WHAT_EMPTY, WHAT_FILES, WHAT_HEME, WHAT_LINUX, WHAT_MAC, WHAT_WINDOWS, WHAT_UNKNOWN };
/* A file system at the start of a part. */
enum { FS_NONE, FS_FAT, FS_EXFAT, FS_NTFS, FS_BITLOCKER, FS_EXT, FS_SWAP, FS_LUKS, FS_HFS, FS_APFS, FS_HEME };
/* Why a disk is not offered, the most important reason first. PICK_FITS: it may be. */
enum { PICK_FITS, PICK_GONE, PICK_SELF, PICK_BUSY, PICK_READONLY, PICK_ODD, PICK_TINY };

typedef struct {
  uint64_t first, count;  /* in the disk's own sectors */
  uint8_t mbr_type;       /* 0 for a GPT part */
  uint8_t guid[16];       /* its kind, on a GPT disk */
  int fs;                 /* what pick_fs found there, filled in by the caller */
} part_t;

typedef struct {
  char name[32];          /* as Linux calls it: sda, nvme0n1, mmcblk0 */
  uint64_t bytes;
  uint32_t sector;        /* the size of one logical sector */
  bool readonly, removable, usb, self, busy, gone;
  char maker[33], model[33], serial[33];  /* cleaned with pick_clean */
  int what, parts;
} disk_t;

typedef struct { uint64_t boot_at, boot_len, data_at, data_len; } layout_t; /* in logical sectors */

int pick_table(const uint8_t* head, size_t len, uint32_t sector, uint64_t sectors, part_t* out, int most); /* -1: no table */
int pick_fs(const uint8_t* b, size_t len);
bool pick_at_start(const uint8_t* head, size_t len); /* a file system with no table, as some sticks have */
/* Nothing was ever written here, as far as these bytes tell. */
bool pick_blank(const uint8_t* b, size_t len);
int pick_what(int table, const part_t* parts, bool fs_at_start, int fs_at_start_kind);
int pick_judge(const disk_t* d);
bool pick_holds(const disk_t* d);          /* there is something on it that would be lost */
bool pick_layout(uint64_t bytes, uint32_t sector, layout_t* l);
void pick_mbr(uint8_t sector0[512], const layout_t* l, const uint8_t mark[4]);
bool pick_mbr_is(const uint8_t sector0[512], const layout_t* l, const uint8_t mark[4]);
void pick_token(const disk_t* d, char out[80]);
void pick_clean(const char* in, char* out, size_t size);
void pick_hex(const char* in, char* out, size_t size);
bool pick_conf(const char* in, const char* mark, char* out, size_t size); /* limine.conf, each start told which disk is its own */
#endif
