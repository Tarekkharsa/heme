package os.heme;

import android.Manifest;
import android.annotation.TargetApi;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.KeyguardManager;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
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

    @Override protected void onStart() { super.onStart(); screen.removeCallbacks(tooLate); core.host = this; core.show(); }
    // A home screen that finishes is started anew, and the new one may be here before the old one stops.
    @Override protected void onStop() {
        super.onStop();
        if (core.host != this) return;
        screen.letGo();
        if (proving == 0) core.hide();
        // The question about the lock covers Heme, but the circle must be there for the answer. Not for long, though.
        else screen.postDelayed(tooLate, 60_000);
    }
    @Override protected void onResume() { super.onResume(); core.front(); }
    // Android may take seconds to say that Heme stopped, and a microphone can't wait for that.
    @Override protected void onPause() { super.onPause(); screen.letGo(); core.covered(); }
    @Override protected void onDestroy() {
        proved(false);
        screen.removeCallbacks(tooLate);
        if (asking != null) asking.dismiss();
        if (core.host == this) core.host = null;
        super.onDestroy();
    }
    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); handle(i); }
    @Override public void onWindowFocusChanged(boolean has) { super.onWindowFocusChanged(has); if (has) fullScreen(); else screen.letGo(); }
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
        Hooks.handle(i, core, screen); // does nothing in the app people get
        CharSequence text = null;
        if (Intent.ACTION_VIEW.equals(i.getAction())) text = i.getDataString();
        else if (Intent.ACTION_SEND.equals(i.getAction())) text = i.getCharSequenceExtra(Intent.EXTRA_TEXT);
        if (text == null) return;
        String all = text.length() > 10_000 ? text.subSequence(0, 10_000).toString() : text.toString();
        // The code on a printed sheet. It only shows a list or a page that is already on this device, so it needs no question.
        if (all.startsWith("heme:open/") && all.length() <= 600) { core.join(all); return; }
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

    // What the kernel asks for.

    private static final int LOCK = 1, MICROPHONE = 2, RINGS = 3, PICK = 4, SHOOT = 5;
    private String picking = "photo";
    private int proving; // the kernel that waits for the lock, or 0
    private final Runnable tooLate = () -> { finishActivity(LOCK); proved(false); core.hide(); };

    @Override public void askMicrophone() {
        if (Build.VERSION.SDK_INT >= 23) requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, MICROPHONE);
        else core.microphone(false);
    }
    @Override public void askNotifications() { if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, RINGS); }
    @Override public void onRequestPermissionsResult(int what, String[] names, int[] answers) {
        if (what == RINGS) core.mayRing(answers.length > 0);
        if (what == MICROPHONE) core.microphone(answers.length > 0 && answers[0] == PackageManager.PERMISSION_GRANTED);
    }

    /** Android's own question for the PIN, pattern, password, finger or face. It needs no permission and is on every version. */
    @SuppressWarnings("deprecation")
    @Override public void unlock(int life) {
        proved(false);
        proving = life;
        KeyguardManager lock = (KeyguardManager) getSystemService(KEYGUARD_SERVICE);
        Intent ask = lock == null ? null : lock.createConfirmDeviceCredentialIntent(getString(R.string.lock_title), getString(R.string.lock_text));
        try { if (ask != null) { startActivityForResult(ask, LOCK); return; } } catch (RuntimeException e) { android.util.Log.w(Core.TAG, "no screen lock", e); }
        proved(false);
    }
    @Override protected void onActivityResult(int what, int result, Intent data) {
        if (what == LOCK) proved(result == RESULT_OK);
        if ((what == PICK || what == SHOOT) && core.media != null) {
            java.util.ArrayList<Uri> all = new java.util.ArrayList<>();
            ClipData many = data == null ? null : data.getClipData();
            if (result != RESULT_OK) { /* the person chose nothing */ }
            else if (what == SHOOT) all.add(Shot.AT);
            else if (many != null) for (int i = 0; i < many.getItemCount(); i++) all.add(many.getItemAt(i).getUri());
            else if (data != null && data.getData() != null) all.add(data.getData());
            core.media.chosen(what == SHOOT ? "camera" : picking, all);
        }
    }

    /** Android's own chooser shows the person's files to the person, and Heme gets only what they choose. The
     *  camera is the app of the device, which writes one photo to a place only it was let into. Neither needs a permission. */
    @Override public void choose(String what) {
        Intent i;
        if (what.equals("camera")) {
            i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, Shot.AT).addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            i.setClipData(ClipData.newRawUri(null, Shot.AT));
        } else i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(what.equals("sound") ? "audio/*" : "image/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        picking = what;
        try { startActivityForResult(i, what.equals("camera") ? SHOOT : PICK); }
        catch (RuntimeException e) {
            android.util.Log.w(Core.TAG, "no chooser", e);
            if (core.media != null) core.media.tell("not none");
            core.send(Core.NOTE, 0, 0, 0, "No app on this device opens that.".getBytes(java.nio.charset.StandardCharsets.US_ASCII));
        }
    }
    private void proved(boolean yes) { if (proving != 0) { core.unlocked(proving, yes); proving = 0; } }

    /** The person calls or sends in that app, so Heme needs no permission for either. */
    @Override public void open(String at) {
        Uri u = Uri.parse(at);
        String kind = at.substring(0, Math.max(0, at.indexOf(':')));
        for (char c : at.toCharArray()) if (c <= ' ' || c > '~') return;
        switch (kind) {
            case "https": go(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE)); break;
            case "geo": go(new Intent(Intent.ACTION_VIEW, u)); break;
            case "mailto": go(new Intent(Intent.ACTION_SENDTO, u)); break;
            case "tel": go(new Intent(Intent.ACTION_DIAL, at.length() > 4 ? u : null)); break;
            case "sms": {
                int q = at.indexOf('?');
                Intent i = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + at.substring(4, q < 0 ? at.length() : q)));
                if (at.startsWith("?body=", Math.max(0, q))) i.putExtra("sms_body", Uri.decode(at.substring(q + 6)));
                go(i); break;
            }
            case "camera": go(new Intent(MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA)); break;
            case "share": go(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, Uri.decode(at.substring(6))), null)); break;
            case "photos": go(Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_GALLERY), new Intent(Intent.ACTION_VIEW, MediaStore.Images.Media.EXTERNAL_CONTENT_URI)); break;
        }
    }
    /** The first one that there is an app for. */
    private void go(Intent... ways) {
        for (Intent i : ways) try { startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return; } catch (RuntimeException e) { android.util.Log.w(Core.TAG, "no app", e); }
        core.send(Core.NOTE, 0, 0, 0, "No app on this device opens that.".getBytes(java.nio.charset.StandardCharsets.US_ASCII));
    }
    /** Android's own print window, with the printers and paper sizes its print services know. The sheet is text the kernel
     *  escaped: the page that shows it runs no script and loads nothing, so a stranger's words on a list stay words. */
    private WebView paper; // until Android has the pages; dropped earlier, it prints nothing
    @SuppressWarnings("deprecation")
    @Override public void print(String sheet) {
        PrintManager printing = (PrintManager) getSystemService(PRINT_SERVICE);
        if (printing == null) { core.send(Core.NOTE, 0, 0, 0, "This device did not allow printing.".getBytes(java.nio.charset.StandardCharsets.US_ASCII)); return; }
        WebView w = new WebView(this);
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(false); s.setAllowFileAccess(false); s.setAllowContentAccess(false); s.setBlockNetworkLoads(true); s.setBlockNetworkImage(true);
        w.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, String url) { return true; }
            @Override public void onPageFinished(WebView v, String url) {
                if (v != paper) return;
                printing.print("Heme", v.createPrintDocumentAdapter("Heme"), new PrintAttributes.Builder().build());
            }
        });
        paper = w;
        w.loadDataWithBaseURL(null, sheet, "text/html", "utf-8", null);
    }
    @Override public void type() { screen.keyboard(true); }
    @Override public void letters() { screen.measureCells(); }
    @Override public void calling(boolean on) { screen.setKeepScreenOn(on); }
    @Override public void words(String all) { screen.words(all); }
    @Override public void off() { finish(); }
    @Override public void locked() {
        if (isFinishing()) return;
        new AlertDialog.Builder(this).setTitle(R.string.locked_title).setMessage(R.string.locked_text)
            .setPositiveButton(R.string.locked_over, (d, w) -> core.startOver()).setNegativeButton(R.string.locked_not_now, null).show();
    }
    @Override public void hopeless() {
        if (isFinishing()) return;
        new AlertDialog.Builder(this).setTitle(R.string.stopped_title).setMessage(R.string.stopped_text).setCancelable(false)
            .setPositiveButton(R.string.stopped_again, (d, w) -> core.show()).show();
    }
}
