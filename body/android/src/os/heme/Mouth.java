package os.heme;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.util.Log;
import java.util.Arrays;
import java.util.concurrent.LinkedBlockingQueue;

/** The speaker, for one answer or one reminder: 16-bit mono at 24,000 a second. Music gets quieter meanwhile. */
final class Mouth extends Thread {
    private static final int RATE = 24_000;
    private static final byte[] END = new byte[0];
    private final LinkedBlockingQueue<byte[]> next = new LinkedBlockingQueue<>();
    private final AudioManager sound;
    // A phone call or another voice takes the speaker: then this one is done.
    private final AudioManager.OnAudioFocusChangeListener others = change -> { if (change < 0 && change != AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) hush(); };
    private volatile boolean quiet;
    private AudioTrack out;

    /** A bell uses the volume of alarms: a phone with its music turned off still has to ring. */
    final boolean bell;

    Mouth(Context c, boolean bell) {
        super("mouth");
        this.bell = bell;
        sound = (AudioManager) c.getSystemService(Context.AUDIO_SERVICE);
        start();
    }

    void say(byte[] pcm) { next.add(pcm); }
    /** Nothing more comes; what is here is still heard. */
    void end() { next.add(END); }
    void hush() {
        quiet = true;
        synchronized (this) { if (out != null) try { out.pause(); out.flush(); } catch (IllegalStateException e) { /* it was over */ } }
        next.add(END);
    }

    @SuppressWarnings("deprecation")
    @Override public void run() {
        android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_AUDIO);
        AudioTrack t = null;
        try {
            int least = AudioTrack.getMinBufferSize(RATE, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT);
            t = new AudioTrack(new AudioAttributes.Builder().setUsage(bell ? AudioAttributes.USAGE_ALARM : AudioAttributes.USAGE_MEDIA).setContentType(bell ? AudioAttributes.CONTENT_TYPE_SONIFICATION : AudioAttributes.CONTENT_TYPE_SPEECH).build(),
                new AudioFormat.Builder().setSampleRate(RATE).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).setEncoding(AudioFormat.ENCODING_PCM_16BIT).build(),
                Math.max(least, RATE / 5), AudioTrack.MODE_STREAM, AudioManager.AUDIO_SESSION_ID_GENERATE);
            synchronized (this) { out = t; }
            sound.requestAudioFocus(others, bell ? AudioManager.STREAM_ALARM : AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK);
            t.play();
            int frames = 0;
            for (byte[] b; !quiet && (b = next.take()) != END; Arrays.fill(b, (byte) 0)) {
                for (int at = 0, n; at < b.length && !quiet; at += n) if ((n = t.write(b, at, b.length - at)) <= 0) return;
                frames += b.length / 2;
            }
            // Stopping lets a track finish what it has, but letting go of it doesn't.
            if (!quiet) t.stop();
            for (int i = 0; i < 40 && !quiet && t.getPlaybackHeadPosition() < frames; i++) sleep(25);
        } catch (InterruptedException | RuntimeException e) { Log.w(Core.TAG, "no sound", e); }
        finally {
            synchronized (this) { out = null; if (t != null) t.release(); }
            sound.abandonAudioFocus(others);
        }
    }
}
