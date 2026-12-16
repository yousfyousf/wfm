import type * as ExcelJS from 'exceljs';
import JSZip from 'jszip';

/**
 * صور Excel العائمة المرتبطة بالخلية (Move and size with cells).
 *
 * كل صورة تُصدَّر (قبل/بعد، صورة قراءة الفلوميتر، صور القوالب الكودية،
 * وأي عمود صورة مخصص) تُثبَّت بمرساة خلية-إلى-خلية twoCellAnchor
 * مع editAs="twoCell": زاويتاها داخل نفس الخلية، فتكبر وتصغر وتتحرك
 * مع تغيير عرض العمود وارتفاع الصف في Excel بدل حجم ثابت منفصل.
 */

/** عرض عمود صورة افتراضي (وحدات Excel) يكفي لعرض الصورة كاملة. */
export const FLOATING_IMAGE_COLUMN_WIDTH = 19;
/** ارتفاع صف صورة افتراضي (نقطة) يكفي لعرض الصورة كاملة. */
export const FLOATING_IMAGE_ROW_HEIGHT = 68;

export function getImageExtension(dataUrl: string): 'png' | 'jpeg' {
  // الكشف من توقيع البايتات نفسه لا من وسم MIME فقط
  const base64 = dataUrl.split(',')[1] || '';
  if (base64.startsWith('iVBOR')) return 'png';
  if (base64.startsWith('/9j/')) return 'jpeg';
  return dataUrl.startsWith('data:image/png') ? 'png' : 'jpeg';
}

/** PNG/JPEG فقط: الصيغ التي تقرأها إصدارات Excel القديمة والحديثة. */
export function isExcelCompatibleImage(dataUrl: string): boolean {
  return /^data:image\/(png|jpe?g);base64,/i.test(dataUrl || '');
}

/**
 * يحوّل أي صورة أخرى (WebP/GIF/BMP...) إلى JPEG عبر canvas في المتصفح
 * حتى تظهر عند من يستلم الملف بإصدار Excel أقدم. PNG/JPEG تمر كما هي.
 */
export async function ensureExcelCompatibleImage(
  dataUrl: string
): Promise<string> {
  if (!dataUrl || isExcelCompatibleImage(dataUrl)) return dataUrl;
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return dataUrl;
  }
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = dataUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, img.naturalWidth || img.width);
    canvas.height = Math.max(1, img.naturalHeight || img.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) return dataUrl;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);
    return canvas.toDataURL('image/jpeg', 0.88);
  } catch {
    return dataUrl;
  }
}

/**
 * يضيف صورة عائمة مثبّتة على خلية واحدة (col/row بصفرية الأساس).
 * يعيد true عند الإضافة، وfalse إن لم تكن data URL صورة صالحة.
 */
export function addFloatingCellImage(
  workbook: ExcelJS.Workbook,
  ws: ExcelJS.Worksheet,
  dataUrl: string,
  colZeroBased: number,
  rowZeroBased: number
): boolean {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return false;
  const imageId = workbook.addImage({
    base64: dataUrl,
    extension: getImageExtension(dataUrl),
  });
  ws.addImage(imageId, {
    tl: { col: colZeroBased + 0.05, row: rowZeroBased + 0.06 },
    br: { col: colZeroBased + 0.95, row: rowZeroBased + 0.94 },
    editAs: 'twoCell',
  } as unknown as Parameters<typeof ws.addImage>[1]);
  return true;
}

export interface FloatingAnchorInfo {
  fromCol: number;
  fromRow: number;
  toCol: number;
  toRow: number;
  editAs: string;
}

/** يقرأ مراسي الصور من XML رسم واحد (للتحقق والاختبارات). */
export function parseFloatingAnchors(drawingXml: string): FloatingAnchorInfo[] {
  const anchors: FloatingAnchorInfo[] = [];
  const re = /<xdr:twoCellAnchor\b([^>]*)>([\s\S]*?)<\/xdr:twoCellAnchor>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(drawingXml)) !== null) {
    const attrs = m[1];
    const inner = m[2];
    const from = /<xdr:from>[\s\S]*?<xdr:col>(\d+)<\/xdr:col>[\s\S]*?<xdr:row>(\d+)<\/xdr:row>/.exec(inner);
    const to = /<xdr:to>[\s\S]*?<xdr:col>(\d+)<\/xdr:col>[\s\S]*?<xdr:row>(\d+)<\/xdr:row>/.exec(inner);
    if (!from || !to) continue;
    const editAs = /editAs="([^"]+)"/.exec(attrs)?.[1] ?? '';
    anchors.push({
      fromCol: Number(from[1]),
      fromRow: Number(from[2]),
      toCol: Number(to[1]),
      toRow: Number(to[2]),
      editAs,
    });
  }
  return anchors;
}

/**
 * يطبّع مراسي الصور في ملف xlsx مُصدَّر:
 * - يحوّل أي oneCellAnchor (حجم ثابت) إلى twoCellAnchor داخل نفس الخلية.
 * - يثبّت editAs="twoCell" (نقل وتحجيم مع الخلايا) على كل مرساة.
 * - يجعل زاويتي الصورة داخل خليتها بهامش صغير، وامتداد xfrm غير صفري
 *   حتى تفتح الصورة سليمة في Excel 2007/2010/2012/2019/365.
 * - يحذف وسوم creationId الخاصة بـ Excel 2016+/365 فقط.
 */
