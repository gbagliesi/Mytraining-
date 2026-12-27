package io.github.gbagliesi.mytraining;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.ViewGroup;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

/**
 * Mytraining for Fire TV / Android TV: a full-screen window on the web app, plus the two things
 * a web page cannot do there, Bluetooth and speech (see Bridge). The rest updates with the site.
 */
public class MainActivity extends Activity {
    static final String ORIGIN = "https://gbagliesi.github.io";
    static final String HOME = ORIGIN + "/Mytraining-/";
    private static final int PICK_FILES = 7;

    private FrameLayout root;
    private WebView web;
    private Bridge bridge;
    private ValueCallback<Uri[]> picking;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        setContentView(root);
        bridge = new Bridge(this);
        open(HOME);
    }

    private void open(String url) {
        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setUserAgentString(s.getUserAgentString() + " MytrainingTV/1");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        bridge.attach(web);
        web.requestFocus();
        web.loadUrl(url);
    }

    @Override
    protected void onPause() { super.onPause(); bridge.hush(); web.onPause(); }

    @Override
    protected void onResume() { super.onResume(); web.onResume(); }

    @Override
    protected void onDestroy() { bridge.close(); web.destroy(); super.onDestroy(); }

    /** Remote "Back": the web app closes the dialog, pauses the workout or returns to its first page; from there the app exits. */
    @Override
    public void onBackPressed() {
        web.evaluateJavascript("(window.mytrainingBack ? window.mytrainingBack() : false)", value -> {
            if (!"true".equals(value)) finish();
        });
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] names, int[] results) { bridge.onPermissions(code, results); }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        if (code != PICK_FILES || picking == null) { super.onActivityResult(code, result, data); return; }
        Uri[] files = null;
        if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                files = new Uri[data.getClipData().getItemCount()];
                for (int i = 0; i < files.length; i++) files[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data.getData() != null) files = new Uri[] { data.getData() };
        }
        picking.onReceiveValue(files);
        picking = null;
    }

    private class Client extends WebViewClient {
        @Override
        public void onPageStarted(WebView view, String url, Bitmap icon) { bridge.reset(); }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            Uri u = req.getUrl();
            if (!req.isForMainFrame() || u.toString().startsWith(HOME)) return false;
            if (!"https".equals(u.getScheme())) return true;
            try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException e) { /* nothing can open it */ }
            return true;
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
            if (!req.isForMainFrame()) return;
            String html = "<html><body style=\"background:#14181b;color:#f4f3ef;font-family:sans-serif;display:flex;"
                + "align-items:center;justify-content:center;height:100vh;margin:0;text-align:center\"><div>"
                + "<h1>Mytraining non si apre</h1><p style=\"font-size:22px\">Controlla la connessione a Internet.</p>"
                + "<button autofocus onclick=\"location.href='" + HOME + "'\" style=\"font-size:26px;padding:16px 36px;"
                + "border-radius:12px;border:0;background:#b9301a;color:#fff\">Riprova</button></div></body></html>";
            view.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
        }

        /** A stick has little memory: if the system kills the page, open it again instead of crashing. */
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            if (view != web) return true;
            bridge.reset();
            root.removeView(web);
            web.destroy();
            open(HOME);
            return true;
        }
    }

    private class Chrome extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (picking != null) picking.onReceiveValue(null);
            picking = callback;
            Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            try { startActivityForResult(i, PICK_FILES); } catch (ActivityNotFoundException e) {
                picking = null;
                callback.onReceiveValue(null);
                bridge.tell("Questo dispositivo non ha un'app per scegliere i file.");
            }
            return true;
        }
    }
}
