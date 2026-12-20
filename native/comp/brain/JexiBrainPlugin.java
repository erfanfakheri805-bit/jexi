package com.jexi.assistant;

import android.app.ActivityManager;
import android.app.DownloadManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.StatFs;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;

/** Offline AI brain: downloads a model (system DownloadManager) and runs it on the phone. */
@CapacitorPlugin(name = "JexiBrain")
public class JexiBrainPlugin extends Plugin {

    private static final String PREFS = "jexi_brain";

    private Context ctx() {
        return getContext();
    }

    private SharedPreferences prefs() {
        return ctx().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private File modelsDir() {
        File base = ctx().getExternalFilesDir(null);
        if (base == null) base = ctx().getFilesDir();
        File d = new File(base, "models");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    @PluginMethod
    public void info(PluginCall call) {
        JSObject r = new JSObject();
        try {
            r.put("supported", LlmBridge.available());
            r.put("loaded", LlmBridge.loaded());
            r.put("sdk", Build.VERSION.SDK_INT);
            ActivityManager am = (ActivityManager) ctx().getSystemService(Context.ACTIVITY_SERVICE);
            ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
            am.getMemoryInfo(mi);
            r.put("ramMB", (int) (mi.totalMem / (1024L * 1024L)));
            File dir = modelsDir();
            StatFs fs = new StatFs(dir.getAbsolutePath());
            r.put("freeMB", (int) (fs.getAvailableBytes() / (1024L * 1024L)));
            JSArray files = new JSArray();
            File[] list = dir.listFiles();
            if (list != null) {
                for (File f : list) {
                    JSObject o = new JSObject();
                    o.put("name", f.getName());
                    o.put("path", f.getAbsolutePath());
                    o.put("size", f.length());
                    files.put(o);
                }
            }
            r.put("files", files);
        } catch (Throwable t) {
            r.put("error", String.valueOf(t));
        }
        call.resolve(r);
    }

    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url");
        String file = call.getString("file");
        if (url == null || file == null) {
            call.reject("bad_args");
            return;
        }
        Boolean mobileB = call.getBoolean("mobile", false);
        boolean mobile = mobileB != null && mobileB.booleanValue();
        try {
            DownloadManager dm = (DownloadManager) ctx().getSystemService(Context.DOWNLOAD_SERVICE);
            long old = prefs().getLong("dl_id", -1L);
            if (old >= 0) {
                try {
                    dm.remove(old);
                } catch (Exception ignore) {
                }
            }
            File dest = new File(modelsDir(), file);
            if (dest.exists()) dest.delete();
            DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
            r.setTitle("Jexi brain");
            r.setDescription(file);
            r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            r.setAllowedOverMetered(mobile);
            r.setAllowedOverRoaming(false);
            r.setDestinationUri(Uri.fromFile(dest));
            long id = dm.enqueue(r);
            prefs().edit().putLong("dl_id", id).putString("dl_file", dest.getAbsolutePath()).apply();
            JSObject o = new JSObject();
            o.put("id", id);
            o.put("path", dest.getAbsolutePath());
            call.resolve(o);
        } catch (Exception e) {
            call.reject("download_error: " + e.getMessage());
        }
    }

    @PluginMethod
    public void downloadStatus(PluginCall call) {
        JSObject o = new JSObject();
        long id = prefs().getLong("dl_id", -1L);
        String path = prefs().getString("dl_file", "");
        o.put("path", path);
        try {
            if (id >= 0) {
                DownloadManager dm = (DownloadManager) ctx().getSystemService(Context.DOWNLOAD_SERVICE);
                Cursor c = dm.query(new DownloadManager.Query().setFilterById(id));
                try {
                    if (c != null && c.moveToFirst()) {
                        int st = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                        long got = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
                        long total = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
                        int reason = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON));
                        String s;
                        if (st == DownloadManager.STATUS_SUCCESSFUL) {
                            s = "done";
                        } else if (st == DownloadManager.STATUS_FAILED) {
                            s = "failed";
                        } else if (st == DownloadManager.STATUS_PAUSED) {
                            s = (reason == DownloadManager.PAUSED_QUEUED_FOR_WIFI) ? "paused_wifi" : "paused_net";
                        } else {
                            s = "downloading";
                        }
                        o.put("state", s);
                        o.put("bytes", got);
                        o.put("total", total);
                        o.put("reason", reason);
                        if (path != null && path.length() > 0) o.put("size", new File(path).length());
                        call.resolve(o);
                        return;
                    }
                } finally {
                    if (c != null) c.close();
                }
            }
        } catch (Exception e) {
            o.put("error", String.valueOf(e));
        }
        File f = (path == null || path.length() == 0) ? null : new File(path);
        if (f != null && f.exists() && f.length() > 0) {
            o.put("state", "done");
            o.put("size", f.length());
        } else {
            o.put("state", "none");
        }
        call.resolve(o);
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        try {
            long id = prefs().getLong("dl_id", -1L);
            if (id >= 0) {
                DownloadManager dm = (DownloadManager) ctx().getSystemService(Context.DOWNLOAD_SERVICE);
                dm.remove(id);
            }
            prefs().edit().remove("dl_id").apply();
        } catch (Exception ignore) {
        }
        call.resolve();
    }

    @PluginMethod
    public void deleteModels(PluginCall call) {
        LlmBridge.unload();
        try {
            File[] list = modelsDir().listFiles();
            if (list != null) {
                for (File f : list) f.delete();
            }
            prefs().edit().remove("dl_id").remove("dl_file").apply();
        } catch (Exception ignore) {
        }
        call.resolve();
    }

    @PluginMethod
    public void load(final PluginCall call) {
        final String path = call.getString("path");
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    String r = LlmBridge.load(ctx(), path);
                    JSObject o = new JSObject();
                    o.put("ok", true);
                    o.put("info", r);
                    call.resolve(o);
                } catch (Throwable t) {
                    call.reject("load_failed: " + t.getClass().getSimpleName() + ": " + t.getMessage());
                }
            }
        }, "jexi-llm-load").start();
    }

    @PluginMethod
    public void generate(final PluginCall call) {
        final String system = call.getString("system", "");
        final String user = call.getString("user", "");
        final JSArray h = call.getArray("history");
        final String[] hist;
        if (h == null) {
            hist = new String[0];
        } else {
            hist = new String[h.length()];
            for (int i = 0; i < hist.length; i++) hist[i] = h.optString(i, "");
        }
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    String t = LlmBridge.generate(system, hist, user);
                    JSObject o = new JSObject();
                    o.put("text", t == null ? "" : t);
                    call.resolve(o);
                } catch (Throwable t) {
                    call.reject("generate_failed: " + t.getClass().getSimpleName() + ": " + t.getMessage());
                }
            }
        }, "jexi-llm-gen").start();
    }

    @PluginMethod
    public void unload(PluginCall call) {
        LlmBridge.unload();
        call.resolve();
    }
}
