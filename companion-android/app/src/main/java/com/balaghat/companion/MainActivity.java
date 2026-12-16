package com.balaghat.companion;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.PowerManager;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/**
 * Setup screen (Arabic, RTL): server URL + device key + group name, the
 * explicit Notification Access grant, battery-optimization exemption,
 * connection test, and queue status. Nothing here runs until the owner
 * saves settings AND grants notification access in system settings.
 */
public class MainActivity extends Activity {
    private EditText serverUrlInput;
    private EditText deviceKeyInput;
    private EditText groupInput;
    private TextView statusView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        UploadJobService.schedule(this);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(48, 48, 48, 48);
        root.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);

        root.addView(title("مرافق نظام المتابعة"));
        root.addView(body(
                "هذا التطبيق يقرأ إشعارات واتساب على هذا الجهاز فقط (بعد منحك إذن "
                        + "«الوصول إلى الإشعارات» بنفسك) ويرسل رسائل البلاغات من الجروب "
                        + "المحدد إلى خادم نظام المتابعة لتسجيلها تلقائياً. لا يرسل أي شيء "
                        + "باسمك في واتساب ولا يستخدم أي مكتبة واتساب غير رسمية."));

        serverUrlInput = input("رابط الخادم (https://…)", Settings.serverUrl(this), false);
        deviceKeyInput = input(
                Settings.hasDeviceKey(this)
                        ? "مفتاح الجهاز محفوظ — اتركه فارغاً للإبقاء عليه"
                        : "مفتاح الجهاز (من إعدادات الخادم COMPANION_DEVICE_KEY)",
                "", true);
        groupInput = input("اسم جروب البلاغات بالضبط (كما يظهر في واتساب)",
                Settings.groupFilter(this), false);
        root.addView(label("رابط الخادم"));
        root.addView(serverUrlInput);
        root.addView(label("مفتاح الجهاز"));
        root.addView(deviceKeyInput);
        root.addView(label("اسم الجروب"));
        root.addView(groupInput);

        root.addView(button("حفظ الإعدادات", new View.OnClickListener() {
            @Override
            public void onClick(View view) {
                Settings.save(MainActivity.this,
                        serverUrlInput.getText().toString(),
                        groupInput.getText().toString(),
                        deviceKeyInput.getText().toString());
                deviceKeyInput.setText("");
                showStatus("حُفظت الإعدادات. الخطوة التالية: منح إذن الوصول إلى الإشعارات.");
            }
        }));
        root.addView(button("١) منح إذن الوصول إلى الإشعارات", new View.OnClickListener() {
            @Override
            public void onClick(View view) {
                startActivity(new Intent(
                        android.provider.Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS));
            }
        }));
        root.addView(button("٢) استثناء التطبيق من توفير البطارية", new View.OnClickListener() {
            @Override
            public void onClick(View view) {
                Intent intent = new Intent(
                        android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                intent.setData(Uri.parse("package:" + getPackageName()));
                startActivity(intent);
            }
        }));
        root.addView(button("اختبار الاتصال بالخادم", new View.OnClickListener() {
            @Override
            public void onClick(View view) {
                runInBackground(new Runnable() {
                    @Override
                    public void run() {
                        showStatus(Uploader.testConnection(MainActivity.this));
                    }
                });
            }
        }));
        root.addView(button("إرسال الرسائل المعلّقة الآن", new View.OnClickListener() {
            @Override
            public void onClick(View view) {
                runInBackground(new Runnable() {
                    @Override
                    public void run() {
                        showStatus(Uploader.flush(MainActivity.this));
                    }
                });
            }
        }));

        statusView = body("");
        root.addView(statusView);
        root.addView(body(
                "تنبيهات مهمة: لا تكتم إشعارات الجروب، واترك هذا الجهاز يعمل ومتصلاً "
                        + "بالإنترنت. الرسائل التي لا تُنتج إشعاراً (الجروب مفتوح على الشاشة "
                        + "أو الإشعارات معطلة) لن تصل. الصور دون شرح نصي لا تحمل بيانات."));

        ScrollView scroll = new ScrollView(this);
        scroll.addView(root);
        setContentView(scroll);
        refreshStatus();
    }

    @Override
    protected void onResume() {
        super.onResume();
        refreshStatus();
    }

    private void refreshStatus() {
        boolean listenerEnabled = isListenerEnabled();
        PowerManager power = (PowerManager) getSystemService(POWER_SERVICE);
        boolean batteryExempt = power != null
                && power.isIgnoringBatteryOptimizations(getPackageName());
        StringBuilder status = new StringBuilder();
        status.append("إذن الإشعارات: ").append(listenerEnabled ? "ممنوح ✓" : "غير ممنوح ✗");
        status.append("\nاستثناء البطارية: ").append(batteryExempt ? "مفعّل ✓" : "غير مفعّل");
        status.append("\nرسائل معلّقة بانتظار الإرسال: ").append(MessageQueue.size(this));
        String last = Settings.lastResult(this);
        if (!last.isEmpty()) status.append("\nآخر نتيجة: ").append(last);
        if (statusView != null) statusView.setText(status.toString());
    }

    private boolean isListenerEnabled() {
        String enabled = android.provider.Settings.Secure.getString(
                getContentResolver(), "enabled_notification_listeners");
        if (enabled == null) return false;
        ComponentName component = new ComponentName(
                this, WhatsAppNotificationListener.class);
        return enabled.contains(component.flattenToString())
                || enabled.contains(getPackageName());
    }

    private void showStatus(final String text) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (statusView != null) statusView.setText(text);
                refreshStatusSoon();
            }
        });
    }

    private void refreshStatusSoon() {
        if (statusView != null) {
            statusView.postDelayed(new Runnable() {
                @Override
                public void run() {
                    refreshStatus();
                }
            }, 4000);
        }
    }

    private void runInBackground(final Runnable task) {
        new Thread(task).start();
    }

    private TextView title(String text) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextSize(24);
        view.setGravity(Gravity.START);
        view.setPadding(0, 0, 0, 24);
        return view;
    }

    private TextView label(String text) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextSize(15);
        view.setPadding(0, 28, 0, 6);
        return view;
    }

    private TextView body(String text) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextSize(14);
        view.setLineSpacing(0, 1.4f);
        view.setPadding(0, 16, 0, 16);
        return view;
    }

    private EditText input(String hint, String value, boolean password) {
        EditText view = new EditText(this);
        view.setHint(hint);
        view.setText(value);
        view.setSingleLine(true);
        view.setTextDirection(View.TEXT_DIRECTION_LTR);
        if (password) {
            view.setInputType(InputType.TYPE_CLASS_TEXT
                    | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        }
        return view;
    }

    private Button button(String text, View.OnClickListener listener) {
        Button view = new Button(this);
        view.setText(text);
        view.setOnClickListener(listener);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT);
        params.setMargins(0, 10, 0, 10);
        view.setLayoutParams(params);
        return view;
    }
}
