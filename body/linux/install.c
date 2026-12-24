/* Installing Heme from the stick it runs from onto a disk of this computer, a PC only. The choices are in
   pick.c; here the disks are read and one is written. The kernel shows the disks and asks the person twice;
   this side checks everything again, and takes an order to write only right after a key, click or touch of
   this machine's own.

   The order of writing is what makes a cut of power harmless: the old tables at both ends of the disk are wiped
   first, then both file systems are written and checked through loop devices, without any table, and the
   table that makes the disk start is written last. Until then the disk holds nothing a computer starts from,
   and it can be installed again like any disk that holds something Heme doesn't know. The stick is only read. */
#include "init.h"
#include "pick.h"
#include <dirent.h>
#include <linux/fs.h>
#include <linux/loop.h>
#include <signal.h>
#include <sys/ioctl.h>
#include <sys/mount.h>
#include <sys/prctl.h>
#include <sys/random.h>
#include <sys/stat.h>
#include <sys/wait.h>

#define TO RUN "/install-to"
#define MOST_DISKS 24
#define MOST_FILES 4096

static pid_t helper; static int pipe_in = -1; static bool fresh = true;
static char last[64], step[24]; /* what the helper said last, to tell a kernel that started again */
static uint64_t ended; /* when it ended: for a while after, a kernel that started again is told how */

static bool able(void) {
  char kind[32] = ""; read_text("/etc/heme-kind", kind, sizeof kind); kind[strcspn(kind, "\n")] = 0;
  return opt.system && !strcmp(kind, "pc") && access("/boot/heme/vmlinuz", R_OK) == 0;
}

/* The disk a part belongs to, by the names Linux gives: sda for sda1, nvme0n1 for nvme0n1p2. */
bool disk_of(const char* part, char* out, size_t size) {
  char path[300], real[600];
  snprintf(path, sizeof path, "/sys/class/block/%s", part);
  ssize_t r = readlink(path, real, sizeof real - 1); if (r <= 0) return false;
  real[r] = 0;
  snprintf(path, sizeof path, "/sys/class/block/%s/partition", part);
  if (access(path, F_OK) != 0) { snprintf(out, size, "%s", part); return true; }
  char* slash = strrchr(real, '/'); if (!slash) return false;
  *slash = 0; slash = strrchr(real, '/'); if (!slash) return false;
  snprintf(out, size, "%s", slash + 1);
  return true;
}

/* Which disks hold what is mounted: the one Heme runs from (its /boot and /data), and others in use. */
static void mounted(char self[4][32], int* selves, char busy[8][32], int* busies) {
  static char text[16384]; *selves = *busies = 0;
  if (!read_text("/proc/mounts", text, sizeof text)) return;
  for (char* l = text; l && *l; l = strchr(l, '\n'), l = l ? l + 1 : 0) {
    char dev[200], at[300];
    if (sscanf(l, "%199s %299s", dev, at) != 2 || strncmp(dev, "/dev/", 5)) continue;
    char disk[32]; const char* name = dev + 5;
    if (!strncmp(name, "loop", 4)) {
      /* A loop device on a file: the file's own disk counts (the extra drivers live on /boot). */
      continue;
    }
    if (!disk_of(name, disk, sizeof disk)) continue;
    if ((!strcmp(at, "/boot") || !strcmp(at, "/data")) && *selves < 4) snprintf(self[(*selves)++], 32, "%s", disk);
    else if (*busies < 8) snprintf(busy[(*busies)++], 32, "%s", disk);
  }
}

static void sys_text(const char* name, const char* what, char* out, size_t size) {
  char path[300], raw[256]; snprintf(path, sizeof path, "/sys/block/%s/%s", name, what);
  out[0] = 0; if (read_text(path, raw, sizeof raw)) pick_clean(raw, out, size);
}
static uint64_t sys_number(const char* name, const char* what) {
  char path[300], raw[64]; snprintf(path, sizeof path, "/sys/block/%s/%s", name, what);
  return read_text(path, raw, sizeof raw) ? strtoull(raw, 0, 10) : 0;
}

