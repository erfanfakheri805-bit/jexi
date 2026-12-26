package com.jexi.assistant;

import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;

/** Downloads and installs an offline Persian text-to-speech engine (a normal Android TTS app). */
@CapacitorPlugin(name = "JexiVoice")
public class JexiVoicePlugin extends Plugin {

    private Context ctx() {
        return getContext();
    }

    private SharedPreferences prefs() {
        return ctx().getSharedPreferences("jexi_voice", Context.MODE_PRIVATE);
    }

    @PluginMethod
    public void info(PluginCall call) {
        JSObject r = new JSObject();
        String abi = "arm64-v8a";
        try {
            if (Build.SUPPORTED_ABIS != null && Build.SUPPORTED_ABIS.length > 0) abi = Build.SUPPORTED_ABIS[0];
        } catch (Throwable ignore) {
        }
        r.put("abi", abi);
        boolean can = true;
        try {
            if (Build.VERSION.SDK_INT >= 26) can = ctx().getPackageManager().canRequestPackageInstalls();
        } catch (Throwable ignore) {
        }
        r.put("canInstall", can);
        // is the engine app already on the phone? is the installer file already downloaded?
        String found = "";
        try {
            PackageManager pm = ctx().getPackageManager();
            try {
                pm.getPackageInfo("com.k2fsa.sherpa.onnx.tts.engine", 0);
                found = "com.k2fsa.sherpa.onnx.tts.engine";
            } catch (Exception ignore) {
            }
            if (found.length() == 0) {
                for (ApplicationInfo ai : pm.getInstalledApplications(0)) {
                    String p = ai.packageName == null ? "" : ai.packageName.toLowerCase();
                    if ((p.contains("sherpa") || p.contains("k2fsa")) && p.contains("tts")) {
                        found = ai.packageName;
                        break;
                    }
                }
            }
        } catch (Throwable ignore) {
        }
        r.put("enginePkg", found);
        r.put("engineInstalled", found.length() > 0);
        String path = prefs().getString("dl_file", "");
        File f = path.length() == 0 ? null : new File(path);
        r.put("apkReady", f != null && f.exists() && f.length() > 20000000L);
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
            File dir = ctx().getExternalFilesDir("tts");
            if (dir == null) dir = new File(ctx().getFilesDir(), "tts");
            if (!dir.exists()) dir.mkdirs();
            File dest = new File(dir, file);
            if (dest.exists()) dest.delete();
            DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
            r.setTitle("Jexi voice");
            r.setDescription(file);
            r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            r.setAllowedOverMetered(mobile);
            r.setAllowedOverRoaming(false);
            r.setDestinationUri(Uri.fromFile(dest));
            long id = dm.enqueue(r);
            prefs().edit().putLong("dl_id", id).putString("dl_file", dest.getAbsolutePath()).apply();
            JSObject o = new JSObject();
            o.put("id", id);
            call.resolve(o);
        } catch (Exception e) {
            call.reject("download_error: " + e.getMessage());
        }
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject o = new JSObject();
        long id = prefs().getLong("dl_id", -1L);
        String path = prefs().getString("dl_file", "");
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
                        if (st == DownloadManager.STATUS_SUCCESSFUL) s = "done";
                        else if (st == DownloadManager.STATUS_FAILED) s = "failed";
                        else if (st == DownloadManager.STATUS_PAUSED) s = (reason == DownloadManager.PAUSED_QUEUED_FOR_WIFI) ? "paused_wifi" : "paused_net";
                        else s = "downloading";
                        o.put("state", s);
                        o.put("bytes", got);
                        o.put("total", total);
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
    public void install(PluginCall call) {
        String path = prefs().getString("dl_file", "");
        File f = new File(path);
        if (path.length() == 0 || !f.exists() || f.length() < 1000000L) {
            call.reject("no_file");
            return;
        }
        try {
            if (Build.VERSION.SDK_INT >= 26 && !ctx().getPackageManager().canRequestPackageInstalls()) {
                call.reject("not_allowed");
                return;
            }
            Uri uri = FileProvider.getUriForFile(ctx(), ctx().getPackageName() + ".fileprovider", f);
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(uri, "application/vnd.android.package-archive");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx().startActivity(i);
            call.resolve();
        } catch (Throwable t) {
            call.reject("install_error: " + t.getClass().getSimpleName() + ": " + t.getMessage());
        }
    }

    @PluginMethod
    public void openEngineApp(PluginCall call) {
        try {
            String pkg = call.getString("pkg", "");
            Intent i = ctx().getPackageManager().getLaunchIntentForPackage(pkg);
            if (i == null) {
                call.reject("no_launcher");
                return;
            }
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx().startActivity(i);
            call.resolve();
        } catch (Throwable t) {
            call.reject("open_failed");
        }
    }

    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        try {
            Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + ctx().getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx().startActivity(i);
            call.resolve();
        } catch (Throwable t) {
            call.reject("no_settings");
        }
    }

    @PluginMethod
    public void cancel(PluginCall call) {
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
}
