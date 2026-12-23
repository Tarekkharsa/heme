package os.heme;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.text.format.DateFormat;
import android.view.Gravity;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.Date;

/**
 * A reminder over the lock screen: its words, the time and two buttons. It is a screen of its own, because
 * Heme itself must never be seen or used by somebody who can't unlock the phone.
 */
public final class Card extends Activity {
    private static Card up;
    private String name = "";
    private long since;

    private static volatile boolean open;
    static boolean isUp() { return open; }

    /** It was answered somewhere else. */
    static void close(String name) { new Handler(Looper.getMainLooper()).post(() -> { if (up != null && up.name.equals(name)) up.finish(); }); }

    @SuppressWarnings("deprecation")
    @Override protected void onCreate(Bundle old) {
        super.onCreate(old);
        if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true); }
        else getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        up = this; open = true;
        show(getIntent());
    }
    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); show(i); }
    @Override protected void onDestroy() { if (up == this) { up = null; open = false; } super.onDestroy(); }

    private void show(Intent i) {
        name = i.getData() == null ? "" : i.getData().getSchemeSpecificPart();
        Rings.One o = Rings.find(this, name);
        if (o == null) { finish(); return; }
        since = SystemClock.elapsedRealtime();
        int gap = (int) (24 * getResources().getDisplayMetrics().density);
        LinearLayout all = new LinearLayout(this);
        all.setOrientation(LinearLayout.VERTICAL); all.setGravity(Gravity.CENTER); all.setPadding(gap, gap, gap, gap);
        String title = Rings.word(this, 1, getString(R.string.rings));
        all.addView(line(title, 18, 0xFFE8324C));
        all.addView(line(DateFormat.getTimeFormat(this).format(new Date(o.at)), 56, 0xFFEDECE7));
        if (!hidden()) all.addView(line(o.text, 32, 0xFFEDECE7));
        Button later = button(Rings.word(this, 3, getString(R.string.later)), false, gap);
        all.addView(later);
        all.addView(button(Rings.word(this, 2, getString(R.string.done)), true, gap));
        ScrollView s = new ScrollView(this);
        s.setFillViewport(true); s.setFitsSystemWindows(true); s.addView(all);
        setContentView(s);
        // Never on "done": a key pressed by accident may only bring it back.
        later.requestFocus();
    }
    private TextView line(String s, int size, int colour) {
        TextView t = new TextView(this);
        t.setText(s); t.setTextSize(size); t.setTextColor(colour); t.setGravity(Gravity.CENTER);
        return t;
    }
    private Button button(String s, boolean done, int gap) {
        Button b = new Button(this);
        b.setText(s); b.setTextSize(24); b.setAllCaps(false); b.setMinHeight(gap * 4);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        p.topMargin = gap; b.setLayoutParams(p);
        b.setOnClickListener(v -> {
            // A finger that was on its way to something else doesn't count.
            if (SystemClock.elapsedRealtime() - since < 900) return;
            sendBroadcast(new Intent(done ? Rings.DONE : Rings.LATER, getIntent().getData(), this, Alarm.class).addFlags(Intent.FLAG_RECEIVER_FOREGROUND));
            finish();
        });
        return b;
    }
    /** Whoever hides notifications on the lock screen doesn't want the words there either. */
    private boolean hidden() {
        KeyguardManager lock = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
        if (lock == null || !(Build.VERSION.SDK_INT >= 22 ? lock.isDeviceLocked() : lock.isKeyguardLocked())) return false;
        try { return Settings.Secure.getInt(getContentResolver(), "lock_screen_allow_private_notifications", 1) == 0; }
        catch (RuntimeException e) { return true; }
    }
}
