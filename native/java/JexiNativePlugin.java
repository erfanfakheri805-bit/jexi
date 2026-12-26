package com.jexi.assistant;

import android.Manifest;
import android.app.Notification;
import android.app.SearchManager;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.database.Cursor;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.location.Location;
import android.location.LocationManager;
import android.media.AudioManager;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.AlarmClock;
import android.provider.ContactsContract;
import android.provider.MediaStore;
import android.provider.Settings;
import android.service.notification.StatusBarNotification;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.telephony.SmsManager;
import android.view.KeyEvent;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Everything the web UI cannot do by itself: phone control, speech in/out, accessibility "hands".
 * JS side: Capacitor.Plugins.JexiNative.<method>(args)
 */
@CapacitorPlugin(
        name = "JexiNative",
        permissions = {
                @Permission(alias = "mic", strings = {Manifest.permission.RECORD_AUDIO}),
                @Permission(alias = "contacts", strings = {Manifest.permission.READ_CONTACTS}),
                @Permission(alias = "call", strings = {Manifest.permission.CALL_PHONE}),
                @Permission(alias = "sms", strings = {Manifest.permission.SEND_SMS}),
                @Permission(alias = "location", strings = {Manifest.permission.ACCESS_COARSE_LOCATION})
        }
)
public class JexiNativePlugin extends Plugin {

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private SpeechRecognizer sysRec;
    private VoskEngine vosk;
    private TextToSpeech tts;
    private volatile boolean ttsReady = false;
    private volatile boolean ttsFa = false;
    private volatile String ttsEngine = "";
    private volatile Locale faLocale = new Locale("fa", "IR");
    private boolean torchOn = false;

    @Override
    public void load() {
        initTts();
    }

    // ------------------------------------------------------------------ helpers

    private boolean granted(String alias) {
        return getPermissionState(alias) == PermissionState.GRANTED;
    }

    private Context ctx() {
        return getContext();
    }

    private boolean launch(Intent i) {
        try {
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx().startActivity(i);
            return true;
        } catch (ActivityNotFoundException e) {
            return false;
        } catch (Exception e) {
            return false;
        }
    }

    private void resolveOk(PluginCall call, boolean ok) {
        JSObject r = new JSObject();
        r.put("ok", ok);
        call.resolve(r);
    }

    @PluginMethod
    public void ping(PluginCall call) {
        JSObject r = new JSObject();
        r.put("ok", true);
        r.put("version", "1.0");
        call.resolve(r);
    }

    @PluginMethod
    public void getDeviceInfo(PluginCall call) {
        JSObject r = new JSObject();
        try {
            Context c = ctx();
            Intent bi = c.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
            int level = -1;
            boolean charging = false;
            if (bi != null) {
                int lv = bi.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
                int sc = bi.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
                if (lv >= 0 && sc > 0) level = Math.round(lv * 100f / sc);
                int st = bi.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
                charging = st == BatteryManager.BATTERY_STATUS_CHARGING || st == BatteryManager.BATTERY_STATUS_FULL;
            }
            r.put("battery", level);
            r.put("charging", charging);
            r.put("sdk", Build.VERSION.SDK_INT);
            r.put("model", String.valueOf(Build.MODEL));
            r.put("brand", String.valueOf(Build.MANUFACTURER));
            r.put("voskModel", VoskEngine.hasModel(c));
            r.put("sttSystem", SpeechRecognizer.isRecognitionAvailable(c));
            r.put("ttsReady", ttsReady);
            r.put("ttsFa", ttsFa);
            r.put("ttsEngine", ttsEngine);
            r.put("a11y", JexiAccessibilityService.instance != null);
            r.put("notifListener", JexiNotificationListener.instance != null);
            r.put("torch", torchOn);
        } catch (Exception e) {
            r.put("error", String.valueOf(e));
        }
        call.resolve(r);
    }

    // ------------------------------------------------------------------ flashlight

    @PluginMethod
    public void flashlight(PluginCall call) {
        if (Build.VERSION.SDK_INT < 23) {
            call.reject("unsupported");
            return;
        }
        try {
            CameraManager cm = (CameraManager) ctx().getSystemService(Context.CAMERA_SERVICE);
            String id = null;
            String anyFlash = null;
            for (String cid : cm.getCameraIdList()) {
                CameraCharacteristics cc = cm.getCameraCharacteristics(cid);
                Boolean flash = cc.get(CameraCharacteristics.FLASH_INFO_AVAILABLE);
                if (flash != null && flash.booleanValue()) {
                    if (anyFlash == null) anyFlash = cid;
                    Integer facing = cc.get(CameraCharacteristics.LENS_FACING);
                    if (facing != null && facing.intValue() == CameraCharacteristics.LENS_FACING_BACK) {
                        id = cid;
                        break;
                    }
                }
            }
            if (id == null) id = anyFlash;
            if (id == null) {
                call.reject("no_flash");
                return;
            }
            Boolean on = call.getBoolean("on");
            boolean target = (on == null) ? !torchOn : on.booleanValue();
            cm.setTorchMode(id, target);
            torchOn = target;
            JSObject r = new JSObject();
            r.put("on", torchOn);
            call.resolve(r);
        } catch (Exception e) {
            call.reject("flash_error: " + e.getMessage());
        }
    }

