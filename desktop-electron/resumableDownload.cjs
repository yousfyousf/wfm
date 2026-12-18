'use strict';
const fs = require('fs');
const http = require('http');
const https = require('https');

/**
 * Resumable download for slow connections: keeps a `.part` file, sends
 * `Range: bytes=<have>-` on retry/resume, appends on HTTP 206, restarts
 * cleanly if the server ignores Range (200), retries with exponential
 * backoff, supports pause/resume, and reports bytes/speed/ETA progress.
 * The `.part` file is kept on failure so the next attempt resumes.
 */
function createResumableDownload({ url, destPath, onProgress, validateUrl, maxRetries = 5, maxBytes = 500 * 1024 * 1024, expectedSizeBytes = 0, expectedSha256 = '' }) {
  const partPath = `${destPath}.part`;
  const metaPath = `${destPath}.part.json`;
  // The latest-build asset name is identical across versions, so a
  // partial from an OLDER release must never be resumed into a newer
  // one (that produced the 100%-then-size-mismatch failure). Identity
  // is expected size + SHA; any change discards the partial.
  const identity = `${expectedSizeBytes || 0}:${String(expectedSha256 || '').toLowerCase()}`;
  try {
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    const have0 = fs.statSync(partPath).size;
    if (meta.identity !== identity || (expectedSizeBytes > 0 && have0 > expectedSizeBytes)) {
      fs.unlinkSync(partPath);
    }
  } catch { /* no partial/meta yet */ }
  try { fs.writeFileSync(metaPath, JSON.stringify({ identity })); } catch { /* ignore */ }
  let paused = false;
  let cancelled = false;
  let currentReq = null;
  let wakePause = null;

  const waitIfPaused = async () => {
    while (paused && !cancelled) {
      await new Promise((r) => { wakePause = r; });
    }
  };

  const attemptOnce = (startUrl) => new Promise((resolve, reject) => {
    let have = 0;
    try { have = fs.statSync(partPath).size; } catch { have = 0; }
    const startedAt = Date.now();
    const startBytes = have;
    const doGet = (currentUrl, redirectsLeft, isRedirectHop) => {
      if (validateUrl && !validateUrl(currentUrl, isRedirectHop)) {
        reject(new Error('رابط التحديث غير مصرح به — المستودع المثبت هو yousfyousf/wfm فقط.'));
        return;
      }
      const lib = currentUrl.startsWith('http://') ? http : https;
      const headers = { 'User-Agent': 'BalaghatTracker-Updater' };
      if (have > 0) headers.Range = `bytes=${have}-`;
      currentReq = lib.get(currentUrl, { headers, timeout: 60000 }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirectsLeft > 0) {
          res.resume();
          doGet(new URL(res.headers.location, currentUrl).toString(), redirectsLeft - 1, true);
          return;
        }
        if (res.statusCode === 416 && have > 0) { // already complete
          res.resume(); resolve({ size: have }); return;
        }
        if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
          res.resume(); reject(new Error(`HTTP ${res.statusCode || 'ERR'}`)); return;
        }
        // Server total must equal the published size; a different
        // total means the asset changed under us — restart clean.
        const rangeTotal = parseInt(String(res.headers['content-range'] || '').split('/')[1] || '0', 10) || 0;
        if (expectedSizeBytes > 0 && rangeTotal > 0 && rangeTotal !== expectedSizeBytes) {
          try { fs.unlinkSync(partPath); } catch { /* ignore */ }
          res.resume();
          reject(new Error('تغيّر ملف التحديث على GitHub أثناء التنزيل — أعد المحاولة وسيبدأ من الصفر.'));
          return;
        }
        const append = have > 0 && res.statusCode === 206;
        if (!append) have = 0;
        const remaining = parseInt(res.headers['content-length'] || '0', 10) || 0;
        const total = remaining > 0 ? have + remaining : 0;
        const stream = fs.createWriteStream(partPath, { flags: append ? 'a' : 'w' });
        let received = have;
        res.on('data', (chunk) => {
          received += chunk.length;
          if (received > maxBytes) { currentReq.destroy(new Error('ملف التحديث أكبر من الحد المسموح.')); return; }
          if (onProgress) {
            const elapsed = Math.max(0.001, (Date.now() - startedAt) / 1000);
            const speed = (received - startBytes) / elapsed;
            onProgress({
              percent: total > 0 ? Math.min(99, Math.round((received / total) * 100)) : 50,
              receivedBytes: received, totalBytes: total,
              speedBytesPerSec: Math.round(speed),
              etaSeconds: speed > 0 && total > received ? Math.round((total - received) / speed) : null,
              resumedFromBytes: startBytes,
            });
          }
        });
        res.pipe(stream);
        stream.on('finish', () => stream.close(() => resolve({ size: received })));
        stream.on('error', reject);
        res.on('error', reject);
      });
      currentReq.on('timeout', () => currentReq.destroy(new Error('انتهت مهلة التنزيل بسبب بطء الشبكة — سيُستكمل من حيث توقف.')));
      currentReq.on('error', reject);
    };
    doGet(startUrl, 6, false);
  });

  const run = async () => {
    let lastErr = null;
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      await waitIfPaused();
      if (cancelled) throw new Error('تم إيقاف التنزيل.');
      try {
        const { size } = await attemptOnce(url);
        fs.renameSync(partPath, destPath);
        try { fs.unlinkSync(metaPath); } catch { /* ignore */ }
        if (onProgress) onProgress({ percent: 100, receivedBytes: size, totalBytes: size, speedBytesPerSec: 0, etaSeconds: 0 });
        return { destPath, size };
      } catch (err) {
        lastErr = err;
        if (cancelled) throw err;
        if (attempt < maxRetries) {
          const delay = Math.min(30000, 1000 * 2 ** (attempt - 1));
          if (onProgress) onProgress({ percent: -1, message: `ضعف في الاتصال، استكمال تلقائي بعد ${Math.round(delay / 1000)} ثوانٍ (محاولة ${attempt}/${maxRetries})...` });
          await new Promise((r) => setTimeout(r, delay));
        }
      }
    }
    throw lastErr || new Error('فشل تنزيل ملف التحديث بعد عدة محاولات — الجزء المنزّل محفوظ وسيُستكمل لاحقاً.');
  };

  return {
    run,
    pause() { paused = true; if (currentReq) currentReq.destroy(new Error('paused')); },
    resume() { paused = false; if (wakePause) { wakePause(); wakePause = null; } },
    cancel() { cancelled = true; paused = false; if (wakePause) wakePause(); if (currentReq) currentReq.destroy(new Error('cancelled')); },
    get paused() { return paused; },
  };
}

module.exports = { createResumableDownload };
