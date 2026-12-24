/* Sound on a computer that is only Heme, through Linux's own interface for it (ALSA's ioctls, no library).
   The kernel plays 16-bit mono at 24,000 a second and hears 16-bit mono at 16,000; this turns that into what
   the card takes. A card is opened only while something plays or the kernel listens, so nothing hums.

   Which card: a USB one first (somebody plugged it in to be used), then the computer's own, then a screen's
   (HDMI). The volume is the kernel's to decide (core/machine.blood) and is done here on the samples, the same on
   every card; the card's own controls are set once to a little under full, as a fresh Linux leaves many silent. */
#include "init.h"
#include <dirent.h>
#include <sound/asound.h>
#include <string.h>
#include <sys/ioctl.h>

enum { OUT_RATE = 24000, IN_RATE = 16000, PIECE = 3200 /* a tenth of a second for the kernel */ };

typedef struct { int fd; uint32_t rate, channels, period, buffer; char name[80]; } pcm_t;
typedef struct { uint32_t from, to, phase; int16_t last; } resample_t;

static pcm_t out = {.fd = -1}, in = {.fd = -1};
static char out_path[40], in_path[40], out_card[40], in_card[40];
static bool fresh = true, looked_once, rescan = true, muted;
static int volume = 60, told_volume = -1; static bool told_muted, told_has, told_hears;
static uint64_t idle_since;
static int16_t pending[32768 * 2]; static uint32_t pending_frames, pending_at; /* in the card's format, not yet taken */
static resample_t up, down;
static uint8_t heard[PIECE]; static uint32_t heard_len;
static uint32_t played_total, heard_total;

/* What the card's name says about where its sound comes out. 3 USB, 2 the computer's own, 1 a screen. */
static int rank(const char* card_driver, const char* pcm_name) {
  if (strstr(card_driver, "USB")) return 3;
  if (strstr(pcm_name, "HDMI") || strstr(pcm_name, "DisplayPort") || strstr(card_driver, "hdmi") || strstr(card_driver, "HDMI")) return 1;
  return 2;
}

/* The best device for one way, as /dev/snd/pcmCxDy[pc], with its card's control device. */
static bool find(bool capture, char* path, size_t size, char* control, size_t csize, char* label, size_t lsize) {
  DIR* d = opendir("/dev/snd"); struct dirent* e; int best = 0; path[0] = 0;
  if (!d) return false;
  while ((e = readdir(d))) {
    unsigned card, dev; char way;
    if (sscanf(e->d_name, "pcmC%uD%u%c", &card, &dev, &way) != 3 || way != (capture ? 'c' : 'p') || card > 31 || dev > 63) continue;
    char p[40], c[40]; snprintf(p, sizeof p, "/dev/snd/%s", e->d_name); snprintf(c, sizeof c, "/dev/snd/controlC%u", card);
    struct snd_pcm_info info = {0}; struct snd_ctl_card_info ci = {0};
    int fd = open(p, O_RDWR | O_NONBLOCK | O_CLOEXEC); if (fd < 0) continue;
    bool ok = ioctl(fd, SNDRV_PCM_IOCTL_INFO, &info) == 0; close(fd);
    fd = open(c, O_RDWR | O_CLOEXEC); if (fd >= 0) { ioctl(fd, SNDRV_CTL_IOCTL_CARD_INFO, &ci); close(fd); }
    if (!ok) continue;
    int r = rank((char*)ci.driver, (char*)info.name) * 1000 - (int)card * 64 - (int)dev; /* the first card and device of a kind */
    if (r > best) {
      best = r; snprintf(path, size, "%s", p); snprintf(control, csize, "%s", c);
      snprintf(label, lsize, "%.30s, %.40s", (char*)ci.name, (char*)info.name);
    }
  }
  closedir(d);
  return path[0] != 0;
}

/* The card's own controls: switched on and set a little under full, for the way it is used. Microphones that
   play straight into the speakers ("Mic Playback") stay off, or the room would whistle. */
