package os.heme;

import android.annotation.TargetApi;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioFormat;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.util.Log;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.Locale;

/**
 * Android's own ears and voice, for a phone with no computer beside it. docs/VOICE.md, "On a device alone".
 *
 * The ears get the sound the kernel recorded, through a pipe: Android never opens a microphone of its own,
 * and nothing is kept. That needs Android 13. Where Android says its ears stay on the device they are used
 * as they are; any other recogniser may send the sound to its maker, and the kernel asks the person once,
 * by touch, before the first sentence goes. The voice speaks by itself, only with voices that need no
 * internet, and the kernel is told when a sentence was said. Everything here runs on the main thread,
 * as Android wants; answers go back through `done`.
 */
final class Speech {
    static final int EARS = 4, VOICE = 8, SYSTEM = 262144, EARS_AWAY = 524288, SAYS = 1048576; // powers

    /** The kernel's answer to a job: its number, whether it worked, and the words. */
    interface Done { void done(int id, boolean ok, String words); }

    private final Context app;
    private final Done done;
    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile boolean mute; // the voice could not start: no voice is offered any more
    private volatile boolean away; // Heme was told that these ears may send the sound away, so it asked first
    volatile boolean off; // a test that wants a phone without them

    Speech(Context app, Done done) { this.app = app; this.done = done; }

    /** What this device has, without starting anything. */
    int powers() {
        if (off) return 0;
        PackageManager has = app.getPackageManager();
        int p = 0;
        if (!mute && !has.queryIntentServices(new Intent(TextToSpeech.Engine.INTENT_ACTION_TTS_SERVICE), 0).isEmpty()) p |= VOICE | SYSTEM | SAYS;
        if (Build.VERSION.SDK_INT >= 33) {
            // "On the device" is what the phone was built with, also when the person has turned that service off.
            if (SpeechRecognizer.isRecognitionAvailable(app)) { away = !SpeechRecognizer.isOnDeviceRecognitionAvailable(app); p |= EARS | SYSTEM | (away ? EARS_AWAY : 0); }
        }
        return p;
    }
    boolean muted() { return mute; }

    /** A job from the kernel: "voice", "ears" or "stop". Answers whether it was one of these. */
    boolean job(int id, String kind, byte[] body) {
        if (off) return false;
        if (kind.equals("voice")) { String s = new String(body, StandardCharsets.UTF_8); int nl = s.indexOf('\n'); main.post(() -> say(id, nl < 0 ? "en 1.00" : s.substring(0, nl), s.substring(nl + 1))); return true; }
        if (kind.equals("ears") && Build.VERSION.SDK_INT >= 33) { main.post(() -> hear(id, body)); return true; }
        if (kind.equals("stop")) { main.post(() -> stop(id)); return true; }
        return false;
    }
    /** A new kernel knows nothing of the jobs of the one before. */
    void quiet() { main.post(() -> { if (tts != null) tts.stop(); saying = 0; waiting.clear(); sounds.clear(); stopEars(); }); }

    static Locale place(String code) {
        Locale here = Locale.getDefault();
        return here.getLanguage().equals(code) ? here : Locale.forLanguageTag(code);
    }

    // The voice.

    private TextToSpeech tts;
    private boolean ready;
    private int saying; // the job being said, or 0
    private final ArrayDeque<Runnable> waiting = new ArrayDeque<>();

