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
            startActivityForResult(call, i, "onApplyResult");
        } catch (Exception e) {
            call.reject("Couldn't open the application page", e);
        }
    }

    @ActivityCallback
    private void onApplyResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject ret = new JSObject();
        ret.put("applied", result.getResultCode() == ApplyActivity.RESULT_APPLIED);
        call.resolve(ret);
    }
}
