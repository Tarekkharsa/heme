package os.heme;

import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLConnection;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/** Web requests for the kernel: GET, no redirects, no cookies, 15 seconds, 256 KB. */
final class Web {
    private static final int MOST = 256 << 10, PATIENCE = 15_000;
    private final Core core;
    private final ExecutorService pool = Executors.newFixedThreadPool(4);
    private final ScheduledExecutorService clock = Executors.newSingleThreadScheduledExecutor();

    Web(Core core) { this.core = core; }

    /** `ask` is the number of the request, a new line and the address. */
    void ask(String ask, int life) {
        int cut = ask.indexOf('\n');
        if (cut < 0) return;
        long id;
        try { id = Long.parseLong(ask.substring(0, cut)); } catch (NumberFormatException e) { return; }
        String url = ask.substring(cut + 1);
        pool.execute(() -> fetch(life, (int) id, url));
    }

    private void fetch(int life, int id, String address) {
        AtomicBoolean done = new AtomicBoolean();
        HttpURLConnection c = null;
        ScheduledFuture<?> late = null;
        try {
            URL url = new URL(address);
            if (!url.getProtocol().equals("https") && !url.getProtocol().equals("http")) throw new IOException("only https and http");
            URLConnection any = url.openConnection();
            HttpURLConnection h = c = (HttpURLConnection) any;
            // Looking up a name can hang longer than any timeout set here, so a clock answers instead.
            late = clock.schedule(() -> { answer(done, life, id, 0, "no answer in 15 seconds".getBytes(StandardCharsets.US_ASCII)); h.disconnect(); }, PATIENCE, TimeUnit.MILLISECONDS);
            h.setInstanceFollowRedirects(false);
            h.setConnectTimeout(PATIENCE); h.setReadTimeout(PATIENCE);
            h.setUseCaches(false);
            h.setRequestProperty("User-Agent", "Heme"); // the usual one names the device and its system
            int status = h.getResponseCode();
            InputStream in = status >= 400 ? h.getErrorStream() : h.getInputStream();
            byte[] b = new byte[MOST];
            int n = 0;
            if (in != null) for (int r; n < MOST && (r = in.read(b, n, MOST - n)) > 0; ) n += r;
            answer(done, life, id, Math.max(status, 0), java.util.Arrays.copyOf(b, n));
        } catch (Exception e) {
            String why = e instanceof java.net.UnknownHostException ? "no such address, or no network" : e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
            answer(done, life, id, 0, why.getBytes(StandardCharsets.UTF_8));
        } finally {
            if (late != null) late.cancel(false);
            if (c != null) c.disconnect();
        }
    }
    private void answer(AtomicBoolean done, int life, int id, int status, byte[] body) { if (done.compareAndSet(false, true)) core.answer(life, id, status, body); }
}