static void controls(const char* control, bool capture) {
  int fd = open(control, O_RDWR | O_CLOEXEC); if (fd < 0) return;
  struct snd_ctl_elem_list list = {0};
  if (ioctl(fd, SNDRV_CTL_IOCTL_ELEM_LIST, &list) < 0 || !list.count) { close(fd); return; }
  uint32_t n = list.count > 256 ? 256 : list.count; static struct snd_ctl_elem_id ids[256];
  list.space = n; list.pids = ids; list.offset = 0;
  if (ioctl(fd, SNDRV_CTL_IOCTL_ELEM_LIST, &list) < 0) { close(fd); return; }
  for (uint32_t i = 0; i < list.used && i < n; i++) {
    const char* name = (const char*)ids[i].name; bool sw = strstr(name, " Switch"), vol = strstr(name, " Volume");
    if (!sw && !vol) continue;
    if (capture) { if (!strstr(name, "Capture")) continue; }
    else {
      static const char* const outs[] = {"Master", "Headphone", "Speaker", "PCM", "Front", "Surround", "Center", "LFE", "Side", "Bass Speaker", "Line Out", "IEC958", 0};
      bool mine = strstr(name, "Playback") && !strstr(name, "Beep") && !strstr(name, "Loopback") && !strstr(name, "Mic"); /* "Front Mic Playback" too */
      bool known = false; for (int k = 0; outs[k]; k++) known |= !strncmp(name, outs[k], strlen(outs[k]));
      if (!mine || !known || !strncmp(name, "PC Speaker", 10)) continue;
    }
    struct snd_ctl_elem_info info = {.id = ids[i]};
    if (ioctl(fd, SNDRV_CTL_IOCTL_ELEM_INFO, &info) < 0 || info.count < 1 || info.count > 8) continue;
    struct snd_ctl_elem_value v = {.id = ids[i]};
    if (info.type == SNDRV_CTL_ELEM_TYPE_BOOLEAN && sw) for (uint32_t k = 0; k < info.count; k++) v.value.integer.value[k] = 1;
    else if (info.type == SNDRV_CTL_ELEM_TYPE_INTEGER && vol) {
      long lo = info.value.integer.min, hi = info.value.integer.max; if (hi <= lo) continue;
      for (uint32_t k = 0; k < info.count; k++) v.value.integer.value[k] = lo + (hi - lo) * (capture ? 80 : 90) / 100;
    }
    else continue;
    ioctl(fd, SNDRV_CTL_IOCTL_ELEM_WRITE, &v);
  }
  close(fd);
}

/* Setting a device up: 16 bits, interleaved, as near to the rate and channels wanted as it allows, with a short
   buffer so that what stops stops soon. */
