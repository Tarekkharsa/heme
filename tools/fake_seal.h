/* The fake kernels' sealing: the same head as the real one, then the key in plain view and a line end,
   then the ledger as it was. Wrong keys are refused as by the real one, and a test still reads the
   ledger and its lines. It hides nothing, and it is only ever built into a fake. */
static int fs_same(const u8* a, const u8* b, u32 n) { while (n--) if (*a++ != *b++) return 0; return 1; }
u32 EXPORT(heme_seal)(const u8* key, u32 kn, u32 how, const u8* salt, u32 sn, const u8* fresh, u32 fn, const u8* plain, u32 n, u8* out, u32 cap) {
  if (kn != 32 || sn != 16 || fn != 16 || !how || how > 255 || n + 75 > cap) return 0;
  const char* m = "HEMESEAL"; for (u32 i = 0; i < 8; i++) out[i] = m[i];
  out[8] = 1; out[9] = (u8)how;
  for (u32 i = 0; i < 16; i++) { out[10 + i] = salt[i]; out[26 + i] = fresh[i]; }
  for (u32 i = 0; i < 32; i++) out[42 + i] = key[i];
  out[74] = '\n';
  for (u32 i = 0; i < n; i++) out[75 + i] = plain[i];
  return n + 75;
}
u32 EXPORT(heme_unseal)(const u8* key, u32 kn, const u8* file, u32 n, u8* out, u32 cap) {
  if (kn != 32 || n < 75 || !fs_same(file, (const u8*)"HEMESEAL", 8) || !fs_same(file + 42, key, 32) || n - 75 > cap) return 0;
  for (u32 i = 75; i < n; i++) out[i - 75] = file[i];
  return n - 75 + 1;
}
u32 EXPORT(heme_password_key)(const u8* p, u32 pn, const u8* salt, u32 sn, u8* out, u32 on) {
  if (!pn || sn != 16 || on < 32) return 0;
  for (u32 i = 0; i < 32; i++) out[i] = (u8)(salt[i % 16] ^ p[i % pn] ^ i);
  return 1;
}
u32 EXPORT(heme_signed)(const u8* key, u32 kn, const u8* text, u32 n, const u8* sig, u32 sn) { return 0; } /* a fake never lets an update in */
u32 EXPORT(heme_sha256)(const u8* data, u32 n, u8* out, u32 on) { for (u32 i = 0; i < on; i++) out[i] = 0; return on < 32 ? on : 32; }
