#include "kernel.h"
#include "heme.h"

/* setjmp and longjmp, enough to leave a trapped kernel. */
typedef struct { uint64_t r[40]; } __attribute__((aligned(16))) jump_t;
#ifdef __APPLE__ /* C names get an underscore in front there; the assembly below has none. */
#define NAMED(name) __asm__(name)
#else
#define NAMED(name)
#endif
int heme_setjmp(jump_t*) NAMED("heme_setjmp") __attribute__((returns_twice));
void heme_longjmp(jump_t*) NAMED("heme_longjmp") __attribute__((noreturn));

#if defined(__x86_64__) && defined(_WIN32) /* UEFI uses the Microsoft calling convention */
__asm__(".text\n.globl heme_setjmp\nheme_setjmp:\n"
  "mov %rbx,(%rcx)\nmov %rbp,8(%rcx)\nmov %rdi,16(%rcx)\nmov %rsi,24(%rcx)\nmov %r12,32(%rcx)\nmov %r13,40(%rcx)\nmov %r14,48(%rcx)\nmov %r15,56(%rcx)\n"
  "lea 8(%rsp),%rax\nmov %rax,64(%rcx)\nmov (%rsp),%rax\nmov %rax,72(%rcx)\n"
  "movups %xmm6,80(%rcx)\nmovups %xmm7,96(%rcx)\nmovups %xmm8,112(%rcx)\nmovups %xmm9,128(%rcx)\nmovups %xmm10,144(%rcx)\n"
  "movups %xmm11,160(%rcx)\nmovups %xmm12,176(%rcx)\nmovups %xmm13,192(%rcx)\nmovups %xmm14,208(%rcx)\nmovups %xmm15,224(%rcx)\n"
  "xor %eax,%eax\nret\n"
  ".globl heme_longjmp\nheme_longjmp:\n"
  "mov (%rcx),%rbx\nmov 8(%rcx),%rbp\nmov 16(%rcx),%rdi\nmov 24(%rcx),%rsi\nmov 32(%rcx),%r12\nmov 40(%rcx),%r13\nmov 48(%rcx),%r14\nmov 56(%rcx),%r15\n"
  "movups 80(%rcx),%xmm6\nmovups 96(%rcx),%xmm7\nmovups 112(%rcx),%xmm8\nmovups 128(%rcx),%xmm9\nmovups 144(%rcx),%xmm10\n"
  "movups 160(%rcx),%xmm11\nmovups 176(%rcx),%xmm12\nmovups 192(%rcx),%xmm13\nmovups 208(%rcx),%xmm14\nmovups 224(%rcx),%xmm15\n"
  "mov 64(%rcx),%rsp\nmov $1,%eax\njmp *72(%rcx)\n");
#elif defined(__x86_64__)
__asm__(".text\n.globl heme_setjmp\nheme_setjmp:\n"
  "mov %rbx,(%rdi)\nmov %rbp,8(%rdi)\nmov %r12,16(%rdi)\nmov %r13,24(%rdi)\nmov %r14,32(%rdi)\nmov %r15,40(%rdi)\n"
  "lea 8(%rsp),%rax\nmov %rax,48(%rdi)\nmov (%rsp),%rax\nmov %rax,56(%rdi)\nxor %eax,%eax\nret\n"
  ".globl heme_longjmp\nheme_longjmp:\n"
  "mov (%rdi),%rbx\nmov 8(%rdi),%rbp\nmov 16(%rdi),%r12\nmov 24(%rdi),%r13\nmov 32(%rdi),%r14\nmov 40(%rdi),%r15\n"
  "mov 48(%rdi),%rsp\nmov $1,%eax\njmp *56(%rdi)\n");
