package com.jexi.assistant;

import android.content.Context;
import android.content.res.AssetManager;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;

import org.json.JSONObject;
import org.vosk.Model;
import org.vosk.Recognizer;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/** Offline Persian speech recognition (Vosk). Works without internet and without Google services. */
public class VoskEngine {

    public interface Listener {
        void onReady();

        void onPartial(String text);

        void onFinal(String text);

        void onError(String message);
    }

    private static final String ASSET_DIR = "vosk-model-fa";
    private static Model cachedModel;

    private volatile boolean running = false;
    private Thread worker;

    public static boolean hasModel(Context ctx) {
        try {
            String[] l = ctx.getAssets().list(ASSET_DIR);
            return l != null && l.length > 0;
        } catch (Exception e) {
            return false;
        }
    }

    static synchronized Model loadModel(Context ctx) throws Exception {
        if (cachedModel != null) return cachedModel;
        File dir = new File(ctx.getFilesDir(), ASSET_DIR);
        File ok = new File(ctx.getFilesDir(), ASSET_DIR + ".ok");
        if (!ok.exists()) {
            deleteRecursive(dir);
            copyAssetDir(ctx.getAssets(), ASSET_DIR, dir);
            ok.createNewFile();
        }
        cachedModel = new Model(dir.getAbsolutePath());
        return cachedModel;
    }

    private static void deleteRecursive(File f) {
        if (f == null || !f.exists()) return;
        File[] kids = f.listFiles();
        if (kids != null) {
            for (File k : kids) deleteRecursive(k);
        }
        f.delete();
    }

    private static void copyAssetDir(AssetManager am, String path, File dst) throws Exception {
        String[] list = am.list(path);
        if (list == null || list.length == 0) {
            File parent = dst.getParentFile();
            if (parent != null) parent.mkdirs();
            InputStream in = am.open(path);
            OutputStream out = new FileOutputStream(dst);
            byte[] b = new byte[64 * 1024];
            int n;
            while ((n = in.read(b)) > 0) {
                out.write(b, 0, n);
            }
            out.close();
            in.close();
            return;
        }
        dst.mkdirs();
        for (String name : list) {
            copyAssetDir(am, path + "/" + name, new File(dst, name));
        }
    }

    /** Opens the microphone; the plain MIC source hears far/quiet voices better than VOICE_RECOGNITION on many phones. */
    static AudioRecord openRecorder(int bufSize) {
        int[] sources = {MediaRecorder.AudioSource.MIC, MediaRecorder.AudioSource.VOICE_RECOGNITION};
        for (int i = 0; i < sources.length; i++) {
            try {
                AudioRecord ar = new AudioRecord(sources[i], 16000, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, bufSize);
                if (ar.getState() == AudioRecord.STATE_INITIALIZED) return ar;
                ar.release();
            } catch (Throwable ignore) {
            }
        }
        return null;
    }

    /** Quiet or far voices are made louder (up to 6x) so the small offline model hears them better. */
    static void applyGain(short[] b, int n) {
        long sum = 0;
        for (int i = 0; i < n; i++) sum += (long) b[i] * b[i];
        double rms = Math.sqrt(sum / (double) Math.max(1, n));
        if (rms < 120.0) return;
        double g = Math.min(6.0, 2500.0 / rms);
        if (g <= 1.15) return;
        for (int i = 0; i < n; i++) {
            int v = (int) (b[i] * g);
            if (v > 32767) v = 32767;
            if (v < -32768) v = -32768;
            b[i] = (short) v;
        }
    }

    private static String extract(String json, String key) {
        try {
            return new JSONObject(json).optString(key, "").trim();
        } catch (Exception e) {
            return "";
        }
    }

    public void start(final Context ctx, final int maxMs, final Listener l) {
        stop();
        running = true;
        worker = new Thread(new Runnable() {
            @Override
            public void run() {
                AudioRecord ar = null;
                Recognizer rec = null;
                try {
                    Model model = loadModel(ctx);
                    rec = new Recognizer(model, 16000.0f);
                    int minBuf = AudioRecord.getMinBufferSize(16000, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
                    int bufSize = Math.max(minBuf, 16000) * 2;
                    ar = openRecorder(bufSize);
                    if (ar == null) {
                        running = false;
                        l.onError("audio_init");
                        return;
                    }
                    ar.startRecording();
                    l.onReady();
                    short[] buf = new short[4000];
                    long t0 = System.currentTimeMillis();
                    boolean gotSpeech = false;
                    String lastPartial = "";
                    while (running) {
                        int n = ar.read(buf, 0, buf.length);
                        if (n < 0) {
                            running = false;
                            l.onError("read_" + n);
                            return;
                        }
                        if (n == 0) continue;
                        applyGain(buf, n);
                        long now = System.currentTimeMillis();
                        if (rec.acceptWaveForm(buf, n)) {
                            String text = extract(rec.getResult(), "text");
                            if (text.length() > 0) {
                                running = false;
                                l.onFinal(text);
                                return;
                            }
                        } else {
                            String p = extract(rec.getPartialResult(), "partial");
                            if (p.length() > 0) {
                                gotSpeech = true;
                                if (!p.equals(lastPartial)) {
                                    lastPartial = p;
                                    l.onPartial(p);
                                }
                            }
                        }
                        if (!gotSpeech && now - t0 > 7000) {
                            running = false;
                            l.onError("no_speech");
                            return;
                        }
                        if (now - t0 > maxMs) break;
                    }
                    if (running) {
                        running = false;
                        String text = extract(rec.getFinalResult(), "text");
                        if (text.length() > 0) l.onFinal(text);
                        else l.onError("no_speech");
                    }
                } catch (Throwable t) {
                    running = false;
                    l.onError("vosk_" + t.getClass().getSimpleName() + ": " + t.getMessage());
                } finally {
                    running = false;
                    try {
                        if (ar != null) {
                            ar.stop();
                            ar.release();
                        }
                    } catch (Throwable ignore) {
                    }
                    try {
                        if (rec != null) rec.close();
                    } catch (Throwable ignore) {
                    }
                }
            }
        }, "jexi-vosk");
        worker.start();
    }

    public void stop() {
        running = false;
    }
}
