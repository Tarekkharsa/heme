package os.heme;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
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

/** The kernel and its thread. There is one for the whole process, so a new Activity finds everything as it was. */
final class Core implements Runnable {
    static final String TAG = "Heme";
    static final int KEY = 0, POINTER = 1, RESIZE = 2, NOTE = 3, JOIN = 4, LINKED = 5, LINK_IN = 6, NET_IN = 7, REPLY = 8;
    private static final int SAVE = 0, DIAL = 1, LINK_OUT = 2, NET_OUT = 3, OUTBOX = 4;
    private static final int WANT_SAVE = 1, WANT_MODEL = 2, WANT_OFF = 4, DREW = 8, WANT_DIAL = 16, WANT_LINK = 32, WANT_NET = 64;
    private static final long FOREVER = Long.MAX_VALUE;

    static { System.loadLibrary("heme"); }
    private static native boolean boot(byte[] saved, byte[] name);
    private static native int start(byte[] seed, long wall, int zone, int cols, int rows, boolean crashed, boolean round);
    static native boolean knowsRound();
    private static native boolean call(int what, int a, int b, int c, byte[] data);
    private static native byte[] take(int what);
    private static native int tick(long now);
    private static native int draw(Surface s, int left, int top, int scale, int most, boolean all);
    private static native String why();
    private static native long selftest();

    /** What the Activity does for the kernel. Called on the main thread. */
    interface Host { void off(); void hopeless(); }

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
    private final Web web = new Web(this);
    volatile Host host;

    // Shared with the main thread, which may take the Surface away at any moment.
    private final Object glass = new Object();
    private Surface surface;

    // The rest belongs to the kernel's thread.
    private int cols, rows, scale, left, top, most;
    private boolean round, shown, running, stopped, redraw = true, busy;
    private long next, writeAt = FOREVER, wrote, skew;
    private int zone, restarts;
    private final AtomicReference<byte[]> unsaved = new AtomicReference<>();
    private boolean told;
    private int life; // which kernel this is, so an answer for the one before a restart is dropped
    private Link link;
    private String dialed = "", hub = "";

    private Core(Context app) {
        this.app = app;
        ledger = new File(app.getFilesDir(), "ledger");
        // The kernel's calls go deep, and the usual 1 MB is not much for that.
        new Thread(null, this, "kernel", 8 << 20).start();
    }

    void post(Runnable r) { inbox.add(r); }

    /** An event for the kernel, from any thread. */
    void send(int what, int a, int b, int c, byte[] data) { post(() -> { if (running) tell(what, a, b, c, data); }); }
    void answer(int life, int id, int status, byte[] body) {
        if (life < 0) { Log.i(TAG, "HEME web status=" + status + " bytes=" + body.length + " " + text(body).substring(0, Math.min(60, body.length)).replace('\n', ' ')); return; } // asked by a test
        post(() -> { if (running && life == this.life) tell(NET_IN, id, status, 0, body); });
    }
    void key(int code, int mods) { send(KEY, code, mods, 0, null); }

    /** The size of everything, in pixels and cells. */
    void shape(int cols, int rows, int scale, int left, int top, int most, boolean round) {
        post(() -> {
            boolean cells = cols != this.cols || rows != this.rows;
            this.cols = cols; this.rows = rows; this.scale = scale; this.left = left; this.top = top; this.most = most; this.round = round;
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
            shown = true; redraw = true;
            watchNetwork(true);
            if (stopped) { stopped = false; running = false; }
            // The kernel says once where to dial, so after a pause the hub is still known here.
            if (running && !hub.isEmpty()) dial(hub);
            hub = "";
        });
    }