#elif defined(__aarch64__)
__asm__(".text\n.globl heme_setjmp\nheme_setjmp:\n"
  "stp x19,x20,[x0]\nstp x21,x22,[x0,#16]\nstp x23,x24,[x0,#32]\nstp x25,x26,[x0,#48]\nstp x27,x28,[x0,#64]\nstp x29,x30,[x0,#80]\n"
  "mov x9,sp\nstr x9,[x0,#96]\nstp d8,d9,[x0,#112]\nstp d10,d11,[x0,#128]\nstp d12,d13,[x0,#144]\nstp d14,d15,[x0,#160]\nmov w0,#0\nret\n"
  ".globl heme_longjmp\nheme_longjmp:\n"
  "ldp x19,x20,[x0]\nldp x21,x22,[x0,#16]\nldp x23,x24,[x0,#32]\nldp x25,x26,[x0,#48]\nldp x27,x28,[x0,#64]\nldp x29,x30,[x0,#80]\n"
  "ldr x9,[x0,#96]\nmov sp,x9\nldp d8,d9,[x0,#112]\nldp d10,d11,[x0,#128]\nldp d12,d13,[x0,#144]\nldp d14,d15,[x0,#160]\nmov w0,#1\nret\n");
#elif defined(__arm__)
/* These hold for ARM and for Thumb callers: the linker switches between them. */
__asm__(".text\n.syntax unified\n.fpu vfpv3-d16\n.arm\n.balign 4\n.globl heme_setjmp\n.type heme_setjmp,%function\nheme_setjmp:\n"
  "mov r12,sp\nstmia r0!,{r4-r12,lr}\nvstmia r0,{d8-d15}\nmov r0,#0\nbx lr\n"
  ".globl heme_longjmp\n.type heme_longjmp,%function\nheme_longjmp:\n"
  "ldmia r0!,{r4-r12,lr}\nvldmia r0,{d8-d15}\nmov sp,r12\nmov r0,#1\nbx lr\n"
#ifdef __thumb__
  ".thumb\n"
#endif
  );
#elif defined(__i386__)
__asm__(".text\n.globl heme_setjmp\n.type heme_setjmp,@function\nheme_setjmp:\n"
  "mov 4(%esp),%ecx\nmov %ebx,(%ecx)\nmov %esi,4(%ecx)\nmov %edi,8(%ecx)\nmov %ebp,12(%ecx)\n"
  "lea 4(%esp),%eax\nmov %eax,16(%ecx)\nmov (%esp),%eax\nmov %eax,20(%ecx)\nxor %eax,%eax\nret\n"
  ".globl heme_longjmp\n.type heme_longjmp,@function\nheme_longjmp:\n"
  "mov 4(%esp),%ecx\nmov (%ecx),%ebx\nmov 4(%ecx),%esi\nmov 8(%ecx),%edi\nmov 12(%ecx),%ebp\n"
  "mov 16(%ecx),%esp\nmov $1,%eax\njmp *20(%ecx)\n");
#elif defined(__riscv)
__asm__(".text\n.globl heme_setjmp\nheme_setjmp:\n"
  "sd ra,0(a0)\nsd sp,8(a0)\nsd s0,16(a0)\nsd s1,24(a0)\nsd s2,32(a0)\nsd s3,40(a0)\nsd s4,48(a0)\nsd s5,56(a0)\nsd s6,64(a0)\nsd s7,72(a0)\nsd s8,80(a0)\nsd s9,88(a0)\nsd s10,96(a0)\nsd s11,104(a0)\nli a0,0\nret\n"
  ".globl heme_longjmp\nheme_longjmp:\n"
  "ld ra,0(a0)\nld sp,8(a0)\nld s0,16(a0)\nld s1,24(a0)\nld s2,32(a0)\nld s3,40(a0)\nld s4,48(a0)\nld s5,56(a0)\nld s6,64(a0)\nld s7,72(a0)\nld s8,80(a0)\nld s9,88(a0)\nld s10,96(a0)\nld s11,104(a0)\nli a0,1\nret\n");
#endif

#ifndef __APPLE__ /* an app has them from the system */
/* Clang turns loops into calls to these, so they must not be loops it can recognise. */
__attribute__((no_builtin)) void* memcpy(void* d, const void* s, size_t n) {
  uint8_t* a = d; const uint8_t* b = s;
  while (n >= 8) { uint64_t v; __builtin_memcpy(&v, b, 8); __builtin_memcpy(a, &v, 8); a += 8; b += 8; n -= 8; }
  while (n--) *a++ = *b++;
  return d;
}
__attribute__((no_builtin)) void* memmove(void* d, const void* s, size_t n) {
  uint8_t* a = d; const uint8_t* b = s;
  if (a <= b || a >= b + n) return memcpy(d, s, n);
  while (n--) a[n] = b[n];
  return d;
}
__attribute__((no_builtin)) void* memset(void* d, int c, size_t n) {
  uint8_t* a = d; uint64_t v = 0x0101010101010101ull * (uint8_t)c;
  while (n >= 8) { __builtin_memcpy(a, &v, 8); a += 8; n -= 8; }
  while (n--) *a++ = (uint8_t)c;
  return d;
}
__attribute__((no_builtin)) int memcmp(const void* x, const void* y, size_t n) {
  const uint8_t *a = x, *b = y;
  for (; n; n--, a++, b++) if (*a != *b) return *a - *b;
  return 0;
}
#endif

