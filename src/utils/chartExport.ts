import { toJpeg, toPng } from 'html-to-image';

export type ChartImageFormat = 'png' | 'jpeg';

export function normalizeExportFilename(
  rawName: string,
  defaultName: string,
  extension: string
): string {
  const cleanExt = extension.replace(/^\./, '').toLowerCase();
  const base = (rawName || defaultName).trim() || defaultName;
  const sanitized = base.replace(/[\\/:*?"<>|]/g, '-').trim();
  const safeBase = sanitized || defaultName;
  const lower = safeBase.toLowerCase();
  if (cleanExt === 'jpeg' || cleanExt === 'jpg') {
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return safeBase;
    return `${safeBase}.${cleanExt}`;
  }
  if (lower.endsWith(`.${cleanExt}`)) return safeBase;
  return `${safeBase}.${cleanExt}`;
}

async function svgElementToDataUrl(
  container: HTMLElement,
  format: ChartImageFormat,
  backgroundColor: string,
  isDarkMode: boolean
): Promise<string | null> {
  const containerRect = container.getBoundingClientRect();
  const chartSvgs = Array.from(container.querySelectorAll('svg')).filter((svg) => {
    const r = svg.getBoundingClientRect();
    return r.width >= 80 && r.height >= 80;
  });

  if (chartSvgs.length === 0) return null;

  const width = Math.max(
    400,
    Math.round(containerRect.width || container.clientWidth || 800)
  );
  const height = Math.max(
    240,
    Math.round(containerRect.height || container.clientHeight || 400)
  );

  const scale = width > 1000 ? 1.25 : 1.5;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = backgroundColor;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(scale, scale);

  for (const svg of chartSvgs) {
    const rect = svg.getBoundingClientRect();
    const svgW = Math.max(80, Math.round(rect.width));
    const svgH = Math.max(80, Math.round(rect.height));
    const offsetX = Math.max(0, rect.left - containerRect.left);
    const offsetY = Math.max(0, rect.top - containerRect.top);

    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', String(svgW));
    clone.setAttribute('height', String(svgH));
    clone.setAttribute(
      'style',
      `font-family: system-ui, -apple-system, 'Segoe UI', Tahoma, Arial, sans-serif; color: ${
        isDarkMode ? '#E2E8F0' : '#334155'
      };`
    );

    const svgStr = new XMLSerializer().serializeToString(clone);
    const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);

    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = (e) => reject(e);
        image.src = url;
      });
      ctx.drawImage(img, offsetX, offsetY, svgW, svgH);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // Draw Recharts HTML legend items (color dots + Arabic labels) at their exact positions
  const legendItems = Array.from(
    container.querySelectorAll<HTMLElement>('.recharts-legend-item')
  );
  if (legendItems.length > 0) {
    ctx.save();
    ctx.font =
      "600 11px system-ui, -apple-system, 'Segoe UI', Tahoma, Arial, sans-serif";
    ctx.textBaseline = 'middle';
    for (const item of legendItems) {
      const textEl = item.querySelector<HTMLElement>('.recharts-legend-item-text');
      const iconSvg = item.querySelector<SVGElement>('svg');
      const pathEl = iconSvg?.querySelector<SVGElement>('path, rect, circle');
      const label = (textEl?.textContent || item.textContent || '').trim();
      if (!label) continue;

      const itemRect = item.getBoundingClientRect();
      const midY = itemRect.top - containerRect.top + itemRect.height / 2;
      const swatchColor =
        pathEl?.getAttribute('fill') ||
        pathEl?.getAttribute('stroke') ||
        textEl?.style.color ||
        '#1E3A5F';

      if (iconSvg) {
        const iconRect = iconSvg.getBoundingClientRect();
        const iconX = iconRect.left - containerRect.left + iconRect.width / 2;
        ctx.fillStyle = swatchColor;
        ctx.beginPath();
        ctx.arc(iconX, midY, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }

      if (textEl) {
        const textRect = textEl.getBoundingClientRect();
        const textX = textRect.left - containerRect.left + textRect.width / 2;
        ctx.fillStyle = isDarkMode ? '#CBD5E1' : '#334155';
        ctx.textAlign = 'center';
        ctx.fillText(label, textX, midY);
      }
    }
    ctx.restore();
  }

  const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
  const quality = format === 'jpeg' ? 0.94 : undefined;
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), mime, quality)
  );
  if (blob) {
    return URL.createObjectURL(blob);
  }
  return format === 'jpeg'
    ? canvas.toDataURL('image/jpeg', 0.94)
    : canvas.toDataURL('image/png');
}

export async function renderChartElementToDataUrl(
  element: HTMLElement,
  format: ChartImageFormat = 'png',
  isDarkMode: boolean = false
): Promise<string> {
  const backgroundColor = isDarkMode ? '#0F172A' : '#FFFFFF';

  // Fast, high-DPI SVG + Legend Canvas path avoids html-to-image blocking the UI thread
  // while scanning large Tailwind v4 stylesheets and hundreds of SVG nodes.
  const fastResult = await svgElementToDataUrl(
    element,
    format,
    backgroundColor,
    isDarkMode
  );
  if (fastResult) return fastResult;

  const htmlToImageOptions = {
    pixelRatio: 1.5,
    backgroundColor,
    cacheBust: false,
    skipFonts: true,
    fontEmbedCSS: '',
  };

  try {
    return format === 'jpeg'
      ? await toJpeg(element, { ...htmlToImageOptions, quality: 0.94 })
      : await toPng(element, htmlToImageOptions);
  } catch {
    throw new Error('تعذر تصدير الرسم البياني كصورة.');
  }
}

export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  return await res.blob();
}

export function downloadDataUrl(dataUrl: string, filename: string): void {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (dataUrl.startsWith('blob:')) {
    setTimeout(() => URL.revokeObjectURL(dataUrl), 10_000);
  }
}
