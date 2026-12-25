package os.heme;

import android.annotation.TargetApi;
import android.content.Context;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.media.ExifInterface;
import android.media.MediaDataSource;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.util.Log;
import android.webkit.MimeTypeMap;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/** The person's photos and sound on this device. The kernel keeps a line for each in the ledger and never the
 *  bytes: those are here, in the app's own folder, sealed in pieces with a key that the Android Keystore
 *  wraps, so a copy of the folder is of no use anywhere else. What a file is, Android's own decoders say; the
 *  kernel hears only sizes, a small picture and plain words. docs/MEDIA.md. */
@TargetApi(23)
final class Media {
    private static final int CHUNK = 1 << 16, TAG = 16, HEAD = 16, PIECE = 96 << 10, SIDE = 2560, PICS = 6;
    private static final long PHOTO_IN = 64L << 20, PHOTO = 8L << 20, SOUND = 256L << 20;
    private static final byte[] MAGIC = "HEMEMED1".getBytes(StandardCharsets.US_ASCII);
    private static final Pattern ID = Pattern.compile("[0-9a-f]{12}"), HASH = Pattern.compile("[0-9a-f]{64}"), ON_PAPER = Pattern.compile("(data-photo=\"([0-9a-f]{12})\" src=\")[^\"]*");

