/* Programs made for Linux: what there is, how to start it, and the cage it may run in. No shell
   comes near any of it: a .desktop file is read as the specification says and becomes a list of
   words for execve. */
#include "session.h"
#include <ctype.h>
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>

typedef struct { char *id, *name, *exec, *icon, *file, *dir, *class; bool terminal, hidden, shell; int folder; } entry_t;
static entry_t* entries; static size_t entry_count;
static int folder; /* which of the folders is being read, the person's own is 0 */
typedef struct { pid_t pid; char* id; uint64_t at; bool shown; } running_t;
enum { RUNNING = 128, LIST = 128 << 10 };
static running_t started[RUNNING];

/* Reading .desktop files */

static char* unescape(const char* s) {
  char *to = malloc(strlen(s) + 1), *o = to; if (!to) abort();
  for (; *s; s++) {
    if (*s != '\\' || !s[1]) { *o++ = *s; continue; }
    switch (*++s) { case 's': *o++ = ' '; break; case 'n': *o++ = '\n'; break; case 't': *o++ = '\t'; break; case 'r': *o++ = '\r'; break; case '\\': *o++ = '\\'; break; default: *o++ = '\\'; *o++ = *s; }
  }
  *o = 0; return to;
}
/* How well Name[xx_YY] fits the language here: 0 not at all. */
static int fits(const char* key, size_t n) {
  const char* l = getenv("LC_ALL"); if (!l || !*l) l = getenv("LC_MESSAGES"); if (!l || !*l) l = getenv("LANG"); if (!l) return 0;
  size_t lang = strcspn(l, "_.@"), region = strcspn(l, ".@");
  return n == region && !strncmp(key, l, n) ? 2 : n == lang && !strncmp(key, l, n) ? 1 : 0;
}
static bool in_list(const char* list, const char* what) {
  size_t n = strlen(what);
  for (const char* c = list; *c; c += strcspn(c, ";"), c += *c == ';') if (strcspn(c, ";") == n && !strncmp(c, what, n)) return true;
  return false;
}
static bool clean_name(const char* s, size_t most) {
  size_t n = strlen(s); if (!n || n > most) return false;
  for (const uint8_t* c = (const uint8_t*)s; *c; c++) if (*c < 32 || *c == 127) return false;
  return true;
}
/* Programs that give whoever types there a shell, also when their file doesn't say so. The same names
   as in companion/lib/apps.js. */
