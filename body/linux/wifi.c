/* The network of a computer that is only Heme: which ones are near, joining one, remembering it and
   forgetting it. PID 1 keeps wpa_supplicant running (boot.c); this talks to it over its control
   socket, as wpa_cli would, which isn't in the image. What the kernel orders and is told is in
   core/machine.blood. A password comes in one order, goes to wpa_supplicant and into the file
   wifi.kept beside the ledger, which only Heme reads and which is sealed as the ledger is. It is
   in nothing that is written to a log. */
#include "init.h"
#include <ctype.h>
#include <dirent.h>
#include <sys/socket.h>
#include <sys/un.h>

#define WPA RUN "/wpa"
#define KEPT "wifi.kept"           /* lines of NAME PASSWORD, both in hex; "-" for an open one */
#define GONE "wifi.forgotten"      /* names from the settings file `wifi` that the person had forgotten */

typedef struct { char hex[65]; int strength, lock; bool known, now; } net_t;
static int cmd = -1, mon = -1;     /* answers to what is asked, and what happens by itself */
static bool fresh = true, was_online, was_cable;
static uint64_t tried_at, told_at, cable_at;
static uint64_t looking;           /* since when the radio looks because somebody asked; nothing is said meanwhile */
static char once[96];              /* how joining ended, said one time */
static struct { int id; char hex[65], pass[65]; uint64_t since; bool made, typed; } join = {.id = -1};
static struct { int id; char hex[65]; } known[32]; static int knowns;

static void hang_up(void) { if (cmd >= 0) close(cmd); if (mon >= 0) close(mon); cmd = mon = -1; }
static int dial(const char* card, int n) {
  struct sockaddr_un me = {.sun_family = AF_UNIX}, to = {.sun_family = AF_UNIX};
  int s = socket(AF_UNIX, SOCK_DGRAM | SOCK_CLOEXEC | SOCK_NONBLOCK, 0); if (s < 0) return -1;
  snprintf(me.sun_path, sizeof me.sun_path, RUN "/wifi-%d", n); unlink(me.sun_path); /* the one from before a restart */
  snprintf(to.sun_path, sizeof to.sun_path, WPA "/%s", card);
  if (bind(s, (struct sockaddr*)&me, sizeof me) < 0 || connect(s, (struct sockaddr*)&to, sizeof to) < 0) { close(s); return -1; }
  return s;
}
/* The answer's length, or -1 when none came: then it is dialled again later. */
static int ask(const char* what, char* out, size_t cap) {
  struct pollfd p = {cmd, POLLIN, 0}; ssize_t n = -1;
  out[0] = 0; if (cmd < 0) return -1;
  while (recv(cmd, out, cap - 1, 0) > 0); /* one that came too late */
  /* Making a key from a password takes a slow machine a second. */
  if (send(cmd, what, strlen(what), 0) >= 0 && poll(&p, 1, 3000) > 0) n = recv(cmd, out, cap - 1, 0);
  if (n < 0) { out[0] = 0; hang_up(); return -1; }
  out[n] = 0; return (int)n;
}
static bool done(const char* what) { char a[64]; return ask(what, a, sizeof a) >= 2 && !memcmp(a, "OK", 2); }

static int nibble(char c) { return c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : c >= 'A' && c <= 'F' ? c - 'A' + 10 : -1; }
static bool is_hex(const char* s, size_t most) { size_t n = strlen(s); if (!n || n % 2 || n > most) return false; for (; *s; s++) if (nibble(*s) < 0) return false; return true; }
static void to_hex(const uint8_t* b, size_t n, char* out) { for (size_t i = 0; i < n; i++) sprintf(out + 2 * i, "%02x", b[i]); out[2 * n] = 0; }
static size_t from_hex(const char* s, uint8_t* out, size_t cap) { size_t n = 0; for (; s[0] && s[1] && n < cap; s += 2) out[n++] = (uint8_t)(nibble(s[0]) * 16 + nibble(s[1])); return n; }
/* A name as wpa_supplicant prints it, with \" \\ \n and \x41, back to its bytes and into hex. False
   for one that is hidden (nothing, or nothing but zeros) or longer than a name may be. */
