import {
  evaluateReportAlerts,
  type OneDriveSettings,
  type ReportRecord,
} from './reportLogic';

export interface WhatsAppShareSummaryOptions {
  selectedMonth: string;
  monthReports: ReportRecord[];
  alertSettings: Pick<
    OneDriveSettings,
    'alertsEnabled' | 'maxDelayMinutesThreshold' | 'approachingMinutesWindow'
  >;
  excelFilename: string;
}

export function normalizeWhatsAppPhone(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) {
    return digits.slice(2);
  }
  return digits;
}

export function buildMonthExcelFilename(
  baseExcelFilename: string,
  suffix: string
): string {
  const baseName = (baseExcelFilename || 'متابعة البلاغات.xlsx').replace(
    /\.xlsx$/i,
    ''
  );
  const safeSuffix = (suffix || 'تصدير').replace(/[\\/?*[\]:]/g, '-');
  return `${baseName}_${safeSuffix}.xlsx`;
}

export function buildWhatsAppSummaryMessage(
  options: WhatsAppShareSummaryOptions
): string {
  const { selectedMonth, monthReports, alertSettings, excelFilename } = options;
  const total = monthReports.length;
  const maxDelay = Math.max(0, Number(alertSettings.maxDelayMinutesThreshold) || 0);
  const exceededCount =
    maxDelay > 0
      ? monthReports.filter((r) => r.assignmentDelayMinutes > maxDelay).length
      : 0;
  const alertsCount = evaluateReportAlerts(
    monthReports,
    alertSettings,
    new Date(),
    selectedMonth
  ).length;

  const lines = [
    `تقرير متابعة البلاغات — شهر ${selectedMonth}`,
    `إجمالي البلاغات: ${total}`,
  ];
  if (maxDelay > 0) {
    lines.push(
      `البلاغات المتجاوزة للحد (${maxDelay} دقيقة): ${exceededCount}`
    );
  } else if (alertsCount > 0) {
    lines.push(`التنبيهات النشطة: ${alertsCount}`);
  }
  lines.push(`ملف الإكسيل المرفق: ${excelFilename}`);
  return lines.join('\n');
}

export function buildWhatsAppProtocolUrl(
  rawPhone: string,
  message: string
): string {
  const phone = normalizeWhatsAppPhone(rawPhone);
  const params = new URLSearchParams();
  if (phone) {
    params.set('phone', phone);
  }
  if (message.trim()) {
    params.set('text', message.trim());
  }
  return `whatsapp://send?${params.toString()}`;
}

export function buildWhatsAppWebUrl(
  rawPhone: string,
  message: string
): string {
  const phone = normalizeWhatsAppPhone(rawPhone);
  const encodedText = encodeURIComponent(message.trim());
  if (phone) {
    return `https://wa.me/${phone}?text=${encodedText}`;
  }
  return `https://wa.me/?text=${encodedText}`;
}

function triggerAnchorDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  // Capacitor Android WebView has no download listener: an <a download>
  // click on a blob: URL silently does nothing, so plain Excel/JSON
  // exports were lost in the APK. Route through the native Filesystem +
  // Share sheet instead (the user can save to Files/Drive/WhatsApp).
  const cap =
    typeof window !== 'undefined'
      ? (window as unknown as { Capacitor?: { Plugins?: CapacitorPlugins } })
          .Capacitor
      : undefined;
  if (cap?.Plugins?.Filesystem && cap?.Plugins?.Share) {
    void shareExcelBlobNatively({
      blob,
      filename,
      title: filename,
      text: filename,
    })
      .then((outcome) => {
        if (!outcome.shared && outcome.method !== 'cancelled') {
          triggerAnchorDownload(blob, filename);
        }
      })
      .catch(() => triggerAnchorDownload(blob, filename));
    return;
  }
  triggerAnchorDownload(blob, filename);
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export type ShareOutcome =
  | { method: 'capacitor_share'; shared: true }
  | { method: 'web_share_api'; shared: true }
  | { method: 'electron_whatsapp'; shared: true; savedPath?: string }
  | { method: 'cancelled'; shared: false }
  | { method: 'unsupported'; shared: false };

interface ElectronBridge {
  isElectron?: boolean;
  shareExcelToWhatsApp?: (payload: {
    filename: string;
    base64Data: string;
    whatsappUrl: string;
  }) => Promise<{ ok: boolean; savedPath?: string }>;
}

interface CapacitorPlugins {
  Share?: {
    share: (opts: {
      title?: string;
      text?: string;
      url?: string;
      dialogTitle?: string;
    }) => Promise<unknown>;
  };
  Filesystem?: {
    writeFile: (opts: {
      path: string;
      data: string;
      directory: string;
    }) => Promise<{ uri: string }>;
  };
}

export function isElectronEnvironment(): boolean {
  const win = window as unknown as { electronPlatform?: ElectronBridge };
  return Boolean(win.electronPlatform?.isElectron);
}

export function supportsWebFileShare(filename: string): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return false;
  }
  try {
    const probeFile = new File([''], filename, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    if (typeof navigator.canShare === 'function') {
      return navigator.canShare({ files: [probeFile] });
    }
    return false;
  } catch {
    return false;
  }
}

export async function shareExcelBlobNatively(params: {
  blob: Blob;
  filename: string;
  title: string;
  text: string;
}): Promise<ShareOutcome> {
  const { blob, filename, title, text } = params;

  // 1) Capacitor Android APK native Filesystem + Share
  const cap = (window as unknown as { Capacitor?: { Plugins?: CapacitorPlugins } })
    .Capacitor;
  if (cap?.Plugins?.Filesystem && cap?.Plugins?.Share) {
    try {
      const base64 = arrayBufferToBase64(await blob.arrayBuffer());
      const written = await cap.Plugins.Filesystem.writeFile({
        path: filename,
        data: base64,
        directory: 'CACHE',
      });
      await cap.Plugins.Share.share({
        title,
        text,
        url: written.uri,
        dialogTitle: title,
      });
      return { method: 'capacitor_share', shared: true };
    } catch (err) {
      if (err instanceof Error && /cancel/i.test(err.message)) {
        return { method: 'cancelled', shared: false };
      }
    }
  }

  // 2) Web Share API with File attachment (Android / iOS / supported Windows browsers)
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    const file = new File([blob], filename, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const canShareFiles =
      typeof navigator.canShare === 'function'
        ? navigator.canShare({ files: [file] })
        : false;

    if (canShareFiles) {
      try {
        await navigator.share({
          title,
          text,
          files: [file],
        });
        return { method: 'web_share_api', shared: true };
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return { method: 'cancelled', shared: false };
        }
      }
    }
  }

  return { method: 'unsupported', shared: false };
}

export async function exportExcelForElectronWhatsApp(params: {
  blob: Blob;
  filename: string;
  whatsappUrl: string;
}): Promise<ShareOutcome> {
  const win = window as unknown as { electronPlatform?: ElectronBridge };
  if (win.electronPlatform?.shareExcelToWhatsApp) {
    const base64Data = arrayBufferToBase64(await params.blob.arrayBuffer());
    const res = await win.electronPlatform.shareExcelToWhatsApp({
      filename: params.filename,
      base64Data,
      whatsappUrl: params.whatsappUrl,
    });
    if (res?.ok) {
      return {
        method: 'electron_whatsapp',
        shared: true,
        savedPath: res.savedPath,
      };
    }
  }
  return { method: 'unsupported', shared: false };
}