static bool is_shell(const char* id) {
  static const char* const names[] = {"konsole", "yakuake", "xterm", "uxterm", "kitty", "alacritty", "foot", "footclient", "ghostty", "wezterm", "wezterm-gui", "ptyxis", "tilix", "terminator", "guake", "warp", "console", "gnome-terminal", "gnome-terminal-server", "terminal"};
  const char* tail = strrchr(id, '.'); tail = tail ? tail + 1 : id;
  for (size_t i = 0; i < sizeof names / sizeof *names; i++) if (!strcasecmp(tail, names[i])) return true;
  return false;
}
static void entry_free(entry_t* e) { free(e->id); free(e->name); free(e->exec); free(e->icon); free(e->file); free(e->dir); free(e->class); }
static void read_entry(const char* path, const char* id) {
  for (size_t i = 0; i < entry_count; i++) if (same(entries[i].id, id)) return; /* the person's own folder comes first and wins */
  struct stat at; FILE* f = fopen(path, "re");
  if (!f) return;
  if (fstat(fileno(f), &at) || !S_ISREG(at.st_mode) || at.st_size > 1 << 20) { fclose(f); return; }
  entry_t e = {.id = strdup(id), .file = strdup(path)}; char *line = 0, *try = 0, *type = 0, *kinds = 0; size_t cap = 0; bool in = false, not_here = false; int best = -1;
  while (getline(&line, &cap, f) > 0) {
    line[strcspn(line, "\r\n")] = 0;
    if (*line == '[') { if (in) break; in = same(line, "[Desktop Entry]"); continue; }
    char* eq = strchr(line, '='); if (!in || !eq || *line == '#') continue;
    char *value = eq + 1, *end = eq; while (end > line && isblank((uint8_t)end[-1])) end--;
    *end = 0; value += strspn(value, " \t");
    char** to = same(line, "Exec") ? &e.exec : same(line, "Icon") ? &e.icon : same(line, "Path") ? &e.dir : same(line, "TryExec") ? &try : same(line, "Type") ? &type : same(line, "StartupWMClass") ? &e.class : same(line, "Categories") ? &kinds : 0;
    if (to && !*to) *to = unescape(value);
    else if (same(line, "Terminal")) e.terminal = same(value, "true");
    else if (same(line, "NoDisplay") || same(line, "Hidden")) e.hidden |= same(value, "true");
    else if (same(line, "OnlyShowIn")) not_here |= !in_list(value, "Heme");
    else if (same(line, "NotShowIn")) not_here |= in_list(value, "Heme");
    else if (!strncmp(line, "Name", 4)) {
      size_t n = strlen(line); int fit = line[4] == 0 ? 0 : line[4] == '[' && line[n - 1] == ']' ? fits(line + 5, n - 6) : 0;
      if ((line[4] == 0 || fit > 0) && fit > best) { free(e.name); e.name = unescape(value); best = fit; }
    }
  }
  free(line); fclose(f);
  char at_path[600];
  if (!type || !same(type, "Application") || !e.exec || !e.name || !clean_name(e.name, 200) || not_here || (try && !find_program(try, at_path, sizeof at_path))) e.hidden = true;
  e.shell = e.terminal || (kinds && in_list(kinds, "TerminalEmulator")) || is_shell(id);
  free(try); free(type); free(kinds);
  /* Also a hidden one is remembered, since it hides the same ID in the folders after it. */
  entry_t* more = realloc(entries, (entry_count + 1) * sizeof e); if (!more) { entry_free(&e); return; }
  e.folder = folder; entries = more; entries[entry_count++] = e;
}
static uint64_t folders_seen; /* a sum over the folders, to notice a change cheaply */
static void walk(const char* root, const char* under, int depth, bool read) {
  char* path = text_of("%s%s", root, under); DIR* d = opendir(path); struct stat at;
  if (d && !fstat(dirfd(d), &at)) folders_seen = folders_seen * 31 + (uint64_t)at.st_mtim.tv_sec * 1000 + (uint64_t)at.st_mtim.tv_nsec + (uint64_t)at.st_ino;
  for (struct dirent* f; d && (f = readdir(d));) {
    size_t n = strlen(f->d_name); if (f->d_name[0] == '.') continue;
    if (n > 8 && same(f->d_name + n - 8, ".desktop")) {
      if (!read || entry_count >= 4000) continue;
      char *file = text_of("%s/%s", path, f->d_name), *id = text_of("%s/%.*s", under, (int)(n - 8), f->d_name);
      for (char* c = id + 1; *c; c++) if (*c == '/') *c = '-';
      if (clean_name(id + 1, 120)) read_entry(file, id + 1);
      free(file); free(id);
    } else if (depth < 4 && (f->d_type == DT_DIR || f->d_type == DT_LNK || f->d_type == DT_UNKNOWN)) { char* deeper = text_of("%s/%s", under, f->d_name); walk(root, deeper, depth + 1, read); free(deeper); }
  }
  if (d) closedir(d);
  free(path);
}
static void scan(bool read) {
  const char *data = getenv("XDG_DATA_HOME"), *home = getenv("HOME"), *dirs = getenv("XDG_DATA_DIRS"); folders_seen = 7;
  char* own = data && *data == '/' ? text_of("%s/applications", data) : text_of("%s/.local/share/applications", home ? home : "");
  folder = 0; walk(own, "", 0, read); free(own);
  for (const char* c = dirs && *dirs ? dirs : "/usr/local/share:/usr/share"; *c;) {
    size_t n = strcspn(c, ":"); folder++; if (*c == '/') { char* one = text_of("%.*s/applications", (int)n, c); walk(one, "", 0, read); free(one); }
    c += n + (c[n] == ':');
  }
}
/* Of two with the same name, the one from the person's own folder stays first. */
static int by_name(const void* a, const void* b) {
  const entry_t *x = a, *y = b; int c = strcasecmp(x->name ? x->name : "", y->name ? y->name : "");
  return c ? c : x->folder != y->folder ? x->folder - y->folder : strcmp(x->id, y->id);
}
void programs_setup(void) {
  for (size_t i = 0; i < entry_count; i++) entry_free(&entries[i]);
  free(entries); entries = 0; entry_count = 0;
  scan(true); if (entry_count) qsort(entries, entry_count, sizeof *entries, by_name);
}
void programs_tell(uint64_t now, bool again) {
  static bool due = true; static uint64_t looked;
  if (again) { due = true; return; }
  if (now - looked > 20000) { /* something may have been installed */
    uint64_t before = folders_seen; looked = now; scan(false);
    if (before != folders_seen) { programs_setup(); due = true; }
  }
  if (!due) return;
  char* text = malloc(LIST + 1); size_t n = 0; if (!text) return;
  for (size_t i = 0; i < entry_count; i++) {
    entry_t* e = &entries[i]; size_t need = e->hidden ? 0 : strlen(e->id) + strlen(e->name) + 2;
    if (!need || n + need > LIST) continue;
    n += (size_t)sprintf(text + n, "%s\t%s\n", e->id, e->name);
  }
  text[n] = 0; due = false;
  ok(kernel_guest_programs(&K, text)); free(text); /* after a crash in here it is due again */
}