export async function normalizeFloatingCellAnchors(
  rawBuffer: ArrayBuffer | Uint8Array
): Promise<ArrayBuffer> {
  const zip = await JSZip.loadAsync(rawBuffer);
  const drawingPaths = Object.keys(zip.files).filter((name) =>
    /^xl\/drawings\/drawing\d+\.xml$/i.test(name)
  );

  if (drawingPaths.length === 0) {
    // ExcelJS writeBuffer() returns a Node Buffer backed by a shared 64KB
    // pool: Buffer.slice() is a view into that pool, so .buffer would emit
    // the whole pool (garbage prefix/suffix around the ZIP) and real Excel
    // rejects the file. Copy exactly the view's bytes into a fresh buffer.
    return rawBuffer instanceof Uint8Array
      ? new Uint8Array(rawBuffer).buffer
      : rawBuffer;
  }

  // أبعاد خلية الصورة الافتراضية: عرض ~19 حرفاً وارتفاع صف 68pt، بهامش صغير.
  const PAD_X = 47625;
  const PAD_Y = 47625;
  const END_X = 1238250;
  const END_Y = 815975;
  const EXT_CX = END_X - PAD_X;
  const EXT_CY = END_Y - PAD_Y;

  const anchorEndpoints = (col: string, row: string) =>
    `<xdr:from><xdr:col>${col}</xdr:col><xdr:colOff>${PAD_X}</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>${PAD_Y}</xdr:rowOff></xdr:from>` +
    `<xdr:to><xdr:col>${col}</xdr:col><xdr:colOff>${END_X}</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>${END_Y}</xdr:rowOff></xdr:to>`;

  const cleanInner = (inner: string) =>
    inner
      .replace(
        /<a:xfrm><a:off x="0" y="0"\s*\/><a:ext cx="0" cy="0"\s*\/><\/a:xfrm>/g,
        `<a:xfrm><a:off x="0" y="0"/><a:ext cx="${EXT_CX}" cy="${EXT_CY}"/></a:xfrm>`
      )
      .replace(
        /<a:extLst><a:ext uri="\{FF2B5EF4-FFF2-40B4-BE49-F238E27FC236\}">[\s\S]*?<\/a:ext><\/a:extLst>/g,
        ''
      );

  for (const dPath of drawingPaths) {
    const file = zip.file(dPath);
    if (!file) continue;
    let xml = await file.async('string');

    // oneCellAnchor (حجم ثابت منفصل) -> twoCellAnchor مرتبط بالخلية
    xml = xml.replace(
      /<xdr:oneCellAnchor\b[^>]*>([\s\S]*?)<\/xdr:oneCellAnchor>/g,
      (full, inner: string) => {
        const fromMatch =
          /<xdr:from>[\s\S]*?<xdr:col>(\d+)<\/xdr:col>[\s\S]*?<xdr:row>(\d+)<\/xdr:row>[\s\S]*?<\/xdr:from>/.exec(
            inner
          );
        if (!fromMatch) return full;
        const rest = cleanInner(
          inner
            .replace(/<xdr:from>[\s\S]*?<\/xdr:from>/, '')
            .replace(/<xdr:ext\b[^>]*\/>/, '')
        );
        return `<xdr:twoCellAnchor editAs="twoCell">${anchorEndpoints(fromMatch[1], fromMatch[2])}${rest}</xdr:twoCellAnchor>`;
      }
    );

    // تطبيع twoCellAnchor: الزاويتان داخل نفس الخلية + editAs="twoCell"
    xml = xml.replace(
      /<xdr:twoCellAnchor\b[^>]*>([\s\S]*?)<\/xdr:twoCellAnchor>/g,
      (_full, inner: string) => {
        const fromMatch =
          /<xdr:from>[\s\S]*?<xdr:col>(\d+)<\/xdr:col>[\s\S]*?<xdr:row>(\d+)<\/xdr:row>[\s\S]*?<\/xdr:from>/.exec(
            inner
          );
        if (!fromMatch) {
          return `<xdr:twoCellAnchor editAs="twoCell">${cleanInner(inner)}</xdr:twoCellAnchor>`;
        }
        const updated = cleanInner(
          inner
            .replace(
              /<xdr:from>[\s\S]*?<\/xdr:from>/,
              `<xdr:from><xdr:col>${fromMatch[1]}</xdr:col><xdr:colOff>${PAD_X}</xdr:colOff><xdr:row>${fromMatch[2]}</xdr:row><xdr:rowOff>${PAD_Y}</xdr:rowOff></xdr:from>`
            )
            .replace(
              /<xdr:to>[\s\S]*?<\/xdr:to>/,
              `<xdr:to><xdr:col>${fromMatch[1]}</xdr:col><xdr:colOff>${END_X}</xdr:colOff><xdr:row>${fromMatch[2]}</xdr:row><xdr:rowOff>${END_Y}</xdr:rowOff></xdr:to>`
            )
        );
        return `<xdr:twoCellAnchor editAs="twoCell">${updated}</xdr:twoCellAnchor>`;
      }
    );

    zip.file(dPath, xml);
  }

  return zip.generateAsync({ type: 'arraybuffer' });
}
