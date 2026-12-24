/* What the parts of the Windows body share. The main thread owns the kernel. Everything that has to
   wait happens on other threads, and what they learn comes back through `post`. */
#ifndef HEME_WIN_H
#define HEME_WIN_H
#define WIN32_LEAN_AND_MEAN
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include "kernel.h"

typedef enum { I_NET = 1, I_UP, I_DOWN, I_FRAME, I_MODEL, I_JOB, I_HEAR, I_NOTE } what_t;
typedef struct item { struct item* next; what_t what; uint32_t age, id, status, len; uint8_t data[]; } item_t;

/* main.c */
extern kernel_t K;
extern uint32_t age;                 /* goes up when the kernel restarts: older answers are not for the new one */
extern HANDLE wake;                  /* set when there is something for the main thread */
/* Passes on whether a kernel call worked. When it trapped, the kernel has been restarted and
   everything that belonged to the old one is gone, so callers in a loop must stop. */
bool ok(bool worked);
void post(what_t what, uint32_t its_age, uint32_t id, uint32_t status, const void* data, size_t len);
size_t posted(void);                 /* bytes that wait for the main thread */
void beat(void);                     /* one round: what arrived, one tick, one picture */
void soon(void);                     /* the next round should not wait */
void quit(int code) __attribute__((noreturn));
void save_now(void);
void explain(const wchar_t* text);   /* a message box, or stderr when somebody reads that */
bool agree(const wchar_t* text);     /* asks the person; No is the answer Enter gives */
extern bool quiet;                   /* started for the tray, without a window */
void links_ask(void);                /* offers to open heme:// invitations with this program, or to stop that */
bool links_on(void);
void invited(const wchar_t* link, bool by_browser);
void join_ask(void);

/* rt.c: what a C library would give. */
void* take(size_t n);                /* zeroed; ends the program when there is no memory */
void drop(void* p);
size_t wlen(const wchar_t* s);
wchar_t* wput(wchar_t* to, const wchar_t* s);          /* no check: the caller knows it fits */
bool wsame(const wchar_t* a, const wchar_t* b);        /* without regard to case, never by language */
const wchar_t* wfind(const wchar_t* in, const wchar_t* what);
wchar_t* wide(const char* s, size_t n);                /* UTF-8 to a new UTF-16 text; drop() it */
char* narrow(const wchar_t* s);
size_t narrow_into(char* to, size_t cap, const wchar_t* s); /* cuts at a whole letter */
bool same(const char* a, const char* b);
bool starts(const char* s, const char* with);
bool random_bytes(void* to, size_t n);
HANDLE thread(DWORD (WINAPI* f)(void*), void* with);

/* window.c */
extern HWND window;
void window_make(void);
void window_copy(const char* s, size_t n); /* %XX for signs */
void window_show(void);
void window_full(void);              /* the whole screen, or back */
bool window_visible(void);
void window_size(void);              /* works out cells and pixels again */
void window_letters(void);           /* after a tick: other letters when the person asked for them */
void window_paint(void);             /* the kernel's changed rows onto the screen */
void window_reset(void);             /* a new kernel: no button is down, no pixels are its */
void window_listening(bool on);
RECT window_cells(int x, int y, int w, int h); /* where cells lie on the screen */
void window_press(uint32_t x, uint32_t y);     /* a click on a cell, for the screen reader */
enum { WM_ASK = WM_APP + 1, WM_TRAY, WM_BALLOON };

/* reader.c */
LRESULT reader_object(WPARAM w);     /* what a screen reader gets when it asks the window */
void reader_input(bool by_keys);     /* only who uses keys is told where they are */
void reader_drew(void);
void reader_tick(uint64_t now);

/* tray.c */
void tray_add(void);
void tray_remove(void);
void tray_menu(void);
void tray_event(LPARAM what);
void tray_tick(uint64_t now);
void tray_balloon(const wchar_t* title, const wchar_t* text);
void tray_command(uint32_t id);
/* Told by hands.c from its own thread: what a device is having done here. */
void tray_used(const char* action);
extern volatile LONG stopped;        /* the person pressed Stop: nothing is done until they allow it again */

/* net.c */
void net_start(void);
void net_take(void);
/* One asynchronous request or socket, waited for from its own thread. */
typedef struct { HANDLE ready, wrote, closed; DWORD got, kind, error, write_error; bool socket; } call_t;
void* net_session(void);             /* no cookies, no redirects, no passwords */
void call_make(call_t* c, bool socket);
void call_end(call_t* c, void* handle); /* closes the handle and waits until nobody uses `c` */
const char* net_why(DWORD error);

/* link.c */
void link_dial(uint64_t now);
void link_send(void);
void link_item(item_t* i, uint64_t now);
void link_tick(uint64_t now);
void link_drop(void);
bool link_on(void);
void link_hurry(uint64_t now);       /* the computer woke up */

/* jobs.c */
extern const wchar_t *model_command, *ears_command, *voice_command, *hands_command, *needs_command;
extern bool sapi;                    /* Windows itself can speak */
typedef struct { bool started, ended_well, late, cut; char* text; size_t len; } ran_t;
/* Starts a program without any shell, gives it `in` and waits. `why` says what went wrong. */
ran_t run(const wchar_t* command, const wchar_t* one_more, const void* in, size_t in_len, size_t cap, uint32_t seconds, bool with_errors, const char** why);
const char* command_check(const wchar_t* command); /* 0 when it can be started */
void quote(wchar_t** to, const wchar_t* arg);
void model_start(uint32_t len);
void jobs_take(void);
void jobs_stop(void);                /* ends every program that was started */
void lines_only(char* s, size_t* n); /* CR LF to LF */

/* hands.c */
extern bool commands_allowed;
extern const char* hands_off;        /* why there are none, or 0 */
char* hands_offers(void);
void hands_open(const char* address, size_t len); /* what the kernel wants shown in another program */
/* Carries out one `do` record. Answers a new text for the person. */
char* hands_do(char* json, bool* good);

/* sound.c */
bool sound_has(bool microphone);
void sound_listen(bool on);
void sound_play(bool wanted);
void sound_drop(void);
/* Text to a WAV file with one of the voices Windows has. */
bool speak(const wchar_t* voice, uint32_t percent, const wchar_t* text, void** wav, size_t* len);
bool speak_can(void);
#endif
