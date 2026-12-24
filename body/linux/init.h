/* The Linux body: one static program that is either the whole system (PID 1) or a full-screen
   program on a text console. Linux gives it drivers and nothing else. */
#ifndef HEME_INIT_H
#define HEME_INIT_H
#define _GNU_SOURCE
#include "kernel.h"
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/types.h>
#include <time.h>
#include <unistd.h>

#if defined(__x86_64__)
#define ARCH "x86-64"
#elif defined(__aarch64__)
#define ARCH "arm64"
#else
#define ARCH "riscv64"
#endif

/* common.c */
typedef struct {
  bool system;              /* PID 1: this is the whole machine */
  bool no_net;
  bool start_over;          /* a ledger that can't be opened is set aside, on an existing Linux */
  char ledger[600];
  char conf[3][600];        /* folders that may hold the settings files, best first */
  const char* probe;        /* a check of the link and the web, for tests and for finding faults */
} options_t;
extern options_t opt;
#define RUN "/run/heme"
void say(const char* format, ...) __attribute__((format(printf, 1, 2)));
uint64_t now_ms(void);      /* only goes up */
uint64_t unix_ms(void);
int64_t zone_minutes(void);
bool read_text(const char* path, char* out, size_t size); /* cut at size - 1; false when it can't be read */
bool write_text(const char* path, const char* text);
bool setting(const char* name, char* out, size_t size);   /* first line of a settings file, trimmed */
bool setting_file(const char* name, char* out, size_t size);
bool boot_option(const char* name, char* out, size_t size); /* NAME or NAME=VALUE on the kernel's command line */
bool has_address(void);
bool clock_right(void);     /* false on a machine without a clock until the network has told the time */
#ifndef BUILT
#define BUILT 1797984000    /* 23 December 2026, moved on with a release: an earlier clock is a wrong one */
#endif
/* Starts a program in a session of its own, without a shell. A pipe end that is not wanted is null. */
pid_t start(const char* const* argv, int* out, int* err, bool humble);
int uevents(void);          /* a socket that hears about devices coming and going */
void console_mode(bool graphics);

/* screen.c */
typedef struct { bool open; uint32_t w, h, mm_w, mm_h; } screen_t; /* as the person sees it, after turning */
extern screen_t screen;
extern char screen_why[160];
bool screen_find(void);     /* true when the screen is another one than before, or has another size */
void screen_close(void);
void screen_show(const uint32_t* picture, int x0, int y0, int x1, int y1);
void screen_cursor(const uint32_t* picture, int x, int y, int scale, bool shown);
void screen_from_panel(double x, double y, int* lx, int* ly); /* 0..1 on the panel to pixels as seen */

/* input.c */
void input_open(void);
void input_scan(void);      /* looks for new devices */
int input_poll(struct pollfd* p, int room);
bool input_read(const struct pollfd* p, int n);  /* true when anything was used */
/* What input.c calls. Positions are pixels as the person sees them. */
void on_key(uint32_t code, uint32_t mods);
void on_power(void);
void on_finger(int kind, int x, int y);          /* touchscreen: 0 down, 1 move, 2 up */
void on_mouse_move(double dx, double dy);        /* in pixels */
void on_mouse_at(int x, int y);
void on_mouse_button(bool down);
void on_mouse_menu(void); /* the right button */
void on_machine_key(const char* what); /* a key for the computer itself: brighter, darker, louder, quieter, mute, sleep (also the lid closing) */

/* board.c: the keyboard on the screen */
void board_layout(int w, int h, int cell);       /* the picture's size and the height of a cell */
int board_height(void);
void board_draw(uint32_t* picture, uint32_t ground);
bool board_finger(int kind, int x, int y, uint64_t now); /* true when it has to be drawn again */
bool board_tick(uint64_t now);
bool board_held(void);
void on_board_key(uint32_t code, uint32_t mods);
void on_board_hide(void);
void draw_text(uint32_t* picture, int stride, int x, int y, const char* text, uint32_t color, uint32_t ground, int scale);