static struct snd_mask* mask(struct snd_pcm_hw_params* p, int which) { return &p->masks[which - SNDRV_PCM_HW_PARAM_FIRST_MASK]; }
static struct snd_interval* range(struct snd_pcm_hw_params* p, int which) { return &p->intervals[which - SNDRV_PCM_HW_PARAM_FIRST_INTERVAL]; }
static void only(struct snd_pcm_hw_params* p, int which, unsigned v) { struct snd_mask* m = mask(p, which); memset(m, 0, sizeof *m); m->bits[v >> 5] |= 1u << (v & 31); }
static void between(struct snd_pcm_hw_params* p, int which, unsigned lo, unsigned hi) { struct snd_interval* r = range(p, which); r->min = lo; r->max = hi; r->openmin = r->openmax = 0; r->integer = 0; r->empty = 0; }
static void anything(struct snd_pcm_hw_params* p) {
  memset(p, 0, sizeof *p);
  for (int i = 0; i <= SNDRV_PCM_HW_PARAM_LAST_MASK - SNDRV_PCM_HW_PARAM_FIRST_MASK; i++) memset(&p->masks[i], 0xff, sizeof p->masks[i]);
  for (int i = 0; i <= SNDRV_PCM_HW_PARAM_LAST_INTERVAL - SNDRV_PCM_HW_PARAM_FIRST_INTERVAL; i++) { p->intervals[i].min = 0; p->intervals[i].max = ~0u; }
  p->rmask = ~0u; p->info = ~0u;
}
static bool pcm_open(pcm_t* d, const char* path, bool capture, uint32_t want_rate) {
  struct snd_pcm_hw_params p;
  d->fd = open(path, O_RDWR | O_NONBLOCK | O_CLOEXEC);
  if (d->fd < 0) { say("HEME sound: %s can't be opened: %s", path, strerror(errno)); return false; }
  anything(&p);
  only(&p, SNDRV_PCM_HW_PARAM_ACCESS, SNDRV_PCM_ACCESS_RW_INTERLEAVED);
  only(&p, SNDRV_PCM_HW_PARAM_FORMAT, SNDRV_PCM_FORMAT_S16_LE);
  only(&p, SNDRV_PCM_HW_PARAM_SUBFORMAT, SNDRV_PCM_SUBFORMAT_STD);
  if (ioctl(d->fd, SNDRV_PCM_IOCTL_HW_REFINE, &p) < 0) { say("HEME sound: %s takes no 16-bit sound", path); goto fail; }
  struct snd_interval *ch = range(&p, SNDRV_PCM_HW_PARAM_CHANNELS), *rt = range(&p, SNDRV_PCM_HW_PARAM_RATE);
  unsigned channels = ch->min <= 1 && ch->max >= 1 ? 1 : ch->min <= 2 && ch->max >= 2 ? 2 : ch->min;
  /* The rate wanted, or the one of 48,000 and 44,100 it has, or the nearest it allows. */
  unsigned rate = want_rate;
  if (rate < rt->min || rate > rt->max) rate = 48000 >= rt->min && 48000 <= rt->max ? 48000 : 44100 >= rt->min && 44100 <= rt->max ? 44100 : rate < rt->min ? rt->min : rt->max;
  between(&p, SNDRV_PCM_HW_PARAM_CHANNELS, channels, channels);
  between(&p, SNDRV_PCM_HW_PARAM_RATE, rate, rate);
  between(&p, SNDRV_PCM_HW_PARAM_PERIOD_TIME, 10000, 50000);
  between(&p, SNDRV_PCM_HW_PARAM_BUFFER_TIME, 80000, 250000);
  p.rmask = ~0u;
  if (ioctl(d->fd, SNDRV_PCM_IOCTL_HW_PARAMS, &p) < 0) {
    /* Some cards know only their own buffer sizes: then any. */
    between(&p, SNDRV_PCM_HW_PARAM_PERIOD_TIME, 0, ~0u); between(&p, SNDRV_PCM_HW_PARAM_BUFFER_TIME, 0, 500000);
    between(&p, SNDRV_PCM_HW_PARAM_PERIOD_SIZE, 0, ~0u); between(&p, SNDRV_PCM_HW_PARAM_BUFFER_SIZE, 0, ~0u);
    between(&p, SNDRV_PCM_HW_PARAM_PERIOD_BYTES, 0, ~0u); between(&p, SNDRV_PCM_HW_PARAM_BUFFER_BYTES, 0, ~0u);
    between(&p, SNDRV_PCM_HW_PARAM_PERIODS, 0, ~0u); p.rmask = ~0u;
    if (ioctl(d->fd, SNDRV_PCM_IOCTL_HW_PARAMS, &p) < 0) { say("HEME sound: %s can't be set up: %s", path, strerror(errno)); goto fail; }
  }
  d->channels = range(&p, SNDRV_PCM_HW_PARAM_CHANNELS)->min; d->rate = range(&p, SNDRV_PCM_HW_PARAM_RATE)->min;
  d->period = range(&p, SNDRV_PCM_HW_PARAM_PERIOD_SIZE)->min; d->buffer = range(&p, SNDRV_PCM_HW_PARAM_BUFFER_SIZE)->min;
  if (d->channels < 1 || d->channels > 8 || d->rate < 4000 || d->rate > 192000 || !d->buffer) { say("HEME sound: %s set itself up oddly", path); goto fail; }
  if (ioctl(d->fd, SNDRV_PCM_IOCTL_PREPARE) < 0) goto fail;
  if (capture && ioctl(d->fd, SNDRV_PCM_IOCTL_START) < 0) { say("HEME sound: the microphone won't start: %s", strerror(errno)); goto fail; }
  say("HEME sound: %s %s, %u a second, %u channels, a buffer of %u ms", capture ? "listening on" : "playing on", d->name, d->rate, d->channels, d->buffer * 1000 / d->rate);
  return true;
fail:
  close(d->fd); d->fd = -1; return false;
}
static void pcm_close(pcm_t* d) { if (d->fd >= 0) { ioctl(d->fd, SNDRV_PCM_IOCTL_DROP); close(d->fd); } d->fd = -1; }

/* Straight lines between samples: good enough for a bell and a voice, and the same at every rate. `last` is the
   sample before this piece, so pieces join without a click. `room` must hold all that n samples make. */
static uint32_t resample(resample_t* r, const int16_t* from, uint32_t n, int16_t* to, uint32_t room) {
  uint32_t made = 0;
  if (r->from == r->to) { for (; made < n && made < room; made++) to[made] = from[made]; if (n) r->last = from[n - 1]; return made; }
  for (;;) {
    uint32_t at = r->phase / r->to, frac = r->phase % r->to; /* position in from[], counting `last` as -1 */
    if (at >= n || made >= room) break;
    int32_t a = at == 0 ? r->last : from[at - 1], b = from[at];
    to[made++] = (int16_t)(a + (int32_t)((int64_t)(b - a) * frac / r->to));
    r->phase += r->from;
  }
  if (n) { r->last = from[n - 1]; r->phase -= n * r->to; }
  return made;
}

