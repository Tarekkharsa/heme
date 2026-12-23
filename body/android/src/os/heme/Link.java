package os.heme;

import android.util.Log;
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.concurrent.Semaphore;

/**
 * The connection to a hub: "HEME1" and a new line, then frames, each after its length as four
 * bytes, lowest first. It keeps trying until it is closed. What is in the frames was sealed by
 * the kernel, so the connection itself needs no encryption.
 */
final class Link implements Runnable {
    private static final int FRAME = 64 << 10, WAITING = 1 << 20;
    private final Core core;
    private final String host;
    private final int port;
    private final ArrayDeque<byte[]> out = new ArrayDeque<>();
    private int size;
    private boolean closed, hurry;
    private Socket socket;
    private final Semaphore room = new Semaphore(64); // frames read but not yet with the kernel
    boolean up;   // belongs to the kernel's thread
    volatile boolean echo; volatile byte[] hello; // only for tests

    Link(Core core, String at) {
        this.core = core;
        int colon = at.lastIndexOf(':');
        String h = colon < 0 ? at : at.substring(0, colon);
        if (h.startsWith("[") && h.endsWith("]")) h = h.substring(1, h.length() - 1);
        int p = 0;
        try { p = Integer.parseInt(at.substring(colon + 1)); } catch (NumberFormatException e) { /* 0 never answers */ }
        host = h; port = p > 0 && p < 65536 ? p : 0;
        new Thread(this, "link").start();
    }

    @Override public void run() {
        long pause = 1000;
        while (true) {
            Socket s = new Socket();
            synchronized (this) { if (closed) return; socket = s; out.clear(); size = 0; hurry = false; }
            boolean met = false;
            long since = 0;
            try {
                s.connect(new InetSocketAddress(host, port), 10_000);
                s.setTcpNoDelay(true); s.setKeepAlive(true);
                s.getOutputStream().write("HEME1\n".getBytes(StandardCharsets.US_ASCII));
                if (hello != null) send(hello);
                Thread w = new Thread(() -> write(s), "link-out");
                w.start();
                met = true; since = System.nanoTime();
                core.post(() -> core.linked(this, true));
                read(s);
            } catch (IOException | RuntimeException e) { Log.i(Core.TAG, "link: " + (e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage())); }
            finally {
                drop(s);
                // A hub that hangs up at once is not asked again every second.
                if (met && System.nanoTime() - since > 10_000_000_000L) pause = 1000;
                if (met) core.post(() -> core.linked(this, false));
            }
            synchronized (this) {
                long until = System.nanoTime() / 1_000_000 + pause;
                while (!closed && !hurry) {
                    long left = until - System.nanoTime() / 1_000_000;
                    if (left <= 0) break;
                    try { wait(left); } catch (InterruptedException e) { return; }
                }
                if (closed) return;
            }
            pause = Math.min(pause * 2, 30_000);
        }
    }

    private void read(Socket s) throws IOException {
        DataInputStream in = new DataInputStream(new BufferedInputStream(s.getInputStream(), 1 << 16));
        for (;;) {
            int n = Integer.reverseBytes(in.readInt());
            if (n < 0 || n > FRAME) throw new IOException("a frame of " + n + " bytes");
            byte[] b = new byte[n];
            in.readFully(b);
            room.acquireUninterruptibly();
            core.post(() -> { room.release(); core.frame(this, b); });
        }
    }

    private void write(Socket s) {
        try {
            OutputStream o = new BufferedOutputStream(s.getOutputStream(), 1 << 14);
            for (;;) {
                byte[] b; boolean last;
                synchronized (this) {
                    while (out.isEmpty() && socket == s) wait();
                    if (socket != s) return;
                    b = out.poll(); size -= b.length; last = out.isEmpty();
                }
                int n = b.length;
                o.write(new byte[] {(byte) n, (byte) (n >> 8), (byte) (n >> 16), (byte) (n >> 24)});
                o.write(b);
                if (last) o.flush();
            }
        } catch (IOException | InterruptedException e) { drop(s); }
    }

    synchronized void send(byte[] b) {
        if (socket == null) return;
        // A hub that takes nothing for this long is gone, whatever the socket says.
        if (size + b.length > WAITING) { drop(socket); return; }
        out.add(b); size += b.length; notifyAll();
    }
    /** The network changed: try now, not when the pause is over. */
    synchronized void retry(boolean again) { hurry = true; if (again) drop(socket); notifyAll(); }
    synchronized void close() {
        closed = true;
        // What the kernel said last, such as a goodbye, may still be on its way: it gets a moment.
        Socket s = socket;
        if (s != null) new Thread(() -> { try { Thread.sleep(300); } catch (InterruptedException e) { /* close it now */ } drop(s); }, "link-end").start();
        notifyAll();
    }
    private synchronized void drop(Socket s) {
        if (s == null) return;
        if (socket == s) { socket = null; notifyAll(); }
        try { s.close(); } catch (IOException e) { /* already gone */ }
    }
}
