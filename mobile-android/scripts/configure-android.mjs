import fs from 'fs';
import zlib from 'zlib';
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
    // Local notifications for new posts/messages/approvals discovered while
    // the app runs or resumes (@capacitor/local-notifications). Android 13+
    // still asks the user at runtime; no FCM/push is configured.
    '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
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

  // Release signing with ONE fixed keystore, so every published APK can be
  // installed over the previous one without uninstalling (which would wipe
  // the user's data). Credentials come only from the environment — never
  // from the repo:
  //   ANDROID_KEYSTORE_PATH, ANDROID_KEYSTORE_PASSWORD,
  //   ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD
  // Without them the release build stays unsigned and local debug builds
  // keep working exactly as before. CI sets them from GitHub Actions
  // secrets and fails loudly if they are missing (see build-exe-apk.yml).
  const signingMarker = '// wfm-release-signing (injected by configure-android.mjs)';
  if (!gradle.includes(signingMarker)) {
    const signingBlock = `
    ${signingMarker}
    signingConfigs {
        release {
            def keystorePath = System.getenv('ANDROID_KEYSTORE_PATH')
            if (keystorePath) {
                storeFile file(keystorePath)
                storePassword System.getenv('ANDROID_KEYSTORE_PASSWORD')
                keyAlias System.getenv('ANDROID_KEY_ALIAS')
                keyPassword System.getenv('ANDROID_KEY_PASSWORD')
            }
        }
    }`;
    gradle = gradle.replace(/buildTypes\s*\{/, `${signingBlock}\n    buildTypes {`);
    // Attach the config to the release build type only when a keystore is
    // actually provided, so unsigned local release builds do not break.
    gradle = gradle.replace(
      /(release\s*\{\n)(\s*minifyEnabled)/,
      `$1            if (System.getenv('ANDROID_KEYSTORE_PATH')) {\n                signingConfig signingConfigs.release\n            }\n$2`
    );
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

  // Generate launcher icons + splash screens at build time from the icon
  // already tracked in the repo (desktop-electron/assets/icon.png), so no
  // binary PNGs need to be committed for Android. Pure-Node PNG codec
  // (zlib is built in) — no extra dependency in CI or locally.
  const androidResDir = path.join(androidDir, 'app', 'src', 'main', 'res');
  if (fs.existsSync(androidResDir)) {
    const generated = generateAndroidIconResources(androidResDir);
    console.log(`Generated ${generated} launcher icon / splash resources into Android res.`);
  }

  patchAppBuildGradle(androidDir);
}

// --- Build-time Android icon/splash generation (no committed binaries) ---
const ANDROID_ICON_DENSITIES = [
  ['mdpi', 48, 108],
  ['hdpi', 72, 162],
  ['xhdpi', 96, 216],
  ['xxhdpi', 144, 324],
  ['xxxhdpi', 192, 432],
];
const ANDROID_SPLASH_SIZES = [
  ['drawable', 480, 320],
  ['drawable-port-mdpi', 320, 480],
  ['drawable-port-hdpi', 480, 800],
  ['drawable-port-xhdpi', 720, 1280],
  ['drawable-port-xxhdpi', 960, 1600],
  ['drawable-port-xxxhdpi', 1280, 1920],
  ['drawable-land-mdpi', 480, 320],
  ['drawable-land-hdpi', 800, 480],
  ['drawable-land-xhdpi', 1280, 720],
  ['drawable-land-xxhdpi', 1600, 960],
  ['drawable-land-xxxhdpi', 1920, 1280],
];
const SPLASH_BACKGROUND = [15, 23, 42, 255]; // #0f172a

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function pngCrc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(pngCrc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

/** Decode an 8-bit RGB/RGBA non-interlaced PNG to {width,height,data RGBA}. */
export function decodePng(buffer) {
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (buffer.length < 8 || signature.some((b, i) => buffer[i] !== b)) {
    throw new Error('Source icon is not a PNG file');
  }
  let offset = 8;
  let width = 0;
  let height = 0;
  let colorType = 6;
  let bitDepth = 8;
  let interlace = 0;
  const idat = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + length;
  }
  if (bitDepth !== 8 || interlace !== 0 || ![2, 6].includes(colorType)) {
    throw new Error(`Unsupported source icon PNG (bitDepth=${bitDepth}, colorType=${colorType}, interlace=${interlace})`);
  }
  const channels = colorType === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const unfiltered = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const rowStart = y * (stride + 1) + 1;
    for (let x = 0; x < stride; x++) {
      const value = raw[rowStart + x];
      const left = x >= channels ? unfiltered[y * stride + x - channels] : 0;
      const up = y > 0 ? unfiltered[(y - 1) * stride + x] : 0;
      const upLeft = y > 0 && x >= channels ? unfiltered[(y - 1) * stride + x - channels] : 0;
      let predictor = 0;
      if (filter === 1) predictor = left;
      else if (filter === 2) predictor = up;
      else if (filter === 3) predictor = (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        predictor = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      } else if (filter !== 0) {
        throw new Error(`Unsupported PNG filter ${filter}`);
      }
      unfiltered[y * stride + x] = (value + predictor) & 0xff;
    }
  }
  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    rgba[i * 4] = unfiltered[i * channels];
    rgba[i * 4 + 1] = unfiltered[i * channels + 1];
    rgba[i * 4 + 2] = unfiltered[i * channels + 2];
    rgba[i * 4 + 3] = channels === 4 ? unfiltered[i * 4 + 3] : 255;
  }
  return { width, height, data: rgba };
}