/* The Exec line: words between spaces, double quotes around some, and field codes. No files are
   given, so the codes for files vanish. A value put in place of a code stays inside its word,
   whatever characters it has. */
static void push(char*** argv, size_t* n, char* word) { char** more = realloc(*argv, (*n + 2) * sizeof *more); if (!more) abort(); *argv = more; more[(*n)++] = word; more[*n] = 0; }
static char** words_of(const entry_t* e, const char** why) {
  char** argv = 0; size_t n = 0; const char* c = e->exec; *why = 0;
  for (;;) {
    while (*c == ' ' || *c == '\t' || *c == '\n') c++;
    if (!*c) break;
    char* word = 0; size_t len = 0; FILE* w = open_memstream(&word, &len); bool quoted = false, given = false, vanished = false, icon = false;
    if (!w) abort();
    for (; *c && (quoted || (*c != ' ' && *c != '\t' && *c != '\n')); c++) {
      if (*c == '"') { quoted = !quoted; given = true; continue; }
      if (quoted && *c == '\\' && c[1] && strchr("\"`$\\", c[1])) { fputc(*++c, w); continue; }
      if (*c != '%') { fputc(*c, w); continue; }
      c++;
      if (*c == '%') fputc('%', w);
      else if (*c && strchr("fFuUdDnNvm", *c)) vanished = true;
      else if (*c == 'c') { fputs(e->name, w); given = true; }
      else if (*c == 'k') { fputs(e->file, w); given = true; }
      else if (*c == 'i') icon = true;
      else { *why = "Its .desktop file has a code nobody knows."; if (!*c) c--; }
    }
    fclose(w);
    if (quoted) *why = "Its .desktop file has a quote that is never closed.";
    if (icon) { if (e->icon && *e->icon) { push(&argv, &n, strdup("--icon")); push(&argv, &n, strdup(e->icon)); } vanished = true; }
    if (len || (given && !vanished)) push(&argv, &n, word); else free(word);
  }
  if (!n && !*why) *why = "Its .desktop file names no program.";
  if (n && (strchr(argv[0], '=') || (strchr(argv[0], '/') && argv[0][0] != '/'))) *why = "Its .desktop file names no program.";
  if (*why) { for (size_t i = 0; i < n; i++) free(argv[i]); free(argv); return 0; }
  return argv;
}

