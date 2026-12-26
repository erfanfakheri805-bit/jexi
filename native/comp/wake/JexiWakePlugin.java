package com.jexi.assistant;

import android.Manifest;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** JS side of "Hey Jexi": start/stop the listening service and set what counts as the wake phrase. */
@CapacitorPlugin(name = "JexiWake")
public class JexiWakePlugin extends Plugin {

    private Context ctx() {
        return getContext();
    }

    private SharedPreferences prefs() {
        return ctx().getSharedPreferences("jexi_prefs", Context.MODE_PRIVATE);
    }

    @PluginMethod
    public void configure(PluginCall call) {
        SharedPreferences.Editor e = prefs().edit();
        JSArray v = call.getArray("variants");
        if (v != null) e.putString("wake_variants", v.toString());
        JSArray g = call.getArray("grammar");
        if (g != null) e.putString("wake_grammar", g.toString());
        Boolean gon = call.getBoolean("grammarOn");
        if (gon != null) e.putBoolean("wake_grammar_on", gon.booleanValue());
        String s;
        s = call.getString("title");
        if (s != null) e.putString("wake_title", s);
        s = call.getString("text");
        if (s != null) e.putString("wake_text", s);
        s = call.getString("stopLabel");
        if (s != null) e.putString("wake_stop", s);
        s = call.getString("alertTitle");
        if (s != null) e.putString("wake_alert_title", s);
        s = call.getString("alertText");
        if (s != null) e.putString("wake_alert_text", s);
        e.apply();
        call.resolve();
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (ContextCompat.checkSelfPermission(ctx(), Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            call.reject("no_permission");
            return;
        }
        if (!VoskEngine.hasModel(ctx())) {
            call.reject("no_model");
            return;
        }
        try {
            JexiListenService.paused = false;
            JexiListenService.pausedUntil = 0L;
            Intent i = new Intent(ctx(), JexiListenService.class);
            if (Build.VERSION.SDK_INT >= 26) ctx().startForegroundService(i);
            else ctx().startService(i);
            prefs().edit().putBoolean("wake_enabled", true).apply();
            call.resolve();
        } catch (Throwable t) {
            call.reject("start_failed: " + t.getClass().getSimpleName() + ": " + t.getMessage());
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        try {
            prefs().edit().putBoolean("wake_enabled", false).apply();
            ctx().stopService(new Intent(ctx(), JexiListenService.class));
        } catch (Throwable ignore) {
        }
        call.resolve();
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject r = new JSObject();
        r.put("running", JexiListenService.running);
        r.put("enabled", prefs().getBoolean("wake_enabled", false));
        r.put("heard", JexiListenService.lastHeard);
        r.put("error", JexiListenService.lastError);
        r.put("model", VoskEngine.hasModel(ctx()));
        boolean overlay = true;
        try {
            if (Build.VERSION.SDK_INT >= 23) overlay = Settings.canDrawOverlays(ctx());
        } catch (Throwable ignore) {
        }
        r.put("overlay", overlay);
        call.resolve(r);
    }

    /** The app screen is visible: give the microphone to the app (paused=true) or take it back. */
    @PluginMethod
    public void pause(PluginCall call) {
        Boolean p = call.getBoolean("paused", false);
        JexiListenService.paused = p != null && p.booleanValue();
        if (!JexiListenService.paused) JexiListenService.pausedUntil = 0L;
        try {
            NotificationManager nm = (NotificationManager) ctx().getSystemService(Context.NOTIFICATION_SERVICE);
            nm.cancel(JexiListenService.NID_ALERT);
        } catch (Throwable ignore) {
        }
        call.resolve();
    }

    @PluginMethod
    public void dismissAlert(PluginCall call) {
        try {
            NotificationManager nm = (NotificationManager) ctx().getSystemService(Context.NOTIFICATION_SERVICE);
            nm.cancel(JexiListenService.NID_ALERT);
        } catch (Throwable ignore) {
        }
        call.resolve();
    }

    @PluginMethod
    public void openOverlaySettings(PluginCall call) {
        try {
            Intent i = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + ctx().getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx().startActivity(i);
            call.resolve();
        } catch (Throwable t) {
            call.reject("no_settings");
        }
    }
}
