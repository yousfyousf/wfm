package com.balaghat.companion;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Offline queue persisted in SharedPreferences as a JSON array. WhatsApp
 * re-posts the same notification as new messages arrive, so entries are
 * deduped by messageId here and again on the server. Capped so a long
 * offline period cannot grow without bound (oldest dropped first).
 */
final class MessageQueue {
    private static final int MAX_QUEUED = 500;
    private static final Object LOCK = new Object();

    private MessageQueue() {
    }

    static void enqueue(Context context, JSONObject message) {
        synchronized (LOCK) {
            JSONArray queue = read(context);
            String id = message.optString("messageId");
            for (int i = 0; i < queue.length(); i++) {
                if (id.equals(queue.optJSONObject(i) == null
                        ? "" : queue.optJSONObject(i).optString("messageId"))) {
                    return;
                }
            }
            queue.put(message);
            while (queue.length() > MAX_QUEUED) queue.remove(0);
            write(context, queue);
        }
    }

    static List<JSONObject> peek(Context context, int limit) {
        synchronized (LOCK) {
            JSONArray queue = read(context);
            List<JSONObject> out = new ArrayList<>();
            for (int i = 0; i < queue.length() && out.size() < limit; i++) {
                JSONObject item = queue.optJSONObject(i);
                if (item != null) out.add(item);
            }
            return out;
        }
    }

    static void remove(Context context, Set<String> messageIds) {
        synchronized (LOCK) {
            JSONArray queue = read(context);
            JSONArray kept = new JSONArray();
            for (int i = 0; i < queue.length(); i++) {
                JSONObject item = queue.optJSONObject(i);
                if (item != null && !messageIds.contains(item.optString("messageId"))) {
                    kept.put(item);
                }
            }
            write(context, kept);
        }
    }

    static int size(Context context) {
        synchronized (LOCK) {
            return read(context).length();
        }
    }

    static Set<String> idsOf(List<JSONObject> messages) {
        Set<String> ids = new HashSet<>();
        for (JSONObject message : messages) ids.add(message.optString("messageId"));
        return ids;
    }

    private static JSONArray read(Context context) {
        String raw = Settings.prefs(context).getString("queue", "[]");
        try {
            return new JSONArray(raw == null ? "[]" : raw);
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    private static void write(Context context, JSONArray queue) {
        SharedPreferences.Editor editor = Settings.prefs(context).edit();
        editor.putString("queue", queue.toString()).apply();
    }
}
