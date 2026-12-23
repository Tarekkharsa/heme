package os.heme;

import android.Manifest;
import android.annotation.TargetApi;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.text.format.DateFormat;
import android.util.Log;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.TimeZone;

/**
 * What rings while Heme is closed. The kernel says ahead what is to come (docs/DESIGN.md, Rings), and that is
 * kept here, so that Android's alarm clock can call without a kernel, also after a restart of the phone.
 * While Heme is in sight the kernel rings itself, and nothing here makes a sound.
 */
final class Rings {
    static final String RING = "os.heme.RING", QUIET = "os.heme.QUIET", DONE = "os.heme.DONE", LATER = "os.heme.LATER";
    private static final String LOUD = "rings", TAG = "ring";
    /** How long it sounds, and how late it still sounds over and over. */
    private static final long MINUTE = 60_000;
    /** Android shows only so many of one app, and more than a few help nobody. */
    private static final int MOST = 8;

    /** One line of the kernel's list. */
    static final class One {
        final String key, text; final long at, wall;
        One(String key, long at, long wall, String text) { this.key = key; this.at = at; this.wall = wall; this.text = text; }
        /** The words of `done` and the others: which one, and the moment it is for. */
        String name() { return key + " " + at; }
    }

    private Rings() { }
    private static SharedPreferences kept(Context c) { return c.getSharedPreferences("rings", Context.MODE_PRIVATE); }
    private static NotificationManager shade(Context c) { return (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE); }

    // What the kernel said.

    /** The words the kernel chose for this person's language: title, done, later, why, no. */
    static String word(Context c, int which, String otherwise) {
        String[] w = kept(c).getString("list", "").split("\n", 2)[0].split("\t");
        return w.length > which ? w[which] : otherwise;
    }
    private static List<One> list(Context c) {
        List<One> out = new ArrayList<>();
        String[] lines = kept(c).getString("list", "").split("\n");
        for (int i = 1; i < lines.length; i++) {
            String[] p = lines[i].split("\t", 4);
            if (p.length < 4) continue;
            try {
                long at = Long.parseLong(p[1]), wall = Long.parseLong(p[2]);
                // Nine in the morning stays nine through summer time and a journey.
                if (wall != 0) { TimeZone z = TimeZone.getDefault(); at = wall - z.getOffset(wall - z.getOffset(wall)); }
                out.add(new One(p[0], at, wall, p[3]));
            } catch (NumberFormatException e) { Log.w(Core.TAG, "a ring that can't be read"); }
        }
        return out;
    }
    /** A new list from the kernel. True when there is something to ring for and the person was never asked. */
    static synchronized boolean heard(Context c, String list) {
        kept(c).edit().putString("list", list).commit();
        List<One> all = list(c);
        Set<String> there = new HashSet<>(), called = new HashSet<>();
        for (One o : all) there.add(o.name());
        // What was answered, here or on another device, goes away.
        for (String s : kept(c).getStringSet("called", new HashSet<>())) if (there.contains(s)) called.add(s); else away(c, s);
        kept(c).edit().putStringSet("called", called).commit();
        next(c);
        return !all.isEmpty() && Build.VERSION.SDK_INT >= 33 && !mayNotify(c) && !kept(c).getBoolean("asked", false);
    }

    // What the person said, until a kernel has heard it.

    private static void hold(Context c, String line) { kept(c).edit().putString("said", kept(c).getString("said", "") + line + "\n").commit(); }
    static synchronized String[] said(Context c) {
        String s = kept(c).getString("said", "");
        if (s.isEmpty()) return new String[0];
        kept(c).edit().remove("said").commit();
        return s.split("\n");
    }
    /** A press outside of Heme. It counts at once, even if the kernel hears of it later. */
    static synchronized void answer(Context c, boolean done, String name) {
        hold(c, (done ? "done " : "later ") + name);
        away(c, name);
        if (!done) for (One o : list(c)) if (o.name().equals(name)) {
            kept(c).edit().putString("list", kept(c).getString("list", "").trim() + "\n" + o.key + "\t" + (System.currentTimeMillis() + 10 * MINUTE) + "\t0\t" + o.text + "\n").commit();
            break;
        }
        next(c);
    }

    // The permission.

    private static boolean mayNotify(Context c) { return Build.VERSION.SDK_INT < 24 || shade(c).areNotificationsEnabled(); }
    static void asked(Context c) { kept(c).edit().putBoolean("asked", true).commit(); }
    /** Whether a reminder also calls when Heme is closed. Before the question it counts as a yes: it comes with the first reminder. */
    static boolean closed(Context c) { return mayNotify(c) || Build.VERSION.SDK_INT >= 33 && !kept(c).getBoolean("asked", false) && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED; }

    // The alarm.

