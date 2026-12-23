/* The wire to the hub, over the firmware's own TCP. The firmware works while this body sleeps
   between pictures; every step here looks at what is ready and returns. */
#include "body.h"

typedef struct { H event; ST status; } DONE;
typedef struct { uint8_t any_address, station[4], mask[4]; uint16_t port; uint8_t remote[4]; uint16_t remote_port; uint8_t active; } POINT;
typedef struct {
  uint32_t rx, tx, backlog, connect_s, retries, fin_s, wait_s, alive_probes, alive_s, alive_gap;
  uint8_t nagle, stamps, scaling, sack, pmtu;
} OPTIONS;
typedef struct { uint8_t tos, ttl; POINT at; OPTIONS* options; } CONFIG;
typedef struct { uint32_t len; void* at; } PART;
typedef struct { uint8_t urgent; uint32_t len, parts; PART part; } RXDATA;
typedef struct { uint8_t push, urgent; uint32_t len, parts; PART part; } TXDATA;
typedef struct { DONE done; void* data; } IOTOKEN;
typedef struct { DONE done; uint8_t abort; } CLOSETOKEN;
typedef struct TCP {
  void* mode; ST (API *configure)(struct TCP*, CONFIG*); void* routes;
  ST (API *connect)(struct TCP*, DONE*); void* accept;
  ST (API *send)(struct TCP*, IOTOKEN*); ST (API *receive)(struct TCP*, IOTOKEN*);
  ST (API *close)(struct TCP*, CLOSETOKEN*); ST (API *cancel)(struct TCP*, DONE*); ST (API *poll)(struct TCP*);
} TCP;
typedef struct SB { ST (API *create)(struct SB*, H*); ST (API *destroy)(struct SB*, H); } SB;
typedef struct IPCFG { ST (API *set)(struct IPCFG*, uint32_t kind, UN, void*); ST (API *get)(struct IPCFG*, uint32_t kind, UN*, void*); } IPCFG;
typedef struct { C16 name[32]; uint8_t type; uint32_t hw_size; uint8_t hw[32], station[4], mask[4]; uint32_t routes_size; void* routes; } IPINFO;
typedef struct PCI { void* a[6]; ST (API *read)(struct PCI*, uint32_t width, uint32_t at, UN n, void*); } PCI;

static GUID g_tcp_sb = {0x00720665, 0x67eb, 0x4a99, {0xba, 0xf7, 0xd3, 0xc3, 0x3a, 0x1c, 0x7c, 0xc9}};
static GUID g_tcp = {0x65530bc7, 0xa359, 0x410f, {0xb0, 0x10, 0x5a, 0xad, 0xc7, 0xec, 0x2b, 0x62}};
static GUID g_ipcfg = {0x5b446ed1, 0xe30b, 0x4faa, {0x87, 0x1a, 0x36, 0x54, 0xec, 0xa3, 0x60, 0x80}};
static GUID g_snp = {0xa19832b9, 0xac25, 0x11d3, {0x9a, 0x2d, 0x00, 0x90, 0x27, 0x3f, 0xc1, 0x4d}};
static GUID g_pci = {0x4cf5b200, 0x68b8, 0x4ca5, {0x9e, 0xec, 0xb2, 0x3e, 0x3f, 0x50, 0x02, 0x9a}};

enum { FRAME = 65536, ROOM = 2 * (FRAME + 4), CARDS = 8 };
static enum { IDLE, SEARCH, DIALING, UP, CLOSING, WAITING } state;
static char address[280];            /* what the kernel asked for */
static uint8_t ip[4]; static uint16_t port;
static bool valid, told;             /* there is somewhere to dial; the kernel thinks it is linked */
static uint64_t since, look_at, scan_at;
static uint32_t failures;

static H card[CARDS]; static uint64_t asked[CARDS]; static UN cards, turn;
static bool woken, no_tcp_said, waiting_said;

static SB* sb; static H child; static TCP* tcp;
static DONE dialed; static CLOSETOKEN closed;
static IOTOKEN rx, tx; static RXDATA rxd; static TXDATA txd;
static uint8_t *in, *out;
static uint32_t in_len, out_len; static bool sending, more; static uint64_t sent_at;

