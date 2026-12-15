package com.hirelens.app;

import android.content.Intent;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;

/**
 * ApplyBrowser.open({ url, fill }) from the Hirelens AI web app: opens the employer's application page inside the app,
 * fills it from the user's kit and attaches their resume. The user checks it, completes any step the site asks for
 * and submits. Resolves with { applied: true } when they tap "I submitted it".
 */
@CapacitorPlugin(name = "ApplyBrowser")
public class ApplyBrowserPlugin extends Plugin {

    @PluginMethod
    public void open(PluginCall call) {
        String url = call.getString("url");
        String fill = call.getString("fill", "{}");
        if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) {
            call.reject("A job link is needed");
            return;
        }
        try {
            // The fill data (with the resume) can be large: hand it over in a private cache file, not the intent.
            File f = new File(getContext().getCacheDir(), "hirelens-fill.json");
            try (FileOutputStream out = new FileOutputStream(f)) {
                out.write(fill.getBytes("UTF-8"));
            }
            Intent i = new Intent(getContext(), ApplyActivity.class);
            i.putExtra("url", url);
            i.putExtra("title", call.getString("title", "Apply"));
            i.putExtra("keepSignIns", Boolean.TRUE.equals(call.getBoolean("keepSignIns", false)));
            startActivityForResult(call, i, "onApplyResult");
        } catch (Exception e) {
            call.reject("Couldn't open the application page", e);
        }
    }

    /** Opens a page in the phone's browser (Google sign-in can't run inside an app's web view). */
    @PluginMethod
    public void openExternal(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !url.startsWith("https://")) {
            call.reject("An https link is needed");
            return;
        }
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, android.net.Uri.parse(url));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("No browser found", e);
        }
    }

    /** Signs the person out of every job site they used in the app (removes the apply browser's cookies). */
    @PluginMethod
    public void clearSignIns(PluginCall call) {
        android.webkit.CookieManager.getInstance().removeAllCookies(ok -> {
            android.webkit.CookieManager.getInstance().flush();
            call.resolve();
        });
    }

    @ActivityCallback
    private void onApplyResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject ret = new JSObject();
        ret.put("applied", result.getResultCode() == ApplyActivity.RESULT_APPLIED);
        call.resolve(ret);
    }
}
