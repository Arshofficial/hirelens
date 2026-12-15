package com.hirelens.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import androidx.core.content.FileProvider;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/**
 * The in-app apply browser. Loads the employer's page in the user's own phone browser engine, fills empty fields
 * and attaches the resume after each page load, and never submits: the user reviews, completes any step the site
 * asks of them, and submits themselves.
 */
public class ApplyActivity extends Activity {
    public static final int RESULT_APPLIED = 10;

    private WebView web;
    private TextView status;
    private String fillJson = "{}";
    private String fillScript = "";
    private File resumeFile;
    private ValueCallback<Uri[]> pendingChooser;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        String url = getIntent().getStringExtra("url");
        String title = getIntent().getStringExtra("title");
        loadFillData();

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#0b0b0f"));

        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setPadding(dp(8), dp(6), dp(8), dp(6));
        Button close = button("Close");
        close.setOnClickListener(v -> finish());
        TextView name = new TextView(this);
        name.setText(title);
        name.setTextColor(Color.WHITE);
        name.setSingleLine(true);
        name.setPadding(dp(8), 0, dp(8), 0);
        Button refill = button("Fill again");
        refill.setOnClickListener(v -> fill());
        Button done = button("I submitted it");
        done.setOnClickListener(v -> {
            setResult(RESULT_APPLIED);
            finish();
        });
        bar.addView(close);
        bar.addView(name, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        bar.addView(refill);
        bar.addView(done);

        status = new TextView(this);
        status.setTextColor(Color.parseColor("#c7d2fe"));
        status.setTextSize(12);
        status.setPadding(dp(12), dp(2), dp(12), dp(6));
        status.setText("Opening the employer's page…");

        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        android.webkit.CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                String scheme = req.getUrl().getScheme();
                return !("https".equals(scheme) || "http".equals(scheme)); // stay on the web; ignore app links
            }

            @Override
            public void onPageFinished(WebView view, String u) {
                view.postDelayed(ApplyActivity.this::fill, 1200);
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
                chooseFile(cb, params);
                return true;
            }
        });

        root.addView(bar);
        root.addView(status);
        root.addView(web, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        TextView foot = new TextView(this);
        foot.setText("Hirelens AI never submits for you. Check every field, complete any step the site asks for, then submit.");
        foot.setTextColor(Color.parseColor("#a1a1aa"));
        foot.setTextSize(11);
        foot.setPadding(dp(12), dp(6), dp(12), dp(8));
        root.addView(foot);
        setContentView(root);
        web.loadUrl(url);
    }

    private Button button(String text) {
        Button b = new Button(this);
        b.setText(text);
        b.setAllCaps(false);
        b.setTextSize(13);
        return b;
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    /** Read the kit the web app handed over, and keep the resume as a file for upload pickers. */
    private void loadFillData() {
        try {
            File f = new File(getCacheDir(), "hirelens-fill.json");
            byte[] buf = new byte[(int) f.length()];
            try (FileInputStream in = new FileInputStream(f)) {
                int off = 0;
                while (off < buf.length) {
                    int n = in.read(buf, off, buf.length - off);
                    if (n < 0) break;
                    off += n;
                }
            }
            fillJson = new String(buf, StandardCharsets.UTF_8);
            f.delete();
            JSONObject resume = new JSONObject(fillJson).optJSONObject("resume");
            if (resume != null) {
                File dir = new File(getCacheDir(), "resume");
                dir.mkdirs();
                resumeFile = new File(dir, resume.optString("name", "Resume.pdf").replaceAll("[^\\w .-]", " "));
                try (FileOutputStream out = new FileOutputStream(resumeFile)) {
                    out.write(Base64.decode(resume.optString("base64", ""), Base64.DEFAULT));
                }
            }
            try (java.io.InputStream in = getAssets().open("hirelens-fill.js")) {
                byte[] js = new byte[in.available()];
                int off = 0;
                while (off < js.length) {
                    int n = in.read(js, off, js.length - off);
                    if (n < 0) break;
                    off += n;
                }
                fillScript = new String(js, StandardCharsets.UTF_8);
            }
        } catch (Exception e) {
            fillJson = "{}";
        }
    }

    /** Fill this page (all frames the page allows) and attach the resume; show what was done. */
    private void fill() {
        if (web == null) return;
        web.evaluateJavascript(fillScript + ";window.__hirelensFill(JSON.parse(" + JSONObject.quote(fillJson) + "))", value -> {
            try {
                String raw = new org.json.JSONTokener(value).nextValue().toString();
                JSONObject r = new JSONObject(raw);
                int n = r.optInt("filled");
                boolean att = r.optBoolean("resume");
                status.setText("Filled " + n + " field" + (n == 1 ? "" : "s") + (att ? " · Resume attached" : "") + ". Check everything, then submit.");
            } catch (Exception e) {
                status.setText("Check the form, then submit.");
            }
        });
    }

    /** A file field was tapped: offer the Hirelens AI resume first, or the phone's own picker. */
    private void chooseFile(ValueCallback<Uri[]> cb, WebChromeClient.FileChooserParams params) {
        pendingChooser = cb;
        if (resumeFile == null || !resumeFile.exists()) {
            openPicker(params);
            return;
        }
        new AlertDialog.Builder(this)
            .setTitle("Attach a file")
            .setItems(new CharSequence[] { "Your Hirelens AI resume (" + resumeFile.getName() + ")", "Choose another file" }, (d, which) -> {
                if (which == 0) {
                    Uri uri = FileProvider.getUriForFile(this, getPackageName() + ".fileprovider", resumeFile);
                    pendingChooser.onReceiveValue(new Uri[] { uri });
                    pendingChooser = null;
                } else {
                    openPicker(params);
                }
            })
            .setOnCancelListener(d -> {
                if (pendingChooser != null) pendingChooser.onReceiveValue(null);
                pendingChooser = null;
            })
            .show();
    }

    private void openPicker(WebChromeClient.FileChooserParams params) {
        try {
            startActivityForResult(params.createIntent(), 42);
        } catch (Exception e) {
            if (pendingChooser != null) pendingChooser.onReceiveValue(null);
            pendingChooser = null;
            Toast.makeText(this, "No file picker found", Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    protected void onActivityResult(int req, int code, Intent data) {
        super.onActivityResult(req, code, data);
        if (req == 42 && pendingChooser != null) {
            pendingChooser.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(code, data));
            pendingChooser = null;
        }
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (resumeFile != null) resumeFile.delete(); // nothing of the user's is kept on the phone
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