static bool done(DONE* d) { return d->event && !EFI_ERR(bs->check(d->event)); }
static bool zero(const uint8_t a[4]) { return !(a[0] | a[1] | a[2] | a[3]); }
static char* put_ip(char* o, const uint8_t a[4]) { for (int i = 0; i < 4; i++) { if (i) o = put_str(o, "."); o = put_num(o, a[i]); } return o; }

/* Four numbers and a port, and nothing else. */
static bool parse(const char* s) {
  uint32_t v[5];
  for (int i = 0; i < 5; i++) {
    if (*s < '0' || *s > '9') return false;
    for (v[i] = 0; *s >= '0' && *s <= '9'; s++) if ((v[i] = v[i] * 10 + (uint32_t)(*s - '0')) > 65535) return false;
    if (i < 4 && (v[i] > 255 || *s != (i < 3 ? '.' : ':'))) return false;
    if (i < 4) { ip[i] = (uint8_t)v[i]; s++; }
  }
  port = (uint16_t)v[4];
  return !*s && port && ip[0];
}

/* Takes the socket apart. After this the firmware holds none of our memory. */
static void drop(void) {
  if (tcp) { tcp->cancel(tcp, 0); tcp->configure(tcp, 0); }
  if (child) sb->destroy(sb, child);
  tcp = 0; child = 0;
  done(&dialed); done(&closed.done); done(&rx.done); done(&tx.done); /* a late signal must not count for the next socket */
  sending = false; in_len = out_len = 0;
}

static void again(uint64_t in_ms) { state = valid ? WAITING : IDLE; look_at = ms() + in_ms; since = 0; }

static void failed(const char* why) {
  char line[400];
  uint64_t delay = 1000ull << (failures > 5 ? 5 : failures);
  if (delay > 30000) delay = 30000;
  failures++; turn++; /* perhaps another card reaches it */
  put_str(put_num(put_str(put_str(put_str(put_str(line, "HEME link to "), address), why), ", again in "), delay), " ms\r\n");
  say(line);
  drop();
  again(delay);
}

static void untell(void) { if (told) { told = false; TRY(kernel_linked(&K, 0)); } }

/* Says goodbye and lets the firmware finish, for at most a second. */
static void hang_up(void) {
  if (state == DIALING || state == UP) {
    closed.abort = state != UP;
    if (EFI_ERR(tcp->close(tcp, &closed))) { drop(); again(0); }
    else { state = CLOSING; since = ms(); }
  } else if (state != CLOSING) again(0);
}

void link_forget(void) { valid = told = more = false; address[0] = 0; failures = 0; hang_up(); }

void link_stop(void) {
  if (state == DIALING || state == UP) hang_up();
  for (int i = 0; i < 300 && state == CLOSING && !done(&closed.done); i++) { tcp->poll(tcp); bs->stall(1000); }
  drop();
  state = IDLE; valid = false;
}

static void ask_address(void) {
  uint32_t n = 0;
  TRY(kernel_dial(&K, &n));
  char next[sizeof address];
  if (n >= sizeof next) n = 0;
  memcpy(next, kernel_at(&K, K.buf), n); next[n] = 0;
  if (str_len(next) == str_len(address) && !memcmp(next, address, n)) return;
  memcpy(address, next, n + 1);
  valid = parse(address); failures = 0; more = false;
  hang_up();
  untell();
  if (!valid && address[0]) TRY(kernel_note(&K, "This machine can't look up names. The hub's address must be numbers, like 192.168.1.5:8080."));
}

/* Firmware that starts in a hurry leaves the network cards alone until somebody asks. */
static void wake_cards(void) {
  H* list; UN n = handles(&g_pci, &list);
  for (UN i = 0; i < n; i++) {
    PCI* p; uint32_t v = 0;
    if (!EFI_ERR(bs->handle(list[i], &g_pci, (void**)&p)) && !EFI_ERR(p->read(p, 2, 8, 1, &v)) && v >> 24 == 2) bs->connect(list[i], 0, 0, true);
  }
  if (n) bs->free_pool(list);
  n = handles(&g_snp, &list); /* the ones on USB */
  for (UN i = 0; i < n; i++) bs->connect(list[i], 0, 0, true);
  if (n) bs->free_pool(list);
}