    private static PendingIntent press(Context c, String action, String name) {
        Intent i = new Intent(action, name.isEmpty() ? null : Uri.fromParts("ring", name, null), c, Alarm.class).addFlags(Intent.FLAG_RECEIVER_FOREGROUND);
        return PendingIntent.getBroadcast(c, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
    }
    private static PendingIntent open(Context c, Class<?> what, String name) {
        Intent i = new Intent(Intent.ACTION_MAIN, name.isEmpty() ? null : Uri.fromParts("ring", name, null), c, what).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
    }
    /** Sets the alarm for the first that is still to come. There is only one, and each one sets the next. */
    private static void next(Context c) {
        AlarmManager clock = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        long now = System.currentTimeMillis(), first = Long.MAX_VALUE;
        for (One o : list(c)) if (o.at > now) first = Math.min(first, o.at);
        PendingIntent ring = press(c, RING, "");
        if (clock == null) return;
        if (first == Long.MAX_VALUE) { clock.cancel(ring); return; }
        try {
            // An alarm clock is the only one that is on time while the phone sleeps deeply.
            if (Build.VERSION.SDK_INT < 31 || clock.canScheduleExactAlarms()) { clock.setAlarmClock(new AlarmManager.AlarmClockInfo(first, open(c, Heme.class, "")), ring); return; }
        } catch (SecurityException e) { Log.w(Core.TAG, "no exact alarm", e); }
        clock.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, first, ring);
    }

    // The notification.

    /** Calls for everything that is due and hasn't called yet, unless Heme is in sight. `since` leaves out what is older. */
    static synchronized void call(Context c, long since) {
        long now = System.currentTimeMillis();
        Set<String> called = new HashSet<>(kept(c).getStringSet("called", new HashSet<>()));
        boolean loud = false; int n = called.size();
        for (One o : list(c)) {
            if (o.at > now || o.at < since || Core.inSight || called.contains(o.name())) continue;
            called.add(o.name());
            hold(c, "rang " + o.name());
            boolean fresh = now - o.at < MINUTE;
            if (n++ < MOST) show(c, o, fresh);
            loud |= fresh;
        }
        kept(c).edit().putStringSet("called", called).commit();
        AlarmManager clock = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        // It sounds until somebody answers, and at most a minute.
        if (loud && clock != null) {
            PendingIntent quiet = press(c, QUIET, "");
            if (Build.VERSION.SDK_INT >= 23 && (Build.VERSION.SDK_INT < 31 || clock.canScheduleExactAlarms())) clock.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, now + MINUTE, quiet);
            else clock.set(AlarmManager.RTC_WAKEUP, now + MINUTE, quiet);
        }
        next(c);
    }
    /** The same notifications, without going on sounding. */
    static synchronized void quiet(Context c) {
        Set<String> called = kept(c).getStringSet("called", new HashSet<>());
        for (One o : list(c)) if (called.contains(o.name()) && isUp(c, o.name())) show(c, o, false);
    }
    /** Heme came into sight: it shows them itself. They count as called, so that leaving doesn't call again. */
    static synchronized void seen(Context c) { for (String s : kept(c).getStringSet("called", new HashSet<>())) away(c, s); }

    private static boolean isUp(Context c, String name) {
        if (Build.VERSION.SDK_INT < 23) return true;
        for (android.service.notification.StatusBarNotification n : shade(c).getActiveNotifications()) if (name.equals(n.getTag())) return true;
        return false;
    }
    private static void away(Context c, String name) {
        shade(c).cancel(name, 1);
        Card.close(name);
    }

    @TargetApi(26) private static void channel(Context c, Uri sound, AudioAttributes how) {
        NotificationChannel n = new NotificationChannel(LOUD, c.getString(R.string.rings), NotificationManager.IMPORTANCE_HIGH);
        n.setSound(sound, how); n.enableVibration(true); n.setVibrationPattern(SHAKE); n.enableLights(true);
        n.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        shade(c).createNotificationChannel(n);
    }
    static final long[] SHAKE = {0, 400, 200, 400, 1500};

    @SuppressWarnings("deprecation")
    private static void show(Context c, One o, boolean fresh) {
        Uri sound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        AudioAttributes how = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) { channel(c, sound, how); b = new Notification.Builder(c, LOUD); }
        else b = new Notification.Builder(c).setPriority(Notification.PRIORITY_MAX).setSound(sound, how).setVibrate(SHAKE);
        String title = word(c, 1, c.getString(R.string.rings)), time = DateFormat.getTimeFormat(c).format(new Date(o.at)), name = o.name();
        Notification.Builder outside = (Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, LOUD) : new Notification.Builder(c)).setSmallIcon(R.drawable.bell).setContentTitle(title).setContentText(time);
        b.setSmallIcon(R.drawable.bell).setColor(0xFFE8324C).setContentTitle(o.text).setContentText(title + " · " + time)
            .setStyle(new Notification.BigTextStyle().bigText(title + " · " + time)).setWhen(o.at).setShowWhen(true)
            .setCategory(Notification.CATEGORY_ALARM).setVisibility(Notification.VISIBILITY_PRIVATE).setPublicVersion(outside.build())
            .setContentIntent(open(c, Heme.class, "")).setOnlyAlertOnce(!fresh)
            .addAction(new Notification.Action.Builder(0, word(c, 3, c.getString(R.string.later)), press(c, LATER, name)).build())
            .addAction(new Notification.Action.Builder(0, word(c, 2, c.getString(R.string.done)), press(c, DONE, name)).build());
        // Over the lock screen, or on a phone that sleeps, this opens the card. In use, Android shows the notification at the top instead.
        if (fresh) b.setFullScreenIntent(open(c, Card.class, name), true);
        Notification n = b.build();
        if (fresh) n.flags |= Notification.FLAG_INSISTENT;
        try { shade(c).notify(name, 1, n); Log.i(Core.TAG, "rings"); } catch (RuntimeException e) { Log.w(Core.TAG, "no notification", e); }
    }
    static One find(Context c, String name) { for (One o : list(c)) if (o.name().equals(name)) return o; return null; }
}