/* Whether there is really nothing on a disk that has no parts: btrfs, XFS, LVM, a disk out of a RAID or an encrypted
   one can all lie on a whole disk without a table, and "empty" is the one word that lets a person give a disk away with
   a single yes. So the start and the end are read, where such things keep their marks, and 64 places between. A table
   without any part is no content; the places after it still count. */
static bool blank(int fd, uint64_t bytes, bool table) {
  static uint8_t b[1 << 16]; const uint64_t mib = PICK_MIB, most = sizeof b;
  for (uint64_t at = table ? mib : 0; at < 2 * mib && at + most <= bytes; at += most) if (pread(fd, b, most, (off_t)at) != (ssize_t)most || !pick_blank(b, most)) return false;
  /* The copy of a GPT is in the last 33 sectors: of a disk with a table that much may be written. */
  uint64_t end = bytes > 2 * mib ? bytes - mib : bytes;
  for (uint64_t at = end; at + most <= bytes; at += most) if (pread(fd, b, most, (off_t)at) != (ssize_t)most || (!pick_blank(b, most) && !(table && at + 3 * most > bytes))) return false;
  for (uint64_t i = 1; i <= 64; i++) {
    uint64_t at = i == 1 ? 64 * mib : bytes / 65 * i; at -= at % 4096;
    if (at + 4096 > bytes) continue;
    if (pread(fd, b, 4096, (off_t)at) != 4096 || !pick_blank(b, 4096)) return false;
  }
  return true;
}

/* Everything that is known of one disk, read without changing anything. */
static void look_at(const char* name, disk_t* d, char self[4][32], int selves, char busy[8][32], int busies) {
  char path[300], real[600];
  *d = (disk_t){0}; snprintf(d->name, sizeof d->name, "%s", name);
  d->bytes = sys_number(name, "size") * 512; /* always counted in 512, whatever the disk's sectors */
  d->sector = (uint32_t)sys_number(name, "queue/logical_block_size");
  d->readonly = sys_number(name, "ro") != 0; d->removable = sys_number(name, "removable") != 0;
  snprintf(path, sizeof path, "/sys/block/%s", name);
  ssize_t r = readlink(path, real, sizeof real - 1); real[r > 0 ? r : 0] = 0; d->usb = strstr(real, "/usb") != 0;
  sys_text(name, "device/vendor", d->maker, sizeof d->maker);
  sys_text(name, "device/model", d->model, sizeof d->model);
  if (!d->model[0]) sys_text(name, "device/name", d->model, sizeof d->model); /* a memory card */
  sys_text(name, "device/serial", d->serial, sizeof d->serial);
  if (!d->serial[0]) sys_text(name, "device/wwid", d->serial, sizeof d->serial);
  if (!d->serial[0]) sys_text(name, "device/cid", d->serial, sizeof d->serial);
  /* What every SATA disk says, or a number for the maker of a virtual one: nobody knows a disk by that. */
  if (!strcmp(d->maker, "ATA") || !strncmp(d->maker, "0x", 2)) d->maker[0] = 0;
  for (int i = 0; i < selves; i++) d->self |= !strcmp(self[i], name);
  for (int i = 0; i < busies; i++) d->busy |= !strcmp(busy[i], name);
  /* What is on it. A disk that can't be read at all is as good as gone. */
  static uint8_t head[PICK_HEAD]; uint8_t first[8192];
  snprintf(path, sizeof path, "/dev/%s", name);
  int fd = open(path, O_RDONLY | O_CLOEXEC | O_NONBLOCK);
  size_t want = d->bytes < sizeof head ? (size_t)d->bytes : sizeof head;
  if (fd < 0 || !want || pread(fd, head, want, 0) != (ssize_t)want) { d->gone = true; if (fd >= 0) close(fd); return; }
  part_t parts[PICK_PARTS]; uint32_t sector = d->sector ? d->sector : 512;
  int n = pick_table(head, want, sector, d->bytes / sector, parts, PICK_PARTS);
  for (int i = 0; i < n; i++) {
    uint64_t at = parts[i].first * sector;
    parts[i].fs = at && at + sizeof first <= d->bytes && pread(fd, first, sizeof first, (off_t)at) == (ssize_t)sizeof first ? pick_fs(first, sizeof first) : FS_NONE;
  }
  d->parts = n < 0 ? 0 : n;
  d->what = pick_what(n, parts, pick_at_start(head, want), pick_fs(head, want));
  if (d->what == WHAT_EMPTY && !blank(fd, d->bytes, n == 0)) d->what = WHAT_UNKNOWN;
  close(fd);
}

