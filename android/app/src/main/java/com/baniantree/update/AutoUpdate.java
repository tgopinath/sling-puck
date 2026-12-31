package com.baniantree.update;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.Application;
import android.content.ActivityNotFoundException;
import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import com.google.android.play.core.appupdate.AppUpdateManager;
import com.google.android.play.core.appupdate.AppUpdateManagerFactory;
import com.google.android.play.core.appupdate.AppUpdateOptions;
import com.google.android.play.core.install.model.AppUpdateType;
import com.google.android.play.core.install.model.UpdateAvailability;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.lang.ref.WeakReference;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONObject;

/**
 * Keeps installed copies up to date. Starts by itself (a ContentProvider in the manifest); no app code needed.
 *
 *  - Installed from Google Play: Play's own full-screen update. Never looks anywhere else, as Play's rules require.
 *  - Installed from an APK: reads the public list at FEED and offers the newer APK. Android itself asks the person
 *    to confirm the install, and refuses it unless it is signed with the same key as the installed copy.
 *
 * Apps without the INTERNET permission only get the Play part.
 * Master copy: android-wrappers/shared/update. Change it there, then run add-updates.py again.
 */
public class AutoUpdate extends ContentProvider implements Application.ActivityLifecycleCallbacks {
    private static final String TAG = "AutoUpdate";
    private static final String FEED = "https://apps.baniantreee.com/updates.json";
    private static final String[] TRUSTED = {
        "https://github.com/tgopinath/", "https://games.baniantreee.com/", "https://apps.baniantreee.com/"
    };
    private static final String PREFS = "baniantree_update";
    private static final long HOUR = 3600_000L;
    private static final long PLAY_EVERY = HOUR, FEED_EVERY = 6 * HOUR, LATER = 24 * HOUR;
    private static final int REQUEST = 48211;

    private long lastPlayCheck, lastFeedCheck;
    private boolean playUpdateRunning, dialogOpen;

    @Override
    public boolean onCreate() {
        Context c = getContext();
        Context app = c == null ? null : c.getApplicationContext();
        if (app instanceof Application) ((Application) app).registerActivityLifecycleCallbacks(this);
        else if (c instanceof Application) ((Application) c).registerActivityLifecycleCallbacks(this);
        return true;
    }

    @Override
    public void onActivityResumed(Activity a) {
        String name = a.getClass().getName();
        if (name.startsWith("com.google.") || name.startsWith("com.android.")) return; // ads, sign-in and Play screens
        try {
            if (!fromPlay(a)) checkFeed(a);
            else if (!playHandledByApp(a)) checkPlay(a);
        } catch (Throwable t) {
            Log.w(TAG, "Update check skipped", t); // an update check must never break the app
        }
    }

    private static boolean fromPlay(Context c) {
        try {
            PackageManager pm = c.getPackageManager();
            String by = Build.VERSION.SDK_INT >= 30
                ? pm.getInstallSourceInfo(c.getPackageName()).getInstallingPackageName()
                : pm.getInstallerPackageName(c.getPackageName());
            return "com.android.vending".equals(by);
        } catch (Exception e) {
            return true; // unknown: stay with Play, which does nothing for other installs
        }
    }

    /** For an app that already runs Play updates itself: <meta-data android:name="com.baniantree.update.apkOnly" android:value="true" /> */
    private static boolean playHandledByApp(Context c) throws PackageManager.NameNotFoundException {
        Bundle meta = c.getPackageManager().getApplicationInfo(c.getPackageName(), PackageManager.GET_META_DATA).metaData;
        return meta != null && meta.getBoolean("com.baniantree.update.apkOnly", false);
    }

    // ---- Google Play ----

