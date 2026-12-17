import type { PublicSharedTemplate } from './templatesClient';

/**
 * Built-in owner templates that must always be openable from the main
 * program, even when the shared-gallery request fails (no operator
 * session yet, weak network, stale backend). The server seeds the same
 * ids; the gallery merges server results over these local definitions
 * and hides any id the owner permanently deleted.
 */
export const CUSTOMER_INFO_BUILTIN_TEMPLATE: PublicSharedTemplate = {
  id: 'builtin_customer_info_meters',
  kind: 'customer_info',
  name: 'بيانات العملاء والعدادات',
  description:
    'قالب بيانات العملاء: ارفع ملف Customer Information Details كل فترة، مؤشرات Active للمياه والعدادات والصرف، بحث برقم العداد/الحساب، ثلاثة أعمدة صور (العداد، الطبلون، موقع العداد على البيت)، ومقارنة ذكية عند كل رفع جديد.',
  category: 'custom',
  programName: 'بيانات العملاء والعدادات',
  columnTitles: {},
  customColumns: [
    { id: 'customer_meter_photo', name: 'صورة العداد', type: 'image' },
    { id: 'customer_panel_photo', name: 'صورة الطبلون', type: 'image' },
    { id: 'customer_location_photo', name: 'صورة موقع العداد على البيت', type: 'image' },
  ],
  createdByName: 'إدارة نظام المتابعة',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-12-18T00:00:00.000Z',
  isActive: true,
  trialsCount: 0,
};

export const METER_SEARCH_BUILTIN_TEMPLATE: PublicSharedTemplate = {
  id: 'builtin_meter_search',
  kind: 'meter_search',
  name: 'بحث العدادات',
  description:
    'ابحث برقم العداد (كتابة أو باركود) في كل العدادات: هل هو في البلاغات و/أو العملاء، بلاغاته السابقة، وبياناته من قالب العملاء.',
  category: 'custom',
  programName: 'بحث العدادات',
  columnTitles: {},
  customColumns: [],
  createdByName: 'إدارة نظام المتابعة',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-12-18T00:00:00.000Z',
  isActive: true,
  trialsCount: 0,
};

export const LOCAL_BUILTIN_TEMPLATES: PublicSharedTemplate[] = [
  CUSTOMER_INFO_BUILTIN_TEMPLATE,
  METER_SEARCH_BUILTIN_TEMPLATE,
];

/** Server gallery wins per id; local built-ins fill any gap. */
export function mergeGalleryWithBuiltins(
  serverTemplates: PublicSharedTemplate[],
  deletedTemplateIds: Iterable<string> = []
): PublicSharedTemplate[] {
  const deleted = new Set(deletedTemplateIds);
  const byId = new Map<string, PublicSharedTemplate>();
  for (const tpl of LOCAL_BUILTIN_TEMPLATES) {
    if (!deleted.has(tpl.id)) byId.set(tpl.id, tpl);
  }
  for (const tpl of serverTemplates || []) {
    if (tpl && tpl.id && !deleted.has(tpl.id)) byId.set(tpl.id, tpl);
  }
  return [...byId.values()];
}
