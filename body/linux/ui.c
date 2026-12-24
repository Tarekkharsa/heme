/* Heme itself: the loop that carries keys and touches in and the picture out. It is a process of
   its own, so that whatever happens here, the one that started it can start it again. */
#include "init.h"
#include "battery.h"
#include "strain.h"
#include "keep_posix.h"
#include <signal.h>
#include <sys/mman.h>
#include <sys/prctl.h>
#include <sys/random.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/wait.h>

static size_t slurp(const char* path, void* to, size_t cap) {
  int fd = open(path, O_RDONLY | O_CLOEXEC); if (fd < 0) return 0;
  ssize_t n = read(fd, to, cap); close(fd); return n > 0 ? (size_t)n : 0;
}

shared_t* shared;
static kernel_t K;
static uint32_t* picture; static uint32_t letters; static int cell_w, cell_h, paint_w, times, off_x, off_y, use_h;
static bool awake; /* the kernel has started */
static bool board, board_dirty, leaving, all_dirty; static uint64_t used_at, touched_at;
static double mouse_x, mouse_y; static bool mouse_on, mouse_down, finger_on_board, finger_in, open_board; static int at_x = -1, at_y = -1;
static volatile sig_atomic_t told_to_go;
static char damaged[700], half[700];
static char secret[256]; static size_t secret_len; static bool asking, entered, gave_up; /* a password being typed */
static void ask_key(uint32_t code);

static uint64_t wall(void) { return unix_ms() + zone_minutes() * 60000; }
static void on_term(int s) { (void)s; told_to_go = 1; }

/* The picture */

static void lay_out(void) {
  char t[16]; int W = (int)screen.w, H = (int)screen.h, scale = 0;
  if (setting("scale", t, sizeof t) || boot_option("heme.scale", t, sizeof t)) scale = atoi(t);
  if (scale < 1) {
    double inch = screen.mm_w > 40 && screen.mm_h > 40 ? screen.mm_w / 25.4 : 0, dense = inch ? W / inch : 0;
    scale = dense > 60 && dense < 900 ? (int)(dense / 110 + 0.5) : H > W ? W / 360 : 1;
    if (scale < (W + 1919) / 1920) scale = (W + 1919) / 1920; /* a television is far away, whatever its size */
    while (scale > 1 && W / (10 * scale) < 34) scale--;
  }
  while (scale > 1 && (W / (10 * scale) < 20 || H / (20 * scale) < 10)) scale--;
  if (scale < 1) scale = 1;
  /* The kernel draws cells of 10 to 64 pixels; larger ones are those, repeated. */
  cell_w = (int)kernel_cell(10 * scale, letters, W); times = (cell_w + 63) / 64; paint_w = cell_w / times; cell_w = paint_w * times; cell_h = 2 * cell_w;
  free(picture); picture = calloc((size_t)W * H, 4);
  if (!picture) { say("HEME program: not enough memory for the picture"); _exit(LEAVE_BROKEN); }
  board_layout(W, H, cell_h);
  if (mouse_x >= W || mouse_y >= H) { mouse_x = W / 2; mouse_y = H / 2; }
}
static void count_cells(void) {
  use_h = (int)screen.h - (board ? board_height() : 0);
  K.cols = screen.w / cell_w; K.rows = use_h / cell_h;
  if (K.cols > 400) K.cols = 400;
  if (K.rows > 200) K.rows = 200;
  off_x = ((int)screen.w - (int)K.cols * cell_w) / 2; off_y = board ? 0 : (use_h - (int)K.rows * cell_h) / 2;
}

static char probe_hub[300];
/* An invitation in the settings counts only while the kernel knows no circle, so one joined later
   stays. Asked at every start of the kernel, since it may come back without the circle it had. */
static void enter_circle(void) {
  static char to[400]; uint32_t len = 0;
  if (probe_hub[0]) return;
  link_to(""); /* a new kernel starts with a new connection */
  if (!kernel_dial(&K, &len)) return;
  if (len && len < sizeof to) { memcpy(to, kernel_at(&K, K.buf), len); to[len] = 0; link_to(to); return; }
  if (setting("circle", to, sizeof to) && !kernel_join(&K, to)) say("HEME kernel: the invitation in the settings stopped it");
  explicit_bzero(to, sizeof to);
}

/* Every start of the kernel gets new random numbers: with the old ones a start whose save was missed would repeat its keys. */
static bool born_again(bool crashed, uint32_t* result) { K.seeded = getrandom(K.seed, 32, 0) == 32; return kernel_start(&K, wall(), crashed, result); }
static void revive(void) {
  say("HEME kernel trapped: %s; starting it again from the ledger", K.trap ? K.trap : "?");
  if (kernel_hopeless(&K, now_ms())) { say("HEME kernel keeps failing; the ledger is untouched"); _exit(LEAVE_BROKEN); }
  if (!born_again(true, 0)) { say("HEME kernel did not start again: %s", K.trap ? K.trap : "?"); _exit(LEAVE_BROKEN); }
  enter_circle(); all_dirty = true; wifi_fresh(); power_fresh(); stick_fresh(); install_fresh(); sound_fresh();
}
#define TRY(call) do { if (!(call)) revive(); } while (0)

