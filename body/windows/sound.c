/* Sound, through the mixer Windows has: it turns any device's format into the kernel's. The
   microphone is open only while the kernel listens. */
#define COBJMACROS
#include "win.h"
#include <mmdeviceapi.h>
#include <audioclient.h>
#include <sapi.h>

static IMMDevice* device(EDataFlow way) {
  IMMDeviceEnumerator* all = 0; IMMDevice* d = 0;
  if (CoCreateInstance(&CLSID_MMDeviceEnumerator, 0, CLSCTX_ALL, &IID_IMMDeviceEnumerator, (void**)&all) < 0) return 0;
  if (all->lpVtbl->GetDefaultAudioEndpoint(all, way, way == eCapture ? eCommunications : eMultimedia, &d) < 0) d = 0;
  all->lpVtbl->Release(all); return d;
}
bool sound_has(bool microphone) { IMMDevice* d = device(microphone ? eCapture : eRender); if (d) d->lpVtbl->Release(d); return d != 0; }
static WAVEFORMATEX format(uint32_t rate) { WAVEFORMATEX f = {WAVE_FORMAT_PCM, 1, rate, rate * 2, 2, 16, 0}; return f; }
static IAudioClient* client(EDataFlow way, uint32_t rate, const IID* what, void** service) {
  IMMDevice* d = device(way); IAudioClient* c = 0; WAVEFORMATEX f = format(rate); if (!d) return 0;
  if (d->lpVtbl->Activate(d, &IID_IAudioClient, CLSCTX_ALL, 0, (void**)&c) < 0) c = 0;
  if (c && (c->lpVtbl->Initialize(c, AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY, 2000000, 0, &f, 0) < 0 || c->lpVtbl->GetService(c, what, service) < 0)) { c->lpVtbl->Release(c); c = 0; }
  d->lpVtbl->Release(d); return c;
}

enum { PIECE = 3200 }; /* a tenth of a second */
static volatile LONG listening; /* the number of the hold the microphone is open for, 0 for none */
static DWORD WINAPI hear(void* with) {
  LONG mine = (LONG)(intptr_t)with; uint32_t its = age, have = 0; static const char sorry[] = "@hear.fails The microphone can't be opened. Windows may not allow it: Settings, Privacy, Microphone.";
  CoInitializeEx(0, COINIT_MULTITHREADED); IAudioCaptureClient* in = 0; IAudioClient* c = client(eCapture, 16000, &IID_IAudioCaptureClient, (void**)&in); uint8_t piece[PIECE];
  bool good = c && c->lpVtbl->Start(c) >= 0;
  if (!good) post(I_NOTE, its, 0, 0, sorry, sizeof sorry);
  while (good && listening == mine) {
    UINT32 n = 0; BYTE* data; DWORD flags;
    Sleep(20);
    while (good && in->lpVtbl->GetNextPacketSize(in, &n) >= 0 && n) {
      if (in->lpVtbl->GetBuffer(in, &data, &n, &flags, 0, 0) < 0) { good = false; break; }
      for (uint32_t at = 0, size = n * 2; at < size;) {
        uint32_t k = size - at < PIECE - have ? size - at : PIECE - have;
        if (flags & AUDCLNT_BUFFERFLAGS_SILENT) memset(piece + have, 0, k); else memcpy(piece + have, data + at, k);
        have += k; at += k; if (have == PIECE) { post(I_HEAR, its, 0, 0, piece, have); have = 0; }
      }
      in->lpVtbl->ReleaseBuffer(in, n);
    }
  }
  if (have) post(I_HEAR, its, 0, 0, piece, have);
  if (c) { c->lpVtbl->Stop(c); in->lpVtbl->Release(in); c->lpVtbl->Release(c); }
  CoUninitialize(); return 0;
}
void sound_listen(bool on) {
  static LONG count; if (!(K.powers & 32) || on == (listening != 0)) return;
  if (on) { InterlockedExchange(&listening, ++count); HANDLE t = thread(hear, (void*)(intptr_t)count); if (t) CloseHandle(t); } else InterlockedExchange(&listening, 0);
  window_listening(on);
}

