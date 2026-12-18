/** Shared photo compression (kept out of heavy template views). */
import { enhanceCanvasInPlace } from './imageEnhance';
const MAX_PHOTO_BYTES = 350_000;

export async function compressPhotoToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('الملف ليس صورة.');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('تعذر معالجة الصورة.');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  // يظبط الصورة بنفسه قبل الحفظ (إضاءة/تباين/حدّة) بدل التنبيه عليها
  enhanceCanvasInPlace(canvas);
  let quality = 0.72;
  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  while (dataUrl.length > MAX_PHOTO_BYTES * 1.37 && quality > 0.35) {
    quality -= 0.12;
    dataUrl = canvas.toDataURL('image/jpeg', quality);
  }
  if (dataUrl.length > MAX_PHOTO_BYTES * 1.37) {
    throw new Error('الصورة كبيرة جداً حتى بعد الضغط؛ اختر صورة أصغر.');
  }
  return dataUrl;
}

