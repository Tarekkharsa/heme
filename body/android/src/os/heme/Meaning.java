package os.heme;

import android.app.ActivityManager;
import android.content.Context;
import android.content.pm.PackageInfo;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import org.json.JSONObject;

/** The `meaning` job: the meaning of a sentence, found on this device by body/web/meaning.js, the same file a browser runs,
 *  in a WebView nobody sees. It runs e5-small in ONNX Runtime Web and answers 384 small numbers; the kernel decides what
 *  they mean (docs/DESIGN.md, "Meaning"). ONNX Runtime for Android would make the app 59 MB bigger, while the WebView is
 *  on every phone already. The WebView is made at the first job, after the person said yes on the device. */
final class Meaning {
    /** `life` is the kernel that asked, so that an answer for the one before a restart is dropped. */
    interface Done { void done(int life, int id, boolean ok, String text); }

    // The page's own address: https, so that it may keep the model and check it; it never loads anything from there.
    private static final String PLACE = "https://meaning.heme.invalid/";
    /** Where a test serves the model's files from instead of the internet: the same names under it. */
    static volatile String from = "";

    private final Context app;
    private final Done done;
    private final Handler main = new Handler(Looper.getMainLooper());
    private WebView view; // only on the main thread
    private boolean loaded;
    private final ArrayDeque<String> waiting = new ArrayDeque<>();

    Meaning(Context app, Done done) { this.app = app; this.done = done; }

    /** WebAssembly with SIMD came in Chrome 91; a phone with little memory is kept for the person's own apps. */
    static boolean can(Context app) {
        if (Build.VERSION.SDK_INT < 26) return false;
        try {
            PackageInfo p = WebView.getCurrentWebViewPackage();
            if (p == null || p.versionName == null || Integer.parseInt(p.versionName.split("\\.")[0]) < 91) return false;
        } catch (RuntimeException e) { return false; }
        ActivityManager am = (ActivityManager) app.getSystemService(Context.ACTIVITY_SERVICE);
        if (am == null || am.isLowRamDevice()) return false;
        ActivityManager.MemoryInfo m = new ActivityManager.MemoryInfo();
        am.getMemoryInfo(m);
        return m.totalMem >= (2L << 30) && Runtime.getRuntime().availableProcessors() >= 2;
    }

    /** A job from the kernel: "get" or "find", a new line, and the sentence. */
    void job(int life, int id, byte[] body) {
        String s = new String(body, StandardCharsets.UTF_8);
        int nl = s.indexOf('\n');
        String kind = nl < 0 ? s : s.substring(0, nl), text = nl < 0 ? "" : s.substring(nl + 1);
        String call = "heme(\"" + life + " " + id + "\"," + JSONObject.quote(kind) + "," + JSONObject.quote(text) + "," + JSONObject.quote(from) + ")";
        main.post(() -> {
            if (view == null && !open()) { done.done(life, id, false, "The helper could not start on this device."); return; }
            if (loaded) view.evaluateJavascript(call, null); else waiting.add(call);
        });
    }

    /** What the page calls when a job is done. It is called on a thread of the WebView's own. */
    final class Answers {
        @JavascriptInterface public void done(String job, boolean ok, String text) {
            String[] w = job == null ? new String[0] : job.split(" ");
            try { if (w.length == 2) done.done(Integer.parseInt(w[0]), Integer.parseInt(w[1]), ok, text == null ? "" : text); } catch (NumberFormatException e) { /* not one of ours */ }
        }
    }

    private boolean open() {
        String js;
        try (InputStream in = app.getAssets().open("meaning.js")) {
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            for (int n; (n = in.read(buf)) > 0; ) b.write(buf, 0, n);
            js = new String(b.toByteArray(), StandardCharsets.UTF_8);
        } catch (IOException e) { Log.w(Core.TAG, "no meaning.js: " + e); return false; }
        try {
            view = new WebView(app);
        } catch (RuntimeException e) { Log.w(Core.TAG, "no WebView: " + e); return false; } // being updated, or missing
        WebSettings w = view.getSettings();
        w.setJavaScriptEnabled(true);
        w.setDomStorageEnabled(true);
        w.setAllowFileAccess(false);
        w.setAllowContentAccess(false);
        w.setBlockNetworkImage(true);
        // A test serves the files from this computer without https. In the app people get, `from` is always empty.
        if (from.startsWith("http://")) w.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        view.addJavascriptInterface(new Answers(), "body");
        view.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView v, String url) {
                if (loaded) return;
                loaded = true;
                for (String c; (c = waiting.poll()) != null; ) v.evaluateJavascript(c, null);
            }
            // It stays on its own page.
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
        });
        // The same module a browser's worker runs, and the few lines that give it the kernel's jobs.
        String page = "<!DOCTYPE html><meta charset=\"utf-8\"><script type=\"module\">\n" + js.replace("</", "<\\/")
            + "\nconst handle = helper(m => body.done(m.id, m.ok, m.text))\n"
            + "window.heme = (id, kind, text, from) => handle({ id, kind, text, from })\n</script>";
        view.loadDataWithBaseURL(PLACE, page, "text/html", "utf-8", null);
        return true;
    }
}
