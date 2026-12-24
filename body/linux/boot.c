/* PID 1: what a system needs around the one program it runs. It mounts, starts the drivers'
   loader, finds the person's files, keeps the network up, restarts Heme and switches off. */
#include "init.h"
#include <arpa/inet.h>
#include <dirent.h>
#include <linux/loop.h>
#include <linux/reboot.h>
#include <net/if.h>
#include <net/route.h>
#include <signal.h>
#include <sys/ioctl.h>
#include <sys/mount.h>
#include <sys/reboot.h>
#include <sys/signalfd.h>
#include <sys/stat.h>
#include <sys/wait.h>

#define STOP_NOW "  To switch off now, press Ctrl+Alt+Del, then the power button.\n"

#define DATA "/data"
#define BOOT "/boot"

static pid_t loader, storage, face, clock_setter; static uint64_t clock_at;

/* Where the person's files are. This runs beside the picture, since a slow disk may take seconds. */
static bool label_is(const char* device, const char* label, const char** type) {
  uint8_t b[2048]; int fd = open(device, O_RDONLY | O_CLOEXEC); size_t n = strlen(label);
  if (fd < 0) return false;
  ssize_t r = pread(fd, b, sizeof b, 0); close(fd);
  if (r != sizeof b) return false;
  if (b[1080] == 0x53 && b[1081] == 0xEF && !strncmp((char*)b + 1144, label, 16)) { *type = "ext4"; return true; }
  if (b[510] != 0x55 || b[511] != 0xAA) return false;
  for (int at = 43; at <= 71; at += 28) /* FAT12 and FAT16, then FAT32 */
    if (!memcmp(b + at + 11, at == 43 ? "FAT1" : "FAT3", 4) && !memcmp(b + at, label, n)) {
      bool rest = true; for (size_t i = n; i < 11; i++) rest = rest && b[at + i] == ' ';
      if (rest) { *type = "vfat"; return true; }
    }
  return false;
}
/* The mark of a disk: its table's 4 bytes at 440, in hex, which heme.disk= names. An installed Heme has a random one of
   its own (body/linux/install.c); every copy of the stick image has 48454d45 ("HEME"). */
static bool mark_of(const char* disk, char hex[9]) {
  char path[300]; uint8_t s[512];
  snprintf(path, sizeof path, "/dev/%s", disk);
  int fd = open(path, O_RDONLY | O_CLOEXEC); if (fd < 0) return false;
  ssize_t r = pread(fd, s, sizeof s, 0); close(fd);
  if (r != sizeof s || s[510] != 0x55 || s[511] != 0xAA) return false;
  snprintf(hex, 9, "%02x%02x%02x%02x", s[440], s[441], s[442], s[443]);
  return true;
}
static bool mount_part(const char* path, const char* type, const char* label, const char* at, bool write) {
  unsigned long flags = MS_NOSUID | MS_NODEV | MS_NOEXEC | MS_NOATIME | (write ? 0 : MS_RDONLY);
  const char* how = !strcmp(type, "vfat") ? "umask=077,utf8" : "";
  bool ok = mount(path, at, type, flags, how) == 0;
  if (!ok && errno != EBUSY && write && !strcmp(type, "ext4")) {
    const char* const fix[] = {"e2fsck", "-p", path, 0}; pid_t p = start(fix, 0, 0, false);
    if (p > 0) waitpid(p, 0, 0);
    ok = mount(path, at, type, flags, how) == 0;
  }
  if (!ok && write) ok = mount(path, at, type, flags | MS_RDONLY, how) == 0; /* a locked card can still be read */
  say("HEME storage %s: %s on %s%s%s", label, type, path, ok ? "" : ": ", ok ? "" : strerror(errno));
  return ok;
}
/* The parts named HEME-BOOT and HEME-DATA that are in now, each with its disk: only those on the disk with the mark
   when the command line names one. */
