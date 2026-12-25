package os.heme;

import android.Manifest;
import android.annotation.TargetApi;
import android.app.ActivityManager;
import android.app.KeyguardManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.system.Os;
import android.system.OsConstants;
import android.util.Log;
import android.view.Surface;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileDescriptor;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/** The kernel and its thread. There is one for the whole process, so a new Activity finds everything as it was. */
final class Core implements Runnable {
    static final String TAG = "Heme";
    static final int KEY = 0, POINTER = 1, RESIZE = 2, NOTE = 3, JOIN = 4, LINKED = 5, LINK_IN = 6, NET_IN = 7, REPLY = 8, HEAR = 9, JOB_IN = 10, UNLOCKED = 11, NOW = 12, BATTERY = 13, STRAIN = 14, RANG = 15, MEDIA_IN = 16, LEAVING = 17;
    private static final int SAVE = 0, DIAL = 1, LINK_OUT = 2, NET_OUT = 3, OUTBOX = 4, PLAY = 5, JOB_OUT = 6, TEXT = 7, LOG = 8, RINGS = 9, OPEN = 10, PARTS = 11, SHEET = 12, MEDIA_OUT = 13, PICTURES = 14;
    private static final int WANT_SAVE = 1, WANT_MODEL = 2, WANT_OFF = 4, DREW = 8, WANT_DIAL = 16, WANT_LINK = 32, WANT_NET = 64, WANT_LISTEN = 128, WANT_PLAY = 256, WANT_JOB = 512, WANT_UNLOCK = 1024, RINGING = 4096, WANT_RINGS = 8192, WANT_OPEN = 16384, WANT_MEDIA = 65536;
    private static final int NET = 2, MICROPHONE = 32, SPEAKER = 64, LOCK = 128, LETTERS = 2048, CLOSED = 4096, BROWSER = 8192, PHONE = 16384, CAMERA = 32768, SHARE = 65536, PRINT = 8388608, MEDIA = 16777216, MEDIA_CAMERA = 33554432, AWAKE = 67108864, MEANING = 134217728; // powers
    static final int TEST = -1; // the kernel a test speaks for
    private static final long FOREVER = Long.MAX_VALUE;

    static { System.loadLibrary("heme"); }
    private static native boolean boot(byte[] saved, byte[] name);
    private static native int start(int powers, byte[] seed, long wall, int zone, int cols, int rows, boolean crashed, boolean round);
    static native boolean knowsRound();
    private static native boolean call(int what, int a, int b, int c, byte[] data);
    private static native byte[] take(int what);
    private static native int tick(long now);
    private static native int rest();
    private static native int letters();
    /** A cell's width on a glass `wide` pixels across, when the person wants letters of this size, 0 to 2. */
    static native int wide(int cell, int size, int wide);
    private static native int draw(Surface s, int left, int top, int cell, int most, boolean all);
    private static native int typing(int x, int y);
    private static native String why();
    /** A photo as Android decoded it, for one of a few places over the kernel's picture, and where that place is now
     *  with the parts of it to be seen: x, y, width and height of each, one after another. */
    static native void picture(int slot, int[] dots, int w, int h);
    static native void place(int slot, int x, int y, int[] parts);

    /** What the Activity does for the kernel. Called on the main thread. */
    interface Host {
        void off();
        void hopeless();
        /** The ledger is sealed and its key is gone. Offers to start over. */
        void locked();
        /** Asks the person for the microphone and answers with `microphone`. */
        void askMicrophone();
        /** Asks for the device's own lock and answers with `unlocked`. */
        void unlock(int life);
        /** Asks the person for notifications and answers with `mayRing`. */
        void askNotifications();
        /** Shows an address in the app for it. */
        void open(String address);
        /** Hands a sheet, a page of its own made only of text, to Android's printing. */
        void print(String sheet);
        /** Shows Android's own chooser for the person's files ("photo", "sound"), or its camera ("camera"), and answers with `media.chosen`. */
        void choose(String what);
        /** The prompt was tapped. */
        void type();
        /** A call began or ended. Meanwhile the screen stays on, since turning it off hangs up. */
        void calling(boolean on);
        /** The person wants larger or smaller letters, see `size`. */
        void letters();
        /** What is on the screen, for a screen reader. */
        void words(String all);
    }
    /** Something that records until it is closed, and gives what it hears to `heard`. */
    interface Mic { void close(); }
    interface MicMaker { Mic open(Core core) throws Exception; }

    private static Core one;
    static synchronized Core of(Context c) {
        if (one == null) one = new Core(c.getApplicationContext());
        return one;
    }

