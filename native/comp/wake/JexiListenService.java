package com.jexi.assistant;

import android.app.ActivityManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.media.ToneGenerator;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.provider.Settings;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.List;
import org.vosk.Model;
import org.vosk.Recognizer;

/**
 * "Hey Jexi": a foreground service that listens (offline, Vosk) for the wake phrase.
 * When it hears it, it opens the app in listening mode.
 */
public class JexiListenService extends Service {

    static final String ACTION_STOP = "com.jexi.assistant.WAKE_STOP";
    static volatile boolean running = false;
    static volatile boolean paused = false;
    static volatile long pausedUntil = 0L;
    static volatile String lastHeard = "";
    static volatile String lastError = "";

    private static final String CH_ID = "jexi_listen";
    private static final String CH_ALERT = "jexi_wake";
    static final int NID = 4242;
    static final int NID_ALERT = 4243;

    private volatile boolean stopFlag = false;
    private Thread worker;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            prefs().edit().putBoolean("wake_enabled", false).apply();
            stopFlag = true;
            stopForeground(true);
            stopSelf();
            return START_NOT_STICKY;
        }
        try {
            Notification n = buildNotification();
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(NID, n, 128); // 128 = foreground service type "microphone"
            } else {
                startForeground(NID, n);
            }
        } catch (Throwable t) {
            lastError = "foreground: " + t.getClass().getSimpleName() + ": " + t.getMessage();
            stopSelf();
            return START_NOT_STICKY;
        }
        if (worker == null || !worker.isAlive()) {
            stopFlag = false;
            worker = new Thread(new Runnable() {
                @Override
                public void run() {
                    loop();
                }
            }, "jexi-wake");
            worker.start();
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        stopFlag = true;
        running = false;
        super.onDestroy();
    }

    private SharedPreferences prefs() {
        return getSharedPreferences("jexi_prefs", Context.MODE_PRIVATE);
    }

    private int immutableFlag() {
        return Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0;
    }

    private Intent openIntent() {
        Intent open = new Intent(this, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        return open;
    }

    private Notification.Builder builder(String channel) {
        if (Build.VERSION.SDK_INT >= 26) return new Notification.Builder(this, channel);
        return new Notification.Builder(this);
    }

    private Notification buildNotification() {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CH_ID, "Jexi listening", NotificationManager.IMPORTANCE_LOW);
            nm.createNotificationChannel(ch);
        }
        PendingIntent pi = PendingIntent.getActivity(this, 1, openIntent(), PendingIntent.FLAG_UPDATE_CURRENT | immutableFlag());
        Intent stop = new Intent(this, JexiListenService.class);
        stop.setAction(ACTION_STOP);
        PendingIntent ps = PendingIntent.getService(this, 2, stop, PendingIntent.FLAG_UPDATE_CURRENT | immutableFlag());
        Notification.Builder b = builder(CH_ID);
        b.setContentTitle(prefs().getString("wake_title", "Jexi is listening"));
        b.setContentText(prefs().getString("wake_text", "Say the wake phrase"));
        b.setSmallIcon(android.R.drawable.ic_btn_speak_now);
        b.setContentIntent(pi);
        b.setOngoing(true);
        b.addAction(android.R.drawable.ic_menu_close_clear_cancel, prefs().getString("wake_stop", "Stop"), ps);
        return b.build();
    }

    // ---------------------------------------------------------------- listening loop
    /** true while the Jexi screen is in front: then the app owns the microphone. */
    private boolean appInForeground() {
        try {
            ActivityManager am = (ActivityManager) getSystemService(Context.ACTIVITY_SERVICE);
            List<ActivityManager.RunningAppProcessInfo> list = am.getRunningAppProcesses();
            if (list == null) return false;
            String me = getPackageName();
            for (ActivityManager.RunningAppProcessInfo p : list) {
                if (me.equals(p.processName)) return p.importance <= ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND;
            }
        } catch (Throwable ignore) {
        }
        return false;
    }

    /** grammar = only the phrases the recognizer already wrote for this user's voice (see "learn my voice"). */
    private String grammarOrNull() {
        try {
            if (!prefs().getBoolean("wake_grammar_on", true)) return null;
            JSONArray arr = new JSONArray(prefs().getString("wake_grammar", "[]"));
            if (arr.length() == 0) return null;
            JSONArray g = new JSONArray();
            for (int i = 0; i < arr.length(); i++) {
                String v = norm(arr.optString(i, ""));
                if (v.length() >= 3) g.put(v);
            }
            if (g.length() == 0) return null;
            g.put("[unk]");
            return g.toString();
        } catch (Exception e) {
            return null;
        }
    }

    private void loop() {
        running = true;
        lastError = "";
        AudioRecord ar = null;
        Recognizer rec = null;
        try {
            Model model = VoskEngine.loadModel(getApplicationContext());
            String grammar = grammarOrNull();
            try {
                rec = (grammar != null) ? new Recognizer(model, 16000.0f, grammar) : new Recognizer(model, 16000.0f);
            } catch (Throwable t) {
                rec = new Recognizer(model, 16000.0f);
            }
            short[] buf = new short[4000];
            long cooldownUntil = 0L;
            long lastFgCheck = 0L;
            boolean fg = false;
            while (!stopFlag) {
                long now = System.currentTimeMillis();
                if (now - lastFgCheck > 400L) {
                    fg = appInForeground();
                    lastFgCheck = now;
                }
                if (paused || fg || now < pausedUntil) {
                    if (ar != null) {
                        try {
                            ar.stop();
                            ar.release();
                        } catch (Throwable ignore) {
                        }
                        ar = null;
                    }
                    Thread.sleep(250);
                    continue;
                }
                if (ar == null) {
                    int min = AudioRecord.getMinBufferSize(16000, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
                    ar = VoskEngine.openRecorder(Math.max(min, 16000) * 2);
                    if (ar == null) {
                        lastError = "audio_init";
                        Thread.sleep(2500);
                        continue;
                    }
                    ar.startRecording();
                }
                int n = ar.read(buf, 0, buf.length);
                if (n <= 0) {
                    Thread.sleep(50);
                    continue;
                }
                VoskEngine.applyGain(buf, n);
                String text;
                if (rec.acceptWaveForm(buf, n)) {
                    text = textOf(rec.getResult(), "text");
                } else {
                    text = textOf(rec.getPartialResult(), "partial");
                }
                if (text.length() > 0) {
                    lastHeard = text;
                    if (System.currentTimeMillis() > cooldownUntil && matches(text)) {
                        cooldownUntil = System.currentTimeMillis() + 5000L;
                        onWake();
                    }
                }
            }
        } catch (Throwable t) {
            lastError = t.getClass().getSimpleName() + ": " + t.getMessage();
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
            if (!stopFlag) {
                try {
                    stopSelf();
                } catch (Throwable ignore) {
                }
            }
        }
    }

    private static String textOf(String json, String key) {
        try {
            return new JSONObject(json).optString(key, "").trim();
        } catch (Exception e) {
            return "";
        }
    }

    // ---------------------------------------------------------------- matching the wake phrase
    static String norm(String s) {
        if (s == null) return "";
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '\u064A' || c == '\u0649') c = '\u06CC';
            else if (c == '\u0643') c = '\u06A9';
            else if (c == '\u0622') c = '\u0627';
            else if (c == '\u200C' || c == '\u200D') c = ' ';
            if (Character.isLetterOrDigit(c)) b.append(Character.toLowerCase(c));
            else b.append(' ');
        }
        return b.toString().replaceAll("\\s+", " ").trim();
    }

    private static int lev(String a, String b) {
        int[] prev = new int[b.length() + 1];
        int[] cur = new int[b.length() + 1];
        for (int j = 0; j <= b.length(); j++) prev[j] = j;
        for (int i = 1; i <= a.length(); i++) {
            cur[0] = i;
            for (int j = 1; j <= b.length(); j++) {
                int cost = a.charAt(i - 1) == b.charAt(j - 1) ? 0 : 1;
                cur[j] = Math.min(Math.min(cur[j - 1] + 1, prev[j] + 1), prev[j - 1] + cost);
            }
            int[] t = prev;
            prev = cur;
            cur = t;
        }
        return prev[b.length()];
    }

    private static String tail(String text, int tokens) {
        String[] parts = text.split(" ");
        if (parts.length <= tokens) return text;
        StringBuilder b = new StringBuilder();
        for (int i = parts.length - tokens; i < parts.length; i++) {
            if (b.length() > 0) b.append(' ');
            b.append(parts[i]);
        }
        return b.toString();
    }

    private boolean matches(String heard) {
        String t = norm(heard);
        if (t.length() == 0) return false;
        JSONArray arr;
        try {
            arr = new JSONArray(prefs().getString("wake_variants", "[]"));
        } catch (Exception e) {
            arr = new JSONArray();
        }
        if (arr.length() == 0) return false;
        String padded = " " + t + " ";
        String[] heardTokens = t.split(" ");
        for (int i = 0; i < arr.length(); i++) {
            String v = norm(arr.optString(i, ""));
            if (v.length() < 3) continue;
            if (padded.contains(" " + v + " ")) return true;
            int tokens = v.split(" ").length;
            if (v.length() >= 5 && lev(tail(t, tokens), v) <= (v.length() >= 9 ? 2 : 1)) return true;
            // the name itself (longest word of the phrase) heard loosely, e.g. "chek si" for "jeksi"
            String key = "";
            String[] vt = v.split(" ");
            for (int k = 0; k < vt.length; k++) if (vt[k].length() > key.length()) key = vt[k];
            if (key.length() >= 4 && heardTokens.length <= 6) {
                for (int k = 0; k < heardTokens.length; k++) {
                    if (lev(heardTokens[k], key) <= (key.length() >= 6 ? 2 : 1)) return true;
                }
            }
        }
        return false;
    }

    // ---------------------------------------------------------------- what happens on a wake
    private void onWake() {
        LaunchFlag.set("listen");
        paused = true;
        pausedUntil = System.currentTimeMillis() + 25000L;
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            PowerManager.WakeLock wl = pm.newWakeLock(PowerManager.FULL_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP | PowerManager.ON_AFTER_RELEASE, "jexi:wake");
            wl.acquire(10000L);
        } catch (Throwable ignore) {
        }
        try {
            new ToneGenerator(AudioManager.STREAM_NOTIFICATION, 70).startTone(ToneGenerator.TONE_PROP_ACK, 160);
        } catch (Throwable ignore) {
        }
        try {
            if (Build.VERSION.SDK_INT < 29 || Settings.canDrawOverlays(this)) {
                startActivity(openIntent());
            }
        } catch (Throwable ignore) {
        }
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (Build.VERSION.SDK_INT >= 26) {
                nm.createNotificationChannel(new NotificationChannel(CH_ALERT, "Jexi wake", NotificationManager.IMPORTANCE_HIGH));
            }
            PendingIntent pi = PendingIntent.getActivity(this, 3, openIntent(), PendingIntent.FLAG_UPDATE_CURRENT | immutableFlag());
            Notification.Builder b = builder(CH_ALERT);
            b.setContentTitle(prefs().getString("wake_alert_title", "Jexi"));
            b.setContentText(prefs().getString("wake_alert_text", "Tap to talk"));
            b.setSmallIcon(android.R.drawable.ic_btn_speak_now);
            b.setAutoCancel(true);
            b.setContentIntent(pi);
            b.setFullScreenIntent(pi, true);
            nm.notify(NID_ALERT, b.build());
        } catch (Throwable ignore) {
        }
    }
}