static void clear_picture(void) {
  uint32_t ground = K.px && K.px_len ? *(uint32_t*)kernel_at(&K, K.px) : 0;
  for (size_t i = 0; i < (size_t)screen.w * screen.h; i++) picture[i] = ground;
}
static void paint(void) {
  uint32_t rows = 0, stride = K.cols * paint_w, count = stride * K.rows * 2 * paint_w;
  if (!K.px || K.px_len < count) { TRY(kernel_pixels(&K, count)); if (!K.px) return; }
  TRY(kernel_paint(&K, stride, paint_w, 0, &rows));
  if (!K.px) return;
  if (all_dirty) { clear_picture(); rows = K.rows; }
  uint32_t first = rows >> 16, end = rows & 0xffff; if (end > K.rows) end = K.rows;
  const uint32_t* px = (const uint32_t*)kernel_at(&K, K.px);
  int y0 = (int)first * cell_h, y1 = (int)end * cell_h;
  for (int y = y0; y < y1; y++) {
    uint32_t* to = picture + (size_t)(y + off_y) * screen.w + off_x;
    if (times > 1 && y % times) { memcpy(to, to - screen.w, stride * times * 4); continue; }
    const uint32_t* from = px + (size_t)(y / times) * stride;
    if (times == 1) memcpy(to, from, stride * 4);
    else for (uint32_t x = 0; x < stride; x++) for (int k = 0; k < times; k++) *to++ = from[x];
  }
  if (board && (all_dirty || board_dirty)) { board_draw(picture, px[0]); if (!all_dirty) screen_show(picture, 0, use_h, screen.w, screen.h); }
  if (all_dirty) screen_show(picture, 0, 0, screen.w, screen.h); else if (y1 > y0) screen_show(picture, off_x, y0 + off_y, off_x + K.cols * cell_w, y1 + off_y);
  all_dirty = board_dirty = false;
}
static bool resize_letters(void) {
  uint32_t size = letters;
  TRY(kernel_letters(&K, &size));
  if (size == letters) return false;
  letters = size; lay_out(); count_cells(); TRY(kernel_resize(&K, K.cols, K.rows));
  say("HEME letters: size %u, %ux%u cells", letters, K.cols, K.rows);
  return all_dirty = true;
}
static void show_board(bool on) {
  if (board == on) return;
  board = on; count_cells(); TRY(kernel_resize(&K, K.cols, K.rows)); all_dirty = true;
}

/* A few lines of the body's own, for when the kernel can't say it. */
static void plain_words(const char* text) {
  int scale = cell_h / 20, y = (int)screen.h / 3, x = cell_w * 2;
  for (size_t i = 0; i < (size_t)screen.w * screen.h; i++) picture[i] = 0x101014;
  while (*text) {
    char line[200]; size_t n = strcspn(text, "\n"), room = screen.w / cell_w - 4; if (n > room) { n = room; while (n > 1 && text[n] != ' ') n--; }
    snprintf(line, sizeof line, "%.*s", (int)n, text); text += n; if (*text) text++;
    if (y + cell_h <= (int)screen.h) draw_text(picture, screen.w, x, y, line, 0xD8D8E0, 0x101014, scale);
    y += cell_h * 3 / 2;
  }
  screen_show(picture, 0, 0, screen.w, screen.h);
}

/* What the devices say */