static void find_cards(void) {
  if (scan_at && ms() < scan_at) return;
  H* list; UN n = handles(&g_tcp_sb, &list);
  if (!n && !woken) { woken = true; wake_cards(); n = handles(&g_tcp_sb, &list); }
  scan_at = ms() + 10000; /* a card may be plugged in later */
  H old[CARDS]; uint64_t when[CARDS]; UN had = cards;
  memcpy(old, card, sizeof old); memcpy(when, asked, sizeof when);
  cards = n < CARDS ? n : CARDS;
  for (UN i = 0; i < cards; i++) {
    card[i] = list[i]; asked[i] = 0;
    for (UN j = 0; j < had; j++) if (old[j] == card[i]) asked[i] = when[j];
  }
  if (n) bs->free_pool(list);
  if (!cards && !no_tcp_said) {
    no_tcp_said = true;
    say("HEME link: no TCP in this firmware\r\n");
    TRY(kernel_note(&K, "No network here: this machine's firmware offers none, or no card was found."));
  }
}

/* True when the card has an address. If it has none, asks the network for one. */
static bool has_address(UN i) {
  IPCFG* cfg;
  if (EFI_ERR(bs->handle(card[i], &g_ipcfg, (void**)&cfg))) return true; /* old firmware: the socket will tell */
  static union { IPINFO info; uint8_t room[4096]; } u;
  UN n = sizeof u;
  if (!EFI_ERR(cfg->get(cfg, 0, &n, &u)) && !zero(u.info.station)) return true;
  if (asked[i] && ms() - asked[i] < 60000) return false;
  asked[i] = ms() + 1;
  uint8_t manual[8]; n = sizeof manual;
  if (!EFI_ERR(cfg->get(cfg, 2, &n, manual)) && n >= 8 && !zero(manual)) return false; /* somebody chose one by hand */
  uint32_t dhcp = 1;
  cfg->set(cfg, 1, sizeof dhcp, &dhcp);
  return false;
}

static bool open_socket(UN i) {
  if (EFI_ERR(bs->handle(card[i], &g_tcp_sb, (void**)&sb))) { scan_at = 0; return false; }
  child = 0;
  if (EFI_ERR(sb->create(sb, &child))) { child = 0; return false; }
  if (EFI_ERR(bs->handle(child, &g_tcp, (void**)&tcp))) { tcp = 0; drop(); return false; }
  static OPTIONS opt = {.rx = 262144, .tx = 262144, .backlog = 5, .connect_s = 60, .retries = 6, .fin_s = 2, .wait_s = 0,
                        .alive_probes = 4, .alive_s = 7200, .alive_gap = 30, .scaling = 1};
  CONFIG c = {.ttl = 64, .at = {.any_address = 1, .active = 1, .remote_port = port}, .options = &opt};
  memcpy(c.at.remote, ip, 4);
  if (EFI_ERR(tcp->configure(tcp, &c)) || EFI_ERR(tcp->connect(tcp, &dialed))) { drop(); return false; }
  return true;
}

static void search(void) {
  if (ms() < look_at) return;
  look_at = ms() + 200;
  if (!since) since = ms();
  find_cards();
  for (UN k = 0; k < cards; k++) {
    UN i = (turn + k) % cards;
    if (!has_address(i) || !open_socket(i)) continue;
    turn = i; state = DIALING; since = ms();
    return;
  }
  if (cards && !waiting_said && ms() - since > 15000) { waiting_said = true; say("HEME link: no card has an address yet\r\n"); }
}

static bool listen(void) {
  rxd = (RXDATA){.len = ROOM - in_len, .parts = 1, .part = {ROOM - in_len, in + in_len}};
  rx.data = &rxd;
  return !EFI_ERR(tcp->receive(tcp, &rx));
}