typedef struct { char path[48], disk[40]; const char* type; bool boot; } heme_part_t;
static int heme_parts(heme_part_t* f, int most, const char* mark) {
  DIR* d = opendir("/sys/class/block"); struct dirent* e; int n = 0;
  if (!d) return 0;
  while (n < most && (e = readdir(d))) {
    heme_part_t* p = &f[n]; char hex[9];
    if (e->d_name[0] == '.' || !strncmp(e->d_name, "loop", 4) || !strncmp(e->d_name, "ram", 3) || strlen(e->d_name) > 32) continue;
    snprintf(p->path, sizeof p->path, "/dev/%s", e->d_name);
    if (label_is(p->path, "HEME-BOOT", &p->type)) p->boot = true;
    else if (label_is(p->path, "HEME-DATA", &p->type)) p->boot = false;
    else continue;
    if (!disk_of(e->d_name, p->disk, sizeof p->disk)) continue;
    if (mark[0] && (!mark_of(p->disk, hex) || strcmp(hex, mark))) continue;
    n++;
  }
  closedir(d);
  return n;
}
/* Wireless drivers and their firmware, kept out of the first image so that it starts fast. Linux loads what is in
   there as part of itself, so it counts only when it is the very file this image was built with: the initramfs holds
   its SHA-256 (linux/image.sh). It is copied into memory and checked there, and the copy is what is used, so a disk
   that answers differently the second time it is read gets nothing through. That costs its size in memory (about
   50 MB on a PC); dm-verity, which Alpine's kernel has as a module, would check it block by block instead. */
static bool mount_extra(void) {
  struct loop_config c = {.info = {.lo_flags = LO_FLAGS_READ_ONLY | LO_FLAGS_AUTOCLEAR}}; char path[32], file[300], kind[32], want[80] = "", got[80] = "";
  read_text("/etc/heme-kind", kind, sizeof kind); kind[strcspn(kind, "\n")] = 0; /* one card can hold more than one kernel */
  char place[8]; bool b = boot_option("heme.slot", place, sizeof place) && place[0] == 'b'; /* the second place, after an update */
  snprintf(file, sizeof file, "/etc/heme-extra-%s", kind);
  if (!read_text(file, want, sizeof want) || strlen(want) < 64) { say("HEME storage: this image names no extra drivers"); return false; }
  snprintf(file, sizeof file, "%s/heme%s/extra-%s.sqfs", BOOT, b ? "/b" : "", kind);
  int from = open(file, O_RDONLY | O_CLOEXEC); if (from < 0) return false;
  const char* copy = RUN "/extra.sqfs"; int f = open(copy, O_RDWR | O_CREAT | O_TRUNC | O_CLOEXEC, 0400);
  bool same = f >= 0; static char buf[1 << 16]; ssize_t n; uint64_t total = 0;
  while (same && (n = read(from, buf, sizeof buf)) > 0) { total += (uint64_t)n; same = total < (512ull << 20) && write(f, buf, (size_t)n) == n; }
  close(from);
  const char* const sum[] = {"busybox", "sha256sum", copy, 0}; int out = -1; pid_t p = same ? start(sum, &out, 0, false) : -1;
  if (p > 0) waitpid(p, 0, 0); /* first: the pipe doesn't wait */
  if (out >= 0) { same = same && read(out, got, 64) == 64; close(out); }
  same = same && !strncmp(got, want, 64);
  if (!same) {
    say("HEME storage: %s is not the one this Heme was built with, so it is not used", file);
    if (f >= 0) close(f);
    unlink(copy); return false;
  }
  unlink(copy); /* the loop device keeps it, and nothing else can reach it now */
  int control = -1;
  for (int i = 0; i < 40 && (control = open("/dev/loop-control", O_RDWR | O_CLOEXEC)) < 0; i++) usleep(50000);
  int k = control < 0 ? -1 : ioctl(control, LOOP_CTL_GET_FREE); if (k < 0) { close(f); return false; }
  snprintf(path, sizeof path, "/dev/loop%d", k);
  int l = open(path, O_RDWR | O_CLOEXEC); if (l < 0) l = open(path, O_RDONLY | O_CLOEXEC);
  c.fd = f;
  bool ok = l >= 0 && ioctl(l, LOOP_CONFIGURE, &c) == 0 && mount(path, "/extra", "squashfs", MS_RDONLY | MS_NOSUID | MS_NODEV, "") == 0;
  if (!ok) say("HEME storage: the extra drivers can't be used: %s", strerror(errno));
  close(l); close(f); close(control);
  if (ok) write_text("/sys/module/firmware_class/parameters/path", "/extra/firmware");
  return ok;
}
#define CLASH "Two disks with Heme are in this computer, and Heme can't tell which one is yours.\n" \
  "Take out the one that isn't yours. Heme waits.\n\n" \
  "Zwei Laufwerke mit Heme stecken in diesem Computer. Zieh das heraus, das nicht deins ist.\n\n" \
  "Deux disques avec Heme sont dans cet ordinateur. Retire celui qui ne t'appartient pas.\n\n" \
  "Hay dos discos con Heme en este ordenador. Saca el que no es tuyo."
