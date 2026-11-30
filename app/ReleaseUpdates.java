package online.zgcc.yandu;

import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.text.InputType;
import android.webkit.JavascriptInterface;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.Toast;
import org.json.JSONObject;
import java.io.InputStream;
import java.math.BigInteger;
import java.net.URL;
import java.util.Scanner;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.HttpsURLConnection;

public final class ReleaseUpdates {
    private static final String REPO = "ZGCC3890/yandu-android";
    private static final String TOKEN = "github-update-access";
    private static final String NEED_ACCESS = "请设置 GitHub 授权，以便检查私有仓库的更新。";
    private final Reader owner;
    private final String installed;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private volatile String message = NEED_ACCESS;
    private int generation;
    private boolean visible;
    private AlertDialog updatePrompt;

    ReleaseUpdates(Reader owner, String installed) {
        this.owner = owner;
        this.installed = installed;
    }

    void foreground() {
        visible = true;
        check();
    }

    void background() {
        visible = false;
        generation++;
        if (updatePrompt != null) updatePrompt.dismiss();
    }

    void close() { worker.shutdownNow(); }

    @JavascriptInterface public String status() { return "当前版本 " + installed + " · " + message; }
    @JavascriptInterface public boolean configured() { return owner.hasSecret(TOKEN); }
    @JavascriptInterface public void checkNow() { owner.runOnUiThread(this::check); }
    @JavascriptInterface public void configure() { owner.runOnUiThread(this::showConfiguration); }

    private void setMessage(String text) {
        message = text;
        owner.refreshUpdateStatus();
    }

    private void showConfiguration() {
        if (!visible) return;
        EditText token = new EditText(owner);
        token.setSingleLine(true);
        token.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        token.setImportantForAutofill(android.view.View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        token.setHint("github_pat_…");
        LinearLayout field = new LinearLayout(owner);
        int padding = (int)(24 * owner.getResources().getDisplayMetrics().density);
        field.setPadding(padding, 0, padding, 0);
        field.addView(token, new LinearLayout.LayoutParams(-1, -2));
        AlertDialog.Builder builder = new AlertDialog.Builder(owner)
            .setTitle("GitHub 更新授权")
            .setMessage("在 GitHub 的 Fine-grained personal access tokens 中选择 " + REPO
                + "，授予 Contents 只读权限，再将令牌粘贴到这里。")
            .setView(field).setNegativeButton("取消", null).setPositiveButton("保存并检查", null);
        if (configured()) {
            builder.setNeutralButton("清除授权", (dialog, which) -> {
                owner.forgetSecret(TOKEN);
                check();
            });
        } else {
            builder.setNeutralButton("去 GitHub 创建", (dialog, which) ->
                openUrl("https://github.com/settings/personal-access-tokens/new?name=YanDu%20updates&target_name=ZGCC3890&contents=read"));
        }
        AlertDialog dialog = builder.show();
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            String value = token.getText().toString().trim();
            if (!value.matches("github_pat_[A-Za-z0-9_]{16,255}")) {
                token.setError("请填写 GitHub 的 fine-grained token");
                return;
            }
            try {
                owner.storeSecret(TOKEN, value);
                dialog.dismiss();
                check();
            } catch (Exception e) {
                token.setError("保存失败，请重试");
            }
        });
    }

    private void check() {
        if (!visible || owner.isFinishing()) return;
        final int request = ++generation;
        if (!configured()) {
            setMessage(NEED_ACCESS);
            return;
        }
        setMessage("正在查询 GitHub…");
        worker.execute(() -> {
            String status;
            String newer = null;
            HttpsURLConnection connection = null;
            try {
                connection = (HttpsURLConnection)new URL("https://api.github.com/repos/" + REPO + "/releases/latest").openConnection();
                connection.setInstanceFollowRedirects(false);
                connection.setUseCaches(false);
                connection.setConnectTimeout(7000);
                connection.setReadTimeout(9000);
                connection.setRequestProperty("Accept", "application/vnd.github+json");
                connection.setRequestProperty("User-Agent", "YanDu-Android/" + installed);
                connection.setRequestProperty("Authorization", "Bearer " + owner.readSecret(TOKEN));
                int code = connection.getResponseCode();
                if (code == 200) {
                    try (InputStream input = connection.getInputStream(); Scanner body = new Scanner(input, "UTF-8")) {
                        JSONObject release = new JSONObject(body.useDelimiter("\\A").next());
                        String tag = release.getString("tag_name");
                        if (release.getBoolean("draft") || release.getBoolean("prerelease"))
                            throw new IllegalArgumentException("Expected a stable release");
                        if (compareVersions(tag, installed) > 0) newer = tag;
                        status = newer == null ? "已是最新正式版。" : "可更新至 " + newer + "。";
                    }
                } else if (code == 401 || code == 403 || code == 404) {
                    status = "GitHub 无法读取 Release（" + code + "）。请检查令牌、仓库访问权限或请求限额。";
                } else {
                    status = "检查失败（HTTP " + code + "），可以稍后重试。";
                }
            } catch (IllegalArgumentException | org.json.JSONException error) {
                status = "无法识别 GitHub Release 的版本信息。";
            } catch (Exception error) {
                status = "暂时无法连接 GitHub 或读取授权，可以稍后重试。";
            } finally {
                if (connection != null) connection.disconnect();
            }
            final String result = status, tag = newer;
            owner.runOnUiThread(() -> {
                if (!visible || request != generation || owner.isDestroyed() || owner.isFinishing()) return;
                setMessage(result);
                if (tag != null) showRelease(tag);
            });
        });
    }

    // Published tags and Android versionName use dotted numeric versions, e.g. v1.10.0.
    static int compareVersions(String a, String b) {
        if (!a.matches("[vV]?[0-9]+(?:\\.[0-9]+){0,3}") || !b.matches("[vV]?[0-9]+(?:\\.[0-9]+){0,3}"))
            throw new IllegalArgumentException("Unrecognised version");
        String[] left = a.replaceFirst("^[vV]", "").split("\\.");
        String[] right = b.replaceFirst("^[vV]", "").split("\\.");
        for (int i = 0; i < Math.max(left.length, right.length); i++) {
            BigInteger x = i < left.length ? new BigInteger(left[i]) : BigInteger.ZERO;
            BigInteger y = i < right.length ? new BigInteger(right[i]) : BigInteger.ZERO;
            int order = x.compareTo(y);
            if (order != 0) return order;
        }
        return 0;
    }

    private void showRelease(String tag) {
        if (updatePrompt != null && updatePrompt.isShowing()) return;
        updatePrompt = new AlertDialog.Builder(owner).setTitle("研读有新版本 " + tag)
            .setMessage("当前版本为 " + installed + "。可前往 GitHub 下载新版 APK 并覆盖安装。")
            .setNegativeButton("稍后", null)
            .setPositiveButton("去 GitHub 下载", (dialog, which) ->
                openUrl("https://github.com/" + REPO + "/releases/tag/" + Uri.encode(tag))).show();
    }

    private void openUrl(String url) {
        try {
            owner.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (ActivityNotFoundException error) {
            Toast.makeText(owner, "未找到可打开 GitHub 的浏览器", Toast.LENGTH_LONG).show();
        }
    }
}
