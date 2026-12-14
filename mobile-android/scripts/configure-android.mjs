import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const mobileRoot = path.join(__dirname, '..');
const androidDir = path.join(mobileRoot, 'android');

export function patchAndroidManifest(manifestInput, options = {}) {
  let manifest = String(manifestInput || '');
  const allowCleartext =
    Boolean(options?.allowCleartextDev) || process.env.CAPACITOR_DEV_CLEARTEXT === 'true';

  const ensureAttribute = (tagName, attrName, attrValue) => {
    const tagRegex = new RegExp(`<${tagName}\\b([^>]*)>`, 'm');
    manifest = manifest.replace(tagRegex, (full, attrs) => {
      if (attrs.includes(`${attrName}=`)) {
        return full.replace(
          new RegExp(`${attrName}="[^"]*"`),
          `${attrName}="${attrValue}"`
        );
      }
      return `<${tagName}${attrs}\n        ${attrName}="${attrValue}">`;
    });
  };

  ensureAttribute('application', 'android:supportsRtl', 'true');
  ensureAttribute('application', 'android:hardwareAccelerated', 'true');
  ensureAttribute('application', 'android:usesCleartextTraffic', allowCleartext ? 'true' : 'false');

  ensureAttribute('activity', 'android:windowSoftInputMode', 'adjustResize');
  ensureAttribute(
    'activity',
    'android:configChanges',
    'orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode|navigation'
  );

  const requiredPermissions = [
    '<uses-permission android:name="android.permission.INTERNET" />',
    '<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />',
    '<uses-permission android:name="android.permission.READ_MEDIA_IMAGES" />',
    '<uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
    '<uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />',
    '<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />',
  ];

  for (const perm of requiredPermissions) {
    const permNameMatch = /android:name="([^"]+)"/.exec(perm);
    if (permNameMatch && !manifest.includes(permNameMatch[1])) {
      manifest = manifest.replace('<application', `${perm}\n    <application`);
    }
  }

  if (!manifest.includes('com.whatsapp')) {
    manifest = manifest.replace(
      '</manifest>',
      `    <queries>\n        <package android:name="com.whatsapp" />\n        <package android:name="com.whatsapp.w4b" />\n        <intent>\n            <action android:name="android.intent.action.SEND" />\n            <data android:mimeType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" />\n        </intent>\n    </queries>\n</manifest>`
    );
  }

  return manifest;
}