/** Encode RGBA pixels as a PNG buffer. */
export function encodePng({ width, height, data }) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter: none
    data.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Bilinear resize of an RGBA image. */
export function resizeRgba(image, targetWidth, targetHeight) {
  const out = Buffer.alloc(targetWidth * targetHeight * 4);
  const xRatio = image.width / targetWidth;
  const yRatio = image.height / targetHeight;
  for (let y = 0; y < targetHeight; y++) {
    const srcY = Math.min(image.height - 1, (y + 0.5) * yRatio - 0.5);
    const y0 = Math.max(0, Math.floor(srcY));
    const y1 = Math.min(image.height - 1, y0 + 1);
    const yWeight = Math.max(0, srcY - y0);
    for (let x = 0; x < targetWidth; x++) {
      const srcX = Math.min(image.width - 1, (x + 0.5) * xRatio - 0.5);
      const x0 = Math.max(0, Math.floor(srcX));
      const x1 = Math.min(image.width - 1, x0 + 1);
      const xWeight = Math.max(0, srcX - x0);
      for (let c = 0; c < 4; c++) {
        const top = image.data[(y0 * image.width + x0) * 4 + c] * (1 - xWeight) +
          image.data[(y0 * image.width + x1) * 4 + c] * xWeight;
        const bottom = image.data[(y1 * image.width + x0) * 4 + c] * (1 - xWeight) +
          image.data[(y1 * image.width + x1) * 4 + c] * xWeight;
        out[(y * targetWidth + x) * 4 + c] = Math.round(top * (1 - yWeight) + bottom * yWeight);
      }
    }
  }
  return { width: targetWidth, height: targetHeight, data: out };
}

function composeOnCanvas(width, height, background, icon, iconSize) {
  const data = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = background[0];
    data[i * 4 + 1] = background[1];
    data[i * 4 + 2] = background[2];
    data[i * 4 + 3] = background[3];
  }
  const resized = resizeRgba(icon, iconSize, iconSize);
  const offsetX = Math.round((width - iconSize) / 2);
  const offsetY = Math.round((height - iconSize) / 2);
  for (let y = 0; y < iconSize; y++) {
    for (let x = 0; x < iconSize; x++) {
      const src = (y * iconSize + x) * 4;
      const dst = ((y + offsetY) * width + (x + offsetX)) * 4;
      const alpha = resized.data[src + 3] / 255;
      for (let c = 0; c < 3; c++) {
        data[dst + c] = Math.round(resized.data[src + c] * alpha + data[dst + c] * (1 - alpha));
      }
      data[dst + 3] = Math.max(data[dst + 3], resized.data[src + 3]);
    }
  }
  return { width, height, data };
}

/**
 * Generate every launcher icon / splash PNG (same sizes as before) into the
 * Android res tree from desktop-electron/assets/icon.png. Returns count.
 */
export function generateAndroidIconResources(
  androidResDir,
  sourceIconPath = path.join(mobileRoot, '..', 'desktop-electron', 'assets', 'icon.png')
) {
  if (!fs.existsSync(sourceIconPath)) {
    throw new Error(`Source icon not found: ${sourceIconPath}`);
  }
  const icon = decodePng(fs.readFileSync(sourceIconPath));
  let generated = 0;
  const write = (dirName, fileName, image) => {
    const targetDir = path.join(androidResDir, dirName);
    fs.mkdirSync(targetDir, { recursive: true });
    fs.writeFileSync(path.join(targetDir, fileName), encodePng(image));
    generated += 1;
  };
  for (const [density, launcherSize, foregroundSize] of ANDROID_ICON_DENSITIES) {
    const launcher = resizeRgba(icon, launcherSize, launcherSize);
    write(`mipmap-${density}`, 'ic_launcher.png', launcher);
    write(`mipmap-${density}`, 'ic_launcher_round.png', launcher);
    // Adaptive-icon foreground: icon at 2/3 size inside the safe zone.
    write(
      `mipmap-${density}`,
      'ic_launcher_foreground.png',
      composeOnCanvas(foregroundSize, foregroundSize, [0, 0, 0, 0], icon, Math.round((foregroundSize * 2) / 3))
    );
  }
  for (const [dirName, width, height] of ANDROID_SPLASH_SIZES) {
    write(
      dirName,
      'splash.png',
      composeOnCanvas(width, height, SPLASH_BACKGROUND, icon, Math.round(Math.min(width, height) * 0.42))
    );
  }
  return generated;
}


const isExecutedDirectly =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isExecutedDirectly) {
  runConfigureAndroid();
}
