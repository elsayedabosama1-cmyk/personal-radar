package com.elsayed.personalradar;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.webkit.CookieManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** اتصال مباشر بالـWorker: تسجيل الجهاز وسحب التنبيهات الجديدة. لا خدمة وسيطة ولا حساب خارجي. */
final class Api {

    static final String PREFS = "radar_prefs";
    static final String KEY_DEVICE = "device_key";
    static final String KEY_LAST_ID = "last_alert_id";

    private Api() {}

    static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static class ApiException extends Exception {
        final int code;

        ApiException(int code, String body) {
            super("HTTP " + code + ": " + body);
            this.code = code;
        }
    }

    private static String readAll(InputStream in) throws Exception {
        StringBuilder sb = new StringBuilder();
        BufferedReader reader = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
        String line;
        while ((line = reader.readLine()) != null) sb.append(line);
        reader.close();
        return sb.toString();
    }

    static String request(String method, String path, String body, String cookie) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(MainActivity.BASE_URL + path).openConnection();
        conn.setRequestMethod(method);
        conn.setConnectTimeout(15000);
        conn.setReadTimeout(20000);
        conn.setRequestProperty("Accept", "application/json");
        if (cookie != null) conn.setRequestProperty("Cookie", cookie);
        if (body != null) {
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            OutputStream os = conn.getOutputStream();
            os.write(body.getBytes(StandardCharsets.UTF_8));
            os.flush();
            os.close();
        }
        int code = conn.getResponseCode();
        InputStream stream = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
        String text = stream != null ? readAll(stream) : "";
        conn.disconnect();
        if (code >= 400) throw new ApiException(code, text);
        return text;
    }

    /** يسجّل الجهاز مرة واحدة بعد تسجيل الدخول في الواجهة. يحتاج كوكي الجلسة من الـWebView. */
    static boolean ensureRegistered(Context ctx) {
        try {
            SharedPreferences p = prefs(ctx);
            String existing = p.getString(KEY_DEVICE, null);
            String cookie = CookieManager.getInstance().getCookie(MainActivity.BASE_URL);
            if (cookie == null || cookie.isEmpty()) return false;

            JSONObject body = new JSONObject();
            if (existing != null && existing.length() > 0) body.put("device_key", existing);
            body.put("label", (Build.MANUFACTURER + " " + Build.MODEL).trim());
            body.put("platform", "android");

            JSONObject res = new JSONObject(request("POST", "/api/push/register", body.toString(), cookie));
            String key = res.optString("device_key", "");
            if (key.isEmpty()) return false;
            p.edit()
                    .putString(KEY_DEVICE, key)
                    .putLong(KEY_LAST_ID, res.optLong("cursor", 0L))
                    .apply();
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /** يسحب التنبيهات الجديدة ويعرضها كإشعارات محلية. يرجع عدد الإشعارات المعروضة. */
    static int poll(Context ctx) {
        try {
            SharedPreferences p = prefs(ctx);
            String key = p.getString(KEY_DEVICE, null);
            if (key == null || key.isEmpty()) {
                if (!ensureRegistered(ctx)) return 0;
                key = p.getString(KEY_DEVICE, null);
                if (key == null || key.isEmpty()) return 0;
            }

            JSONObject res = new JSONObject(request("GET", "/api/push/pending?key=" + key + "&limit=3", null, null));
            if (res.optBoolean("disabled", false)) return 0;

            int shown = 0;
            JSONArray alerts = res.optJSONArray("alerts");
            if (alerts != null) {
                for (int i = 0; i < alerts.length(); i++) {
                    JSONObject alert = alerts.getJSONObject(i);
                    Notifications.show(
                            ctx,
                            alert.optInt("id", i + 1),
                            alert.optString("title", "تنبيه جديد"),
                            alert.optString("body", ""),
                            alert.optInt("topic_id", 0));
                    shown++;
                }
            }
            p.edit().putLong(KEY_LAST_ID, res.optLong("cursor", p.getLong(KEY_LAST_ID, 0L))).apply();
            return shown;
        } catch (Exception e) {
            return 0;
        }
    }
}
