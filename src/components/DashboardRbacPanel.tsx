import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, KeyRound, Pencil, Plus, RefreshCw, Trash2, UserPlus, X } from 'lucide-react';
import {
  buildDashboardAuthHeaders,
  type DashboardPermissionKey,
} from '../utils/dashboardAuth';
import {
  deleteJsonFromBackendEndpoints,
  getJsonFromBackendEndpoints,
  patchJsonToBackendEndpoints,
  postJsonToBackendEndpoints,
  putJsonToBackendEndpoints,
} from '../utils/telemetrySync';

interface Role {
  id: string;
  nameAr: string;
  nameEn: string;
  permissions: DashboardPermissionKey[];
  createdAt: string;
  updatedAt: string;
}
interface Assignment { email: string; roleId: string; assignedAt: string; }

const PERMISSIONS: Array<{ key: DashboardPermissionKey; ar: string; en: string }> = [
  { key: 'community.posts.view', ar: 'عرض منشورات المجتمع', en: 'View community posts' },
  { key: 'community.posts.create', ar: 'إنشاء منشورات', en: 'Create posts' },
  { key: 'community.posts.edit', ar: 'تعديل المنشورات', en: 'Edit posts' },
  { key: 'community.posts.delete', ar: 'حذف المنشورات', en: 'Delete posts' },
  { key: 'community.comments.delete', ar: 'حذف التعليقات', en: 'Delete comments' },
  { key: 'users.view', ar: 'عرض ملخصات بيانات المستخدمين', en: 'View user-data summaries' },
  { key: 'users.export', ar: 'تصدير بيانات المستخدمين كاملة', en: 'Export full user data' },
];

const headers = () => buildDashboardAuthHeaders();