/* Both partitions come from one disk: the one that heme.disk= names, or with no mark the only one that has Heme on it.
   When two disks fit (copies of one image share their mark) neither is taken: the person is asked to take one out, and
   this waits as long as it takes. HEME-DATA is taken only from the disk of HEME-BOOT, or, when there is no HEME-BOOT at
   all, from the only disk that has it. */
/* A machine without a clock, such as a Pi, starts in 1970, and no certificate is valid there. Until the network tells
   the time it is at least as late as this was built, and as the last thing that was written here. */
static void clock_least(time_t at) {
  struct timespec t = {.tv_sec = at};
  if (at > (time_t)(unix_ms() / 1000) && clock_settime(CLOCK_REALTIME, &t) == 0) shared->guessed = 1;
}

static void storage_main(void) {
  bool data = false, boot = false, ready = false, clash = false; uint64_t began = now_ms(), boot_at = 0, data_at = 0, seen = 0;
  char want[16] = "", disk[40] = ""; boot_option("heme.disk", want, sizeof want); want[strspn(want, "0123456789abcdef")] = 0;
  /* Copies of the stick image all carry the same mark, and a second stick may come up a little after the first: it
     is waited for this long. One that comes later still is not seen. An installed disk's mark is its own. */
  uint64_t settle = !want[0] || !strcmp(want, "48454d45") ? 3000 : 0;
  heme_part_t f[16];
  for (;;) {
    int n = heme_parts(f, 16, want), disks = 0, data_disks = 0; const char* one = 0; const char* one_data = 0;
    for (int i = 0; i < n; i++) {
      bool first = true, first_data = true;
      for (int j = 0; j < i; j++) if (!strcmp(f[j].disk, f[i].disk)) { if (f[j].boot) first = false; else first_data = false; }
      if (f[i].boot && first) { disks++; one = f[i].disk; }
      if (!f[i].boot && first_data) { data_disks++; one_data = f[i].disk; }
    }
    uint64_t t = now_ms();
    if (!disk[0] && n && !seen) seen = t;
    bool two = disks > 1 || (!disks && data_disks > 1);
    if (!disk[0] && two != clash) {
      clash = two;
      say("HEME storage: %s", two ? "two disks have Heme on them, and neither is taken" : "only one disk has Heme now");
      if (two) write_text(RUN "/clash", CLASH); else unlink(RUN "/clash");
    }
    if (!disk[0] && !clash && seen && t - seen >= settle) {
      if (disks == 1) snprintf(disk, sizeof disk, "%s", one);
      else if (!disks && data_disks == 1 && t - began > 3000) snprintf(disk, sizeof disk, "%s", one_data);
      if (disk[0]) say("HEME storage: using the disk %s%s%s", disk, want[0] ? ", marked " : "", want);
    }
    for (int i = 0; disk[0] && i < n; i++) {
      if (strcmp(f[i].disk, disk)) continue;
      if (f[i].boot && !boot && (boot = mount_part(f[i].path, f[i].type, "HEME-BOOT", BOOT, false))) { boot_at = t; if (mount_extra()) kill(loader, SIGUSR1); }
      if (!f[i].boot && !data && (data = mount_part(f[i].path, f[i].type, "HEME-DATA", DATA, true))) {
        struct stat last; data_at = t;
        /* A file that a wrong clock dated far ahead would make this one wrong as well. */
        if (shared->guessed && stat(DATA "/ledger", &last) == 0 && last.st_mtime < BUILT + 5 * 31536000LL) clock_least(last.st_mtime);
      }
    }
    /* Not before the settings are there too: they say whether the files are locked, for example. */
    if (data_at && !ready && (boot || t - data_at > 2500)) { write_text(RUN "/ready", "data"); ready = true; }
    if (data && boot) break;
    if (clash) { began = t; usleep(500000); continue; } /* no time runs out while the person is asked */
    if (!data && (t - began > 12000 || (boot && t - boot_at > 2500))) { write_text(RUN "/ready", "none"); data = true; }
    if (t - began > 30000) break; /* started some other way: there is no boot partition */
    usleep(t - began < 5000 ? 50000 : 500000);
  }
  _exit(0);
}

