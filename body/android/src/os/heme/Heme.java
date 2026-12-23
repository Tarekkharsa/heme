package os.heme;

import android.annotation.TargetApi;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.window.OnBackInvokedDispatcher;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** The only screen: an app like any other, and a home screen for whoever wants that. */
public final class Heme extends Activity implements Core.Host {
    /** An invitation inside whatever text another app shares. The part after # is the secret. */
    private static final Pattern INVITATION = Pattern.compile("(?i)\\b(?:heme|https?)://([a-z0-9._:\\[\\]-]{1,255})/?#[!-~]{16,512}");
    private Core core;
    private Screen screen;
    private AlertDialog asking;

    @Override protected void onCreate(Bundle old) {
        super.onCreate(old);
        core = Core.of(this);
        screen = new Screen(this, core);
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams p = getWindow().getAttributes();
            p.layoutInDisplayCutoutMode = Build.VERSION.SDK_INT >= 30 ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(p);
        }
        setContentView(screen);
        screen.requestFocus();
        fullScreen();
        if (Build.VERSION.SDK_INT >= 33) Back.listen(this);
        if (old == null) handle(getIntent());
    }
    /** Android 13 and later ask for this instead of sending the Back key. */
    @TargetApi(33) private static final class Back {
        static void listen(Heme h) { h.getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, () -> h.core.key(Screen.ESC, 0)); }
    }
    /** Back is Esc and never leaves: a home screen has nothing behind it. */
    @Override public boolean onKeyDown(int code, KeyEvent e) { if (code == KeyEvent.KEYCODE_BACK) { e.startTracking(); return true; } return super.onKeyDown(code, e); }
    @Override public boolean onKeyUp(int code, KeyEvent e) {
        if (code != KeyEvent.KEYCODE_BACK) return super.onKeyUp(code, e);
        if (!e.isCanceled()) core.key(Screen.ESC, 0);
        return true;
    }

    @Override protected void onStart() { super.onStart(); core.host = this; core.show(); }
    // A home screen that finishes is started anew, and the new one may be here before the old one stops.
    @Override protected void onStop() { super.onStop(); if (core.host == this) core.hide(); }
    @Override protected void onDestroy() { if (asking != null) asking.dismiss(); if (core.host == this) core.host = null; super.onDestroy(); }
    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); handle(i); }
    @Override public void onWindowFocusChanged(boolean has) { super.onWindowFocusChanged(has); if (has) fullScreen(); }
    @Override public void onConfigurationChanged(android.content.res.Configuration c) { super.onConfigurationChanged(c); screen.measureCells(); }

    @SuppressWarnings("deprecation")
    private void fullScreen() {
        if (Build.VERSION.SDK_INT >= 30) Bars.hide(this);
        else getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }
    @TargetApi(30) private static final class Bars {
        static void hide(Heme h) {
            h.getWindow().setDecorFitsSystemWindows(false);
            WindowInsetsController c = h.getWindow().getInsetsController();
            if (c == null) return;
            c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            c.hide(WindowInsets.Type.systemBars());
        }
    }

    // What other apps send.

    private void handle(Intent i) {
        if (i == null || (i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) hooks(i);
        CharSequence text = null;
        if (Intent.ACTION_VIEW.equals(i.getAction())) text = i.getDataString();
        else if (Intent.ACTION_SEND.equals(i.getAction())) text = i.getCharSequenceExtra(Intent.EXTRA_TEXT);
        if (text == null) return;
        String all = text.length() > 10_000 ? text.subSequence(0, 10_000).toString() : text.toString();
        Matcher m = INVITATION.matcher(all);
        if (m.find()) ask(m.group(), m.group(1));
        else core.send(Core.NOTE, 0, 0, 0, "There is no invitation in that text.".getBytes(java.nio.charset.StandardCharsets.US_ASCII));
    }

    /** Any app and any web page can send an invitation, so a person decides. */
    private void ask(String invitation, String at) {
        if (asking != null) asking.dismiss();
        String link = invitation.replaceFirst("(?i)^heme://", "http://");
        asking = new AlertDialog.Builder(this)
            .setTitle(R.string.join_title)
            .setMessage(getString(R.string.join_text, at))
            .setPositiveButton(R.string.join_yes, (d, w) -> core.join(link))
            .setNegativeButton(R.string.join_no, null)
            .create();
        asking.setOnDismissListener(d -> fullScreen());
        asking.show();
        // Another app may not lay something over the question and collect the tap.
        asking.getButton(AlertDialog.BUTTON_POSITIVE).setFilterTouchesWhenObscured(true);
        asking.getButton(AlertDialog.BUTTON_NEGATIVE).requestFocus();
    }

    /** For tools/android_test.py, and only in a debuggable build. */
    private void hooks(Intent i) {
        if (i.getBooleanExtra("selftest", false)) core.test();
        if (i.getBooleanExtra("state", false)) core.describe();
        String at = i.getStringExtra("echo");
        if (at != null) core.echo(at);
        String url = i.getStringExtra("fetch");
        if (url != null) core.fetch(url);
        String steps = i.getStringExtra("edit");
        if (steps != null) screen.edit(steps);
        if (i.hasExtra("round")) screen.round(i.getBooleanExtra("round", false));
    }

    @Override public void off() { finish(); }
    @Override public void hopeless() {
        if (isFinishing()) return;
        new AlertDialog.Builder(this).setTitle(R.string.stopped_title).setMessage(R.string.stopped_text).setCancelable(false)
            .setPositiveButton(R.string.stopped_again, (d, w) -> core.show()).show();
    }
}
