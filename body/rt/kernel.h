/* What a body needs to carry the kernel. No C library, no operating system. */
#ifndef HEME_KERNEL_H
#define HEME_KERNEL_H
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>

enum { WANT_SAVE = 1, WANT_MODEL = 2, WANT_OFF = 4, DREW = 8 };
enum { K_UP = 0x10001, K_DOWN, K_LEFT, K_RIGHT, K_HOME, K_END, K_PGUP, K_PGDN, K_DELETE, K_F0 = 0x10020 };
enum { M_SHIFT = 1, M_CTRL = 2, M_ALT = 4, M_SUPER = 8 };

typedef struct {
  /* Given by the body. */
  uint8_t* arena; size_t arena_size;   /* the kernel's whole world: its linear memory */
  const char* name; uint32_t cols, rows; uint32_t model;
  uint8_t* saved; size_t saved_cap;    /* the newest ledger, so a crash can restart from it */
  /* Kept here. */
  size_t saved_len; uint64_t h; uint32_t buf; uint32_t buf_cap;
  uint32_t px; uint32_t px_len;
  const char* trap; uint32_t restarts; uint64_t restart_at; uint32_t burst;
} kernel_t;

enum { LEDGER_MAX = 8 << 20 };
/* True when the kernel keeps crashing right after it restarts, so restarting again is no use. */
bool kernel_hopeless(kernel_t*, uint64_t now_ms);
/* Every call answers false when the kernel trapped; call kernel_start again to restart it. */
bool kernel_start(kernel_t*, uint64_t wall_ms, bool crashed, uint32_t* load_result);
bool kernel_selftest(kernel_t*, uint64_t* out);
bool kernel_key(kernel_t*, uint32_t code, uint32_t mods);
bool kernel_touch(kernel_t*, uint32_t x, uint32_t y);
bool kernel_resize(kernel_t*, uint32_t cols, uint32_t rows);
bool kernel_tick(kernel_t*, uint64_t now_ms, uint32_t* want);
/* Pixels live at kernel_at(k, k->px). Answers changed rows as first << 16 | end. */
bool kernel_pixels(kernel_t*, uint32_t count);
bool kernel_paint(kernel_t*, uint32_t stride, uint32_t scale, uint32_t mode, uint32_t* rows);
bool kernel_ansi(kernel_t*, uint32_t* len);       /* text at kernel_at(k, k->buf) */
bool kernel_save(kernel_t*);                      /* fills saved and saved_len */
bool kernel_outbox(kernel_t*, uint32_t* len);     /* text at kernel_at(k, k->buf) */
bool kernel_note(kernel_t*, const char* text);
bool kernel_reply(kernel_t*, const void* text, uint32_t len);
uint8_t* kernel_at(kernel_t*, uint32_t p);

/* Text helpers. */
size_t str_len(const char*);
char* put_str(char* out, const char* s);
char* put_num(char* out, uint64_t n);
char* put_hex(char* out, uint64_t n);
#endif
