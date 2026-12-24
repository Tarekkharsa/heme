package os.heme;

import android.annotation.TargetApi;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.os.BatteryManager;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;

/**
 * One quiet connection to the person's own hub while Heme is closed, so that a new message rings then too. There is no
 * push service of Google's, so this is the only way, and it costs battery: by default only while the phone charges, and
 * always when the person said so (core/letters_awake.blood). Android shows a note while it runs; that is the rule, and honest.
 */
public final class Keep extends Service {
    private static final String CHANNEL = "keep";
    /** Asked for, and not begun yet. Android stops an app that ends such a service before it has shown its note. */
    private static volatile boolean starting;
    private BroadcastReceiver unplugged;

    /** What the kernel said last: "", "charging" or "always". */
    private static String how(Context c) { return Rings.word(c, 7, ""); }
    private static boolean charging(Context c) {
        Intent b = c.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        return b != null && b.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0;
    }
    private static boolean wanted(Context c) {
        String how = how(c);
        return !Rings.locked(c) && (how.equals("always") || how.equals("charging") && charging(c));
    }

    /**
     * Heme was just left, the phone started, or the kernel said something new. Android lets an app begin this only
     * right after it was seen, after a restart or an update; at other times it waits for the next of those.
     */
    static void check(Context c) {
        boolean want = wanted(c) && !Core.inSight;
        Intent i = new Intent(c, Keep.class);
        // One that is about to begin finds out by itself that nobody needs it any more.
        if (!want) { if (!starting) c.stopService(i); return; }
        try {
            starting = true;
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
        } catch (RuntimeException e) { starting = false; Log.w(Core.TAG, "Android doesn't let Heme wait for messages now", e); }
    }

    @Override public int onStartCommand(Intent i, int flags, int id) {
        try {
            if (Build.VERSION.SDK_INT >= 34) startForeground(2, note(), ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING);
            else startForeground(2, note());
        } catch (RuntimeException e) { starting = false; Log.w(Core.TAG, "no quiet connection", e); stopSelf(); return START_NOT_STICKY; }
        starting = false;
        // Heme was opened again, or the cable came out, while this began.
        if (Core.inSight || !wanted(this)) { stopSelf(); return START_NOT_STICKY; }
        // On the charger only: it ends when the cable comes out.
        if (unplugged == null && how(this).equals("charging")) {
            unplugged = new BroadcastReceiver() { @Override public void onReceive(Context c, Intent x) { stopSelf(); } };
            registerReceiver(unplugged, new IntentFilter(Intent.ACTION_POWER_DISCONNECTED));
        }
        Core.of(this).keep(true);
        Log.i(Core.TAG, "waits for messages");
        return START_STICKY;
    }

    @Override public void onDestroy() {
        if (unplugged != null) { unregisterReceiver(unplugged); unplugged = null; }
        Core.of(this).keep(false);
        super.onDestroy();
    }
    @Override public IBinder onBind(Intent i) { return null; }

    @TargetApi(26) private void channel() {
        NotificationChannel n = new NotificationChannel(CHANNEL, Rings.word(this, 10, getString(R.string.keep)), NotificationManager.IMPORTANCE_MIN);
        n.setShowBadge(false);
        ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).createNotificationChannel(n);
    }
    @SuppressWarnings("deprecation")
    private Notification note() {
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) { channel(); b = new Notification.Builder(this, CHANNEL); }
        else b = new Notification.Builder(this).setPriority(Notification.PRIORITY_MIN);
        Intent open = new Intent(Intent.ACTION_MAIN, null, this, Heme.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return b.setSmallIcon(R.drawable.bell).setContentTitle(Rings.word(this, 10, getString(R.string.keep))).setOngoing(true).setShowWhen(false)
            .setContentIntent(PendingIntent.getActivity(this, 1, open, PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0))).build();
    }
}
