/* Stands between the Windows body and the fake kernel (fake_kernel.c), and adds what that one does
   not ask for: helper jobs and sound. More typed lines, for windows_test.py:

     helper KIND TEXT   a job; ^ in TEXT is a line end. Its whole answer is written as notes
     listen 1|0         the microphone
     tone MS            that much sound to play */
#include "heme.h"
#include <string.h>
typedef uint8_t u8;

static char line[4096]; static u32 line_len, job_len, job_id, tone, tone_at, seconds; static char job[4200]; static int listening;
static int is(const char* s) { u32 i = 0; for (; s[i]; i++) if (i >= line_len || line[i] != s[i]) return 0; return (int)i; }
static u32 number(u32 at) { u32 n = 0; for (; at < line_len && line[at] >= '0' && line[at] <= '9'; at++) n = n * 10 + (u32)(line[at] - '0'); return n; }

u64 test_boot(w2c_heme* i, u32 c, u32 r, u64 wall, u32 powers, u32 p, u32 n) { line_len = job_len = tone = 0; listening = 0; return w2c_heme_heme_boot(i, c, r, wall, powers, p, n); }
void test_key(w2c_heme* i, u64 h, u32 code, u32 mods) {
  int at; (void)seconds;
  if (code == 13) {
    if ((at = is("helper "))) {
      u32 n = 0, id = ++job_id, space = 0; char t[12]; int k = 0; do t[k++] = (char)('0' + id % 10); while (id /= 10); while (k) job[n++] = t[--k];
      job[n++] = ' ';
      for (u32 j = (u32)at; j < line_len; j++) { char c = line[j]; if (c == ' ' && !space) { space = 1; c = '\n'; } else if (c == '^') c = '\n'; job[n++] = c; }
      if (!space) job[n++] = '\n';
      job_len = n;
    } else if ((at = is("listen "))) listening = (int)number((u32)at);
    else if ((at = is("tone "))) { tone = number((u32)at) * 24; tone_at = 0; }
    line_len = 0;
  } else if (code >= 32 && code < 127 && line_len < sizeof line) line[line_len++] = (char)code;
  w2c_heme_heme_key(i, h, code, mods);
}
u32 test_tick(w2c_heme* i, u64 h, u64 now) { u32 w = w2c_heme_heme_tick(i, h, now); return w | (listening ? 128u : 0) | (tone_at < tone ? 256u : 0) | (job_len ? 512u : 0); }
u32 test_job_out(w2c_heme* i, u64 h, u32 to, u32 cap) { u32 n = job_len; (void)h; if (!n || n > cap) return 0; memcpy(i->w2c_memory.data + to, job, n); job_len = 0; return n; }
void test_job_in(w2c_heme* i, u64 h, u32 id, u32 status, u32 p, u32 n) {
  w2c_heme_heme_job_in(i, h, id, status, p, n);
  for (u32 at = 0; at < n && at < 20000; at += 150) w2c_heme_heme_note(i, h, p + at, n - at < 150 ? n - at : 150);
}
u32 test_play_out(w2c_heme* i, u64 h, u32 to, u32 cap) {
  u32 n = tone - tone_at < 2048 ? tone - tone_at : 2048; (void)h; (void)cap;
  for (u32 k = 0; k < n; k++) { int16_t v = (tone_at + k) / 27 & 1 ? 4000 : -4000; memcpy(i->w2c_memory.data + to + k * 2, &v, 2); }
  tone_at += n; return n * 2;
}
