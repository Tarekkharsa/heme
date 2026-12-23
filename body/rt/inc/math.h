#pragma once
#define NAN __builtin_nanf("")
#define INFINITY __builtin_inff()
#define signbit(x) __builtin_signbit(x)
#define isnan(x) __builtin_isnan(x)
