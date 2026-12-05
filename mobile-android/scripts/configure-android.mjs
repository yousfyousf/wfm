import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const androidDir = path.join(__dirname, '..', 'android');

const manifestPath = path.join(
  androidDir,
  'app',
  'src',
  'main',
  'AndroidManifest.xml'
);
const stringsPath = path.join(
  androidDir,
  'app',
  'src',
  'main',
  'res',
  'values',
  'strings.xml'
);

if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf-8');

  if (!manifest.includes('android:supportsRtl')) {
    manifest = manifest.replace(
      '<application',
      '<application\n        android:supportsRtl="true"'
    );
  }

  if (!manifest.includes('android:windowSoftInputMode')) {
    manifest = manifest.replace(
      '<activity',
      '<activity\n            android:windowSoftInputMode="adjustResize"'
    );
  }

  const requiredPermissions = [
    '<uses-permission android:name="android.permission.INTERNET" />',
    '<uses-permission android:name="android.permission.READ_MEDIA_IMAGES" />',
    '<uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
    '<uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />',
  ];

  for (const perm of requiredPermissions) {
    const permNameMatch = /android:name="([^"]+)"/.exec(perm);
    if (permNameMatch && !manifest.includes(permNameMatch[1])) {
      manifest = manifest.replace(
        '<application',
        `${perm}\n    <application`
      );
    }
  }

  if (!manifest.includes('com.whatsapp')) {
    manifest = manifest.replace(
      '</manifest>',
      `    <queries>\n        <package android:name="com.whatsapp" />\n        <package android:name="com.whatsapp.w4b" />\n        <intent>\n            <action android:name="android.intent.action.SEND" />\n            <data android:mimeType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" />\n        </intent>\n    </queries>\n</manifest>`
    );
  }

  fs.writeFileSync(manifestPath, manifest, 'utf-8');
  console.log('Updated AndroidManifest.xml with RTL and storage permissions.');
}

if (fs.existsSync(stringsPath)) {
  const stringsXml = `<?xml version='1.0' encoding='utf-8'?>
<resources>
    <string name="app_name">نظام متابعة البلاغات</string>
    <string name="title_activity_main">نظام متابعة البلاغات</string>
    <string name="package_name">com.balaghat.tracker</string>
    <string name="custom_url_scheme">com.balaghat.tracker</string>
</resources>
`;
  fs.writeFileSync(stringsPath, stringsXml, 'utf-8');
  console.log('Updated strings.xml with Arabic app name.');
}

const buildGradlePath = path.join(androidDir, 'app', 'build.gradle');
if (fs.existsSync(buildGradlePath)) {
  let gradle = fs.readFileSync(buildGradlePath, 'utf-8');
  const nextGradle = gradle
    .replace(/versionCode\s+\d+/, 'versionCode 20000')
    .replace(/versionName\s+"[^"]+"/, 'versionName "2.0.0"');
  if (nextGradle !== gradle) {
    fs.writeFileSync(buildGradlePath, nextGradle, 'utf-8');
    console.log('Updated Android build.gradle to versionCode 20000 / versionName 2.0.0.');
  }
}