/* Guests get the parts of the environment that programs need, by name. Everything else stays
   here, such as the keys of a model or anything of Heme's. */
static char** guest_env(bool caged) {
  static const char* const names[] = {"PATH", "HOME", "USER", "LOGNAME", "SHELL", "LANG", "LANGUAGE", "TZ", "DBUS_SESSION_BUS_ADDRESS", "SSH_AUTH_SOCK", "EDITOR", "VISUAL", "BROWSER", "PULSE_SERVER", "PIPEWIRE_REMOTE", "WAYLAND_DISPLAY", "DISPLAY", "TERMINAL"};
  static const char* const starts[] = {"XDG_", "LC_", "GTK_", "GDK_", "QT_", "MOZ_", "SDL_", "XCURSOR_", "XKB_DEFAULT_", "LIBVA_", "VDPAU_", "MESA_", "__GLX_", "__EGL_", "NIX_"};
  static const char* const never[] = {"DBUS_SESSION_BUS_ADDRESS", "SSH_AUTH_SOCK", "DISPLAY", "PIPEWIRE_REMOTE"}; /* in a cage */
  char** to = 0; size_t n = 0; push(&to, &n, strdup("HEME=1")); /* for shells that want to know where they are */
  for (char** v = environ; *v; v++) {
    size_t len = strcspn(*v, "="); bool take = false;
    for (size_t i = 0; i < sizeof names / sizeof *names; i++) take |= strlen(names[i]) == len && !strncmp(*v, names[i], len);
    for (size_t i = 0; i < sizeof starts / sizeof *starts; i++) take |= !strncmp(*v, starts[i], strlen(starts[i]));
    for (size_t i = 0; caged && i < sizeof never / sizeof *never; i++) if (strlen(never[i]) == len && !strncmp(*v, never[i], len)) take = false;
    if (!strncmp(*v, "XDG_ACTIVATION_TOKEN=", 21)) take = false;
    if (take) push(&to, &n, strdup(*v));
  }
  return to;
}
static void words_free(char** w) { for (size_t i = 0; w && w[i]; i++) free(w[i]); free(w); }

/* The cage, by bubblewrap. ~/.config/heme/cages has a line for each program that gets one:
     ID [net] [sound] [home] [folder /PATH]
   and `*` for all that have no line of their own. */
