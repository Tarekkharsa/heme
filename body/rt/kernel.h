/* What a body needs to carry the kernel. No C library, no operating system. */
#ifndef HEME_KERNEL_H
#define HEME_KERNEL_H
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>

enum { WANT_SAVE = 1, WANT_MODEL = 2, WANT_OFF = 4, DREW = 8, WANT_DIAL = 16, WANT_LINK = 32, WANT_NET = 64,
  WANT_LISTEN = 128, WANT_PLAY = 256, WANT_JOB = 512, WANT_UNLOCK = 1024, WANT_GUESTS = 2048,
  RINGING = 4096, WANT_RINGS = 8192, /* something rings right now; what rings has changed */
  WANT_OPEN = 16384, /* an address for an app of the system */
  WANT_MACHINE = 32768 }; /* an order for the computer itself, where Heme is all it runs */
enum { K_UP = 0x10001, K_DOWN, K_LEFT, K_RIGHT, K_HOME, K_END, K_PGUP, K_PGDN, K_DELETE, K_F0 = 0x10020, K_TALKED = 0x10049 }; /* F9 is held to talk, and K_TALKED says it was let go */
/* A code from 0x10000 to 0x100FF is a key. The few characters with those numbers are sent with a bit
   that says so, or pasted text could press keys. */
enum { K_CHARACTER = 0x200000 };
static inline uint32_t typed(uint32_t c) { return c >> 8 == 0x100 ? c | K_CHARACTER : c; }
enum { M_SHIFT = 1, M_CTRL = 2, M_ALT = 4, M_SUPER = 8 };

typedef struct {
  /* Given by the body. */
  uint8_t* arena; size_t arena_size;   /* the kernel's whole world: its linear memory */
  const char* name; uint32_t cols, rows; uint32_t powers; /* 1 a model answers, 2 the net answers, 4 ears, 8 voice, 16 hands, 32 microphone, 64 speaker, 128 screen lock, 256 guests, 512 can look at an old system, 2048 what rings is given to the system, which calls also when Heme is closed */
  uint8_t* saved; size_t saved_cap;    /* the newest ledger, so a crash can restart from it */
  uint8_t seed[32]; bool seeded;       /* true randomness; without it there is no circle */
  int32_t zone;                        /* minutes east of UTC */
  const char* hub;                     /* "host:port" this body can reach, or 0 */
  /* Kept here. */
  size_t saved_len; uint64_t h; uint32_t buf; uint32_t buf_cap;
  uint32_t px; uint32_t px_len;
  const char* trap; uint32_t restarts; uint64_t restart_at; uint32_t burst;
} kernel_t;

enum { LEDGER_MAX = 8 << 20, POWER_LETTERS = 2048, POWER_WEB = 8192, POWER_PHONE = 16384, POWER_CAMERA = 32768, POWER_SHARE = 65536, POWER_COPY = 131072,
  POWER_MACHINE = 2097152 }; /* Heme is all this computer runs: nothing under it has a network chooser, a browser or keys for the light */
/* True when the kernel keeps crashing right after it restarts, so restarting again is no use. */
bool kernel_hopeless(kernel_t*, uint64_t now_ms);
/* Every call answers false when the kernel trapped; call kernel_start again to restart it. */
bool kernel_start(kernel_t*, uint64_t wall_ms, bool crashed, uint32_t* load_result);
bool kernel_selftest(kernel_t*, uint64_t* out);
bool kernel_key(kernel_t*, uint32_t code, uint32_t mods);
bool kernel_touch(kernel_t*, uint32_t x, uint32_t y);
bool kernel_resize(kernel_t*, uint32_t cols, uint32_t rows);
bool kernel_tick(kernel_t*, uint64_t now_ms, uint32_t* want);
/* After a tick: how many milliseconds to sleep unless something happens. */
bool kernel_rest(kernel_t*, uint32_t* ms);
/* After a tick: how large the person wants the letters, 0 to 2, for a body with POWER_LETTERS. */
bool kernel_letters(kernel_t*, uint32_t* size);
/* A cell's width for that size on a glass so many pixels wide: a quarter or half more, but 30 letters
   stay in a line, since a phone must not turn into a watch. The kernel draws up to 64. */