static pid_t branch(void) { /* a child that runs a part of this program */
  pid_t p = fork(); sigset_t none;
  if (p == 0) { sigemptyset(&none); sigprocmask(SIG_SETMASK, &none, 0); }
  return p;
}

/* The network */

typedef struct { char name[IFNAMSIZ]; pid_t dhcp, radio; uint64_t again; bool wireless, here, lead; } card_t;
static card_t cards[16];
/* For tests (tools/linux_vm_test.py): `heme.leave=CARD` is a card that Heme doesn't use, and
   `heme.stage=PROGRAM` a program from the first image that is started once, when the extra drivers
   are there. With them a pretended radio and a pretended network at home are set up beside Heme.
   Who can write the kernel's command line can replace the whole image, so this gives nobody anything. */
static char leave[IFNAMSIZ], stage[200]; static bool staged;

static void flags_up(const char* name) {
  struct ifreq r = {0}; int s = socket(AF_INET, SOCK_DGRAM | SOCK_CLOEXEC, 0); if (s < 0) return;
  snprintf(r.ifr_name, sizeof r.ifr_name, "%s", name);
  if (ioctl(s, SIOCGIFFLAGS, &r) == 0 && !(r.ifr_flags & IFF_UP)) { r.ifr_flags |= IFF_UP; ioctl(s, SIOCSIFFLAGS, &r); }
  close(s);
}
static bool set_address(int s, struct ifreq* r, int what, const char* text);
static void no_address(const char* name) { /* so that nothing is sent into a cable that was pulled out */
  struct ifreq r = {0}; int s = socket(AF_INET, SOCK_DGRAM | SOCK_CLOEXEC, 0); if (s < 0) return;
  snprintf(r.ifr_name, sizeof r.ifr_name, "%s", name); set_address(s, &r, SIOCSIFADDR, "0.0.0.0"); close(s);
}
static void stop(pid_t* p) { if (*p > 0) kill(*p, SIGTERM); *p = 0; }

/* What wpa_supplicant starts with. It always runs where there is a radio, so that the person can
   choose a network on the screen (wifi.c talks to it at ctrl_interface, as root alone).
   `wifi`: the network's name on one line and its password on the next; an empty line and another
   pair for each further network. The name goes over in hex, so no character in it can do harm.
   One that the person told Heme to forget (wifi.forgotten, names in hex) is left out. */
