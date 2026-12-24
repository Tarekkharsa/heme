package os.heme;

import android.content.Intent;
import android.os.Build;
import android.os.SystemClock;
import android.util.Log;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import java.io.DataInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

/** What tools/android_test.py needs, asked for with extras of an intent. Only in heme-debug.apk. */
final class Hooks {
    private static native long selftest();

    static void handle(Intent i, Core core, Screen screen) {
        if (i.getBooleanExtra("selftest", false)) test(core);
        if (i.getBooleanExtra("state", false)) describe(core);
        String at = i.getStringExtra("echo"), url = i.getStringExtra("fetch"), steps = i.getStringExtra("edit"), sound = i.getStringExtra("mic");
        if (at != null) echo(core, at);
        if (url != null) core.web.ask("1\n" + url, Core.TEST);
        if (steps != null) edit(screen, steps);
        if (i.hasExtra("round")) { screen.asRound = i.getBooleanExtra("round", false); screen.measureCells(); }
        if (i.hasExtra("log")) core.logs = i.getBooleanExtra("log", false);
        if (i.hasExtra("speech")) { core.speech.off = !i.getBooleanExtra("speech", true); core.front(); }
        if (sound != null) core.post(() -> core.microphone = c -> new Tape(c, new File(screen.getContext().getFilesDir(), sound)));
        if (i.hasExtra("out")) ((Core.Host) screen.getContext()).open(i.getStringExtra("out"));
        if (i.hasExtra("press")) press(screen, i.getStringExtra("press"));
        if (i.hasExtra("words")) watch(core, new File(screen.getContext().getFilesDir(), "screen.txt"));
        if (i.getBooleanExtra("opened", false)) opened(screen.getContext().getFilesDir());
        if (i.getBooleanExtra("forget", false)) forget();
        if (core.media != null) media(i, core.media, screen.getContext().getFilesDir());
        if (i.hasExtra("meaningfrom")) Meaning.from = i.getStringExtra("meaningfrom"); // the model's files from a test's server
    }

    /** Photos and sound without Android's chooser: "choose" names files beside the ledger that the person chooses the next
     *  times Heme asks ("" is Android's own chooser again), "show" writes what is kept under an id beside the ledger as
     *  media.opened, "tunekey" is a button of the lock screen, and "tune" says what plays. */
    private static void media(Intent i, Media m, File dir) {
        String names = i.getStringExtra("choose");
        if (names != null) {
            java.util.ArrayList<android.net.Uri> all = new java.util.ArrayList<>();
            for (String n : names.split(",")) if (!n.isEmpty()) all.add(android.net.Uri.fromFile(new File(dir, n)));
            m.instead = names.isEmpty() ? null : what -> all;
            Log.i(Core.TAG, "HEME chooses " + all.size());
        }
        String id = i.getStringExtra("show"), key = i.getStringExtra("tunekey");
        if (id != null) {
            byte[] b = m.opened(id);
            try (FileOutputStream out = new FileOutputStream(new File(dir, "media.opened"))) { out.write(b == null ? new byte[0] : b); } catch (IOException e) { Log.i(Core.TAG, "HEME media: " + e); }
            File kept = new File(new File(dir, "media"), id);
            Log.i(Core.TAG, "HEME media " + (b == null ? -1 : b.length) + " sealed=" + kept.length());
        }
        if (key != null) new android.os.Handler(android.os.Looper.getMainLooper()).post(() -> m.tune.key(key));
        if (i.getBooleanExtra("tune", false)) new android.os.Handler(android.os.Looper.getMainLooper()).post(() -> Log.i(Core.TAG, "HEME tune " + m.tune.describe()));
    }

    /** What the sealed ledger holds, beside it as ledger.opened, or "locked" when it can't be opened. */
    private static void opened(File dir) {
        try (FileInputStream in = new FileInputStream(new File(dir, "ledger")); FileOutputStream out = new FileOutputStream(new File(dir, "ledger.opened"))) {
            byte[] b = new byte[in.available() + (1 << 16)]; int n = 0;
            for (int r; (r = in.read(b, n, b.length - n)) > 0; ) { n += r; if (n == b.length) b = java.util.Arrays.copyOf(b, b.length * 2); }
            byte[] plain = Seal.open(java.util.Arrays.copyOf(b, n));
            out.write(plain == null ? "locked".getBytes(StandardCharsets.US_ASCII) : plain);
            Log.i(Core.TAG, "HEME opened " + (plain == null ? -1 : plain.length));
        } catch (IOException e) { Log.i(Core.TAG, "HEME opened: " + e); }
    }
    /** The key goes, as when a phone's Keystore was reset. */
    private static void forget() {
        try { java.security.KeyStore k = java.security.KeyStore.getInstance("AndroidKeyStore"); k.load(null); k.deleteEntry("heme-ledger"); Log.i(Core.TAG, "HEME forgot the key"); }
        catch (Exception e) { Log.i(Core.TAG, "HEME forget: " + e); }
    }

