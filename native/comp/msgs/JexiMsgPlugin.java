package com.jexi.assistant;

import android.content.Context;
import android.content.SharedPreferences;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Recent chat messages, reading them aloud and answering them. */
@CapacitorPlugin(name = "JexiMsg")
public class JexiMsgPlugin extends Plugin {

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences("jexi_prefs", Context.MODE_PRIVATE);
    }

    @PluginMethod
    public void configure(PluginCall call) {
        SharedPreferences.Editor e = prefs().edit();
        Boolean a = call.getBoolean("announce");
        if (a != null) e.putBoolean("msg_announce", a.booleanValue());
        String p = call.getString("prefix");
        if (p != null) e.putString("msg_prefix", p);
        e.apply();
        call.resolve();
    }

    @PluginMethod
    public void list(PluginCall call) {
        JSObject r = new JSObject();
        JSArray arr = new JSArray();
        synchronized (JexiNotificationListener.recent) {
            int limit = 12;
            Integer l = call.getInt("limit", 12);
            if (l != null) limit = l.intValue();
            int i = 0;
            for (JexiNotificationListener.Msg m : JexiNotificationListener.recent) {
                if (i++ >= limit) break;
                JSObject o = new JSObject();
                o.put("app", m.app);
                o.put("sender", m.sender);
                o.put("text", m.text);
                o.put("time", m.time);
                arr.put(o);
            }
        }
        r.put("enabled", JexiNotificationListener.instance != null);
        r.put("items", arr);
        call.resolve(r);
    }

    @PluginMethod
    public void reply(PluginCall call) {
        JexiNotificationListener l = JexiNotificationListener.instance;
        JSObject r = new JSObject();
        if (l == null) {
            r.put("ok", false);
            r.put("reason", "listener_off");
            call.resolve(r);
            return;
        }
        String to = call.getString("to", "");
        String text = call.getString("text", "");
        boolean ok = l.reply(to, text);
        r.put("ok", ok);
        if (!ok) r.put("reason", "not_found");
        call.resolve(r);
    }

    @PluginMethod
    public void clear(PluginCall call) {
        synchronized (JexiNotificationListener.recent) {
            JexiNotificationListener.recent.clear();
        }
        call.resolve();
    }
}