typedef struct { bool on, net, sound, home; char folder[1024]; } cage_t;
static cage_t cage_for(const char* id) {
  const char *config = getenv("XDG_CONFIG_HOME"), *home = getenv("HOME"); cage_t c = {0}, rest = {0}; bool found = false;
  char* path = config && *config == '/' ? text_of("%s/heme/cages", config) : text_of("%s/.config/heme/cages", home ? home : "");
  FILE* f = fopen(path, "re"); free(path); if (!f) return c;
  char* line = 0; size_t cap = 0;
  while (!found && getline(&line, &cap, f) > 0) {
    line[strcspn(line, "\r\n")] = 0; char* s = line + strspn(line, " \t"); if (!*s || *s == '#') continue;
    char* name = strsep(&s, " \t"); cage_t one = {.on = true}; bool open = false;
    for (char* w; s && *s;) {
      s += strspn(s, " \t"); if (!strncmp(s, "folder ", 7)) { s += 7 + strspn(s + 7, " \t"); snprintf(one.folder, sizeof one.folder, "%s", s); break; }
      w = strsep(&s, " \t"); if (!*w) continue;
      if (same(w, "net")) one.net = true; else if (same(w, "sound")) one.sound = true; else if (same(w, "home")) one.home = true;
      else if (same(w, "open")) open = true; /* no cage, where `*` has one */
      else event("cages: nobody understands", w);
    }
    one.on = !open;
    if (same(name, id)) { c = one; found = true; } else if (same(name, "*")) rest = one;
  }
  free(line); fclose(f);
  return found ? c : rest;
}
static bool below(const char* path, const char* dir) { size_t n = strlen(dir); return !strncmp(path, dir, n) && (!path[n] || path[n] == '/'); }
static void many(char*** a, size_t* n, ...) { va_list l; va_start(l, n); for (const char* s; (s = va_arg(l, const char*));) push(a, n, strdup(s)); va_end(l); }
/* Answers the whole command line, or says why there can't be one. */
static char** caged(const cage_t* c, const char* id, char** argv, const char* program, const char** why) {
  static char bwrap[600]; const char *home = getenv("HOME"), *run = getenv("XDG_RUNTIME_DIR"); char** a = 0; size_t n = 0;
  if (!find_program("bwrap", bwrap, sizeof bwrap)) { *why = "It should run in a cage, and bubblewrap is not installed."; return 0; }
  char* real = realpath(program, 0); bool seen = real && (below(real, "/usr") || below(real, "/opt") || below(real, "/bin")); free(real);
  if (!seen || !home || !run) { *why = "It should run in a cage, but it is not installed for everyone on this computer."; return 0; }
  char folder[PATH_MAX] = "";
  if (*c->folder && (!realpath(c->folder, folder) || same(folder, "/") || below(home, folder))) { *why = "The folder chosen for its cage does not exist or is too much."; return 0; }
  many(&a, &n, bwrap, "--die-with-parent", "--new-session", "--unshare-ipc", "--unshare-pid", "--unshare-uts", "--unshare-cgroup-try", (char*)0);
  if (!c->net) many(&a, &n, "--unshare-net", (char*)0);
  many(&a, &n, "--ro-bind", "/usr", "/usr", (char*)0);
  static const char* const roots[] = {"/bin", "/sbin", "/lib", "/lib32", "/lib64", "/libx32"};
  for (size_t i = 0; i < 6; i++) {
    char to[256]; ssize_t r = readlink(roots[i], to, sizeof to - 1);
    if (r > 0) { to[r] = 0; many(&a, &n, "--symlink", to, roots[i], (char*)0); } else many(&a, &n, "--ro-bind-try", roots[i], roots[i], (char*)0);
  }
  many(&a, &n, "--ro-bind", "/etc", "/etc", "--ro-bind-try", "/opt", "/opt", "--ro-bind-try", "/var/cache/fontconfig", "/var/cache/fontconfig",
    "--ro-bind-try", "/sys/dev", "/sys/dev", "--ro-bind-try", "/sys/devices", "/sys/devices", "--ro-bind-try", "/sys/class", "/sys/class", "--ro-bind-try", "/sys/bus", "/sys/bus",
    "--proc", "/proc", "--dev", "/dev", "--dev-bind-try", "/dev/dri", "/dev/dri", "--tmpfs", "/tmp", (char*)0);
  if (c->net) many(&a, &n, "--ro-bind-try", "/run/systemd/resolve", "/run/systemd/resolve", (char*)0);
  char *socket = text_of("%s/%s", run, getenv("WAYLAND_DISPLAY") ? getenv("WAYLAND_DISPLAY") : ""), *pulse = text_of("%s/pulse", run);
  many(&a, &n, "--perms", "0700", "--dir", run, "--bind", socket, socket, (char*)0);
  if (c->sound) many(&a, &n, "--ro-bind-try", pulse, pulse, (char*)0);
  free(socket); free(pulse);
  if (c->home) many(&a, &n, "--bind", home, home, (char*)0);
  else { /* a home of its own, which stays, so that it can keep its settings */
    const char* data = getenv("XDG_DATA_HOME"); char* own = data && *data == '/' ? text_of("%s/heme/cages/%s", data, id) : text_of("%s/.local/share/heme/cages/%s", home, id);
    for (char* s = own + 1; *s; s++) if (*s == '/') { *s = 0; mkdir(own, 0700); *s = '/'; }
    mkdir(own, 0700); many(&a, &n, "--bind", own, home, (char*)0); free(own);
  }
  if (*folder) many(&a, &n, "--bind", folder, folder, (char*)0);
  many(&a, &n, "--chdir", home, "--", program, (char*)0);
  for (size_t i = 1; argv[i]; i++) push(&a, &n, strdup(argv[i]));
  return a;
}