static bool name_hex(const char* s, size_t n, char hex[65]) {
  uint8_t b[32]; size_t k = 0; bool any = false;
  for (size_t i = 0; i < n; i++) {
    uint8_t c = (uint8_t)s[i];
    if (c == '\\' && i + 1 < n) {
      char e = s[++i];
      if (e == 'x' && i + 2 < n && nibble(s[i + 1]) >= 0 && nibble(s[i + 2]) >= 0) { c = (uint8_t)(nibble(s[i + 1]) * 16 + nibble(s[i + 2])); i += 2; }
      else c = e == 'n' ? '\n' : e == 'r' ? '\r' : e == 't' ? '\t' : e == 'e' ? 27 : (uint8_t)e;
    }
    if (k == sizeof b) return false;
    b[k++] = c; any = any || c;
  }
  if (!any) return false;
  to_hex(b, k, hex); return true;
}
/* The next field of a line, cut at a tab. */
static char* field(char** at) { char* s = *at; if (!s) return ""; char* t = strchr(s, '\t'); if (t) { *t = 0; *at = t + 1; } else *at = 0; return s; }

/* What wpa_supplicant has been told to use: from the settings file, from wifi.kept, or just now. */
static void look_known(void) {
  static char a[4096]; char* line, *rest;
  knowns = 0; if (ask("LIST_NETWORKS", a, sizeof a) <= 0) return;
  for (line = strtok_r(a, "\n", &rest); line; line = strtok_r(0, "\n", &rest)) {
    char* at = line; const char* id = field(&at), *name = field(&at);
    if (!isdigit((unsigned char)id[0]) || knowns == 32 || !name_hex(name, strlen(name), known[knowns].hex)) continue;
    known[knowns++].id = atoi(id);
  }
}
static int known_id(const char* hex) { for (int i = 0; i < knowns; i++) if (!strcmp(known[i].hex, hex)) return known[i].id; return -1; }
/* The network it is on, in hex, and its number; false when it is on none. */
static bool on_now(char hex[65], int* id) {
  char a[2048], *line, *rest; bool whole = false, named = false;
  hex[0] = 0; *id = -1; if (ask("STATUS", a, sizeof a) <= 0) return false;
  for (line = strtok_r(a, "\n", &rest); line; line = strtok_r(0, "\n", &rest)) {
    if (!strcmp(line, "wpa_state=COMPLETED")) whole = true;
    else if (!strncmp(line, "ssid=", 5)) named = name_hex(line + 5, strlen(line + 5), hex);
    else if (!strncmp(line, "id=", 3)) *id = atoi(line + 3);
  }
  return whole && named;
}

/* One network as wpa_supplicant is to use it. An empty password is an open one. */
static bool set_up(int id, const char* hex, const char* pass) {
  char line[256]; size_t n = strlen(pass); bool ok;
  snprintf(line, sizeof line, "SET_NETWORK %d ssid %s", id, hex); if (!done(line)) return false;
  snprintf(line, sizeof line, "SET_NETWORK %d scan_ssid 1", id); done(line);
  if (!n) { snprintf(line, sizeof line, "SET_NETWORK %d key_mgmt NONE", id); return done(line); }
  snprintf(line, sizeof line, "SET_NETWORK %d key_mgmt WPA-PSK WPA-PSK-SHA256 SAE", id); if (!done(line)) return false;
  snprintf(line, sizeof line, "SET_NETWORK %d ieee80211w 1", id); done(line);
  /* Sixty-four hex digits are the key itself; anything else is the words it is made of. */
  bool key = n == 64 && is_hex(pass, 64);
  if (!key && (n < 8 || n > 63)) return false;
  snprintf(line, sizeof line, "SET_NETWORK %d psk %s%s%s", id, key ? "" : "\"", pass, key ? "" : "\"");
  ok = done(line); explicit_bzero(line, sizeof line);
  return ok;
}
static int add(const char* hex, const char* pass) {
  char a[32], line[64];
  if (ask("ADD_NETWORK", a, sizeof a) <= 0 || !isdigit((unsigned char)a[0])) return -1;
  int id = atoi(a);
  if (set_up(id, hex, pass)) return id;
  snprintf(line, sizeof line, "REMOVE_NETWORK %d", id); done(line);
  return -1;
}