void on_key(uint32_t code, uint32_t mods) {
  used_at = now_ms();
  if (asking) { ask_key(code); return; }
  if (!awake) return;
  if (board) show_board(false); /* there is a real one after all */
  TRY(kernel_key(&K, code, mods));
}
void on_power(void) { say("HEME power button"); leaving = true; if (asking) told_to_go = 1; }
static bool to_cell(int x, int y, int* cx, int* cy) {
  *cx = (x - off_x) / cell_w; *cy = (y - off_y) / cell_h;
  bool in = x >= off_x && y >= off_y && *cx < (int)K.cols && *cy < (int)K.rows;
  *cx = *cx < 0 ? 0 : *cx >= (int)K.cols ? (int)K.cols - 1 : *cx; *cy = *cy < 0 ? 0 : *cy >= (int)K.rows ? (int)K.rows - 1 : *cy;
  return in;
}
static void point(int kind, int x, int y) {
  int cx, cy; to_cell(x, y, &cx, &cy);
  if (kind == 1 && cx == at_x && cy == at_y) return;
  at_x = cx; at_y = cy;
  TRY(kernel_pointer(&K, kind, cx, cy));
}
void on_finger(int kind, int x, int y) {
  static int last_x, last_y;
  used_at = touched_at = now_ms(); if (!awake) return;
  if (x < 0) { x = last_x; y = last_y; } /* the touchscreen went away */
  last_x = x; last_y = y; mouse_on = false;
  if (kind == 0) { finger_on_board = board && y >= use_h; finger_in = !finger_on_board; }
  if (finger_on_board) { board_dirty = board_finger(kind, x, y, used_at) || board_dirty; return; }
  if (!finger_in) return;
  point(kind, x, y);
  if (kind == 0) open_board = !board && y >= off_y + ((int)K.rows - 2) * cell_h;
  if (kind == 2) { finger_in = false; if (open_board && y >= off_y + ((int)K.rows - 3) * cell_h) show_board(true); open_board = false; }
}
void on_machine(const char* text) { if (awake) TRY(kernel_machine_in(&K, text)); }
bool on_hash(const void* data, size_t len, uint8_t out[32]) { bool ok = awake && kernel_sha256(&K, data, len, out); if (awake && !ok) revive(); return ok; }
void on_machine_key(const char* what) { char line[32]; used_at = now_ms(); if (!opt.system) return; snprintf(line, sizeof line, "key %s\n", what); on_machine(line); }
static bool sleep_now; static uint64_t sleep_at; /* the kernel said so: done at the end of a round, with everything written */
void on_board_key(uint32_t code, uint32_t mods) { used_at = now_ms(); TRY(kernel_key(&K, code, mods)); }
void on_board_hide(void) { show_board(false); }
void on_mouse_at(int x, int y) { mouse_x = x; mouse_y = y; mouse_on = true; if (mouse_down && awake) point(1, x, y); }
void on_mouse_move(double dx, double dy) {
  double fast = dx * dx + dy * dy > 200 ? 1.8 : 1.2, x = mouse_x + dx * fast, y = mouse_y + dy * fast;
  mouse_x = x < 0 ? 0 : x > screen.w - 1 ? screen.w - 1 : x; mouse_y = y < 0 ? 0 : y > screen.h - 1 ? screen.h - 1 : y;
  on_mouse_at((int)mouse_x, (int)mouse_y);
}
void on_mouse_button(bool down) {
  used_at = now_ms(); if (!awake || down == mouse_down) return;
  if (board && down && mouse_y >= use_h) { board_finger(0, (int)mouse_x, (int)mouse_y, used_at); board_finger(2, 0, 0, used_at); board_dirty = true; return; }
  mouse_down = down; mouse_on = true; point(down ? 0 : 2, (int)mouse_x, (int)mouse_y);
}
void on_mouse_menu(void) {
  used_at = now_ms(); if (!awake || (board && mouse_y >= use_h)) return;
  mouse_down = false; mouse_on = true; point(4, (int)mouse_x, (int)mouse_y);
}

/* The ledger: written beside the old one and then put in its place, so there is always a whole one.
   On a Linux of its own it is sealed with a key in a file beside it (body/rt/keep.h). As the whole
   system that would be on the same disk and stop nothing, so there it is sealed only when the
   person asked for a password: the settings file `lock`. */
static keep_t sealed; static const char* shut;
static bool store(void) { return shut || keep_store(&sealed, &K); }
/* A slow card can take seconds to write, so while running a copy of this process does it: it has
   the ledger as it was at that moment. */
static pid_t writer;
static bool store_beside(void) {
  if ((writer = fork()) == 0) _exit(store() ? 0 : errno ? errno : EIO);
  if (writer < 0) { writer = 0; return store(); }
  return true;
}

/* Small files of Heme's own beside the ledger, such as the networks it remembers. Nobody else may
   read them, and where the ledger is sealed with a password, so are they. */
size_t kept_read(const char* name, char* out, size_t cap) {
  static uint8_t raw[8192 + SEAL_MORE]; char path[700]; size_t got = 0; bool opened = false;
  out[0] = 0; if (!opt.system || cap < 2) return 0;
  snprintf(path, sizeof path, "%s/%s", opt.conf[0], name);
  size_t n = slurp(path, raw, sizeof raw);
  if (!n) return 0;
  if (!sealed_ledger(raw, n)) { if (n >= cap) n = 0; memcpy(out, raw, n); out[n] = 0; explicit_bzero(raw, sizeof raw); return n; }
  if (sealed.key_how != SEAL_PASSWORD) return 0;
  TRY(kernel_unseal(&K, sealed.key, raw, n, (uint8_t*)out, cap - 1, &opened, &got));
  if (!opened) got = 0;
  out[got] = 0; return got;
}
bool kept_write(const char* name, const char* text) {
  static uint8_t room[8192 + SEAL_MORE]; char path[700]; const void* b = text; size_t n = strlen(text);
  if (!opt.system || n > 8192) return false;
  snprintf(path, sizeof path, "%s/%s", opt.conf[0], name);
  if (sealed.how == SEAL_PASSWORD) {
    uint8_t fresh[16]; size_t m = 0;
    if (sealed.key_how != SEAL_PASSWORD || !keep_random(fresh, 16)) return false;
    TRY(kernel_seal(&K, sealed.key, SEAL_PASSWORD, sealed.salt, fresh, text, n, room, sizeof room, &m));
    if (!m) return false;
    b = room; n = m;
  }
  bool ok = keep_put(path, b, n); explicit_bzero(room, sizeof room);
  return ok;
}

