/* What the parts of the desktop body share. The kernel decides what is on the glass; this body
   carries it to a screen, and shows windows of other programs where the kernel says. */
#ifndef HEME_SESSION_H
#define HEME_SESSION_H
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/types.h>
#include <wayland-server-core.h>
#include <wlr/types/wlr_output.h>
#include <wlr/types/wlr_scene.h>
#include <wlr/types/wlr_seat.h>
#include <wlr/util/box.h>
#include "kernel.h"

/* session.c */
extern kernel_t K;
extern char** environ;
extern volatile sig_atomic_t in_kernel;
/* Around every kernel call, so the watchdog can tell a stuck kernel from a busy body. When the
   kernel trapped it has been restarted and what belonged to the old one is gone: callers in a
   loop must stop then. */
#define ok(call) (in_kernel = 1, kernel_done(call))
bool kernel_done(bool worked);
bool tell(const char* note);                    /* to the person, and to the log */
void event(const char* what, const char* more); /* one line in the log */
uint64_t clock_ms(int id);
const char* getvar(const char* name);
bool same(const char* a, const char* b);
char* text_of(const char* format, ...) __attribute__((format(printf, 1, 2)));
void stop(const char* why);
void woke(void);              /* what happens next happens now, not when the desktop fell asleep */
void wait_for(int fd, unsigned events); /* until it is closed; asked again each round */
extern bool hurry;            /* the person did something: ask the kernel now */
void session_console(unsigned number);          /* Ctrl+Alt+F1 and so on */

extern struct wl_display* display;
extern struct wl_event_loop* loop;
extern struct wlr_scene* scene;
extern struct wlr_scene_tree *layer_guests, *layer_dialogs, *layer_popups, *layer_drag;
extern struct wlr_seat* seat;
extern struct wlr_output_layout* layout;
extern struct wlr_renderer* renderer;
extern struct wlr_allocator* allocator;
extern struct wlr_backend* backend;
extern struct wlr_compositor* compositor;
/* Listeners that live as long as the program. wlroots insists that they are gone before what they listen to. */
void listen_to(struct wl_signal* signal, wl_notify_func_t what);
void listen_one(struct wl_signal* signal, struct wl_listener* with, wl_notify_func_t what);
void unlisten(struct wl_listener* with);

/* The glass: where cells are on the screen, in the units windows use. */
typedef struct { int width, height; double scale; int cell_scale, left, top; struct wlr_output* output; } glass_t;
extern glass_t glass;
struct wlr_box glass_box(uint32_t x, uint32_t y, uint32_t w, uint32_t h);
bool glass_cell(double lx, double ly, uint32_t* x, uint32_t* y); /* false outside; then the nearest one */
void glass_frame(void);        /* ask for a new frame */
bool picture_save(struct wlr_buffer* buffer, int w, int h, const char* path);

/* guests.c */
typedef struct guest guest_t;
void guests_setup(bool x11);
void guests_finish(void);
void guests_forget(void);      /* a new kernel knows none of them */
void guests_tell(uint64_t now);
void guests_order(void);       /* what the kernel wants done with them */
bool guests_move(uint64_t now);/* true while something is still moving */
void guests_refit(void);       /* the screen changed */
void guests_watch(uint64_t now);
size_t guests_count(void);
void guests_close_all(void);
const char* x11_display(void);
guest_t* guest_of_node(struct wlr_scene_node* node);
guest_t* guest_focused(void);
struct wlr_surface* guest_keys(void); /* the surface that gets the keys, or none */
uint32_t guest_id(guest_t* g);
const char* guest_program(guest_t* g); /* its ID, when it is known */
void guest_line(guest_t* g, char* to, size_t cap); /* PROGRAM - TITLE */
guest_t* guest_next(guest_t* after);  /* those the kernel knows; none starts */
bool guest_center(guest_t* g, uint32_t* x, uint32_t* y); /* a cell in it; false while it is hidden */
void guest_attention(guest_t* g);
void guest_close(guest_t* g);
bool guest_picture(guest_t* g, const char* path);
bool guest_watching(void);     /* a visible one asks to keep the screen on */

/* seat.c */
void seat_setup(bool alt_is_super);
void seat_attach_outputs(void);
void seat_focus_keys(struct wlr_surface* to);
void seat_look(uint32_t time); /* what is under the pointer may have changed */
void seat_reset(void);
void seat_pump(uint64_t now);
bool seat_busy(void); /* it types or pastes */
bool seat_type(const char* text, uint32_t job);          /* answers the job when done */
void seat_type_stop(uint32_t job);
const char* seat_chord(const char* keys, bool any);      /* 0 when pressed, else why not */
extern uint64_t last_input;

/* programs.c */
void programs_setup(void);
void programs_tell(uint64_t now, bool again);
char* programs_start(const char* id); /* 0, or why it did not start, to be freed */
/* The ID of the one program these words name, or 0 and why not. Terminals are never found: they run anything. */
const char* programs_named(const char* words, char* why, size_t cap);
void programs_watch(uint64_t now);
void programs_end(int sig);
void programs_shown(pid_t pid);
/* The name of the program that owns this process: what was started here, else what it says it is. */
void programs_name(pid_t pid, const char* says, char* to, size_t cap);
int programs_print(const char* id);

/* helpers.c: the model, the web, voice, hands and sound, each a child process. */
enum { H_EARS, H_VOICE, H_HANDS, H_MIC, H_SPEAKER, H_BRING, HELPERS };
extern const char* model_command;
bool find_program(const char* name, char* to, size_t cap);
bool helper_set(int which, const char* command, const char* kind);
bool helper_known(int which);
bool net_find(const char* command);
void model_start(uint32_t len);
void net_take(uint64_t now);
void jobs_take(uint64_t now);
void job_answer(uint32_t id, bool good, const char* text);
void sound(bool listen, bool play, uint64_t now);
void helpers_pump(uint64_t now);
bool helpers_busy(void);
void helpers_drop(void);
/* How a child gives way. SPARE: when memory runs out the system ends it and not the desktop. LATE_ON: it
   also takes the processor only when nobody else wants it. What starts programs for the person is
   neither, because those inherit it. */
enum { EQUAL, SPARE, LATE_ON };
typedef struct { char** argv; char** env; const char* path; const char* dir; int *in, *out, *err; bool own_death; int way; } start_t;
pid_t start_program(const start_t* s); /* in a session of its own; 0 when it can't */

/* hands.c: what another device may ask of this desktop. */
char* hands_offers(const char* others); /* our lines and those of the companion, without doubles */
/* True when the action is one of ours; it then answers the job itself. */
bool hands_do(uint32_t job, const char* record, size_t len);
extern bool hands_all_keys;
void hands_pump(uint64_t now);
void hands_drop(void);
void hands_stop(uint32_t job); /* nobody waits for it any more */

/* link.c, from the terminal body */
void link_dial(uint64_t now);
void link_send(uint64_t now);
void link_pump(uint64_t now);
void link_drop(void);
struct pollfd; int link_poll(struct pollfd* p); /* what it waits for */
int link_rest(uint64_t now);        /* until the next try, or -1 */

#ifdef HEME_TEST
void probe_setup(void);
void probe_pump(uint64_t now);
#endif
#endif