    /** A file in place of the microphone, as fast as a voice. The real one stays closed. */
    private static final class Tape extends Thread implements Core.Mic {
        private final Core core; private final File file; private volatile boolean open = true;
        Tape(Core core, File file) { this.core = core; this.file = file; start(); }
        @Override public void run() {
            Log.i(Core.TAG, "HEME mic open");
            try (DataInputStream in = new DataInputStream(new FileInputStream(file))) {
                while (open) { byte[] b = new byte[1280]; in.readFully(b); core.heard(this, b); sleep(40); }
            } catch (IOException | InterruptedException e) { Log.i(Core.TAG, "HEME mic: " + e); }
        }
        @Override public void close() { open = false; Log.i(Core.TAG, "HEME mic closed"); }
    }

    private static void test(Core core) {
        core.post(() -> {
            long t = SystemClock.elapsedRealtime();
            String h = Long.toHexString(selftest());
            Log.i(Core.TAG, "HEME selftest " + h + " in " + (SystemClock.elapsedRealtime() - t) + " ms " + Build.SUPPORTED_ABIS[0]);
            core.hangUp();
            core.running = false; // the self-test used the kernel's memory
        });
    }
    private static void describe(Core c) {
        c.post(() -> Log.i(Core.TAG, "HEME state cols=" + c.cols + " rows=" + c.rows + " cell=" + c.cell + " left=" + c.left + " top=" + c.top + " restarts=" + c.restarts + " running=" + (c.running && c.shown && !c.stopped)
            + " round=" + c.round + " zone=" + c.zone + " life=" + c.life + " heard=" + c.heard + " played=" + c.played + " powers=" + c.powers + " battery=" + c.percent + "/" + c.charge + " strain=" + c.memory + "/" + c.heat + " linked=" + (c.link != null && c.link.up)));
    }
    /** Dials a server that isn't a circle, says hello and sends back whatever comes. */
    private static void echo(Core core, String at) {
        core.post(() -> {
            core.hangUp();
            byte[] hello = new byte[37];
            System.arraycopy("HEME1".getBytes(StandardCharsets.US_ASCII), 0, hello, 0, 5);
            Link l = new Link(core, at);
            l.echo = true; l.hello = hello;
            core.link = l;
        });
    }
    /** Edits as a soft keyboard would: "c" composes, "t" commits, "d" deletes before the cursor, "e" is the action key. */
    private static void edit(Screen screen, String steps) {
        InputConnection k = screen.onCreateInputConnection(new EditorInfo());
        for (String step : steps.split("\\|")) {
            String s = step.substring(1);
            switch (step.charAt(0)) {
                case 'c': k.setComposingText(s, 1); break;
                case 't': k.commitText(s, 1); break;
                case 'd': k.deleteSurroundingText(Integer.parseInt(s), 0); break;
                case 'e': k.performEditorAction(EditorInfo.IME_ACTION_GO); break;
            }
        }
    }
    /** As TalkBack does it: finds a thing by its words, goes to it and activates it. */
    private static void press(Screen s, String words) {
        android.view.accessibility.AccessibilityNodeProvider p = s.getAccessibilityNodeProvider();
        for (int id = 1; id < 3000; id++) {
            android.view.accessibility.AccessibilityNodeInfo n = p.createAccessibilityNodeInfo(id);
            if (n == null || !words.contentEquals(n.getText()) || !n.isClickable()) continue;
            boolean went = p.performAction(id, android.view.accessibility.AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS, null), did = p.performAction(id, android.view.accessibility.AccessibilityNodeInfo.ACTION_CLICK, null);
            Log.i(Core.TAG, "HEME pressed " + n.getClassName() + " " + went + " " + did);
            return;
        }
        Log.i(Core.TAG, "HEME pressed nothing");
    }
    private static boolean watching;
    /** Keeps the screen as text in a file. Asking through an intent instead would take a held finger away. */
    private static void watch(Core core, File f) {
        if (watching) return;
        watching = true;
        new Thread(() -> { for (String[] was = {null}; ; SystemClock.sleep(400)) core.post(() -> { String s = core.words(); if (!s.equals(was[0])) write(f, was[0] = s); }); }, "watch").start();
    }
    private static void write(File f, String s) {
        try (FileOutputStream out = new FileOutputStream(f.getPath() + ".new")) { out.write(s.getBytes(StandardCharsets.UTF_8)); }
        catch (IOException e) { Log.w(Core.TAG, "no text", e); }
        new File(f.getPath() + ".new").renameTo(f);
    }
}