/* wifi.kept and wifi.forgotten: small lists, a name in hex first in each line. */
static bool listed(const char* file, const char* hex, char* pass, size_t cap) {
  static char text[8200]; char* line, *rest; bool found = false;
  if (!kept_read(file, text, sizeof text)) return false;
  for (line = strtok_r(text, "\n", &rest); line && !found; line = strtok_r(0, "\n", &rest)) {
    char* gap = strchr(line, ' '); if (gap) *gap = 0;
    if (strcmp(line, hex)) continue;
    found = true;
    if (pass) { uint8_t b[64]; size_t n = gap && is_hex(gap + 1, 128) ? from_hex(gap + 1, b, sizeof b) : 0; if (n < cap) { memcpy(pass, b, n); pass[n] = 0; } explicit_bzero(b, sizeof b); }
  }
  explicit_bzero(text, sizeof text);
  return found;
}
/* Takes the line of `hex` out and, with `line`, puts that one in. */
static void relist(const char* file, const char* hex, const char* line) {
  static char text[8200], out[8200]; size_t at = 0; char* l, *rest;
  kept_read(file, text, sizeof text);
  for (l = strtok_r(text, "\n", &rest); l; l = strtok_r(0, "\n", &rest)) {
    size_t n = strcspn(l, " ");
    if (n == strlen(hex) && !memcmp(l, hex, n)) continue;
    if (at + strlen(l) + 2 < sizeof out - 300) at += (size_t)snprintf(out + at, sizeof out - at, "%s\n", l);
  }
  if (line) at += (size_t)snprintf(out + at, sizeof out - at, "%s\n", line);
  out[at] = 0;
  if (!kept_write(file, out)) say("HEME wifi: the list %s can't be written", file);
  explicit_bzero(text, sizeof text); explicit_bzero(out, sizeof out);
}
static void remember(const char* hex, const char* pass) {
  char line[200], p[130] = "-";
  if (pass[0]) to_hex((const uint8_t*)pass, strlen(pass), p);
  snprintf(line, sizeof line, "%s %s", hex, p); relist(KEPT, hex, line);
  explicit_bzero(line, sizeof line); explicit_bzero(p, sizeof p);
}
/* Everything remembered that wpa_supplicant doesn't know yet: after a start, and after a try that failed.
   And out with what was forgotten, where PID 1 couldn't read that list because it is sealed. */
static void recall(void) {
  static char text[8200]; char* line, *rest;
  look_known();
  for (int i = 0; i < knowns; i++) if (listed(GONE, known[i].hex, 0, 0)) { char e[48]; snprintf(e, sizeof e, "REMOVE_NETWORK %d", known[i].id); done(e); }
  if (!kept_read(KEPT, text, sizeof text)) return;
  look_known();
  for (line = strtok_r(text, "\n", &rest); line; line = strtok_r(0, "\n", &rest)) {
    char* gap = strchr(line, ' '), pass[65] = ""; uint8_t b[64];
    if (!gap) continue;
    *gap = 0; if (!is_hex(line, 64) || known_id(line) >= 0) continue;
    if (is_hex(gap + 1, 128)) { size_t n = from_hex(gap + 1, b, sizeof b); memcpy(pass, b, n); pass[n] = 0; }
    int id = add(line, pass); explicit_bzero(pass, sizeof pass); explicit_bzero(b, sizeof b);
    if (id >= 0) { char e[48]; snprintf(e, sizeof e, "ENABLE_NETWORK %d", id); done(e); }
  }
  explicit_bzero(text, sizeof text);
}

