/**
 * Resumable APK download for slow connections (Android/Capacitor):
 * Range requests resume from the bytes already stored in the partial file
 * (Capacitor Filesystem append), automatic retry with exponential backoff,
 * real progress (bytes/speed/ETA), manual pause/resume via AbortController.
 * On completion the APK is handed to Share so Android's installer opens it;
 * Android itself verifies the fixed release signature before installing
 * over the existing app. Falls back to a plain browser download off-device.
 */
export interface ResumableProgress {
  percent: number;
  receivedBytes: number;
  totalBytes: number;
  speedBytesPerSec: number;
  etaSeconds: number | null;
  message?: string;
}

const PART_PATH = 'BalaghatTracker-update.apk.part';
const FINAL_PATH = 'BalaghatTracker-update.apk';

function capPlugins(): any {
  return (globalThis as any).Capacitor?.Plugins ?? null;
}
function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export class ResumableApkDownload {
  private controller: AbortController | null = null;
  paused = false;
  constructor(private url: string, private onProgress: (p: ResumableProgress) => void) {}

  pause() { this.paused = true; this.controller?.abort(); }
  resume() { this.paused = false; return this.run(); }

  async run(): Promise<{ ok: boolean; message: string }> {
    const plugins = capPlugins();
    if (!plugins?.Filesystem) {
      window.open(this.url, '_blank', 'noopener');
      return { ok: true, message: 'browser' };
    }
    const fs = plugins.Filesystem;
    let lastErr: unknown = null;
    for (let attempt = 1; attempt <= 5; attempt++) {
      if (this.paused) return { ok: false, message: 'paused' };
      try {
        let have = 0;
        try { have = (await fs.stat({ path: PART_PATH, directory: 'CACHE' })).size || 0; } catch { have = 0; }
        this.controller = new AbortController();
        const res = await fetch(this.url, {
          headers: have > 0 ? { Range: `bytes=${have}-` } : undefined,
          signal: this.controller.signal,
        });
        if (res.status === 416 && have > 0) { /* already complete */ }
        else {
          if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
          const append = have > 0 && res.status === 206;
          if (!append) { have = 0; try { await fs.deleteFile({ path: PART_PATH, directory: 'CACHE' }); } catch { /* none */ } }
          const total = have + (Number(res.headers.get('content-length')) || 0);
          const reader = res.body.getReader();
          const started = Date.now(); const startBytes = have; let received = have;
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value) continue;
            await fs.appendFile({ path: PART_PATH, directory: 'CACHE', data: toBase64(value) });
            received += value.length;
            const elapsed = Math.max(0.001, (Date.now() - started) / 1000);
            const speed = (received - startBytes) / elapsed;
            this.onProgress({
              percent: total > 0 ? Math.min(99, Math.round((received / total) * 100)) : 50,
              receivedBytes: received, totalBytes: total,
              speedBytesPerSec: Math.round(speed),
              etaSeconds: speed > 0 && total > received ? Math.round((total - received) / speed) : null,
            });
          }
        }
        await fs.rename({ from: PART_PATH, to: FINAL_PATH, directory: 'CACHE', toDirectory: 'CACHE' }).catch(async () => {
          const data = await fs.readFile({ path: PART_PATH, directory: 'CACHE' });
          await fs.writeFile({ path: FINAL_PATH, directory: 'CACHE', data: data.data });
        });
        const uri = await fs.getUri({ path: FINAL_PATH, directory: 'CACHE' });
        if (plugins.Share) await plugins.Share.share({ title: 'تحديث البرنامج', url: uri.uri });
        this.onProgress({ percent: 100, receivedBytes: 0, totalBytes: 0, speedBytesPerSec: 0, etaSeconds: 0 });
        return { ok: true, message: 'done' };
      } catch (err) {
        lastErr = err;
        if (this.paused) return { ok: false, message: 'paused' };
        if (attempt < 5) {
          const delay = Math.min(30000, 1000 * 2 ** (attempt - 1));
          this.onProgress({ percent: -1, receivedBytes: 0, totalBytes: 0, speedBytesPerSec: 0, etaSeconds: null, message: `ضعف في الاتصال، استكمال تلقائي بعد ${Math.round(delay / 1000)} ثوانٍ...` });
          await new Promise((r) => setTimeout(r, delay));
        }
      }
    }
    return { ok: false, message: lastErr instanceof Error ? lastErr.message : 'فشل التنزيل — الجزء المنزّل محفوظ وسيُستكمل لاحقاً.' };
  }
}
