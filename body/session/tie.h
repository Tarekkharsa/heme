/* Put in front of the terminal body's link.c, which is used as it is: its kernel calls get the
   same watch as ours. tie.c gives it the rest of what it expects. */
#include "../tty/sys.h"
#undef ok
extern volatile int in_kernel;
bool kernel_done(bool worked);
#define ok(call) (in_kernel = 1, kernel_done(call))
