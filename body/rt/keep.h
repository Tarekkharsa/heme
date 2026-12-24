/* The ledger sealed on a Linux disk, with its key in a file of its own beside it (LEDGER.key,
   readable by this user alone). What that stops and what it doesn't: docs/DESIGN.md, "Sealed at
   rest". The body says how it reads, writes and finds randomness; the rest is the same for all.
   A ledger that can't be opened is never written over: the body must stop instead. */
#ifndef HEME_KEEP_H
#define HEME_KEEP_H
#include "kernel.h"

typedef struct {
  size_t (*read)(const char* path, void* to, size_t cap);  /* 0 when there is none or it is empty, KEEP_CANT when it can't be read */
  bool (*put)(const char* path, const void* b, size_t n);   /* whole or not at all, synced, for this user alone */
  bool (*random)(void* to, size_t n);
  const char* ledger; char key_path[620];
  uint8_t* room; size_t room_cap;                            /* LEDGER_MAX + SEAL_MORE, for the sealed file */
  uint8_t key[32], salt[16];
  uint8_t key_how;      /* what key holds: SEAL_FILE, SEAL_PASSWORD, or 0 nothing yet */
  uint8_t how;          /* what the next save does: SEAL_FILE, SEAL_PASSWORD (the body sets key, salt and key_how), or 0 plain */
} keep_t;

/* KEEP_ASK: it is sealed with a password, whose salt is now in salt. Ask, set key and key_how, open again. */
enum { KEEP_NEW, KEEP_OPEN, KEEP_PLAIN, KEEP_ASK, KEEP_NO_KEY, KEEP_LOCKED, KEEP_STRANGE, KEEP_UNREADABLE };
#define KEEP_CANT ((size_t)-1)

static inline void keep_init(keep_t* d, const char* ledger) {
  d->ledger = ledger; d->key_how = 0; d->how = SEAL_FILE; memset(d->salt, 0, 16);
  size_t n = str_len(ledger); if (n > sizeof d->key_path - 5) n = sizeof d->key_path - 5;
  memcpy(d->key_path, ledger, n); memcpy(d->key_path + n, ".key", 5);
}

/* Fills k->saved. KEEP_PLAIN is a ledger from before sealing, which is sealed at the next save. */
static inline int keep_open(keep_t* d, kernel_t* k) {
  k->saved_len = 0;
  size_t n = d->read(d->ledger, d->room, d->room_cap);
  if (n == KEEP_CANT) return KEEP_UNREADABLE;
  if (!n) return KEEP_NEW;
  if (!sealed_ledger(d->room, n)) {
    /* Where a key is, the ledger was sealed. A plain one in its place came from somebody else, who can write here but not read. */
    uint8_t had[33]; bool strange = d->how == SEAL_FILE && d->read(d->key_path, had, sizeof had) != 0; memset(had, 0, sizeof had);
    if (strange) return KEEP_STRANGE;
    if (n > k->saved_cap) return KEEP_STRANGE;
    memcpy(k->saved, d->room, n); k->saved_len = n;
    return KEEP_PLAIN;
  }
  if (n < SEAL_HEAD || (d->room[9] != SEAL_FILE && d->room[9] != SEAL_PASSWORD)) return KEEP_STRANGE;
  uint8_t key[33];
  if (d->room[9] == SEAL_PASSWORD) {
    if (d->key_how != SEAL_PASSWORD || memcmp(d->salt, d->room + 10, 16)) { memcpy(d->salt, d->room + 10, 16); d->key_how = 0; return KEEP_ASK; }
    memcpy(key, d->key, 32);
  } else {
    size_t m = d->read(d->key_path, key, sizeof key);
    if (m != 32) return m ? KEEP_LOCKED : KEEP_NO_KEY;
  }
  bool opened = false; size_t got = 0;
  if (!kernel_unseal(k, key, d->room, n, k->saved, k->saved_cap, &opened, &got)) { memset(key, 0, sizeof key); return KEEP_LOCKED; }
  if (opened && d->room[9] == SEAL_FILE) { memcpy(d->key, key, 32); d->key_how = SEAL_FILE; }
  if (opened) k->saved_len = got;
  memset(key, 0, sizeof key);
  return opened ? KEEP_OPEN : KEEP_LOCKED;
}

/* The key is made before the first sealed ledger and is on the disk before that ledger is: a
   ledger whose key never arrived would be lost. */
static inline bool keep_store(keep_t* d, kernel_t* k) {
  if (!d->how) return d->put(d->ledger, k->saved, k->saved_len);
  if (d->how == SEAL_PASSWORD && d->key_how != SEAL_PASSWORD) return false;
  if (d->how == SEAL_FILE && d->key_how != SEAL_FILE) {
    uint8_t key[33];
    size_t n = d->read(d->key_path, key, sizeof key);
    if (n == 32) memcpy(d->key, key, 32);
    else if (n) return false; /* something else is there: not ours to replace */
    else if (!d->random(d->key, 32) || !d->put(d->key_path, d->key, 32)) return false;
    memset(key, 0, sizeof key); d->key_how = SEAL_FILE;
  }
  uint8_t salt[16] = {0}, fresh[16]; size_t n = 0;
  if (d->how == SEAL_PASSWORD) memcpy(salt, d->salt, 16);
  if (!d->random(fresh, 16)) return false;
  if (!kernel_seal(k, d->key, d->how, salt, fresh, k->saved, k->saved_len, d->room, d->room_cap, &n) || !n) return false;
  return d->put(d->ledger, d->room, n);
}

/* What the person reads when the ledger stays shut. */
static inline const char* keep_why(int how) {
  switch (how) {
    case KEEP_NO_KEY: return "Your things here are locked, and the key that opens them is gone. They are left as they are. To get them back, start over here and join your circle from another of your devices: everything comes back from there.";
    case KEEP_LOCKED: return "Your things here can't be opened: their key doesn't fit, or the file was changed. They are left as they are. To get them back, start over here and join your circle from another of your devices: everything comes back from there.";
    case KEEP_UNREADABLE: return "Your things here can't be read: the file is there, but this user may not read it. It is left as it is.";
    default: return "Your things here are in a form this Heme doesn't know. They are left as they are; a newer Heme may open them.";
  }
}
#endif