/* A password typed before Heme starts, with a real keyboard. Esc gives up. */
static void ask_key(uint32_t code) {
  if (code == 13) entered = true;
  else if (code == 27) gave_up = entered = true;
  else if (code == 8) { while (secret_len && (secret[secret_len - 1] & 0xC0) == 0x80) secret_len--; if (secret_len) secret_len--; }
  else if (code >= 32 && code < 0x10000 && secret_len + 4 < sizeof secret) {
    if (code < 0x80) secret[secret_len++] = (char)code;
    else if (code < 0x800) { secret[secret_len++] = (char)(0xC0 | code >> 6); secret[secret_len++] = (char)(0x80 | (code & 63)); }
    else { secret[secret_len++] = (char)(0xE0 | code >> 12); secret[secret_len++] = (char)(0x80 | (code >> 6 & 63)); secret[secret_len++] = (char)(0x80 | (code & 63)); }
  }
}
static bool ask(const char* words) {
  asking = true; shared->asking = 1; entered = gave_up = false; memset(secret, 0, sizeof secret); secret_len = 0;
  size_t shown = (size_t)-1; say("HEME asks: %.*s", (int)strcspn(words, "\n"), words);
  while (!entered && !told_to_go) {
    if (shown != secret_len) {
      char page[1200], dots[64] = ""; size_t n = 0; shown = secret_len;
      for (size_t i = 0; i < secret_len && n < 40; i++) if ((secret[i] & 0xC0) != 0x80) dots[n++] = '*';
      dots[n] = 0; snprintf(page, sizeof page, "%s\n\n> %s_", words, dots); plain_words(page);
    }
    struct pollfd p[60]; int n = input_poll(p, 60); shared->beat = now_ms();
    if (poll(p, n, 1000) > 0) input_read(p, n);
    if (screen_find()) { lay_out(); shown = (size_t)-1; }
  }
  asking = false; shared->asking = 0;
  return entered && !gave_up;
}
bool ui_ask(const char* words) { bool yes = ask(words); memset(secret, 0, sizeof secret); secret_len = 0; return yes; }
bool ui_leaving(void) { return told_to_go; }
void ui_words(const char* text) { if (screen.open) plain_words(text); shared->beat = now_ms(); }
static bool key_of(const uint8_t salt[16]) {
  bool done = false; plain_words("Opening ...");
  TRY(kernel_password_key(&K, secret, secret_len, salt, sealed.key, &done));
  memset(secret, 0, sizeof secret); secret_len = 0;
  if (!done) return false;
  memcpy(sealed.salt, salt, 16); sealed.key_how = SEAL_PASSWORD;
  shared->key_how = SEAL_PASSWORD; memcpy((void*)shared->salt, salt, 16); memcpy((void*)shared->key, sealed.key, 32);
  return true;
}
/* A new password, twice, for `lock` set to password on a ledger that has none yet. */
static void choose_password(void) {
  for (const char* why = "Choose a password for this Heme. It will be asked each time it starts. Type it, then Enter.";;) {
    if (!ask(why)) { if (told_to_go) return; why = "A password is needed, since the file lock asks for one. Type it, then Enter. (To have none, remove that file.)"; continue; }
    if (secret_len < 4) { why = "That is too short: at least 4 letters, please. Type it again, then Enter."; continue; }
    char first[sizeof secret]; size_t first_len = secret_len; memcpy(first, secret, sizeof first);
    bool same = ask("Type the same password once more, then Enter.") && secret_len == first_len && !memcmp(first, secret, first_len);
    memset(first, 0, sizeof first);
    if (!same) { why = "The two were not the same. Choose a password, type it, then Enter."; continue; }
    uint8_t salt[16]; if (!keep_random(salt, 16) || !key_of(salt)) { why = "That didn't work. Try once more."; continue; }
    return;
  }
}
static int open_with_password(void) {
  for (const char* why = "This Heme is locked. Type its password, then Enter.\n\nForgotten it? Press Esc: what is locked stays on the disk, and Heme starts empty, ready to join your other devices again.";;) {
    if (!ask(why)) return gave_up ? KEEP_LOCKED : KEEP_ASK;
    uint8_t salt[16]; memcpy(salt, sealed.salt, 16);
    if (!key_of(salt)) continue;
    int was = keep_open(&sealed, &K);
    if (was != KEEP_LOCKED) return was;
    why = "That is not the password. Type it again, then Enter.\n\nForgotten it? Press Esc: what is locked stays on the disk, and Heme starts empty, ready to join your other devices again.";
  }
}

