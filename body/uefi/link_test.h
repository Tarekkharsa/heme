/* Built only by `build-uefi.sh linktest`: stands between the body and the real kernel, so the
   wire and the pointer can be tested without a circle. */
#define kernel_start test_start
#define kernel_tick test_tick
#define kernel_join test_join
#define kernel_dial test_dial
#define kernel_linked test_linked
#define kernel_link_out test_link_out
#define kernel_link_in test_link_in
#define kernel_pointer test_pointer
bool test_start(kernel_t*, uint64_t, bool, uint32_t*);
bool test_tick(kernel_t*, uint64_t, uint32_t*);
bool test_join(kernel_t*, const char*);
bool test_dial(kernel_t*, uint32_t*);
bool test_linked(kernel_t*, uint32_t);
bool test_link_out(kernel_t*, uint32_t*);
bool test_link_in(kernel_t*, const void*, uint32_t);
bool test_pointer(kernel_t*, uint32_t, uint32_t, uint32_t);