    private final Context app;
    private final Core core;
    private final File dir;
    private final ExecutorService work = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());
    final Tune tune;
    private SecretKeySpec key;
    /** What stands in for Android's chooser. Only a test puts something here. */
    interface Chooser { List<Uri> choose(String what); }
    volatile Chooser instead;

    /** Android 6 and later: before that there is neither a key that stays in the device nor a player that reads sealed pieces. */
    static boolean can() { return Seal.can(); }

    Media(Context app, Core core) {
        this.app = app; this.core = core;
        dir = new File(app.getFilesDir(), "media");
        tune = new Tune(app, this);
    }

    void tell(String s) { tell(s.getBytes(StandardCharsets.UTF_8)); }
    private void tell(byte[] b) { core.send(Core.MEDIA_IN, 0, 0, 0, b); }

    // Sealed pieces.

    /** The key for the pieces. It is made once and lies beside them, sealed as the ledger is. One that can't be
     *  opened is never written over: then nothing here can be read, and nothing new is kept. */
    private synchronized SecretKeySpec key() throws IOException {
        if (key != null) return key;
        File f = new File(dir, "key");
        byte[] raw;
        if (f.exists()) {
            raw = Seal.open(whole(f));
            if (raw == null || raw.length != 32) throw new IOException("the key for photos and sound can't be opened");
        } else {
            raw = new byte[32];
            new SecureRandom().nextBytes(raw);
            if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("no folder");
            File part = new File(dir, "key.new");
            try (FileOutputStream out = new FileOutputStream(part)) { out.write(Seal.close(raw)); out.getFD().sync(); }
            catch (IOException e) { throw e; } catch (Exception e) { throw new IOException(e); }
            if (!part.renameTo(f)) throw new IOException("no key");
        }
        return key = new SecretKeySpec(raw, "AES");
    }
    private static byte[] whole(File f) throws IOException {
        try (FileInputStream in = new FileInputStream(f)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] b = new byte[1 << 12];
            for (int n; (n = in.read(b)) > 0 && out.size() < 1 << 16; ) out.write(b, 0, n);
            return out.toByteArray();
        }
    }
    /** Each piece is sealed by itself and knows its number and whether it is the last, so none can be left out or put elsewhere. */
    private static byte[] crypt(SecretKeySpec k, int mode, byte[] salt, int index, boolean last, byte[] in, int n) throws GeneralSecurityException {
        byte[] iv = new byte[12];
        System.arraycopy(salt, 0, iv, 0, 8);
        iv[8] = (byte) (index >> 24); iv[9] = (byte) (index >> 16); iv[10] = (byte) (index >> 8); iv[11] = (byte) index;
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(mode, k, new GCMParameterSpec(128, iv));
        c.updateAAD(("HEMEMEDIA1:" + index + (last ? ":end" : "")).getBytes(StandardCharsets.US_ASCII));
        return c.doFinal(in, 0, n);
    }
    private static long plain(long file) {
        long n = file - HEAD, full = n / (CHUNK + TAG), rest = n % (CHUNK + TAG);
        return n <= TAG || rest != 0 && rest <= TAG ? -1 : full * CHUNK + (rest > 0 ? rest - TAG : 0);
    }

    private final class Writer {
        private final File file;
        private final FileOutputStream out;
        private final byte[] salt = new byte[8], buf = new byte[CHUNK];
        private final MessageDigest sha;
        private final SecretKeySpec k = key();
        private int fill, index;
        long size;
        Writer(String name) throws IOException {
            file = new File(dir, name);
            try { sha = MessageDigest.getInstance("SHA-256"); } catch (GeneralSecurityException e) { throw new IOException(e); }
            new SecureRandom().nextBytes(salt);
            out = new FileOutputStream(file);
            out.write(MAGIC); out.write(salt);
        }
        void write(byte[] b, int off, int len) throws IOException {
            sha.update(b, off, len); size += len;
            while (len > 0) {
                if (fill == CHUNK) flush(false);
                int n = Math.min(len, CHUNK - fill);
                System.arraycopy(b, off, buf, fill, n);
                fill += n; off += n; len -= n;
            }
        }
        private void flush(boolean last) throws IOException {
            try { out.write(crypt(k, Cipher.ENCRYPT_MODE, salt, index++, last, buf, fill)); } catch (GeneralSecurityException e) { throw new IOException(e); }
            fill = 0;
        }
        /** Ends the file and says its SHA-256. */
        String done() throws IOException {
            if (size == 0) throw new IOException("empty");
            flush(true);
            out.getFD().sync(); out.close();
            StringBuilder s = new StringBuilder();
            for (byte b : sha.digest()) s.append(String.format("%02x", b));
            return s.toString();
        }
        /** It is kept under the first letters of its hash. */
        String keep(String hash) throws IOException {
            String id = hash.substring(0, 12);
            if (!file.renameTo(new File(dir, id))) throw new IOException("can't be kept");
            return id;
        }
        void drop() { try { out.close(); } catch (IOException e) { /* it goes anyway */ } file.delete(); }
    }

    /** What a sealed file holds, from any place in it: Android's player reads a song this way, piece by piece. */
    static final class Source extends MediaDataSource {
        private final RandomAccessFile f;
        private final SecretKeySpec k;
        private final byte[] salt = new byte[8];
        private final long size, pieces;
        private int have = -1;
        private byte[] open;
        Source(File file, SecretKeySpec k) throws IOException {
            f = new RandomAccessFile(file, "r"); this.k = k;
            byte[] head = new byte[HEAD];
            size = f.length() < HEAD ? -1 : plain(f.length());
            if (size > 0) f.readFully(head);
            if (size <= 0 || !Arrays.equals(Arrays.copyOf(head, 8), MAGIC)) { f.close(); throw new IOException("not a sealed file"); }
            System.arraycopy(head, 8, salt, 0, 8);
            pieces = (size + CHUNK - 1) / CHUNK;
        }
        @Override public synchronized int readAt(long at, byte[] b, int off, int len) throws IOException {
            if (at < 0 || at >= size) return -1;
            if (len <= 0) return 0;
            int i = (int) (at / CHUNK);
            if (i != have) {
                long from = HEAD + (long) i * (CHUNK + TAG);
                byte[] sealed = new byte[(int) Math.min(CHUNK + TAG, f.length() - from)];
                f.seek(from); f.readFully(sealed);
                try { open = crypt(k, Cipher.DECRYPT_MODE, salt, i, i == pieces - 1, sealed, sealed.length); have = i; }
                catch (GeneralSecurityException e) { have = -1; throw new IOException("a piece was changed"); }
            }
            int in = (int) (at % CHUNK), n = Math.min(len, open.length - in);
            if (n <= 0) return -1;
            System.arraycopy(open, in, b, off, n);
            return n;
        }
        @Override public long getSize() { return size; }
        @Override public synchronized void close() throws IOException { f.close(); }
        byte[] all(long most) throws IOException {
            if (size > most) throw new IOException("too large");
            byte[] b = new byte[(int) size];
            for (int got = 0; got < b.length; ) { int n = readAt(got, b, got, b.length - got); if (n <= 0) throw new IOException("cut"); got += n; }
            return b;
        }
    }
    Source source(String id) throws IOException {
        if (!ID.matcher(id).matches()) throw new IOException("no such name");
        return new Source(new File(dir, id), key());
    }
    /** The bytes of a photo, or null when they aren't here. */
    byte[] opened(String id) {
        try { Source s = source(id); try { return s.all(PHOTO * 2); } finally { s.close(); } }
        catch (IOException | OutOfMemoryError e) { return null; }
    }
    private boolean full() { return dir.getUsableSpace() < 1 << 20; }

    // What the kernel is told and what it orders. These run on the kernel's thread.

    /** A new kernel knows nothing of what is kept here, and what played belonged to the one before. */
    void born() {
        StringBuilder s = new StringBuilder("holds");
        File[] all = dir.listFiles();
        if (all != null) for (File f : all) if (ID.matcher(f.getName()).matches() && plain(f.length()) > 0) s.append("\nhave ").append(f.getName()).append(' ').append(plain(f.length()));
        tell(s.toString());
        main.post(() -> tune.stop());
        Arrays.fill(holds, null); placed = null;
        for (int i = 0; i < PICS; i++) Core.picture(i, null, 0, 0);
    }
    /** In front again: the kernel slept meanwhile, and hears where the song is now. */
    void shown() { main.post(() -> tune.report()); }

    void order(byte[] b) {
        int nl = 0;
        while (nl < b.length && b[nl] != '\n') nl++;
        String[] w = new String(b, 0, nl, StandardCharsets.UTF_8).split(" ");
        final int rest = Math.min(nl + 1, b.length);
        switch (w[0]) {
            case "choose": case "camera": {
                String what = w[0].equals("camera") ? "camera" : w.length > 1 && w[1].equals("sound") ? "sound" : "photo";
                Chooser test = instead;
                if (test != null) { chosen(what, test.choose(what)); break; }
                main.post(() -> { Core.Host h = core.host; if (h != null) h.choose(what); else tell("not none"); });
                break;
            }
            case "list": {
                List<String[]> list = new ArrayList<>();
                for (String l : new String(b, rest, b.length - rest, StandardCharsets.UTF_8).split("\n")) { String[] f = l.split("\t", -1); if (!f[0].isEmpty()) list.add(new String[] {f[0], f.length > 1 ? f[1] : "", f.length > 2 ? f[2] : ""}); }
                main.post(() -> tune.list(list));
                break;
            }
            case "play": { int n = num(w, 1), ms = num(w, 2); main.post(() -> tune.play(n, ms)); break; }
            case "pause": main.post(() -> tune.pause()); break;
            case "stop": main.post(() -> tune.stop()); break;
            case "loud": { int p = num(w, 1); main.post(() -> tune.loud(p)); break; }
            case "hush": { int n = num(w, 1); main.post(() -> tune.hush(n)); break; }
            case "sleep": { int ms = num(w, 1); main.post(() -> tune.sleep(ms)); break; }
            case "drop": if (w.length > 1 && ID.matcher(w[1]).matches()) drop(w[1]); break;
            case "read": if (w.length == 5 && ID.matcher(w[2]).matches()) { int at = num(w, 3), n = num(w, 4); work.execute(() -> read(w[1], w[2], at, n)); } break;
            case "put": if (w.length == 5) { long at = num(w, 2), total = num(w, 3); work.execute(() -> put(w[1], at, total, b, rest)); } break;
        }
    }
    private static int num(String[] w, int i) { try { return i < w.length ? Math.max(0, Integer.parseInt(w[i])) : 0; } catch (NumberFormatException e) { return 0; } }

    private void drop(String id) {
        main.post(() -> tune.dropped(id));
        for (int i = 0; i < PICS; i++) if (holds[i] != null && holds[i].startsWith(id)) { holds[i] = null; Core.picture(i, null, 0, 0); }
        none.remove(id); placed = null;
        work.execute(() -> { unread(id); new File(dir, id).delete(); });
    }

    // What the person chooses. Android shows its own chooser or camera; only what was chosen comes here.

    void chosen(String what, List<Uri> all) {
        if (all == null || all.isEmpty()) { tell("not none"); return; }
        work.execute(() -> {
            for (Uri u : all.subList(0, Math.min(all.size(), 50))) { if (what.equals("sound")) sound(u); else photo(u); }
            if (what.equals("camera")) Shot.file(app).delete();
        });
    }

    /** Drawn anew, a photo is only its dots: where and when it was taken, and with what, stay behind. */
    private void photo(Uri u) {
        Writer w = null;
        try {
            byte[] raw = bytes(u, PHOTO_IN);
            if (raw == null) { tell("not large"); return; }
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(raw, 0, raw.length, o);
            if (o.outWidth <= 0 || o.outHeight <= 0) { tell("not strange"); return; }
            int sample = 1;
            while (Math.max(o.outWidth, o.outHeight) / (sample * 2) >= SIDE) sample *= 2;
            o = new BitmapFactory.Options();
            o.inSampleSize = sample;
            Bitmap in = BitmapFactory.decodeByteArray(raw, 0, raw.length, o);
            if (in == null) { tell("not strange"); return; }
            // How the camera was held is hidden data too, so the picture is turned upright here.
            int how = android.os.Build.VERSION.SDK_INT >= 24 ? Held.how(raw) : 1, turn = how == 3 || how == 4 ? 180 : how == 6 || how == 7 ? 90 : how == 8 || how == 5 ? 270 : 0;
            boolean mirror = how == 2 || how == 4 || how == 5 || how == 7, side = turn == 90 || turn == 270;
            int w0 = side ? in.getHeight() : in.getWidth(), h0 = side ? in.getWidth() : in.getHeight();
            float k = Math.min(1f, (float) SIDE / Math.max(w0, h0));
            int wide = Math.max(1, Math.round(w0 * k)), high = Math.max(1, Math.round(h0 * k));
            Bitmap out = Bitmap.createBitmap(wide, high, Bitmap.Config.ARGB_8888);
            Canvas c = new Canvas(out);
            c.drawColor(Color.WHITE);
            Matrix m = new Matrix();
            m.postTranslate(-in.getWidth() / 2f, -in.getHeight() / 2f);
            if (mirror) m.postScale(-1, 1);
            m.postRotate(turn); m.postScale(k, k); m.postTranslate(wide / 2f, high / 2f);
            c.drawBitmap(in, m, new Paint(Paint.FILTER_BITMAP_FLAG | Paint.ANTI_ALIAS_FLAG));
            in.recycle();
            byte[] jpeg = null;
            for (int q : new int[] {90, 80, 65}) {
                ByteArrayOutputStream b = new ByteArrayOutputStream();
                if (out.compress(Bitmap.CompressFormat.JPEG, q, b) && b.size() <= PHOTO) { jpeg = b.toByteArray(); break; }
            }
            if (jpeg == null) { tell("not large"); return; }
            int pw = Math.max(1, Math.round(32f * wide / Math.max(wide, high))), ph = Math.max(1, Math.round(32f * high / Math.max(wide, high)));
            int[] px = dots(out, pw, ph);
            byte[] small = new byte[pw * ph * 3];
            for (int i = 0; i < px.length; i++) { small[i * 3] = (byte) (px[i] >> 16); small[i * 3 + 1] = (byte) (px[i] >> 8); small[i * 3 + 2] = (byte) px[i]; }
            w = new Writer("photo.new");
            w.write(jpeg, 0, jpeg.length);
            String hash = w.done(), id = w.keep(hash);
            w = null;
            core.post(() -> { none.remove(id); placed = null; });
            tell("photo " + hash + " " + jpeg.length + " image/jpeg " + wide + " " + high + " " + pw + " " + ph + " " + Base64.encodeToString(small, Base64.NO_WRAP));
        } catch (OutOfMemoryError e) { tell("not large"); }
        catch (Exception e) { Log.w(Core.TAG, "a photo was not kept", e); tell(full() ? "not full" : "not strange"); }
        finally { if (w != null) w.drop(); }
    }
    @TargetApi(24) private static final class Held {
        static int how(byte[] raw) {
            try { return new ExifInterface(new ByteArrayInputStream(raw)).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1); }
            catch (IOException | RuntimeException e) { return 1; }
        }
    }
    /** The picture made smaller, by halves first so that every dot of it counts. */
    private static int[] dots(Bitmap from, int w, int h) {
        Bitmap s = from;
        while (s.getWidth() >= w * 2 && s.getHeight() >= h * 2) {
            Bitmap t = Bitmap.createScaledBitmap(s, Math.max(w, s.getWidth() / 2), Math.max(h, s.getHeight() / 2), true);
            if (s != from && s != t) s.recycle();
            s = t;
        }
        Bitmap t = s.getWidth() == w && s.getHeight() == h ? s : Bitmap.createScaledBitmap(s, w, h, true);
        int[] px = new int[w * h];
        t.getPixels(px, 0, w, 0, 0, w, h);
        return px;
    }
    private byte[] bytes(Uri u, long most) throws IOException {
        try (InputStream in = app.getContentResolver().openInputStream(u)) {
            if (in == null) throw new IOException("nothing there");
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] b = new byte[CHUNK];
            for (int n; (n = in.read(b)) > 0; ) { if (out.size() + n > most) return null; out.write(b, 0, n); }
            return out.toByteArray();
        }
    }

    /** A song is kept as it is. Whether it is sound at all, how long it is and what it is called, Android's own reader says. */
    private void sound(Uri u) {
        Writer w = null;
        try {
            String kind = app.getContentResolver().getType(u), name = name(u);
            if (kind == null) kind = MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substring(name.lastIndexOf('.') + 1).toLowerCase(java.util.Locale.ROOT));
            if ("application/ogg".equals(kind)) kind = "audio/ogg";
            if (kind == null || kind.length() > 40 || !kind.matches("audio/[a-z0-9.+-]+")) { tell("not strange"); return; }
            w = new Writer("sound.new");
            try (InputStream in = app.getContentResolver().openInputStream(u)) {
                if (in == null) throw new IOException("nothing there");
                byte[] b = new byte[CHUNK];
                for (int n; (n = in.read(b)) > 0; ) { if (w.size + n > SOUND) { tell("not large"); return; } w.write(b, 0, n); }
            }
            long size = w.size;
            String hash = w.done(), id = w.keep(hash);
            w = null;
            String title = "", artist = "", album = "";
            long ms = 0;
            MediaMetadataRetriever r = new MediaMetadataRetriever();
            Source s = source(id);
            try {
                r.setDataSource(s);
                if (r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO) == null) throw new IllegalArgumentException("no sound in it");
                title = said(r, MediaMetadataRetriever.METADATA_KEY_TITLE); artist = said(r, MediaMetadataRetriever.METADATA_KEY_ARTIST); album = said(r, MediaMetadataRetriever.METADATA_KEY_ALBUM);
                try { ms = Long.parseLong(said(r, MediaMetadataRetriever.METADATA_KEY_DURATION)); } catch (NumberFormatException e) { ms = 0; }
            } catch (RuntimeException e) { new File(dir, id).delete(); tell("not strange"); return; }
            finally {
                try { r.release(); } catch (Exception e) { /* it is gone anyway */ }
                try { s.close(); } catch (IOException e) { /* closed */ }
            }
            if (title.isEmpty()) title = name.contains(".") ? name.substring(0, name.lastIndexOf('.')) : name;
            tell("sound " + hash + " " + size + " " + kind + " " + Math.max(0, ms) + "\t" + line(title) + "\t" + line(artist) + "\t" + line(album));
        } catch (Exception e) { Log.w(Core.TAG, "a song was not kept", e); tell(full() ? "not full" : "not strange"); }
        finally { if (w != null) w.drop(); }
    }
    private static String said(MediaMetadataRetriever r, int what) { String s = r.extractMetadata(what); return s == null ? "" : s.trim(); }
    private static String line(String s) { s = s.replaceAll("[\\t\\n\\r]", " "); return s.length() > 200 ? s.substring(0, 200) : s; }
    private String name(Uri u) {
        try (Cursor c = app.getContentResolver().query(u, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst() && c.getString(0) != null) return c.getString(0);
        } catch (RuntimeException e) { /* then it is called by its address */ }
        String s = u.getLastPathSegment();
        return s == null ? "" : s;
    }

    // Pieces for another device of the circle, and the pieces of what comes from one.

    private Source reading;
    private String readingId = "";
    private void unread(String id) { if (reading != null && id.equals(readingId)) { try { reading.close(); } catch (IOException e) { /* closed */ } reading = null; readingId = ""; } }
    private void read(String ask, String id, int at, int n) {
        byte[] part = new byte[0];
        try {
            if (!id.equals(readingId)) { unread(readingId); reading = source(id); readingId = id; }
            byte[] b = new byte[Math.min(n, PIECE)];
            int got = 0;
            for (int r; got < b.length && (r = reading.readAt((long) at + got, b, got, b.length - got)) > 0; ) got += r;
            part = Arrays.copyOf(b, got);
        } catch (IOException e) { reading = null; readingId = ""; }
        byte[] head = ("piece " + ask + "\n").getBytes(StandardCharsets.US_ASCII), all = Arrays.copyOf(head, head.length + part.length);
        System.arraycopy(part, 0, all, head.length, part.length);
        tell(all);
    }
    private Writer haul;
    private String hauled = "";
    /** What came is kept only when it is, by its hash, what the ledger named. */
    private void put(String hash, long at, long total, byte[] b, int from) {
        try {
            if (at == 0) {
                if (haul != null) haul.drop();
                haul = null;
                if (!HASH.matcher(hash).matches() || total <= 0 || total > SOUND) throw new IOException("not that");
                haul = new Writer("haul.new"); hauled = hash;
            }
            if (haul == null || !hash.equals(hauled) || at != haul.size || haul.size + b.length - from > total) throw new IOException("out of step");
            haul.write(b, from, b.length - from);
            if (haul.size < total) return;
            Writer w = haul;
            haul = null;
            if (!hash.equals(w.done())) { w.drop(); throw new IOException("not what was named"); }
            String id = w.keep(hash);
            core.post(() -> { none.remove(id); placed = null; core.redraw = true; });
            tell("have " + id + " " + total);
        } catch (IOException e) {
            if (haul != null) haul.drop();
            haul = null;
            tell("bad " + hash);
        }
    }

    // Photos on the screen. The kernel paints its small picture; where the bytes are here, the real one is laid
    // over it, in the same place and of the same shape. All of this is the kernel thread's, except the decoding.

    private final String[] holds = new String[PICS]; // which photo, and how large, each place of the native side has
    private final boolean[] used = new boolean[PICS];
    private final HashSet<String> loading = new HashSet<>(), none = new HashSet<>();
    private String placed;

    /** `list` is what heme_pictures says: `ID X Y W H WIDE HIGH CX CY CW CH RIM`, a line for each part to be seen. */
    void pictures(String list, int cell, int most) {
        String now = cell + "\n" + list;
        if (now.equals(placed)) return;
        placed = now;
        Arrays.fill(used, false);
        int[][] at = new int[PICS][], parts = new int[PICS][];
        for (String l : list.split("\n")) {
            String[] f = l.split(" ");
            if (f.length < 12 || !ID.matcher(f[0]).matches()) continue;
            long x = n(f[1]), y = n(f[2]), W = n(f[3]) * cell, H = n(f[4]) * 2 * cell, wide = n(f[5]), high = n(f[6]);
            if (W <= 0 || H <= 0 || wide <= 0 || high <= 0) continue;
            boolean across = wide * H > high * W;
            long fw = across ? W : Math.max(H * wide / high, 1), fh = across ? Math.max(W * high / wide, 1) : H, in = n(f[11]) != 0 ? 2 : 0, pw = fw - 2 * in, ph = fh - 2 * in;
            if (pw < 1 || ph < 1 || pw * ph > most) continue;
            String want = f[0] + " " + pw + " " + ph;
            int slot = Arrays.asList(holds).indexOf(want);
            if (slot < 0) { if (!none.contains(f[0]) && loading.add(want)) load(f[0], (int) pw, (int) ph, want); continue; }
            used[slot] = true;
            int[] to = {(int) (x * cell + (W - fw) / 2 + in), (int) (y * 2 * cell + (H - fh) / 2 + in)};
            // The parts of one photo follow each other. The same photo in a second place is shown there only.
            int[] part = {(int) (n(f[7]) * cell), (int) (n(f[8]) * 2 * cell), (int) (n(f[9]) * cell), (int) (n(f[10]) * 2 * cell)};
            int had = Arrays.equals(at[slot], to) ? parts[slot].length : 0;
            int[] all = had > 0 ? Arrays.copyOf(parts[slot], had + 4) : new int[4];
            System.arraycopy(part, 0, all, had, 4);
            at[slot] = to; parts[slot] = all;
        }
        for (int i = 0; i < PICS; i++) Core.place(i, at[i] == null ? 0 : at[i][0], at[i] == null ? 0 : at[i][1], parts[i]);
    }
    private static long n(String s) { try { return Long.parseLong(s); } catch (NumberFormatException e) { return 0; } }
    /** A file that is no picture stays its small picture: Android's decoder says no, and nothing else looks at it. */
    private void load(String id, int w, int h, String want) {
        work.execute(() -> {
            int[] px = null;
            try {
                byte[] raw = opened(id);
                if (raw != null) {
                    BitmapFactory.Options o = new BitmapFactory.Options();
                    o.inJustDecodeBounds = true;
                    BitmapFactory.decodeByteArray(raw, 0, raw.length, o);
                    int sample = 1;
                    while (o.outWidth / (sample * 2) >= w && o.outHeight / (sample * 2) >= h) sample *= 2;
                    boolean picture = o.outWidth > 0 && o.outHeight > 0;
                    o = new BitmapFactory.Options();
                    o.inSampleSize = sample;
                    Bitmap b = picture ? BitmapFactory.decodeByteArray(raw, 0, raw.length, o) : null;
                    if (b != null) px = dots(b, w, h);
                }
            } catch (RuntimeException | OutOfMemoryError e) { Log.w(Core.TAG, "a photo can't be shown: " + e); }
            final int[] dots = px;
            core.post(() -> {
                loading.remove(want);
                if (dots == null) { none.add(id); return; }
                int slot = Arrays.asList(holds).indexOf(null);
                for (int i = 0; slot < 0 && i < PICS; i++) if (!used[i]) slot = i;
                if (slot < 0) return;
                holds[slot] = want;
                Core.picture(slot, dots, w, h);
                placed = null; core.redraw = true;
            });
        });
    }

    /** On paper too: the sheet names each photo, and where its bytes are here the real one is printed. */
    String onPaper(String sheet) {
        Matcher m = ON_PAPER.matcher(sheet);
        StringBuffer out = new StringBuffer();
        long room = 24L << 20;
        while (m.find()) {
            byte[] b = room > 0 ? opened(m.group(2)) : null;
            String kind = b == null || b.length < 4 ? null : (b[0] & 255) == 0xff && (b[1] & 255) == 0xd8 ? "image/jpeg" : (b[0] & 255) == 0x89 && b[1] == 'P' ? "image/png" : null;
            if (kind != null) room -= b.length;
            m.appendReplacement(out, Matcher.quoteReplacement(kind == null ? m.group() : m.group(1) + "data:" + kind + ";base64," + Base64.encodeToString(b, Base64.NO_WRAP)));
        }
        m.appendTail(out);
        return out.toString();
    }

    /** A new start after the key was lost: what was sealed with it can't be read by anybody, so it goes. */
    void forget() {
        work.execute(() -> {
            File[] all = dir.listFiles();
            if (all != null) for (File f : all) f.delete();
            synchronized (this) { key = null; }
        });
    }
}