static void wake_kernel(void) {
  char lock[32] = "", aside[700]; uint32_t result = 0; int was = KEEP_NEW;
  bool password = opt.system && setting("lock", lock, sizeof lock) && !strcmp(lock, "password");
  keep_posix(&sealed, opt.ledger);
  if (!sealed.room) { say("HEME program: not enough memory"); _exit(LEAVE_BROKEN); }
  sealed.how = !opt.system ? SEAL_FILE : password ? SEAL_PASSWORD : 0;
  if (shared->key_how == SEAL_PASSWORD) { sealed.key_how = SEAL_PASSWORD; memcpy(sealed.salt, (void*)shared->salt, 16); memcpy(sealed.key, (void*)shared->key, 32); }
  for (int i = 0; i < 2 && result != 1; i++) { /* the half-written one, when the main copy is no good */
    sealed.ledger = i ? half : opt.ledger;
    int w = keep_open(&sealed, &K);
    if (w == KEEP_ASK && screen.open) w = open_with_password();
    if (i == 0) was = w;
    if (w == KEEP_NEW || w >= KEEP_ASK) continue;
    TRY(kernel_start(&K, wall(), false, &result));
    if (result == 1 && i == 1) say("HEME ledger: the main copy was no good, the half-written one was");
  }
  sealed.ledger = opt.ledger;
  if (result != 1) {
    /* What can't be opened is never written over. Esc at the password puts it aside; otherwise nothing is kept. */
    bool over = (was == KEEP_LOCKED && gave_up) || (!opt.system && opt.start_over && was >= KEEP_NO_KEY && was != KEEP_UNREADABLE);
    if (over && keep_set_aside(&sealed, ".locked-", !gave_up, aside, sizeof aside)) { say("HEME ledger: set aside as %s", aside); was = KEEP_NEW; }
    if (was >= KEEP_ASK) shut = keep_why(was == KEEP_ASK ? KEEP_LOCKED : was);
    else if (was != KEEP_NEW && keep_set_aside(&sealed, ".damaged-", false, damaged, sizeof damaged)) say("HEME ledger: damaged, kept as %s", damaged);
    K.saved_len = 0; TRY(kernel_start(&K, wall(), false, &result));
  }
  /* Without the file lock it goes on unlocked, but not when only the partition with the settings didn't come. */
  if (opt.system && sealed.key_how == SEAL_PASSWORD && access("/boot/heme", F_OK) < 0) sealed.how = SEAL_PASSWORD;
  if (password && sealed.key_how != SEAL_PASSWORD && !shut) choose_password();
  say("HEME ledger %s, %zu bytes%s", result == 1 ? "restored" : was == KEEP_NEW ? "new" : "damaged", K.saved_len, shut ? ", and it can't be opened, so nothing is kept" : sealed.how ? ", sealed" : "");
}

/* The hub and the web */

/* A certificate can't be checked with a wrong clock, so without one the web has to wait for it. If
   nobody tells the time, half a minute later plain requests at least may try. */
static bool online(void);
bool ui_online(void) { return online(); }
static bool online(void) {
  static uint64_t since;
  if (opt.no_net || !has_address()) { since = 0; return false; }
  if (!since) since = now_ms();
  return clock_right() || now_ms() - since > 30000;
}

/* What this body can do. As the whole system there is nothing under Heme to send a person to. */
static uint32_t powers_now(void) { return (online() ? 2u : 0u) | POWER_LETTERS | (opt.system ? POWER_MACHINE | sound_powers() : 0u); }
/* What the microphone heard, for the kernel. */
static void heard_sound(const uint8_t* pcm, uint32_t len) { if (awake) TRY(kernel_hear(&K, pcm, len)); }

