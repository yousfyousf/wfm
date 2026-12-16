package com.balaghat.companion;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Sends queued group messages to the program server over HTTPS with the
 * per-device key. Failed sends stay queued and are retried by the
 * periodic job; the server dedupes, so retries are safe.
 */
final class Uploader {
    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();
    private static final int BATCH_SIZE = 50;

    private Uploader() {
    }

    static void flushAsync(final Context context) {
        final Context appContext = context.getApplicationContext();
        EXECUTOR.execute(new Runnable() {
            @Override
            public void run() {
                flush(appContext);
            }
        });
    }

    /** Returns a short Arabic status line for the setup screen. */
    static String flush(Context context) {
        String baseUrl = Settings.serverUrl(context);
        String deviceKey = Settings.deviceKey(context);
        if (baseUrl.isEmpty() || deviceKey.isEmpty()) {
            return "لم يُضبط رابط الخادم أو مفتاح الجهاز بعد.";
        }
        if (!baseUrl.startsWith("https://")) {
            return "رابط الخادم يجب أن يبدأ بـ https:// لحماية مفتاح الجهاز.";
        }
        List<JSONObject> batch = MessageQueue.peek(context, BATCH_SIZE);
        if (batch.isEmpty()) return "لا توجد رسائل معلّقة.";
        try {
            JSONArray messages = new JSONArray();
            for (JSONObject message : batch) messages.put(message);
            JSONObject payload = new JSONObject();
            payload.put("messages", messages);
            Response response = postJson(
                    baseUrl + "/api/companion/messages", deviceKey, payload.toString());
            if (response.code == 200) {
                MessageQueue.remove(context, MessageQueue.idsOf(batch));
                String status = "أُرسلت " + batch.size() + " رسالة إلى الخادم "
                        + timeNow() + " — رد الخادم: " + summarize(response.body);
                Settings.recordResult(context, status);
                // More may be queued behind this batch.
                if (MessageQueue.size(context) > 0) flushAsync(context);
                return status;
            }
            String status = "فشل الإرسال (HTTP " + response.code + ") " + timeNow()
                    + " — ستبقى الرسائل معلّقة وتُعاد المحاولة تلقائياً.";
            Settings.recordResult(context, status);
            return status;
        } catch (Exception e) {
            String status = "تعذر الاتصال بالخادم " + timeNow()
                    + " — ستبقى الرسائل معلّقة وتُعاد المحاولة تلقائياً.";
            Settings.recordResult(context, status);
            return status;
        }
    }

    static String testConnection(Context context) {
        String baseUrl = Settings.serverUrl(context);
        String deviceKey = Settings.deviceKey(context);
        if (baseUrl.isEmpty() || deviceKey.isEmpty()) {
            return "أدخل رابط الخادم ومفتاح الجهاز ثم اضغط «حفظ» أولاً.";
        }
        if (!baseUrl.startsWith("https://")) {
            return "رابط الخادم يجب أن يبدأ بـ https://";
        }
        try {
            Response response = get(baseUrl + "/api/companion/health", deviceKey);
            if (response.code == 200) {
                return "الاتصال يعمل ومفتاح الجهاز صحيح ✓ " + response.body;
            }
            if (response.code == 401) return "مفتاح الجهاز غير صحيح (401). تأكد من نسخه كاملاً.";
            if (response.code == 503) {
                return "الخادم لم يُعدّ بعد لاستقبال الجهاز المرافق (503): "
                        + "يلزم ضبط COMPANION_DEVICE_KEY على الخادم.";
            }
            return "رد غير متوقع من الخادم: HTTP " + response.code;
        } catch (Exception e) {
            return "تعذر الوصول إلى الخادم. تأكد من الرابط ومن اتصال الجهاز بالإنترنت.";
        }
    }

    private static String summarize(String body) {
        if (body == null) return "";
        String trimmed = body.trim();
        return trimmed.length() > 300 ? trimmed.substring(0, 300) + "…" : trimmed;
    }

    private static String timeNow() {
        return new SimpleDateFormat("HH:mm", Locale.US).format(new Date());
    }

    private static final class Response {
        final int code;
        final String body;

        Response(int code, String body) {
            this.code = code;
            this.body = body;
        }
    }

    private static Response postJson(String url, String deviceKey, String json) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setRequestMethod("POST");
        connection.setConnectTimeout(15000);
        connection.setReadTimeout(20000);
        connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
        connection.setRequestProperty("X-Device-Key", deviceKey);
        connection.setDoOutput(true);
        byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
        OutputStream out = connection.getOutputStream();
        out.write(bytes);
        out.close();
        return read(connection);
    }

    private static Response get(String url, String deviceKey) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setRequestMethod("GET");
        connection.setConnectTimeout(15000);
        connection.setReadTimeout(20000);
        connection.setRequestProperty("X-Device-Key", deviceKey);
        return read(connection);
    }

    private static Response read(HttpURLConnection connection) throws Exception {
        int code = connection.getResponseCode();
        InputStream stream = code >= 200 && code < 300
                ? connection.getInputStream() : connection.getErrorStream();
        StringBuilder body = new StringBuilder();
        if (stream != null) {
            BufferedReader reader = new BufferedReader(
                    new InputStreamReader(stream, StandardCharsets.UTF_8));
            String line;
            while ((line = reader.readLine()) != null) body.append(line);
            reader.close();
        }
        connection.disconnect();
        return new Response(code, body.toString());
    }
}
