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
        if (data == null || !"https".equals(data.getScheme()) || !HOST.equals(data.getHost())) return;
        final String url = data.toString();
        if (getBridge() == null || getBridge().getWebView() == null) return;
        getBridge().getWebView().postDelayed(() -> getBridge().getWebView().loadUrl(url), 300);
    }
}