/* link.c */
void link_to(const char* target);                /* "host:port", or "" for none */
bool link_room(void);
void link_send(const void* frame, uint32_t len);
int link_poll(struct pollfd* p);
void link_run(uint64_t now);
void on_link(bool up);
void on_frame(const uint8_t* frame, uint32_t len);

/* web.c */
bool web_ready(void);                            /* room for one more request */
void web_ask(uint32_t id, const char* url, uint32_t len, uint64_t now);
int web_poll(struct pollfd* p, int room);
void web_run(uint64_t now);
void on_answer(uint32_t id, uint32_t status, const char* body, uint32_t len);

/* modules.c */
void modules_main(int events) __attribute__((noreturn));
int modprobe_main(int argc, char** argv);

/* boot.c */
void boot_main(void) __attribute__((noreturn));
int dhcp_main(const char* event);

/* ui.c */
/* The key of a password-sealed ledger stays here, so that a restarted program doesn't ask again. */
/* `asking`: a person is being asked something, which may take long; PID 1 waits for a new version meanwhile. */
typedef struct { volatile uint64_t beat; volatile uint32_t failures; volatile uint8_t key_how, salt[16], key[32], asking, guessed; } shared_t; /* guessed: the clock was set to the least it can be */
extern shared_t* shared;
enum { LEAVE_OFF = 0, LEAVE_BROKEN = 20, LEAVE_NO_SCREEN = 21, LEAVE_NEW = 22 /* a new version is loaded: start it (kexec) */ };
int ui_main(void);
bool ui_ask(const char* words);  /* Enter is yes, Esc no */
bool ui_leaving(void); /* switched off while it was asked: that was no answer */
void ui_words(const char* text); /* a few lines on the screen, before the kernel runs */
bool ui_online(void);

/* wifi.c: the network of a computer that is only Heme, see core/machine.blood */
void wifi_fresh(void);                           /* the kernel has started: it is told everything again */
int wifi_poll(struct pollfd* p);
void wifi_run(uint64_t now, bool online);
void wifi_order(char* text, uint64_t now);       /* an order of the kernel; a password may be in it */
void on_machine(const char* text);               /* what the kernel is told */
bool on_hash(const void* data, size_t len, uint8_t out[32]); /* SHA-256, by the kernel */
/* power.c: the light of the screen and sleep, for the same computer */
void power_fresh(void);
void power_run(uint64_t now);
bool power_order(const char* text);              /* true when the order was for this */
bool power_sleeps(void);

/* stick.c: a USB stick as a shelf, for the same computer */
void stick_fresh(void);
void stick_run(uint64_t now);
bool stick_order(const char* text);              /* true when the order was for this */
/* install.c: Heme onto a disk of this computer, from the stick it runs from; the choices are in pick.c */
void install_fresh(void);
void install_run(void);
bool install_order(const char* text, bool by_hand); /* by_hand: a key, click or touch of this machine came just now */
bool disk_of(const char* part, char* out, size_t size); /* the disk a part of it belongs to: sda for sda1 */
/* sound.c: playing and hearing, for the same computer */
void sound_fresh(void);
void sound_rescan(void);                         /* a sound device came or went */
uint32_t sound_powers(void);                     /* 64 a speaker, 32 a microphone */
bool sound_order(const char* text);              /* "volume N", "mute 0|1" */
bool sound_hungry(void);                         /* the card has room for more */
void sound_feed(const uint8_t* pcm, uint32_t len); /* 16-bit mono at 24,000 a second */
void sound_run(uint64_t now, bool playing, bool listening, void (*hear)(const uint8_t* pcm, uint32_t len));
int sound_poll(struct pollfd* p);
/* ui.c: small files of Heme's own beside the ledger, read by nobody else and sealed as the ledger is */
size_t kept_read(const char* name, char* out, size_t cap); /* its length, with a 0 after it; 0 when there is none */
bool kept_write(const char* name, const char* text);

/* update.c: signed updates of the installed image, see docs/DESIGN.md "Updates" */
extern const char* update_note;  /* to tell the person once the kernel runs */
void update_before(kernel_t* k); /* may not return: the new version starts */
void update_started(void);       /* the first good save of a new version on trial */
bool update_on_trial(void);
const char* update_look(kernel_t* k, bool online);
#endif
