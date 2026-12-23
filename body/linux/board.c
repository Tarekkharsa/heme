/* The keyboard on the screen, for devices that have no other. */
#include "init.h"
#include "font.h"

enum { SHIFT = 1, CTRL, ALT, PAGE, HIDE, HALF = 2 };
#define ACT(n) (0x200000u + (n))
typedef struct { const char* label; uint32_t code; int width; } board_key_t; /* width in half keys */
typedef board_key_t row_t[13];
#define K(c) {c, 0, HALF}
#define COMMON \
  {{"esc", 27, 2}, {"tab", 9, 2}, {"ctrl", ACT(CTRL), 2}, {"alt", ACT(ALT), 2}, {"\x03", K_LEFT, 2}, {"\x04", K_UP, 2}, {"\x05", K_DOWN, 2}, {"\x02", K_RIGHT, 2}, {"hide", ACT(HIDE), 4}}
static const row_t pages[2][6] = {{
  {K("1"), K("2"), K("3"), K("4"), K("5"), K("6"), K("7"), K("8"), K("9"), K("0")},
  {K("q"), K("w"), K("e"), K("r"), K("t"), K("y"), K("u"), K("i"), K("o"), K("p")},
  {K("a"), K("s"), K("d"), K("f"), K("g"), K("h"), K("j"), K("k"), K("l"), K("'")},
  {{"shift", ACT(SHIFT), 3}, K("z"), K("x"), K("c"), K("v"), K("b"), K("n"), K("m"), {"del", 8, 3}},
  {{"#+=", ACT(PAGE), 3}, K("/"), K("-"), {" ", ' ', 7}, K("."), {"enter", 13, 4}},
  COMMON}, {
  {K("!"), K("@"), K("#"), K("$"), K("%"), K("^"), K("&"), K("*"), K("("), K(")")},
  {K("["), K("]"), K("{"), K("}"), K("<"), K(">"), K("="), K("+"), K("-"), K("_")},
  {K("\\"), K("|"), K("/"), K("~"), K("`"), K("\""), K("'"), K(";"), K(":"), K("?")},
  {{"home", K_HOME, 3}, {"end", K_END, 3}, {"pgup", K_PGUP, 3}, {"pgdn", K_PGDN, 3}, K(","), {"del", 8, 6}},
  {{"abc", ACT(PAGE), 3}, K("/"), K("-"), {" ", ' ', 7}, K("."), {"enter", 13, 4}},
  COMMON}};
static int W, H, key_h, page, held_row = -1, held_at; static bool up, ctrl, alt;
static uint64_t again;

void draw_text(uint32_t* picture, int stride, int x, int y, const char* text, uint32_t color, uint32_t ground, int scale) {
  int big = scale > 1 ? 2 : 1, times = scale / big, w = 10 * big, h = 20 * big;
  for (; *text; text++, x += w * times) {
    int g = (unsigned char)*text < 32 ? 93 + *text : *text - 32; if (g < 0 || g >= FONT_GLYPHS) continue; /* 2..5: the arrows */
    const uint8_t* f = big == 2 ? &font2[g * 400] : &font1[g * 100];
    for (int gy = 0; gy < h * times; gy++) for (int gx = 0; gx < w * times; gx++) {
      int fx = gx / times, two = f[gy / times * (w / 2) + fx / 2]; uint32_t a = fx & 1 ? two & 15 : two >> 4, b = 15 - a, c = 0;
      for (int k = 0; k < 24; k += 8) c |= ((color >> k & 255) * a + (ground >> k & 255) * b + 7) / 15 << k;
      picture[(size_t)(y + gy) * stride + x + gx] = c;
    }
  }
}

void board_layout(int w, int h, int cell) {
  W = w; H = h;
  key_h = 2 * cell;
  if (key_h * 6 > h / 2) key_h = h / 12;
  held_row = -1;
}
int board_height(void) { return key_h * 6; }
static int row_width(const row_t r) { int n = 0; for (int i = 0; i < 13 && r[i].label; i++) n += r[i].width; return n; }

