package com.elsayed.personalradar;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

/** غلاف WebView لواجهة الرادار + تسجيل الجهاز للإشعارات + جدولة الفحص الدوري. */
public class MainActivity extends Activity {

    static final String BASE_URL = "https://personal-radar-api.elsayedabosama1.workers.dev";
    static final String EXTRA_PATH = "path";
    private static final int REQ_NOTIFICATIONS = 4101;

    private WebView web;
    private FrameLayout root;
    private ProgressBar progress;
    private LinearLayout errorView;
    private String pendingPath;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Notifications.ensureChannel(this);

        root = new FrameLayout(this);
        web = new WebView(this);
        progress = new ProgressBar(this);
        errorView = buildErrorView();

        FrameLayout.LayoutParams fill = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
        root.addView(web, fill);
        FrameLayout.LayoutParams spinner = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER);
        root.addView(progress, spinner);
        root.addView(errorView, fill);
        errorView.setVisibility(View.GONE);

        setContentView(root);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setSupportZoom(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        web.setBackgroundColor(Color.WHITE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN_MR1) {
            web.setLayoutDirection(View.LAYOUT_DIRECTION_LOCALE);
        }
        CookieManager.getInstance().setAcceptCookie(true);

        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleUrl(request.getUrl());
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                progress.setVisibility(View.GONE);
                errorView.setVisibility(View.GONE);
                // بعد أي تحميل ناجح: سجّل الجهاز لو لسه، وجدول الفحص.
                registerAsync();
                PollScheduler.schedule(getApplicationContext());
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    progress.setVisibility(View.GONE);
                    errorView.setVisibility(View.VISIBLE);
                }
            }
        });

        askNotificationPermission();
        pendingPath = extractPath(getIntent());
        open(pendingPath == null ? "/" : pendingPath);
    }

    private boolean handleUrl(Uri uri) {
        String host = uri.getHost();
        if (host == null) return false;
        if (host.endsWith("elsayedabosama1.workers.dev")) return false;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (Exception ignored) {
        }
        return true;
    }

    private void open(String path) {
        String target = BASE_URL + path;
        if (path.startsWith("http")) target = path;
        progress.setVisibility(View.VISIBLE);
        web.loadUrl(target);
    }

    private String extractPath(Intent intent) {
        if (intent == null) return null;
        String path = intent.getStringExtra(EXTRA_PATH);
        if (path == null || path.isEmpty()) return null;
        return path;
    }

    private LinearLayout buildErrorView() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackgroundColor(Color.WHITE);
        box.setPadding(48, 48, 48, 48);

        TextView title = new TextView(this);
        title.setText(R.string.error_title);
        title.setTextSize(20f);
        title.setGravity(Gravity.CENTER);

        TextView body = new TextView(this);
        body.setText(R.string.error_body);
        body.setTextSize(15f);
        body.setGravity(Gravity.CENTER);
        body.setPadding(0, 24, 0, 24);

        Button retry = new Button(this);
        retry.setText(R.string.retry);
        retry.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                errorView.setVisibility(View.GONE);
                open("/");
            }
        });

        box.addView(title);
        box.addView(body);
        box.addView(retry);
        return box;
    }

    private void askNotificationPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return;
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return;
        requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIFICATIONS);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String path = extractPath(intent);
        if (path != null) {
            errorView.setVisibility(View.GONE);
            open(path);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        registerAsync();
        PollScheduler.schedule(getApplicationContext());
    }

    /** الشبكة لا تعمل على الخيط الرئيسي: التسجيل يجري في خيط منفصل. */
    private void registerAsync() {
        final android.content.Context app = getApplicationContext();
        new Thread(new Runnable() {
            @Override
            public void run() {
                Api.ensureRegistered(app);
            }
        }).start();
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) {
            web.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.destroy();
        }
        super.onDestroy();
    }
}
