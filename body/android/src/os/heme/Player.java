package os.heme;

import android.annotation.TargetApi;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;

/** Keeps Heme alive while music plays and the screen is off or another app is in front, and takes the presses on
 *  the buttons of its notification. It runs only while something plays or waits to go on; Tune does the playing. */
@TargetApi(23)
public final class Player extends Service {
    private static final int ID = 7;
    private static Player now;
    private static Notification shown;

    static boolean up() { return now != null; }
    private static NotificationManager shade(Context c) { return (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE); }

    /** What Android shows of the song, or nothing when nothing plays. Only on the main thread. */
    @SuppressWarnings("deprecation")
    static void set(Context c, Notification n, boolean playing) {
        shown = n;
        if (n == null) {
            if (now != null) { now.stopForeground(true); now.stopSelf(); }
            shade(c).cancel(ID);
            return;
        }
        if (now != null) {
            if (playing) now.front(n);
            // Paused, Android may end the service when it needs the room. The notification stays, to go on from.
            else { now.stopForeground(false); post(c, n); }
            return;
        }
        if (!playing) { post(c, n); return; }
        try {
            Intent i = new Intent(c, Player.class);
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
        } catch (RuntimeException e) { Log.w(Core.TAG, "no service for the music: " + e); post(c, n); }
    }
    private static void post(Context c, Notification n) { try { shade(c).notify(ID, n); } catch (RuntimeException e) { Log.w(Core.TAG, "no notification", e); } }

    private void front(Notification n) {
        try { if (Build.VERSION.SDK_INT >= 29) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK); else startForeground(ID, n); }
        catch (RuntimeException e) { Log.w(Core.TAG, "the music is not in front: " + e); post(this, n); }
    }

    @Override public void onCreate() { super.onCreate(); now = this; }
    @Override public void onDestroy() { if (now == this) now = null; super.onDestroy(); }
    @Override public IBinder onBind(Intent i) { return null; }
    @SuppressWarnings("deprecation")
    @Override public int onStartCommand(Intent i, int flags, int id) {
        // Android wants this said at once, whatever happened meanwhile.
        if (shown != null) front(shown);
        Media m = Core.of(this).media;
        String key = i == null ? null : i.getStringExtra("key");
        if (key != null && m != null) m.tune.key(key);
        if (shown == null) {
            // Nothing plays any more, or Android started Heme anew for an old notification.
            if (Build.VERSION.SDK_INT >= 26) front(Tune.quietly(this).setSmallIcon(R.drawable.drop).build());
            stopForeground(true); shade(this).cancel(ID); stopSelf();
        }
        return START_NOT_STICKY;
    }
}
