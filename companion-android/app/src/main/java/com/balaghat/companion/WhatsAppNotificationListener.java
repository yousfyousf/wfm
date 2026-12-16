package com.balaghat.companion;

import android.app.Notification;
import android.app.Person;
import android.os.Bundle;
import android.os.Parcelable;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.regex.Pattern;

/**
 * Reads the WhatsApp notifications THIS device already receives — only
 * after the owner explicitly grants Notification Access in Android
 * settings — and forwards report-shaped group messages to the program
 * server. This is not WhatsApp automation: no unofficial library, no
 * protocol emulation, nothing is sent as the user, and WhatsApp sees no
 * unusual activity, so there is no ban risk from this path.
 *
 * Privacy by design: only WhatsApp notifications, only the configured
 * group (when set), and only messages that look like reports ever leave
 * the device; ordinary chatter is dropped here, before any upload.
 *
 * Honest limits: a message that produces no notification (muted group,
 * chat open on screen, notifications disabled) is not seen; Android may
 * truncate very long texts; media without a caption has no text; edits
 * and deletions are not seen.
 */
public class WhatsAppNotificationListener extends NotificationListenerService {

    private static final Pattern WORK_ORDER = Pattern.compile(
            "(أمر العمل|امر العمل|رقم البلاغ|بلاغ رقم|(?i)work\\s*order|(?i)\\b(?:WO|CCB)[-\\s]?\\d{3,}\\b)");
    private static final Pattern LOCATION = Pattern.compile(
            "(الموقع|المنطقة|الحي|القرية|المدينة|المكان)\\s*[:：-]");
    private static final Pattern TYPE_OR_TIME = Pattern.compile(
            "((نوع البلاغ|النوع|التصنيف|وقت الاستلام|وقت الإسناد|الاستلام|الإسناد)\\s*[:：-]"
                    + "|تسرب|تسريب|انسداد|طفح|ضعف مياه|ضعف المياه|انقطاع مياه|عداد|حفرية)");

    @Override
    public void onListenerConnected() {
        UploadJobService.schedule(this);
        Uploader.flushAsync(this);
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        try {
            handle(sbn);
        } catch (Exception ignored) {
            // A malformed notification must never crash the listener.
        }
    }

    private void handle(StatusBarNotification sbn) throws Exception {
        String pkg = sbn.getPackageName();
        if (!"com.whatsapp".equals(pkg) && !"com.whatsapp.w4b".equals(pkg)) return;
        Notification notification = sbn.getNotification();
        if (notification == null) return;
        // The group-summary notification only repeats the children.
        if ((notification.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;

        Bundle extras = notification.extras;
        if (extras == null) return;
        String title = charSequence(extras.getCharSequence(Notification.EXTRA_TITLE));
        String conversationTitle = charSequence(
                extras.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE));
        String groupName = !conversationTitle.isEmpty() ? conversationTitle : title;

        String groupFilter = Settings.groupFilter(this);
        boolean isGroup = extras.getBoolean(Notification.EXTRA_IS_GROUP_CONVERSATION, false)
                || !conversationTitle.isEmpty();

        Parcelable[] messages = extras.getParcelableArray(Notification.EXTRA_MESSAGES);
        boolean enqueuedAny = false;
        if (messages != null && messages.length > 0) {
            for (Parcelable parcelable : messages) {
                if (!(parcelable instanceof Bundle)) continue;
                Bundle messageBundle = (Bundle) parcelable;
                String text = charSequence(messageBundle.getCharSequence("text"));
                String sender = senderOf(messageBundle);
                long time = messageBundle.getLong("time", sbn.getPostTime());
                if (enqueueIfReport(groupName, sender, text, time, groupFilter, isGroup)) {
                    enqueuedAny = true;
                }
            }
        } else {
            String text = charSequence(extras.getCharSequence(Notification.EXTRA_BIG_TEXT));
            if (text.isEmpty()) {
                text = charSequence(extras.getCharSequence(Notification.EXTRA_TEXT));
            }
            String sender = "";
            // Group fallback format is "Sender: message".
            if (isGroup) {
                int split = text.indexOf(": ");
                if (split > 0 && split < 60) {
                    sender = text.substring(0, split).trim();
                    text = text.substring(split + 2).trim();
                }
            } else {
                sender = title;
            }
            enqueuedAny = enqueueIfReport(
                    groupName, sender, text, sbn.getPostTime(), groupFilter, isGroup);
        }
        if (enqueuedAny) Uploader.flushAsync(this);
    }

    private boolean enqueueIfReport(String groupName, String sender, String text,
                                    long timeMs, String groupFilter, boolean isGroup)
            throws Exception {
        if (text == null || text.trim().isEmpty()) return false;
        // When a group filter is set, only that group is forwarded —
        // private chats and other groups never leave the device.
        if (!groupFilter.isEmpty()) {
            if (!isGroup || !normalize(groupName).equals(normalize(groupFilter))) return false;
        }
        if (!looksLikeReport(text)) return false;

        JSONObject message = new JSONObject();
        message.put("messageId", "cmp_" + sha256(
                groupName + "|" + sender + "|" + timeMs + "|" + text).substring(0, 32));
        message.put("groupName", groupName);
        message.put("senderName", sender == null ? "" : sender);
        message.put("text", text.trim());
        message.put("postedAt", isoUtc(timeMs));
        MessageQueue.enqueue(this, message);
        return true;
    }

    private static final Pattern FLOWMETER = Pattern.compile(
            "فلوميتر[\\s\\S]*(قبل|بعد)\\s*[:：-]?\\s*\\d");

    static boolean looksLikeReport(String text) {
        if (WORK_ORDER.matcher(text).find()) return true;
        if (FLOWMETER.matcher(text).find()) return true;
        return LOCATION.matcher(text).find() && TYPE_OR_TIME.matcher(text).find();
    }

    private static String senderOf(Bundle messageBundle) {
        CharSequence sender = messageBundle.getCharSequence("sender");
        if (sender != null && sender.length() > 0) return sender.toString().trim();
        Parcelable personParcelable = messageBundle.getParcelable("sender_person");
        if (personParcelable instanceof Person) {
            CharSequence name = ((Person) personParcelable).getName();
            if (name != null) return name.toString().trim();
        }
        return "";
    }

    private static String charSequence(CharSequence value) {
        return value == null ? "" : value.toString().trim();
    }

    private static String normalize(String name) {
        return name == null ? "" : name
                .replaceAll("[ً-ٰٟ]", "")
                .replaceAll("[إأآ]", "ا")
                .replace('ة', 'ه')
                .replace('ى', 'ي')
                .replaceAll("\\s+", " ")
                .trim()
                .toLowerCase(Locale.ROOT);
    }

    private static String sha256(String value) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] hash = digest.digest(value.getBytes(StandardCharsets.UTF_8));
        StringBuilder hex = new StringBuilder();
        for (byte b : hash) hex.append(String.format(Locale.US, "%02x", b));
        return hex.toString();
    }

    private static String isoUtc(long timeMs) {
        SimpleDateFormat format = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        format.setTimeZone(TimeZone.getTimeZone("UTC"));
        return format.format(new Date(timeMs > 0 ? timeMs : System.currentTimeMillis()));
    }
}