/* What is played waits here, never more than a moment of it, so that it stops soon when told to. */
enum { RING = 1 << 17, ENOUGH = 24000 };
static uint8_t ring[RING]; static uint32_t from, held; static bool playing; static SRWLOCK ring_lock = SRWLOCK_INIT;
static DWORD WINAPI play(void* with) {
  (void)with; CoInitializeEx(0, COINIT_MULTITHREADED); IAudioRenderClient* out = 0; IAudioClient* c = client(eRender, 24000, &IID_IAudioRenderClient, (void**)&out); UINT32 room = 0, full = 0; int idle = 0;
  bool good = c && c->lpVtbl->GetBufferSize(c, &room) >= 0 && c->lpVtbl->Start(c) >= 0;
  for (;;) {
    AcquireSRWLockExclusive(&ring_lock);
    if (!good) held = 0;
    if (held) idle = 0; else if (++idle > 150 || !good) { playing = false; ReleaseSRWLockExclusive(&ring_lock); break; } /* 1.5 s without sound: the device is given back */
    BYTE* to;
    if (good && held >= 2) {
      if (c->lpVtbl->GetCurrentPadding(c, &full) < 0) good = false;
      UINT32 n = room - full; if (n > held / 2) n = held / 2;
      if (good && n && out->lpVtbl->GetBuffer(out, n, &to) >= 0) { for (UINT32 i = 0; i < n * 2; i++) to[i] = ring[(from + i) % RING]; from = (from + n * 2) % RING; held -= n * 2; out->lpVtbl->ReleaseBuffer(out, n, 0); }
    }
    bool more = held < ENOUGH; ReleaseSRWLockExclusive(&ring_lock);
    if (more) SetEvent(wake);
    Sleep(10);
  }
  if (c) { c->lpVtbl->Stop(c); if (out) out->lpVtbl->Release(out); c->lpVtbl->Release(c); }
  CoUninitialize(); return 0;
}
void sound_play(bool wanted) {
  while (wanted) {
    uint32_t n = 0; AcquireSRWLockShared(&ring_lock); uint32_t now = held; ReleaseSRWLockShared(&ring_lock);
    if (now >= ENOUGH || !ok(kernel_play_out(&K, &n)) || !n) return;
    if (!(K.powers & 64) || n > RING - now) continue; /* no speaker: taken, so that the kernel goes on */
    const uint8_t* s = kernel_at(&K, K.buf); AcquireSRWLockExclusive(&ring_lock);
    for (uint32_t i = 0; i < n; i++) ring[(from + held + i) % RING] = s[i];
    held += n; bool start = !playing; playing = true; ReleaseSRWLockExclusive(&ring_lock);
    if (start) { HANDLE t = thread(play, 0); if (t) CloseHandle(t); else playing = false; }
  }
}
void sound_drop(void) { InterlockedExchange(&listening, 0); if (window) window_listening(false); AcquireSRWLockExclusive(&ring_lock); held = 0; ReleaseSRWLockExclusive(&ring_lock); }