static bool listed(const char* name) {
  static const char* const never[] = {"loop", "ram", "zram", "sr", "fd", "dm-", "md", "nbd", "mtdblock", 0};
  for (int i = 0; never[i]; i++) if (!strncmp(name, never[i], strlen(never[i]))) return false;
  if (strstr(name, "boot") || strstr(name, "rpmb")) return false; /* the hidden parts of a memory chip */
  char path[300]; snprintf(path, sizeof path, "/sys/block/%s/device", name);
  return strlen(name) < 31 && access(path, F_OK) == 0;
}

static int disks(disk_t* out, int most) {
  char self[4][32], busy[8][32]; int selves, busies, n = 0;
  mounted(self, &selves, busy, &busies);
  DIR* dir = opendir("/sys/block"); struct dirent* e;
  if (!dir) return 0;
  while (n < most && (e = readdir(dir))) if (e->d_name[0] != '.' && listed(e->d_name)) look_at(e->d_name, &out[n++], self, selves, busy, busies);
  closedir(dir);
  return n;
}

static const char* const WHAT[] = {"empty", "files", "heme", "linux", "mac", "windows", "unknown"};

static void tell_list(void) {
  static disk_t d[MOST_DISKS]; static char text[MOST_DISKS * 300 + 32]; size_t at = 0;
  int n = disks(d, MOST_DISKS);
  at += (size_t)snprintf(text + at, sizeof text - at, "install list\n");
  for (int i = 0; i < n; i++) {
    char token[80], flags[8] = "", maker[70], model[70]; int f = 0;
    if (d[i].self) flags[f++] = 's';
    if (d[i].busy) flags[f++] = 'b';
    if (d[i].readonly) flags[f++] = 'r';
    if (d[i].usb) flags[f++] = 'u';
    if (d[i].removable) flags[f++] = 'm';
    if (d[i].gone) flags[f++] = 'g';
    if (!f) flags[f++] = '-';
    flags[f] = 0;
    pick_token(&d[i], token); pick_hex(d[i].maker, maker, sizeof maker); pick_hex(d[i].model, model, sizeof model);
    at += (size_t)snprintf(text + at, sizeof text - at, "d %s %llu %u %s %s %d %s %s\n", token, (unsigned long long)d[i].bytes, d[i].sector, flags, WHAT[d[i].what], pick_judge(&d[i]), maker, model);
    say("HEME install: disk %s, %llu MB, sectors of %u, %s, %s%s%s, judged %d", d[i].name, (unsigned long long)(d[i].bytes / 1000000), d[i].sector, flags, WHAT[d[i].what], d[i].model[0] ? ", " : "", d[i].model, pick_judge(&d[i]));
  }
  on_machine(text);
}

/* The helper, in a process of its own so that the picture goes on. It says how it goes in lines on a pipe. */

static int out = -1;
static void tell(const char* line) { char l[80]; int n = snprintf(l, sizeof l, "%s\n", line); (void)!write(out, l, (size_t)n); say("HEME install: %s", line); }
static int finish(pid_t p) { int status; if (p <= 0) return -1; while (waitpid(p, &status, 0) < 0 && errno == EINTR) {} return WIFEXITED(status) ? WEXITSTATUS(status) : -1; }
static int run(const char* const* argv) { return finish(start(argv, 0, 0, false)); }
static uint64_t fnv(uint64_t h, const uint8_t* b, size_t n) { for (size_t i = 0; i < n; i++) { h ^= b[i]; h *= 1099511628211ull; } return h; }

typedef struct { char path[300]; uint64_t size, hash; } file_t;
typedef struct { file_t f[MOST_FILES]; int n; } kept_t;
static kept_t boot_files, data_files;
static char why[200]; /* what went wrong, for the log */

static const char* failed_how(int e) { return e == ENODEV || e == ENXIO || e == ENOMEDIUM ? "gone" : e == ENOSPC ? "room" : "write"; }