/* The card that wpa_supplicant runs on, once it does. */
static char left[32];
static bool attach(void) {
  DIR* d = opendir(WPA); struct dirent* e; char a[32], path[300];
  if (!d) return false;
  while (cmd < 0 && (e = readdir(d))) {
    if (e->d_name[0] == '.' || !strcmp(e->d_name, left) || strlen(e->d_name) > 32) continue;
    /* wpa_supplicant also has a door for a device of its own making (p2p-dev-...), which finds no networks. */
    snprintf(path, sizeof path, "/sys/class/net/%s", e->d_name); if (access(path, F_OK) < 0) continue;
    cmd = dial(e->d_name, 0); mon = cmd < 0 ? -1 : dial(e->d_name, 1);
    if (cmd >= 0 && mon < 0) hang_up();
  }
  closedir(d);
  if (cmd < 0) return false;
  if (ask("PING", a, sizeof a) < 4) return false;
  send(mon, "ATTACH", 6, 0);
  return true;
}
static bool radio_there(void) {
  DIR* d = opendir("/sys/class/net"); struct dirent* e; char path[300]; bool found = false;
  if (!d) return false;
  while (!found && (e = readdir(d))) {
    if (e->d_name[0] == '.' || !strcmp(e->d_name, left) || strlen(e->d_name) > 32) continue;
    snprintf(path, sizeof path, "/sys/class/net/%s/phy80211", e->d_name); found = access(path, F_OK) == 0;
  }
  closedir(d);
  return found;
}
static bool cable_in(void) {
  DIR* d = opendir("/sys/class/net"); struct dirent* e; char path[300], text[16]; bool found = false;
  if (!d) return false;
  while (!found && (e = readdir(d))) {
    if (e->d_name[0] == '.' || strlen(e->d_name) > 32) continue;
    snprintf(path, sizeof path, "/sys/class/net/%s/phy80211", e->d_name); if (access(path, F_OK) == 0) continue;
    snprintf(path, sizeof path, "/sys/class/net/%s/device", e->d_name); if (access(path, F_OK) < 0) continue;
    snprintf(path, sizeof path, "/sys/class/net/%s/carrier", e->d_name); found = read_text(path, text, sizeof text) && text[0] == '1';
  }
  closedir(d);
  return found;
}

/* How the try that the person asked for ended. A password that didn't work is not kept, and what
   was remembered before it comes back. */
static void end_join(const char* how) {
  char line[64]; bool good = !strcmp(how, "joined");
  if (join.id < 0) return;
  if (good) { if (join.made || join.typed) remember(join.hex, join.pass); if (listed(GONE, join.hex, 0, 0)) relist(GONE, join.hex, 0); }
  else if (join.made || join.typed) { snprintf(line, sizeof line, "REMOVE_NETWORK %d", join.id); done(line); recall(); }
  done("ENABLE_NETWORK all"); /* choosing one had switched the others off */
  if (how[0]) snprintf(once, sizeof once, "wifi %s %s\n", how, join.hex);
  say("HEME wifi: %s", good ? "joined" : !strcmp(how, "wrong") ? "the password didn't fit" : !how[0] ? "given up for another" : "the network didn't answer");
  explicit_bzero(&join, sizeof join); join.id = -1;
}
static void order_join(const char* hex, const char* pass, uint64_t now) {
  char line[64];
  end_join("");
  look_known();
  int id = known_id(hex); bool made = id < 0;
  if (made) id = add(hex, pass); else if (pass[0] && !set_up(id, hex, pass)) id = -1;
  snprintf(line, sizeof line, "SELECT_NETWORK %d", id);
  if (id < 0 || !done(line)) { snprintf(once, sizeof once, "wifi failed %s\n", hex); if (made && id >= 0) { snprintf(line, sizeof line, "REMOVE_NETWORK %d", id); done(line); } return; }
  join.id = id; join.since = now; join.made = made; join.typed = pass[0] != 0;
  snprintf(join.hex, sizeof join.hex, "%s", hex); snprintf(join.pass, sizeof join.pass, "%s", pass);
  say("HEME wifi: joining a network");
}
static void order_forget(const char* hex) {
  char line[64], word[8];
  if (join.id >= 0 && !strcmp(join.hex, hex)) end_join("");
  look_known();
  for (int i = 0; i < knowns; i++) if (!strcmp(known[i].hex, hex)) { snprintf(line, sizeof line, "REMOVE_NETWORK %d", known[i].id); done(line); }
  relist(KEPT, hex, 0);
  /* One from the settings file would be back at the next start. */
  if (setting_file("wifi", word, sizeof word)) relist(GONE, hex, hex);
  say("HEME wifi: forgotten");
}
void wifi_order(char* text, uint64_t now) {
  char* pass = strchr(text, '\n'); if (pass) *pass++ = 0; else pass = "";
  if (!opt.system) return;
  if (!strcmp(text, "wifi look")) { fresh = true; if (cmd >= 0) { done("SCAN"); looking = now ? now : 1; } }
  else if (!strncmp(text, "wifi forget ", 12) && is_hex(text + 12, 64)) { order_forget(text + 12); fresh = true; }
  else if (!strncmp(text, "wifi join ", 10) && is_hex(text + 10, 64)) {
    bool fine = strlen(pass) <= 64; for (const char* c = pass; *c; c++) fine = fine && (unsigned char)*c >= 32;
    if (fine && cmd >= 0) order_join(text + 10, pass, now); else snprintf(once, sizeof once, "wifi failed %s\n", text + 10);
    fresh = true;
  }
}

