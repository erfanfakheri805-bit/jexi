package com.jexi.assistant;

import android.app.Notification;
import android.app.PendingIntent;
import android.app.RemoteInput;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.speech.tts.TextToSpeech;

import java.util.ArrayList;
import java.util.Locale;

/**
 * Reads incoming chat messages (optionally aloud) and can answer them through the
 * notification's own "reply" button. Only works after the user enables notification access.
 */
public class JexiNotificationListener extends NotificationListenerService {

    public static volatile JexiNotificationListener instance;

    static final class Msg {
        String key;
        String pkg;
        String app;
        String sender;
        String text;
        long time;
    }

    static final ArrayList<Msg> recent = new ArrayList<Msg>();

    private TextToSpeech tts;
    private boolean ttsOk = false;
    private boolean ttsFa = false;
    private String ttsPkg = "";
    private final Handler main = new Handler(Looper.getMainLooper());

    private SharedPreferences prefs() {
        return getSharedPreferences("jexi_prefs", Context.MODE_PRIVATE);
    }

    @Override
    public void onListenerConnected() {
        super.onListenerConnected();
        instance = this;
    }

    @Override
    public void onListenerDisconnected() {
        instance = null;
        super.onListenerDisconnected();
    }

    @Override
    public void onDestroy() {
        instance = null;
        try {
            if (tts != null) tts.shutdown();
        } catch (Throwable ignore) {
        }
        super.onDestroy();
    }

    @Override
    public void onNotificationRemoved(StatusBarNotification sbn) {
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        try {
            handle(sbn);
        } catch (Throwable ignore) {
        }
    }

    private static boolean knownMessenger(String pkg) {
        String p = pkg.toLowerCase(Locale.ROOT);
        return p.contains("telegram") || p.contains("whatsapp") || p.contains("eitaa") || p.contains("rubika")
                || p.contains("nasim") || p.contains("messaging") || p.contains("mms") || p.contains("messenger")
                || p.contains("signal") || p.contains("securesms") || p.contains("sms") || p.contains("bale");
    }

    private void handle(StatusBarNotification sbn) {
        String pkg = sbn.getPackageName();
        if (pkg == null || pkg.equals(getPackageName())) return;
        Notification n = sbn.getNotification();
        if (n == null || n.extras == null) return;
        if ((n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
        boolean isMsg = Notification.CATEGORY_MESSAGE.equals(n.category) || knownMessenger(pkg);
        if (!isMsg) return;
        CharSequence title = n.extras.getCharSequence(Notification.EXTRA_TITLE);
        CharSequence text = n.extras.getCharSequence(Notification.EXTRA_TEXT);
        if (text == null || text.length() == 0) return;
        Msg m = new Msg();
        m.key = sbn.getKey();
        m.pkg = pkg;
        m.sender = title == null ? "" : title.toString();
        m.text = text.toString();
        m.time = sbn.getPostTime();
        try {
            m.app = String.valueOf(getPackageManager().getApplicationLabel(getPackageManager().getApplicationInfo(pkg, 0)));
        } catch (Exception e) {
            m.app = pkg;
        }
        synchronized (recent) {
            if (!recent.isEmpty()) {
                Msg last = recent.get(0);
                if (last.key.equals(m.key) && last.text.equals(m.text)) return;
            }
            recent.add(0, m);
            while (recent.size() > 40) recent.remove(recent.size() - 1);
        }
        if (prefs().getBoolean("msg_announce", false)) announce(m);
    }

    // ---------------------------------------------------------------- reading aloud
    private void ensureTts() {
        String pref = prefs().getString("tts_engine", "");
        if (tts != null && ttsPkg.equals(pref)) return;
        try {
            if (tts != null) tts.shutdown();
        } catch (Throwable ignore) {
        }
        tts = null;
        ttsOk = false;
        ttsFa = false;
        ttsPkg = pref;
        TextToSpeech.OnInitListener l = new TextToSpeech.OnInitListener() {
            @Override
            public void onInit(final int status) {
                main.post(new Runnable() {
                    @Override
                    public void run() {
                        ttsOk = status == TextToSpeech.SUCCESS;
                        if (ttsOk && tts != null) {
                            try {
                                int r = tts.isLanguageAvailable(new Locale("fa", "IR"));
                                if (r < TextToSpeech.LANG_AVAILABLE) r = tts.isLanguageAvailable(new Locale("fa"));
                                ttsFa = r >= TextToSpeech.LANG_AVAILABLE;
                                if (ttsFa) tts.setLanguage(new Locale("fa", "IR"));
                            } catch (Throwable ignore) {
                                ttsFa = false;
                            }
                        }
                    }
                });
            }
        };
        try {
            if (pref.length() > 0) tts = new TextToSpeech(getApplicationContext(), l, pref);
            else tts = new TextToSpeech(getApplicationContext(), l);
        } catch (Throwable t) {
            tts = null;
        }
    }

    private void announce(Msg m) {
        ensureTts();
        final String prefix = prefs().getString("msg_prefix", "New message from");
        String body = m.text.length() > 160 ? m.text.substring(0, 160) : m.text;
        final String line = prefix + " " + m.sender + ": " + body;
        main.postDelayed(new Runnable() {
            @Override
            public void run() {
                try {
                    if (tts != null && ttsOk && ttsFa) {
                        tts.speak(line, TextToSpeech.QUEUE_ADD, null, "msg" + System.currentTimeMillis());
                    }
                } catch (Throwable ignore) {
                }
            }
        }, 700);
    }

    // ---------------------------------------------------------------- answering through the notification
    boolean reply(String senderQuery, String text) {
        Msg target = null;
        String q = JexiListenService_norm(senderQuery);
        synchronized (recent) {
            for (Msg m : recent) {
                String s = JexiListenService_norm(m.sender);
                if (q.length() == 0 || s.contains(q) || (s.length() > 1 && q.contains(s))) {
                    target = m;
                    break;
                }
            }
        }
        if (target == null) return false;
        StatusBarNotification[] active;
        try {
            active = getActiveNotifications();
        } catch (Throwable t) {
            return false;
        }
        if (active == null) return false;
        for (StatusBarNotification sbn : active) {
            if (!sbn.getKey().equals(target.key)) continue;
            Notification.Action[] actions = sbn.getNotification().actions;
            if (actions == null) continue;
            for (Notification.Action a : actions) {
                RemoteInput[] ris = a.getRemoteInputs();
                if (ris == null || ris.length == 0) continue;
                try {
                    android.content.Intent fill = new android.content.Intent();
                    Bundle b = new Bundle();
                    for (RemoteInput ri : ris) b.putCharSequence(ri.getResultKey(), text);
                    RemoteInput.addResultsToIntent(ris, fill, b);
                    a.actionIntent.send(this, 0, fill);
                    return true;
                } catch (PendingIntent.CanceledException e) {
                    // try the next action
                } catch (Throwable t) {
                    // try the next action
                }
            }
        }
        return false;
    }

    private static String JexiListenService_norm(String s) {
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
}