    private final Context app;
    private final File ledger;
    private volatile boolean locked; // the ledger is sealed and can't be opened, so nothing is written
    private final LinkedBlockingQueue<Runnable> inbox = new LinkedBlockingQueue<>();
    private final ExecutorService disk = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());
    final Web web = new Web(this);
    /** The person's photos and sound, on Android 6 and later. */
    final Media media;
    /** Android's own ears and voice. Their answers come back here, and a voice that could not start is no power any more. */
    final Speech speech;
    volatile Host host;

    // Shared with the main thread, which may take the Surface away at any moment.
    private final Object glass = new Object();
    private Surface surface;

    // The rest belongs to the kernel's thread.
    int cols, rows, cell, left, top, most;
    boolean round, shown, running, stopped, redraw = true;
    /** Somebody can see and hear the kernel, so nothing else has to ring. */
    static volatile boolean inSight;
    private long visit; // until when a kernel that nobody sees runs, or 0
    private boolean kept; // Keep holds one quiet connection to the hub while nobody sees Heme
    private final java.util.ArrayList<Runnable> visitors = new java.util.ArrayList<>();
    private boolean ringing, asking;
    private String invited = "";
    private long shookAt;
    private long next, writeAt = FOREVER, wrote, skew;
    int zone, restarts;
    private final AtomicReference<byte[]> unsaved = new AtomicReference<>();
    private boolean told;
    int life; // which kernel this is, so an answer for the one before a restart is dropped
    Link link;
    private String dialed = "", hub = "";
    MicMaker microphone = Ear::new; // a test puts a file here
    private Mic mic;
    private Mouth mouth;
    private boolean listening, asked, talked; // asked: this listening gets no microphone, or not yet
    private long playUntil, wordsAt = FOREVER;
    private long endAt; // when a press ends the listening, or 0
    private long hideAt; // when a call that nobody looks at ends, or 0
    private long goAt; // when the circle is left after Heme went out of sight, or 0
    private boolean calling; // as of the last look, once a second
    private long callLook, strainAt, batteryAt;
    volatile int size; // of the letters, 0 to 2
    volatile boolean logs; // only a test turns this on
    long heard, played; // bytes
    int powers;
    private String said = "";
    private final Meaning meaning;
    private final boolean canMean;
    private boolean forText; // whether the finger came down on something text goes into
    private int readEvery;

    private Core(Context app) {
        this.app = app;
        ledger = new File(app.getFilesDir(), "ledger");
        media = Seal.can() ? new Media(app, this) : null;
        speech = new Speech(app, (id, ok, words) -> post(() -> {
            if (!running) return;
            tell(JOB_IN, id, ok ? 1 : 0, 0, words.getBytes(StandardCharsets.UTF_8));
            if (!ok && running && powers != powersNow()) renew();
        }));
        // The meaning of a sentence, from a model on the device, once the person said yes (Meaning.java).
        canMean = Meaning.can(app);
        meaning = new Meaning(app, (mine, id, ok, text) -> post(() -> { if (running && mine == life) tell(JOB_IN, id, ok ? 1 : 0, 0, text.getBytes(StandardCharsets.UTF_8)); }));
        // The kernel's calls go deep, and the usual 1 MB is not much for that.
        new Thread(null, this, "kernel", 8 << 20).start();
    }

    void post(Runnable r) { inbox.add(r); }

    /** An event for the kernel, from any thread. */
    void send(int what, int a, int b, int c, byte[] data) { post(() -> { if (running) tell(what, a, b, c, data); }); }
    /** A finger: 0 down, 1 moved, 2 up. */
    void point(int kind, int x, int y, boolean tap) { point(kind, x, y, tap, false); }
    /** With `under`, another app lies over Heme there. It could hide what Heme asks, so no question is answered that way. */
    void point(int kind, int x, int y, boolean tap, boolean under) {
        post(() -> {
            if (!running) return;
            if (under && (typing(x, y) & 8) != 0) { if (kind != 0) tell(POINTER, 3, x, y, null); else tell(NOTE, 0, 0, 0, "Another app lies over the screen. Close it, then answer.".getBytes(StandardCharsets.US_ASCII)); return; }
            if (kind == 1) { tell(POINTER, 1, x, y, null); return; }
            if (kind == 0) { talked = false; forText = (typing(x, y) & 1) != 0; }
            tell(POINTER, kind, x, y, null);
            // At once: what a press starts, such as listening, must not wait for the next picture.
            if (shown && !stopped && running) step();
            if (tap && !talked && forText) main.post(() -> { if (host != null) host.type(); });
        });
    }
    void answer(int life, int id, int status, byte[] body) {
        if (life == TEST) { Log.i(TAG, "HEME web status=" + status + " bytes=" + body.length + " " + text(body).substring(0, Math.min(60, body.length)).replace('\n', ' ')); return; } // asked by a test
        post(() -> { if (running && life == this.life) tell(NET_IN, id, status, 0, body); });
    }
    void key(int code, int mods) { send(KEY, code, mods, 0, null); }

    /** The size of everything, in pixels and cells. */
    void shape(int cols, int rows, int cell, int left, int top, int most, boolean round) {
        post(() -> {
            boolean cells = cols != this.cols || rows != this.rows;
            this.cols = cols; this.rows = rows; this.cell = cell; this.left = left; this.top = top; this.most = most; this.round = round;
            redraw = true;
            if (running && cells) tell(RESIZE, cols, rows, 0, null);
        });
    }

    void surface(Surface s) {
        synchronized (glass) { surface = s; }
        if (s != null) post(() -> redraw = true);
    }

    void show() {
        post(() -> {
            if (locked) main.post(() -> { if (host != null) host.locked(); }); // each time it comes to the front, until answered
            shown = true; inSight = true; redraw = true; hideAt = goAt = 0;
            Rings.seen(app);
            Keep.check(app);
            calling = false; callLook = 0; // a new Activity isn't told yet
            watchNetwork(true); watchDevice(true);
            if (stopped) { stopped = false; running = false; }
            // The kernel says once where to dial, so after a pause the hub is still known here.
            if (running && !hub.isEmpty()) dial(hub);
            hub = "";
            if (running) tell(LEAVING, 0, 0, 0, null);
            if (running && media != null) media.shown();
        });
    }

    /** In front again: a screen lock may have been set or removed meanwhile, and the kernel is told once what there is. */
    void front() { post(() -> { if (running && !stopped && powers != powersNow()) renew(); }); }

    /** Out of sight. A call goes on for a while, so that the person can look something up. */
    void hide() {
        post(() -> {
            boolean awake = shown && running && !stopped;
            if (awake) tell(LEAVING, 2, 0, 0, null);
            if (shown && inCall()) hideAt = SystemClock.elapsedRealtime() + 30_000;
            // What was in front goes to the person's other devices, and they have to ask for it once: a moment more.
            else if (awake && running && link != null && link.up) { goAt = SystemClock.elapsedRealtime() + 1200; quiet(); step(); }
            else sleep();
        });
    }
    /** Keep what there is, leave the circle for now, and wait until somebody looks again. */
    private void sleep() {
        hideAt = goAt = 0;
        if (shown && running && !stopped) { tell(KEY, Screen.HANG_UP, 0, 0, null); step(); }
        shown = false; inSight = false;
        quiet();
        flush();
        if (!dialed.isEmpty()) hub = dialed;
        hangUp();
        // It was ringing when the person left: from here on Android does it.
        if (ringing) { ringing = false; Rings.call(app, System.currentTimeMillis() - 60_000); }
        watchNetwork(false); watchDevice(false);
        // Android allows the quiet connection to begin only now, right after Heme was seen.
        Keep.check(app);
    }
    /** From Keep: the kernel runs without a screen and stays in the circle, so that a message reaches it. */
    void keep(boolean on) {
        post(() -> {
            if (kept == on) return;
            kept = on;
            if (!on) { if (!shown && visit == 0) { if (!dialed.isEmpty()) hub = dialed; hangUp(); flush(); watchNetwork(false); } return; }
            if (shown) return;
            if (cols == 0) { cols = 40; rows = 40; cell = 20; }
            if (stopped) { stopped = false; running = false; }
            if (!running) begin(false);
            if (!running) return;
            watchNetwork(true);
            if (!hub.isEmpty()) dial(hub);
            hub = "";
            next = 0;
        });
    }
    /**
     * Runs the kernel for a moment without a screen: it hears what was pressed on a notification, says what
     * rings next, and with a circle the other devices hear of it, so they stop ringing too.
     */
    void visit(Runnable done) {
        post(() -> {
            visitors.add(done);
            if (shown) { tellRings(); leave(); return; }
            if (cols == 0) { cols = 40; rows = 40; cell = 20; } // the first Activity says the real size
            if (stopped) { stopped = false; running = false; }
            // With the circle there already, the others still have to hear what was pressed, and an earlier visit isn't cut short.
            visit = Math.max(visit, SystemClock.elapsedRealtime() + (link != null ? 3000 : 500));
            if (!running) begin(false); else tellRings();
            if (!running) { leave(); return; }
            if (!hub.isEmpty()) dial(hub);
            hub = "";
            next = 0;
        });
    }
    private void leave() {
        visit = 0;
        if (!shown && !kept) { if (!dialed.isEmpty()) hub = dialed; hangUp(); }
        thanks();
    }
    private void thanks() {
        flush();
        // Only when the ledger is on the disk: after this Android may end the process.
        for (Runnable r : visitors) disk.execute(r);
        visitors.clear();
    }
    private void tellRings() { for (String s : Rings.said(app)) if (running) tell(RANG, 0, 0, 0, s.getBytes(StandardCharsets.UTF_8)); }
    /** The person answered Android's question about notifications. */
    void mayRing(boolean answered) {
        post(() -> {
            asking = false;
            if (!answered) return; // the question was taken away, so it comes again with the next reminder
            Rings.asked(app);
            if (!running || stopped) return;
            if (powers != powersNow()) renew();
            if (running && (powers & CLOSED) == 0) tell(RANG, 0, 0, 0, "no".getBytes(StandardCharsets.US_ASCII));
        });
    }
    private boolean awake() { return (shown || visit != 0 || kept) && cols > 0 && !stopped; }

    /** The kernel shows a call in its first row, whatever else is there: "● 0:12" or "○ 0:12 muted".
     *  THE PLACE TO CHANGE when it says so itself. */
    private boolean inCall() { return running && !stopped && (typing(0, 0) & 2) != 0; }

    /** A link. One that opened Heme is here before the kernel runs, and waits for it. */
    void join(String invitation) { post(() -> { invited = invitation; if (running && !stopped) join(); }); }
    private void join() { String s = invited; invited = ""; if (!s.isEmpty()) tell(JOIN, 0, 0, 0, s.getBytes(StandardCharsets.UTF_8)); }

    @Override public void run() {
        android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_DISPLAY);
        String name = "Android " + (Build.MODEL == null ? "" : Build.MODEL.replaceAll("[^ -~]", ""));
        byte[] kept = Seal.open(read());
        // What can't be opened is never written over: Heme starts empty, keeps nothing and says why.
        if (kept == null) { locked = true; kept = new byte[0]; Log.e(TAG, "the ledger is sealed and can't be opened"); }
        if (!boot(kept, name.getBytes(StandardCharsets.US_ASCII))) throw new OutOfMemoryError("no room for the kernel");
        for (;;) {
            try {
                long wait = Math.min(awake() ? next : FOREVER, writeAt);
                if (wait != FOREVER) wait -= SystemClock.elapsedRealtime();
                Runnable r = wait == FOREVER ? inbox.take() : wait > 0 ? inbox.poll(wait, TimeUnit.MILLISECONDS) : inbox.poll();
                // The kernel measures presses and limits by the time, and its last tick may be long ago.
                if (r != null && awake() && running) { long now = SystemClock.elapsedRealtime(); tell(NOW, (int) now, (int) (now >> 32), 0, null); }
                for (; r != null; r = inbox.poll()) r.run();
            } catch (InterruptedException e) { continue; }
            if (SystemClock.elapsedRealtime() >= writeAt) flush();
            if (!awake()) { if (visit != 0) leave(); continue; }
            if (!running) begin(false);
            if (running) step();
        }
    }

    private static int zoneNow() { return TimeZone.getDefault().getOffset(System.currentTimeMillis()) / 60000; }

    private void begin(boolean crashed) {
        byte[] seed = new byte[32];
        new SecureRandom().nextBytes(seed);
        long wall = System.currentTimeMillis();
        zone = zoneNow();
        skew = wall - SystemClock.elapsedRealtime();
        quiet();
        powers = powersNow();
        int was = start(powers, seed, wall + zone * 60000L, zone, cols, rows, crashed, round);
        if (was < 0) {
            Log.e(TAG, "the kernel can't start: " + why());
            running = false; stopped = true;
            main.post(() -> { if (host != null) host.hopeless(); });
            return;
        }
        if (was == 2 && !crashed) ledger.renameTo(new File(ledger.getPath() + ".damaged"));
        life++;
        running = true; redraw = true; next = 0; dialed = ""; hub = ""; endAt = 0; listening = false; strainAt = batteryAt = 0;
        tellRings();
        // The phone's language, so that Heme speaks it from the first screen; what the person says wins.
        tell(NOTE, 0, 0, 0, ("@language " + Locale.getDefault().getLanguage()).getBytes(StandardCharsets.US_ASCII));
        if (media != null) media.born();
        join();
    }

    /** Hands something to the kernel. After a trap a new kernel carries on from the ledger. */
    private void tell(int what, int a, int b, int c, byte[] data) { if (!call(what, a, b, c, data)) revive(); }
    private void revive() {
        Log.w(TAG, "the kernel trapped (" + why() + "), restarting it");
        restarts++;
        hangUp();
        begin(true);
    }

    /** The same ledger with a new kernel. */
    void renew() {
        byte[] b = take(SAVE);
        if (b == null) { revive(); return; }
        keep(b);
        hangUp();
        begin(false);
    }

    private void step() {
        long now = SystemClock.elapsedRealtime(), wall = System.currentTimeMillis();
        // The kernel is told the time once and counts from there. When the clock was set, or the
        // device came to another time zone, it starts again from the ledger with the right time.
        if (Math.abs(wall - now - skew) > 10_000 || zoneNow() != zone) {
            renew();
            if (!running) return;
        }
        if (endAt != 0 && now >= endAt) {
            endAt = 0;
            if (listening) { tell(KEY, Screen.TALK, 0, 0, null); tell(KEY, Screen.TALKED, 0, 0, null); }
        }
        look(now);
        int want = tick(now);
        if (want < 0) { revive(); return; }
        if ((want & WANT_SAVE) != 0) { byte[] b = take(SAVE); if (b == null) { revive(); return; } keep(b); }
        if ((want & WANT_DIAL) != 0) { byte[] b = take(DIAL); if (b == null) { revive(); return; } dial(text(b)); }
        if ((want & WANT_LINK) != 0) for (byte[] b; ; ) { b = take(LINK_OUT); if (b == null) { revive(); return; } if (b.length == 0) break; if (link != null) link.send(b); }
        if ((want & WANT_NET) != 0) for (byte[] b; ; ) { b = take(NET_OUT); if (b == null) { revive(); return; } if (b.length == 0) break; web.ask(text(b), life); }
        // No model runs here, so a question that still comes out has no answer.
        if ((want & WANT_MODEL) != 0) { if (take(OUTBOX) == null) { revive(); return; } tell(REPLY, 0, 0, 0, "FAIL There is no model on this device.".getBytes(StandardCharsets.US_ASCII)); }
        if ((want & WANT_JOB) != 0) for (byte[] b; ; ) {
            b = take(JOB_OUT); if (b == null) { revive(); return; } if (b.length == 0) break;
            int id = 0, i = 0;
            for (; i < b.length && b[i] >= '0' && b[i] <= '9'; i++) id = id * 10 + b[i] - '0';
            int nl = i; while (nl < b.length && b[nl] != '\n') nl++;
            String kind = i + 1 < nl ? new String(b, i + 1, nl - i - 1, StandardCharsets.US_ASCII) : "";
            if (kind.equals("meaning") && canMean) meaning.job(life, id, java.util.Arrays.copyOfRange(b, Math.min(nl + 1, b.length), b.length));
            else if (!speech.job(id, kind, java.util.Arrays.copyOfRange(b, Math.min(nl + 1, b.length), b.length)))
                tell(JOB_IN, id, 0, 0, "Android has no helper programs.".getBytes(StandardCharsets.US_ASCII));
        }
        if ((want & WANT_RINGS) != 0) {
            byte[] b = take(RINGS); if (b == null) { revive(); return; }
            if (Rings.heard(app, text(b)) && shown && host != null && !asking) {
                // First why, so that Android's question isn't a surprise.
                asking = true;
                tell(RANG, 0, 0, 0, "why".getBytes(StandardCharsets.US_ASCII));
                main.postDelayed(() -> { if (host != null) host.askNotifications(); else mayRing(false); }, 2500);
            }
        }
        if ((want & WANT_OPEN) != 0) {
            byte[] b = take(OPEN); if (b == null) { revive(); return; }
            // Only for somebody who looks at Heme: nothing opens over another app.
            String at = text(b);
            if (at.equals("print:")) {
                // A sheet waits. It is taken also when nobody looks, so that it can't come out later by surprise.
                byte[] page = take(SHEET);
                if (shown && page != null && page.length > 0) { String sheet = media == null ? text(page) : media.onPaper(text(page)); main.post(() -> { if (host != null) host.print(sheet); }); }
            } else if (shown && b.length > 0) main.post(() -> { if (host != null) host.open(at); });
        }
        if ((want & WANT_MEDIA) != 0) for (byte[] b; ; ) { b = take(MEDIA_OUT); if (b == null) { revive(); return; } if (b.length == 0) break; if (media != null) media.order(b); }
        ringing = (want & RINGING) != 0;
        if (ringing && shown && now - shookAt >= 2500) { shookAt = now; shake(); }
        // Nobody sees this one, and Android already rings for it.
        if ((visit != 0 || kept) && !shown) want &= ~(WANT_PLAY | WANT_LISTEN | WANT_UNLOCK);
        listening = (want & WANT_LISTEN) != 0;
        listen(listening, (want & WANT_PLAY) != 0);
        if (!play((want & WANT_PLAY) != 0, now)) { revive(); return; }
        if ((want & WANT_UNLOCK) != 0) { int mine = life; main.post(() -> { if (host != null) host.unlock(mine); else unlocked(mine, false); }); }
        if ((want & WANT_OFF) != 0) {
            flush(); hangUp(); quiet(); stopped = true;
            main.post(() -> { if (host != null) host.off(); });
            return;
        }
        // Where the person's photos stand, before the picture goes out, so that the real ones go out with it.
        if (media != null && ((want & DREW) != 0 || redraw)) { byte[] b = take(PICTURES); if (b == null) { revive(); return; } media.pictures(text(b), cell, most); }
        if ((want & DREW) != 0 || redraw) synchronized (glass) {
            if (surface != null) {
                int r = draw(surface, left, top, cell, most, redraw);
                if (r < 0) { revive(); return; }
                redraw = r > 0;
            }
        }
        if (logs) for (byte[] b; (b = take(LOG)) != null && b.length > 0; ) Log.i(TAG, text(b).trim());
        if (now - callLook >= 1000 && ((want & (DREW | WANT_LISTEN)) != 0 || calling)) {
            callLook = now;
            boolean on = inCall();
            if (on != calling) { calling = on; main.post(() -> { if (host != null) host.calling(on); }); }
        }
        if (hideAt != 0 && (now >= hideAt || !inCall()) || goAt != 0 && now >= goAt) { sleep(); return; }
        if (readEvery > 0 && wordsAt == FOREVER && (want & DREW) != 0) wordsAt = now + readEvery;
        if (now >= wordsAt) {
            wordsAt = FOREVER;
            byte[] b = running ? take(PARTS) : null;
            String s = b == null ? "" : text(b);
            if (!s.equals(said)) { said = s; main.post(() -> { if (host != null) host.words(s); }); }
        }
        int asks = letters();
        if (asks < 0) { revive(); return; }
        if (asks != size) { size = asks; main.post(() -> { if (host != null) host.letters(); }); }
        if (visit != 0 && now >= visit) {
            if (shown || !Card.isUp()) { leave(); return; }
            // The card over the lock screen keeps the app alive, so it can go away when another device answers.
            thanks(); visit = now + 1000;
        }
        // Until then nothing happens by itself, so the device sleeps.
        int rest = rest();
        if (rest < 0) { revive(); return; }
        next = now + (redraw && surface != null ? 34 : Math.max(rest, 16));
        next = Math.min(next, wordsAt);
        if (endAt != 0) next = Math.min(next, endAt);
        if (hideAt != 0) next = Math.min(next, hideAt);
        if (goAt != 0) next = Math.min(next, goAt);
        if (visit != 0) next = Math.min(next, visit);
    }
    @SuppressWarnings("deprecation")
    private void shake() {
        android.os.Vibrator v = (android.os.Vibrator) app.getSystemService(Context.VIBRATOR_SERVICE);
        if (v == null || !v.hasVibrator()) return;
        long[] how = {0, 400, 200, 400};
        android.media.AudioAttributes alarm = new android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_ALARM).build();
        if (Build.VERSION.SDK_INT >= 26) v.vibrate(android.os.VibrationEffect.createWaveform(how, -1), alarm); else v.vibrate(how, -1, alarm);
    }

    private static String text(byte[] b) { return new String(b, StandardCharsets.UTF_8); }

    // The ledger.

    private byte[] read() {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (FileInputStream in = new FileInputStream(ledger)) {
            byte[] b = new byte[1 << 16];
            for (int n; (n = in.read(b)) > 0 && out.size() < 8 << 20; ) out.write(b, 0, n);
        } catch (java.io.IOException e) { if (ledger.exists()) Log.e(TAG, "the ledger can't be read", e); }
        return out.toByteArray();
    }
    /** Writes at once when the last write is a while ago, and otherwise at most once a second: flash wears out. */
    private void keep(byte[] b) {
        unsaved.set(b);
        long now = SystemClock.elapsedRealtime();
        if (writeAt == FOREVER) writeAt = Math.max(now, wrote + 1000);
        if (now >= writeAt) flush();
    }
    private void flush() {
        writeAt = FOREVER;
        if (unsaved.get() == null) return;
        wrote = SystemClock.elapsedRealtime();
        disk.execute(() -> {
            byte[] b = unsaved.getAndSet(null);
            if (b == null || write(b)) return;
            post(() -> { if (!told && running) { told = true; tell(NOTE, 0, 0, 0, "@keep.disk".getBytes(StandardCharsets.US_ASCII)); } });
        });
    }
    /** A sealed ledger whose key is gone: it is kept aside, never deleted, and a new one begins. */
    void startOver() {
        post(() -> {
            if (!locked) return;
            if (!ledger.renameTo(new File(ledger.getPath() + ".locked-" + System.currentTimeMillis()))) { Log.e(TAG, "the locked ledger can't be put aside"); return; }
            locked = false;
            if (media != null) media.forget();
            if (running) tell(NOTE, 0, 0, 0, "A new start. Join your circle from another of your devices to get your things back.".getBytes(StandardCharsets.US_ASCII));
        });
    }
    /** The old ledger stays whole until the new one is on the disk. */
    private boolean write(byte[] b) {
        if (locked) return true;
        File part = new File(ledger.getPath() + ".new");
        try {
            b = Seal.close(b);
            try (FileOutputStream out = new FileOutputStream(part)) { out.write(b); out.getFD().sync(); }
            Os.rename(part.getPath(), ledger.getPath());
            FileDescriptor dir = Os.open(ledger.getParent(), OsConstants.O_RDONLY, 0);
            try { Os.fsync(dir); } finally { Os.close(dir); }
            return true;
        } catch (Exception e) { Log.e(TAG, "the ledger can't be written", e); return false; }
    }

    // The device itself.

    /** The battery and how the device does, now and then and only when the kernel is awake anyway. */
    private void look(long now) {
        if (batteryAt == 0 || now - batteryAt >= 50_000) {
            batteryAt = now;
            // Without a receiver this only reads what was last said, and nothing wakes us later.
            Intent b = app.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
            int level = b == null ? -1 : b.getIntExtra(BatteryManager.EXTRA_LEVEL, -1), full = b == null ? 0 : b.getIntExtra(BatteryManager.EXTRA_SCALE, 0);
            boolean has = level >= 0 && full > 0 && b.getBooleanExtra(BatteryManager.EXTRA_PRESENT, true);
            tell(BATTERY, percent = has ? Math.min(100, level * 100 / full) : 0, charge = !has ? 0 : b.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0 ? 2 : 1, 0, null);
        }
        if (strainAt == 0 || now - strainAt >= 10_000) {
            strainAt = now;
            // Android fills the memory on purpose, so what counts is how near it is to ending apps.
            ActivityManager.MemoryInfo m = new ActivityManager.MemoryInfo();
            ((ActivityManager) app.getSystemService(Context.ACTIVITY_SERVICE)).getMemoryInfo(m);
            long much = Math.max(m.totalMem / 5, m.threshold * 2);
            memory = m.lowMemory ? 100 : much <= m.threshold ? 0 : (int) Math.max(0, Math.min(100, (much - m.availMem) * 100 / (much - m.threshold)));
            heat = Build.VERSION.SDK_INT >= 29 ? Heat.now((PowerManager) app.getSystemService(Context.POWER_SERVICE)) : 0;
            // Apps aren't told how busy the processor is.
            tell(STRAIN, 0, memory, heat, null);
        }
    }
    int percent, charge, memory, heat;
    @TargetApi(29) private static final class Heat {
        /** Android slows the device down hard at SEVERE, which is a headroom of 1. */
        static int now(PowerManager p) {
            if (p == null) return 0;
            int s = p.getCurrentThermalStatus(), h = s <= PowerManager.THERMAL_STATUS_NONE ? 0 : s == PowerManager.THERMAL_STATUS_LIGHT ? 40 : s == PowerManager.THERMAL_STATUS_MODERATE ? 70 : s == PowerManager.THERMAL_STATUS_SEVERE ? 90 : 100;
            float room = Build.VERSION.SDK_INT >= 30 ? p.getThermalHeadroom(0) : Float.NaN; // NaN when it isn't known
            return room > 0.7f ? Math.max(h, (int) Math.min(100, (room - 0.7f) * 300)) : h;
        }
    }

    private BroadcastReceiver device;
    private void watchDevice(boolean on) {
        if (on == (device != null)) return;
        if (!on) { app.unregisterReceiver(device); device = null; return; }
        device = new BroadcastReceiver() {
            @Override public void onReceive(Context c, Intent i) {
                boolean dark = Intent.ACTION_SCREEN_OFF.equals(i.getAction());
                // A device that somebody put away must not go on listening. A new time is seen by the next step.
                post(() -> { if (dark && running) { tell(KEY, Screen.HANG_UP, 0, 0, null); if (hideAt != 0) sleep(); } });
            }
        };
        IntentFilter f = new IntentFilter(Intent.ACTION_SCREEN_OFF);
        f.addAction(Intent.ACTION_TIME_CHANGED); f.addAction(Intent.ACTION_TIMEZONE_CHANGED);
        app.registerReceiver(device, f); // only the system sends these
    }

    // The screen as text.

    /** Gives what is on the screen to the Activity from now on, at most once in so many ms; 0 is never. */
    void read(int every) { post(() -> { readEvery = every; said = ""; wordsAt = every > 0 ? 0 : FOREVER; }); }
    String words() { byte[] b = running ? take(TEXT) : null; return b == null ? "" : text(b); }

    // Sound and the screen lock.

    private int powersNow() {
        PackageManager has = app.getPackageManager();
        KeyguardManager lock = (KeyguardManager) app.getSystemService(Context.KEYGUARD_SERVICE);
        // On a watch every letter more counts, so there they stay as they are.
        return NET | (round || has.hasSystemFeature(PackageManager.FEATURE_WATCH) ? 0 : LETTERS)
            | (has.hasSystemFeature(PackageManager.FEATURE_MICROPHONE) ? MICROPHONE : 0)
            | (has.hasSystemFeature(PackageManager.FEATURE_AUDIO_OUTPUT) ? SPEAKER : 0)
            | (lock != null && (Build.VERSION.SDK_INT >= 23 ? lock.isDeviceSecure() : lock.isKeyguardSecure()) ? LOCK : 0)
            | (Rings.closed(app) ? CLOSED : 0)
            // Keep can hold a quiet connection for messages; a television is never far from its cable and has no use for it.
            | (has.hasSystemFeature(PackageManager.FEATURE_LEANBACK) ? 0 : AWAKE)
            | (opens(has, new Intent(Intent.ACTION_VIEW, Uri.parse("https://example.org/")).addCategory(Intent.CATEGORY_BROWSABLE)) ? BROWSER : 0)
            | (has.hasSystemFeature(PackageManager.FEATURE_TELEPHONY) && opens(has, new Intent(Intent.ACTION_DIAL)) ? PHONE : 0)
            | (opens(has, new Intent(MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA)) ? CAMERA : 0)
            | (opens(has, new Intent(Intent.ACTION_SEND).setType("text/plain")) ? SHARE : 0)
            // Android's printing, with whatever printers its print services find. A watch has none.
            | (has.hasSystemFeature("android.software.print") ? PRINT : 0)
            // Photos and sound of the person's own are kept sealed here; the camera is whatever app the device has for it.
            | (media != null ? MEDIA | (opens(has, new Intent(MediaStore.ACTION_IMAGE_CAPTURE)) ? MEDIA_CAMERA : 0) : 0)
            | (canMean ? MEANING : 0)
            | speech.powers();
    }
    private static boolean opens(PackageManager has, Intent i) { return has.resolveActivity(i, PackageManager.MATCH_DEFAULT_ONLY) != null; }

    /** The microphone is open exactly while the kernel listens, so Android's own mark for it tells the truth. */
    private void listen(boolean on, boolean playing) {
        if (!on) { asked = false; if (mic != null) { mic.close(); mic = null; } return; }
        talked = true;
        if (mic != null || asked) return;
        // What is still in the speaker would be heard as well. In a call the kernel wants both, and knows its own voice.
        if (mouth != null && !playing) { mouth.hush(); mouth = null; }
        // Android asks the person, once, when they first want to talk.
        if (app.checkCallingOrSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            asked = true;
            // First why, in the person's language, so that Android's question isn't a surprise.
            tell(NOTE, 0, 0, 0, "@hear.why".getBytes(StandardCharsets.US_ASCII));
            main.postDelayed(() -> { if (host != null) host.askMicrophone(); }, 2000);
            return;
        }
        try { mic = microphone.open(this); }
        catch (Exception e) { Log.w(TAG, "no microphone", e); asked = true; post(() -> deaf("The microphone can't be used. Does another app have it?")); }
    }
    /** What the person said to Android's question. If the kernel still listens, the microphone opens now. */
    void microphone(boolean yes) { post(() -> {
        if (yes) {
            asked = false;
            // Heme gave up while the person was still reading the question. They meant to talk, so a tap begins it again.
            if (!listening && running) { tell(KEY, Screen.TALK, 0, 0, null); tell(KEY, Screen.TALKED, 0, 0, null); }
        } else deaf("Allow the microphone for Heme in Android's settings.");
    }); }
    private void deaf(String why) {
        if (mic != null) { mic.close(); mic = null; }
        asked = true;
        // The kernel ends its listening or its call, and says why.
        if (running) tell(NOTE, 0, 0, 0, ("@hear.fails " + why).getBytes(StandardCharsets.US_ASCII));
    }
    /**
     * Closes the microphone now, and tells the kernel. Letting go ends its listening. If the press was so
     * short that it was a tap, it began a call, which ends here too, or in a letter a listening without a
     * hand, which a second press ends a little later.
     */
    private void endTalk() {
        if (!listening || !running) return;
        if (mic != null) { mic.close(); mic = null; }
        asked = true;
        tell(KEY, Screen.TALKED, 0, 0, null);
        tell(KEY, Screen.HANG_UP, 0, 0, null);
        if (endAt == 0) endAt = SystemClock.elapsedRealtime() + 600;
    }
    /** 16-bit mono at 16,000 a second. */
    void heard(Mic from, byte[] pcm) {
        post(() -> {
            if (from == mic && running) { heard += pcm.length; tell(HEAR, 0, 0, 0, pcm); }
            java.util.Arrays.fill(pcm, (byte) 0);
        });
    }
    void lost(Mic from) { post(() -> { if (from == mic) { mic.close(); mic = null; asked = true; deaf("The microphone was taken away."); } }); }

    /** Takes sound from the kernel only a fifth of a second before its time, so that it ends soon after the kernel does. */
    private boolean play(boolean on, long now) {
        if (!on) { if (mouth != null) { mouth.end(); mouth = null; } playUntil = 0; return true; }
        while (playUntil - now < 200) {
            byte[] b = take(PLAY);
            if (b == null) return false;
            if (b.length == 0) break;
            if (mouth != null && mouth.bell != ringing) { mouth.end(); mouth = null; }
            if (mouth == null) mouth = new Mouth(app, ringing);
            mouth.say(b);
            played += b.length;
            playUntil = Math.max(playUntil, now + 40) + b.length / 48;
        }
        return true;
    }
    /** No sound in or out from here on. */
    private void quiet() { listen(false, false); if (mouth != null) { mouth.hush(); mouth = null; } playUntil = 0; speech.quiet(); }
    /** Something covers Heme, so it stops listening, and must not begin again by itself. If that is
     *  the question about the microphone, the listening waits for the answer. A call goes on. */
    void covered() { post(() -> { if (!asked && !inCall()) endTalk(); }); }

    /** An answer for a kernel that is gone doesn't count. */
    void unlocked(int life, boolean yes) { post(() -> { if (running && life == this.life) tell(UNLOCKED, yes ? 1 : 0, 0, 0, null); }); }

    // The circle.

    private void dial(String at) {
        if (at.equals(dialed)) return;
        hangUp();
        dialed = at;
        if (at.isEmpty() || !shown && visit == 0 && !kept) return;
        link = new Link(this, at);
        // The circle needs a little longer than the kernel alone, and Android gives ten seconds at most.
        if (visit != 0) visit = Math.max(visit, SystemClock.elapsedRealtime() + 6000);
    }
    void hangUp() {
        Link l = link;
        link = null; dialed = "";
        if (l != null) { l.close(); if (l.up && running) { l.up = false; tell(LINKED, 0, 0, 0, null); } }
    }
    /** From the link's threads, already on ours. */
    void linked(Link l, boolean up) { if (l == link && l.up != up) { l.up = up; Log.i(TAG, up ? "linked" : "unlinked"); if (running) tell(LINKED, up ? 1 : 0, 0, 0, null); } }
    void frame(Link l, byte[] b) {
        if (l != link || !l.up) return;
        if (l.echo) { l.send(b); return; }
        if (running) tell(LINK_IN, 0, 0, 0, b);
    }

    private Object watching;
    private Network over;
    private void watchNetwork(boolean on) {
        ConnectivityManager net = (ConnectivityManager) app.getSystemService(Context.CONNECTIVITY_SERVICE);
        if (net == null || on == (watching != null)) return;
        if (!on) { net.unregisterNetworkCallback((ConnectivityManager.NetworkCallback) watching); watching = null; over = null; return; }
        ConnectivityManager.NetworkCallback cb = new ConnectivityManager.NetworkCallback() {
            @Override public void onAvailable(Network n) {
                post(() -> {
                    // A connection made over the network of before is dead, even if nothing says so.
                    boolean moved = Build.VERSION.SDK_INT >= 24 && over != null && !over.equals(n);
                    over = n;
                    if (link != null) link.retry(moved);
                });
            }
            @Override public void onLost(Network n) { post(() -> { if (n.equals(over)) { over = null; if (link != null) link.retry(true); } }); }
        };
        try {
            if (Build.VERSION.SDK_INT >= 24) net.registerDefaultNetworkCallback(cb);
            else net.registerNetworkCallback(new NetworkRequest.Builder().addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build(), cb);
            watching = cb;
        } catch (RuntimeException e) { Log.w(TAG, "no news about the network", e); }
    }
}
