/* The names of the parts of Windows this program asks for. The linker keeps the used ones. */
#define COBJMACROS
#include <windows.h>
#include <initguid.h>
#include <mmdeviceapi.h>
#include <audioclient.h>
#include <endpointvolume.h>
#include <shlguid.h>
#include <shobjidl.h>
#include <sapi.h>
#include <oleacc.h>
/* These two are only declared there. */
const IID IID_IUnknown = {0, 0, 0, {0xC0, 0, 0, 0, 0, 0, 0, 0x46}}, IID_IDispatch = {0x20400, 0, 0, {0xC0, 0, 0, 0, 0, 0, 0, 0x46}};