static void opened(void) {
  char line[400]; char* o = put_str(put_str(line, "HEME link up: "), address);
  IPCFG* cfg; static union { IPINFO info; uint8_t room[4096]; } u; UN n = sizeof u;
  if (!EFI_ERR(bs->handle(card[turn], &g_ipcfg, (void**)&cfg)) && !EFI_ERR(cfg->get(cfg, 0, &n, &u))) o = put_ip(put_str(o, " from "), u.info.station);
  put_str(o, "\r\n"); say(line);
  state = UP; since = ms(); told = true;
  memcpy(out, "HEME1\n", 6); out_len = 6;
  if (!listen()) { failed(" broke"); untell(); return; }
  TRY(kernel_linked(&K, 1));
}

/* Hands every whole frame to the kernel. False when the link is gone. */
static bool frames(void) {
  uint32_t at = 0;
  while (in_len - at >= 4) {
    uint32_t n; memcpy(&n, in + at, 4);
    if (n > FRAME) { failed(" sent something that is not a frame"); untell(); return false; }
    if (in_len - at - 4 < n) break;
    if (n) TRY(kernel_link_in(&K, in + at + 4, n));
    if (state != UP) return false; /* the kernel restarted on it */
    at += 4 + n;
  }
  memmove(in, in + at, in_len -= at);
  return true;
}

/* Packs as many frames as fit into one send. */
static void fill(void) {
  while (more && ROOM - out_len >= FRAME + 4) {
    uint32_t n = 0;
    TRY(kernel_link_out(&K, &n));
    if (state != UP) return;
    if (!n) { more = false; return; }
    if (n > FRAME) { say("HEME link: a frame was too big to send\r\n"); continue; }
    memcpy(out + out_len, &n, 4); memcpy(out + out_len + 4, kernel_at(&K, K.buf), n);
    out_len += 4 + n;
  }
}

static bool exchange(void) {
  bool any = false; uint64_t start = ms();
  for (bool moved = true; moved && ms() - start < 8;) {
    moved = false;
    tcp->poll(tcp);
    if (done(&rx.done)) {
      if (EFI_ERR(rx.done.status)) { failed(" closed"); untell(); return true; }
      in_len += rxd.len;
      if (!frames()) return true;
      if (!listen()) { failed(" broke"); untell(); return true; }
      any = moved = true;
    }
    if (sending && done(&tx.done)) {
      if (EFI_ERR(tx.done.status)) { failed(" closed"); untell(); return true; }
      sending = false; out_len = 0; moved = true;
    }
    if (!sending) {
      fill();
      if (state != UP) return true;
      if (out_len) {
        txd = (TXDATA){.push = 1, .len = out_len, .parts = 1, .part = {out_len, out}};
        tx.data = &txd;
        if (EFI_ERR(tcp->send(tcp, &tx))) { failed(" broke"); untell(); return true; }
        sending = true; sent_at = ms();
      }
    } else if (ms() - sent_at > 20000) { failed(" went silent"); untell(); return true; }
  }
  if (failures && ms() - since > 10000) failures = 0;
  return any;
}

bool link_step(uint32_t want) {
  if (want & WANT_DIAL) ask_address();
  if (want & WANT_LINK) more = true;
  switch (state) {
  case IDLE: return false;
  case WAITING:
    if (ms() < look_at) return false;
    if (!in) {
      in = pages(ROOM); out = pages(ROOM);
      DONE* all[4] = {&dialed, &closed.done, &rx.done, &tx.done};
      for (int i = 0; i < 4; i++) if (EFI_ERR(bs->create_event(0, 0, 0, 0, &all[i]->event))) in = 0;
      if (!in || !out) { say("HEME link: not enough memory\r\n"); in = 0; valid = false; state = IDLE; return false; }
    }
    state = SEARCH; /* fall through */
  case SEARCH: search(); return false;
  case DIALING:
    tcp->poll(tcp);
    if (done(&dialed)) { if (EFI_ERR(dialed.status)) failed(" refused"); else { opened(); return true; } }
    else if (ms() - since > 10000) failed(" does not answer");
    return false;
  case CLOSING:
    tcp->poll(tcp);
    if (done(&closed.done) || ms() - since > 1000) { drop(); again(0); }
    return false;
  case UP: return exchange();
  }
  return false;
}