    /** Hidden: keep what there is, leave the circle for now, and sleep until something comes. */
    void hide() {
        post(() -> {
            if (running && !stopped) step();
            shown = false;
            flush();
            if (!dialed.isEmpty()) hub = dialed;
            hangUp();
            watchNetwork(false);
        });
    }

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
                for (; r != null; r = inbox.poll()) { r.run(); busy = true; }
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
        int was = start(seed, wall + zone * 60000L, zone, cols, rows, crashed, round);
        if (was < 0) {
            Log.e(TAG, "the kernel can't start: " + why());
            running = false; stopped = true;
            main.post(() -> { if (host != null) host.hopeless(); });
            return;
        }
        if (was == 2 && !crashed) ledger.renameTo(new File(ledger.getPath() + ".damaged"));
        life++;
        running = true; redraw = true; next = 0; dialed = ""; hub = "";
    }

    /** Hands something to the kernel. After a trap a new kernel carries on from the ledger. */
    private void tell(int what, int a, int b, int c, byte[] data) { if (!call(what, a, b, c, data)) revive(); }
    private void revive() {
        Log.w(TAG, "the kernel trapped (" + why() + "), restarting it");
        restarts++;
        hangUp();
        begin(true);
    }

    private void step() {
        long now = SystemClock.elapsedRealtime(), wall = System.currentTimeMillis();
        // The kernel is told the time once and counts from there. When the clock was set, or the
        // device came to another time zone, it starts again from the ledger with the right time.
        if (Math.abs(wall - now - skew) > 10_000 || zoneNow() != zone) {
            byte[] b = take(SAVE);
            if (b == null) { revive(); return; }
            keep(b);
            hangUp();
            begin(false);
            if (!running) return;
        }
        int want = tick(now);
        if (want < 0) { revive(); return; }
        if ((want & WANT_SAVE) != 0) { byte[] b = take(SAVE); if (b == null) { revive(); return; } keep(b); }
        if ((want & WANT_DIAL) != 0) { byte[] b = take(DIAL); if (b == null) { revive(); return; } dial(text(b)); }
        if ((want & WANT_LINK) != 0) for (byte[] b; ; ) { b = take(LINK_OUT); if (b == null) { revive(); return; } if (b.length == 0) break; if (link != null) link.send(b); }
        if ((want & WANT_NET) != 0) for (byte[] b; ; ) { b = take(NET_OUT); if (b == null) { revive(); return; } if (b.length == 0) break; web.ask(text(b), life); }
        // No model runs here, so a question that still comes out has no answer.
        if ((want & WANT_MODEL) != 0) { if (take(OUTBOX) == null) { revive(); return; } tell(REPLY, 0, 0, 0, "SAY There is no model on this device.\nDONE".getBytes(StandardCharsets.US_ASCII)); }
        if ((want & WANT_OFF) != 0) {
            flush(); hangUp(); stopped = true;
            main.post(() -> { if (host != null) host.off(); });
            return;
        }
        if ((want & DREW) != 0 || redraw) synchronized (glass) {
            if (surface != null) {
                int r = draw(surface, left, top, scale, most, redraw);
                if (r < 0) { revive(); return; }
                redraw = r > 0;
            }
        }
        // Something that moves draws on every tick, 30 times a second. A still picture is drawn
        // when its second changes and not on the tick after, so then two looks a second are enough.
        boolean moving = busy || redraw || (want & DREW) != 0;
        next = moving ? now + 34 : Math.min(now + 500, now / 1000 * 1000 + 1000);
        busy = false;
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

    // The circle.

    private void dial(String at) {
        if (at.equals(dialed)) return;
        hangUp();
        dialed = at;
        if (!at.isEmpty() && shown) link = new Link(this, at);
    }
    private void hangUp() {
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

    // For tests; the Activity only calls these when the app is debuggable.

    void test() {
        post(() -> {
            long t = SystemClock.elapsedRealtime();
            String h = Long.toHexString(selftest());
            Log.i(TAG, "HEME selftest " + h + " in " + (SystemClock.elapsedRealtime() - t) + " ms " + Build.SUPPORTED_ABIS[0] + "/" + System.getProperty("os.arch"));
            hangUp();
            running = false; // the self-test used the kernel's memory
        });
    }
    void describe() { post(() -> Log.i(TAG, "HEME state cols=" + cols + " rows=" + rows + " scale=" + scale + " left=" + left + " top=" + top + " restarts=" + restarts + " running=" + (running && shown && !stopped) + " round=" + round + " zone=" + zone + " life=" + life + " linked=" + (link != null && link.up))); }
    void fetch(String url) { web.ask("1\n" + url, -1); }
    /** Dials a server that isn't a circle, says hello and sends back whatever comes. */
    void echo(String at) {
        post(() -> {
            hangUp();
            byte[] hello = new byte[37];
            System.arraycopy("HEME1".getBytes(StandardCharsets.US_ASCII), 0, hello, 0, 5);
            link = new Link(this, at); link.echo = true; link.hello = hello;
        });
    }
}
