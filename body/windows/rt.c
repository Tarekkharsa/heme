/* The little a C library would give. */
#include "win.h"
#include <bcrypt.h>

/* Big frames must touch the stack page by page, or they step over the page that makes it grow. */
#if defined(__x86_64__)
__asm__(".text\n.globl ___chkstk_ms\n___chkstk_ms:\n"
  "push %rcx\npush %rax\ncmp $0x1000,%rax\nlea 24(%rsp),%rcx\njb 2f\n"
  "1:\nsub $0x1000,%rcx\norq $0,(%rcx)\nsub $0x1000,%rax\ncmp $0x1000,%rax\nja 1b\n"
  "2:\nsub %rax,%rcx\norq $0,(%rcx)\npop %rax\npop %rcx\nret\n");
#else
__asm__(".text\n.globl __chkstk\n__chkstk:\n"
  "lsl x16,x15,#4\nmov x17,sp\n1:\nsub x17,x17,#4096\nsubs x16,x16,#4096\nldr xzr,[x17]\nb.gt 1b\nret\n");
#endif

/* Windows writes a random number over this one before the program starts, and refuses a program for
   Windows 10 that has none. Every function with a buffer checks it before it returns. */
uintptr_t __stack_chk_guard = 0x00002B992DDFA232;
__attribute__((noreturn)) void __stack_chk_fail(void) { __fastfail(2); }
/* The second line: libraries are loaded from Windows' own folder only, also before anything here runs. */
__attribute__((used)) const IMAGE_LOAD_CONFIG_DIRECTORY64 _load_config_used = {.Size = sizeof(IMAGE_LOAD_CONFIG_DIRECTORY64), .SecurityCookie = (ULONGLONG)&__stack_chk_guard,
  .DependentLoadFlags = 0x800};

void* take(size_t n) {
  void* p = HeapAlloc(GetProcessHeap(), HEAP_ZERO_MEMORY, n ? n : 1);
  if (!p) { MessageBoxW(0, L"There is not enough memory.", L"Heme", MB_ICONERROR); ExitProcess(1); }
  return p;
}
void drop(void* p) { if (p) HeapFree(GetProcessHeap(), 0, p); }
size_t wlen(const wchar_t* s) { size_t n = 0; while (s[n]) n++; return n; }
wchar_t* wput(wchar_t* o, const wchar_t* s) { while (*s) *o++ = *s++; *o = 0; return o; }
bool wsame(const wchar_t* a, const wchar_t* b) { return CompareStringOrdinal(a, -1, b, -1, TRUE) == CSTR_EQUAL; }
const wchar_t* wfind(const wchar_t* in, const wchar_t* what) {
  int at = FindStringOrdinal(FIND_FROMSTART, in, -1, what, -1, TRUE);
  return at < 0 ? 0 : in + at;
}
wchar_t* wide(const char* s, size_t n) {
  int m = n ? MultiByteToWideChar(CP_UTF8, 0, s, (int)n, 0, 0) : 0;
  wchar_t* o = take(((size_t)m + 1) * 2);
  if (m) MultiByteToWideChar(CP_UTF8, 0, s, (int)n, o, m);
  return o;
}
char* narrow(const wchar_t* s) {
  int m = WideCharToMultiByte(CP_UTF8, 0, s, -1, 0, 0, 0, 0);
  char* o = take((size_t)m + 1);
  WideCharToMultiByte(CP_UTF8, 0, s, -1, o, m, 0, 0);
  return o;
}
size_t narrow_into(char* to, size_t cap, const wchar_t* s) {
  char* all = narrow(s); size_t n = str_len(all);
  if (n >= cap) { n = cap - 1; while (n && ((uint8_t)all[n] & 0xC0) == 0x80) n--; }
  memcpy(to, all, n); to[n] = 0; drop(all); return n;
}
bool same(const char* a, const char* b) { size_t n = str_len(a); return n == str_len(b) && !memcmp(a, b, n); }
bool starts(const char* s, const char* with) { while (*with) if (*s++ != *with++) return false; return true; }
bool random_bytes(void* to, size_t n) { return BCryptGenRandom(0, to, (ULONG)n, BCRYPT_USE_SYSTEM_PREFERRED_RNG) >= 0; }
HANDLE thread(DWORD (WINAPI* f)(void*), void* with) { return CreateThread(0, 1 << 20, f, with, STACK_SIZE_PARAM_IS_A_RESERVATION, 0); }