/* The words a program is started with, in the cage and the terminal it needs. */
static char** command(const entry_t* e, char* path, size_t cap, bool* in_cage, const char** why) {
  static const char* const terminals[][2] = {{"foot", 0}, {"xdg-terminal-exec", 0}, {"alacritty", "-e"}, {"kitty", 0}, {"gnome-terminal", "--"}, {"konsole", "-e"}, {"xterm", "-e"}};
  char** argv = words_of(e, why); if (!argv) return 0;
  if (!find_program(argv[0], path, cap)) { *why = "It is not installed."; words_free(argv); return 0; }
  if (e->terminal) {
    char** with = 0; size_t n = 0, t = 0; while (t < 7 && !find_program(terminals[t][0], path, cap)) t++;
    if (t == 7) { *why = "It needs a terminal program, and there is none."; words_free(argv); return 0; }
    push(&with, &n, strdup(path)); if (terminals[t][1]) push(&with, &n, strdup(terminals[t][1]));
    for (size_t i = 0; argv[i]; i++) push(&with, &n, argv[i]);
    free(argv); argv = with;
  }
  cage_t c = cage_for(e->id); const char* base = strrchr(argv[0], '/'); base = base ? base + 1 : argv[0];
  *in_cage = c.on && !same(base, "flatpak"); /* that one brings a cage */
  if (*in_cage) {
    char** all = caged(&c, e->id, argv, path, why); words_free(argv); if (!all) return 0;
    snprintf(path, cap, "%s", all[0]); return all;
  }
  return argv;
}
static entry_t* find(const char* id) { for (size_t i = 0; i < entry_count; i++) if (same(entries[i].id, id)) return entries[i].hidden ? 0 : &entries[i]; return 0; }
char* programs_start(const char* id) {
  entry_t* e = find(id); char path[600]; const char* why = 0; char* note = 0; bool in_cage = false; size_t slot = 0;
  if (!e) return text_of("There is no program %.120s.", id);
  while (slot < RUNNING && started[slot].pid) slot++;
  char** argv = slot < RUNNING ? command(e, path, sizeof path, &in_cage, &why) : 0;
  if (!argv && !why) why = "Too many programs are running.";
  if (argv) {
    char** env = guest_env(in_cage); const char* dir = e->dir && *e->dir == '/' && !in_cage ? e->dir : getenv("HOME");
    pid_t pid = start_program(&(start_t){.argv = argv, .env = env, .path = path, .dir = dir, .way = SPARE});
    if (pid) { started[slot] = (running_t){pid, strdup(id), clock_ms(CLOCK_MONOTONIC), false}; event(in_cage ? "started in a cage:" : "started:", id); }
    else why = "This computer has no room for another program.";
    words_free(env); words_free(argv);
  }
  if (why) note = text_of("%s did not start. %s", e->name, why);
  return note;
}
void programs_watch(uint64_t now) {
  static uint64_t last; int status;
  if (now - last < 100) return;
  last = now;
  for (size_t i = 0; i < RUNNING; i++) {
    running_t r = started[i]; if (!r.pid || waitpid(r.pid, &status, WNOHANG) != r.pid) continue;
    started[i].pid = 0; started[i].id = 0;
    if (status && !r.shown && now - r.at < 5000) { /* else nobody would know why nothing appears */
      entry_t* e = find(r.id); char* note = text_of("%s stopped right after it started.", e ? e->name : r.id); tell(note); free(note);
    }
    free(r.id);
  }
}
void programs_end(int sig) { for (size_t i = 0; i < RUNNING; i++) if (started[i].pid > 1) kill(-started[i].pid, sig); }