static uint32_t shade(uint32_t c, int to, int part) {
  uint32_t o = 0;
  for (int k = 0; k < 24; k += 8) o |= (uint32_t)((int)(c >> k & 255) + (to - (int)(c >> k & 255)) * part / 100) << k;
  return o;
}
void board_draw(uint32_t* pic, uint32_t ground) {
  bool light = (ground >> 16 & 255) * 3 + (ground >> 8 & 255) * 6 + (ground & 255) > 1280;
  int ink = light ? 0 : 255; uint32_t color = shade(ground, ink, 88);
  int top = H - board_height();
  for (int y = top; y < H; y++) for (int x = 0; x < W; x++) pic[(size_t)y * W + x] = y == top ? shade(ground, ink, 30) : ground;
  for (int r = 0; r < 6; r++) {
    const board_key_t* k = pages[page][r]; int all = row_width(k), at = 0;
    for (int i = 0; i < 13 && k[i].label; at += k[i++].width) {
      int gap = W / 400 + 2, x0 = W * at / all + gap, x1 = W * (at + k[i].width) / all - gap, y0 = top + key_h * r + gap, y1 = y0 + key_h - 2 * gap;
      bool on = (held_row == r && held_at == i) || (k[i].code == ACT(SHIFT) && up) || (k[i].code == ACT(CTRL) && ctrl) || (k[i].code == ACT(ALT) && alt);
      uint32_t face = shade(ground, ink, on ? 45 : 12); char text[8]; snprintf(text, sizeof text, "%s", k[i].label);
      if (up && !text[1] && text[0] >= 'a' && text[0] <= 'z') text[0] -= 32;
      for (int y = y0; y < y1; y++) for (int x = x0; x < x1; x++) pic[(size_t)y * W + x] = face;
      int len = (int)strlen(text), scale = (y1 - y0) * 6 / 10 / 20;
      while (scale > 1 && len * 10 * scale > (x1 - x0) * 9 / 10) scale--;
      if (scale < 1) scale = 1;
      while (len > 1 && len * 10 * scale > x1 - x0) text[--len] = 0;
      if (len * 10 * scale <= x1 - x0 && 20 * scale <= y1 - y0) draw_text(pic, W, (x0 + x1 - len * 10 * scale) / 2, (y0 + y1 - 20 * scale) / 2, text, color, face, scale);
    }
  }
}

static void press(const board_key_t* k) {
  uint32_t code = k->code ? k->code : (unsigned char)k->label[0], mods = (ctrl ? M_CTRL : 0) | (alt ? M_ALT : 0) | (up ? M_SHIFT : 0);
  if (code == ACT(SHIFT)) { up = !up; return; }
  if (code == ACT(CTRL)) { ctrl = !ctrl; return; }
  if (code == ACT(ALT)) { alt = !alt; return; }
  if (code == ACT(PAGE)) { page = !page; return; }
  if (code == ACT(HIDE)) { up = ctrl = alt = false; page = 0; on_board_hide(); return; }
  if (up && !ctrl && !alt && code >= 'a' && code <= 'z') code -= 32;
  up = ctrl = alt = false; /* they hold for one key */
  on_board_key(code, mods);
}
static const board_key_t* held(void) { return held_row < 0 ? 0 : &pages[page][held_row][held_at]; }

bool board_finger(int kind, int x, int y, uint64_t now) {
  if (kind == 2) {
    bool was = held_row >= 0; held_row = -1;
    return was;
  }
  if (kind != 0) return false;
  int top = H - board_height(), r = key_h ? (y - top) / key_h : 6; if (y < top || r > 5) return false;
  const board_key_t* k = pages[page][r]; int all = row_width(k), at = 0, i = 0;
  while (i < 12 && k[i + 1].label && x >= W * (at + k[i].width) / all) at += k[i++].width;
  held_row = r; held_at = i; again = now + 450;
  press(&k[i]);
  if (k[i].code == ACT(PAGE) || k[i].code == ACT(HIDE)) held_row = -1;
  return true;
}
bool board_held(void) { return held() != 0; }
bool board_tick(uint64_t now) {
  const board_key_t* k = held();
  if (!k || now < again || k->code >= ACT(0) || k->code == 13) return false;
  again = now + 60; press(k);
  return false;
}
