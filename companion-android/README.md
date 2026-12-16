# مرافق نظام المتابعة (Android)

تطبيق صغير على جهاز الرقم الثاني: يقرأ إشعارات واتساب التي يتلقاها الجهاز
(بإذن Notification Access الصريح من المالك) ويرسل رسائل البلاغات من الجروب
المحدد إلى خادم نظام المتابعة عبر HTTPS بمفتاح جهاز. Java خالص، صفر مكتبات
خارجية، لا أتمتة واتساب من أي نوع.

## البناء

يحتاج JDK 17 وAndroid SDK 34:

```bash
./gradlew assembleDebug
# APK: app/build/outputs/apk/debug/app-debug.apk
```

أو افتح المجلد في Android Studio وشغّله على الجهاز. للتثبيت الدائم يُفضّل
بناء Release موقّع بمفتاحك الخاص (`assembleRelease` مع إعداد توقيعك).

التفعيل والحدود الصريحة: `../docs/free-group-capture.md`.