    private void say(int id, String head, String text) {
        if (mute) { done.done(id, false, "This device has no voice."); return; }
        if (tts == null) {
            tts = new TextToSpeech(app, status -> {
                if (status == TextToSpeech.SUCCESS) { ready = true; tts.setOnUtteranceProgressListener(heard); for (Runnable r; (r = waiting.poll()) != null; ) r.run(); }
                else { mute = true; Log.w(Core.TAG, "no voice: " + status); for (Runnable r; (r = waiting.poll()) != null; ) r.run(); tts.shutdown(); tts = null; }
            });
        }
        if (!ready && !mute) { waiting.clear(); waiting.add(() -> say(id, head, text)); return; }
        String[] w = head.split(" ");
        Locale l = place(w[0]);
        float speed = 1;
        try { speed = Math.max(0.5f, Math.min(2f, Float.parseFloat(w.length > 1 ? w[1] : "1"))); } catch (NumberFormatException e) { /* as it is */ }
        Voice v = homeVoice(l);
        if (v == null) { done.done(id, false, "This device has no voice for " + l.getDisplayLanguage(Locale.ENGLISH) + " that works without the internet."); return; }
        tts.setVoice(v);
        tts.setSpeechRate(speed);
        saying = id;
        Bundle b = new Bundle();
        if (tts.speak(text, TextToSpeech.QUEUE_FLUSH, b, String.valueOf(id)) != TextToSpeech.SUCCESS) { saying = 0; done.done(id, false, "The voice of this device stopped."); }
    }
    /** A voice for the language that lives on this device: the one of the country here if there is one. */
    private Voice homeVoice(Locale l) {
        Voice best = null;
        try {
            for (Voice v : tts.getVoices()) {
                if (v.isNetworkConnectionRequired() || v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) || !v.getLocale().getLanguage().equals(l.getLanguage())) continue;
                if (best == null || v.getLocale().equals(l) && !best.getLocale().equals(l) || v.getQuality() > best.getQuality() && v.getLocale().equals(best.getLocale())) best = v;
            }
        } catch (RuntimeException e) { Log.w(Core.TAG, "voices", e); }
        return best;
    }
    private final UtteranceProgressListener heard = new UtteranceProgressListener() {
        @Override public void onStart(String u) {}
        @Override public void onDone(String u) { main.post(() -> said(u, true)); }
        @Override @SuppressWarnings("deprecation") public void onError(String u) { main.post(() -> said(u, false)); }
        @Override public void onStop(String u, boolean interrupted) { main.post(() -> said(u, false)); }
    };
    private void said(String u, boolean ok) {
        int id = Integer.parseInt(u);
        if (id != saying) return;
        saying = 0;
        Log.i(Core.TAG, "speech: voice " + id + (ok ? " said" : " stopped"));
        done.done(id, ok, ok ? "" : "The voice of this device stopped.");
    }

    // The ears.

    private SpeechRecognizer ear;
    private int hearing; // the job being written down, or 0
    private ParcelFileDescriptor[] pipe;
    private final ArrayDeque<Object[]> sounds = new ArrayDeque<>();
    private final Runnable late = () -> { if (ear != null) ear.stopListening(); };

    @TargetApi(33)
    private void hear(int id, byte[] body) {
        if (hearing != 0) { sounds.add(new Object[] {id, body}); return; }
        int nl = 0;
        while (nl < body.length && nl < 8 && body[nl] != '\n') nl++;
        String code = new String(body, 0, Math.min(nl, body.length), StandardCharsets.US_ASCII);
        int at = data(body, nl + 1);
        if (at < 0) { done.done(id, false, "That was no sound."); next(); return; }
        boolean here = SpeechRecognizer.isOnDeviceRecognitionAvailable(app);
        // The person turned Android's own ears off since Heme started: the others send the sound away, and nobody said yes to that.
        if (!here && !away) { done.done(id, false, "This device no longer understands speech by itself. Close Heme and open it again, and it asks before your voice goes anywhere."); next(); return; }
        try {
            ear = here ? SpeechRecognizer.createOnDeviceSpeechRecognizer(app) : SpeechRecognizer.createSpeechRecognizer(app);
            pipe = ParcelFileDescriptor.createPipe();
        } catch (Exception e) { Log.w(Core.TAG, "no ears", e); stopEars(); done.done(id, false, "Android's speech recognition can't be used."); next(); return; }
        hearing = id;
        final Locale l = place(code);
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, l.toLanguageTag())
            .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
            .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE, pipe[0])
            .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_CHANNEL_COUNT, 1)
            .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_ENCODING, AudioFormat.ENCODING_PCM_16BIT)
            .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_SAMPLING_RATE, 16000);
        ear.setRecognitionListener(new RecognitionListener() {
            @Override public void onResults(Bundle b) {
                String last = first(b);
                finish(id, true, last.isEmpty() ? sofar() : last);
            }
            // Android's own ears on a phone say everything here, piece by piece, and then nothing at the end.
            private String sure = "", soon = "";
            private String first(Bundle b) { java.util.ArrayList<String> all = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION); return all == null || all.isEmpty() || all.get(0) == null ? "" : all.get(0).trim(); }
            private String sofar() { return (sure + " " + soon).trim(); }
            @Override public void onPartialResults(Bundle b) {
                soon = first(b);
                if (b.getBoolean("final_result")) { sure = sofar(); soon = ""; }
            }
            @Override public void onError(int e) {
                Log.i(Core.TAG, "speech: ears " + id + " error " + e);
                if (e == SpeechRecognizer.ERROR_NO_MATCH || e == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) { finish(id, true, sofar()); return; }
                if (e == SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE && here) {
                    fetch(l);
                    finish(id, false, "Android first has to fetch what it needs to understand " + l.getDisplayLanguage(Locale.ENGLISH) + " on this device. Say yes when it asks, and talk again in a minute.");
                    return;
                }
                finish(id, false, e == SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED ? "Android can't write down " + l.getDisplayLanguage(Locale.ENGLISH) + " on this device." : "Android's speech recognition stopped (" + e + ").");
            }
            @Override public void onReadyForSpeech(Bundle b) {}
            @Override public void onBeginningOfSpeech() {}
            @Override public void onRmsChanged(float db) {}
            @Override public void onBufferReceived(byte[] b) {}
            @Override public void onEndOfSpeech() {}
            @Override public void onEvent(int type, Bundle b) {}
        });
        ear.startListening(i);
        Log.i(Core.TAG, "speech: ears " + id + (here ? " here" : " system"));
        // The sound goes in beside, and the pipe's end says that there is no more.
        final ParcelFileDescriptor in = pipe[1];
        final int from = at;
        new Thread(() -> {
            try (FileOutputStream o = new ParcelFileDescriptor.AutoCloseOutputStream(in)) { o.write(body, from, body.length - from); }
            catch (Exception e) { /* the recogniser stopped first */ }
            java.util.Arrays.fill(body, (byte) 0);
        }, "ears").start();
        // As long as the sound, and a while: then what was heard is what was said.
        main.postDelayed(late, (body.length - at) / 32 + 6000);
    }
    private final java.util.Set<String> fetching = new java.util.HashSet<>();
    /**
     * Asks Android for what it needs to understand a language here. With a recogniser and a wish of its own: Android
     * passes them on a moment later, when those of the sound are closed already.
     */
    private void fetch(Locale l) {
        if (!fetching.add(l.toLanguageTag())) return;
        try {
            final SpeechRecognizer r = SpeechRecognizer.createOnDeviceSpeechRecognizer(app);
            r.triggerModelDownload(new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE, l.toLanguageTag()));
            // Android asks the person first. Who said no by mistake, or had no net, is asked again at the next try.
            main.postDelayed(() -> { fetching.remove(l.toLanguageTag()); r.destroy(); }, 3000);
        } catch (RuntimeException e) { fetching.remove(l.toLanguageTag()); Log.w(Core.TAG, "no fetching", e); }
    }
    /** Where the sound of a WAV begins, after its "data" mark. */
    private static int data(byte[] b, int from) {
        if (b.length < from + 12 || b[from] != 'R' || b[from + 1] != 'I' || b[from + 2] != 'F' || b[from + 3] != 'F') return -1;
        for (int i = from + 12; i + 8 <= b.length; ) {
            int n = (b[i + 4] & 255) | (b[i + 5] & 255) << 8 | (b[i + 6] & 255) << 16 | (b[i + 7] & 255) << 24;
            if (b[i] == 'd' && b[i + 1] == 'a' && b[i + 2] == 't' && b[i + 3] == 'a') return i + 8;
            if (n < 0 || n > b.length) return -1;
            i += 8 + n + (n & 1);
        }
        return -1;
    }
    private void finish(int id, boolean ok, String words) {
        if (id != hearing) return;
        stopEars();
        // Never the words: only whether there were any.
        Log.i(Core.TAG, "speech: ears " + id + (ok ? words.isEmpty() ? " heard nothing" : " wrote" : " failed"));
        done.done(id, ok, words);
        next();
    }
    private void next() { Object[] s = sounds.poll(); if (s != null) hear((Integer) s[0], (byte[]) s[1]); }
    private void stopEars() {
        main.removeCallbacks(late);
        hearing = 0;
        if (ear != null) { ear.cancel(); ear.destroy(); ear = null; }
        if (pipe != null) { for (ParcelFileDescriptor p : pipe) try { p.close(); } catch (Exception e) { /* gone */ } pipe = null; }
    }

    private void stop(int id) {
        if (id == saying && tts != null) { saying = 0; tts.stop(); }
        if (id == hearing) { stopEars(); next(); }
        for (java.util.Iterator<Object[]> i = sounds.iterator(); i.hasNext(); ) if ((Integer) i.next()[0] == id) i.remove();
    }
}