/* The voices of Windows. */
static ISpObjectToken* voice_named(const wchar_t* wanted, bool* any) {
  ISpObjectTokenCategory* c = 0; IEnumSpObjectTokens* e = 0; ISpObjectToken *t = 0, *found = 0; ULONG n = 0; *any = false;
  if (CoCreateInstance(&CLSID_SpObjectTokenCategory, 0, CLSCTX_ALL, &IID_ISpObjectTokenCategory, (void**)&c) < 0) return 0;
  if (c->lpVtbl->SetId(c, SPCAT_VOICES, FALSE) >= 0 && c->lpVtbl->EnumTokens(c, 0, 0, &e) >= 0) {
    while (!found && e->lpVtbl->Next(e, 1, &t, &n) == S_OK && n) {
      LPWSTR name = 0; *any = true;
      if (wanted && *wanted && t->lpVtbl->GetStringValue(t, 0, &name) >= 0) { if (wfind(name, wanted)) found = t; CoTaskMemFree(name); }
      if (!found) t->lpVtbl->Release(t);
    }
    e->lpVtbl->Release(e);
  }
  c->lpVtbl->Release(c); return found;
}
bool speak_can(void) { bool any; ISpObjectToken* t = voice_named(0, &any); if (t) t->lpVtbl->Release(t); return any; }
bool speak(const wchar_t* name, uint32_t percent, const wchar_t* text, void** wav, size_t* len) {
  static const GUID pcm = {0xc31adbae, 0x527f, 0x4ff5, {0xa2, 0x30, 0xf6, 0x2b, 0xb6, 0x1f, 0xf7, 0x0c}}; /* SPDFID_WaveFormatEx */
  /* The rate goes from -10, a third of the speed, to 10, three times it. */
  static const uint16_t speeds[] = {33, 37, 41, 46, 52, 58, 64, 72, 80, 90, 100, 112, 125, 139, 155, 173, 193, 216, 241, 269, 300}; long rate = -10; while (rate < 10 && speeds[rate + 11] <= percent) rate++;
  ISpVoice* v = 0; ISpStream* s = 0; IStream* m = 0; WAVEFORMATEX f = format(24000); bool good = false, any; STATSTG size; LARGE_INTEGER start = {{0, 0}}; ULONG n = 0;
  ISpObjectToken* t = voice_named(name, &any);
  if (CoCreateInstance(&CLSID_SpVoice, 0, CLSCTX_ALL, &IID_ISpVoice, (void**)&v) >= 0 && CoCreateInstance(&CLSID_SpStream, 0, CLSCTX_ALL, &IID_ISpStream, (void**)&s) >= 0 && CreateStreamOnHGlobal(0, TRUE, &m) >= 0
    && s->lpVtbl->SetBaseStream(s, m, &pcm, &f) >= 0 && (!t || v->lpVtbl->SetVoice(v, t) >= 0) && v->lpVtbl->SetOutput(v, (IUnknown*)s, TRUE) >= 0 && v->lpVtbl->SetRate(v, rate) >= 0
    && v->lpVtbl->Speak(v, text, SPF_IS_NOT_XML, 0) >= 0 /* the text is never read as instructions */ && m->lpVtbl->Stat(m, &size, STATFLAG_NONAME) >= 0 && size.cbSize.QuadPart < (6 << 20)) {
    uint32_t bytes = (uint32_t)size.cbSize.QuadPart, whole = bytes + 36, head = 16, per = 24000, second = 48000; uint8_t* w = take(bytes + 44); uint16_t one = 1, two = 2, sixteen = 16;
    memcpy(w, "RIFF", 4); memcpy(w + 4, &whole, 4); memcpy(w + 8, "WAVEfmt ", 8); memcpy(w + 16, &head, 4); memcpy(w + 20, &one, 2); memcpy(w + 22, &one, 2); memcpy(w + 24, &per, 4); memcpy(w + 28, &second, 4); memcpy(w + 32, &two, 2); memcpy(w + 34, &sixteen, 2); memcpy(w + 36, "data", 4); memcpy(w + 40, &bytes, 4);
    m->lpVtbl->Seek(m, start, STREAM_SEEK_SET, 0); good = m->lpVtbl->Read(m, w + 44, bytes, &n) >= 0 && n == bytes && bytes; if (good) { *wav = w; *len = bytes + 44; } else drop(w);
  }
  if (s) s->lpVtbl->Release(s); if (v) v->lpVtbl->Release(v); if (m) m->lpVtbl->Release(m); if (t) t->lpVtbl->Release(t);
  return good;
}