    // ------------------------------------------------------------------ calls, sms, contacts

    @PluginMethod
    public void dial(PluginCall call) {
        String number = call.getString("number");
        if (number == null || number.trim().isEmpty()) {
            call.reject("no_number");
            return;
        }
        Boolean directB = call.getBoolean("direct", true);
        boolean direct = directB == null || directB.booleanValue();
        Uri uri = Uri.parse("tel:" + Uri.encode(number.trim()));
        boolean placed = false;
        Intent i;
        if (direct && granted("call")) {
            i = new Intent(Intent.ACTION_CALL, uri);
            placed = true;
        } else {
            i = new Intent(Intent.ACTION_DIAL, uri);
        }
        if (!launch(i)) {
            call.reject("no_dialer");
            return;
        }
        JSObject r = new JSObject();
        r.put("direct", placed);
        call.resolve(r);
    }

    @PluginMethod
    public void sendSms(PluginCall call) {
        String number = call.getString("number");
        String text = call.getString("text", "");
        if (number == null || number.trim().isEmpty()) {
            call.reject("no_number");
            return;
        }
        if (granted("sms")) {
            try {
                SmsManager sm;
                if (Build.VERSION.SDK_INT >= 31) {
                    sm = ctx().getSystemService(SmsManager.class);
                } else {
                    sm = SmsManager.getDefault();
                }
                ArrayList<String> parts = sm.divideMessage(text);
                if (parts.size() > 1) {
                    sm.sendMultipartTextMessage(number.trim(), null, parts, null, null);
                } else {
                    sm.sendTextMessage(number.trim(), null, text, null, null);
                }
                JSObject r = new JSObject();
                r.put("sent", true);
                call.resolve(r);
                return;
            } catch (Exception e) {
                // fall through to the SMS app
            }
        }
        Intent i = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + Uri.encode(number.trim())));
        i.putExtra("sms_body", text);
        boolean opened = launch(i);
        JSObject r = new JSObject();
        r.put("sent", false);
        r.put("opened", opened);
        call.resolve(r);
    }

    @PluginMethod
    public void listContacts(PluginCall call) {
        if (!granted("contacts")) {
            call.reject("no_permission");
            return;
        }
        JSArray arr = new JSArray();
        Cursor c = null;
        try {
            c = ctx().getContentResolver().query(
                    ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                    new String[]{ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME, ContactsContract.CommonDataKinds.Phone.NUMBER},
                    null, null, ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " ASC");
            Set<String> seen = new HashSet<String>();
            int count = 0;
            while (c != null && c.moveToNext() && count < 5000) {
                String name = c.getString(0);
                String num = c.getString(1);
                if (name == null || num == null) continue;
                String key = name + "|" + num.replaceAll("[^0-9+]", "");
                if (!seen.add(key)) continue;
                JSObject o = new JSObject();
                o.put("name", name);
                o.put("number", num);
                arr.put(o);
                count++;
            }
        } catch (Exception e) {
            call.reject("contacts_error: " + e.getMessage());
            return;
        } finally {
            if (c != null) c.close();
        }
        JSObject r = new JSObject();
        r.put("contacts", arr);
        call.resolve(r);
    }

    // ------------------------------------------------------------------ apps, settings, intents

    @PluginMethod
    public void listApps(PluginCall call) {
        PackageManager pm = ctx().getPackageManager();
        Intent main = new Intent(Intent.ACTION_MAIN, null);
        main.addCategory(Intent.CATEGORY_LAUNCHER);
        List<ResolveInfo> list = pm.queryIntentActivities(main, 0);
        JSArray arr = new JSArray();
        Set<String> seen = new HashSet<String>();
        for (ResolveInfo ri : list) {
            String pkg = ri.activityInfo.packageName;
            if (!seen.add(pkg)) continue;
            JSObject o = new JSObject();
            o.put("label", String.valueOf(ri.loadLabel(pm)));
            o.put("pkg", pkg);
            arr.put(o);
        }
        JSObject r = new JSObject();
        r.put("apps", arr);
        call.resolve(r);
    }

    @PluginMethod
    public void launchApp(PluginCall call) {
        String pkg = call.getString("pkg");
        if (pkg == null) {
            call.reject("no_pkg");
            return;
        }
        Intent li = ctx().getPackageManager().getLaunchIntentForPackage(pkg);
        if (li == null) {
            call.reject("not_found");
            return;
        }
        resolveOk(call, launch(li));
    }

    @PluginMethod
    public void setAlarm(PluginCall call) {
        Integer h = call.getInt("hour");
        Integer m = call.getInt("minute");
        if (h == null || m == null) {
            call.reject("bad_time");
            return;
        }
        Intent i = new Intent(AlarmClock.ACTION_SET_ALARM);
        i.putExtra(AlarmClock.EXTRA_HOUR, h.intValue());
        i.putExtra(AlarmClock.EXTRA_MINUTES, m.intValue());
        i.putExtra(AlarmClock.EXTRA_MESSAGE, call.getString("message", "Jexi"));
        i.putExtra(AlarmClock.EXTRA_SKIP_UI, true);
        resolveOk(call, launch(i));
    }

    @PluginMethod
    public void setTimer(PluginCall call) {
        Integer s = call.getInt("seconds");
        if (s == null || s.intValue() < 1) {
            call.reject("bad_time");
            return;
        }
        Intent i = new Intent(AlarmClock.ACTION_SET_TIMER);
        i.putExtra(AlarmClock.EXTRA_LENGTH, Math.min(s.intValue(), 86400));
        i.putExtra(AlarmClock.EXTRA_MESSAGE, call.getString("message", "Jexi"));
        i.putExtra(AlarmClock.EXTRA_SKIP_UI, true);
        resolveOk(call, launch(i));
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        String p = call.getString("page", "settings");
        Intent i;
        if ("wifi".equals(p)) i = new Intent(Settings.ACTION_WIFI_SETTINGS);
        else if ("bluetooth".equals(p)) i = new Intent(Settings.ACTION_BLUETOOTH_SETTINGS);
        else if ("airplane".equals(p)) i = new Intent(Settings.ACTION_AIRPLANE_MODE_SETTINGS);
        else if ("data".equals(p)) i = new Intent(Settings.ACTION_DATA_ROAMING_SETTINGS);
        else if ("location".equals(p)) i = new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS);
        else if ("display".equals(p)) i = new Intent(Settings.ACTION_DISPLAY_SETTINGS);
        else if ("sound".equals(p)) i = new Intent(Settings.ACTION_SOUND_SETTINGS);
        else if ("battery".equals(p)) i = new Intent(Settings.ACTION_BATTERY_SAVER_SETTINGS);
        else if ("storage".equals(p)) i = new Intent(Settings.ACTION_INTERNAL_STORAGE_SETTINGS);
        else if ("apps".equals(p)) i = new Intent(Settings.ACTION_APPLICATION_SETTINGS);
        else if ("accessibility".equals(p)) i = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
        else if ("notifaccess".equals(p)) i = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
        else if ("battopt".equals(p)) i = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
        else if ("dnd".equals(p)) i = new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS);
        else if ("tts".equals(p)) i = new Intent("com.android.settings.TTS_SETTINGS");
        else if ("language".equals(p)) i = new Intent(Settings.ACTION_LOCALE_SETTINGS);
        else if ("assistant".equals(p)) i = new Intent(Settings.ACTION_VOICE_INPUT_SETTINGS);
        else if ("appinfo".equals(p))
            i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", ctx().getPackageName(), null));
        else i = new Intent(Settings.ACTION_SETTINGS);
        if (!launch(i)) {
            launch(new Intent(Settings.ACTION_SETTINGS));
        }
        resolveOk(call, true);
    }

    @PluginMethod
    public void openUrl(PluginCall call) {
        String u = call.getString("url");
        if (u == null || u.trim().isEmpty()) {
            call.reject("no_url");
            return;
        }
        u = u.trim();
        if (!u.matches("^[a-zA-Z][a-zA-Z0-9+.-]*:.*")) u = "https://" + u;
        resolveOk(call, launch(new Intent(Intent.ACTION_VIEW, Uri.parse(u))));
    }

    @PluginMethod
    public void openMaps(PluginCall call) {
        String q = call.getString("query", "");
        boolean ok = launch(new Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=" + Uri.encode(q))));
        if (!ok) {
            ok = launch(new Intent(Intent.ACTION_VIEW, Uri.parse("https://www.google.com/maps/search/?api=1&query=" + Uri.encode(q))));
        }
        resolveOk(call, ok);
    }

    @PluginMethod
    public void webSearch(PluginCall call) {
        String q = call.getString("query", "");
        Intent i = new Intent(Intent.ACTION_WEB_SEARCH);
        i.putExtra(SearchManager.QUERY, q);
        boolean ok = launch(i);
        if (!ok) {
            ok = launch(new Intent(Intent.ACTION_VIEW, Uri.parse("https://www.google.com/search?q=" + Uri.encode(q))));
        }
        resolveOk(call, ok);
    }

    @PluginMethod
    public void shareText(PluginCall call) {
        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType("text/plain");
        send.putExtra(Intent.EXTRA_TEXT, call.getString("text", ""));
        resolveOk(call, launch(Intent.createChooser(send, "Jexi")));
    }

    @PluginMethod
    public void openCamera(PluginCall call) {
        Boolean video = call.getBoolean("video", false);
        String action = (video != null && video.booleanValue())
                ? MediaStore.INTENT_ACTION_VIDEO_CAMERA
                : MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA;
        resolveOk(call, launch(new Intent(action)));
    }

    @PluginMethod
    public void copyText(final PluginCall call) {
        final String t = call.getString("text", "");
        getActivity().runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    ClipboardManager cm = (ClipboardManager) ctx().getSystemService(Context.CLIPBOARD_SERVICE);
                    cm.setPrimaryClip(ClipData.newPlainText("jexi", t));
                    call.resolve();
                } catch (Exception e) {
                    call.reject("clip_error");
                }
            }
        });
    }

    // ------------------------------------------------------------------ sound

    private int streamOf(String s) {
        if ("ring".equals(s)) return AudioManager.STREAM_RING;
        if ("alarm".equals(s)) return AudioManager.STREAM_ALARM;
        if ("call".equals(s)) return AudioManager.STREAM_VOICE_CALL;
        if ("notification".equals(s)) return AudioManager.STREAM_NOTIFICATION;
        return AudioManager.STREAM_MUSIC;
    }

    @PluginMethod
    public void volume(PluginCall call) {
        try {
            AudioManager am = (AudioManager) ctx().getSystemService(Context.AUDIO_SERVICE);
            int st = streamOf(call.getString("stream", "music"));
            String action = call.getString("action", "get");
            int max = Math.max(1, am.getStreamMaxVolume(st));
            if ("up".equals(action)) {
                am.adjustStreamVolume(st, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI);
            } else if ("down".equals(action)) {
                am.adjustStreamVolume(st, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI);
            } else if ("mute".equals(action)) {
                am.adjustStreamVolume(st, AudioManager.ADJUST_MUTE, AudioManager.FLAG_SHOW_UI);
            } else if ("unmute".equals(action)) {
                am.adjustStreamVolume(st, AudioManager.ADJUST_UNMUTE, AudioManager.FLAG_SHOW_UI);
            } else if ("set".equals(action)) {
                Integer p = call.getInt("percent", 50);
                int pc = Math.max(0, Math.min(100, p == null ? 50 : p.intValue()));
                am.setStreamVolume(st, Math.round(max * pc / 100f), AudioManager.FLAG_SHOW_UI);
            }
            JSObject r = new JSObject();
            r.put("percent", Math.round(am.getStreamVolume(st) * 100f / max));
            call.resolve(r);
        } catch (SecurityException e) {
            call.reject("dnd_blocked");
        } catch (Exception e) {
            call.reject("volume_error: " + e.getMessage());
        }
    }

    @PluginMethod
    public void mediaKey(PluginCall call) {
        String k = call.getString("key", "play_pause");
        int code;
        if ("next".equals(k)) code = KeyEvent.KEYCODE_MEDIA_NEXT;
        else if ("previous".equals(k)) code = KeyEvent.KEYCODE_MEDIA_PREVIOUS;
        else if ("stop".equals(k)) code = KeyEvent.KEYCODE_MEDIA_STOP;
        else if ("play".equals(k)) code = KeyEvent.KEYCODE_MEDIA_PLAY;
        else if ("pause".equals(k)) code = KeyEvent.KEYCODE_MEDIA_PAUSE;
        else code = KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE;
        try {
            AudioManager am = (AudioManager) ctx().getSystemService(Context.AUDIO_SERVICE);
            am.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_DOWN, code));
            am.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_UP, code));
            call.resolve();
        } catch (Exception e) {
            call.reject("media_error");
        }
    }

    // ------------------------------------------------------------------ location, notifications

    @PluginMethod
    public void getLocation(PluginCall call) {
        if (!granted("location")) {
            call.reject("no_permission");
            return;
        }
        try {
            LocationManager lm = (LocationManager) ctx().getSystemService(Context.LOCATION_SERVICE);
            Location best = null;
            for (String p : lm.getProviders(true)) {
                try {
                    Location l = lm.getLastKnownLocation(p);
                    if (l != null && (best == null || l.getTime() > best.getTime())) best = l;
                } catch (SecurityException ignore) {
                }
            }
            if (best == null) {
                call.reject("no_fix");
                return;
            }
            JSObject r = new JSObject();
            r.put("lat", best.getLatitude());
            r.put("lon", best.getLongitude());
            call.resolve(r);
        } catch (Exception e) {
            call.reject("loc_error");
        }
    }

    @PluginMethod
    public void getNotifications(PluginCall call) {
        JexiNotificationListener l = JexiNotificationListener.instance;
        JSObject r = new JSObject();
        JSArray arr = new JSArray();
        if (l == null) {
            r.put("enabled", false);
            r.put("items", arr);
            call.resolve(r);
            return;
        }
        try {
            StatusBarNotification[] list = l.getActiveNotifications();
            PackageManager pm = ctx().getPackageManager();
            if (list != null) {
                for (StatusBarNotification sbn : list) {
                    if (sbn.getPackageName().equals(ctx().getPackageName())) continue;
                    Notification n = sbn.getNotification();
                    Bundle ex = n.extras;
                    if (ex == null) continue;
                    CharSequence title = ex.getCharSequence(Notification.EXTRA_TITLE);
                    CharSequence text = ex.getCharSequence(Notification.EXTRA_TEXT);
                    if (title == null && text == null) continue;
                    String app = sbn.getPackageName();
                    try {
                        app = String.valueOf(pm.getApplicationLabel(pm.getApplicationInfo(sbn.getPackageName(), 0)));
                    } catch (Exception ignore) {
                    }
                    JSObject o = new JSObject();
                    o.put("app", app);
                    o.put("title", title == null ? "" : title.toString());
                    o.put("text", text == null ? "" : text.toString());
                    o.put("time", sbn.getPostTime());
                    arr.put(o);
                }
            }
        } catch (Exception e) {
            r.put("error", String.valueOf(e));
        }
        r.put("enabled", true);
        r.put("items", arr);
        call.resolve(r);
    }

    // ------------------------------------------------------------------ accessibility ("hands")

    @PluginMethod
    public void a11yStatus(PluginCall call) {
        JSObject r = new JSObject();
        r.put("enabled", JexiAccessibilityService.instance != null);
        call.resolve(r);
    }

    @PluginMethod
    public void a11yGlobal(PluginCall call) {
        JexiAccessibilityService s = JexiAccessibilityService.instance;
        if (s == null) {
            call.reject("a11y_off");
            return;
        }
        resolveOk(call, s.global(call.getString("action", "home")));
    }

    @PluginMethod
    public void a11yRead(PluginCall call) {
        JexiAccessibilityService s = JexiAccessibilityService.instance;
        if (s == null) {
            call.reject("a11y_off");
            return;
        }
        Integer max = call.getInt("max", 60);
        try {
            call.resolve(new JSObject(s.readScreen(max == null ? 60 : max.intValue())));
        } catch (Exception e) {
            call.reject("read_error: " + e.getMessage());
        }
    }

    @PluginMethod
    public void a11yTapIndex(PluginCall call) {
        JexiAccessibilityService s = JexiAccessibilityService.instance;
        if (s == null) {
            call.reject("a11y_off");
            return;
        }
        Integer i = call.getInt("index");
        if (i == null) {
            call.reject("no_index");
            return;
        }
        resolveOk(call, s.tapIndex(i.intValue()));
    }

    @PluginMethod
    public void a11yClickText(PluginCall call) {
        JexiAccessibilityService s = JexiAccessibilityService.instance;
        if (s == null) {
            call.reject("a11y_off");
            return;
        }
        resolveOk(call, s.clickText(call.getString("text", "")));
    }

    @PluginMethod
    public void a11yType(PluginCall call) {
        JexiAccessibilityService s = JexiAccessibilityService.instance;
        if (s == null) {
            call.reject("a11y_off");
            return;
        }
        resolveOk(call, s.typeText(call.getString("text", "")));
    }

    @PluginMethod
    public void a11yScroll(PluginCall call) {
        JexiAccessibilityService s = JexiAccessibilityService.instance;
        if (s == null) {
            call.reject("a11y_off");
            return;
        }
        String dir = call.getString("dir", "down");
        boolean ok = s.scroll(!"up".equals(dir));
        if (!ok) {
            // fall back to a swipe gesture
            ok = "up".equals(dir) ? s.swipe(540, 600, 540, 1500, 350) : s.swipe(540, 1500, 540, 600, 350);
        }
        resolveOk(call, ok);
    }

    // ------------------------------------------------------------------ text to speech

    private SharedPreferences sp() {
        return ctx().getSharedPreferences("jexi_prefs", Context.MODE_PRIVATE);
    }

    private void initTts() {
        String pref = sp().getString("tts_engine", "");
        createTts(pref.length() > 0 ? pref : null, true);
    }

    /** Starts a TextToSpeech instance (default engine when enginePkg is null). */
    private void createTts(final String enginePkg, final boolean allowProbe) {
        try {
            final TextToSpeech[] holder = new TextToSpeech[1];
            TextToSpeech.OnInitListener l = new TextToSpeech.OnInitListener() {
                @Override
                public void onInit(final int status) {
                    mainHandler.post(new Runnable() {
                        @Override
                        public void run() {
                            onTtsInit(holder[0], status, enginePkg, allowProbe);
                        }
                    });
                }
            };
            if (enginePkg == null) {
                holder[0] = new TextToSpeech(ctx().getApplicationContext(), l);
            } else {
                holder[0] = new TextToSpeech(ctx().getApplicationContext(), l, enginePkg);
            }
        } catch (Throwable t) {
            ttsReady = false;
        }
    }

    private boolean checkFa(TextToSpeech t) {
        Locale[] cands = {new Locale("fa", "IR"), new Locale("fa"), new Locale("fas", "IRN"), new Locale("fas"), new Locale("per")};
        for (int i = 0; i < cands.length; i++) {
            try {
                int r = t.isLanguageAvailable(cands[i]);
                if (r >= TextToSpeech.LANG_AVAILABLE) {
                    faLocale = cands[i];
                    return true;
                }
            } catch (Throwable ignore) {
            }
        }
        return false;
    }

    private void adoptTts(TextToSpeech t, String pkg, boolean fa) {
        tts = t;
        ttsEngine = pkg == null ? "" : pkg;
        ttsReady = true;
        ttsFa = fa;
        try {
            t.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override
                public void onStart(String utteranceId) {
                    JSObject o = new JSObject();
                    o.put("id", utteranceId);
                    notifyListeners("ttsStart", o);
                }

                @Override
                public void onDone(String utteranceId) {
                    if (utteranceId != null && utteranceId.endsWith("_last")) {
                        JSObject o = new JSObject();
                        o.put("id", utteranceId);
                        notifyListeners("ttsDone", o);
                    }
                }

                @Override
                public void onError(String utteranceId) {
                    JSObject o = new JSObject();
                    o.put("id", utteranceId);
                    o.put("error", true);
                    notifyListeners("ttsDone", o);
                }
            });
        } catch (Throwable ignore) {
        }
    }

    private void onTtsInit(TextToSpeech t, int status, String enginePkg, boolean allowProbe) {
        if (t == null) return;
        if (status != TextToSpeech.SUCCESS) {
            try {
                t.shutdown();
            } catch (Throwable ignore) {
            }
            if (enginePkg != null) {
                // the saved engine disappeared: go back to the phone's default engine
                sp().edit().remove("tts_engine").apply();
                createTts(null, allowProbe);
            }
            return;
        }
        boolean fa = checkFa(t);
        if (!fa && enginePkg != null && enginePkg.equals(sp().getString("tts_force", ""))) fa = true;
        adoptTts(t, enginePkg, fa);
        if (!fa && allowProbe) probeEngines(t);
    }

    /** The default engine has no Persian voice: look for any installed engine that has one. */
    private void probeEngines(TextToSpeech cur) {
        List<String> pkgs = new ArrayList<String>();
        try {
            for (TextToSpeech.EngineInfo e : cur.getEngines()) {
                if (e.name != null && !e.name.equals(ttsEngine)) pkgs.add(e.name);
            }
        } catch (Throwable ignore) {
        }
        probeNext(pkgs, 0);
    }

    private void probeNext(final List<String> pkgs, final int idx) {
        if (idx >= pkgs.size()) return;
        final String pkg = pkgs.get(idx);
        try {
            final TextToSpeech[] h = new TextToSpeech[1];
            TextToSpeech.OnInitListener l = new TextToSpeech.OnInitListener() {
                @Override
                public void onInit(final int status) {
                    mainHandler.post(new Runnable() {
                        @Override
                        public void run() {
                            TextToSpeech t = h[0];
                            boolean ok = t != null && status == TextToSpeech.SUCCESS && checkFa(t);
                            if (ok) {
                                TextToSpeech old = tts;
                                adoptTts(t, pkg, true);
                                sp().edit().putString("tts_engine", pkg).apply();
                                try {
                                    if (old != null) old.shutdown();
                                } catch (Throwable ignore) {
                                }
                            } else {
                                try {
                                    if (t != null) t.shutdown();
                                } catch (Throwable ignore) {
                                }
                                probeNext(pkgs, idx + 1);
                            }
                        }
                    });
                }
            };
            h[0] = new TextToSpeech(ctx().getApplicationContext(), l, pkg);
        } catch (Throwable t) {
            probeNext(pkgs, idx + 1);
        }
    }

    @PluginMethod
    public void ttsEngines(PluginCall call) {
        JSObject r = new JSObject();
        JSArray arr = new JSArray();
        try {
            if (tts != null) {
                for (TextToSpeech.EngineInfo e : tts.getEngines()) {
                    JSObject o = new JSObject();
                    o.put("name", String.valueOf(e.name));
                    o.put("label", String.valueOf(e.label));
                    arr.put(o);
                }
                r.put("default", String.valueOf(tts.getDefaultEngine()));
            }
        } catch (Throwable t) {
            r.put("error", String.valueOf(t));
        }
        r.put("engines", arr);
        r.put("current", ttsEngine);
        r.put("fa", ttsFa);
        call.resolve(r);
    }

    /** Use this engine for Persian; force=true even if the engine does not announce Persian support. */
    @PluginMethod
    public void ttsUseEngine(PluginCall call) {
        String pkg = call.getString("pkg");
        Boolean force = call.getBoolean("force", false);
        if (pkg == null || pkg.length() == 0) {
            call.reject("no_pkg");
            return;
        }
        SharedPreferences.Editor e = sp().edit();
        e.putString("tts_engine", pkg);
        if (force != null && force.booleanValue()) e.putString("tts_force", pkg);
        else e.remove("tts_force");
        e.apply();
        try {
            if (tts != null) tts.shutdown();
        } catch (Throwable ignore) {
        }
        ttsReady = false;
        ttsFa = false;
        createTts(pkg, false);
        call.resolve();
    }

    /** Keeps the screen on and shows the app above the lock screen (used for hands-free conversations). */
    @PluginMethod
    public void lockMode(final PluginCall call) {
        Boolean onB = call.getBoolean("on", false);
        final boolean on = onB != null && onB.booleanValue();
        try {
            getActivity().runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        android.app.Activity a = getActivity();
                        int f = android.view.WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                                | android.view.WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON;
                        int k = android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON;
                        if (Build.VERSION.SDK_INT >= 27) {
                            a.setShowWhenLocked(on);
                            a.setTurnScreenOn(on);
                        } else if (on) {
                            a.getWindow().addFlags(f);
                        } else {
                            a.getWindow().clearFlags(f);
                        }
                        if (on) a.getWindow().addFlags(k);
                        else a.getWindow().clearFlags(k);
                    } catch (Throwable ignore) {
                    }
                }
            });
        } catch (Throwable ignore) {
        }
        call.resolve();
    }

    /** Sends the app to the background (the "Hey Jexi" listener takes over again). */
    @PluginMethod
    public void goBackground(final PluginCall call) {
        try {
            getActivity().runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        getActivity().moveTaskToBack(true);
                    } catch (Throwable ignore) {
                    }
                }
            });
        } catch (Throwable ignore) {
        }
        call.resolve();
    }

    @PluginMethod
    public void ttsRescan(PluginCall call) {
        try {
            sp().edit().remove("tts_engine").apply();
            if (tts != null) tts.shutdown();
        } catch (Throwable ignore) {
        }
        ttsReady = false;
        ttsFa = false;
        ttsEngine = "";
        initTts();
        call.resolve();
    }

    @PluginMethod
    public void consumeLaunch(PluginCall call) {
        JSObject o = new JSObject();
        o.put("action", LaunchFlag.take());
        call.resolve(o);
    }

    private List<String> chunk(String text, int max) {
        List<String> out = new ArrayList<String>();
        String t = text.trim();
        while (t.length() > max) {
            int cut = -1;
            for (int k = max; k > max / 2; k--) {
                char ch = t.charAt(k);
                if (ch == '.' || ch == '!' || ch == '?' || ch == '\u061F' || ch == '\n' || ch == '\u060C' || ch == ',') {
                    cut = k + 1;
                    break;
                }
            }
            if (cut < 0) cut = max;
            out.add(t.substring(0, cut).trim());
            t = t.substring(cut).trim();
        }
        if (t.length() > 0) out.add(t);
        return out;
    }

    @PluginMethod
    public void ttsStatus(PluginCall call) {
        JSObject r = new JSObject();
        r.put("ready", ttsReady);
        r.put("fa", ttsFa);
        r.put("engine", ttsEngine);
        call.resolve(r);
    }

    @PluginMethod
    public void ttsSpeak(PluginCall call) {
        String text = call.getString("text", "");
        if (text == null || text.trim().isEmpty()) {
            call.resolve();
            return;
        }
        if (!ttsReady || tts == null) {
            call.reject("tts_not_ready");
            return;
        }
        String lang = call.getString("lang", "fa");
        Boolean flushB = call.getBoolean("flush", true);
        boolean flush = flushB == null || flushB.booleanValue();
        Locale loc;
        if ("fa".equals(lang)) {
            if (!ttsFa) {
                JSObject r = new JSObject();
                r.put("ok", false);
                r.put("reason", "no_persian_voice");
                call.resolve(r);
                return;
            }
            loc = faLocale;
        } else {
            loc = new Locale(lang);
        }
        try {
            tts.setLanguage(loc);
            Double rate = call.getDouble("rate", 1.0);
            Double pitch = call.getDouble("pitch", 1.0);
            tts.setSpeechRate(rate == null ? 1.0f : rate.floatValue());
            tts.setPitch(pitch == null ? 1.0f : pitch.floatValue());
            List<String> chunks = chunk(text, 3000);
            int mode = flush ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD;
            for (int k = 0; k < chunks.size(); k++) {
                String id = "jx" + System.currentTimeMillis() + "_" + k + (k == chunks.size() - 1 ? "_last" : "");
                tts.speak(chunks.get(k), mode, null, id);
                mode = TextToSpeech.QUEUE_ADD;
            }
            JSObject r = new JSObject();
            r.put("ok", true);
            call.resolve(r);
        } catch (Throwable t) {
            call.reject("tts_error: " + t.getMessage());
        }
    }

    @PluginMethod
    public void ttsStop(PluginCall call) {
        try {
            if (tts != null) tts.stop();
        } catch (Throwable ignore) {
        }
        call.resolve();
    }

    // ------------------------------------------------------------------ speech to text

    private void sttEvent(String type, String text, int code, String engine) {
        JSObject o = new JSObject();
        o.put("type", type);
        o.put("text", text == null ? "" : text);
        o.put("code", code);
        o.put("engine", engine);
        notifyListeners("stt", o);
    }

    private void destroySysRec() {
        try {
            if (sysRec != null) {
                sysRec.cancel();
                sysRec.destroy();
            }
        } catch (Throwable ignore) {
        }
        sysRec = null;
    }

    private void stopAllStt() {
        if (vosk != null) vosk.stop();
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                destroySysRec();
            }
        });
    }

    @PluginMethod
    public void sttStart(PluginCall call) {
        String engine = call.getString("engine", "auto");
        final String lang = call.getString("lang", "fa-IR");
        Integer mm = call.getInt("maxMs", 12000);
        final int maxMs = mm == null ? 12000 : mm.intValue();
        if (!granted("mic")) {
            call.reject("no_permission");
            return;
        }
        stopAllStt();
        boolean sysOk = SpeechRecognizer.isRecognitionAvailable(ctx());
        boolean voskOk = VoskEngine.hasModel(ctx());
        String use = engine;
        if ("auto".equals(use)) use = sysOk ? "system" : (voskOk ? "vosk" : "none");
        if ("system".equals(use) && !sysOk) use = voskOk ? "vosk" : "none";
        if ("vosk".equals(use) && !voskOk) use = sysOk ? "system" : "none";
        if ("none".equals(use)) {
            call.reject("no_engine");
            return;
        }
        JSObject r = new JSObject();
        r.put("engine", use);
        call.resolve(r);
        if ("system".equals(use)) {
            startSystemStt(lang);
        } else {
            startVoskStt(maxMs);
        }
    }

    private void startVoskStt(int maxMs) {
        if (vosk != null) vosk.stop();
        vosk = new VoskEngine();
        vosk.start(ctx(), maxMs, new VoskEngine.Listener() {
            @Override
            public void onReady() {
                sttEvent("ready", "", 0, "vosk");
            }

            @Override
            public void onPartial(String text) {
                sttEvent("partial", text, 0, "vosk");
            }

            @Override
            public void onFinal(String text) {
                sttEvent("final", text, 0, "vosk");
            }

            @Override
            public void onError(String message) {
                sttEvent("error", message, -1, "vosk");
            }
        });
    }

    private void startSystemStt(final String lang) {
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                try {
                    destroySysRec();
                    sysRec = SpeechRecognizer.createSpeechRecognizer(ctx());
                    sysRec.setRecognitionListener(new RecognitionListener() {
                        @Override
                        public void onReadyForSpeech(Bundle params) {
                            sttEvent("ready", "", 0, "system");
                        }

                        @Override
                        public void onBeginningOfSpeech() {
                            sttEvent("begin", "", 0, "system");
                        }

                        @Override
                        public void onRmsChanged(float rmsdB) {
                        }

                        @Override
                        public void onBufferReceived(byte[] buffer) {
                        }

                        @Override
                        public void onEndOfSpeech() {
                            sttEvent("end", "", 0, "system");
                        }

                        @Override
                        public void onError(int error) {
                            sttEvent("error", "", error, "system");
                        }

                        @Override
                        public void onResults(Bundle results) {
                            ArrayList<String> r = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                            sttEvent("final", (r != null && !r.isEmpty()) ? r.get(0) : "", 0, "system");
                        }

                        @Override
                        public void onPartialResults(Bundle partialResults) {
                            ArrayList<String> r = partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                            if (r != null && !r.isEmpty()) sttEvent("partial", r.get(0), 0, "system");
                        }

                        @Override
                        public void onEvent(int eventType, Bundle params) {
                        }
                    });
                    Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                    i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                    i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
                    i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
                    i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
                    i.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, ctx().getPackageName());
                    sysRec.startListening(i);
                } catch (Throwable t) {
                    sttEvent("error", String.valueOf(t.getMessage()), -1, "system");
                }
            }
        });
    }

    @PluginMethod
    public void sttStop(PluginCall call) {
        if (vosk != null) vosk.stop();
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                try {
                    if (sysRec != null) sysRec.stopListening();
                } catch (Throwable ignore) {
                }
            }
        });
        call.resolve();
    }

    @PluginMethod
    public void sttCancel(PluginCall call) {
        stopAllStt();
        call.resolve();
    }
}
