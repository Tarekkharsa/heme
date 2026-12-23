/* What Linux says about the batteries of this computer. `slurp` reads a file into memory and answers
   its length, so that this works with and without a C library. */
#ifndef HEME_BATTERY_H
#define HEME_BATTERY_H
#include "kernel.h"

/* The state for heme_battery. With two batteries the percent is their middle. */
static uint32_t battery_look(const char* root, size_t (*slurp)(const char*, void*, size_t), uint32_t* percent) {
  static const char* const names[] = {"BAT0", "BAT1", "BAT2", "BATT", "BAT", "battery", "macsmc-battery"};
  uint32_t found = 0, sum = 0; bool used = false;
  if (!root || str_len(root) > 200) root = "/sys/class/power_supply";
  for (size_t i = 0; i < sizeof names / sizeof *names; i++) {
    char path[260], text[32]; uint32_t n = 0;
    char* at = put_str(put_str(put_str(path, root), "/"), names[i]);
    put_str(at, "/capacity");
    size_t len = slurp(path, text, sizeof text - 1);
    if (!len || text[0] < '0' || text[0] > '9') continue;
    for (size_t k = 0; k < len && text[k] >= '0' && text[k] <= '9' && n < 1000; k++) n = n * 10 + (uint32_t)(text[k] - '0');
    put_str(at, "/status"); text[0] = 0;
    len = slurp(path, text, sizeof text - 1);
    used = used || (len && text[0] == 'D'); /* Discharging. The others are Charging, Full, Not charging and Unknown */
    sum += n > 100 ? 100 : n; found++;
  }
  *percent = found ? sum / found : 0;
  return !found ? 0 : used ? 1 : 2;
}
#endif