export function patchMainActivityWebView(sourceInput, isKotlin = false) {
  let source = String(sourceInput || '');
  if (!source.trim() || source.includes('setAllowFileAccess(true)')) {
    return source;
  }

  if (isKotlin) {
    if (!source.includes('import android.os.Bundle')) {
      source = source.replace(/(package\s+[^\n]+\n)/, '$1import android.os.Bundle\n');
    }
    if (source.includes('override fun onCreate(')) {
      return source.replace(
        /(super\.onCreate\([^\n]+\)\n)/,
        `$1        this.bridge?.webView?.settings?.apply {\n            allowFileAccess = true\n            allowContentAccess = true\n            useWideViewPort = true\n            loadWithOverviewMode = false\n            domStorageEnabled = true\n            javaScriptEnabled = true\n            textZoom = 100\n        }\n`
      );
    }
    return source.replace(
      /(class\s+MainActivity\s*:\s*BridgeActivity\(\)\s*\{)/,
      `$1\n    override fun onCreate(savedInstanceState: Bundle?) {\n        super.onCreate(savedInstanceState)\n        this.bridge?.webView?.settings?.apply {\n            allowFileAccess = true\n            allowContentAccess = true\n            useWideViewPort = true\n            loadWithOverviewMode = false\n            domStorageEnabled = true\n            javaScriptEnabled = true\n            textZoom = 100\n        }\n    }\n`
    );
  }

  if (!source.includes('import android.os.Bundle;')) {
    source = source.replace(/(package\s+[^;]+;\s*\n)/, '$1import android.os.Bundle;\n');
  }
  if (!source.includes('import android.webkit.WebSettings;')) {
    source = source.replace(/(package\s+[^;]+;\s*\n)/, '$1import android.webkit.WebSettings;\n');
  }

  const webSettingsSnippet = `        if (this.bridge != null && this.bridge.getWebView() != null) {\n            WebSettings settings = this.bridge.getWebView().getSettings();\n            settings.setAllowFileAccess(true);\n            settings.setAllowContentAccess(true);\n            settings.setUseWideViewPort(true);\n            settings.setLoadWithOverviewMode(false);\n            settings.setDomStorageEnabled(true);\n            settings.setJavaScriptEnabled(true);\n            settings.setTextZoom(100);\n        }\n`;

  if (source.includes('onCreate(Bundle savedInstanceState)')) {
    return source.replace(/(super\.onCreate\([^)]*\);\s*\n)/, `$1${webSettingsSnippet}`);
  }

  return source.replace(
    /(public\s+class\s+MainActivity\s+extends\s+BridgeActivity\s*\{)/,
    `$1\n    @Override\n    public void onCreate(Bundle savedInstanceState) {\n        super.onCreate(savedInstanceState);\n${webSettingsSnippet}    }\n`
  );
}

function findMainActivityFile(baseDir) {
  if (!fs.existsSync(baseDir)) return null;
  const entries = fs.readdirSync(baseDir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(baseDir, entry.name);
    if (entry.isDirectory()) {
      const nested = findMainActivityFile(full);
      if (nested) return nested;
    } else if (entry.name === 'MainActivity.java' || entry.name === 'MainActivity.kt') {
      return full;
    }
  }
  return null;
}

export function runConfigureAndroid() {
  const manifestPath = path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
  const stringsPath = path.join(androidDir, 'app', 'src', 'main', 'res', 'values', 'strings.xml');
  const javaSrcDir = path.join(androidDir, 'app', 'src', 'main', 'java');

  if (fs.existsSync(manifestPath)) {
    const manifest = fs.readFileSync(manifestPath, 'utf-8');
    const updatedManifest = patchAndroidManifest(manifest);
    fs.writeFileSync(manifestPath, updatedManifest, 'utf-8');
    console.log('Updated AndroidManifest.xml with RTL, WebView hardware acceleration, and storage permissions.');
  }

  const mainActivityPath = findMainActivityFile(javaSrcDir);
  if (mainActivityPath && fs.existsSync(mainActivityPath)) {
    const raw = fs.readFileSync(mainActivityPath, 'utf-8');
    const isKotlin = mainActivityPath.endsWith('.kt');
    const patched = patchMainActivityWebView(raw, isKotlin);
    if (patched !== raw) {
      fs.writeFileSync(mainActivityPath, patched, 'utf-8');
      console.log(`Updated ${path.basename(mainActivityPath)} WebView mobile viewport and file access settings.`);
    }
  }

  if (fs.existsSync(stringsPath)) {
    const stringsXml = `<?xml version='1.0' encoding='utf-8'?>
<resources>
    <string name="app_name">نظام المتابعة</string>
    <string name="title_activity_main">نظام المتابعة</string>
    <string name="package_name">com.balaghat.tracker</string>
    <string name="custom_url_scheme">com.balaghat.tracker</string>
</resources>
`;
    fs.writeFileSync(stringsPath, stringsXml, 'utf-8');
    console.log('Updated strings.xml with Arabic app name (نظام المتابعة).');
  }

  // Sync unified Blue Shield launcher icon PNG (512x512) into Android mipmap directories
  const sourceIconPng = path.join(mobileRoot, '..', 'desktop-electron', 'assets', 'icon.png');
  const androidResDir = path.join(androidDir, 'app', 'src', 'main', 'res');
  if (fs.existsSync(sourceIconPng) && fs.existsSync(androidResDir)) {
    const mipmapDirs = [
      'mipmap-mdpi',
      'mipmap-hdpi',
      'mipmap-xhdpi',
      'mipmap-xxhdpi',
      'mipmap-xxxhdpi',
    ];
    for (const dirName of mipmapDirs) {
      const targetDir = path.join(androidResDir, dirName);
      if (fs.existsSync(targetDir)) {
        for (const iconFile of ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png']) {
          const dest = path.join(targetDir, iconFile);
          if (fs.existsSync(dest)) {
            fs.copyFileSync(sourceIconPng, dest);
          }
        }
      }
    }
    console.log('Synced unified Blue Shield icon into Android mipmap resources.');
  }

  const buildGradlePath = path.join(androidDir, 'app', 'build.gradle');
  if (fs.existsSync(buildGradlePath)) {
    let appVersion = '2.0.28';
    try {
      const mobilePkg = JSON.parse(fs.readFileSync(path.join(mobileRoot, 'package.json'), 'utf-8'));
      if (mobilePkg && typeof mobilePkg.version === 'string' && mobilePkg.version.trim()) {
        appVersion = mobilePkg.version.trim();
      }
    } catch {
      // keep default fallback
    }
    const verParts = appVersion.split('.').map((p) => Number.parseInt(p, 10) || 0);
    const dynamicCode = Math.max(
      20000,
      (verParts[0] || 2) * 10000 + (verParts[1] || 0) * 100 + (verParts[2] || 0)
    );
    const gradle = fs.readFileSync(buildGradlePath, 'utf-8');
    const nextGradle = gradle
      .replace(/versionCode\s+\d+/, `versionCode ${dynamicCode}`)
      .replace(/versionName\s+"[^"]+"/, `versionName "${appVersion}"`);
    if (nextGradle !== gradle) {
      fs.writeFileSync(buildGradlePath, nextGradle, 'utf-8');
      console.log(`Updated Android build.gradle to versionCode ${dynamicCode} / versionName ${appVersion}.`);
    }
  }
}

const isExecutedDirectly =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isExecutedDirectly) {
  runConfigureAndroid();
}
