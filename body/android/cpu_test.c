/* Checks a CPU build of the kernel where no Android is: prints the self-test's hash, then leaves
   trapped kernels and restarts them from the ledger. Built static, so qemu-user can run it. */
#include "kernel.h"
#include <stdio.h>
#include <stdlib.h>

/* Android's static programs look at these two before main, and qemu-user in a container has no
   answer for the first and no right layout for the second. */
int personality(unsigned long p) { (void)p; return 0; }
__attribute__((aligned(64), used)) __thread char tls_layout[64] = {1};

static kernel_t K;
static uint64_t now = 1000;
static volatile double keep_a = 1.5, keep_b = 2.25; /* live across a trap, so its registers must come back */
static bool type(const char* s) { uint32_t w; for (; *s; s++) if (!kernel_key(&K, (uint8_t)*s, 0) || !kernel_tick(&K, now += 40, &w)) return false; return true; }
static bool holds(const char* s) { size_t n = strlen(s); for (size_t i = 0; i + n <= K.saved_len; i++) if (!memcmp(K.saved + i, s, n)) return true; return false; }

int main(void) {
  tls_layout[1] = 1;
  K.arena_size = 96u << 20; K.arena = calloc(1, K.arena_size); K.saved_cap = LEDGER_MAX; K.saved = malloc(K.saved_cap);
  K.name = "cpu test"; K.cols = 54; K.rows = 58; K.powers = 2;
  uint64_t h = 0; uint32_t r = 9, rows, n;
  if (!K.arena || !K.saved || !kernel_selftest(&K, &h)) { printf("trapped: %s\n", K.trap); return 1; }
  printf("selftest %016llx bits %d\n", (unsigned long long)h, (int)sizeof(void*) * 8);
  if (!kernel_start(&K, 1750000000000ull, false, &r) || r) return 2;
  if (!kernel_key(&K, 0x10023, 0) || !type("write notes/kept.txt survivor\r") || !kernel_save(&K)) return 3;
  volatile int traps = 0;
  double a = keep_a, b = keep_b;
  for (int i = 0; i < 3; i++) {
    if (!kernel_pixels(&K, 540 * 1160) || !kernel_paint(&K, 540, 1, 1, &rows) || !kernel_ansi(&K, &n)) return 4;
    if (kernel_key(&K, 0x10023, 0) && type("crash\r")) return 5;
    traps++; a = a * b + i; b += a;
    if (!kernel_start(&K, 1750000000000ull, true, &r) || r != 1) return 6;
  }
  if (!kernel_save(&K) || !holds("survivor")) return 7;
  double c = keep_a, d = keep_b; for (int i = 0; i < 3; i++) { c = c * d + i; d += c; }
  if (a != c || b != d) return 8;
  printf("traps %d ledger %u ok\n", traps, (unsigned)K.saved_len);
  return 0;
}
