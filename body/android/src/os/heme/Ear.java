package os.heme;

import android.annotation.SuppressLint;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.os.Process;
import java.io.IOException;

/** The microphone, from when it is made until it is closed. Nothing is kept here. */
final class Ear extends Thread implements Core.Mic {
    private static final int RATE = 16_000, PIECE = 1280; // 40 ms
    private final Core core;
    private final AudioRecord in;
    private volatile boolean open = true;

    @SuppressLint("MissingPermission") // Core asked for it
    Ear(Core core) throws IOException {
        super("ear");
        this.core = core;
        int least = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
        // This source takes out what the speaker of the device says itself, which a call needs.
        in = new AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION, RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, Math.max(least, PIECE * 8));
        if (in.getState() != AudioRecord.STATE_INITIALIZED) { in.release(); throw new IOException("the microphone doesn't start"); }
        try { in.startRecording(); } catch (IllegalStateException e) { in.release(); throw e; }
        if (in.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) { in.release(); throw new IOException("the microphone doesn't record"); }
        start();
    }

    @Override public void run() {
        Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO);
        while (open) {
            byte[] b = new byte[PIECE];
            int n = in.read(b, 0, PIECE);
            if (!open) break;
            if (n <= 0) { core.lost(this); break; }
            core.heard(this, n == PIECE ? b : java.util.Arrays.copyOf(b, n));
        }
        in.release();
    }

    @Override public void close() {
        open = false;
        try { in.stop(); } catch (IllegalStateException e) { /* it ended by itself */ }
    }
}
