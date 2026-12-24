/* Linux without a C library, and what the parts of the terminal body share. */
#ifndef HEME_SYS_H
#define HEME_SYS_H
#include "kernel.h"

#if defined(__x86_64__)
enum { S_read = 0, S_write = 1, S_close = 3, S_mmap = 9, S_munmap = 11, S_sigaction = 13, S_sigprocmask = 14, S_ioctl = 16, S_socket = 41, S_connect = 42, S_setsockopt = 54, S_getsockopt = 55, S_clone = 56, S_execve = 59, S_exit = 60, S_wait4 = 61, S_kill = 62, S_fcntl = 72, S_flock = 73, S_fsync = 74, S_setsid = 112, S_setpriority = 141, S_sigtimedwait = 128, S_prctl = 157, S_clock = 228, S_openat = 257, S_signalfd = 289, S_mkdirat = 258, S_renameat = 264, S_faccessat = 269, S_ppoll = 271, S_dup3 = 292, S_pipe2 = 293, S_getrandom = 318 };
static inline long sys6(long n, long a, long b, long c, long d, long e, long f) {
  long r; register long r10 __asm__("r10") = d; register long r8 __asm__("r8") = e; register long r9 __asm__("r9") = f;
  __asm__ volatile("syscall" : "=a"(r) : "a"(n), "D"(a), "S"(b), "d"(c), "r"(r10), "r"(r8), "r"(r9) : "rcx", "r11", "memory");
  return r;
}
enum { S_unlinkat = 263, S_linkat = 265, S_readlinkat = 267, S_fchmodat = 268, S_renameat2 = 316 }; /* for updates */
#define ARCH "x86-64"
#define FILE_ARCH "x64"
#else
enum { S_fcntl = 25, S_dup3 = 24, S_ioctl = 29, S_flock = 32, S_mkdirat = 34, S_faccessat = 48, S_openat = 56, S_close = 57, S_pipe2 = 59, S_read = 63, S_write = 64, S_ppoll = 73, S_signalfd = 74, S_fsync = 82, S_exit = 93, S_clock = 113, S_kill = 129, S_sigaction = 134, S_sigprocmask = 135, S_sigtimedwait = 137, S_setpriority = 140, S_setsid = 157, S_prctl = 167, S_socket = 198, S_connect = 203, S_setsockopt = 208, S_getsockopt = 209, S_munmap = 215, S_clone = 220, S_execve = 221, S_mmap = 222, S_wait4 = 260, S_renameat = 276, S_getrandom = 278 };
enum { S_unlinkat = 35, S_linkat = 37, S_fchmodat = 53, S_readlinkat = 78, S_renameat2 = 276 }; /* for updates */
#if defined(__aarch64__)
static inline long sys6(long n, long a, long b, long c, long d, long e, long f) {
  register long x8 __asm__("x8") = n, x0 __asm__("x0") = a, x1 __asm__("x1") = b, x2 __asm__("x2") = c, x3 __asm__("x3") = d, x4 __asm__("x4") = e, x5 __asm__("x5") = f;
  __asm__ volatile("svc 0" : "+r"(x0) : "r"(x8), "r"(x1), "r"(x2), "r"(x3), "r"(x4), "r"(x5) : "memory");
  return x0;
}
#define ARCH "arm64"
#define FILE_ARCH "arm64"
#else
static inline long sys6(long n, long a, long b, long c, long d, long e, long f) {
  register long a7 __asm__("a7") = n, a0 __asm__("a0") = a, a1 __asm__("a1") = b, a2 __asm__("a2") = c, a3 __asm__("a3") = d, a4 __asm__("a4") = e, a5 __asm__("a5") = f;
  __asm__ volatile("ecall" : "+r"(a0) : "r"(a7), "r"(a1), "r"(a2), "r"(a3), "r"(a4), "r"(a5) : "memory");
  return a0;
}
#define ARCH "riscv64"
#define FILE_ARCH "riscv64"
#endif
#endif
#define SYS(n, a, b, c, d) sys6(S_##n, (long)(a), (long)(b), (long)(c), (long)(d), 0, 0)
enum { CWD = -100, O_WR = 1, O_CREAT_ = 0100, O_TRUNC_ = 01000, O_APPEND_ = 02000, O_NONBLOCK_ = 04000, O_CLOEXEC_ = 02000000 };
enum { AGAIN = -11, INTR = -4, INPROGRESS = -115 };
enum { SIGKILL_ = 9, SIGPIPE_ = 13, SIGTERM_ = 15 };

typedef struct { int fd; short want, got; } poll_t;
enum { POLL_IN = 1, POLL_OUT = 4, POLLS = 32 };

/* main.c */
extern kernel_t K;
extern char** env;
/* Passes on whether a kernel call worked. When it trapped, the kernel has been restarted and
   everything that belonged to the old one is gone, so callers in a loop must stop. */
bool ok(bool worked);
void quit(int code) __attribute__((noreturn));
uint64_t clock_ms(int id);
const char* getvar(const char* name);
bool same(const char* a, const char* b);
void on_signal(int sig, void (*what)(int));
size_t slurp(const char* path, void* to, size_t cap);
void fill_random(void* to, size_t n);
void* map(size_t n);
void log_take(void);                            /* with --log: what the kernel wrote down */
void event(const char* what, const char* more); /* one line on stderr, only with --quiet */
bool tell(const char* note);                    /* to the person, and as an event */

/* input.c: terminal bytes to keys and pointer moves. */
void input_feed(const uint8_t* b, size_t n, uint64_t now);
void input_idle(uint64_t now); /* decides that a lone Esc was the Esc key */
bool input_waits(void);        /* for that */
void input_reset(void);

/* children.c: the model, web requests, helper programs and sound, each a child process. */
extern const char* model_command;
const char* companion_thinks(const char* program);
enum { EARS, VOICE, HANDS, MIC, SPEAKER, BRING, WEB, PROGRAMS };
bool net_find(const char* command); /* false when there is no such program */
bool find_program(const char* name, char* path, size_t cap);
/* Splits a command into words, or with `kind` takes all of it as a path and adds that word. */
bool program_set(int which, const char* command, const char* kind);
bool program_known(int which);
void model_start(uint32_t len);
void net_take(uint64_t now);
void jobs_take(uint64_t now);
void sound(bool listen, bool play, uint64_t now);
int children_poll(poll_t* p);
void children_pump(uint64_t now);
void talk_pump(uint64_t now);
int children_rest(uint64_t now);    /* how long they need nobody, in ms: sound goes by time */
void children_drop(void);           /* the kernel that asked is gone */

/* link.c: the connection to the hub. */
void link_dial(uint64_t now);
int link_rest(uint64_t now); /* until the next try, or -1 */
void link_send(uint64_t now);
int link_poll(poll_t* p);
void link_pump(uint64_t now);
void link_drop(void);

/* update.c: signed updates that go back by themselves, see docs/DESIGN.md "Updates". */
enum { UPDATE_USUAL, UPDATE_NOW, UPDATE_BACK };
/* Before the ledger is opened. Returns when this program is to go on; quits when the new one ran. */
void update_first(char** argv, const char* ledger, const char* allow, int mode, const uint32_t* tio);
extern int update_trial; /* the new program's line to the old one, until it has started well */
void update_started(const char* ledger);
void update_recover(char** argv, const char* ledger);
const char* update_version(void);
#endif
