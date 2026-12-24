package os.heme;

import android.annotation.TargetApi;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.MediaPlayer;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Log;
import java.io.IOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** What plays. It goes through its list by itself, so that music goes on while the screen is off and the kernel
 *  sleeps; the kernel hears what happened. Android's own buttons (lock screen, headset, watch, car) come here
 *  through a media session. While nothing plays there is no player, no session and no service. Everything
 *  here belongs to the main thread. */
@TargetApi(23)
final class Tune {
    private static final String CHANNEL = "music";
    private final Context app;
    private final Media media;
    private final AudioManager sound;
    private final Handler main = new Handler(Looper.getMainLooper());
    private List<String[]> list = new ArrayList<>(); // item, title, artist
    private int at = -1, loud = 70, hushed, from;
    private boolean playing, ready, quiet, away, ducked, focused, listens;
    private MediaPlayer player;
    private Media.Source source;
    private MediaSession session;

    Tune(Context app, Media media) {
        this.app = app; this.media = media;
        sound = (AudioManager) app.getSystemService(Context.AUDIO_SERVICE);
    }

    // What the kernel orders.

    void list(List<String[]> l) { list = l; }

    /** Starts the song at `n` of the list, `ms` into it. The one that waits there already just goes on. */
    void play(int n, int ms) {
        if (n < 0 || n >= list.size()) return;
        playing = true;
        if (n == at && player != null && ready) {
            if (Math.abs(player.getCurrentPosition() - ms) > 1500) player.seekTo(ms);
            settle();
            return;
        }
        end();
        at = n; from = ms;
        String item = list.get(n)[0];
        try {
            MediaPlayer p = new MediaPlayer();
            p.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build());
            // The processor stays awake while it plays, and only then.
            p.setWakeMode(app, PowerManager.PARTIAL_WAKE_LOCK);
            if (item.startsWith("https://")) {
                // A station the person said yes to, by its host. It is not followed to another one.
                Map<String, String> head = new HashMap<>();
                head.put("android-allow-cross-domain-redirect", "0");
                p.setDataSource(app, Uri.parse(item), head);
            } else {
                source = media.source(item);
                p.setDataSource(source);
            }
            p.setOnPreparedListener(x -> { if (x != player) return; ready = true; if (from > 0) x.seekTo(from); settle(); });
            p.setOnCompletionListener(x -> { if (x == player) step(1, true); });
            p.setOnErrorListener((x, a, b) -> { if (x == player) failed(); return true; });
            player = p;
            p.prepareAsync();
        } catch (IOException | RuntimeException e) { Log.w(Core.TAG, "it can't be played: " + e); failed(); return; }
        show();
    }
    void pause() { playing = false; settle(); }
    /** Nothing plays any more, and nothing is kept for it. */
    @SuppressWarnings("deprecation")
    void stop() {
        main.removeCallbacks(sleeper);
        end();
        at = -1; playing = away = ducked = false;
        if (focused) { sound.abandonAudioFocus(others); focused = false; }
        show();
    }
    void loud(int percent) { loud = Math.min(100, Math.max(0, percent)); volume(); }
    /** 1: quiet under Heme's voice or a ring. 2: silent while Heme listens or a call is on, and on again after. */
    void hush(int n) {
        boolean was = quiet;
        hushed = n; quiet = n == 2;
        volume(); settle();
        if (was && !quiet && playing && at >= 0) tell("playing");
    }
    void sleep(int ms) { main.removeCallbacks(sleeper); if (ms > 0) main.postDelayed(sleeper, ms); }
    private final Runnable sleeper = () -> ended();
    /** Its bytes are deleted. */
    void dropped(String id) { if (at >= 0 && at < list.size() && list.get(at)[0].equals(id)) stop(); }
    /** The kernel was asleep, and hears where the song is now. */
    void report() { if (at >= 0) tell(playing ? "playing" : "paused"); }

    // What happens by itself, and what Android's buttons ask for. The kernel is told.

    private void tell(String how) { media.tell("at " + Math.max(at, 0) + " " + (how.equals("playing") || how.equals("paused") ? place() : 0) + " " + how); }
    private int place() { try { return player != null && ready ? Math.max(0, player.getCurrentPosition()) : from; } catch (IllegalStateException e) { return from; } }
    private void ended() { if (at < 0) return; int was = at; stop(); media.tell("at " + was + " 0 ended"); }
    private void failed() { int was = Math.max(at, 0); stop(); media.tell("at " + was + " 0 failed"); }
    private void step(int by, boolean over) {
        if (at < 0) return;
        int n = Math.max(0, at + by);
        if (n >= list.size()) { if (over) ended(); return; }
        play(n, 0);
        if (at == n) media.tell("at " + n + " 0 playing");
    }
    void key(String k) {
        if (at < 0) return;
        switch (k) {
            case "play": if (!playing) { playing = true; settle(); tell("playing"); } break;
            case "pause": if (playing) { playing = false; settle(); tell("paused"); } break;
            case "toggle": key(playing ? "pause" : "play"); break;
            case "next": step(1, false); break;
            case "back": step(-1, false); break;
            case "stop": ended(); break;
        }
    }

    /** Another app, a phone call or Heme's own voice wants the speaker. */
    private final AudioManager.OnAudioFocusChangeListener others = change -> {
        if (change == AudioManager.AUDIOFOCUS_LOSS) { focused = false; away = false; if (playing) { playing = false; settle(); tell("paused"); } }
        else if (change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) { away = true; settle(); if (playing) tell("paused"); }
        else if (change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) { ducked = true; volume(); }
        else if (change == AudioManager.AUDIOFOCUS_GAIN) { boolean was = away; focused = true; away = ducked = false; volume(); settle(); if (was && playing) tell("playing"); }
    };
    /** The headphones were pulled out: it must not go on from the speaker. */
    private final BroadcastReceiver unplugged = new BroadcastReceiver() { @Override public void onReceive(Context c, Intent i) { key("pause"); } };

    private boolean sounds() { return playing && !quiet && !away && at >= 0; }
    private void volume() {
        float v = loud / 100f * (hushed == 1 || ducked ? 0.2f : 1f);
        try { if (player != null) player.setVolume(v, v); } catch (IllegalStateException e) { /* it is over */ }
    }
    /** Makes the player do what is wanted now. */
    @SuppressWarnings("deprecation")
    private void settle() {
        try {
            if (player != null && ready) {
                if (sounds() && !player.isPlaying()) {
                    if (!focused) focused = sound.requestAudioFocus(others, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
                    // A phone call is on, for example: then it waits, and says so.
                    if (!focused) { playing = false; tell("paused"); } else { volume(); player.start(); }
                } else if (!sounds() && player.isPlaying()) player.pause();
            }
        } catch (IllegalStateException e) { Log.w(Core.TAG, "the player is gone: " + e); }
        show();
    }
    private void end() {
        ready = false;
        MediaPlayer p = player;
        player = null;
        if (p != null) try { p.reset(); p.release(); } catch (RuntimeException e) { /* it is over */ }
        if (source != null) try { source.close(); } catch (IOException e) { /* closed */ }
        source = null;
    }

    // What Android shows of it: the buttons on the lock screen and in the shade.

    private void show() {
        boolean on = sounds();
        if (on != listens) {
            listens = on;
            if (on) app.registerReceiver(unplugged, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY)); // only the system sends this
            else app.unregisterReceiver(unplugged);
        }
        if (at < 0 || at >= list.size()) {
            if (session != null) { session.setActive(false); session.release(); session = null; }
            Player.set(app, null, false);
            return;
        }
        if (session == null) {
            session = new MediaSession(app, "Heme");
            session.setCallback(new MediaSession.Callback() {
                @Override public void onPlay() { key("play"); }
                @Override public void onPause() { key("pause"); }
                @Override public void onSkipToNext() { key("next"); }
                @Override public void onSkipToPrevious() { key("back"); }
                @Override public void onStop() { key("stop"); }
            });
        }
        String[] t = list.get(at);
        long much = -1;
        try { if (player != null && ready) much = player.getDuration(); } catch (IllegalStateException e) { /* not known */ }
        session.setMetadata(new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, t[1]).putString(MediaMetadata.METADATA_KEY_ARTIST, t[2]).putLong(MediaMetadata.METADATA_KEY_DURATION, much).build());
        session.setPlaybackState(new PlaybackState.Builder()
            .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_STOP)
            .setState(on ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, place(), 1f).build());
        session.setActive(true);
        Player.set(app, notice(t, on), on);
    }
    @SuppressWarnings("deprecation")
    private Notification notice(String[] t, boolean on) {
        Notification.Builder b = quietly(app);
        return b.setSmallIcon(R.drawable.drop).setColor(0xFFE8324C).setContentTitle(t[1]).setContentText(t[2]).setShowWhen(false).setOnlyAlertOnce(true).setOngoing(on)
            .setCategory(Notification.CATEGORY_TRANSPORT).setVisibility(Notification.VISIBILITY_PUBLIC)
            .setContentIntent(PendingIntent.getActivity(app, 0, new Intent(app, Heme.class), PendingIntent.FLAG_IMMUTABLE))
            .addAction(button(android.R.drawable.ic_media_previous, Rings.word(app, 13, app.getString(R.string.tune_back)), "back", 1))
            .addAction(button(on ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play, on ? Rings.word(app, 15, app.getString(R.string.tune_pause)) : Rings.word(app, 14, app.getString(R.string.tune_play)), "toggle", 2))
            .addAction(button(android.R.drawable.ic_media_next, Rings.word(app, 16, app.getString(R.string.tune_next)), "next", 3))
            .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0, 1, 2))
            .build();
    }
    /** A notification that makes no sound of its own. */
    @SuppressWarnings("deprecation")
    static Notification.Builder quietly(Context c) {
        if (Build.VERSION.SDK_INT < 26) return new Notification.Builder(c).setPriority(Notification.PRIORITY_LOW);
        NotificationChannel n = new NotificationChannel(CHANNEL, Rings.word(c, 12, c.getString(R.string.music)), NotificationManager.IMPORTANCE_LOW);
        n.setShowBadge(false);
        ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).createNotificationChannel(n);
        return new Notification.Builder(c, CHANNEL);
    }
    @SuppressWarnings("deprecation")
    private Notification.Action button(int icon, String words, String key, int n) {
        PendingIntent press = PendingIntent.getService(app, n, new Intent(app, Player.class).putExtra("key", key), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Action.Builder(icon, words, press).build();
    }

    /** For a test: what plays, in a line. */
    String describe() {
        return "at=" + at + " of=" + list.size() + " playing=" + playing + " sounds=" + (player != null && ready && player.isPlaying()) + " ms=" + place() + " loud=" + loud + " hush=" + hushed
            + " session=" + (session != null && session.isActive()) + " service=" + Player.up() + " title=" + (at >= 0 && at < list.size() ? list.get(at)[1] : "");
    }
}
