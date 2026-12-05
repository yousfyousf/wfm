function parseDateInput(input: string | number | Date | undefined | null): Date | null {
  if (input === undefined || input === null || input === '') return null;
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

export function formatArabicRelativeTime(
  input: string | number | Date | undefined | null,
  nowMs: number = Date.now()
): string {
  const date = parseDateInput(input);
  if (!date) return '—';

  const diffSeconds = Math.floor((nowMs - date.getTime()) / 1000);
  if (diffSeconds < 0) return 'الآن';
  if (diffSeconds < 45) return 'الآن';

  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes === 1) return 'منذ دقيقة';
  if (diffMinutes === 2) return 'منذ دقيقتين';
  if (diffMinutes >= 3 && diffMinutes <= 10) return `منذ ${diffMinutes} دقائق`;
  if (diffMinutes < 60) return `منذ ${diffMinutes} دقيقة`;

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours === 1) return 'منذ ساعة';
  if (diffHours === 2) return 'منذ ساعتين';
  if (diffHours >= 3 && diffHours <= 10) return `منذ ${diffHours} ساعات`;
  if (diffHours < 24) return `منذ ${diffHours} ساعة`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'أمس';
  if (diffDays === 2) return 'منذ يومين';
  if (diffDays >= 3 && diffDays <= 10) return `منذ ${diffDays} أيام`;
  if (diffDays < 30) return `منذ ${diffDays} يوم`;

  const diffMonths = Math.floor(diffDays / 30);
  if (diffMonths === 1) return 'منذ شهر';
  if (diffMonths === 2) return 'منذ شهرين';
  if (diffMonths >= 3 && diffMonths <= 10) return `منذ ${diffMonths} أشهر`;
  if (diffMonths < 12) return `منذ ${diffMonths} شهر`;

  const diffYears = Math.floor(diffDays / 365);
  if (diffYears === 1) return 'منذ سنة';
  if (diffYears === 2) return 'منذ سنتين';
  return `منذ ${diffYears} سنوات`;
}

export function formatFullArabicDateTime(
  input: string | number | Date | undefined | null
): string {
  const date = parseDateInput(input);
  if (!date) return '—';
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}`;
}
