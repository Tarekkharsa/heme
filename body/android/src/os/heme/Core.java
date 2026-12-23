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
import android.os.BatteryManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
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
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Pattern;

/** The kernel and its thread. There is one for the whole process, so a new Activity finds everything as it was. */
final class Core implements Runnable {
    static final String TAG = "Heme";
    static final int KEY = 0, POINTER = 1, RESIZE = 2, NOTE = 3, JOIN = 4, LINKED = 5, LINK_IN = 6, NET_IN = 7, REPLY = 8, HEAR = 9, JOB_IN = 10, UNLOCKED = 11, NOW = 12, BATTERY = 13, STRAIN = 14;
    private static final int SAVE = 0, DIAL = 1, LINK_OUT = 2, NET_OUT = 3, OUTBOX = 4, PLAY = 5, JOB_OUT = 6, TEXT = 7, LOG = 8;
    private static final int WANT_SAVE = 1, WANT_MODEL = 2, WANT_OFF = 4, DREW = 8, WANT_DIAL = 16, WANT_LINK = 32, WANT_NET = 64, WANT_LISTEN = 128, WANT_PLAY = 256, WANT_JOB = 512, WANT_UNLOCK = 1024;
    private static final int NET = 2, MICROPHONE = 32, SPEAKER = 64, LOCK = 128; // powers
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
    private static native int draw(Surface s, int left, int top, int cell, int most, boolean all);
    private static native String why();

    /** What the Activity does for the kernel. Called on the main thread. */
    interface Host {
        void off();
        void hopeless();
        /** Asks the person for the microphone and answers with `microphone`. */
        void askMicrophone();
        /** Asks for the device's own lock and answers with `unlocked`. */
        void unlock(int life);
        /** The prompt was tapped. */
        void type();
        /** A call began or ended. Meanwhile the screen stays on, since turning it off hangs up. */
        void calling(boolean on);
        /** The screen as text, for a screen reader. */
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
    private final LinkedBlockingQueue<Runnable> inbox = new LinkedBlockingQueue<>();
    private final ExecutorService disk = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());
    final Web web = new Web(this);
    volatile Host host;

    // Shared with the main thread, which may take the Surface away at any moment.
    private final Object glass = new Object();
    private Surface surface;

    // The rest belongs to the kernel's thread.
    int cols, rows, cell, left, top, most;
    boolean round, shown, running, stopped, redraw = true;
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
    private boolean calling; // as of the last look, once a second
    private long callLook, strainAt, batteryAt;
    volatile boolean logs; // only a test turns this on
    long heard, played; // bytes
    int powers;
    private String said = "", under = ""; // the screen when the finger came down
    private int readEvery;

    private Core(Context app) {
        this.app = app;
        ledger = new File(app.getFilesDir(), "ledger");
        // The kernel's calls go deep, and the usual 1 MB is not much for that.
        new Thread(null, this, "kernel", 8 << 20).start();
    }

    void post(Runnable r) { inbox.add(r); }

    /** An event for the kernel, from any thread. */
    void send(int what, int a, int b, int c, byte[] data) { post(() -> { if (running) tell(what, a, b, c, data); }); }
    /** A finger: 0 down, 1 moved, 2 up. */
    void point(int kind, int x, int y, boolean tap) {
        post(() -> {
            if (!running) return;
            if (kind == 1) { tell(POINTER, 1, x, y, null); return; }
            if (kind == 0) { talked = false; under = words(); }
            tell(POINTER, kind, x, y, null);
            // At once: what a press starts, such as listening, must not wait for the next picture.
            if (shown && !stopped && running) step();
            if (tap && !talked && wantsText(under, x, y)) main.post(() -> { if (host != null) host.type(); });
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
            shown = true; redraw = true; hideAt = 0;
            calling = false; callLook = 0; // a new Activity isn't told yet
            watchNetwork(true); watchDevice(true);
            if (stopped) { stopped = false; running = false; }
            // The kernel says once where to dial, so after a pause the hub is still known here.
            if (running && !hub.isEmpty()) dial(hub);
            hub = "";
        });
    }

    /** In front again: a screen lock may have been set or removed meanwhile, and the kernel is told once what there is. */
    void front() { post(() -> { if (running && !stopped && powers != powersNow()) renew(); }); }

