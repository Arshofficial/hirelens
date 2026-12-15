package com.hirelens.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final String HOST = "hirelens-web.onrender.com";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ApplyBrowserPlugin.class);
        super.onCreate(savedInstanceState);
        openLink(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        openLink(intent);
    }

    /** A Hirelens AI link (e.g. /?job=…&apply=ai from an Android browser): show that page in the app. */
    private void openLink(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return;
        Uri data = intent.getData();
        if (data == null) return;
        final String url;
        if ("com.hirelens.app".equals(data.getScheme()) && "auth".equals(data.getHost())) {
            // Back from Google sign-in in the phone's browser: finish signing in on the app's own callback page.
            String q = data.getEncodedQuery();
            String f = data.getEncodedFragment();
            url = "https://" + HOST + "/auth/callback/" + (q != null ? "?" + q : "") + (f != null ? "#" + f : "");
        } else if ("https".equals(data.getScheme()) && HOST.equals(data.getHost())) {
            url = data.toString();
        } else {
            return;
        }
        if (getBridge() == null || getBridge().getWebView() == null) return;
        getBridge().getWebView().postDelayed(() -> getBridge().getWebView().loadUrl(url), 300);
    }
}
