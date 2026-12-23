/* The parts of UEFI this body uses, and what its files share. */
#ifndef HEME_BODY_H
#define HEME_BODY_H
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
typedef struct TEXTOUT {
  void* reset; ST (API *print)(struct TEXTOUT*, C16*); void *test, *query, *mode; ST (API *colour)(struct TEXTOUT*, UN); ST (API *clear)(struct TEXTOUT*);
} TEXTOUT;
typedef struct { uint16_t y; uint8_t mo, d, h, mi, s, p1; uint32_t ns; int16_t tz; uint8_t dl, p2; } TIME;
typedef struct {
  HDR hdr; ST (API *get_time)(TIME*, void*); void* a[5];
  ST (API *get_var)(C16* name, GUID*, uint32_t* attr, UN*, void*); ST (API *next_var)(UN*, C16* name, GUID*);
  ST (API *set_var)(C16* name, GUID*, uint32_t attr, UN, void*); void* mono;
  void (API *reset)(uint32_t kind, ST, UN, void*);
} RT;
typedef struct {
  HDR hdr;
  void *raise, *restore;
  ST (API *alloc_pages)(uint32_t type, uint32_t mem, UN pages, uint64_t* at); void *free_pages, *memmap, *alloc_pool; ST (API *free_pool)(void*);
  ST (API *create_event)(uint32_t type, UN tpl, void* fn, void* ctx, H* ev);
  ST (API *set_timer)(H ev, uint32_t kind, uint64_t t100ns);
  ST (API *wait)(UN n, H* evs, UN* i);
  void *signal, *close_event; ST (API *check)(H ev);
  ST (API *install)(H*, GUID*, uint32_t kind, void*); ST (API *reinstall)(H, GUID*, void* old, void* now); void* uninstall;
  ST (API *handle)(H, GUID*, void**); void *res, *regnotify, *locate_handle; ST (API *locate_path)(GUID*, uint8_t** path, H*); void* install_table;
  void *load, *start, *exit, *unload, *exit_bs;
  void *mono; ST (API *stall)(UN us); ST (API *watchdog)(UN, uint64_t, UN, C16*);
  ST (API *connect)(H, H* drivers, void* path, bool deep); ST (API *disconnect)(H, H driver, H child); void *open, *close, *open_info, *per_handle;
  ST (API *locate_buffer)(uint32_t by, GUID*, void* key, UN* n, H** list);
  ST (API *locate)(GUID*, void*, void**);
} BS;
typedef struct { HDR hdr; C16* vendor; uint32_t rev; H in_h; TEXTIN* in; H out_h; TEXTOUT* out; H err_h; void* err; RT* rt; BS* bs; } SYS;
typedef struct { uint32_t ver, w, h, fmt, mask[4], stride; } GMODE;
typedef struct { uint32_t max, mode; GMODE* info; UN info_size; uint64_t fb; UN fb_size; } GSTATE;
typedef struct GOP {
  ST (API *query)(struct GOP*, uint32_t, UN*, GMODE**); ST (API *set)(struct GOP*, uint32_t);
  ST (API *blt)(struct GOP*, void* buf, uint32_t op, UN sx, UN sy, UN dx, UN dy, UN w, UN h, UN delta); GSTATE* st;
} GOP;
typedef struct FILE_ {
  uint64_t rev; ST (API *open)(struct FILE_*, struct FILE_**, C16*, uint64_t mode, uint64_t attr); ST (API *close)(struct FILE_*);
  ST (API *del)(struct FILE_*); ST (API *read)(struct FILE_*, UN*, void*); ST (API *write)(struct FILE_*, UN*, void*);
  void *getpos; ST (API *setpos)(struct FILE_*, uint64_t); ST (API *info)(struct FILE_*, GUID*, UN*, void*); void* setinfo; ST (API *flush)(struct FILE_*);
} FILE_;
typedef struct FS { uint64_t rev; ST (API *volume)(struct FS*, FILE_**); } FS;
typedef struct { uint32_t rev; H parent; SYS* sys; H device; uint8_t* path; } IMAGE;
typedef struct SERIAL { uint32_t rev; void *reset, *attr, *setc, *getc; ST (API *write)(struct SERIAL*, UN*, void*); } SERIAL;
typedef struct { uint32_t id; uint8_t removable, present, part, readonly, caching; uint32_t block, align; uint64_t last; } MEDIA;
typedef struct BLOCK {
  uint64_t rev; MEDIA* media; void* reset; ST (API *read)(struct BLOCK*, uint32_t id, uint64_t at, UN, void*);
  ST (API *write)(struct BLOCK*, uint32_t id, uint64_t at, UN, void*); ST (API *flush)(struct BLOCK*);
} BLOCK;
typedef struct { ST (API *info)(void*, UN*, GUID*); ST (API *get)(void*, GUID* algorithm, UN, uint8_t*); } RNG;

/* main.c */
extern SYS* sys;
extern BS* bs;
extern kernel_t K;
void say(const char*);
uint64_t ms(void);
void* pages(size_t bytes);
extern IMAGE* image;                  /* this program as the firmware loaded it */
extern FILE_* root;                   /* the disk it came from, or 0 */
extern GUID g_fs;
/* Where the randomness came from, or 0 when there is none and out is left alone. */
const char* random32(uint8_t out[32]);
uint64_t wall(void);
/* Every protocol of one kind. Free the list with bs->free_pool. */
UN handles(GUID*, H** list);
/* Starts the drivers of one class of PCI device: firmware in a hurry leaves some without. */
void wake(uint32_t pci_class);
/* Restarts a trapped kernel. The kernel then knows nothing of what it was told before. */
void revive(void);
#define TRY(call) do { if (!(call)) revive(); } while (0)

/* link.c: the wire to the hub. Nothing in it waits for the network. */
bool link_step(uint32_t want); /* true when something arrived, so the next picture should not wait */
void link_forget(void);        /* the kernel restarted: hang up, and wait to be told where to dial */
void link_stop(void);          /* before power off */

/* pointer.c */
void pointer_poll(uint32_t scale);
bool pointer_moved(void);
/* Puts the picture on the screen with the pointer in it. px stays without one. */
void pointer_blt(GOP*, uint32_t* px, uint32_t stride, uint32_t scale, uint32_t y0, uint32_t y1);

/* install.c: the setup screen. Comes back when the person wants Heme to start. */
void install(void);

#ifdef HEME_LINK_TEST
#include "link_test.h"
#endif
#endif