export const DashboardRbacPanel: React.FC<{ isEn: boolean }> = ({ isEn }) => {
  const [roles, setRoles] = useState<Role[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [roleId, setRoleId] = useState('');
  const [email, setEmail] = useState('');
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [nameAr, setNameAr] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [permissions, setPermissions] = useState<DashboardPermissionKey[]>([]);
  const [issuedCode, setIssuedCode] = useState<{
    email: string;
    code: string;
    purpose: 'initial-setup' | 'password-recovery';
    expiresAt: string;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const result = await getJsonFromBackendEndpoints<{ roles?: Role[]; assignments?: Assignment[] }>('/api/dashboard/access/roles', { headers: headers(), timeoutMs: 12_000 });
    if (!result.ok) setError(isEn ? 'Could not load role settings.' : 'تعذّر تحميل إعدادات الأدوار.');
    else {
      const nextRoles = result.data?.roles || [];
      setRoles(nextRoles);
      setAssignments(result.data?.assignments || []);
      if (!roleId && nextRoles[0]) setRoleId(nextRoles[0].id);
    }
    setLoading(false);
  }, [isEn, roleId]);

  useEffect(() => { void load(); }, [load]);

  const togglePermission = (permission: DashboardPermissionKey) => {
    setPermissions((current) => current.includes(permission)
      ? current.filter((item) => item !== permission)
      : [...current, permission]);
  };
  const startCreate = () => {
    setEditingRoleId(null);
    setNameAr(''); setNameEn(''); setPermissions([]);
  };
  const startEdit = (role: Role) => {
    setEditingRoleId(role.id);
    setNameAr(role.nameAr); setNameEn(role.nameEn); setPermissions([...role.permissions]);
  };
  const saveRole = async () => {
    if (busy || !nameAr.trim() || !nameEn.trim()) return;
    setBusy(true); setError('');
    const payload = { nameAr, nameEn, permissions };
    const result = editingRoleId
      ? await patchJsonToBackendEndpoints(`/api/dashboard/access/roles/${encodeURIComponent(editingRoleId)}`, payload, { headers: headers(), timeoutMs: 15_000 })
      : await postJsonToBackendEndpoints('/api/dashboard/access/roles', payload, { headers: headers(), timeoutMs: 15_000 });
    if (!result.ok) setError(isEn ? 'Could not save the role. Refresh and try again.' : 'تعذّر حفظ الدور. حدّث البيانات ثم أعد المحاولة.');
    else { startCreate(); await load(); }
    setBusy(false);
  };
  const removeRole = async (role: Role) => {
    const confirmed = typeof window === 'undefined' || window.confirm(isEn
      ? `Delete “${role.nameEn}” and remove its assignments?`
      : `هل تحذف دور «${role.nameAr}» وتزيل تعييناته؟`);
    if (!confirmed || busy) return;
    setBusy(true);
    const result = await deleteJsonFromBackendEndpoints(`/api/dashboard/access/roles/${encodeURIComponent(role.id)}`, { headers: headers(), timeoutMs: 15_000 });
    if (!result.ok) setError(isEn ? 'Could not delete the role.' : 'تعذّر حذف الدور.');
    else { if (editingRoleId === role.id) startCreate(); await load(); }
    setBusy(false);
  };
  const assignRole = async () => {
    if (busy || !email.trim() || !roleId) return;
    setBusy(true); setError('');
    const result = await putJsonToBackendEndpoints('/api/dashboard/access/assignments', { email, roleId }, { headers: headers(), timeoutMs: 15_000 });
    if (!result.ok) setError(isEn ? 'Could not assign the role. Check the email and role.' : 'تعذّر تعيين الدور. تحقّق من البريد والدور.');
    else { setEmail(''); await load(); }
    setBusy(false);
  };
  const removeAssignment = async (assignment: Assignment) => {
    setBusy(true);
    const result = await deleteJsonFromBackendEndpoints(`/api/dashboard/access/assignments/${encodeURIComponent(assignment.email)}`, { headers: headers(), timeoutMs: 15_000 });
    if (!result.ok) setError(isEn ? 'Could not remove the assignment.' : 'تعذّر إزالة التعيين.');
    else await load();
    setBusy(false);
  };

  const issueStaffPasswordCode = async (targetEmail: string) => {
    if (busy) return;
    setBusy(true);
    setError('');
    setIssuedCode(null);
    try {
      const result = await postJsonToBackendEndpoints<{
        ok?: boolean;
        email?: string;
        code?: string;
        purpose?: 'initial-setup' | 'password-recovery';
        expiresAt?: string;
        error?: string;
      }>('/api/dashboard/staff/password/recovery-code', { email: targetEmail }, { headers: headers(), timeoutMs: 15_000 });
      if (result.statusCode === 401) {
        setError(isEn ? 'Owner session ended. Sign in again to issue a code.' : 'انتهت جلسة المالك. سجّل الدخول مجددًا لإصدار الرمز.');
      } else if (!result.ok || !result.data?.code || !result.data.expiresAt) {
        setError(isEn ? 'Could not issue the setup/recovery code.' : 'تعذر إصدار رمز الإعداد أو الاستعادة.');
      } else {
        setIssuedCode({
          email: result.data.email || targetEmail,
          code: result.data.code,
          purpose: result.data.purpose || 'password-recovery',
          expiresAt: result.data.expiresAt,
        });
      }
    } catch {
      setError(isEn ? 'Could not reach the server to issue a code.' : 'تعذر الاتصال بالخادم لإصدار الرمز.');
    } finally {
      setBusy(false);
    }
  };

  const panel = 'rounded-2xl glass-surface p-4 sm:p-5 space-y-3';
  return <div className="space-y-4" data-testid="dashboard-rbac-panel">
    <section className={panel}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h2 className="text-base font-bold">{isEn ? 'Dashboard roles & permissions' : 'أدوار وصلاحيات لوحة التحكم'}</h2><p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{isEn ? 'Only the owner can manage roles and assign them. New accounts receive no permissions.' : 'المالك وحده ينشئ الأدوار ويعيّنها. لا يحصل أي حساب جديد على صلاحيات تلقائيًا.'}</p></div>
        <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg glass-subtle px-3 text-xs font-bold"><RefreshCw className="h-3.5 w-3.5" />{isEn ? 'Refresh' : 'تحديث'}</button>
      </div>
      {error && <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-2 text-xs text-red-800 dark:bg-red-950 dark:text-red-200">{error}</p>}
      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-2">
          <div className="flex items-center justify-between"><h3 className="text-sm font-bold">{isEn ? 'Roles' : 'الأدوار'}</h3><button type="button" onClick={startCreate} className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-blue-700 px-2.5 text-xs font-bold text-white"><Plus className="h-3.5 w-3.5" />{isEn ? 'New role' : 'دور جديد'}</button></div>
          {roles.map((role) => <div key={role.id} className="flex items-start justify-between gap-2 rounded-xl glass-subtle p-3" data-testid={`dashboard-role-${role.id}`}>
            <div className="min-w-0"><strong className="block text-sm">{isEn ? role.nameEn : role.nameAr}</strong><span className="text-[11px] text-slate-500">{role.permissions.length} {isEn ? 'permissions' : 'صلاحية'} · {assignments.filter((item) => item.roleId === role.id).length} {isEn ? 'accounts' : 'حساب'}</span><div className="mt-1 flex flex-wrap gap-1">{role.permissions.map((permission) => <span key={permission} className="rounded bg-slate-200 px-1.5 py-0.5 text-[9px] dark:bg-slate-700">{PERMISSIONS.find((item) => item.key === permission)?.[isEn ? 'en' : 'ar'] || permission}</span>)}</div></div>
            <div className="flex shrink-0 gap-1"><button type="button" onClick={() => startEdit(role)} aria-label={isEn ? `Edit ${role.nameEn}` : `تعديل ${role.nameAr}`} className="rounded-lg p-2 hover:bg-white/60 dark:hover:bg-slate-800"><Pencil className="h-4 w-4" /></button><button type="button" onClick={() => void removeRole(role)} aria-label={isEn ? `Delete ${role.nameEn}` : `حذف ${role.nameAr}`} className="rounded-lg p-2 text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950"><Trash2 className="h-4 w-4" /></button></div>
          </div>)}
          {roles.length === 0 && <p className="rounded-xl glass-subtle p-3 text-xs text-slate-500">{isEn ? 'No roles exist. Start with no permissions, then add only what is needed.' : 'لا توجد أدوار. ابدأ بلا صلاحيات ثم أضف المطلوب فقط.'}</p>}
        </div>
        <div className="space-y-2 rounded-xl glass-subtle p-3">
          <h3 className="text-sm font-bold">{editingRoleId ? (isEn ? 'Edit role' : 'تعديل دور') : (isEn ? 'Create role' : 'إنشاء دور')}</h3>
          <label className="grid gap-1 text-xs"><span>{isEn ? 'Arabic name' : 'الاسم بالعربية'}</span><input value={nameAr} onChange={(event) => setNameAr(event.target.value)} maxLength={80} className="min-h-9 rounded-lg border border-slate-300 bg-transparent px-2 dark:border-slate-600" /></label>
          <label className="grid gap-1 text-xs"><span>{isEn ? 'English name' : 'الاسم بالإنجليزية'}</span><input value={nameEn} onChange={(event) => setNameEn(event.target.value)} maxLength={80} className="min-h-9 rounded-lg border border-slate-300 bg-transparent px-2 dark:border-slate-600" /></label>
          <fieldset className="space-y-1.5"><legend className="mb-1 text-xs font-bold">{isEn ? 'Grant only selected permissions' : 'امنح الصلاحيات المحددة فقط'}</legend>{PERMISSIONS.map((permission) => <label key={permission.key} className="flex min-h-8 items-center gap-2 text-xs"><input type="checkbox" checked={permissions.includes(permission.key)} onChange={() => togglePermission(permission.key)} /><span>{isEn ? permission.en : permission.ar}</span></label>)}</fieldset>
          <div className="flex gap-2"><button type="button" onClick={() => void saveRole()} disabled={busy || !nameAr.trim() || !nameEn.trim()} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-xs font-bold text-white disabled:opacity-50"><Check className="h-3.5 w-3.5" />{isEn ? 'Save role' : 'حفظ الدور'}</button>{editingRoleId && <button type="button" onClick={startCreate} className="min-h-9 rounded-lg border border-slate-300 px-3 text-xs dark:border-slate-600">{isEn ? 'Cancel' : 'إلغاء'}</button>}</div>
        </div>
      </div>
    </section>
    <section className={panel}>
      <h2 className="text-sm font-bold">{isEn ? 'Assign a role to an account' : 'تعيين دور لحساب'}</h2>
      <p className="text-[11px] text-slate-500">{isEn ? 'Assignments do not create accounts. The account must sign in separately. The owner account cannot be assigned a staff role.' : 'التعيين لا ينشئ حسابًا. يجب أن يسجل الحساب دخوله بشكل مستقل. لا يمكن تعيين دور موظف لحساب المالك.'}</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder={isEn ? 'employee@example.com' : 'البريد الإلكتروني للحساب'} dir="ltr" className="min-h-10 flex-1 rounded-lg border border-slate-300 bg-transparent px-3 text-sm dark:border-slate-600" />
        <select value={roleId} onChange={(event) => setRoleId(event.target.value)} disabled={roles.length === 0} aria-label={isEn ? 'Role to assign' : 'الدور المراد تعيينه'} className="min-h-10 rounded-lg border border-slate-300 bg-transparent px-3 text-sm dark:border-slate-600">{roles.map((role) => <option key={role.id} value={role.id}>{isEn ? role.nameEn : role.nameAr}</option>)}</select>
        <button type="button" onClick={() => void assignRole()} disabled={busy || !email.trim() || !roleId} className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3 text-sm font-bold text-white disabled:opacity-50"><UserPlus className="h-4 w-4" />{isEn ? 'Assign' : 'تعيين'}</button>
      </div>
      <div className="space-y-1">{assignments.map((assignment) => {
        const role = roles.find((item) => item.id === assignment.roleId);
        return <div key={assignment.email} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700"><span dir="ltr" className="font-medium">{assignment.email}</span><span className="text-slate-500">{role ? (isEn ? role.nameEn : role.nameAr) : assignment.roleId}</span><div className="flex flex-wrap gap-1"><button type="button" onClick={() => void issueStaffPasswordCode(assignment.email)} disabled={busy} data-testid={`dashboard-staff-password-code-${encodeURIComponent(assignment.email)}`} className="inline-flex items-center gap-1 rounded px-2 py-1 text-violet-700 hover:bg-violet-50 disabled:opacity-50 dark:text-violet-300 dark:hover:bg-violet-950"><KeyRound className="h-3.5 w-3.5" />{isEn ? 'Issue setup/reset code' : 'إصدار رمز إعداد/استعادة'}</button><button type="button" onClick={() => void removeAssignment(assignment)} className="rounded px-2 py-1 text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950">{isEn ? 'Remove access' : 'إزالة الوصول'}</button></div></div>;
      })}</div>
    </section>
    {issuedCode && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/70 p-4" role="dialog" aria-modal="true" aria-labelledby="dashboard-staff-code-title" data-testid="dashboard-staff-password-code-dialog"><div className="w-full max-w-lg space-y-3 rounded-2xl border border-violet-200 bg-white p-5 shadow-2xl dark:border-violet-900 dark:bg-slate-900"><div className="flex items-start justify-between gap-3"><div><h2 id="dashboard-staff-code-title" className="text-base font-bold">{isEn ? (issuedCode.purpose === 'initial-setup' ? 'Staff password setup code' : 'Staff password recovery code') : (issuedCode.purpose === 'initial-setup' ? 'رمز إعداد كلمة مرور الموظف' : 'رمز استعادة كلمة مرور الموظف')}</h2><p className="mt-1 text-xs text-slate-600 dark:text-slate-300" dir="ltr">{issuedCode.email}</p><p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{isEn ? 'Give this code to the employee manually. It is shown only now and expires at ' : 'أرسل هذا الرمز للموظف يدويًا. يظهر الآن فقط وينتهي في '}{new Date(issuedCode.expiresAt).toLocaleString()}</p></div><button type="button" aria-label={isEn ? 'Close code' : 'إغلاق الرمز'} onClick={() => setIssuedCode(null)} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><X className="h-4 w-4" /></button></div><div dir="ltr" className="select-all break-all rounded-xl border border-slate-200 bg-slate-50 p-3 text-center font-mono text-sm font-bold dark:border-slate-700 dark:bg-slate-950" data-testid="dashboard-staff-password-code-value">{issuedCode.code}</div><p className="text-[11px] text-amber-700 dark:text-amber-300">{isEn ? 'The code is used once, expires after 10 minutes, and generating another code invalidates this one. No email is sent automatically.' : 'الكود يتم استخدامه لمرة واحدة، وينتهي بعد 10 دقائق، وإصدار رمز جديد يلغي السابق. لا يُرسل بريد تلقائي.'}</p><div className="flex justify-end gap-2"><button type="button" onClick={() => void navigator.clipboard.writeText(issuedCode.code)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-violet-700 px-3 text-xs font-bold text-white"><Copy className="h-3.5 w-3.5" />{isEn ? 'Copy code' : 'نسخ الرمز'}</button><button type="button" onClick={() => setIssuedCode(null)} className="min-h-9 rounded-lg border border-slate-300 px-3 text-xs font-bold dark:border-slate-600">{isEn ? 'Done' : 'تم'}</button></div></div></div>}
  </div>;
};