/* Whole words of a name, in any case. */
static bool has_words(const char* name, const char* words) {
  size_t n = strlen(words);
  for (const char* c = name; n && (c = strcasestr(c, words)); c++) if ((c == name || !isalnum((uint8_t)c[-1])) && !isalnum((uint8_t)c[n])) return true;
  return false;
}
const char* programs_named(const char* words, char* why, size_t cap) {
  for (int way = 0; way < 2; way++) {
    entry_t* fit = 0; char some[160] = ""; int fits = 0;
    for (size_t i = 0; i < entry_count; i++) {
      entry_t* e = &entries[i]; const char* tail = strrchr(e->id, '.'); if (e->hidden) continue;
      if (way ? !has_words(e->name, words) : strcasecmp(e->name, words) && strcasecmp(e->id, words) && (!tail || strcasecmp(tail + 1, words))) continue;
      if (fit && !strcasecmp(fit->name, e->name)) continue; /* installed twice: the first counts */
      if (fits++ < 3) { size_t n = strlen(some); snprintf(some + n, sizeof some - n, "%s%s", n ? ", " : "", way ? e->name : e->id); }
      fit = e;
    }
    if (fits > 1) { snprintf(why, cap, "More than one program fits: %s.", some); return 0; }
    if (fit && fit->shell) { snprintf(why, cap, "%.80s is a terminal, and a terminal can run anything. Open it at the computer.", fit->name); return 0; }
    if (fit) return fit->id;
  }
  snprintf(why, cap, "There is no program called %.100s here.", words); return 0;
}

static pid_t parent_of(pid_t pid) {
  char path[64], text[512]; snprintf(path, sizeof path, "/proc/%d/stat", (int)pid);
  int fd = open(path, O_RDONLY | O_CLOEXEC); if (fd < 0) return 0;
  ssize_t n = read(fd, text, sizeof text - 1); close(fd); if (n <= 0) return 0;
  text[n] = 0; char* c = strrchr(text, ')'); int up = 0;
  return c && sscanf(c + 1, " %*c %d", &up) == 1 ? up : 0;
}
static running_t* starter(pid_t pid) {
  pid_t group = pid > 0 ? getpgid(pid) : 0, session = pid > 0 ? getsid(pid) : 0;
  for (int depth = 0; pid > 1 && depth < 16; depth++, pid = parent_of(pid))
    for (size_t i = 0; i < RUNNING; i++) if (started[i].pid && (started[i].pid == pid || started[i].pid == group || started[i].pid == session)) return &started[i];
  return 0;
}
void programs_shown(pid_t pid) { running_t* r = starter(pid); if (r) r->shown = true; }
void programs_name(pid_t pid, const char* says, char* to, size_t cap) {
  running_t* r = starter(pid);
  if (r) { snprintf(to, cap, "%s", r->id); return; }
  for (int way = 0; way < 2 && *says; way++) for (size_t i = 0; i < entry_count; i++) {
    entry_t* e = &entries[i]; if (e->hidden) continue;
    if (way ? e->class && !strcasecmp(e->class, says) : !strcasecmp(e->id, says)) { snprintf(to, cap, "%s", e->id); return; }
  }
  snprintf(to, cap, "%s", *says ? says : "program");
}

int programs_print(const char* id) {
  if (!id) { for (size_t i = 0; i < entry_count; i++) if (!entries[i].hidden) printf("%s\t%s\n", entries[i].id, entries[i].name); return 0; }
  entry_t* e = find(id); char path[600]; const char* why = "There is no program with that ID."; bool in_cage;
  char** argv = e ? command(e, path, sizeof path, &in_cage, &why) : 0;
  if (!argv) { fprintf(stderr, "%s\n", why); return 1; }
  puts(path); for (size_t i = 0; argv[i]; i++) printf("[%s]\n", argv[i]);
  return 0;
}
