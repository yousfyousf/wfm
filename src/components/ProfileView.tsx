import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  CloudDownload,
  Loader2,
  Phone,
  ShieldCheck,
  Trash2,
  User,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { OperatorProfile, validateOperatorProfile } from '../utils/operatorProfile';
import {
  compressImageFileToDataUrl,
  fetchOwnSocialProfile,
  loadCachedOwnProfile,
  saveOwnSocialProfile,
} from '../utils/socialClient';
import {
  ackPendingDualDeletes,
  restoreUserWorkspaceFromDashboard,
  WorkspaceRestoreResult,
} from '../utils/telemetrySync';
import { useLanguage } from '../utils/i18n';
import { toUserFacingError } from '../utils/userFacingError';
import { toProviderFacingError } from '../utils/providerError';

interface ProfileViewProps {
  operatorProfile: OperatorProfile;
  reportsCount: number;
  onUpdateProfile: (next: OperatorProfile) => void;
  onWorkspaceRestored?: (
    result: WorkspaceRestoreResult
  ) => { addedCount: number; totalCount: number };
}

const MAX_BIO_LENGTH = 300;

function getInitials(name: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '؟';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  operatorProfile,
  reportsCount,
  onUpdateProfile,
  onWorkspaceRestored,
}) => {
  const { language, isRtl } = useLanguage();
  const isEn = language === 'en';
  const fileInputRef = useRef<HTMLInputElement>(null);

  const cached = loadCachedOwnProfile();
  const [name, setName] = useState(operatorProfile.name || cached?.operatorName || '');
  const [phone, setPhone] = useState(operatorProfile.phone || cached?.operatorPhone || '');
  const [bio, setBio] = useState(cached?.bio || '');
  const [avatarDataUrl, setAvatarDataUrl] = useState<string | undefined>(cached?.avatarDataUrl);
  const [removeAvatarFlag, setRemoveAvatarFlag] = useState(false);

  const [isLoadingRemote, setIsLoadingRemote] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isCompressing, setIsCompressing] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreFeedback, setRestoreFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    setIsLoadingRemote(true);
    void fetchOwnSocialProfile()
      .then((res) => {
        if (!active) return;
        if (res.ok && res.profile) {
          if (res.profile.operatorName) setName(res.profile.operatorName);
          if (res.profile.operatorPhone) setPhone(res.profile.operatorPhone);
          if (typeof res.profile.bio === 'string') setBio(res.profile.bio.slice(0, MAX_BIO_LENGTH));
          if (res.profile.avatarDataUrl) {
            setAvatarDataUrl(res.profile.avatarDataUrl);
            setRemoveAvatarFlag(false);
          }
        }
      })
      .finally(() => {
        if (active) setIsLoadingRemote(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSelectAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsCompressing(true);
    setStatusFeedback(null);
    try {
      const compressed = await compressImageFileToDataUrl(file, {
        maxSide: 384,
        maxDataUrlLength: 95_000,
        quality: 0.8,
      });
      setAvatarDataUrl(compressed);
      setRemoveAvatarFlag(false);
    } catch (err) {
      setStatusFeedback({
        type: 'error',
        text: toProviderFacingError(err, isEn ? 'Could not compress image.' : 'تعذر ضغط الصورة.', isEn),
      });
    } finally {
      setIsCompressing(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusFeedback(null);

    const check = validateOperatorProfile({ name, phone });
    if (!check.isValid) {
      setStatusFeedback({
        type: 'error',
        text: toUserFacingError(check.error, isEn ? 'Enter a valid name and phone number.' : 'يرجى إدخال اسم ورقم هاتف صحيحين.', isEn),
      });
      return;
    }

    setIsSaving(true);
    try {
      const cleanName = name.trim();
      const cleanPhone = phone.trim();
      const cleanBio = bio.trim().slice(0, MAX_BIO_LENGTH);

      onUpdateProfile({
        ...operatorProfile,
        name: cleanName,
        phone: cleanPhone,
        hasCompletedOnboarding: true,
      });

      const res = await saveOwnSocialProfile({
        operatorName: cleanName,
        operatorPhone: cleanPhone,
        bio: cleanBio,
        ...(removeAvatarFlag ? { removeAvatar: true } : avatarDataUrl ? { avatarDataUrl } : {}),
      });

      if (res.ok) {
        setStatusFeedback({
          type: 'success',
          text: isEn
            ? 'Profile, photo & bio saved to your account cleanly.'
            : 'تم حفظ الملف الشخصي والصورة والنبذة في حسابك بنجاح.',
        });
      } else {
        setStatusFeedback({
          type: 'error',
          text: toUserFacingError(
            res.error,
            isEn
              ? 'Saved locally; could not sync with server right now.'
              : 'تم الحفظ محلياً؛ تعذر التحديث على الخادم الآن.',
            isEn
          ),
        });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleRestoreWorkspace = async () => {
    setRestoreFeedback(null);
    const check = validateOperatorProfile({ name, phone });
    if (!check.isValid) {
      setRestoreFeedback({
        type: 'error',
        text: toUserFacingError(check.error, isEn ? 'Enter your registered name and phone number first.' : 'يرجى إدخال الاسم ورقم الهاتف المسجلين أولاً.', isEn),
      });
      return;
    }

    setIsRestoring(true);
    try {
      const result = await restoreUserWorkspaceFromDashboard({
        operatorName: name.trim(),
        operatorPhone: phone.trim(),
      });

      if (!result.ok || !result.matched) {
        setRestoreFeedback({
          type: 'error',
          text: toUserFacingError(
            result.error,
            isEn
              ? 'No matching workspace found in Dashboard for this name and phone.'
              : 'لم يتم العثور على بيانات مطابقة لهذا الاسم ورقم التليفون في الداش بورد.',
            isEn
          ),
        });
        return;
      }

      const mergeSummary = onWorkspaceRestored
        ? onWorkspaceRestored(result)
        : { addedCount: result.reports.length, totalCount: result.reports.length };

      if (result.pendingDualDeleteIds.length > 0) {
        void ackPendingDualDeletes(result.pendingDualDeleteIds);
      }

      onUpdateProfile({
        ...operatorProfile,
        name: name.trim(),
        phone: phone.trim(),
        hasCompletedOnboarding: true,
      });

      setRestoreFeedback({
        type: 'success',
        text: isEn
          ? `Restored ${mergeSummary.addedCount} new record(s) from Dashboard (Total workspace: ${mergeSummary.totalCount}).`
          : `تم استرجاع ${mergeSummary.addedCount} سجل/سجلات جديدة من الداش بورد بأمان (الإجمالي الحالي: ${mergeSummary.totalCount}).`,
      });
    } finally {
      setIsRestoring(false);
    }
  };

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="max-w-4xl mx-auto space-y-5">
      {/* Main Profile Card */}
      <div className="glass-surface rounded-3xl p-5 sm:p-7 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200/70 dark:border-slate-700/70 pb-5">
          <div className="flex items-center gap-4">
            <div className="relative group shrink-0">
              {avatarDataUrl ? (
                <img
                  src={avatarDataUrl}
                  alt={name || (isEn ? 'Profile photo' : 'الصورة الشخصية')}
                  className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl object-cover border-2 border-white/60 dark:border-slate-700 shadow-lg"
                />
              ) : (
                <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl accent-btn text-white flex items-center justify-center text-2xl font-bold shadow-lg border-2 border-white/40">
                  {getInitials(name)}
                </div>
              )}

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isCompressing}
                title={isEn ? 'Upload compressed photo' : 'رفع صورة بروفايل (تُضغط تلقائياً)'}
                aria-label={isEn ? 'Upload profile picture' : 'رفع صورة البروفايل'}
                className={`absolute -bottom-2 ${
                  isRtl ? '-left-2' : '-right-2'
                } w-8 h-8 rounded-xl bg-slate-900 dark:bg-slate-800 text-white border border-white/30 flex items-center justify-center shadow-md hover:scale-105 transition-transform`}
              >
                {isCompressing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Camera className="w-4 h-4" />
                )}
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleSelectAvatar}
                className="hidden"
              />
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white truncate">
                  {name.trim() || (isEn ? 'Operator Profile' : 'الملف الشخصي للمشغل')}
                </h2>
                {isLoadingRemote && (
                  <RefreshCw className="w-3.5 h-3.5 text-slate-400 animate-spin" />
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono-num">
                <bdi dir="ltr">{phone || '—'} · {reportsCount}</bdi> {isEn ? 'local records' : 'سجل محلي'}
              </p>
              {avatarDataUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setAvatarDataUrl(undefined);
                    setRemoveAvatarFlag(true);
                  }}
                  className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>{isEn ? 'Remove photo' : 'إزالة الصورة'}</span>
                </button>
              )}
            </div>
          </div>

          <div className="text-[11px] px-3 py-2 rounded-xl glass-subtle text-slate-600 dark:text-slate-300 flex items-center gap-2 max-w-xs">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>
              {isEn
                ? 'Your photo & bio stay tied solely to your account and are excluded from system templates.'
                : 'صورتك ونبذتك مرتبطة بحسابك فقط ولا تدخل ضمن قوالب النظام المشتركة.'}
            </span>
          </div>
        </div>

        <form onSubmit={handleSaveProfile} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                {isEn ? 'Operator Name *' : 'الاسم الكامل *'}
              </label>
              <div className="relative">
                <User
                  className={`w-4 h-4 text-slate-400 absolute ${
                    isRtl ? 'right-3' : 'left-3'
                  } top-1/2 -translate-y-1/2 pointer-events-none`}
                />
                <input
                  type="text"
                  value={name}
                  dir="auto"
                  onChange={(e) => setName(e.target.value)}
                  placeholder={isEn ? 'Enter your name' : 'اكتب اسمك الكامل'}
                  className={`w-full min-h-[42px] rounded-xl border border-slate-300/80 dark:border-slate-700 bg-white/80 dark:bg-slate-900/70 ${
                    isRtl ? 'pr-9 pl-3' : 'pl-9 pr-3'
                  } py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500`}
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                {isEn ? 'Phone Number *' : 'رقم التليفون *'}
              </label>
              <div className="relative">
                <Phone
                  className={`w-4 h-4 text-slate-400 absolute ${
                    isRtl ? 'right-3' : 'left-3'
                  } top-1/2 -translate-y-1/2 pointer-events-none`}
                />
                <input
                  type="tel"
                  dir="ltr"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="05xxxxxxxx"
                  className="w-full min-h-[42px] rounded-xl border border-slate-300/80 dark:border-slate-700 bg-white/80 dark:bg-slate-900/70 pr-9 pl-9 py-2 text-xs font-mono-num text-left text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  required
                />
              </div>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {isEn ? 'Short Bio' : 'نبذة مختصرة'}
              </label>
              <span
                className={`text-[11px] font-mono-num transition-colors ${
                  bio.length >= 260
                    ? 'text-amber-600 dark:text-amber-400 font-bold'
                    : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {bio.length} / {MAX_BIO_LENGTH}
              </span>
            </div>
            <textarea
              rows={3}
              maxLength={MAX_BIO_LENGTH}
              value={bio}
              dir="auto"
              onChange={(e) => setBio(e.target.value.slice(0, MAX_BIO_LENGTH))}
              placeholder={
                isEn
                  ? 'Write your role, region, or brief note for teammates...'
                  : 'اكتب تخصصك أو منطقة عملك أو نبذة مختصرة عنك...'
              }
              className="w-full rounded-xl border border-slate-300/80 dark:border-slate-700 bg-white/80 dark:bg-slate-900/70 p-3 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500 resize-none"
            />
          </div>

          {statusFeedback && (
            <div
              role="status"
              className={`rounded-xl px-3.5 py-2.5 text-xs font-semibold flex items-center gap-2 ${
                statusFeedback.type === 'success'
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                  : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30'
              }`}
            >
              {statusFeedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span className="min-w-0 break-words [overflow-wrap:anywhere]">{statusFeedback.text}</span>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isSaving || isCompressing}
              className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 rounded-xl accent-btn text-white text-xs font-bold shadow-sm disabled:opacity-50"
            >
              {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              <span>{isEn ? 'Save Profile Changes' : 'حفظ بيانات الملف الشخصي'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Secure Identity Restore from Dashboard */}
      <div className="glass-surface rounded-3xl p-5 sm:p-6 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl accent-pill border flex items-center justify-center shrink-0">
              <CloudDownload className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {isEn
                  ? 'Restore My Synced Data from Dashboard'
                  : 'استرجاع بياناتي المحفوظة من الداش بورد'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                {isEn
                  ? 'Matches your registered Name & Phone Number strictly to merge back previously synced records without overwriting local items.'
                  : 'يطابق اسمك ورقم تليفونك بدقة لإعادة سجلاتك المزامنة دون مسح أي سجل محلي حالي، مع احترام صلاحيات الداش بورد.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleRestoreWorkspace}
            disabled={isRestoring}
            className="min-h-[42px] shrink-0 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-slate-300/80 dark:border-slate-700 glass-subtle text-xs font-bold text-slate-800 dark:text-slate-100 hover:brightness-95 transition-all disabled:opacity-50"
          >
            {isRestoring ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <CloudDownload className="w-4 h-4" />
            )}
            <span>{isEn ? 'Restore Now' : 'استرجاع بياناتي الآن'}</span>
          </button>
        </div>

        {restoreFeedback && (
          <div
            role="status"
            className={`rounded-xl px-3.5 py-2.5 text-xs font-semibold flex items-center gap-2 ${
              restoreFeedback.type === 'success'
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30'
            }`}
          >
            {restoreFeedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span className="min-w-0 break-words [overflow-wrap:anywhere]">{restoreFeedback.text}</span>
          </div>
        )}
      </div>
    </div>
  );
};