static w2c_heme inst;
static bool made;
static kernel_t* cur;
static jump_t back;
static wasm_rt_funcref_t table[64];
uint32_t wasm_rt_call_stack_depth;

bool wasm_rt_is_initialized(void) { return true; }
void wasm_rt_free_memory(wasm_rt_memory_t* m) { (void)m; }
void wasm_rt_free_funcref_table(wasm_rt_funcref_table_t* t) { (void)t; }
void wasm_rt_allocate_memory(wasm_rt_memory_t* m, uint64_t initial, uint64_t max, bool is64) {
  uint64_t have = cur->arena_size / 65536;
  m->data = cur->arena; m->pages = initial; m->size = initial * 65536; m->is64 = is64;
  m->max_pages = max < have ? max : have;
  if (initial > have) wasm_rt_trap(WASM_RT_TRAP_OOB);
  memset(m->data, 0, m->size);
}
uint64_t wasm_rt_grow_memory(wasm_rt_memory_t* m, uint64_t n) {
  uint64_t old = m->pages;
  if (n > m->max_pages - old) return 0xffffffffu;
  memset(m->data + m->size, 0, n * 65536);
  m->pages += n; m->size += n * 65536;
  return old;
}
void wasm_rt_allocate_funcref_table(wasm_rt_funcref_table_t* t, uint32_t n, uint32_t max) {
  (void)max;
  if (n > 64) wasm_rt_trap(WASM_RT_TRAP_CALL_INDIRECT);
  memset(table, 0, sizeof table);
  t->data = table; t->size = n; t->max_size = 64;
}
void wasm_rt_trap(wasm_rt_trap_t t) {
  static const char* const names[] = {"none", "out of bounds", "overflow", "division", "conversion", "check failed", "bad call", "exception", "unaligned", "stack exhausted"};
  cur->trap = names[t];
  heme_longjmp(&back);
}

/* Runs its body with the kernel guarded: a trap lands here and answers false. */
#define GUARD(k) do { cur = (k); (k)->trap = 0; wasm_rt_call_stack_depth = 0; if (heme_setjmp(&back)) return false; } while (0)

uint8_t* kernel_at(kernel_t* k, uint32_t p) { (void)k; return inst.w2c_memory.data + p; }

static uint32_t give(const void* s, uint32_t n) {
  uint32_t p = w2c_heme_blood_alloc(&inst, n < 16 ? 16 : n, 16);
  if (!p || (uint64_t)p + n > inst.w2c_memory.size) wasm_rt_trap(WASM_RT_TRAP_OOB);
  memcpy(inst.w2c_memory.data + p, s, n);
  return p;
}

static void fresh(kernel_t* k) {
  memset(&inst, 0, sizeof inst);
  wasm2c_heme_instantiate(&inst);
  w2c_heme_0x5F_wasm_call_ctors(&inst);
  k->px = 0; k->px_len = 0; made = true;
}

bool kernel_selftest(kernel_t* k, uint64_t* out) {
  GUARD(k);
  fresh(k);
  *out = w2c_heme_heme_selftest(&inst);
  return true;
}