    private void checkPlay(Activity a) {
        long now = System.currentTimeMillis();
        if (!playUpdateRunning && now - lastPlayCheck < PLAY_EVERY) return;
        lastPlayCheck = now;
        WeakReference<Activity> ref = new WeakReference<>(a);
        AppUpdateManager m = AppUpdateManagerFactory.create(a.getApplicationContext());
        m.getAppUpdateInfo().addOnSuccessListener(info -> {
            int state = info.updateAvailability();
            boolean resume = state == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS;
            boolean fresh = state == UpdateAvailability.UPDATE_AVAILABLE && info.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE);
            // After "not now" the screen resumes with an update still available: don't open it again right away.
            boolean declined = playUpdateRunning && !resume;
            playUpdateRunning = false;
            Activity act = ref.get();
            if (declined || !(resume || fresh) || act == null || act.isFinishing()) return;
            try {
                playUpdateRunning = m.startUpdateFlowForResult(info, act, AppUpdateOptions.newBuilder(AppUpdateType.IMMEDIATE).build(), REQUEST);
            } catch (Exception e) {
                Log.w(TAG, "Play update did not start", e);
            }
        }).addOnFailureListener(e -> { playUpdateRunning = false; Log.i(TAG, "Play has no update information: " + e.getMessage()); });
    }

    // ---- APK installs ----

    private void checkFeed(Activity a) {
        long now = System.currentTimeMillis();
        SharedPreferences prefs = a.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (dialogOpen || now - lastFeedCheck < FEED_EVERY || now < prefs.getLong("later", 0)) return;
        if (a.checkSelfPermission(Manifest.permission.INTERNET) != PackageManager.PERMISSION_GRANTED) return;
        lastFeedCheck = now;
        WeakReference<Activity> ref = new WeakReference<>(a);
        String pkg = a.getPackageName();
        long have = versionCode(a);
        new Thread(() -> {
            try {
                JSONObject app = new JSONObject(fetch(FEED)).getJSONObject("apps").optJSONObject(pkg);
                if (app == null || app.getLong("versionCode") <= have) return;
                String url = app.getString("url"), version = app.optString("versionName");
                if (!trusted(url)) return;
                Activity act = ref.get();
                if (act != null) act.runOnUiThread(() -> offer(ref.get(), version, url));
            } catch (Exception e) {
                lastFeedCheck = 0; // offline: try again the next time the app opens
                Log.i(TAG, "Could not check for updates: " + e.getMessage());
            }
        }, "update-check").start();
    }

    private void offer(Activity a, String version, String url) {
        if (a == null || a.isFinishing() || a.isDestroyed() || dialogOpen) return;
        dialogOpen = true;
        CharSequence label = a.getApplicationInfo().loadLabel(a.getPackageManager());
        new AlertDialog.Builder(a)
            .setTitle("Update available")
            .setMessage("A newer version of " + label + (version.isEmpty() ? "" : " (" + version + ")")
                + " is ready. It downloads in your browser; open the file to install it. Your data stays.")
            .setPositiveButton("Update", (d, w) -> {
                try {
                    a.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                } catch (ActivityNotFoundException e) {
                    Log.w(TAG, "No browser to download the update", e);
                }
            })
            .setNegativeButton("Later", (d, w) -> later(a))
            .setOnCancelListener(d -> later(a))
            .setOnDismissListener(d -> dialogOpen = false)
            .show();
    }

    private static void later(Context c) {
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putLong("later", System.currentTimeMillis() + LATER).apply();
    }

    static boolean trusted(String url) {
        for (String t : TRUSTED) if (url.startsWith(t)) return true;
        return false;
    }

    @SuppressWarnings("deprecation")
    private static long versionCode(Context c) {
        try {
            PackageInfo p = c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
            return Build.VERSION.SDK_INT >= 28 ? p.getLongVersionCode() : p.versionCode;
        } catch (PackageManager.NameNotFoundException e) {
            return Long.MAX_VALUE;
        }
    }

    private static String fetch(String address) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(address).openConnection();
        try {
            c.setConnectTimeout(8000);
            c.setReadTimeout(8000);
            if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                for (int n; (n = in.read(buf)) > 0; ) {
                    out.write(buf, 0, n);
                    if (out.size() > 512 * 1024) throw new Exception("list too large");
                }
                return out.toString("UTF-8");
            }
        } finally {
            c.disconnect();
        }
    }

    // ---- unused parts of the two interfaces ----
    @Override public void onActivityCreated(Activity a, Bundle b) {}
    @Override public void onActivityStarted(Activity a) {}
    @Override public void onActivityPaused(Activity a) {}
    @Override public void onActivityStopped(Activity a) {}
    @Override public void onActivitySaveInstanceState(Activity a, Bundle b) {}
    @Override public void onActivityDestroyed(Activity a) {}
    @Override public Cursor query(Uri u, String[] p, String s, String[] a, String o) { return null; }
    @Override public String getType(Uri u) { return null; }
    @Override public Uri insert(Uri u, ContentValues v) { return null; }
    @Override public int delete(Uri u, String s, String[] a) { return 0; }
    @Override public int update(Uri u, ContentValues v, String s, String[] a) { return 0; }
}
