import { ensureOperatorSessionToken, getCachedOperatorTokenHeader, resolveApiEndpoints } from './telemetrySync';

export interface FlowmeterVisionExtractionClient {
  reading: number | null;
  rawDisplayText: string;
  meterType: string;
  multiplierApplied: string;
  isClear: boolean;
  confidence: number;
  warningAr: string;
}

export interface FlowmeterOcrResponse {
  ok: boolean;
  errorCode?: string;
  error?: string;
  model?: string;
  extraction?: FlowmeterVisionExtractionClient;
}

export async function extractFlowmeterReadingFromImage(params: {
  imageDataUrl: string;
  hintLocation?: string;
  cloudConsent?: boolean;
}): Promise<FlowmeterOcrResponse> {
  if (params.cloudConsent !== true) {
    return {
      ok: false,
      errorCode: 'CLOUD_OCR_CONSENT_REQUIRED',
      error: 'تتطلب القراءة السحابية موافقة منفصلة على إرسال هذه الصورة.',
    };
  }
  await ensureOperatorSessionToken().catch(() => null);
  const endpoints = resolveApiEndpoints('/api/flowmeter/extract-reading');
  const bodyPayload = JSON.stringify({
    imageDataUrl: params.imageDataUrl,
    hintLocation: params.hintLocation || '',
    cloudConsent: true,
  });

  let lastErrorResp: FlowmeterOcrResponse | null = null;
  for (const endpoint of endpoints) {
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          ...getCachedOperatorTokenHeader(),
        },
        body: bodyPayload,
      });
      const data = (await resp.json().catch(() => null)) as FlowmeterOcrResponse | null;
      if (resp.ok && data?.ok) {
        return data;
      }
      if (data) {
        lastErrorResp = {
          ok: false,
          errorCode: data.errorCode || `HTTP_${resp.status}`,
          error:
            data.error ||
            'تعذر استخراج قراءة الفلوميتر من الصورة — يرجى إدخال القراءة يدوياً.',
        };
        if (resp.status === 400 || resp.status === 401 || resp.status === 429 || resp.status === 503) {
          return lastErrorResp;
        }
      }
    } catch {
      // try next resolved endpoint candidate (e.g. cloud fallback from Capacitor/Electron)
    }
  }

  return (
    lastErrorResp || {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      error:
        'تعذر الاتصال بخدمة قراءة الصور حالياً — يمكنك إدخال قراءة الفلوميتر يدوياً.',
    }
  );
}