static bool wifi_plan(void) {
  static char text[4096], gone[8192]; char name[256] = "";
  int old = umask(077); FILE* f = fopen(RUN "/wifi.conf", "we"); umask(old);
  if (!f) return false;
  fprintf(f, "ctrl_interface=" RUN "/wpa\n");
  char country[8]; if (setting("country", country, sizeof country) && strlen(country) == 2) fprintf(f, "country=%c%c\n", country[0] & ~32, country[1] & ~32);
  if (!setting_file("wifi", text, sizeof text)) text[0] = 0;
  /* Sealed with the person's password it can't be read here; then wifi.c takes them out once Heme runs. */
  if (!read_text(DATA "/wifi.forgotten", gone, sizeof gone)) gone[0] = 0;
  char* s = text; if (!memcmp(s, "\xEF\xBB\xBF", 3)) s += 3;
  while (*s) {
    size_t n = strcspn(s, "\r\n"); char line[256]; snprintf(line, sizeof line, "%.*s", (int)n, s);
    s += n; if (*s == '\r') s++;
    if (*s == '\n') s++;
    bool pass = name[0] != 0;
    if (!pass && line[0] == '#') continue;
    if (!pass && line[0]) { snprintf(name, sizeof name, "%s", line); if (*s) continue; line[0] = 0; }
    if (!name[0]) continue;
    size_t len = strlen(line); char hex[66] = "", *found = gone;
    for (char* c = name; *c && c < name + 32; c++) sprintf(hex + 2 * (c - name), "%02x", (unsigned char)*c);
    size_t h = strlen(hex);
    while ((found = strstr(found, hex)) && !((found == gone || found[-1] == '\n') && (found[h] == '\n' || !found[h]))) found++;
    if (found) { name[0] = 0; continue; }
    fprintf(f, "network={\n scan_ssid=1\n ssid=%s", hex);
    if (len >= 8 && len <= 63) fprintf(f, "\n key_mgmt=WPA-PSK WPA-PSK-SHA256 SAE\n ieee80211w=1\n psk=\"%s\"\n}\n", line); else fprintf(f, "\n key_mgmt=NONE\n}\n");
    if (len && (len < 8 || len > 63)) say("HEME network: a Wi-Fi password has 8 to 63 characters");
    name[0] = 0;
  }
  return fclose(f) == 0;
}
/* A card with a radio. Linux says so in two places, and the first is there before the card can be seen at
   all: asked a moment too early, the second alone would call a radio a cable for good. */
static bool has_radio(const char* name) {
  char path[300], text[512];
  snprintf(path, sizeof path, "/sys/class/net/%s/phy80211", name); if (access(path, F_OK) == 0) return true;
  snprintf(path, sizeof path, "/sys/class/net/%s/uevent", name);
  return read_text(path, text, sizeof text) && strstr(text, "DEVTYPE=wlan");
}
static void network(uint64_t now) {
  DIR* d = opendir("/sys/class/net"); struct dirent* e; char path[300], text[32];
  for (int i = 0; i < 16; i++) cards[i].here = false;
  if (!d) return;
  while ((e = readdir(d))) {
    if (e->d_name[0] == '.' || strlen(e->d_name) >= IFNAMSIZ) continue;
    snprintf(path, sizeof path, "/sys/class/net/%s/type", e->d_name);
    if (!read_text(path, text, sizeof text) || atoi(text) != 1) continue;
    snprintf(path, sizeof path, "/sys/class/net/%s/device", e->d_name);
    if (access(path, F_OK) < 0) continue; /* not a real card */
    card_t *c = 0, *spare = 0;
    for (int i = 0; i < 16; i++) { if (!strcmp(cards[i].name, e->d_name)) c = &cards[i]; else if (!cards[i].name[0] && !spare) spare = &cards[i]; }
    if (!c) {
      if (!(c = spare)) continue;
      *c = (card_t){0}; strcpy(c->name, e->d_name);
      c->wireless = has_radio(c->name);
      say("HEME network %s: %s", c->name, c->wireless ? "wireless" : "wired");
    }
    c->here = true;
    if (!strcmp(c->name, leave)) continue;
    if (access(RUN "/ready", F_OK) < 0 || now < c->again) continue; /* the settings are not there yet */
    if (c->wireless && !c->radio) {
      c->again = now + 5000;
      if (!wifi_plan()) { c->again = now + 60000; continue; }
      snprintf(path, sizeof path, RUN "/wpa/%s", c->name); unlink(path); /* left by one that was stopped: it won't start beside it */
      const char* const argv[] = {"wpa_supplicant", "-i", c->name, "-D", "nl80211,wext", "-c", RUN "/wifi.conf", "-q", 0};
      c->radio = start(argv, 0, 0, false);
    }
    flags_up(c->name);
    snprintf(path, sizeof path, "/sys/class/net/%s/carrier", c->name);
    bool lead = read_text(path, text, sizeof text) && text[0] == '1';
    if (lead && !c->dhcp) {
      const char* const argv[] = {"busybox", "udhcpc", "-f", "-i", c->name, "-s", "/sbin/heme-dhcp", "-T", "2", "-A", "5", "-S", 0};
      c->dhcp = start(argv, 0, 0, false); c->again = now + 1000;
    } else if (!lead && c->lead) { stop(&c->dhcp); no_address(c->name); }
    c->lead = lead;
  }
  closedir(d);
  for (int i = 0; i < 16; i++) if (cards[i].name[0] && !cards[i].here) { stop(&cards[i].dhcp); stop(&cards[i].radio); cards[i].name[0] = 0; }
}

