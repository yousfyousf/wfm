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

  // Least-privilege: photo/file picking goes through the WebView file
  // chooser (SAF / photo picker / camera intent), exports are written to
  // the app CACHE dir via @capacitor/filesystem, and APK updates are opened
  // in the browser — none of those need storage, media, or install
  // permissions. Strip them if an older configure run added them.
  const obsoletePermissions = [
    'android.permission.READ_MEDIA_IMAGES',
    'android.permission.READ_EXTERNAL_STORAGE',
    'android.permission.WRITE_EXTERNAL_STORAGE',
    'android.permission.REQUEST_INSTALL_PACKAGES',
  ];
  for (const permName of obsoletePermissions) {
    manifest = manifest.replace(
      new RegExp(
        `\\s*<uses-permission\\s+android:name="${permName.replace(/\./g, '\\.')}"[^>]*/>`,
        'g'
      ),
      ''
    );
  }

  const requiredPermissions = [
    '<uses-permission android:name="android.permission.INTERNET" />',
    '<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />',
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

export function configureLocalProperties(targetAndroidDir = androidDir) {
  const localPropsPath = path.join(targetAndroidDir, 'local.properties');
  // Never invent an SDK path: writing a non-existent sdk.dir (the old
  // '/usr/local/lib/android/sdk' default) breaks local builds on machines
  // where Android Studio manages the SDK elsewhere. Only write a path we
  // know exists; Gradle/Android Studio can resolve the rest.
  const envSdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || '';
  const fallbackSdk = '/usr/local/lib/android/sdk';
  const sdkDir = envSdk || (fs.existsSync(fallbackSdk) ? fallbackSdk : '');
  if (!sdkDir) {
    console.warn(
      'ANDROID_HOME/ANDROID_SDK_ROOT not set and no default SDK found; ' +
        'leaving local.properties untouched (set ANDROID_HOME or open the project in Android Studio).'
    );
    return;
  }
  const sanitizedSdk = sdkDir.replace(/\\/g, '/');
  if (!fs.existsSync(localPropsPath)) {
    fs.writeFileSync(localPropsPath, `sdk.dir=${sanitizedSdk}\n`, 'utf-8');
    console.log(`Created local.properties with sdk.dir=${sanitizedSdk}`);
  } else {
    const existing = fs.readFileSync(localPropsPath, 'utf-8');
    if (/^sdk\.dir=.*$/m.test(existing)) {
      const updated = existing.replace(/^sdk\.dir=.*$/m, `sdk.dir=${sanitizedSdk}`);
      if (updated !== existing) {
        fs.writeFileSync(localPropsPath, updated, 'utf-8');
        console.log(`Updated local.properties sdk.dir=${sanitizedSdk}`);
      }
    } else {
      fs.writeFileSync(localPropsPath, `${existing.trim()}\nsdk.dir=${sanitizedSdk}\n`, 'utf-8');
      console.log(`Updated local.properties with sdk.dir=${sanitizedSdk}`);
    }
  }
}

export function patchGradleProperties(targetAndroidDir = androidDir) {
  const gradlePropsPath = path.join(targetAndroidDir, 'gradle.properties');
  if (!fs.existsSync(gradlePropsPath)) return;
  let props = fs.readFileSync(gradlePropsPath, 'utf-8');
  let changed = false;

  if (props.includes('org.gradle.jvmargs=')) {
    props = props.replace(
      /org\.gradle\.jvmargs=[^\n]+/,
      'org.gradle.jvmargs=-Xmx2048m -XX:MaxMetaspaceSize=512m -Dfile.encoding=UTF-8'
    );
    changed = true;
  } else {
    props += '\norg.gradle.jvmargs=-Xmx2048m -XX:MaxMetaspaceSize=512m -Dfile.encoding=UTF-8\n';
    changed = true;
  }

  if (!props.includes('android.useAndroidX=')) {
    props += '\nandroid.useAndroidX=true\n';
    changed = true;
  }

  if (!props.includes('android.builder.sdkDownload=')) {
    props += '\nandroid.builder.sdkDownload=true\n';
    changed = true;
  }

  if (!props.includes('android.enableAapt2Daemon=')) {
    props += '\nandroid.enableAapt2Daemon=false\n';
    changed = true;
  }

  if (changed) {
    fs.writeFileSync(gradlePropsPath, props, 'utf-8');
    console.log('Patched gradle.properties with memory args, AndroidX, sdkDownload=true, and disable AAPT2 daemon.');
  }
}

export function patchGradleWrapper(targetAndroidDir = androidDir) {
  const wrapperPropsPath = path.join(targetAndroidDir, 'gradle', 'wrapper', 'gradle-wrapper.properties');
  if (!fs.existsSync(wrapperPropsPath)) return;
  let content = fs.readFileSync(wrapperPropsPath, 'utf-8');
  if (content.includes('networkTimeout=10000')) {
    content = content.replace('networkTimeout=10000', 'networkTimeout=60000');
    fs.writeFileSync(wrapperPropsPath, content, 'utf-8');
    console.log('Updated gradle-wrapper.properties networkTimeout to 60000ms.');
  }
}

export function patchAppBuildGradle(targetAndroidDir = androidDir) {
  const buildGradlePath = path.join(targetAndroidDir, 'app', 'build.gradle');
  if (!fs.existsSync(buildGradlePath)) return;

  // Version source of truth: mobile-android/package.json, then the root
  // package.json. No hardcoded release number (it silently goes stale).
  let appVersion = '';
  for (const pkgPath of [
    path.join(mobileRoot, 'package.json'),
    path.join(mobileRoot, '..', 'package.json'),
  ]) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
      if (pkg && typeof pkg.version === 'string' && pkg.version.trim()) {
        appVersion = pkg.version.trim();
        break;
      }
    } catch {
      // try the next manifest
    }
  }
  if (!appVersion) {
    console.warn('Could not read app version from package.json; leaving build.gradle version untouched.');
    return;
  }
  const verParts = appVersion.split('.').map((p) => Number.parseInt(p, 10) || 0);
  const dynamicCode = Math.max(
    20000,
    (verParts[0] || 2) * 10000 + (verParts[1] || 0) * 100 + (verParts[2] || 0)
  );

  let gradle = fs.readFileSync(buildGradlePath, 'utf-8');
  gradle = gradle
    .replace(/versionCode\s+\d+/, `versionCode ${dynamicCode}`)
    .replace(/versionName\s+"[^"]+"/, `versionName "${appVersion}"`);

  if (!gradle.includes('compileOptions')) {
    const compileOptionsBlock = `
    compileOptions {
        sourceCompatibility JavaVersion.VERSION_17
        targetCompatibility JavaVersion.VERSION_17
    }`;
    gradle = gradle.replace(/buildTypes\s*\{/, `${compileOptionsBlock}\n    buildTypes {`);
  }

  if (!gradle.includes('lintOptions')) {
    const lintOptionsBlock = `
    lintOptions {
        abortOnError false
        checkReleaseBuilds false
    }`;
    gradle = gradle.replace(/buildTypes\s*\{/, `${lintOptionsBlock}\n    buildTypes {`);
  }

  fs.writeFileSync(buildGradlePath, gradle, 'utf-8');
  console.log(`Updated Android app/build.gradle to versionCode ${dynamicCode} / versionName ${appVersion} with compileOptions and lintOptions.`);
}

export function runConfigureAndroid() {
  if (!fs.existsSync(androidDir)) {
    console.warn('Android directory does not exist yet. Run cap add android first.');
    return;
  }

  configureLocalProperties(androidDir);
  patchGradleProperties(androidDir);
  patchGradleWrapper(androidDir);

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

  // Sync pre-sized launcher icons + splash screens (generated from
  // desktop-electron/assets/icon.png) into the Android res directories.
  // Per-density sizes keep the APK small and the adaptive-icon foreground
  // inside its safe zone; copying the raw 512x512 PNG into every density
  // (the old behaviour) bloated the APK and got cropped by launcher masks.
  const bundledResDir = path.join(mobileRoot, 'assets', 'android-res');
  const androidResDir = path.join(androidDir, 'app', 'src', 'main', 'res');
  if (fs.existsSync(bundledResDir) && fs.existsSync(androidResDir)) {
    let copied = 0;
    for (const dirName of fs.readdirSync(bundledResDir)) {
      const sourceDir = path.join(bundledResDir, dirName);
      const targetDir = path.join(androidResDir, dirName);
      if (!fs.statSync(sourceDir).isDirectory() || !fs.existsSync(targetDir)) continue;
      for (const fileName of fs.readdirSync(sourceDir)) {
        const dest = path.join(targetDir, fileName);
        if (fs.existsSync(dest)) {
          fs.copyFileSync(path.join(sourceDir, fileName), dest);
          copied += 1;
        }
      }
    }
    console.log(`Synced ${copied} launcher icon / splash resources into Android res.`);
  }

  patchAppBuildGradle(androidDir);
}

const isExecutedDirectly =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isExecutedDirectly) {
  runConfigureAndroid();
}