bool kernel_start(kernel_t* k, uint64_t wall_ms, bool crashed, uint32_t* result) {
  GUARD(k);
  fresh(k);
  uint32_t n = (uint32_t)str_len(k->name), p = give(k->name, n);
  k->h = w2c_heme_heme_boot(&inst, k->cols, k->rows, wall_ms, k->powers, p, n);
  w2c_heme_blood_free(&inst, p, n < 16 ? 16 : n);
  uint32_t len;
  if (k->seeded) { p = give(k->seed, 32); w2c_heme_heme_seed(&inst, k->h, p, 32); w2c_heme_blood_free(&inst, p, 32); }
  w2c_heme_heme_zone(&inst, k->h, (uint32_t)(k->zone + 1440));
  if (k->hub) { n = (uint32_t)str_len(k->hub); p = give(k->hub, n); w2c_heme_heme_hub(&inst, k->h, p, n); w2c_heme_blood_free(&inst, p, n < 16 ? 16 : n); }
  len = (uint32_t)k->saved_len;
  p = give(k->saved, len);
  uint32_t r = w2c_heme_heme_load(&inst, k->h, p, len, crashed);
  w2c_heme_blood_free(&inst, p, len < 16 ? 16 : len);
  if (result) *result = r;
  k->buf_cap = LEDGER_MAX;
  k->buf = w2c_heme_blood_alloc(&inst, k->buf_cap, 16);
  if (!k->buf) wasm_rt_trap(WASM_RT_TRAP_OOB);
  if (crashed) k->restarts++;
  return true;
}