/* The volume as a gain in 1/32768ths: by the square, which sounds even from step to step. */
static int32_t gain(void) { return muted ? 0 : volume * volume * 32768 / 10000; }

/* The kernel has its powers from when it started, before a card was looked for: it is told what there is. */
static void tell(void) {
  bool has = out_path[0] != 0, hears = in_path[0] != 0; char text[64];
  if (!fresh && has == told_has && hears == told_hears && volume == told_volume && muted == told_muted) return;
  if (has) snprintf(text, sizeof text, "sound %d %d\nmicrophone %d\n", volume, muted, hears); else snprintf(text, sizeof text, "sound none\nmicrophone %d\n", hears);
  fresh = false; told_has = has; told_hears = hears; told_volume = volume; told_muted = muted; on_machine(text);
}

static void look(void) {
  char ctl[40], label[80];
  rescan = false;
  bool o = find(false, out_path, sizeof out_path, ctl, sizeof ctl, label, sizeof label);
  if (o && strcmp(ctl, out_card)) { snprintf(out_card, sizeof out_card, "%s", ctl); controls(ctl, false); snprintf(out.name, sizeof out.name, "%s", label); }
  if (!o) { out_card[0] = 0; pcm_close(&out); }
  bool i = find(true, in_path, sizeof in_path, ctl, sizeof ctl, label, sizeof label);
  if (i && strcmp(ctl, in_card)) { snprintf(in_card, sizeof in_card, "%s", ctl); controls(ctl, true); snprintf(in.name, sizeof in.name, "%s", label); }
  if (!i) { in_card[0] = 0; pcm_close(&in); }
  if (!looked_once || o != told_has) say("HEME sound: %s%s; %s%s", o ? "plays on " : "nothing to play sound on", o ? out.name : "", i ? "a microphone on " : "no microphone", i ? in.name : "");
  looked_once = true;
}

void sound_fresh(void) { fresh = true; }
void sound_rescan(void) { rescan = true; }
uint32_t sound_powers(void) { return (out_path[0] ? 64u : 0u) | (in_path[0] ? 32u : 0u); }

/* What the person chose last time, kept beside the ledger. */
static void remember(void) { char text[16]; snprintf(text, sizeof text, "%d %d\n", volume, muted); kept_write("volume", text); }
bool sound_order(const char* text) {
  if (!strncmp(text, "volume ", 7)) { int v = atoi(text + 7); volume = v < 0 ? 0 : v > 100 ? 100 : v; muted = false; }
  else if (!strncmp(text, "mute ", 5)) muted = text[5] == '1';
  else return false;
  say("HEME sound: volume %d%s", volume, muted ? ", muted" : "");
  remember(); tell();
  return true;
}

/* Gives the card as much of what waits as it has room for. */
static void write_out(void) {
  while (pending_frames > pending_at) {
    struct snd_xferi x = {.buf = pending + pending_at * out.channels, .frames = pending_frames - pending_at};
    if (ioctl(out.fd, SNDRV_PCM_IOCTL_WRITEI_FRAMES, &x) < 0) {
      if (errno == EPIPE || errno == ESTRPIPE) { ioctl(out.fd, SNDRV_PCM_IOCTL_PREPARE); continue; } /* it ran dry: on again */
      if (errno != EAGAIN) { say("HEME sound: playing failed: %s", strerror(errno)); pcm_close(&out); pending_frames = pending_at = 0; }
      return;
    }
    pending_at += (uint32_t)x.result;
  }
  pending_frames = pending_at = 0;
}
bool sound_hungry(void) {
  if (!out_path[0]) return false;
  if (out.fd < 0) {
    if (!pcm_open(&out, out_path, false, 48000)) { out_path[0] = 0; return false; }
    up = (resample_t){OUT_RATE, out.rate, 0, 0};
  }
  write_out();
  if (out.fd < 0 || pending_frames) return false;
  struct snd_pcm_status s = {0};
  if (ioctl(out.fd, SNDRV_PCM_IOCTL_STATUS, &s) < 0) return true;
  /* Room for more, or nothing is playing yet. */
  return s.state != SNDRV_PCM_STATE_RUNNING || s.avail >= out.period;
}
void sound_feed(const uint8_t* pcm, uint32_t len) {
  static int16_t mono[8192]; /* 480 samples at 24,000 make at most 3,840 at 192,000 */
  if (out.fd < 0 || !len) return;
  idle_since = 0;
  const int16_t* from = (const int16_t*)pcm; uint32_t n = len / 2, g = (uint32_t)gain();
  while (n) {
    uint32_t take = n > 480 ? 480 : n; int16_t piece[480];
    for (uint32_t i = 0; i < take; i++) piece[i] = (int16_t)((int32_t)from[i] * (int32_t)g / 32768);
    uint32_t made = resample(&up, piece, take, mono, sizeof mono / sizeof mono[0]);
    if (pending_frames + made > sizeof pending / sizeof pending[0] / out.channels) made = (uint32_t)(sizeof pending / sizeof pending[0] / out.channels) - pending_frames;
    for (uint32_t i = 0; i < made; i++) for (uint32_t c = 0; c < out.channels; c++) pending[(pending_frames + i) * out.channels + c] = mono[i];
    pending_frames += made; from += take; n -= take;
  }
  played_total += len;
  write_out();
}