/* udhcpc calls this program as its script, with the lease in the environment. */
static bool set_address(int s, struct ifreq* r, int what, const char* text) {
  struct sockaddr_in* a = (struct sockaddr_in*)&r->ifr_addr;
  memset(a, 0, sizeof *a); a->sin_family = AF_INET;
  return text && inet_pton(AF_INET, text, &a->sin_addr) == 1 && ioctl(s, what, r) == 0;
}
int dhcp_main(const char* event) {
  const char *name = getenv("interface"), *ip = getenv("ip"), *router = getenv("router"), *dns = getenv("dns"); char word[64], path[100];
  int s = socket(AF_INET, SOCK_DGRAM | SOCK_CLOEXEC, 0); struct ifreq r = {0};
  if (!name || !event || s < 0) return 1;
  opt.system = true;
  snprintf(r.ifr_name, sizeof r.ifr_name, "%s", name);
  if (!strcmp(event, "deconfig")) { set_address(s, &r, SIOCSIFADDR, "0.0.0.0"); return 0; }
  if (strcmp(event, "bound") && strcmp(event, "renew")) return 0;
  if (!set_address(s, &r, SIOCSIFADDR, ip)) return 1;
  set_address(s, &r, SIOCSIFNETMASK, getenv("subnet") ? getenv("subnet") : "255.255.255.0");
  if (router) {
    struct rtentry t = {.rt_flags = RTF_UP | RTF_GATEWAY, .rt_dev = (char*)name}; struct sockaddr_in a = {.sin_family = AF_INET};
    snprintf(word, sizeof word, "%.*s", (int)strcspn(router, " "), router);
    snprintf(path, sizeof path, "/sys/class/net/%s/phy80211", name);
    memcpy(&t.rt_dst, &a, sizeof a); memcpy(&t.rt_genmask, &a, sizeof a);
    t.rt_metric = access(path, F_OK) == 0 ? 201 : 101; /* a cable goes first. One is taken off by the kernel */
    if (inet_pton(AF_INET, word, &a.sin_addr) == 1) { memcpy(&t.rt_gateway, &a, sizeof a); if (ioctl(s, SIOCADDRT, &t) < 0 && errno != EEXIST) say("HEME network %s: no route: %s", name, strerror(errno)); }
  }
  if (dns) {
    FILE* f = fopen("/etc/resolv.conf.new", "we");
    if (f) {
      for (const char* p = dns; *p;) { int n = (int)strcspn(p, " "); struct in_addr a; snprintf(word, sizeof word, "%.*s", n, p); if (inet_pton(AF_INET, word, &a) == 1) fprintf(f, "nameserver %s\n", word); p += n; while (*p == ' ') p++; }
      fclose(f); rename("/etc/resolv.conf.new", "/etc/resolv.conf");
    }
  }
  if (!strcmp(event, "bound")) say("HEME network %s: %s", name, ip);
  return 0;
}

/* The end */

static void message(const char* text) {
  int fd = open("/dev/tty0", O_WRONLY | O_NOCTTY | O_CLOEXEC);
  console_mode(false);
  if (fd >= 0) { (void)!write(fd, text, strlen(text)); close(fd); }
  say("HEME says: %.300s", text);
}
enum { OFF, AGAIN, NEW }; /* NEW: the version that update.c loaded, started directly */
static void switch_off(int how) {
  bool again = how != OFF;
  if (face > 0) { kill(face, SIGTERM); for (int i = 0; i < 100 && waitpid(face, 0, WNOHANG) == 0; i++) usleep(50000); }
  kill(-1, SIGTERM); usleep(100000); kill(-1, SIGKILL);
  while (waitpid(-1, 0, WNOHANG) > 0);
  message(again ? "" : "\n\n  Heme is off. If the machine stays on, hold its power button.\n");
  sync();
  bool clean = umount2(DATA, 0) == 0 || errno == EINVAL;
  if (!clean) { mount(0, DATA, 0, MS_REMOUNT | MS_RDONLY, 0); umount2(DATA, MNT_DETACH); }
  sync();
  say("HEME off%s", clean ? "" : ", but the files were still in use");
  usleep(50000);
  if (how == NEW) reboot(LINUX_REBOOT_CMD_KEXEC); /* returns only when it failed: then an ordinary restart */
  reboot(again ? RB_AUTOBOOT : RB_POWER_OFF);
  reboot(RB_HALT_SYSTEM);
  for (;;) pause();
}