bool kernel_key(kernel_t* k, uint32_t code, uint32_t mods) { GUARD(k); w2c_heme_heme_key(&inst, k->h, code, mods); return true; }
bool kernel_touch(kernel_t* k, uint32_t x, uint32_t y) { GUARD(k); w2c_heme_heme_touch(&inst, k->h, x, y); return true; }
bool kernel_resize(kernel_t* k, uint32_t c, uint32_t r) { GUARD(k); k->cols = c; k->rows = r; w2c_heme_heme_resize(&inst, k->h, c, r); return true; }
bool kernel_tick(kernel_t* k, uint64_t now, uint32_t* want) { GUARD(k); *want = w2c_heme_heme_tick(&inst, k->h, now); return true; }
bool kernel_rest(kernel_t* k, uint32_t* ms) { GUARD(k); *ms = w2c_heme_heme_rest(&inst, k->h); return true; }
bool kernel_letters(kernel_t* k, uint32_t* size) { GUARD(k); *size = w2c_heme_heme_letters(&inst, k->h); return true; }
bool kernel_now(kernel_t* k, uint64_t now) { GUARD(k); w2c_heme_heme_now(&inst, k->h, now); return true; }
bool kernel_battery(kernel_t* k, uint32_t percent, uint32_t state) { GUARD(k); w2c_heme_heme_battery(&inst, k->h, percent, state); return true; }
bool kernel_leaving(kernel_t* k, uint32_t how) { GUARD(k); w2c_heme_heme_leaving(&inst, k->h, how); return true; }
bool kernel_strain(kernel_t* k, uint32_t cpu, uint32_t memory, uint32_t heat) { GUARD(k); w2c_heme_heme_strain(&inst, k->h, cpu, memory, heat); return true; }
bool kernel_pixels(kernel_t* k, uint32_t count) {
  GUARD(k);
  if (count <= k->px_len) return true;
  k->px = w2c_heme_blood_alloc(&inst, count * 4, 16);
  if (!k->px) wasm_rt_trap(WASM_RT_TRAP_OOB);
  k->px_len = count;
  return true;
}
bool kernel_paint(kernel_t* k, uint32_t stride, uint32_t scale, uint32_t mode, uint32_t* rows) {
  GUARD(k);
  *rows = w2c_heme_heme_paint(&inst, k->h, k->px, k->px_len, stride, scale, mode);
  return true;
}
bool kernel_ansi(kernel_t* k, uint32_t* len) { GUARD(k); *len = w2c_heme_heme_ansi(&inst, k->h, k->buf, k->buf_cap); return true; }
bool kernel_outbox(kernel_t* k, uint32_t* len) { GUARD(k); *len = w2c_heme_heme_outbox(&inst, k->h, k->buf, k->buf_cap); return true; }
bool kernel_log_out(kernel_t* k, uint32_t* len) { GUARD(k); *len = w2c_heme_heme_log_out(&inst, k->h, k->buf, k->buf_cap); return true; }
bool kernel_reply(kernel_t* k, const void* text, uint32_t len) {
  GUARD(k);
  uint32_t p = give(text, len);
  w2c_heme_heme_reply(&inst, k->h, p, len);
  w2c_heme_blood_free(&inst, p, len < 16 ? 16 : len);
  return true;
}
bool kernel_note(kernel_t* k, const char* s) {
  GUARD(k);
  uint32_t n = (uint32_t)str_len(s), p = give(s, n);
  w2c_heme_heme_note(&inst, k->h, p, n);
  w2c_heme_blood_free(&inst, p, n < 16 ? 16 : n);
  return true;
}
bool kernel_pointer(kernel_t* k, uint32_t kind, uint32_t x, uint32_t y) { GUARD(k); w2c_heme_heme_pointer(&inst, k->h, kind, x, y); return true; }
bool kernel_typing(kernel_t* k, uint32_t x, uint32_t y, uint32_t* say) { GUARD(k); *say = w2c_heme_heme_typing(&inst, k->h, x, y); return true; }
bool kernel_dial(kernel_t* k, uint32_t* len) { GUARD(k); *len = w2c_heme_heme_dial(&inst, k->h, k->buf, k->buf_cap); return true; }
bool kernel_link_out(kernel_t* k, uint32_t* len) { GUARD(k); *len = w2c_heme_heme_link_out(&inst, k->h, k->buf, k->buf_cap); return true; }
bool kernel_net_out(kernel_t* k, uint32_t* len) { GUARD(k); *len = w2c_heme_heme_net_out(&inst, k->h, k->buf, k->buf_cap); return true; }
bool kernel_linked(kernel_t* k, uint32_t up) { GUARD(k); w2c_heme_heme_linked(&inst, k->h, up); return true; }
bool kernel_join(kernel_t* k, const char* s) {
  GUARD(k);
  uint32_t n = (uint32_t)str_len(s), p = give(s, n);
  w2c_heme_heme_join(&inst, k->h, p, n);
  w2c_heme_blood_free(&inst, p, n < 16 ? 16 : n);
  return true;
}
bool kernel_link_in(kernel_t* k, const void* frame, uint32_t len) {
  GUARD(k);
  uint32_t p = give(frame, len);
  w2c_heme_heme_link_in(&inst, k->h, p, len);
  w2c_heme_blood_free(&inst, p, len < 16 ? 16 : len);
  return true;
}
bool kernel_net_in(kernel_t* k, uint32_t id, uint32_t status, const void* body, uint32_t len) {
  GUARD(k);
  uint32_t p = give(body, len);
  w2c_heme_heme_net_in(&inst, k->h, id, status, p, len);
  w2c_heme_blood_free(&inst, p, len < 16 ? 16 : len);
  return true;
}
#ifdef HEME_HAS_SHAPE /* set by a build that found heme_shape in the kernel */
bool kernel_shape(kernel_t* k, uint32_t round) { GUARD(k); w2c_heme_heme_shape(&inst, k->h, round); return true; }
#endif
bool kernel_play_out(kernel_t* k, uint32_t* len) { GUARD(k); *len = w2c_heme_heme_play_out(&inst, k->h, k->buf, k->buf_cap); return true; }
bool kernel_job_out(kernel_t* k, uint32_t* len) { GUARD(k); *len = w2c_heme_heme_job_out(&inst, k->h, k->buf, k->buf_cap); return true; }
bool kernel_unlocked(kernel_t* k, uint32_t ok) { GUARD(k); w2c_heme_heme_unlocked(&inst, k->h, ok); return true; }
bool kernel_hear(kernel_t* k, const void* pcm, uint32_t len) {
  GUARD(k);
  uint32_t p = give(pcm, len);
  w2c_heme_heme_hear(&inst, k->h, p, len);
  w2c_heme_blood_free(&inst, p, len < 16 ? 16 : len);
  return true;
}
bool kernel_job_in(kernel_t* k, uint32_t id, uint32_t status, const void* body, uint32_t len) {
  GUARD(k);
  uint32_t p = give(body, len);
  w2c_heme_heme_job_in(&inst, k->h, id, status, p, len);
  w2c_heme_blood_free(&inst, p, len < 16 ? 16 : len);
  return true;
}
bool kernel_guest_out(kernel_t* k, uint32_t* len) { GUARD(k); *len = w2c_heme_heme_guest_out(&inst, k->h, k->buf, k->buf_cap); return true; }
bool kernel_guest(kernel_t* k, uint32_t id, uint32_t state, uint32_t w, uint32_t h, const char* s) {
  GUARD(k);
  uint32_t n = (uint32_t)str_len(s), p = give(s, n);
  w2c_heme_heme_guest(&inst, k->h, id, state, w, h, p, n);
  w2c_heme_blood_free(&inst, p, n < 16 ? 16 : n);
  return true;
}
bool kernel_guest_programs(kernel_t* k, const char* s) {
  GUARD(k);
  uint32_t n = (uint32_t)str_len(s), p = give(s, n);
  w2c_heme_heme_guest_programs(&inst, k->h, p, n);
  w2c_heme_blood_free(&inst, p, n < 16 ? 16 : n);
  return true;
}
bool kernel_rings(kernel_t* k, uint32_t* len) { GUARD(k); *len = w2c_heme_heme_rings(&inst, k->h, k->buf, k->buf_cap); return true; }
bool kernel_parts(kernel_t* k, uint32_t* len) { GUARD(k); *len = w2c_heme_heme_parts(&inst, k->h, k->buf, k->buf_cap); return true; }
bool kernel_open(kernel_t* k, uint32_t* len) { GUARD(k); *len = w2c_heme_heme_open(&inst, k->h, k->buf, k->buf_cap); return true; }
bool kernel_sheet(kernel_t* k, uint32_t* len) { GUARD(k); *len = w2c_heme_heme_sheet(&inst, k->h, k->buf, k->buf_cap); return true; }
bool kernel_rang(kernel_t* k, const char* s) {
  GUARD(k);
  uint32_t n = (uint32_t)str_len(s), p = give(s, n);
  w2c_heme_heme_rang(&inst, k->h, p, n);
  w2c_heme_blood_free(&inst, p, n < 16 ? 16 : n);
  return true;
}
bool kernel_machine_out(kernel_t* k, uint32_t* len) { GUARD(k); *len = w2c_heme_heme_machine_out(&inst, k->h, k->buf, k->buf_cap); return true; }
bool kernel_machine_in(kernel_t* k, const char* s) {
  GUARD(k);
  uint32_t n = (uint32_t)str_len(s), p = give(s, n);
  w2c_heme_heme_machine_in(&inst, k->h, p, n);
  w2c_heme_blood_free(&inst, p, n < 16 ? 16 : n);
  return true;
}
bool kernel_media_out(kernel_t* k, uint32_t* len) { GUARD(k); *len = w2c_heme_heme_media_out(&inst, k->h, k->buf, k->buf_cap); return true; }
bool kernel_media_in(kernel_t* k, const void* told, uint32_t n) {
  GUARD(k);
  uint32_t p = give(told, n);
  w2c_heme_heme_media_in(&inst, k->h, p, n);
  w2c_heme_blood_free(&inst, p, n < 16 ? 16 : n);
  return true;
}
bool kernel_pictures(kernel_t* k, uint32_t* len) { GUARD(k); *len = w2c_heme_heme_pictures(&inst, k->h, k->buf, k->buf_cap); return true; }
#ifdef HEME_HAS_TEXT /* the same for heme_text */
bool kernel_text(kernel_t* k, uint32_t* len) { GUARD(k); *len = w2c_heme_heme_text(&inst, k->h, k->buf, k->buf_cap); return true; }
#endif
bool kernel_hopeless(kernel_t* k, uint64_t now) {
  if (now - k->restart_at > 10000) k->burst = 0;
  k->restart_at = now;
  return ++k->burst > 5;
}
bool kernel_save(kernel_t* k) {
  GUARD(k);
  uint32_t n = w2c_heme_heme_save(&inst, k->h, k->buf, k->buf_cap);
  if (n > k->buf_cap || n > k->saved_cap) return true; /* too big to keep: the last good one stays */
  memcpy(k->saved, inst.w2c_memory.data + k->buf, n);
  k->saved_len = n;
  return true;
}