/* Called on every turn of the program: closes what isn't needed, and gives the kernel what was heard. */
void sound_run(uint64_t now, bool playing, bool listening, void (*hear)(const uint8_t* pcm, uint32_t len)) {
  if (!opt.system) return;
  static bool started; if (!started) {
    started = true; char text[32];
    if (kept_read("volume", text, sizeof text)) { int v = 0, m = 0; if (sscanf(text, "%d %d", &v, &m) >= 1) { volume = v < 0 ? 0 : v > 100 ? 100 : v; muted = m == 1; say("HEME sound: volume %d%s, as it was kept", volume, muted ? ", muted" : ""); } }
  }
  /* heme.hear-test: the microphone is opened for two seconds at the start and what came is counted, since only a
     call or a held button with a device that has ears would open it otherwise (tools/linux_vm_test.py sound). */
  static uint64_t test_until; static bool tested, test_asked; char flag[8];
  if (!test_asked && in_path[0]) { test_asked = true; if (boot_option("heme.hear-test", flag, sizeof flag)) test_until = now + 2000; }
  if (test_until && !tested && now > test_until) { tested = true; say("HEME sound: heard %u bytes from the microphone", heard_total); }
  listening = listening || (test_until && !tested);
  static uint64_t looked;
  if (rescan || now - looked > 5000) { looked = now; look(); }
  tell();
  if (out.fd >= 0 && !playing && !pending_frames) {
    if (!idle_since) idle_since = now;
    if (now - idle_since > 1500) { pcm_close(&out); say("HEME sound: played %u bytes", played_total); played_total = 0; } /* what was written has been heard by then */
  }
  if (listening && in_path[0] && in.fd < 0) {
    if (pcm_open(&in, in_path, true, IN_RATE)) { down = (resample_t){in.rate, IN_RATE, 0, 0}; heard_len = 0; } else in_path[0] = 0;
  }
  if (!listening && in.fd >= 0) { pcm_close(&in); if (heard_len) hear(heard, heard_len); heard_len = 0; }
  while (in.fd >= 0) {
    /* 2,048 frames at no less than 4,000 a second make at most 8,192 samples at 16,000 */
    static int16_t frames[2048 * 8], mono[2048], at16[8192];
    uint32_t room = 2048;
    struct snd_xferi x = {.buf = frames, .frames = room};
    if (ioctl(in.fd, SNDRV_PCM_IOCTL_READI_FRAMES, &x) < 0) {
      if (errno == EPIPE) { ioctl(in.fd, SNDRV_PCM_IOCTL_PREPARE); ioctl(in.fd, SNDRV_PCM_IOCTL_START); continue; }
      if (errno != EAGAIN) { say("HEME sound: the microphone stopped: %s", strerror(errno)); pcm_close(&in); }
      break;
    }
    uint32_t n = (uint32_t)x.result; if (!n) break;
    for (uint32_t i = 0; i < n; i++) { int32_t s = 0; for (uint32_t c = 0; c < in.channels; c++) s += frames[i * in.channels + c]; mono[i] = (int16_t)(s / (int32_t)in.channels); }
    uint32_t made = resample(&down, mono, n, at16, sizeof at16 / sizeof at16[0]);
    for (uint32_t i = 0; i < made; i++) {
      heard[heard_len++] = (uint8_t)at16[i]; heard[heard_len++] = (uint8_t)((uint16_t)at16[i] >> 8);
      if (heard_len == PIECE) { heard_total += heard_len; hear(heard, heard_len); heard_len = 0; }
    }
    if (n < room) break;
  }
}
/* While sound plays or is heard, the program has to come back soon. */
int sound_poll(struct pollfd* p) {
  int n = 0;
  if (out.fd >= 0 && (pending_frames || !idle_since)) p[n++] = (struct pollfd){out.fd, POLLOUT, 0}; /* not once it has run dry */
  if (in.fd >= 0) p[n++] = (struct pollfd){in.fd, POLLIN, 0};
  return n;
}