static uint32_t probe_frames; enum { PROBE_ID = 0xFFFFFFF0u };
void on_link(bool up) {
  if (probe_hub[0]) {
    say("HEME probe link %s", up ? "up" : "down");
    if (up) { uint8_t hello[37] = "HEME1"; memset(hello + 5, 'p', 32); link_send(hello, 37); link_send("probe one", 9); link_send("probe two", 9); }
  } else TRY(kernel_linked(&K, up));
}
void on_frame(const uint8_t* frame, uint32_t len) {
  if (probe_hub[0]) say("HEME probe link frame %u of %u bytes: %.*s", ++probe_frames, len, len < 40 ? (int)len : 40, frame); else TRY(kernel_link_in(&K, frame, len));
}
void on_answer(uint32_t id, uint32_t status, const char* body, uint32_t len) {
  if (id >= PROBE_ID) say("HEME probe web %u: status %u, %u bytes%s%.*s", id - PROBE_ID, status, len, status ? "" : ": ", status ? 0 : (int)len, body); else TRY(kernel_net_in(&K, id, status, body, len));
}
/* `heme.probe=link:HOST:PORT,https://...` tries both out without the kernel and says how it went. */
static void probe(uint64_t now) {
  static bool done; char list[1024], *at; uint32_t id = PROBE_ID;
  if (done || !opt.probe || !online()) return;
  done = true; snprintf(list, sizeof list, "%s", opt.probe);
  for (char* w = strtok_r(list, ",", &at); w; w = strtok_r(0, ",", &at))
    if (!strncmp(w, "link:", 5)) { snprintf(probe_hub, sizeof probe_hub, "%s", w + 5); link_to(probe_hub); } else web_ask(id++, w, (uint32_t)strlen(w), now);
}
static void web_take(uint64_t now) {
  while (web_ready()) {
    uint32_t len = 0, at = 0, id = 0; TRY(kernel_net_out(&K, &len)); if (!len) return;
    const char* s = (const char*)kernel_at(&K, K.buf);
    while (at < len && s[at] >= '0' && s[at] <= '9') id = id * 10 + s[at++] - '0';
    if (at < len && s[at] == '\n') at++;
    web_ask(id, s + at, len - at, now);
  }
}


static void new_screen(void) {
  if (!screen.open) return;
  lay_out(); count_cells(); all_dirty = true;
  if (awake) TRY(kernel_resize(&K, K.cols, K.rows));
}

/* Waits for a screen, and as PID 1 for the disk with the person's files. */
static bool wait_ready(int heard, char* state, size_t size) {
  uint64_t began = now_ms(); int told = 0;
  for (;;) {
    bool ready = !opt.system || read_text(RUN "/ready", state, size); uint64_t now = now_ms();
    shared->beat = now;
    if (screen_find()) { new_screen(); told = 0; }
    if (told_to_go) return false;
    if (ready && screen.open) return true;
    if (!screen.open && now - began > (opt.system ? 20000 : 1500)) { if (!opt.system) fprintf(stderr, "heme-init: %s\n", screen_why); say("HEME program: %s", screen_why); _exit(LEAVE_NO_SCREEN); }
    /* Two disks with Heme on them: PID 1 takes neither and says why (body/linux/boot.c). */
    static char clash[1024]; bool asked = opt.system && read_text(RUN "/clash", clash, sizeof clash);
    if (screen.open && asked && told != 2) { told = 2; plain_words(clash); }
    if (screen.open && !asked && told != 1 && now - began > 1500) { told = 1; plain_words("Heme is starting.\n\nLooking for your files."); }
    char skip[8192]; while (heard >= 0 && recv(heard, skip, sizeof skip, 0) > 0);
    usleep(30000);
  }
}

