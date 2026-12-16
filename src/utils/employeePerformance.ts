export interface EmployeeEventLike {
  operatorName?: string;
  operatorPhone?: string;
  actionType?: string;
  timestamp?: string;
  reportId?: string;
  workOrder?: string;
  report?: { id?: string } | null;
}

export interface EmployeeSourceLike {
  operatorName?: string;
  operatorPhone?: string;
  name?: string;
  phone?: string;
  reportsCount?: number;
  lastSyncedAt?: string;
  lastLoginAt?: string;
}

export interface EmployeePerformance {
  key: string;
  name: string;
  phone: string;
  totalActions: number;
  createdReports: number;
  updatedReports: number;
  deletedReports: number;
  exports: number;
  uniqueReports: number;
  activeDays: number;
  workspaceReports: number;
  lastActivityAt: string | null;
  daily: Array<{ key: string; label: string; actions: number; created: number }>;
  actionBreakdown: Array<{ name: string; value: number }>;
}

const clean = (v?: string) => (v || '').trim();
const digits = (v?: string) => clean(v).replace(/\D/g, '');
export const employeeKey = (name?: string, phone?: string) =>
  digits(phone) ? `phone:${digits(phone)}` : `name:${clean(name).toLocaleLowerCase()}`;

function category(action: string, isEn: boolean): string {
  const a = action.toUpperCase();
  if (a.includes('CREATE') || a.includes('ADD')) return isEn ? 'Created reports' : 'إنشاء بلاغات';
  if (a.includes('UPDATE') || a.includes('EDIT')) return isEn ? 'Updated reports' : 'تعديل بلاغات';
  if (a.includes('DELETE')) return isEn ? 'Deleted reports' : 'حذف بلاغات';
  if (a.includes('EXPORT')) return isEn ? 'Exports' : 'تصدير';
  if (a.includes('LOGIN') || a.includes('STARTUP')) return isEn ? 'Sign-ins' : 'تسجيل دخول';
  if (a.includes('TEMPLATE')) return isEn ? 'Templates' : 'قوالب';
  return isEn ? 'Other actions' : 'إجراءات أخرى';
}

export function buildEmployeePerformance(
  events: EmployeeEventLike[],
  sources: EmployeeSourceLike[] = [],
  isEn = false,
  now = new Date(),
): EmployeePerformance[] {
  type Acc = Omit<EmployeePerformance, 'daily' | 'actionBreakdown' | 'activeDays' | 'uniqueReports'> & {
    reportIds: Set<string>;
    days: Set<string>;
    dailyMap: Map<string, { key: string; label: string; actions: number; created: number }>;
    categories: Map<string, number>;
  };
  const map = new Map<string, Acc>();
  const ensure = (name?: string, phone?: string): Acc | null => {
    const n = clean(name);
    const p = clean(phone);
    if (!n && !p) return null;
    const key = employeeKey(n, p);
    let acc = map.get(key);
    if (!acc) {
      acc = {
        key, name: n || p, phone: p, totalActions: 0, createdReports: 0,
        updatedReports: 0, deletedReports: 0, exports: 0, workspaceReports: 0,
        lastActivityAt: null, reportIds: new Set(), days: new Set(),
        dailyMap: new Map(), categories: new Map(),
      };
      map.set(key, acc);
    }
    if (n && acc.name === acc.phone) acc.name = n;
    if (p && !acc.phone) acc.phone = p;
    return acc;
  };

  for (const s of sources) {
    const acc = ensure(s.operatorName || s.name, s.operatorPhone || s.phone);
    if (!acc) continue;
    acc.workspaceReports = Math.max(acc.workspaceReports, Number(s.reportsCount) || 0);
    const seen = s.lastSyncedAt || s.lastLoginAt;
    if (seen && (!acc.lastActivityAt || seen > acc.lastActivityAt)) acc.lastActivityAt = seen;
  }

  const start = new Date(now); start.setHours(0, 0, 0, 0);
  for (const ev of events) {
    const acc = ensure(ev.operatorName, ev.operatorPhone);
    if (!acc) continue;
    const action = clean(ev.actionType).toUpperCase();
    acc.totalActions += 1;
    if (action.includes('CREATE') || action.includes('ADD')) acc.createdReports += 1;
    else if (action.includes('UPDATE') || action.includes('EDIT')) acc.updatedReports += 1;
    else if (action.includes('DELETE')) acc.deletedReports += 1;
    if (action.includes('EXPORT')) acc.exports += 1;
    const rid = clean(ev.report?.id) || clean(ev.reportId) || clean(ev.workOrder);
    if (rid) acc.reportIds.add(rid);
    const cat = category(action, isEn);
    acc.categories.set(cat, (acc.categories.get(cat) || 0) + 1);
    const t = new Date(ev.timestamp || '');
    if (Number.isFinite(t.getTime())) {
      const iso = t.toISOString();
      if (!acc.lastActivityAt || iso > acc.lastActivityAt) acc.lastActivityAt = iso;
      const day = new Date(t); day.setHours(0, 0, 0, 0);
      acc.days.add(day.toISOString().slice(0, 10));
      const diff = Math.round((start.getTime() - day.getTime()) / 86_400_000);
      if (diff >= 0 && diff < 14) {
        const key = day.toISOString().slice(0, 10);
        const bucket = acc.dailyMap.get(key) || {
          key,
          label: day.toLocaleDateString(isEn ? 'en-US' : 'ar-SA', { day: 'numeric', month: 'short' }),
          actions: 0, created: 0,
        };
        bucket.actions += 1;
        if (action.includes('CREATE') || action.includes('ADD')) bucket.created += 1;
        acc.dailyMap.set(key, bucket);
      }
    }
  }

  return Array.from(map.values()).map((acc) => {
    const daily = Array.from({ length: 14 }, (_, i) => {
      const d = new Date(start.getTime() - (13 - i) * 86_400_000);
      const key = d.toISOString().slice(0, 10);
      return acc.dailyMap.get(key) || {
        key,
        label: d.toLocaleDateString(isEn ? 'en-US' : 'ar-SA', { day: 'numeric', month: 'short' }),
        actions: 0, created: 0,
      };
    });
    const { reportIds, days, dailyMap: _dailyMap, categories, ...rest } = acc;
    return {
      ...rest,
      uniqueReports: reportIds.size,
      activeDays: days.size,
      daily,
      actionBreakdown: Array.from(categories.entries())
        .map(([name, value]) => ({ name, value }))
        .sort((a, b) => b.value - a.value),
    };
  }).sort((a, b) => b.createdReports - a.createdReports || b.totalActions - a.totalActions || a.name.localeCompare(b.name));
}
