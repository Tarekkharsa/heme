/* The light of the screen and sleep, on a computer that is only Heme. The kernel decides
   (core/machine.blood); this says what the machine has and does what it is told. */
#include "init.h"
#include <dirent.h>

static char lamp[300]; static long lamp_most; static int light_was = -2; static bool fresh = true, sleeps_was;
static uint64_t looked;

/* Linux may know several ways to the same lamp. The firmware's own is the one that works, then
   the platform's, then the graphics card's. */
static void find_lamp(void) {
  DIR* d = opendir("/sys/class/backlight"); struct dirent* e; int best = 0; char path[300], text[32];
  lamp[0] = 0; if (!d) return;
  while ((e = readdir(d))) {
    if (e->d_name[0] == '.' || strlen(e->d_name) > 100) continue;
    snprintf(path, sizeof path, "/sys/class/backlight/%s/type", e->d_name);
    int rank = !read_text(path, text, sizeof text) ? 1 : !strncmp(text, "firmware", 8) ? 4 : !strncmp(text, "platform", 8) ? 3 : 2;
    snprintf(path, sizeof path, "/sys/class/backlight/%s/max_brightness", e->d_name);
    long most = read_text(path, text, sizeof text) ? atol(text) : 0;
    if (most > 0 && rank > best) { best = rank; lamp_most = most; snprintf(lamp, sizeof lamp, "/sys/class/backlight/%s", e->d_name); }
  }
  closedir(d);
}
static int light_now(void) { /* 0 to 100, or -1 where there is none to change */
  char path[320], text[32];
  if (!lamp[0]) return -1;
  snprintf(path, sizeof path, "%s/brightness", lamp);
  if (!read_text(path, text, sizeof text)) return -1;
  long v = atol(text); v = (v * 100 + lamp_most / 2) / lamp_most;
  return v < 0 ? 0 : v > 100 ? 100 : (int)v;
}
static void light_set(int percent) {
  char path[320], text[32];
  if (!lamp[0]) return;
  if (percent < 5) percent = 5; /* the kernel asks for no less, and a dark screen can't be asked anything */
  if (percent > 100) percent = 100;
  long v = (lamp_most * percent + 50) / 100; if (v < 1) v = 1;
  snprintf(path, sizeof path, "%s/brightness", lamp); snprintf(text, sizeof text, "%ld", v);
  if (!write_text(path, text)) say("HEME light: can't be set: %s", strerror(errno));
}
/* Sleep that keeps everything in memory. Linux lists it only where the machine can do it. */
bool power_sleeps(void) { char text[64]; return read_text("/sys/power/state", text, sizeof text) && strstr(text, "mem"); }
void power_fresh(void) { fresh = true; }
void power_run(uint64_t now) {
  char text[64];
  if (!opt.system || (!fresh && now - looked < 2000)) return;
  looked = now; find_lamp();
  int light = light_now(); bool sleeps = power_sleeps();
  if (!fresh && light == light_was && sleeps == sleeps_was) return;
  if (light < 0) snprintf(text, sizeof text, "light none\nsleep %d\n", sleeps); else snprintf(text, sizeof text, "light %d\nsleep %d\n", light, sleeps);
  if (light_was == -2) say("HEME power: %s, %s", light < 0 ? "no light to change" : "a light to change", sleeps ? "can sleep" : "can't sleep");
  fresh = false; light_was = light; sleeps_was = sleeps; on_machine(text);
}
bool power_order(const char* text) {
  if (strncmp(text, "light ", 6)) return false;
  light_set(atoi(text + 6)); looked = 0;
  return true;
}