/* Copies one file and remembers what was written, to be checked against what is read back later. */
static const char* copy_file(const char* from, const char* to, const char* rel, kept_t* k, const char* mark) {
  static uint8_t buf[1 << 16]; static char conf[16384], changed[17000];
  int a = open(from, O_RDONLY | O_CLOEXEC | O_NOFOLLOW); if (a < 0) { snprintf(why, sizeof why, "%s: %s", from, strerror(errno)); return "files"; }
  int b = open(to, O_WRONLY | O_CREAT | O_TRUNC | O_CLOEXEC | O_NOFOLLOW, 0600);
  if (b < 0) { int e = errno; close(a); snprintf(why, sizeof why, "%s: %s", to, strerror(e)); return failed_how(e); }
  uint64_t h = 14695981039346656037ull, size = 0; ssize_t n; const char* bad = 0;
  if (mark && !strcmp(rel, "limine.conf")) {
    /* The bootloader's settings name this disk, so that the system on it uses its own parts, not the stick's. */
    n = read(a, conf, sizeof conf - 1);
    if (n < 0 || n >= (ssize_t)sizeof conf - 1) bad = "files";
    else { conf[n] = 0; if (!pick_conf(conf, mark, changed, sizeof changed)) bad = "files"; else { size = strlen(changed); h = fnv(h, (uint8_t*)changed, size); if (write(b, changed, size) != (ssize_t)size) bad = failed_how(errno); } }
  } else
    while (!bad && (n = read(a, buf, sizeof buf)) != 0) {
      if (n < 0) { bad = "files"; break; }
      if (write(b, buf, (size_t)n) != n) { bad = failed_how(errno); break; }
      h = fnv(h, buf, (size_t)n); size += (uint64_t)n;
    }
  if (!bad && fsync(b) != 0) bad = failed_how(errno);
  if (bad) snprintf(why, sizeof why, "%s: %s", to, strerror(errno));
  close(a); if (close(b) != 0 && !bad) bad = failed_how(errno);
  if (!bad && k->n < MOST_FILES) { file_t* f = &k->f[k->n++]; snprintf(f->path, sizeof f->path, "%s", rel); f->size = size; f->hash = h; }
  else if (!bad) { snprintf(why, sizeof why, "too many files"); bad = "files"; }
  return bad;
}

/* Files and folders below `from`, and nothing else: no links, no devices. What only lives for a moment is left. */
static const char* copy_tree(const char* from, const char* to, const char* rel, kept_t* k, const char* mark) {
  DIR* d = opendir(from); struct dirent* e; const char* bad = 0;
  if (!d) { snprintf(why, sizeof why, "%s: %s", from, strerror(errno)); return "files"; }
  while (!bad && (e = readdir(d))) {
    static const char* const skip[] = {".", "..", "lost+found", "ledger.new", "ledger.before-update", "update.trial", "update.offer", 0};
    bool left = false; for (int i = 0; skip[i]; i++) left |= !strcmp(e->d_name, skip[i]);
    size_t len = strlen(e->d_name);
    if (left || (len > 5 && !strcmp(e->d_name + len - 5, ".part"))) continue;
    char a[600], b[600], r[600]; struct stat st;
    snprintf(a, sizeof a, "%s/%s", from, e->d_name); snprintf(b, sizeof b, "%s/%s", to, e->d_name); snprintf(r, sizeof r, "%s%s%s", rel, *rel ? "/" : "", e->d_name);
    if (lstat(a, &st) != 0) continue;
    if (S_ISDIR(st.st_mode)) { if (mkdir(b, 0700) != 0 && errno != EEXIST) { snprintf(why, sizeof why, "%s: %s", b, strerror(errno)); bad = failed_how(errno); } else bad = copy_tree(a, b, r, k, mark); }
    else if (S_ISREG(st.st_mode)) bad = copy_file(a, b, r, k, mark);
  }
  closedir(d);
  return bad;
}