static void prepare(void) {
  char none[8];
  mkdir("/proc", 0755); mkdir("/sys", 0755); mkdir("/dev", 0755); mkdir("/run", 0755); mkdir("/tmp", 01777); mkdir(DATA, 0700); mkdir(BOOT, 0755); mkdir("/extra", 0755);
  mount("proc", "/proc", "proc", MS_NOSUID | MS_NODEV | MS_NOEXEC, 0); mount("sysfs", "/sys", "sysfs", MS_NOSUID | MS_NODEV | MS_NOEXEC, 0);
  mount("dev", "/dev", "devtmpfs", MS_NOSUID, "mode=755"); mount("run", "/run", "tmpfs", MS_NOSUID | MS_NODEV, "mode=755"); mount("tmp", "/tmp", "tmpfs", MS_NOSUID | MS_NODEV, "mode=1777");
  mkdir(RUN, 0755);
  int fd = open("/dev/console", O_RDWR | O_NOCTTY); if (fd < 0) fd = open("/dev/null", O_RDWR);
  if (fd >= 0) { dup2(fd, 0); dup2(fd, 1); dup2(fd, 2); if (fd > 2) close(fd); }
  setenv("PATH", "/usr/bin:/usr/sbin:/bin:/sbin", 1); setenv("HOME", "/", 1);
  write_text("/proc/sys/kernel/modprobe", "/sbin/modprobe"); (void)!sethostname("heme", 4);
  flags_up("lo");
  opt.system = true; opt.no_net = boot_option("heme.offline", none, sizeof none);
  strcpy(opt.ledger, DATA "/ledger"); strcpy(opt.conf[0], DATA); strcpy(opt.conf[1], BOOT "/heme");
  static char probe[1024]; if (boot_option("heme.probe", probe, sizeof probe)) opt.probe = probe;
  boot_option("heme.leave", leave, sizeof leave); boot_option("heme.stage", stage, sizeof stage);
}

