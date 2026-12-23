/* heme-init: started by Linux as the first program it is the whole system; started by a person on
   a text console it is a full-screen program there. */
#include "init.h"
#include <signal.h>
#include <sys/ioctl.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <sys/wait.h>

static const char help[] =
  "heme-init [--ledger FILE] [--start-over] [--config DIR] [--no-net] [--selftest]\n\n"
  "Heme on this machine's own screen. Start it from a text console (Ctrl+Alt+F3), as root or as\n"
  "a member of the groups video and input.\n\n"
  "  --ledger FILE  where everything is kept (~/.heme/ledger), sealed with the key in FILE.key\n"
  "  --start-over   when the ledger can't be opened: set it aside and begin a new one\n"
  "  --config DIR   where the settings files are: layout, zone, name, scale, turn, hub (~/.heme)\n"
  "  --no-net       no web and no circle\n"
  "  --machine      Heme is all this machine does: switching off in Heme switches it off (root)\n"
  "  --selftest     check that this machine computes what the others do\n";

static volatile sig_atomic_t asked; static bool machine;
static void on_signal(int s) { (void)s; asked = 1; }

static int selftest(void) {
  static kernel_t K; uint64_t h, t = now_ms();
  K.name = "selftest"; K.arena_size = 64u << 20;
  K.arena = mmap(0, K.arena_size, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
  if (K.arena == MAP_FAILED || !kernel_selftest(&K, &h)) { printf("HEME selftest trapped: %s\n", K.trap ? K.trap : "no memory"); return 1; }
  printf("HEME selftest %016llx in %llu ms\n", (unsigned long long)h, (unsigned long long)(now_ms() - t));
  return 0;
}

/* On an existing Linux: the picture runs in a child here too, so the console comes back whatever happens. */
static int guest(void) {
  int kind, code = 1; bool stopped = false; uint64_t burst_at = 0; int burst = 0;
  if (ioctl(0, 0x4B33 /* KDGKBTYPE */, &kind) < 0) { fprintf(stderr, "heme-init: this is not a text console. Press Ctrl+Alt+F3 and start it there,\nor use the terminal version, heme-linux.\n"); return 2; }
  struct sigaction a = {.sa_handler = on_signal}; sigaction(SIGTERM, &a, 0); sigaction(SIGINT, &a, 0); sigaction(SIGHUP, &a, 0);
  for (;;) {
    int status; pid_t pid;
    fflush(0); shared->beat = now_ms(); console_mode(true);
    if ((pid = fork()) == 0) _exit(ui_main());
    if (pid < 0) break;
    while (waitpid(pid, &status, WNOHANG) == 0) {
      if (asked) { kill(pid, SIGTERM); asked = 0; stopped = true; }
      if (now_ms() > shared->beat + 60000) { shared->beat = now_ms(); kill(pid, SIGKILL); }
      usleep(50000);
    }
    console_mode(false);
    code = WIFEXITED(status) ? WEXITSTATUS(status) : 128 + WTERMSIG(status);
    if (code == LEAVE_OFF) { if (machine && !stopped) execlp("poweroff", "poweroff", (char*)0); return 0; }
    if (code == LEAVE_NO_SCREEN) { fprintf(stderr, "heme-init: the screen can't be used. Is another program on it, and are you root or in the group video?\n"); break; }
    if (code == LEAVE_BROKEN) { fprintf(stderr, "heme-init: Heme can't start. Your files are untouched.\n"); break; }
    shared->failures++;
    if (now_ms() - burst_at > 30000) { burst = 0; burst_at = now_ms(); }
    if (++burst >= 5) { fprintf(stderr, "heme-init: Heme stopped several times in a row. Your files are kept.\n"); break; }
  }
  return code ? code : 1;
}

int main(int argc, char** argv) {
  const char* me = strrchr(argv[0], '/'); me = me ? me + 1 : argv[0];
  if (!strcmp(me, "modprobe")) { opt.system = true; return modprobe_main(argc, argv); }
  if (!strcmp(me, "heme-dhcp")) return dhcp_main(argc > 1 ? argv[1] : 0);
  shared = mmap(0, sizeof *shared, PROT_READ | PROT_WRITE, MAP_SHARED | MAP_ANONYMOUS, -1, 0);
  if (shared == MAP_FAILED) return 1;
  if (getpid() == 1) boot_main();
  const char* home = getenv("HOME"); if (!home || strlen(home) > 400) home = "/root";
  snprintf(opt.conf[0], sizeof opt.conf[0], "%s/.heme", home); snprintf(opt.ledger, sizeof opt.ledger, "%s/.heme/ledger", home);
  bool own = false;
  for (int i = 1; i < argc; i++) {
    if (!strcmp(argv[i], "--ledger") && i + 1 < argc && strlen(argv[i + 1]) < 560) { snprintf(opt.ledger, sizeof opt.ledger, "%s", argv[++i]); own = true; }
    else if (!strcmp(argv[i], "--config") && i + 1 < argc) snprintf(opt.conf[0], sizeof opt.conf[0], "%s", argv[++i]);
    else if (!strcmp(argv[i], "--no-net")) opt.no_net = true;
    else if (!strcmp(argv[i], "--start-over")) opt.start_over = true;
    else if (!strcmp(argv[i], "--machine")) machine = true;
    else if (!strcmp(argv[i], "--probe") && i + 1 < argc) opt.probe = argv[++i];
    else if (!strcmp(argv[i], "--selftest")) return selftest();
    else { fputs(help, stdout); return strcmp(argv[i], "--help") ? 2 : 0; }
  }
  if (!own) { char dir[600]; snprintf(dir, sizeof dir, "%s/.heme", home); mkdir(dir, 0700); }
  return guest();
}
