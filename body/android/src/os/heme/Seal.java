package os.heme;

import android.annotation.TargetApi;
import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.nio.charset.StandardCharsets;
import java.security.Key;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Sealed at rest: the ledger on the disk is sealed with an AES-GCM key in the Android Keystore. The key
 *  never leaves it, and on most phones it lives in the phone's own secure hardware, so a copy of the file
 *  is of no use anywhere else. Android itself already encrypts the app's files until the phone is first
 *  unlocked. Android 5 has no such keys, and there the ledger is kept as before. docs/ANDROID.md. */
final class Seal {
    static final byte[] MAGIC = "HEMEAKS1".getBytes(StandardCharsets.US_ASCII);
    private static final String ALIAS = "heme-ledger";

    static boolean can() { return Build.VERSION.SDK_INT >= 23; }
    static boolean sealed(byte[] b) {
        if (b.length < MAGIC.length) return false;
        for (int i = 0; i < MAGIC.length; i++) if (b[i] != MAGIC[i]) return false;
        return true;
    }

    /** What the file holds; null when it is sealed and can't be opened: the key is gone or doesn't fit.
     *  Some phones' Keystore fails now and then, right after they start for example, so it is asked again
     *  before anybody is told that their key is gone. */
    static byte[] open(byte[] file) {
        if (!sealed(file)) return file;
        if (!can() || file.length < MAGIC.length + 12 + 16) return null;
        for (int i = 0; ; i++) {
            byte[] plain = once(file);
            if (plain != null || i == 3) return plain;
            android.os.SystemClock.sleep(100 << i);
        }
    }
    private static byte[] once(byte[] file) {
        try {
            SecretKey k = key(false);
            if (k == null) return null;
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, k, new GCMParameterSpec(128, file, MAGIC.length, 12));
            c.updateAAD(MAGIC);
            return c.doFinal(file, MAGIC.length + 12, file.length - MAGIC.length - 12);
        } catch (Exception e) { return null; }
    }

    /** The file to write. The Keystore chooses a fresh nonce each time. */
    static byte[] close(byte[] plain) throws Exception {
        if (!can()) return plain;
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, key(true));
        c.updateAAD(MAGIC);
        byte[] sealed = c.doFinal(plain), iv = c.getIV();
        if (iv.length != 12) throw new IllegalStateException("a nonce of " + iv.length + " bytes");
        byte[] out = new byte[MAGIC.length + 12 + sealed.length];
        System.arraycopy(MAGIC, 0, out, 0, MAGIC.length);
        System.arraycopy(iv, 0, out, MAGIC.length, 12);
        System.arraycopy(sealed, 0, out, MAGIC.length + 12, sealed.length);
        return out;
    }

    /** No proof of who holds the phone is asked for: the ledger is needed to start at all. */
    @TargetApi(23)
    private static SecretKey key(boolean make) throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        Key k = store.getKey(ALIAS, null);
        if (k instanceof SecretKey) return (SecretKey) k;
        if (!make) return null;
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
        return g.generateKey();
    }
}
