package com.balaghat.companion;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Owner-entered settings. The device key is stored AES/GCM-encrypted with
 * a key that never leaves the AndroidKeyStore, so copying the app's
 * SharedPreferences does not reveal it.
 */
final class Settings {
    private static final String PREFS = "companion";
    private static final String KEY_ALIAS = "companion_device_key";

    private Settings() {
    }

    static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static String serverUrl(Context context) {
        String url = prefs(context).getString("serverUrl", "");
        return url == null ? "" : url.trim().replaceAll("/+$", "");
    }

    static String groupFilter(Context context) {
        String group = prefs(context).getString("groupFilter", "");
        return group == null ? "" : group.trim();
    }

    static void save(Context context, String serverUrl, String groupFilter, String deviceKey) {
        SharedPreferences.Editor editor = prefs(context).edit()
                .putString("serverUrl", serverUrl.trim())
                .putString("groupFilter", groupFilter.trim());
        if (deviceKey != null && !deviceKey.trim().isEmpty()) {
            editor.putString("deviceKeyEnc", encrypt(deviceKey.trim()));
        }
        editor.apply();
    }

    static boolean hasDeviceKey(Context context) {
        return !deviceKey(context).isEmpty();
    }

    static String deviceKey(Context context) {
        String encoded = prefs(context).getString("deviceKeyEnc", "");
        if (encoded == null || encoded.isEmpty()) return "";
        try {
            return decrypt(encoded);
        } catch (Exception e) {
            return "";
        }
    }

    static void recordResult(Context context, String result) {
        prefs(context).edit()
                .putString("lastResult", result)
                .putLong("lastResultAt", System.currentTimeMillis())
                .apply();
    }

    static String lastResult(Context context) {
        String result = prefs(context).getString("lastResult", "");
        return result == null ? "" : result;
    }

    private static SecretKey keyStoreKey() throws Exception {
        KeyStore keyStore = KeyStore.getInstance("AndroidKeyStore");
        keyStore.load(null);
        if (keyStore.containsAlias(KEY_ALIAS)) {
            return ((KeyStore.SecretKeyEntry) keyStore.getEntry(KEY_ALIAS, null)).getSecretKey();
        }
        KeyGenerator generator = KeyGenerator.getInstance(
                KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build());
        return generator.generateKey();
    }

    private static String encrypt(String plain) {
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, keyStoreKey());
            byte[] iv = cipher.getIV();
            byte[] encrypted = cipher.doFinal(plain.getBytes(StandardCharsets.UTF_8));
            return Base64.encodeToString(iv, Base64.NO_WRAP) + ":"
                    + Base64.encodeToString(encrypted, Base64.NO_WRAP);
        } catch (Exception e) {
            return "";
        }
    }

    private static String decrypt(String encoded) throws Exception {
        String[] parts = encoded.split(":", 2);
        byte[] iv = Base64.decode(parts[0], Base64.NO_WRAP);
        byte[] encrypted = Base64.decode(parts[1], Base64.NO_WRAP);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, keyStoreKey(), new GCMParameterSpec(128, iv));
        return new String(cipher.doFinal(encrypted), StandardCharsets.UTF_8);
    }
}
