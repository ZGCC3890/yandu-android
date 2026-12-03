package online.zgcc.yandu;

import android.app.AlertDialog;
import android.app.DownloadManager;
import android.app.ProgressDialog;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Locale;
import java.util.concurrent.ExecutorService;

final class UpdateDownload {
    static final class Asset {
        final String tag, url, digest;
        final long size;
        Asset(String tag, String url, String digest, long size) {
            this.tag = tag; this.url = url; this.digest = digest; this.size = size;
        }
        static Asset fromRelease(JSONObject release, String tag, String repo) throws JSONException {
            String name = "YanDu-" + tag.replaceFirst("^[vV]", "") + ".apk";
            String url = "https://github.com/" + repo + "/releases/download/" + tag + "/" + name;
            JSONArray assets = release.getJSONArray("assets");
            for (int i = 0; i < assets.length(); i++) {
                JSONObject a = assets.getJSONObject(i);
                String digest = a.optString("digest");
                if (name.equals(a.optString("name")) && url.equals(a.optString("browser_download_url"))
                        && "uploaded".equals(a.optString("state")) && a.optLong("size") > 0
                        && digest.matches("sha256:[0-9a-fA-F]{64}"))
                    return new Asset(tag, url, digest.substring(7), a.getLong("size"));
            }
            throw new JSONException("Missing release APK");
        }
    }

    private final Reader owner;
    private final ReleaseUpdates updates;
    private final DownloadManager manager;
    private final SharedPreferences prefs;
    private final ExecutorService worker;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable poll = this::refresh;
    private ProgressDialog progress;
    private AlertDialog prompt;
    private boolean visible, verifying;

    UpdateDownload(Reader owner, ReleaseUpdates updates, ExecutorService worker, String installed) {
        this.owner = owner; this.updates = updates; this.worker = worker;
        manager = (DownloadManager)owner.getSystemService(Context.DOWNLOAD_SERVICE);
        prefs = owner.getSharedPreferences("apk-update", Context.MODE_PRIVATE);
        if (pending() && ReleaseUpdates.compareVersions(prefs.getString("tag", installed), installed) <= 0) discard();
    }

    boolean pending() { return id() != -1; }
    private long id() { return prefs.getLong("id", -1); }