static inline uint32_t kernel_cell(uint32_t cell, uint32_t size, uint32_t wide) {
  uint32_t c = size > 1 ? cell * 3 / 2 : size ? cell * 5 / 4 : cell;
  if (c > wide / 30) c = wide / 30;
  if (c > 64) c = 64;
  return c > cell ? c : cell;
}
/* On waking, before what happened is handed over. The same clock as kernel_tick. */
bool kernel_now(kernel_t*, uint64_t now_ms);
bool kernel_strain(kernel_t*, uint32_t cpu, uint32_t memory, uint32_t heat); /* 0 to 100 each, now and then */
bool kernel_battery(kernel_t*, uint32_t percent, uint32_t state); /* 0 none, 1 used, 2 charged or full */
bool kernel_leaving(kernel_t*, uint32_t how); /* 0 the person is back, 1 out of sight, 2 about to rest */
/* Pixels live at kernel_at(k, k->px). Answers changed rows as first << 16 | end. */
bool kernel_pixels(kernel_t*, uint32_t count);
bool kernel_paint(kernel_t*, uint32_t stride, uint32_t scale, uint32_t mode, uint32_t* rows);
bool kernel_ansi(kernel_t*, uint32_t* len);       /* text at kernel_at(k, k->buf) */
bool kernel_save(kernel_t*);                      /* fills saved and saved_len */
bool kernel_outbox(kernel_t*, uint32_t* len);     /* text at kernel_at(k, k->buf) */
bool kernel_log_out(kernel_t*, uint32_t* len);    /* the same, lines of JSON, until 0 */
bool kernel_note(kernel_t*, const char* text);
bool kernel_reply(kernel_t*, const void* text, uint32_t len);
bool kernel_pointer(kernel_t*, uint32_t kind, uint32_t x, uint32_t y);
bool kernel_typing(kernel_t*, uint32_t x, uint32_t y, uint32_t* say);
bool kernel_join(kernel_t*, const char* invitation);
/* The next three leave text or bytes at kernel_at(k, k->buf). */
bool kernel_dial(kernel_t*, uint32_t* len);
bool kernel_link_out(kernel_t*, uint32_t* len);
bool kernel_net_out(kernel_t*, uint32_t* len);
bool kernel_linked(kernel_t*, uint32_t up);
bool kernel_link_in(kernel_t*, const void* frame, uint32_t len);
bool kernel_net_in(kernel_t*, uint32_t id, uint32_t status, const void* body, uint32_t len);
/* Sound and helper programs: see Voice in docs/DESIGN.md. The two _out calls fill kernel_at(k, k->buf). */
bool kernel_hear(kernel_t*, const void* pcm, uint32_t len);
bool kernel_play_out(kernel_t*, uint32_t* len);
bool kernel_job_out(kernel_t*, uint32_t* len);
bool kernel_job_in(kernel_t*, uint32_t id, uint32_t status, const void* body, uint32_t len);
bool kernel_unlocked(kernel_t*, uint32_t ok);
bool kernel_guest(kernel_t*, uint32_t id, uint32_t state, uint32_t w, uint32_t h, const char* text);
bool kernel_guest_programs(kernel_t*, const char* text);
bool kernel_guest_out(kernel_t*, uint32_t* len);
/* What rings: see Rings in docs/DESIGN.md. */
bool kernel_rings(kernel_t*, uint32_t* len);      /* text at kernel_at(k, k->buf) */
bool kernel_parts(kernel_t*, uint32_t* len);      /* what is on the screen, for a screen reader: docs/DESIGN.md */
bool kernel_open(kernel_t*, uint32_t* len);       /* the same, after WANT_OPEN */
bool kernel_sheet(kernel_t*, uint32_t* len);      /* the sheet to print, after the address print: (power 8388608) */
bool kernel_rang(kernel_t*, const char* text);    /* "done KEY AT", "later KEY AT", "rang KEY AT", "why" or "no" */
/* A computer that runs only Heme: core/machine.blood says what the lines mean. */
bool kernel_machine_out(kernel_t*, uint32_t* len); /* the next order at kernel_at(k, k->buf), after WANT_MACHINE, until 0 */
bool kernel_machine_in(kernel_t*, const char* text);
/* Photos and sound: docs/MEDIA.md says what the lines mean. */
bool kernel_media_out(kernel_t*, uint32_t* len);  /* the next order at kernel_at(k, k->buf), after WANT_MEDIA (65536), until 0 */
bool kernel_media_in(kernel_t*, const void* told, uint32_t len); /* what happened; after a first line there may be bytes */
bool kernel_pictures(kernel_t*, uint32_t* len);   /* where photos stand on the screen, a line each */
uint8_t* kernel_at(kernel_t*, uint32_t p);
/* Sealed at rest, and updates: docs/DESIGN.md. These work before kernel_start too. `how`: 1 the key
   is in a file beside the ledger, 2 it comes from a password. *n is 0 when sealing failed. */
enum { SEAL_HEAD = 42, SEAL_MORE = 128, SEAL_FILE = 1, SEAL_PASSWORD = 2 }; /* MORE: room beyond the ledger for what sealing adds */
bool kernel_seal(kernel_t*, const uint8_t key[32], uint32_t how, const uint8_t salt[16], const uint8_t fresh[16], const void* plain, size_t len, uint8_t* out, size_t cap, size_t* n);
bool kernel_unseal(kernel_t*, const uint8_t key[32], const void* file, size_t len, uint8_t* out, size_t cap, bool* opened, size_t* n);
bool kernel_password_key(kernel_t*, const void* password, size_t len, const uint8_t salt[16], uint8_t key[32], bool* done);
bool kernel_signed(kernel_t*, const uint8_t key[32], const void* text, size_t len, const uint8_t signature[64], bool* good);
bool kernel_sha256(kernel_t*, const void* data, size_t len, uint8_t out[32]);
static inline bool sealed_ledger(const uint8_t* b, size_t n) { return n >= 8 && !memcmp(b, "HEMESEAL", 8); }

/* Text helpers. */
size_t str_len(const char*);
char* put_str(char* out, const char* s);
char* put_num(char* out, uint64_t n);
char* put_hex(char* out, uint64_t n);
#endif
