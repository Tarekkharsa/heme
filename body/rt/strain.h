/* How strained this computer is, for heme_strain: 0 to 100 each. Linux says itself how much of the
   last ten seconds something had to wait for the processor or for memory, which is what counts: a
   processor at work with nobody waiting still has room. `slurp` as in battery.h; `root` stands
   before the paths, for tests. */
#ifndef HEME_STRAIN_H
#define HEME_STRAIN_H
#include "kernel.h"

static uint32_t strain_number(const char* text, const char* after) {
  size_t n = str_len(after); uint32_t v = 0;
  for (; *text; text++) if (!memcmp(text, after, n)) {
    for (text += n; *text == ' '; text++) {}
    while (*text >= '0' && *text <= '9' && v < 400000000) v = v * 10 + (uint32_t)(*text++ - '0');
    return v;
  }
  return 0;
}
static uint32_t strain_most(uint32_t v) { return v > 100 ? 100 : v; }

static void strain_look(const char* root, size_t (*slurp)(const char*, void*, size_t), uint32_t* cpu, uint32_t* memory, uint32_t* heat) {
  char path[260], text[4096 + 64]; size_t cap = 4096;
  if (!root || str_len(root) > 160) root = "";
#define STRAIN_READ(name) do { put_str(put_str(path, root), name); memset(text, 0, sizeof text); slurp(path, text, cap); } while (0)
  STRAIN_READ("/proc/pressure/cpu"); *cpu = strain_most(strain_number(text, "some avg10="));
  /* Hardly anything waits for memory until it is too late, so a little of it already counts much. */
  STRAIN_READ("/proc/pressure/memory"); *memory = strain_most(strain_number(text, "some avg10=") * 3);
  STRAIN_READ("/proc/meminfo");
  uint32_t all = strain_number(text, "MemTotal:"), free = strain_number(text, "MemAvailable:");
  if (all > 100 && free < all / 5) { uint32_t low = 100 - free / (all / 500 + 1); if (low <= 100 && low > *memory) *memory = low; }
  /* From 60 degrees up to where the computer switches itself off. */
  *heat = 0;
  for (uint32_t z = 0; z < 12; z++) {
    char name[80]; char* at = put_num(put_str(name, "/sys/class/thermal/thermal_zone"), z);
    put_str(at, "/temp"); STRAIN_READ(name);
    if (text[0] < '1' || text[0] > '9') { if (!text[0]) break; continue; }
    uint32_t now = strain_number(text, ""), end = 0;
    for (uint32_t t = 0; t < 6 && !end; t++) {
      put_str(put_num(put_str(at, "/trip_point_"), t), "_type"); STRAIN_READ(name);
      if (!text[0]) break;
      if (memcmp(text, "critical", 8)) continue;
      put_str(put_num(put_str(at, "/trip_point_"), t), "_temp"); STRAIN_READ(name); end = strain_number(text, "");
    }
    if (end > 70000 && end < 200000 && now > 60000 && now < 200000) { uint32_t h = strain_most((now - 60000) / ((end - 60000) / 100)); if (h > *heat) *heat = h; }
  }
#undef STRAIN_READ
}
#endif
