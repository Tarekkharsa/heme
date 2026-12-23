/* Signed updates: what a manifest says, and whether to believe it. Needs no C library.

   A manifest is a few lines of text, made by tools/sign.py:

     heme update 1
     version 0.3
     kind heme-linux-x64
     file heme-linux-x64 4518312 9f86d0…  (size, SHA-256)
     signature 3a1f…                      (Ed25519 of every byte before this line)

   The public key that must have signed it is in the program itself, in the stamp below. The build leaves
   it empty, and then updates are off: only the maintainer's release step fills it in (tools/sign.py stamp),
   so a key is never in the repository. Include this in one file of a program only. */
#ifndef HEME_UPDATE_H
#define HEME_UPDATE_H
#include "kernel.h"

#ifndef HEME_VERSION
#define HEME_VERSION "0.2"
#endif

/* volatile, so that the compiler doesn't fold the empty key into the code: the bytes are changed in the file. */
static volatile const struct { char magic[16]; uint8_t key[32]; char version[24]; } heme_stamp __attribute__((used)) = {"HEMESTAMP1", {0}, HEME_VERSION};

enum { UPDATE_FILES = 4, MANIFEST_MAX = 4096 };
typedef struct {
  char version[24], kind[40];
  struct { char name[64]; uint64_t size; uint8_t sha[32]; } file[UPDATE_FILES];
  int files;
} manifest_t;

static inline void update_mine(char version[24], uint8_t key[32]) {
  for (int i = 0; i < 24; i++) version[i] = heme_stamp.version[i];
  version[23] = 0;
  for (int i = 0; i < 32; i++) key[i] = heme_stamp.key[i];
}
static inline bool update_has_key(void) { uint8_t any = 0; for (int i = 0; i < 32; i++) any |= heme_stamp.key[i]; return any != 0; }

static inline int update_hex(char c) { return c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : -1; }
static inline bool update_unhex(const char* s, size_t n, uint8_t* out) {
  for (size_t i = 0; i < n; i++) { int a = update_hex(s[2 * i]), b = update_hex(s[2 * i + 1]); if (a < 0 || b < 0) return false; out[i] = (uint8_t)(a << 4 | b); }
  return true;
}
/* 0.10 is newer than 0.9: each part is a number. Negative when a is older. */
static inline int update_compare(const char* a, const char* b) {
  while (*a || *b) {
    uint64_t x = 0, y = 0;
    while (*a >= '0' && *a <= '9') x = x * 10 + (uint64_t)(*a++ - '0');
    while (*b >= '0' && *b <= '9') y = y * 10 + (uint64_t)(*b++ - '0');
    if (x != y) return x < y ? -1 : 1;
    if (*a == '.') a++;
    if (*b == '.') b++;
  }
  return 0;
}
static inline bool update_word(const char* s, size_t n, size_t cap, bool dots_only) {
  if (!n || n >= cap) return false;
  for (size_t i = 0; i < n; i++) {
    char c = s[i];
    bool fine = dots_only ? (c >= '0' && c <= '9') || c == '.' : (c >= '0' && c <= '9') || (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c == '.' || c == '-' || c == '_';
    if (!fine) return false;
  }
  return s[0] != '.'; /* no hidden files, no ".." */
}
static inline bool update_starts(const char* s, size_t n, const char* with) { size_t w = str_len(with); return n >= w && !memcmp(s, with, w); }

/* 0 when the manifest is well made and signed by the key in the stamp; otherwise why not, in plain words. */
static inline const char* update_read(kernel_t* k, const char* text, size_t len, manifest_t* m) {
  uint8_t key[32], signature[64]; char mine[24];
  memset(m, 0, sizeof *m);
  update_mine(mine, key);
  if (!update_has_key()) return "This Heme was built without a key to check updates with, so it takes none.";
  if (len > MANIFEST_MAX || !update_starts(text, len, "heme update 1\n")) return "What came is no Heme update.";
  size_t at = 0, signed_len = 0; bool sig = false, version = false, kind = false;
  while (at < len) {
    size_t e = at; while (e < len && text[e] != '\n') e++;
    const char* l = text + at; size_t n = e - at;
    if (e == len) return "The update's description is cut off.";
    if (update_starts(l, n, "signature ")) {
      if (n != 10 + 128 || !update_unhex(l + 10, 64, signature) || e + 1 != len) return "The update's signature is not readable.";
      signed_len = at; sig = true;
    } else if (update_starts(l, n, "version ")) {
      if (!update_word(l + 8, n - 8, sizeof m->version, true)) return "The update's version is not readable.";
      memcpy(m->version, l + 8, n - 8); version = true;
    } else if (update_starts(l, n, "kind ")) {
      if (!update_word(l + 5, n - 5, sizeof m->kind, false)) return "The update's kind is not readable.";
      memcpy(m->kind, l + 5, n - 5); kind = true;
    } else if (update_starts(l, n, "file ")) {
      if (m->files == UPDATE_FILES) return "The update has too many files.";
      const char* p = l + 5; size_t w = 0; while (5 + w < n && p[w] != ' ') w++;
      if (!update_word(p, w, sizeof m->file[0].name, false)) return "A file name in the update is not readable.";
      memcpy(m->file[m->files].name, p, w); p += w + 1;
      uint64_t size = 0; size_t d = 0; while (p + d < l + n && p[d] >= '0' && p[d] <= '9' && d < 12) size = size * 10 + (uint64_t)(p[d++] - '0');
      if (!d || p + d + 1 + 64 != l + n || p[d] != ' ' || !update_unhex(p + d + 1, 32, m->file[m->files].sha)) return "A file in the update is not described right.";
      m->file[m->files++].size = size;
    }
    /* Other lines are for later versions, and are signed too. */
    at = e + 1;
  }
  if (!sig) return "The update is not signed.";
  if (!version || !kind || !m->files) return "The update says too little about itself.";
  bool good = false;
  if (!kernel_signed(k, key, text, signed_len, signature, &good)) return "The signature could not be checked.";
  if (!good) return "The update isn't signed by Heme's key. It is left alone.";
  return 0;
}
#endif