    void start(Asset asset) {
        if (pending()) { refresh(); return; }
        try {
            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(asset.url))
                    .setTitle("研读 " + asset.tag).setMimeType("application/vnd.android.package-archive");
            long downloadId = manager.enqueue(request);
            prefs.edit().putLong("id", downloadId).putString("tag", asset.tag)
                    .putString("digest", asset.digest).putLong("size", asset.size).apply();
            refresh();
        } catch (RuntimeException e) { fail("无法启动安卓下载服务。请检查下载管理器后再试。"); }
    }

    void foreground() { visible = true; }
    void background() {
        visible = false;
        handler.removeCallbacks(poll);
        hideProgress();
        if (prompt != null) { prompt.dismiss(); prompt = null; }
    }
    private void hideProgress() {
        if (progress != null) { progress.dismiss(); progress = null; }
    }
    private void discard() {
        long old = id();
        prefs.edit().clear().apply();
        if (old != -1) { try { manager.remove(old); } catch (RuntimeException ignored) {} }
        handler.removeCallbacks(poll);
        hideProgress();
    }
    private void fail(String message) {
        discard();
        updates.setMessage(message);
        if (visible) prompt = new AlertDialog.Builder(owner).setTitle("更新未完成")
                .setMessage(message).setNegativeButton("关闭", null)
                .setPositiveButton("重新检查", (d,w) -> updates.checkNow()).show();
    }

    void refresh() {
        handler.removeCallbacks(poll);
        if (!visible || !pending() || verifying || (prompt != null && prompt.isShowing())) return;
        long current = id();
        try (Cursor c = manager.query(new DownloadManager.Query().setFilterById(current))) {
            if (c == null || !c.moveToFirst() || c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)) == DownloadManager.STATUS_FAILED) {
                fail("下载失败，请检查网络和剩余存储空间后重试。"); return;
            }
            if (c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)) == DownloadManager.STATUS_SUCCESSFUL) {
                hideProgress();
                Uri uri = manager.getUriForDownloadedFile(current);
                if (uri == null) { fail("下载文件已失效，请重试。"); return; }
                verifying = true;
                updates.setMessage("正在校验安装包…");
                String tag = prefs.getString("tag", ""), digest = prefs.getString("digest", "");
                long size = prefs.getLong("size", 0);
                worker.execute(() -> {
                    boolean ok = verify(uri, tag, digest, size);
                    owner.runOnUiThread(() -> {
                        verifying = false;
                        if (owner.isDestroyed() || !visible || current != id()) return;
                        if (ok) offerInstall(uri, tag); else fail("安装包校验失败，请重新下载。");
                    });
                });
                return;
            }
            if (progress == null) {
                progress = new ProgressDialog(owner);
                progress.setTitle("正在下载研读 " + prefs.getString("tag",""));
                progress.setProgressStyle(ProgressDialog.STYLE_HORIZONTAL);
                progress.setMax(100);
                progress.setCancelable(false);
                progress.setButton(ProgressDialog.BUTTON_NEGATIVE, "取消下载", (d,w) -> {
                    discard(); updates.setMessage("已取消下载。");
                });
                progress.show();
            }
            long bytes = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
            progress.setProgress((int)Math.min(100, bytes * 100 / prefs.getLong("size", 1)));
            updates.setMessage("正在下载更新 " + progress.getProgress() + "%");
            handler.postDelayed(poll, 600);
        } catch (RuntimeException e) { fail("读取下载任务失败，请重试。"); }
    }

    private boolean verify(Uri uri, String tag, String expected, long size) {
        File temp = null;
        try {
            temp = File.createTempFile("check-update-", ".apk", owner.getCacheDir());
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            try (InputStream in = owner.getContentResolver().openInputStream(uri);
                 FileOutputStream out = new FileOutputStream(temp)) {
                byte[] buffer = new byte[16384];
                int n; long count = 0;
                while ((n = in.read(buffer)) != -1) {
                    count += n;
                    if (count > size) return false;
                    digest.update(buffer, 0, n); out.write(buffer, 0, n);
                }
                if (count != size) return false;
            }
            StringBuilder hex = new StringBuilder();
            for (byte b : digest.digest()) hex.append(String.format(Locale.ROOT,"%02x", b));
            if (!expected.equalsIgnoreCase(hex.toString())) return false;
            PackageManager pm = owner.getPackageManager();
            PackageInfo candidate = pm.getPackageArchiveInfo(temp.getAbsolutePath(), PackageManager.GET_SIGNATURES);
            PackageInfo current = pm.getPackageInfo(owner.getPackageName(), PackageManager.GET_SIGNATURES);
            return candidate != null && current.packageName.equals(candidate.packageName)
                    && candidate.versionCode > current.versionCode && candidate.signatures != null
                    && Arrays.equals(current.signatures, candidate.signatures)
                    && tag.replaceFirst("^[vV]", "").equals(candidate.versionName);
        } catch (Exception e) { return false; }
        finally { if (temp != null) temp.delete(); }
    }

    private void offerInstall(Uri uri, String tag) {
        updates.setMessage(tag + " 已下载，安装包校验通过。");
        prompt = new AlertDialog.Builder(owner).setTitle("安装研读 " + tag + "？")
                .setMessage("安装包已就绪，点击安装后由安卓系统确认更新。")
                .setNegativeButton("稍后", null).setPositiveButton("安装", (dialog, which) -> {
                    try {
                        if (!owner.getPackageManager().canRequestPackageInstalls()) {
                            owner.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                    Uri.parse("package:" + owner.getPackageName())));
                        } else {
                            owner.startActivity(new Intent(Intent.ACTION_VIEW)
                                    .setDataAndType(uri,"application/vnd.android.package-archive")
                                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
                        }
                    } catch (RuntimeException e) { updates.setMessage("无法打开系统安装界面，请检查设备的应用安装设置。"); }
                }).show();
    }
}
