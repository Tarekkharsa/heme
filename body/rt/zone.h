/* The time zone this computer is set to, as seconds east of UTC at one moment, the way its own clock shows it: the zone
   that TZ names or holds, else /etc/localtime. Read from the TZif file itself, with its rule for the years after its
   last change, because a static body has no libc to ask. Without either it is UTC. `slurp` as in battery.h. */
#ifndef HEME_ZONE_H
#define HEME_ZONE_H
#include "kernel.h"

static int64_t zone_be(const uint8_t* p, int n) {
  uint64_t v = 0;
  for (int i = 0; i < n; i++) v = v << 8 | p[i];
  if (n < 8 && p[0] & 0x80) v |= ~0ull << (n * 8);
  return (int64_t)v;
}
/* Days since 1970 of a day of the proleptic Gregorian calendar. */
static int64_t zone_days(int64_t y, int64_t m, int64_t d) {
  y -= m <= 2; int64_t era = (y >= 0 ? y : y - 399) / 400, yoe = y - era * 400;
  int64_t doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1, doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  return era * 146097 + doe - 719468;
}
static int64_t zone_year(int64_t days) {
  days += 719468; int64_t era = (days >= 0 ? days : days - 146096) / 146097, doe = days - era * 146097;
  int64_t yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365, doy = doe - (365 * yoe + yoe / 4 - yoe / 100), mp = (5 * doy + 2) / 153;
  return yoe + era * 400 + (mp >= 10);
}
/* A name as POSIX writes it: three letters or more, or anything between < and >. */
static const char* zone_name(const char* s) {
  if (*s == '<') { while (*s && *s != '>') s++; return *s ? s + 1 : 0; }
  const char* a = s; while ((*s | 32) >= 'a' && (*s | 32) <= 'z') s++;
  return s - a >= 3 ? s : 0;
}
/* [+-]hh[:mm[:ss]] as seconds. */
static const char* zone_hms(const char* s, int64_t* out) {
  int64_t sign = 1, v = 0; int k = 0;
  if (*s == '+' || *s == '-') sign = *s++ == '-' ? -1 : 1;
  if (*s < '0' || *s > '9') return 0;
  for (;;) {
    int64_t part = 0; while (*s >= '0' && *s <= '9' && part < 1000) part = part * 10 + (*s++ - '0');
    v = v * 60 + part;
    if (++k == 3 || *s != ':') break;
    s++;
  }
  while (k++ < 3) v *= 60;
  *out = sign * v; return s;
}
/* ",Mm.w.d[/time]": the day of a month on which summer time begins or ends, as the moment in local time of that year. */
static const char* zone_when(const char* s, int64_t year, int64_t* local) {
  int64_t v[3] = {0, 0, 0}, time = 7200;
  if (*s++ != ',' || *s++ != 'M') return 0;
  for (int i = 0; i < 3; i++) {
    if (i && *s++ != '.') return 0;
    if (*s < '0' || *s > '9') return 0;
    while (*s >= '0' && *s <= '9' && v[i] < 100) v[i] = v[i] * 10 + (*s++ - '0');
  }
  if (v[0] < 1 || v[0] > 12 || v[1] < 1 || v[1] > 5 || v[2] > 6) return 0;
  if (*s == '/' && !(s = zone_hms(s + 1, &time))) return 0;
  int64_t first = zone_days(year, v[0], 1), next = v[0] == 12 ? zone_days(year + 1, 1, 1) : zone_days(year, v[0] + 1, 1);
  int64_t weekday = ((first % 7) + 11) % 7; /* 1 January 1970 was a Thursday */
  int64_t day = first + (v[2] - weekday + 7) % 7 + (v[1] - 1) * 7;
  while (day >= next) day -= 7;
  *local = day * 86400 + time;
  return s;
}
/* A rule such as "CET-1CEST,M3.5.0,M10.5.0/3". POSIX counts west of UTC; Heme east. */
static bool zone_rule(const char* s, int64_t at, int64_t* east) {
  int64_t std, dst, start, end;
  if (!(s = zone_name(s)) || !(s = zone_hms(s, &std))) return false;
  std = -std;
  if (!*s || *s == '\n') { *east = std; return true; }
  if (!(s = zone_name(s))) return false;
  dst = std + 3600;
  if (*s != ',' && *s && *s != '\n') { if (!(s = zone_hms(s, &dst))) return false; dst = -dst; }
  int64_t year = zone_year(at / 86400 - (at < 0 && at % 86400));
  const char* e = zone_when(s, year, &start);
  if (!e || !zone_when(e, year, &end)) { *east = std; return true; }
  start -= std; end -= dst;
  bool summer = start < end ? at >= start && at < end : !(at >= end && at < start);
  *east = summer ? dst : std;
  return true;
}
/* A TZif file: the change before `at`, and after the last one the rule at its end. */
static bool zone_tzif(const uint8_t* b, size_t n, int64_t at, int64_t* east) {
  size_t o = 0; int width = 4;
  for (int pass = 0; pass < 2; pass++) {
    if (o + 44 > n || memcmp(b + o, "TZif", 4)) return false;
    int64_t c[6]; for (int i = 0; i < 6; i++) { c[i] = zone_be(b + o + 20 + 4 * i, 4); if (c[i] < 0 || c[i] > 60000) return false; }
    int64_t isut = c[0], isstd = c[1], leap = c[2], times = c[3], types = c[4], chars = c[5];
    size_t data = o + 44, size = (size_t)(times * width + times + types * 6 + chars + leap * (width + 4) + isstd + isut);
    if (types == 0 || data + size > n) return false;
    if (pass == 0 && b[o + 4] >= '2') { o = data + size; width = 8; continue; }
    const uint8_t *when = b + data, *which = when + times * width, *type = which + times;
    int64_t k = -1;
    for (int64_t i = 0; i < times && zone_be(when + i * width, width) <= at; i++) k = i;
    uint8_t t = k >= 0 ? which[k] : 0;
    if (t >= types) return false;
    *east = zone_be(type + t * 6, 4);
    /* The rule for the years after the last change, which a small file relies on. */
    size_t f = data + size;
    if (width == 8 && k == times - 1 && f + 1 < n && b[f] == '\n') {
      char rule[64]; size_t m = 0;
      while (f + 1 + m < n && b[f + 1 + m] != '\n' && m + 1 < sizeof rule) { rule[m] = (char)b[f + 1 + m]; m++; }
      rule[m] = 0;
      int64_t e; if (m && zone_rule(rule, at, &e)) *east = e;
    }
    return true;
  }
  return false;
}
static int64_t zone_here(int64_t at, const char* tz, size_t (*slurp)(const char*, void*, size_t)) {
  static uint8_t file[1 << 16]; char path[320]; int64_t east = 0; size_t n;
  if (tz) {
    /* Set but empty, or not understood, is UTC, as for the computer's own programs. */
    if (*tz == ':') tz++;
    bool name = *tz && str_len(tz) < 200;
    for (const char* s = tz; *s; s++) if (s[0] == '.' && s[1] == '.') name = false;
    if (name) {
      put_str(*tz == '/' ? path : put_str(path, "/usr/share/zoneinfo/"), tz);
      if ((n = slurp(path, file, sizeof file)) && zone_tzif(file, n, at, &east)) return east;
    }
    return zone_rule(tz, at, &east) ? east : 0;
  }
  if ((n = slurp("/etc/localtime", file, sizeof file)) && zone_tzif(file, n, at, &east)) return east;
  return 0;
}
#endif