/* Reads back everything that was written and compares it with what was meant. */
static bool check_tree(const char* root, const kept_t* k) {
  static uint8_t buf[1 << 16];
  for (int i = 0; i < k->n; i++) {
    char p[700]; snprintf(p, sizeof p, "%s/%s", root, k->f[i].path);
    int fd = open(p, O_RDONLY | O_CLOEXEC | O_NOFOLLOW); uint64_t h = 14695981039346656037ull, size = 0; ssize_t n;
    if (fd < 0) { snprintf(why, sizeof why, "%s is missing", k->f[i].path); return false; }
    while ((n = read(fd, buf, sizeof buf)) > 0) { h = fnv(h, buf, (size_t)n); size += (uint64_t)n; }
    close(fd);
    if (n < 0 || size != k->f[i].size || h != k->f[i].hash) { snprintf(why, sizeof why, "%s is not what was written", k->f[i].path); return false; }
  }
  return true;
}

/* A loop device on one part of the disk, in the disk's own sector size, so that nothing needs a table yet. */
static int loop_on(int disk, uint64_t at, uint64_t size, uint32_t sector, char* path, size_t room) {
  int control = open("/dev/loop-control", O_RDWR | O_CLOEXEC); int n = control < 0 ? -1 : ioctl(control, LOOP_CTL_GET_FREE);
  if (control >= 0) close(control);
  if (n < 0) return -1;
  snprintf(path, room, "/dev/loop%d", n);
  int l = open(path, O_RDWR | O_CLOEXEC); if (l < 0) return -1;
  struct loop_config c = {.fd = (uint32_t)disk, .block_size = sector, .info = {.lo_offset = at, .lo_sizelimit = size}};
  if (ioctl(l, LOOP_CONFIGURE, &c) != 0) { close(l); return -1; }
  return l;
}
static void loop_off(int* l) { if (*l >= 0) { ioctl(*l, BLKFLSBUF, 0); ioctl(*l, LOOP_CLR_FD, 0); close(*l); } *l = -1; }
static void forget_cache(int fd) { ioctl(fd, BLKFLSBUF, 0); sync(); write_text("/proc/sys/vm/drop_caches", "3"); }

static bool zero(int fd, uint64_t at, uint64_t n) {
  static uint8_t none[1 << 16];
  for (uint64_t done = 0; done < n;) { size_t k = n - done < sizeof none ? (size_t)(n - done) : sizeof none; if (pwrite(fd, none, k, (off_t)(at + done)) != (ssize_t)k) return false; done += k; }
  return fdatasync(fd) == 0;
}