/* What wpa_supplicant says by itself. True when the kernel has something to hear. */
static bool heard(const char* e) {
  char hex[65]; int id;
  if (strstr(e, "CTRL-EVENT-CONNECTED")) { if (join.id >= 0 && on_now(hex, &id) && id == join.id) end_join("joined"); return true; }
  if (join.id >= 0) {
    const char* off = strstr(e, "CTRL-EVENT-SSID-TEMP-DISABLED id=");
    bool wrong = strstr(e, "pre-shared key may be incorrect") != 0;
    if (off && atoi(off + 33) == join.id && (strstr(off, "reason=WRONG_KEY") || (join.typed && strstr(off, "reason=AUTH_FAILED")))) wrong = true;
    if (wrong) { end_join("wrong"); return true; }
  }
  if (strstr(e, "CTRL-EVENT-SCAN-RESULTS")) { looking = 0; return true; }
  return strstr(e, "CTRL-EVENT-DISCONNECTED") != 0;
}

/* The networks near, the ones on top that the person is likeliest to mean: the one in use, then the
   remembered ones, then by strength. Each name once, however many boxes send it. */
static size_t list(char* text, size_t at, size_t cap) {
  static char a[4096]; static net_t nets[48]; int n = 0, id; char now[65], *line, *rest;
  static bool was_on;
  look_known(); bool on = on_now(now, &id);
  if (on != was_on) { was_on = on; say("HEME wifi: on %s", on ? "a network" : "none"); }
  if (ask("SCAN_RESULTS", a, sizeof a) < 0) return at;
  for (line = strtok_r(a, "\n", &rest); line; line = strtok_r(0, "\n", &rest)) {
    char* f = line; const char* bssid = field(&f); field(&f); const char* level = field(&f), *flags = field(&f), *name = f ? f : "";
    net_t one = {0};
    if (strlen(bssid) != 17 || bssid[2] != ':' || !name_hex(name, strlen(name), one.hex) || strstr(flags, "[IBSS]") || strstr(flags, "[MESH]") || strstr(flags, "[P2P]")) continue;
    int v = atoi(level);
    one.strength = v > 0 ? (v > 100 ? 100 : v) : v <= -90 ? 1 : v >= -40 ? 100 : (v + 90) * 2; /* dBm, or a share already */
    one.lock = strstr(flags, "PSK") || strstr(flags, "SAE") ? 1 : strstr(flags, "OWE-TRANS-OPEN") ? 0 : strstr(flags, "EAP") || strstr(flags, "WEP") || strstr(flags, "OWE") || strstr(flags, "DPP") ? 2 : 0;
    one.known = known_id(one.hex) >= 0; one.now = on && !strcmp(one.hex, now);
    int same = -1; for (int i = 0; i < n; i++) if (!strcmp(nets[i].hex, one.hex)) same = i;
    if (same >= 0) { if (one.strength > nets[same].strength) nets[same].strength = one.strength; if (one.lock == 1 || nets[same].lock == 0) nets[same].lock = one.lock; }
    else if (n < 48) nets[n++] = one;
  }
  static int was_n = -1; if (n != was_n) { was_n = n; say("HEME wifi: %d near", n); } /* how many, never which */
  at += (size_t)snprintf(text + at, cap - at, "wifi list\n");
  for (int shown = 0; shown < 24 && shown < n; shown++) {
    int best = shown;
    for (int i = shown + 1; i < n; i++) {
      int a_ = nets[i].now * 4000 + nets[i].known * 2000 + nets[i].strength, b_ = nets[best].now * 4000 + nets[best].known * 2000 + nets[best].strength;
      if (a_ > b_ || (a_ == b_ && strcmp(nets[i].hex, nets[best].hex) < 0)) best = i;
    }
    net_t t = nets[shown]; nets[shown] = nets[best]; nets[best] = t;
    if (at + 100 < cap) at += (size_t)snprintf(text + at, cap - at, "n %s %d %d %d %d\n", nets[shown].hex, nets[shown].strength, nets[shown].lock, nets[shown].known, nets[shown].now);
  }
  if (once[0]) { at += (size_t)snprintf(text + at, cap - at, "%s", once); once[0] = 0; }
  if (join.id >= 0) at += (size_t)snprintf(text + at, cap - at, "wifi joining %s\n", join.hex);
  else if (on) at += (size_t)snprintf(text + at, cap - at, "wifi joined %s\n", now);
  else at += (size_t)snprintf(text + at, cap - at, "wifi idle\n");
  return at;
}