/* Sealing and checking need no running Heme, so before the first start a kernel is made for them. */
static void ready(kernel_t* k) { if (!made) fresh(k); }
static void take(uint32_t p, uint32_t n) { w2c_heme_blood_free(&inst, p, n < 16 ? 16 : n); }
bool kernel_seal(kernel_t* k, const uint8_t key[32], uint32_t how, const uint8_t salt[16], const uint8_t fresh_[16], const void* plain, size_t len, uint8_t* out, size_t cap, size_t* n) {
  GUARD(k); ready(k); *n = 0;
  if (len > LEDGER_MAX || cap < len + SEAL_MORE) return true;
  uint32_t a = give(key, 32), b = give(salt, 16), c = give(fresh_, 16), d = give(plain, (uint32_t)len), room = (uint32_t)len + SEAL_MORE;
  uint32_t o = w2c_heme_blood_alloc(&inst, room, 16); if (!o) wasm_rt_trap(WASM_RT_TRAP_OOB);
  uint32_t got = w2c_heme_heme_seal(&inst, a, 32, how, b, 16, c, 16, d, (uint32_t)len, o, room);
  memset(inst.w2c_memory.data + a, 0, 32);
  if (got && got <= cap) { memcpy(out, inst.w2c_memory.data + o, got); *n = got; }
  take(o, room); take(d, (uint32_t)len); take(c, 16); take(b, 16); take(a, 32);
  return true;
}
bool kernel_unseal(kernel_t* k, const uint8_t key[32], const void* file, size_t len, uint8_t* out, size_t cap, bool* opened, size_t* n) {
  GUARD(k); ready(k); *opened = false; *n = 0;
  if (len > LEDGER_MAX + SEAL_MORE || cap > LEDGER_MAX) return true;
  uint32_t a = give(key, 32), b = give(file, (uint32_t)len), room = (uint32_t)cap;
  uint32_t o = w2c_heme_blood_alloc(&inst, room < 16 ? 16 : room, 16); if (!o) wasm_rt_trap(WASM_RT_TRAP_OOB);
  uint32_t got = w2c_heme_heme_unseal(&inst, a, 32, b, (uint32_t)len, o, room);
  memset(inst.w2c_memory.data + a, 0, 32);
  if (got) { memcpy(out, inst.w2c_memory.data + o, got - 1); *n = got - 1; *opened = true; }
  memset(inst.w2c_memory.data + o, 0, room); /* the next kernel must not find it lying about */
  take(o, room); take(b, (uint32_t)len); take(a, 32);
  return true;
}
bool kernel_password_key(kernel_t* k, const void* password, size_t len, const uint8_t salt[16], uint8_t key[32], bool* done) {
  GUARD(k); ready(k); *done = false;
  if (!len || len > 1024) return true;
  uint32_t a = give(password, (uint32_t)len), b = give(salt, 16), o = give(key, 32);
  *done = w2c_heme_heme_password_key(&inst, a, (uint32_t)len, b, 16, o, 32) == 1;
  if (*done) memcpy(key, inst.w2c_memory.data + o, 32);
  memset(inst.w2c_memory.data + a, 0, len); memset(inst.w2c_memory.data + o, 0, 32);
  take(o, 32); take(b, 16); take(a, (uint32_t)len);
  return true;
}
bool kernel_signed(kernel_t* k, const uint8_t key[32], const void* text, size_t len, const uint8_t signature[64], bool* good) {
  GUARD(k); ready(k); *good = false;
  if (len > LEDGER_MAX) return true;
  uint32_t a = give(key, 32), b = give(text, (uint32_t)len), c = give(signature, 64);
  *good = w2c_heme_heme_signed(&inst, a, 32, b, (uint32_t)len, c, 64) == 1;
  take(c, 64); take(b, (uint32_t)len); take(a, 32);
  return true;
}
bool kernel_sha256(kernel_t* k, const void* data, size_t len, uint8_t out[32]) {
  GUARD(k); ready(k);
  if (len > 0xF0000000u) wasm_rt_trap(WASM_RT_TRAP_OOB);
  uint32_t a = give(data, (uint32_t)len), o = give(out, 32);
  w2c_heme_heme_sha256(&inst, a, (uint32_t)len, o, 32);
  memcpy(out, inst.w2c_memory.data + o, 32);
  take(o, 32); take(a, (uint32_t)len);
  return true;
}

size_t str_len(const char* s) { size_t n = 0; while (s[n]) n++; return n; }
char* put_str(char* o, const char* s) { while (*s) *o++ = *s++; *o = 0; return o; }
char* put_num(char* o, uint64_t n) { char t[24]; int i = 0; do t[i++] = '0' + n % 10; while (n /= 10); while (i) *o++ = t[--i]; *o = 0; return o; }
char* put_hex(char* o, uint64_t n) { for (int i = 60; i >= 0; i -= 4) *o++ = "0123456789abcdef"[n >> i & 15]; *o = 0; return o; }