static const char* write_disk(const disk_t* want) {
  char dev[300], mark[9], boot_loop[40], data_loop[40]; uint8_t raw[4]; layout_t l; int bl = -1, dl = -1; const char* bad = 0; bool on = false;
  snprintf(dev, sizeof dev, "/dev/%s", want->name);
  tell("step 1");
  /* Nobody else may have it open: no mount, no part in use. */
  int fd = open(dev, O_RDWR | O_EXCL | O_CLOEXEC);
  if (fd < 0) { snprintf(why, sizeof why, "%s: %s", dev, strerror(errno)); return errno == EBUSY ? "busy" : failed_how(errno); }
  int ro = 0, sector = 0; uint64_t bytes = 0;
  if (ioctl(fd, BLKROGET, &ro) != 0 || ro || ioctl(fd, BLKSSZGET, &sector) != 0 || ioctl(fd, BLKGETSIZE64, &bytes) != 0 || (uint32_t)sector != want->sector || bytes != want->bytes || !pick_layout(bytes, (uint32_t)sector, &l)) {
    snprintf(why, sizeof why, "the disk is not as it was: read-only %d, sectors %d, %llu bytes", ro, sector, (unsigned long long)bytes); close(fd); return "changed";
  }
  do { if (getrandom(raw, 4, 0) != 4) { close(fd); return "write"; } } while (!memcmp(raw, "\0\0\0\0", 4) || !memcmp(raw, "HEME", 4));
  snprintf(mark, sizeof mark, "%02x%02x%02x%02x", raw[0], raw[1], raw[2], raw[3]);
  /* From here on the old things are gone, and the disk counts as empty until its table is written at the end. */
  if (!zero(fd, 0, PICK_MIB) || !zero(fd, bytes - PICK_MIB, PICK_MIB)) { snprintf(why, sizeof why, "wiping: %s", strerror(errno)); bad = failed_how(errno); goto end; }
  ioctl(fd, BLKRRPART, 0);

  tell("step 2");
  if ((bl = loop_on(fd, l.boot_at * (uint64_t)sector, l.boot_len * (uint64_t)sector, (uint32_t)sector, boot_loop, sizeof boot_loop)) < 0) { snprintf(why, sizeof why, "loop: %s", strerror(errno)); bad = "write"; goto end; }
  char s[16]; snprintf(s, sizeof s, "%d", sector);
  { const char* const argv[] = {"mkfs.fat", "-F", "32", "-n", "HEME-BOOT", "-S", s, "-I", boot_loop, 0}; if (run(argv) != 0) { snprintf(why, sizeof why, "mkfs.fat failed"); bad = "write"; goto end; } }
  mkdir(TO, 0700);
  if (mount(boot_loop, TO, "vfat", MS_NOSUID | MS_NODEV | MS_NOEXEC, "umask=077,utf8") != 0) { snprintf(why, sizeof why, "mount boot: %s", strerror(errno)); bad = "write"; goto end; }
  on = true; boot_files.n = 0;
  if ((bad = copy_tree("/boot", TO, "", &boot_files, mark))) goto end;
  sync(); on = umount2(TO, 0) != 0; if (on) { snprintf(why, sizeof why, "umount boot: %s", strerror(errno)); bad = "write"; goto end; }

  tell("step 3");
  if ((dl = loop_on(fd, l.data_at * (uint64_t)sector, l.data_len * (uint64_t)sector, (uint32_t)sector, data_loop, sizeof data_loop)) < 0) { snprintf(why, sizeof why, "loop: %s", strerror(errno)); bad = "write"; goto end; }
  { const char* const argv[] = {"mke2fs", "-q", "-F", "-t", "ext4", "-L", "HEME-DATA", "-m", "0", "-E", "root_owner=0:0,lazy_itable_init=1,lazy_journal_init=1", data_loop, 0};
    if (run(argv) != 0) { snprintf(why, sizeof why, "mke2fs failed"); bad = "write"; goto end; } }
  if (mount(data_loop, TO, "ext4", MS_NOSUID | MS_NODEV | MS_NOEXEC, "") != 0) { snprintf(why, sizeof why, "mount data: %s", strerror(errno)); bad = "write"; goto end; }
  on = true; data_files.n = 0;
  /* What the person made, their settings and the networks they chose, as they are now. A sealed ledger stays sealed. */
  if (access("/data", F_OK) == 0 && (bad = copy_tree("/data", TO, "", &data_files, 0))) goto end;
  sync(); on = umount2(TO, 0) != 0; if (on) { snprintf(why, sizeof why, "umount data: %s", strerror(errno)); bad = "write"; goto end; }

  tell("step 4");
  forget_cache(bl); forget_cache(dl);
  if (mount(boot_loop, TO, "vfat", MS_RDONLY | MS_NOSUID | MS_NODEV | MS_NOEXEC, "umask=077,utf8") != 0) { bad = "check"; goto end; }
  on = true; if (!check_tree(TO, &boot_files)) { bad = "check"; goto end; }
  on = umount2(TO, 0) != 0;
  { const char* const argv[] = {"e2fsck", "-f", "-n", data_loop, 0}; if (run(argv) != 0) { snprintf(why, sizeof why, "e2fsck found faults"); bad = "check"; goto end; } }
  if (mount(data_loop, TO, "ext4", MS_RDONLY | MS_NOSUID | MS_NODEV | MS_NOEXEC, "") != 0) { bad = "check"; goto end; }
  on = true; if (!check_tree(TO, &data_files)) { bad = "check"; goto end; }
  on = umount2(TO, 0) != 0;
  loop_off(&bl); loop_off(&dl);

  tell("step 5");
  { /* The table, last of all. It is a whole sector even where sectors are 4K. */
    static uint8_t s0[4096]; memset(s0, 0, sizeof s0); pick_mbr(s0, &l, raw);
    if (pwrite(fd, s0, (size_t)sector, 0) != sector || fdatasync(fd) != 0) { snprintf(why, sizeof why, "table: %s", strerror(errno)); bad = failed_how(errno); goto end; }
    /* The old BIOS reads only 512-byte sectors; such a disk starts by UEFI alone. */
    if (sector == 512) { const char* const argv[] = {"limine", "bios-install", "--quiet", dev, 0}; if (run(argv) != 0) { snprintf(why, sizeof why, "limine bios-install failed"); bad = "start"; goto end; } }
    forget_cache(fd);
    memset(s0, 0, sizeof s0);
    if (pread(fd, s0, (size_t)sector, 0) != sector || !pick_mbr_is(s0, &l, raw) || (sector == 512 && !s0[0])) { snprintf(why, sizeof why, "the table reads back wrong"); bad = "check"; goto end; }
    ioctl(fd, BLKRRPART, 0); /* its parts appear, by their names */
  }
end:
  if (on) umount2(TO, MNT_DETACH);
  loop_off(&bl); loop_off(&dl);
  close(fd);
  return bad;
}