int ui_main(void) {
  static char body_name[42] = "=", hub[300], state[32]; bool dirty = false, picture_seen = false; uint64_t saved_at = 0;
  struct sigaction act = {.sa_handler = on_term}; sigaction(SIGTERM, &act, 0); sigaction(SIGINT, &act, 0); sigaction(SIGHUP, &act, 0); signal(SIGPIPE, SIG_IGN);
  if (!opt.system) prctl(PR_SET_PDEATHSIG, SIGTERM);
  int heard = uevents();
  snprintf(half, sizeof half, "%s.new", opt.ledger);
  if (!wait_ready(heard, state, sizeof state)) return LEAVE_OFF;
  bool keeping = !opt.system || !strncmp(state, "data", 4);
  K.name = setting("name", body_name + 1, sizeof body_name - 1) ? body_name : "Linux " ARCH;
  K.hub = setting("hub", hub, sizeof hub) ? hub : 0;
  K.zone = (int32_t)zone_minutes(); K.saved_cap = LEDGER_MAX;
  K.seeded = getrandom(K.seed, 32, 0) == 32; /* waits until the kernel has gathered enough */
  /* Room for the largest screens. Memory that is never touched costs nothing. */
  K.arena_size = 192u << 20;
  void* arena = mmap(0, K.arena_size, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS | MAP_NORESERVE, -1, 0);
  K.saved = malloc(K.saved_cap);
  if (arena == MAP_FAILED || !K.saved) { say("HEME program: not enough memory"); return LEAVE_BROKEN; }
  K.arena = arena;
  input_open(); lay_out(); count_cells(); all_dirty = true;
  mouse_x = screen.w / 2; mouse_y = screen.h / 2;
  uint64_t t0 = now_ms(), net_at = 0; K.powers = powers_now();
  int64_t clock_gap = (int64_t)unix_ms() - (int64_t)t0;
  update_before(&K); /* when a new version is taken, it starts instead, before anything is opened */
  wake_kernel(); enter_circle(); awake = true; used_at = 0;
  if (update_note) TRY(kernel_note(&K, update_note));
  if (!keeping) TRY(kernel_note(&K, "No disk for your files was found, so nothing is kept after switching off."));
  if (shut) { char why[600]; snprintf(why, sizeof why, "%s%s", shut, opt.system ? " Until then nothing is kept." : " Start over with heme-init --start-over. Until then nothing is kept."); TRY(kernel_note(&K, why)); }
  if (shared->failures) TRY(kernel_note(&K, "Heme stopped unexpectedly and was started again."));
  uint32_t rest = 0; uint64_t charged = 0;
  for (;;) {
    struct pollfd p[72]; int n = 0, inputs, web; uint64_t now = now_ms();
    shared->beat = now;
    p[n++] = (struct pollfd){heard, POLLIN, 0};
    inputs = input_poll(p + n, 50); n += inputs;
    web = web_poll(p + n, 10); n += web;
    n += link_poll(p + n);
    n += wifi_poll(p + n);
    n += sound_poll(p + n);
    /* The network, the disk and what one key repeats are looked at too, so it sleeps a second at most. */
    int ms = board_held() ? 16 : sleep_now && rest > 50 ? 50 : rest > 1000 ? 1000 : (int)rest;
    poll(p, n, ms);
    now = now_ms();
    if (now - t0 > 0) TRY(kernel_now(&K, now - t0));
    input_read(p + 1, inputs);
    now = now_ms();
    if (!charged || now - charged > 50000) { uint32_t percent, state = battery_look(0, slurp, &percent); charged = now; TRY(kernel_battery(&K, percent, state)); }
    static uint64_t strained;
    if (!strained || now - strained > 10000) { uint32_t cpu, memory, heat; strain_look(0, slurp, &cpu, &memory, &heat); strained = now; TRY(kernel_strain(&K, cpu, memory, heat)); }
    if (p[0].revents || !screen.open) {
      static char m[8192]; ssize_t r; bool look = !screen.open;
      while ((r = recv(heard, m, sizeof m - 1, 0)) > 0) { m[r] = 0; for (char* w = m; w < m + r; w += strlen(w) + 1) if (!strcmp(w, "SUBSYSTEM=drm") || !strcmp(w, "SUBSYSTEM=graphics")) look = true; else if (!strcmp(w, "SUBSYSTEM=sound")) sound_rescan(); }
      if (r < 0 && errno == ENOBUFS) look = true;
      if (look && screen_find()) new_screen();
    }
    if (board_tick(now)) board_dirty = true;
    static bool net_now;
    if (now - net_at > 1000) {
      net_at = now; probe(now);
      const char* news = update_look(&K, net_now = online()); if (news) TRY(kernel_note(&K, news));
      /* The kernel hears of the right time only when it starts, and as a program on another Linux of
         the network too. Everything it has is in the ledger, so it is started again when nobody is
         in the middle of something. As the whole system it is told of the network as it comes and
         goes (wifi.c), and somebody may be choosing one, so that alone starts nothing again. */
      uint32_t have = powers_now(); int64_t gap = (int64_t)unix_ms() - (int64_t)now; bool jumped = llabs(gap - clock_gap) > 5000;
      if (opt.system && !jumped) K.powers = have;
      if (((have & ~K.powers) || jumped) && (!used_at || now - used_at > 60000)) {
        K.powers = have; clock_gap = gap;
        TRY(kernel_save(&K)); TRY(born_again(false, 0)); all_dirty = true;
        enter_circle(); wifi_fresh(); power_fresh(); stick_fresh(); install_fresh(); sound_fresh();
        say("HEME kernel: started again with%s the network", have & 2 ? "" : "out");
      }
    }
    wifi_run(now, net_now); power_run(now); stick_run(now); install_run();
    if (!opt.no_net) { link_run(now); web_run(now); }
    uint32_t want = 0, len = 0; rest = 0;
    TRY(kernel_tick(&K, now - t0 + 1, &want));
    if (want & WANT_DIAL && !probe_hub[0]) {
      char to[300] = ""; TRY(kernel_dial(&K, &len)); if (len < sizeof to) { memcpy(to, kernel_at(&K, K.buf), len); to[len] = 0; }
      link_to(to);
    }
    if (want & WANT_LINK) while (link_room()) { len = 0; TRY(kernel_link_out(&K, &len)); if (!len) break; link_send(kernel_at(&K, K.buf), len); }
    if (want & WANT_NET) web_take(now);
    if (want & WANT_MACHINE) for (int i = 0; i < 16; i++) {
      /* An order may hold a password: it is taken out of the kernel's memory and out of this one. */
      char order[2048]; len = 0; TRY(kernel_machine_out(&K, &len)); if (!len) break;
      if (len < sizeof order) { memcpy(order, kernel_at(&K, K.buf), len); order[len] = 0; } else order[0] = 0;
      explicit_bzero(kernel_at(&K, K.buf), len);
      /* The keyboard on the screen comes up for a finger; who uses a mouse has keys. */
      if (!strcmp(order, "board")) { if (touched_at && now - touched_at < 3000) show_board(true); }
      else if (!strcmp(order, "sleep")) {
        /* The other devices of the circle have to ask once for what was in front here. */
        if (!sleep_now) { sleep_now = true; sleep_at = now + 1200; TRY(kernel_leaving(&K, 2)); }
      }
      else if (!strncmp(order, "install go ", 11)) {
        /* What the person made goes onto the new disk as it is now. */
        if (writer) { waitpid(writer, 0, 0); writer = 0; }
        TRY(kernel_save(&K)); store();
        install_order(order, used_at && now - used_at < 3000);
      }
      else if (!power_order(order) && !stick_order(order) && !install_order(order, false) && !sound_order(order)) wifi_order(order, now);
      explicit_bzero(order, sizeof order);
    }
    if (opt.system) {
      /* Sound is asked for until there is none, as much as the card has room for. */
      if (want & WANT_PLAY) for (int i = 0; i < 64 && sound_hungry(); i++) { len = 0; TRY(kernel_play_out(&K, &len)); if (!len) break; sound_feed(kernel_at(&K, K.buf), len); }
      sound_run(now, want & WANT_PLAY, want & WANT_LISTEN, heard_sound);
    }
    if (want & WANT_MODEL) { len = 0; TRY(kernel_outbox(&K, &len)); if (len) TRY(kernel_reply(&K, "SAY This device has no model.\nDONE", 34)); }
    TRY(kernel_rest(&K, &rest));
    paint();
    if (resize_letters()) rest = 0;
    screen_cursor(picture, (int)mouse_x, (int)mouse_y, (cell_h + 10) / 20, mouse_on);
    if (!picture_seen) {
      struct timespec b; clock_gettime(CLOCK_BOOTTIME, &b); /* counts from the moment Linux started */
      say("HEME picture up: %ux%u cells, scale %d, %lld ms after Linux started", K.cols, K.rows, cell_h / 20, (long long)b.tv_sec * 1000 + b.tv_nsec / 1000000);
      picture_seen = true;
      if (update_on_trial()) { TRY(kernel_save(&K)); dirty = true; } /* a new version proves itself with a save */
    }
    leaving = leaving || want & WANT_OFF || told_to_go;
    if (want & WANT_SAVE || leaving) { TRY(kernel_save(&K)); dirty = true; }
    int how; bool failed = false;
    if (writer && waitpid(writer, &how, leaving ? 0 : WNOHANG) == writer) {
      writer = 0; failed = !WIFEXITED(how) || WEXITSTATUS(how); errno = WIFEXITED(how) ? WEXITSTATUS(how) : EINTR;
      if (!failed && picture_seen && !shut) update_started();
    }
    if (dirty && !writer && !failed && (now - saved_at > 1000 || leaving)) { saved_at = now; dirty = false; failed = leaving ? !store() : !store_beside(); }
    if (failed) {
      static bool told; dirty = true; saved_at = now + 4000;
      if (!told && keeping) { told = true; say("HEME ledger: can't be written: %s", strerror(errno)); TRY(kernel_note(&K, "@keep.disk")); }
      if (leaving && store()) dirty = false; /* one more try */
    }
    if (sleep_now && !leaving && now >= sleep_at) {
      sleep_now = false;
      if (writer) { waitpid(writer, &how, 0); writer = 0; }
      TRY(kernel_save(&K)); bool kept = store();
      if (power_sleeps() && (kept || !keeping)) {
        /* Everything is on the disk first: a battery may run out while it sleeps. This returns when it wakes. */
        say("HEME sleep: going to sleep"); sync();
        bool slept = write_text("/sys/power/state", "mem");
        say("HEME sleep: %s", slept ? "awake again" : "this machine wouldn't sleep");
        /* Its own clock stood still meanwhile. The kernel learns the time when it starts, so it starts again:
           what it had is in the ledger. */
        now = now_ms(); used_at = touched_at = now; clock_gap = (int64_t)unix_ms() - (int64_t)now;
        K.zone = (int32_t)zone_minutes(); TRY(born_again(false, 0)); enter_circle(); wifi_fresh(); power_fresh(); stick_fresh(); install_fresh(); sound_fresh();
        /* A graphics card may come back with nothing set up: the picture is set up anew, which costs a flicker. */
        input_scan(); screen_close(); screen_find(); new_screen();
      } else TRY(kernel_leaving(&K, 0));
    }
    if (leaving) { link_to(""); screen_close(); say("HEME program: leaving, %s", dirty ? "with changes that could not be kept" : "everything is kept"); return LEAVE_OFF; }
  }
}
