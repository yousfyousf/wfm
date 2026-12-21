import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Download, LoaderCircle, LogOut, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useLanguage } from '../utils/i18n';
import {
  buildDashboardAuthHeaders,
  loadDashboardPermissions,
  loadPersistedDashboardSession,
  resolveDashboardStaffSections,
  logoutDashboardServerSession,
  type DashboardPermissionKey,
} from '../utils/dashboardAuth';
import {
  deleteJsonFromBackendEndpoints,
  getJsonFromBackendEndpoints,
  patchJsonToBackendEndpoints,
  postJsonToBackendEndpoints,
} from '../utils/telemetrySync';

interface StaffPost {
  id: string;
  title?: string;
  text?: string;
  authorName?: string;
  createdAt?: string;
  updatedAt?: string;
}

interface StaffUserSummary {
  userKey: string;
  operatorName?: string;
  operatorPhone?: string;
  lastSyncedAt?: string;
  reportsCount?: number;
  customColumnsCount?: number;
  activityLogsCount?: number;
}

const fetchJson = async <T,>(url: string) => getJsonFromBackendEndpoints<T>(url, {
  headers: buildDashboardAuthHeaders(),
  timeoutMs: 20_000,
});

const writeJson = async <T,>(url: string, body: unknown, method: 'POST' | 'PATCH' | 'DELETE') => {
  const options = { headers: buildDashboardAuthHeaders(), timeoutMs: 30_000 };
  if (method === 'PATCH') return patchJsonToBackendEndpoints<T>(url, body, options);
  if (method === 'DELETE') return deleteJsonFromBackendEndpoints<T>(url, options);
  return postJsonToBackendEndpoints<T>(url, body, options);
};