    /** Out of sight. A call goes on for a while, so that the person can look something up. */
    void hide() { post(() -> { if (shown && inCall()) hideAt = SystemClock.elapsedRealtime() + 30_000; else sleep(); }); }
    /** Keep what there is, leave the circle for now, and wait until somebody looks again. */
    private void sleep() {
        hideAt = 0;
        if (shown && running && !stopped) { tell(KEY, Screen.HANG_UP, 0, 0, null); step(); }
        shown = false;
        quiet();
        flush();
        if (!dialed.isEmpty()) hub = dialed;
        hangUp();
        watchNetwork(false); watchDevice(false);
    }
    /** The kernel shows a call in its first row, whatever else is there: "● 0:12" or "○ 0:12 muted".
     *  THE PLACE TO CHANGE when it says so itself. */
    private boolean inCall() { return running && !stopped && CALL.matcher(words()).find(); }
    private static final Pattern CALL = Pattern.compile("^\\s*[\u25cf\u25cb] ?\\d+:\\d\\d");

    void join(String invitation) { post(() -> { if (running) tell(JOIN, 0, 0, 0, invitation.getBytes(StandardCharsets.UTF_8)); }); }

    @Override public void run() {
        android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_DISPLAY);
        String name = "Android " + (Build.MODEL == null ? "" : Build.MODEL.replaceAll("[^ -~]", ""));
        if (!boot(read(), name.getBytes(StandardCharsets.US_ASCII))) throw new OutOfMemoryError("no room for the kernel");
        for (;;) {
            try {
                boolean awake = shown && cols > 0 && !stopped;
                long wait = Math.min(awake ? next : FOREVER, writeAt);
                if (wait != FOREVER) wait -= SystemClock.elapsedRealtime();
                Runnable r = wait == FOREVER ? inbox.take() : wait > 0 ? inbox.poll(wait, TimeUnit.MILLISECONDS) : inbox.poll();
                // The kernel measures presses and limits by the time, and its last tick may be long ago.
                if (r != null && shown && running && !stopped) { long now = SystemClock.elapsedRealtime(); tell(NOW, (int) now, (int) (now >> 32), 0, null); }
                for (; r != null; r = inbox.poll()) r.run();
            } catch (InterruptedException e) { continue; }
            if (SystemClock.elapsedRealtime() >= writeAt) flush();
            if (!shown || cols == 0 || stopped) continue;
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
            int id = 0;
            for (int i = 0; i < b.length && b[i] >= '0' && b[i] <= '9'; i++) id = id * 10 + b[i] - '0';
            tell(JOB_IN, id, 0, 0, "Android has no helper programs.".getBytes(StandardCharsets.US_ASCII));
        }
        listening = (want & WANT_LISTEN) != 0;
        listen(listening, (want & WANT_PLAY) != 0);
        if (!play((want & WANT_PLAY) != 0, now)) { revive(); return; }
        if ((want & WANT_UNLOCK) != 0) { int mine = life; main.post(() -> { if (host != null) host.unlock(mine); else unlocked(mine, false); }); }
        if ((want & WANT_OFF) != 0) {
            flush(); hangUp(); quiet(); stopped = true;
            main.post(() -> { if (host != null) host.off(); });
            return;
        }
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
        if (hideAt != 0 && (now >= hideAt || !inCall())) { sleep(); return; }
        if (readEvery > 0 && wordsAt == FOREVER && (want & DREW) != 0) wordsAt = now + readEvery;
        if (now >= wordsAt) {
            wordsAt = FOREVER;
            String s = words();
            if (!s.equals(said)) { said = s; main.post(() -> { if (host != null) host.words(s); }); }
        }
        // Until then nothing happens by itself, so the device sleeps.
        int rest = rest();
        if (rest < 0) { revive(); return; }
        next = now + (redraw && surface != null ? 34 : Math.max(rest, 16));
        next = Math.min(next, wordsAt);
        if (endAt != 0) next = Math.min(next, endAt);
        if (hideAt != 0) next = Math.min(next, hideAt);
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
            post(() -> { if (!told && running) { told = true; tell(NOTE, 0, 0, 0, "The ledger can't be written. Changes will be lost.".getBytes(StandardCharsets.US_ASCII)); } });
        });
    }
    /** The old ledger stays whole until the new one is on the disk. */
    private boolean write(byte[] b) {
        File part = new File(ledger.getPath() + ".new");
        try {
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

    /** Gives the screen as text to the Activity from now on, at most once in so many ms; 0 is never. */
    void read(int every) { post(() -> { readEvery = every; said = ""; wordsAt = every > 0 ? 0 : FOREVER; }); }
    String words() { byte[] b = running ? take(TEXT) : null; return b == null ? "" : text(b); }

    /** On the glass the prompt has no frame, and what was said, in one, begins with the same sign.
     *  A terminal has its prompt in its frame, and then no other is on the screen. */
    private static boolean[] prompts(String[] rows) {
        boolean[] bare = new boolean[rows.length], any = new boolean[rows.length];
        boolean glass = false;
        for (int y = 0; y < rows.length; y++) {
            int at = rows[y].indexOf('\u203a');
            any[y] = bare[y] = at >= 0;
            for (int i = 0; i < at; i++) if (rows[y].charAt(i) >= '\u2500' && rows[y].charAt(i) < '\u2580') bare[y] = false;
            glass |= bare[y];
        }
        return glass ? bare : any;
    }
    /**
     * Whether a tap on this row is meant for typing: on a prompt, which starts with that sign, or right
     * beside one, or on the empty space under it. A finger covers more than one row.
     * THE PLACE TO CHANGE when the kernel says itself that it wants text (`heme_typing`): ask it
     * after each tick, and open or close the keyboard when its answer changes.
     */
    static boolean wantsText(String screen, int col, int row) {
        String[] rows = screen.split("\n");
        boolean[] prompt = prompts(rows);
        boolean near = false;
        for (int y = Math.max(0, row - 1); y <= row + 1 && y < rows.length; y++) {
            // The buttons "call" and "hold to talk" are beside the prompt, on the side of the thumb.
            int talk = rows[y].indexOf("to talk");
            if (talk >= 0 && (talk > rows[y].length() / 2 ? col >= talk - 14 : col <= talk + 16)) return false;
            near |= prompt[y];
        }
        if (near) return true;
        for (int y = Math.min(row, rows.length - 1); y >= 0; y--) {
            if (prompt[y]) return true;
            if (!rows[y].replaceAll("[\\s\u2500-\u25ff]", "").isEmpty()) return false;
        }
        return false;
    }

    // Sound and the screen lock.

    private int powersNow() {
        PackageManager has = app.getPackageManager();
        KeyguardManager lock = (KeyguardManager) app.getSystemService(Context.KEYGUARD_SERVICE);
        return NET | (has.hasSystemFeature(PackageManager.FEATURE_MICROPHONE) ? MICROPHONE : 0)
            | (has.hasSystemFeature(PackageManager.FEATURE_AUDIO_OUTPUT) ? SPEAKER : 0)
            | (lock != null && (Build.VERSION.SDK_INT >= 23 ? lock.isDeviceSecure() : lock.isKeyguardSecure()) ? LOCK : 0);
    }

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
            main.post(() -> { if (host != null) host.askMicrophone(); });
            return;
        }
        try { mic = microphone.open(this); }
        catch (Exception e) { Log.w(TAG, "no microphone", e); asked = true; post(() -> deaf("The microphone can't be used. Does another app have it?")); }
    }
    /** What the person said to Android's question. If the kernel still listens, the microphone opens now. */
    void microphone(boolean yes) { post(() -> { if (yes) asked = false; else deaf("Allow the microphone for Heme in Android's settings."); }); }
    private void deaf(String why) {
        // The kernel gave up while the person was still thinking about it, and its words are gone.
        // A listening that hears nothing makes it say them again.
        if (!listening && running) { tell(KEY, Screen.TALK, 0, 0, null); listening = true; }
        endTalk();
        if (running) tell(NOTE, 0, 0, 0, why.getBytes(StandardCharsets.US_ASCII));
    }
    /**
     * Closes the microphone now, and tells the kernel. Letting go ends its listening, except after a
     * short press, which began to listen without a hand. That needs a second press, and not at once,
     * because two quick ones start a call. In a call the press mutes.
     */
    private void endTalk() {
        if (!listening || !running) return;
        if (mic != null) { mic.close(); mic = null; }
        asked = true;
        tell(KEY, Screen.TALKED, 0, 0, null);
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
            if (mouth == null) mouth = new Mouth(app);
            mouth.say(b);
            played += b.length;
            playUntil = Math.max(playUntil, now + 40) + b.length / 48;
        }
        return true;
    }
    /** No sound in or out from here on. */
    private void quiet() { listen(false, false); if (mouth != null) { mouth.hush(); mouth = null; } playUntil = 0; }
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
        if (!at.isEmpty() && shown) link = new Link(this, at);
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