static void helper_main(const disk_t* d) {
  prctl(PR_SET_PDEATHSIG, SIGKILL); /* a program that ends takes this with it: as harmless as a cut of power */
  signal(SIGTERM, SIG_DFL); signal(SIGPIPE, SIG_IGN);
  why[0] = 0;
  const char* bad = write_disk(d);
  if (bad) { say("HEME install: failed on %s: %s", d->name, why); char l[40]; snprintf(l, sizeof l, "failed %s", bad); tell(l); _exit(1); }
  say("HEME install: done on %s", d->name); tell("done");
  _exit(0);
}

void install_fresh(void) { fresh = true; }

bool install_order(const char* text, bool by_hand) {
  if (strncmp(text, "install ", 8)) return false;
  if (!able()) { on_machine("install able 0\n"); return true; }
  if (!strcmp(text, "install look")) { if (!helper) tell_list(); return true; }
  if (strncmp(text, "install go ", 11) || helper) return true;
  /* Only right after a key, a click or a touch at this computer. No voice, model or other device gets here,
     and the kernel is asked of that too; this holds even if it were wrong. */
  if (!by_hand) { say("HEME install: refused, nobody pressed anything here"); on_machine("install failed hand\n"); return true; }
  static disk_t d[MOST_DISKS]; int n = disks(d, MOST_DISKS), found = -1;
  for (int i = 0; i < n; i++) { char token[80]; pick_token(&d[i], token); if (!strcmp(token, text + 11)) found = i; }
  if (found < 0 || pick_judge(&d[found]) != PICK_FITS) { say("HEME install: refused, the disk is gone or doesn't fit"); on_machine(found < 0 ? "install failed gone\n" : "install failed changed\n"); return true; }
  int p[2]; if (pipe2(p, O_CLOEXEC) != 0) return true;
  pid_t pid = fork();
  if (pid == 0) { close(p[0]); out = p[1]; helper_main(&d[found]); }
  close(p[1]);
  if (pid < 0) { close(p[0]); on_machine("install failed write\n"); return true; }
  helper = pid; pipe_in = p[0]; fcntl(pipe_in, F_SETFL, O_NONBLOCK);
  snprintf(last, sizeof last, "install step 1\n"); snprintf(step, sizeof step, "%s", last);
  say("HEME install: writing %s", d[found].name);
  return true;
}

void install_run(void) {
  if (!opt.system) return;
  if (fresh) {
    fresh = false; char t[160]; bool lately = ended && now_ms() - ended < 120000;
    snprintf(t, sizeof t, "install able %d\n%s%s", able(), helper || lately ? step : "", !helper && lately ? last : "");
    on_machine(t);
  }
  if (pipe_in < 0) return;
  char buf[256]; ssize_t n;
  while ((n = read(pipe_in, buf, sizeof buf - 1)) > 0) {
    buf[n] = 0;
    for (char* l = strtok(buf, "\n"); l; l = strtok(0, "\n")) { snprintf(last, sizeof last, "install %.40s\n", l); if (!strncmp(l, "step ", 5)) snprintf(step, sizeof step, "%s", last); on_machine(last); }
  }
  if (n == 0 || waitpid(helper, 0, WNOHANG) == helper) {
    /* A helper that ended without a word was killed: its disk is as after a cut of power. */
    if (n == 0 && strncmp(last, "install done", 12) && strncmp(last, "install failed", 14)) { snprintf(last, sizeof last, "install failed write\n"); on_machine(last); }
    if (helper) waitpid(helper, 0, 0);
    helper = 0; close(pipe_in); pipe_in = -1; ended = now_ms();
  }
}