export const DashboardStaffView: React.FC<{ onBackToApp?: () => void }> = ({ onBackToApp }) => {
  const { language, isRtl } = useLanguage();
  const isEn = language === 'en';
  const [permissions, setPermissions] = useState<DashboardPermissionKey[]>([]);
  const [posts, setPosts] = useState<StaffPost[]>([]);
  const [users, setUsers] = useState<StaffUserSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<StaffPost | null>(null);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');

  const allowed = useMemo(() => new Set(permissions), [permissions]);
  const has = useCallback((permission: DashboardPermissionKey) => allowed.has(permission), [allowed]);
  const sectionAccess = useMemo(() => resolveDashboardStaffSections(permissions), [permissions]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const session = loadPersistedDashboardSession();
    if (!session?.token) {
      setError(isEn ? 'Dashboard session is unavailable. Sign in again.' : 'جلسة لوحة التحكم غير متاحة. سجّل الدخول مجددًا.');
      setLoading(false);
      return;
    }
    const permissionResult = await loadDashboardPermissions(session.token);
    if (!permissionResult.ok || permissionResult.isOwner) {
      setError(isEn ? 'Could not verify staff permissions.' : 'تعذّر التحقق من صلاحيات الموظف.');
      setLoading(false);
      return;
    }
    setPermissions(permissionResult.permissions);
    const [postsResult, usersResult] = await Promise.all([
      permissionResult.permissions.includes('community.posts.view')
        ? fetchJson<{ posts?: StaffPost[] }>('/api/dashboard/posts')
        : Promise.resolve(null),
      permissionResult.permissions.includes('users.view')
        ? fetchJson<{ users?: StaffUserSummary[] }>('/api/dashboard/staff/users')
        : Promise.resolve(null),
    ]);
    if (postsResult && postsResult.ok) setPosts(postsResult.data?.posts || []);
    if (usersResult && usersResult.ok) setUsers(usersResult.data?.users || []);
    if ((postsResult && !postsResult.ok) || (usersResult && !usersResult.ok)) {
      setError(isEn ? 'Some permitted sections could not be loaded.' : 'تعذّر تحميل بعض الأقسام المسموح بها.');
    }
    setLoading(false);
  }, [isEn]);

  useEffect(() => { void load(); }, [load]);

  const resetEditor = () => { setEditing(null); setTitle(''); setText(''); };
  const startEdit = (post: StaffPost) => { setEditing(post); setTitle(post.title || ''); setText(post.text || ''); };
  const savePost = async () => {
    if (busy || !text.trim()) return;
    setBusy(true);
    setError('');
    const result = editing
      ? await writeJson<{ post?: StaffPost }>(`/api/dashboard/posts/${encodeURIComponent(editing.id)}`, { title, text }, 'PATCH')
      : await writeJson<{ post?: StaffPost }>('/api/dashboard/posts', { title, text }, 'POST');
    if (!result.ok) {
      setError(isEn ? 'Could not save the post.' : 'تعذّر حفظ المنشور.');
    } else {
      resetEditor();
      await load();
    }
    setBusy(false);
  };
  const deletePost = async (post: StaffPost) => {
    const confirmed = typeof window === 'undefined' || window.confirm(isEn ? 'Delete this community post?' : 'هل تريد حذف منشور المجتمع؟');
    if (!confirmed || busy) return;
    setBusy(true);
    const result = await writeJson(`/api/dashboard/posts/${encodeURIComponent(post.id)}`, {}, 'DELETE');
    if (!result.ok) setError(isEn ? 'Could not delete the post.' : 'تعذّر حذف المنشور.');
    else await load();
    setBusy(false);
  };
  const exportUsers = async () => {
    setBusy(true);
    const result = await fetchJson<unknown>('/api/dashboard/staff/users/export');
    if (!result.ok) {
      setError(isEn ? 'User-data export failed.' : 'تعذّر تصدير بيانات المستخدمين.');
    } else if (typeof document !== 'undefined') {
      const blob = new Blob([JSON.stringify(result.data, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `wfm-user-data-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
    }
    setBusy(false);
  };
  const logout = async () => {
    await logoutDashboardServerSession();
    onBackToApp?.();
  };

  const panelClass = 'rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900';
  return (
    <main className="min-h-dvh bg-slate-50 px-3 py-4 text-slate-900 dark:bg-slate-950 dark:text-slate-100 sm:p-6" dir={isRtl ? 'rtl' : 'ltr'} data-testid="dashboard-staff-view">
      <div className="mx-auto max-w-5xl space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
          <div>
            <h1 className="text-lg font-bold">{isEn ? 'Staff Dashboard' : 'لوحة الموظف'}</h1>
            <p className="text-xs text-slate-500">{isEn ? 'Only sections assigned by the owner are shown.' : 'تظهر هنا الأقسام التي عيّنها المالك فقط.'}</p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => void load()} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm dark:border-slate-700"><RefreshCw className="h-4 w-4" />{isEn ? 'Refresh' : 'تحديث'}</button>
            <button type="button" onClick={() => void logout()} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-slate-900 px-3 text-sm text-white dark:bg-slate-700"><LogOut className="h-4 w-4" />{isEn ? 'Sign out' : 'تسجيل الخروج'}</button>
          </div>
        </header>
        {error && <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">{error}</p>}
        {loading ? <div className={panelClass}><LoaderCircle className="mx-auto h-6 w-6 animate-spin" /></div> : permissions.length === 0 ? (
          <section className={panelClass}><p className="text-sm">{isEn ? 'No Dashboard permissions are assigned to this account.' : 'لا توجد صلاحيات Dashboard معيّنة لهذا الحساب.'}</p></section>
        ) : <>
          {sectionAccess.communityPosts && <section className={`${panelClass} space-y-3`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><h2 className="font-bold">{isEn ? 'Community posts' : 'منشورات المجتمع'}</h2><p className="text-xs text-slate-500">{isEn ? 'Moderation access is limited to posts.' : 'صلاحيات الإشراف هنا محدودة بالمنشورات.'}</p></div>
              {has('community.posts.create') && <button type="button" onClick={() => { resetEditor(); setEditing({ id: '' }); }} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-blue-700 px-3 text-sm text-white"><Plus className="h-4 w-4" />{isEn ? 'New post' : 'منشور جديد'}</button>}
            </div>
            {editing && (has('community.posts.create') || (editing.id && has('community.posts.edit'))) && <div className="grid gap-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
              <label className="grid gap-1 text-sm"><span>{isEn ? 'Title' : 'العنوان'}</span><input value={title} onChange={(event) => setTitle(event.target.value)} className="min-h-10 rounded-lg border border-slate-300 bg-transparent px-3 dark:border-slate-600" /></label>
              <label className="grid gap-1 text-sm"><span>{isEn ? 'Post text' : 'نص المنشور'}</span><textarea value={text} onChange={(event) => setText(event.target.value)} rows={5} className="rounded-lg border border-slate-300 bg-transparent p-3 dark:border-slate-600" /></label>
              <div className="flex gap-2"><button type="button" disabled={busy} onClick={() => void savePost()} className="min-h-10 rounded-lg bg-emerald-700 px-4 text-sm text-white disabled:opacity-50">{busy ? (isEn ? 'Saving…' : 'جارٍ الحفظ…') : (isEn ? 'Save' : 'حفظ')}</button><button type="button" onClick={resetEditor} className="min-h-10 rounded-lg border border-slate-300 px-4 text-sm dark:border-slate-600">{isEn ? 'Cancel' : 'إلغاء'}</button></div>
            </div>}
            {posts.length === 0 ? <p className="py-5 text-center text-sm text-slate-500">{isEn ? 'No posts.' : 'لا توجد منشورات.'}</p> : <div className="space-y-2">{posts.map((post) => <article key={post.id} className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
              <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0 flex-1"><h3 className="font-semibold">{post.title || (isEn ? 'Untitled post' : 'منشور بلا عنوان')}</h3><p className="mt-1 whitespace-pre-wrap text-sm text-slate-700 dark:text-slate-300">{post.text}</p><p className="mt-2 text-[11px] text-slate-500">{post.authorName || ''}{post.createdAt ? ` · ${new Date(post.createdAt).toLocaleString(isEn ? 'en-US' : 'ar-SA')}` : ''}</p></div>
                <div className="flex gap-1">{has('community.posts.edit') && <button type="button" aria-label={isEn ? 'Edit post' : 'تعديل المنشور'} onClick={() => startEdit(post)} className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-slate-800"><Pencil className="h-4 w-4" /></button>}{has('community.posts.delete') && <button type="button" aria-label={isEn ? 'Delete post' : 'حذف المنشور'} onClick={() => void deletePost(post)} className="rounded-lg p-2 text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950"><Trash2 className="h-4 w-4" /></button>}</div>
              </div>
            </article>)}</div>}
          </section>}
          {sectionAccess.userSummaries && <section className={`${panelClass} space-y-3`}>
            <div><h2 className="font-bold">{isEn ? 'User data summaries' : 'ملخصات بيانات المستخدمين'}</h2><p className="text-xs text-slate-500">{isEn ? 'This view shows summaries only; full data export is a separate permission.' : 'يعرض هذا القسم ملخصات فقط؛ تصدير البيانات الكاملة صلاحية منفصلة.'}</p></div>
            {users.length === 0 ? <p className="text-sm text-slate-500">{isEn ? 'No user workspaces.' : 'لا توجد مساحات مستخدمين.'}</p> : <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-start text-sm"><thead><tr className="border-b border-slate-200 dark:border-slate-700"><th className="p-2">{isEn ? 'User' : 'المستخدم'}</th><th className="p-2">{isEn ? 'Phone' : 'الهاتف'}</th><th className="p-2">{isEn ? 'Reports' : 'البلاغات'}</th><th className="p-2">{isEn ? 'Last sync' : 'آخر مزامنة'}</th></tr></thead><tbody>{users.map((user) => <tr key={user.userKey} className="border-b border-slate-100 dark:border-slate-800"><td className="p-2">{user.operatorName || user.userKey}</td><td className="p-2" dir="ltr">{user.operatorPhone || '—'}</td><td className="p-2">{user.reportsCount ?? 0}</td><td className="p-2">{user.lastSyncedAt ? new Date(user.lastSyncedAt).toLocaleString(isEn ? 'en-US' : 'ar-SA') : '—'}</td></tr>)}</tbody></table></div>}
          </section>}
          {sectionAccess.userExport && <section className={`${panelClass} space-y-3`}><div><h2 className="font-bold">{isEn ? 'Full user data export' : 'تصدير بيانات المستخدمين كاملة'}</h2><p className="text-xs text-slate-500">{isEn ? 'This sensitive export is available because the owner assigned its separate permission.' : 'هذا التصدير الحساس متاح لأن المالك منحه صلاحية مستقلة.'}</p></div><button type="button" disabled={busy} onClick={() => void exportUsers()} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-amber-700 px-3 text-sm text-white disabled:opacity-50"><Download className="h-4 w-4" />{isEn ? 'Export full user data' : 'تصدير بيانات المستخدمين كاملة'}</button></section>}
          {!sectionAccess.communityPosts && !sectionAccess.userSummaries && !sectionAccess.userExport && <section className={panelClass}><p className="text-sm">{isEn ? 'This role has no staff sections enabled yet.' : 'لا توجد أقسام موظفين مفعّلة لهذا الدور.'}</p></section>}
        </>}
        <button type="button" onClick={onBackToApp} className="inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-sm text-slate-600 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-900"><ArrowLeft className="h-4 w-4" />{isEn ? 'Back to WFM' : 'العودة إلى WFM'}</button>
      </div>
    </main>
  );
};