void boot_main(void) {
  sigset_t all; uint64_t burst_at = 0, face_at = 0, held_until = 0, looked = 0, tried = 0, last = 0; int burst = 0; bool stuck = false;
  prepare();
  char word[8]; bool trial = boot_option("heme.trial", word, sizeof word);
  say("HEME body: Linux " ARCH);
  reboot(RB_DISABLE_CAD); /* Ctrl Alt Del then asks for a clean restart */
  sigfillset(&all); sigdelset(&all, SIGSEGV); sigdelset(&all, SIGBUS); sigprocmask(SIG_BLOCK, &all, 0);
  int signals = signalfd(-1, &all, SFD_CLOEXEC | SFD_NONBLOCK), heard = uevents(), drivers = uevents();
  if ((loader = branch()) == 0) modules_main(drivers);
  close(drivers);
  clock_least(BUILT);
  if ((storage = branch()) == 0) storage_main();
  console_mode(true);
  for (;;) {
    uint64_t now = now_ms();
    if (!face && now >= held_until) {
      if (stuck) { stuck = false; burst = 0; }
      console_mode(true); shared->beat = now; face_at = now;
      if ((face = branch()) == 0) _exit(ui_main());
    }
    /* A new version on trial has three minutes to start well, not counting while it asks the person.
       Otherwise a restart: the bootloader still starts the version from before, which puts the ledger back. */
    if (trial && access(RUN "/started-well", F_OK) < 0) {
      if (!shared->asking && last) tried += now - last;
      last = now;
      if (tried > 180000) { say("HEME update: the new version didn't start well in time, starting the one from before"); switch_off(AGAIN); }
    }
    if (face > 0 && now > shared->beat + 60000) { say("HEME program: no sign of life for a minute"); shared->beat = now; kill(face, SIGKILL); }
    if (now - looked >= 1000 || !looked) {
      looked = now; if (!opt.no_net) network(now);
      if (stage[0] && !staged && access("/extra/modules", F_OK) == 0) { const char* const argv[] = {stage, 0}; staged = true; start(argv, 0, 0, false); }
      if (!clock_setter && !clock_right() && now >= clock_at && !opt.no_net && has_address()) {
        const char* const argv[] = {"busybox", "ntpd", "-n", "-q", "-p", "pool.ntp.org", 0};
        clock_setter = start(argv, 0, 0, false); clock_at = now + 60000;
      }
    }
    struct pollfd p[2] = {{signals, POLLIN, 0}, {heard, POLLIN, 0}};
    poll(p, 2, 500);
    if (p[1].revents) {
      static char m[1 << 14]; ssize_t n; bool net = false;
      while ((n = recv(heard, m, sizeof m - 1, 0)) > 0) { m[n] = 0; if (strstr(m, "/net/")) net = true; }
      if (net) looked = 0;
    }
    struct signalfd_siginfo i; int status; pid_t gone;
    while (read(signals, &i, sizeof i) == sizeof i) {
      if (i.ssi_signo == SIGINT) switch_off(AGAIN);
      if (i.ssi_signo == SIGTERM || i.ssi_signo == SIGPWR || i.ssi_signo == SIGUSR2) switch_off(OFF);
    }
    while ((gone = waitpid(-1, &status, WNOHANG)) > 0) {
      now = now_ms();
      for (int c = 0; c < 16; c++) {
        if (cards[c].dhcp == gone) { cards[c].dhcp = 0; cards[c].again = now + 3000; }
        if (cards[c].radio == gone) { cards[c].radio = 0; cards[c].again = now + 5000; }
      }
      if (gone == storage) { storage = 0; if (access(RUN "/ready", F_OK) < 0) write_text(RUN "/ready", "none"); }
      if (gone == clock_setter) { clock_setter = 0; if (WIFEXITED(status) && !WEXITSTATUS(status)) shared->guessed = 0; }
      if (gone == loader) { int again = uevents(); if ((loader = branch()) == 0) modules_main(again); close(again); }
      if (gone != face) continue;
      face = 0;
      if (WIFEXITED(status) && WEXITSTATUS(status) == LEAVE_OFF) switch_off(OFF);
      if (WIFEXITED(status) && WEXITSTATUS(status) == LEAVE_NEW) switch_off(NEW);
      say("HEME program: ended with %s %d, starting it again", WIFSIGNALED(status) ? "signal" : "code", WIFSIGNALED(status) ? WTERMSIG(status) : WEXITSTATUS(status));
      shared->failures++;
      if (now - burst_at > 30000) { burst = 0; burst_at = now; }
      bool blind = WIFEXITED(status) && WEXITSTATUS(status) == LEAVE_NO_SCREEN;
      if (blind || ++burst >= 5 || (WIFEXITED(status) && WEXITSTATUS(status) == LEAVE_BROKEN)) {
        char at[8]; bool kept = read_text(RUN "/ready", at, sizeof at) && !strncmp(at, "data", 4);
        stuck = true; held_until = now + (blind ? 5000 : 30000);
        message(blind ? "\n\n  Heme can't draw on this screen.\n\n  It keeps trying. If nothing changes, choose \"simple graphics\" when the machine starts.\n"
                      : kept ? "\n\n  Heme stopped several times in a row, so it is waiting for half a minute.\n\n  Your files are kept. It will then try again by itself.\n" STOP_NOW
                      : "\n\n  Heme stopped several times in a row, so it is waiting for half a minute.\n\n  It will then try again by itself. There is no disk to keep files on.\n" STOP_NOW);
      } else held_until = now + (now - face_at < 1000 ? 500 : 0);
    }
  }
}