void wifi_fresh(void) { fresh = true; }
int wifi_poll(struct pollfd* p) { if (mon < 0) return 0; *p = (struct pollfd){mon, POLLIN, 0}; return 1; }
void wifi_run(uint64_t now, bool online) {
  static char text[6000], last[6000]; char e[2048]; ssize_t n; bool news = fresh;
  static bool began;
  if (!opt.system) return;
  if (!began) { began = true; boot_option("heme.leave", left, sizeof left); }
  if (cmd < 0 && !opt.no_net && (!tried_at || now - tried_at > 1000)) {
    tried_at = now;
    if (attach()) { recall(); done("SCAN"); looking = now ? now : 1; news = true; say("HEME wifi: a radio is here"); }
  }
  while (mon >= 0 && (n = recv(mon, e, sizeof e - 1, 0)) > 0) { e[n] = 0; news = heard(e) || news; }
  if (join.id >= 0 && now - join.since > 45000) { end_join("failed"); news = true; }
  if (now - cable_at > 1000 || !cable_at) { cable_at = now; bool cable = cable_in(); news = news || cable != was_cable; was_cable = cable; }
  if (online != was_online) { was_online = online; news = true; }
  /* A list from before the radio has looked would say "nothing here" for a moment. */
  if (looking && now - looking > 10000) { looking = 0; news = true; }
  if (looking && cmd >= 0 && !once[0]) return;
  /* Now and then even when nothing happened, to notice that wpa_supplicant has gone. */
  if (!news && now - told_at < 10000) return;
  told_at = now;
  size_t at = (size_t)snprintf(text, sizeof text, "net %d\ncable %d\n", online, was_cable);
  if (cmd >= 0) at = list(text, at, sizeof text);
  if (cmd < 0) {
    if (once[0]) { at += (size_t)snprintf(text + at, sizeof text - at, "%s", once); once[0] = 0; }
    if (opt.no_net || !radio_there()) snprintf(text + at, sizeof text - at, "wifi none\n");
  }
  bool same = !strcmp(text, last);
  if (same && !fresh) return;
  fresh = false;
  memcpy(last, text, sizeof last); on_machine(text);
}
