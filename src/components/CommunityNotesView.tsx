import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  Cloud,
  Copy,
  Eye,
  Filter,
  List,
  Pin,
  Plus,
  Search,
  Sparkles,
  Square,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import { useLanguage } from '../utils/i18n';
import { getDashboardClockNow } from '../utils/dashboardClock';
import {
  addChecklistItemToNote,
  appendBulletToContent,
  countMatchesInNote,
  createEmptyNote,
  fetchCloudNotes,
  hasNotesPendingSync,
  hydrateNotesFromIdb,
  loadLocalNotes,
  markNotesDeleted,
  mergeCloudAndLocalNotes,
  saveCloudNotes,
  saveLocalNotes,
  sortAndFilterNotes,
  splitTextWithMatches,
  toggleChecklistItemInNote,
  type NoteThemeColor,
  type SamsungNoteItem,
} from '../utils/notesStorage';
import { subscribeOutboxStatus } from '../utils/outboxQueue';

const NOTE_COLOR_META: Record<
  NoteThemeColor,
  { strip: string; bg: string; border: string; swatch: string; labelAr: string; labelEn: string }
> = {
  amber: {
    strip: 'bg-amber-400',
    bg: 'bg-amber-50/75 dark:bg-amber-950/20',
    border: 'border-amber-200/90 dark:border-amber-800/50',
    swatch: 'bg-amber-400',
    labelAr: 'ذهبي',
    labelEn: 'Amber',
  },
  sky: {
    strip: 'bg-sky-500',
    bg: 'bg-sky-50/75 dark:bg-sky-950/20',
    border: 'border-sky-200/90 dark:border-sky-800/50',
    swatch: 'bg-sky-500',
    labelAr: 'أزرق',
    labelEn: 'Sky',
  },
  emerald: {
    strip: 'bg-emerald-500',
    bg: 'bg-emerald-50/75 dark:bg-emerald-950/20',
    border: 'border-emerald-200/90 dark:border-emerald-800/50',
    swatch: 'bg-emerald-500',
    labelAr: 'أخضر',
    labelEn: 'Emerald',
  },
  violet: {
    strip: 'bg-violet-500',
    bg: 'bg-violet-50/75 dark:bg-violet-950/20',
    border: 'border-violet-200/90 dark:border-violet-800/50',
    swatch: 'bg-violet-500',
    labelAr: 'بنفسجي',
    labelEn: 'Violet',
  },
  rose: {
    strip: 'bg-rose-500',
    bg: 'bg-rose-50/75 dark:bg-rose-950/20',
    border: 'border-rose-200/90 dark:border-rose-800/50',
    swatch: 'bg-rose-500',
    labelAr: 'وردي',
    labelEn: 'Rose',
  },
  slate: {
    strip: 'bg-slate-400',
    bg: 'bg-slate-50/80 dark:bg-slate-800/40',
    border: 'border-slate-200 dark:border-slate-700',
    swatch: 'bg-slate-400',
    labelAr: 'رمادي',
    labelEn: 'Slate',
  },
};

export const HighlightedText: React.FC<{
  text: string;
  query: string;
  className?: string;
  highlightClassName?: string;
}> = ({
  text,
  query,
  className = '',
  highlightClassName = 'bg-amber-300 dark:bg-amber-400 text-slate-950 font-black px-1 py-0.5 rounded shadow-2xs',
}) => {
  const chunks = useMemo(() => splitTextWithMatches(text, query), [text, query]);

  if (!query.trim()) {
    return <span dir="auto" className={className}>{text}</span>;
  }

  return (
    <span dir="auto" className={className}>
      {chunks.map((chunk, idx) =>
        chunk.match ? (
          <mark
            key={idx}
            data-testid="notes-search-highlight"
            className={highlightClassName}
          >
            {chunk.text}
          </mark>
        ) : (
          <React.Fragment key={idx}>{chunk.text}</React.Fragment>
        )
      )}
    </span>
  );
};

export const CommunityNotesView: React.FC = () => {
  const { language, isRtl } = useLanguage();
  const [notes, setNotes] = useState<SamsungNoteItem[]>(() => {
    const local = loadLocalNotes();
    if (local.length > 0) return local;
    const starter = createEmptyNote('amber');
    saveLocalNotes([starter]);
    return [starter];
  });
  const [activeNoteId, setActiveNoteId] = useState<string>(() => {
    const local = loadLocalNotes();
    return local[0]?.id || '';
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'pinned' | 'tasks'>('all');
  const [showHighlightPreview, setShowHighlightPreview] = useState(false);
  const [newTaskText, setNewTaskText] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'offline'>(() =>
    typeof navigator !== 'undefined' && navigator.onLine === false
      ? 'offline'
      : hasNotesPendingSync()
      ? 'offline'
      : 'saved'
  );

  const cloudTimerRef = useRef<number | null>(null);
  const latestNotesRef = useRef(notes);
  latestNotesRef.current = notes;
  const prevPendingRef = useRef<boolean>(hasNotesPendingSync());

  useEffect(() => {
    if (!activeNoteId && notes.length > 0) {
      setActiveNoteId(notes[0].id);
    }
  }, [activeNoteId, notes]);

  useEffect(() => {
    let cancelled = false;
    void hydrateNotesFromIdb().then((idbNotes) => {
      if (!cancelled && idbNotes.length > 0) {
        setNotes((prev) => mergeCloudAndLocalNotes(prev, idbNotes));
      }
    });
    void fetchCloudNotes().then((res) => {
      if (cancelled || !res.ok) return;
      if (res.notes.length === 0 && res.deletedNoteIds.length === 0) return;
      setNotes((prev) => {
        const merged = mergeCloudAndLocalNotes(prev, res.notes, res.deletedNoteIds);
        saveLocalNotes(merged);
        return merged;
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const persistNotes = (nextNotes: SamsungNoteItem[]) => {
    saveLocalNotes(nextNotes);
    setSaveState('saving');
    if (cloudTimerRef.current) {
      window.clearTimeout(cloudTimerRef.current);
    }
    cloudTimerRef.current = window.setTimeout(() => {
      void saveCloudNotes(latestNotesRef.current)
        .then((ok) => {
          setSaveState(ok ? 'saved' : 'offline');
        })
        .catch(() => {
          setSaveState('offline');
        });
    }, 650);
  };

  useEffect(() => {
    const unsubOutbox = subscribeOutboxStatus((snap) => {
      if (!snap.isOnline) {
        setSaveState('offline');
      } else if (snap.counts.notesPending > 0 && snap.isSyncing) {
        setSaveState('saving');
      } else if (prevPendingRef.current && snap.counts.notesPending === 0 && snap.isOnline) {
        setSaveState('saved');
      }
      prevPendingRef.current = snap.counts.notesPending > 0;
    });
    const handleNotesRestored = () => {
      const next = loadLocalNotes();
      if (next.length > 0) {
        setNotes(next);
      }
    };
    window.addEventListener('balaghat:notes-restored', handleNotesRestored);
    return () => {
      unsubOutbox();
      window.removeEventListener('balaghat:notes-restored', handleNotesRestored);
      if (cloudTimerRef.current) window.clearTimeout(cloudTimerRef.current);
    };
  }, []);

  const filteredNotes = useMemo(() => {
    let list = sortAndFilterNotes(notes, searchQuery);
    if (filterType === 'pinned') {
      list = list.filter((n) => n.pinned);
    } else if (filterType === 'tasks') {
      list = list.filter((n) => n.checklist.length > 0);
    }
    return list;
  }, [notes, searchQuery, filterType]);

  const activeNote = useMemo(() => {
    if (filteredNotes.length === 0) return null;
    const matchInFiltered = filteredNotes.find((n) => n.id === activeNoteId);
    if (matchInFiltered) return matchInFiltered;
    return filteredNotes[0];
  }, [filteredNotes, activeNoteId]);

  const activeNoteMatches = useMemo(() => {
    if (!activeNote || !searchQuery.trim()) {
      return { total: 0, titleMatches: 0, contentMatches: 0, checklistMatches: 0 };
    }
    return countMatchesInNote(activeNote, searchQuery);
  }, [activeNote, searchQuery]);

  const handleCreateNote = () => {
    const created = createEmptyNote('amber');
    const next = [created, ...notes];
    setNotes(next);
    setActiveNoteId(created.id);
    setConfirmDeleteId(null);
    persistNotes(next);
  };

  const handleUpdateNote = (
    noteId: string,
    updater: (current: SamsungNoteItem) => SamsungNoteItem
  ) => {
    const next = notes.map((n) => (n.id === noteId ? updater(n) : n));
    setNotes(next);
    persistNotes(next);
  };

  const handleDuplicateNote = (source: SamsungNoteItem) => {
    const now = getDashboardClockNow().toISOString();
    const copy: SamsungNoteItem = {
      ...source,
      id: `note_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      title: source.title
        ? `${source.title} (${language === 'en' ? 'Copy' : 'نسخة'})`
        : language === 'en'
        ? 'Note copy'
        : 'نسخة ملاحظة',
      pinned: false,
      checklist: source.checklist.map((c) => ({
        ...c,
        id: `chk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      })),
      createdAt: now,
      updatedAt: now,
    };
    const next = [copy, ...notes];
    setNotes(next);
    setActiveNoteId(copy.id);
    persistNotes(next);
  };

  const handleDeleteNote = (noteId: string) => {
    markNotesDeleted([noteId]);
    const remaining = notes.filter((n) => n.id !== noteId);
    const next = remaining.length > 0 ? remaining : [createEmptyNote('amber')];
    setNotes(next);
    setActiveNoteId(next[0].id);
    setConfirmDeleteId(null);
    persistNotes(next);
  };

  const handleAddChecklistItem = () => {
    if (!activeNote || !newTaskText.trim()) return;
    handleUpdateNote(activeNote.id, (cur) => addChecklistItemToNote(cur, newTaskText));
    setNewTaskText('');
  };

  const activeTheme = activeNote ? NOTE_COLOR_META[activeNote.color] : NOTE_COLOR_META.amber;

  return (
    <section
      dir={isRtl ? 'rtl' : 'ltr'}
      data-testid="community-notes-view"
      className="rounded-2xl glass-surface p-4 sm:p-5 space-y-4"
    >
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/70 dark:border-slate-700/70 pb-3">
        <div className="flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-300 inline-flex items-center justify-center shrink-0">
            <StickyNote className="w-5 h-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
              {language === 'en' ? 'Notes Workspace' : 'الملاحظات السريعة'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {language === 'en'
                ? 'Samsung Notes-style checklists, bullet points & instant auto-save'
                : 'مساحة ملاحظات بنظام Samsung Notes — قوائم مهام، نقاط، وحفظ تلقائي فوري'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span
            data-testid="notes-autosave-indicator"
            className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300"
          >
            <Cloud className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            {saveState === 'saving'
              ? language === 'en'
                ? 'Syncing...'
                : 'جاري المزامنة...'
              : saveState === 'offline'
              ? language === 'en'
                ? 'Saved locally'
                : 'محفوظ محلياً'
              : language === 'en'
              ? 'Synced'
              : 'متزامن'}
          </span>

          <button
            type="button"
            data-testid="notes-create-btn"
            onClick={handleCreateNote}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white px-3.5 py-2 text-xs font-bold shadow-xs transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{language === 'en' ? 'New Note' : 'ملاحظة جديدة'}</span>
          </button>
        </div>
      </div>

      {/* Prominent Smart Search Bar at the Top of Notes View */}
      <div
        data-testid="notes-top-search-bar"
        className="rounded-2xl bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-slate-500/5 dark:from-amber-950/30 dark:via-slate-900/40 dark:to-slate-900/20 border border-amber-300/60 dark:border-amber-700/50 p-2.5 sm:p-3 shadow-xs space-y-2.5"
      >
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px]">
            <Search
              className={`w-4 h-4 text-amber-500 dark:text-amber-400 absolute top-1/2 -translate-y-1/2 ${
                isRtl ? 'right-3' : 'left-3'
              }`}
              aria-hidden="true"
            />
            <input
              type="text"
              data-testid="notes-top-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              dir="auto"
              placeholder={
                language === 'en'
                  ? 'Smart search: filter by title, content or task keywords in real-time...'
                  : 'بحث ذكي: فلترة فورية للملاحظات بالكلمات في العنوان والمحتوى والمهام...'
              }
              className={`w-full rounded-xl border border-amber-200/90 dark:border-amber-800/60 bg-white/95 dark:bg-slate-900/90 py-2 sm:py-2.5 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-400 shadow-2xs ${
                isRtl ? 'pr-9.5 pl-8.5' : 'pl-9.5 pr-8.5'
              }`}
            />
            {searchQuery && (
              <button
                type="button"
                data-testid="notes-clear-search-btn"
                onClick={() => setSearchQuery('')}
                aria-label={language === 'en' ? 'Clear search' : 'مسح البحث'}
                className={`absolute top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer p-1 ${
                  isRtl ? 'left-2.5' : 'right-2.5'
                }`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Quick Filter Pills */}
          <div className="flex items-center gap-1.5 shrink-0" role="group" aria-label={language === 'en' ? 'Notes filter' : 'تصفية الملاحظات'}>
            <button
              type="button"
              data-testid="notes-filter-all-btn"
              onClick={() => setFilterType('all')}
              className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-bold transition-colors cursor-pointer border ${
                filterType === 'all'
                  ? 'bg-amber-500 text-white border-amber-500 shadow-2xs'
                  : 'bg-white/80 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-white'
              }`}
            >
              <span>{language === 'en' ? 'All' : 'الكل'}</span>
              <span className="font-mono-num text-[10px] opacity-80">({notes.length})</span>
            </button>

            <button
              type="button"
              data-testid="notes-filter-pinned-btn"
              onClick={() => setFilterType('pinned')}
              className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-bold transition-colors cursor-pointer border ${
                filterType === 'pinned'
                  ? 'bg-amber-500 text-white border-amber-500 shadow-2xs'
                  : 'bg-white/80 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-white'
              }`}
            >
              <Pin className="w-3 h-3" />
              <span>{language === 'en' ? 'Pinned' : 'المثبتة'}</span>
              <span className="font-mono-num text-[10px] opacity-80">
                ({notes.filter((n) => n.pinned).length})
              </span>
            </button>

            <button
              type="button"
              data-testid="notes-filter-tasks-btn"
              onClick={() => setFilterType('tasks')}
              className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-bold transition-colors cursor-pointer border ${
                filterType === 'tasks'
                  ? 'bg-amber-500 text-white border-amber-500 shadow-2xs'
                  : 'bg-white/80 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-white'
              }`}
            >
              <CheckSquare className="w-3 h-3" />
              <span>{language === 'en' ? 'Tasks' : 'المهام'}</span>
              <span className="font-mono-num text-[10px] opacity-80">
                ({notes.filter((n) => n.checklist.length > 0).length})
              </span>
            </button>
          </div>
        </div>

        {/* Real-time search status bar */}
        {searchQuery.trim() && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-amber-200/60 dark:border-amber-800/50 text-xs">
            <div className="flex items-center gap-2">
              <span
                data-testid="notes-search-results-badge"
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700/60"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>
                  {language === 'en'
                    ? `Found ${filteredNotes.length} matching of ${notes.length} notes`
                    : `تم العثور على ${filteredNotes.length} من أصل ${notes.length} ملاحظة مطابقة`}
                </span>
              </span>

              {activeNote && activeNoteMatches.total > 0 && (
                <span
                  data-testid="notes-active-matches-badge"
                  className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-semibold bg-emerald-100 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-700/60"
                >
                  <span className="font-mono-num font-extrabold">{activeNoteMatches.total}</span>
                  <span>
                    {language === 'en' ? 'matches highlighted in open note' : 'مطابقة مميزة بالملاحظة المفتوحة'}
                  </span>
                </span>
              )}
            </div>

            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {language === 'en'
                ? 'Matches are visually highlighted in amber across title and content'
                : 'يتم إبراز النصوص المطابقة باللون الأصفر المميز في العنوان والمحتوى'}
            </span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[310px_1fr] gap-4 items-start">
        {/* Notes List Sidebar */}
        <div className="space-y-2.5">
          <div className="relative">
            <Search
              className={`w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 ${
                isRtl ? 'right-3' : 'left-3'
              }`}
              aria-hidden="true"
            />
            <input
              type="text"
              data-testid="notes-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              dir="auto"
              placeholder={language === 'en' ? 'Quick filter notes...' : 'تصفية سريعة للملاحظات...'}
              className={`w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-slate-900/70 py-2 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400 ${
                isRtl ? 'pr-9 pl-8' : 'pl-9 pr-8'
              }`}
            />
            {searchQuery && (
              <button
                type="button"
                aria-label={language === 'en' ? 'Clear search' : 'مسح البحث'}
                onClick={() => setSearchQuery('')}
                className={`absolute top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 ${
                  isRtl ? 'left-2.5' : 'right-2.5'
                }`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div
            data-testid="notes-sidebar-list"
            className="space-y-2 max-h-[540px] overflow-y-auto pr-0.5"
          >
            {filteredNotes.length === 0 ? (
              <div
                data-testid="notes-empty-search-state"
                className="rounded-xl border border-dashed border-amber-300 dark:border-amber-700 p-4 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2"
              >
                <p>
                  {language === 'en'
                    ? `No matching notes found for "${searchQuery}".`
                    : `لا توجد ملاحظات مطابقة للبحث عن "${searchQuery}".`}
                </p>
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="inline-flex items-center gap-1 text-xs font-bold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                  >
                    <span>{language === 'en' ? 'Reset search' : 'إعادة ضبط البحث'}</span>
                  </button>
                )}
              </div>
            ) : (
              filteredNotes.map((note) => {
                const meta = NOTE_COLOR_META[note.color];
                const isSelected = activeNote?.id === note.id;
                const doneCount = note.checklist.filter((c) => c.checked).length;
                const matchingChecklists = searchQuery.trim()
                  ? note.checklist.filter((c) =>
                      c.text.toLowerCase().includes(searchQuery.trim().toLowerCase())
                    )
                  : [];
                return (
                  <button
                    key={note.id}
                    type="button"
                    data-testid={`note-list-item-${note.id}`}
                    onClick={() => {
                      setActiveNoteId(note.id);
                      setConfirmDeleteId(null);
                    }}
                    className={`w-full text-start rounded-xl border transition-all overflow-hidden flex cursor-pointer ${
                      isSelected
                        ? `${meta.bg} ${meta.border} ring-2 ring-amber-400/70 shadow-xs`
                        : 'bg-white/75 dark:bg-slate-900/55 border-slate-200/80 dark:border-slate-700/70 hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    <span className={`w-1.5 shrink-0 ${meta.strip}`} />
                    <div className="p-3 flex-1 min-w-0 space-y-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span dir="auto" className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {note.title.trim() ? (
                            <HighlightedText text={note.title} query={searchQuery} />
                          ) : (
                            <span className="italic text-slate-400">
                              {language === 'en' ? 'Untitled Note' : 'ملاحظة بدون عنوان'}
                            </span>
                          )}
                        </span>
                        {note.pinned && (
                          <Pin className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />
                        )}
                      </div>

                      <div className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2">
                        {note.content.trim() ? (
                          <HighlightedText text={note.content} query={searchQuery} />
                        ) : note.checklist.length > 0 ? (
                          `${doneCount}/${note.checklist.length} ${
                            language === 'en' ? 'tasks done' : 'مهام منجزة'
                          }`
                        ) : (
                          <span className="italic text-slate-400">
                            {language === 'en'
                              ? 'Empty note — tap to write'
                              : 'ملاحظة فارغة — اضغط للكتابة'}
                          </span>
                        )}
                      </div>

                      {/* Matching Checklist Snippet Badge */}
                      {matchingChecklists.length > 0 && searchQuery.trim() && (
                        <div className="text-[10px] bg-amber-100/80 dark:bg-amber-950/40 border border-amber-200/60 dark:border-amber-800/40 rounded px-1.5 py-0.5 text-amber-900 dark:text-amber-200 line-clamp-1">
                          <span className="font-bold">✓ </span>
                          <HighlightedText text={matchingChecklists[0].text} query={searchQuery} />
                        </div>
                      )}

                      <div className="flex items-center justify-between text-[10px] text-slate-400 dark:text-slate-500 pt-0.5">
                        <span className="font-mono-num">
                          {new Date(note.updatedAt).toLocaleDateString(
                            language === 'en' ? 'en-GB' : 'ar-EG'
                          )}
                        </span>
                        {note.checklist.length > 0 && (
                          <span className="font-mono-num font-semibold text-emerald-600 dark:text-emerald-400">
                            ✓ {doneCount}/{note.checklist.length}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Active Note Editor Canvas */}
        {activeNote ? (
          <div
            data-testid="notes-editor-panel"
            className={`rounded-2xl border ${activeTheme.border} ${activeTheme.bg} p-4 sm:p-5 space-y-4 transition-colors`}
          >
            {/* Editor Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200/70 dark:border-slate-700/60">
              <div className="flex items-center gap-1.5" role="group" aria-label={language === 'en' ? 'Note colors' : 'ألوان الملاحظة'}>
                {(Object.keys(NOTE_COLOR_META) as NoteThemeColor[]).map((colorKey) => {
                  const meta = NOTE_COLOR_META[colorKey];
                  const active = activeNote.color === colorKey;
                  return (
                    <button
                      key={colorKey}
                      type="button"
                      title={language === 'en' ? meta.labelEn : meta.labelAr}
                      onClick={() =>
                        handleUpdateNote(activeNote.id, (cur) => ({
                          ...cur,
                          color: colorKey,
                          updatedAt: getDashboardClockNow().toISOString(),
                        }))
                      }
                      className={`w-6 h-6 rounded-full ${meta.swatch} cursor-pointer transition-transform ${
                        active ? 'ring-2 ring-offset-2 ring-slate-800 dark:ring-white scale-110' : 'opacity-75 hover:opacity-100'
                      }`}
                    />
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="note-pin-btn"
                  onClick={() =>
                    handleUpdateNote(activeNote.id, (cur) => ({
                      ...cur,
                      pinned: !cur.pinned,
                      updatedAt: getDashboardClockNow().toISOString(),
                    }))
                  }
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold border cursor-pointer transition-colors ${
                    activeNote.pinned
                      ? 'bg-amber-500 text-white border-amber-500'
                      : 'bg-white/80 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <Pin className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {activeNote.pinned
                      ? language === 'en'
                        ? 'Pinned'
                        : 'مثبتة'
                      : language === 'en'
                      ? 'Pin'
                      : 'تثبيت'}
                  </span>
                </button>

                <button
                  type="button"
                  data-testid="note-insert-bullet-btn"
                  onClick={() =>
                    handleUpdateNote(activeNote.id, (cur) => ({
                      ...cur,
                      content: appendBulletToContent(cur.content),
                      updatedAt: getDashboardClockNow().toISOString(),
                    }))
                  }
                  className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold border bg-white/80 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-white cursor-pointer"
                >
                  <List className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{language === 'en' ? 'Bullet' : 'نقطة'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleDuplicateNote(activeNote)}
                  title={language === 'en' ? 'Duplicate note' : 'تكرار الملاحظة'}
                  className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold border bg-white/80 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-white cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{language === 'en' ? 'Copy' : 'نسخ'}</span>
                </button>

                {confirmDeleteId === activeNote.id ? (
                  <button
                    type="button"
                    data-testid="note-confirm-delete-btn"
                    onClick={() => handleDeleteNote(activeNote.id)}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold bg-rose-600 text-white hover:bg-rose-700 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{language === 'en' ? 'Confirm Delete' : 'تأكيد الحذف'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid="note-delete-btn"
                    onClick={() => setConfirmDeleteId(activeNote.id)}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 hover:bg-rose-100 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{language === 'en' ? 'Delete' : 'حذف'}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Smart Search Match Banner inside Active Note */}
            {searchQuery.trim() && (
              <div
                data-testid="notes-editor-match-banner"
                className="rounded-xl bg-amber-100/90 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700/60 p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                  <span className="font-bold text-amber-900 dark:text-amber-100">
                    {language === 'en' ? 'Highlighted Search Matches:' : 'النصوص المطابقة المميزة:'}
                  </span>
                  <span className="font-mono-num font-extrabold text-amber-800 dark:text-amber-200">
                    {activeNoteMatches.total} {language === 'en' ? 'found' : 'تطابق'}
                  </span>
                  <span className="text-[11px] text-amber-700 dark:text-amber-300">
                    ({activeNoteMatches.titleMatches}{' '}
                    {language === 'en' ? 'in title' : 'في العنوان'} ·{' '}
                    {activeNoteMatches.contentMatches}{' '}
                    {language === 'en' ? 'in content' : 'في المحتوى'} ·{' '}
                    {activeNoteMatches.checklistMatches}{' '}
                    {language === 'en' ? 'in tasks' : 'في المهام'})
                  </span>
                </div>

                <button
                  type="button"
                  data-testid="notes-toggle-preview-btn"
                  onClick={() => setShowHighlightPreview((prev) => !prev)}
                  className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold bg-white dark:bg-slate-800 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700 shadow-2xs cursor-pointer hover:bg-amber-50 dark:hover:bg-slate-700 transition-colors"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>
                    {showHighlightPreview
                      ? language === 'en'
                        ? 'Edit Mode'
                        : 'وضع التعديل'
                      : language === 'en'
                      ? 'Full Highlight View'
                      : 'معاينة التمييز بالكامل'}
                  </span>
                </button>
              </div>
            )}

            {/* Title Section */}
            <div className="space-y-1">
              <input
                type="text"
                data-testid="note-title-input"
                value={activeNote.title}
                dir="auto"
                onChange={(e) =>
                  handleUpdateNote(activeNote.id, (cur) => ({
                    ...cur,
                    title: e.target.value,
                    updatedAt: getDashboardClockNow().toISOString(),
                  }))
                }
                placeholder={language === 'en' ? 'Note Title...' : 'عنوان الملاحظة...'}
                className="w-full bg-transparent text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
              />

              {searchQuery.trim() && activeNoteMatches.titleMatches > 0 && (
                <div
                  data-testid="note-title-highlight-preview"
                  className="text-xs text-amber-950 dark:text-amber-200 bg-amber-100/70 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-800/50 rounded-lg px-2.5 py-1 flex items-center gap-2"
                >
                  <span className="font-bold text-[10px] text-amber-700 dark:text-amber-400">
                    {language === 'en' ? 'Title Highlight:' : 'تمييز العنوان:'}
                  </span>
                  <HighlightedText text={activeNote.title} query={searchQuery} />
                </div>
              )}
            </div>

            {/* Body Section */}
            {showHighlightPreview ? (
              <div
                data-testid="note-body-highlight-preview"
                dir="auto"
                className="w-full rounded-xl border border-amber-300/80 dark:border-amber-700/80 bg-white/95 dark:bg-slate-900/90 p-4 text-sm leading-relaxed text-slate-800 dark:text-slate-100 min-h-[180px] whitespace-pre-wrap shadow-inner"
              >
                {activeNote.content.trim() ? (
                  <HighlightedText text={activeNote.content} query={searchQuery} />
                ) : (
                  <span className="italic text-slate-400">
                    {language === 'en' ? 'Note is empty.' : 'الملاحظة فارغة.'}
                  </span>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <textarea
                  data-testid="note-body-textarea"
                  rows={8}
                  value={activeNote.content}
                  dir="auto"
                  onChange={(e) =>
                    handleUpdateNote(activeNote.id, (cur) => ({
                      ...cur,
                      content: e.target.value,
                      updatedAt: getDashboardClockNow().toISOString(),
                    }))
                  }
                  placeholder={
                    language === 'en'
                      ? 'Write field observations, reminders, work-order details...'
                      : 'اكتب ملاحظاتك الميدانية، تذكيرات الشفت، أو تفاصيل البلاغات هنا...'
                  }
                  className="w-full rounded-xl border border-slate-200/80 dark:border-slate-700/70 bg-white/70 dark:bg-slate-900/55 p-3.5 text-sm leading-relaxed text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400 resize-y min-h-[180px]"
                />

                {/* Live Content Highlighting Strip under Textarea when searching */}
                {searchQuery.trim() && activeNoteMatches.contentMatches > 0 && (
                  <div
                    data-testid="note-body-live-highlight-preview"
                    className="rounded-xl border border-amber-200/90 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/25 p-3 text-xs leading-relaxed text-slate-800 dark:text-slate-100 space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-[11px] font-bold text-amber-800 dark:text-amber-200">
                      <span>
                        {language === 'en'
                          ? 'Live Highlighted Matches in Body:'
                          : 'النصوص المطابقة المميزة في المحتوى:'}
                      </span>
                      <span className="font-mono-num">
                        {activeNoteMatches.contentMatches}{' '}
                        {language === 'en' ? 'matches' : 'مطابقة'}
                      </span>
                    </div>
                    <div className="whitespace-pre-wrap font-sans text-xs bg-white/85 dark:bg-slate-900/70 p-2.5 rounded-lg border border-amber-100 dark:border-slate-800 max-h-[140px] overflow-y-auto">
                      <HighlightedText text={activeNote.content} query={searchQuery} />
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Samsung Notes Interactive Checklist */}
            <div className="rounded-xl border border-slate-200/80 dark:border-slate-700/70 bg-white/70 dark:bg-slate-900/55 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                  <CheckSquare className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span>{language === 'en' ? 'Checklist' : 'قائمة المهام'}</span>
                </span>
                <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                  {activeNote.checklist.filter((c) => c.checked).length}/{activeNote.checklist.length}
                </span>
              </div>

              {activeNote.checklist.length > 0 && (
                <ul className="space-y-1.5">
                  {activeNote.checklist.map((item) => {
                    const isTaskMatched =
                      Boolean(searchQuery.trim()) &&
                      item.text.toLowerCase().includes(searchQuery.trim().toLowerCase());
                    return (
                      <li
                        key={item.id}
                        className={`flex items-center gap-2 rounded-lg px-2 py-1 transition-colors ${
                          isTaskMatched
                            ? 'bg-amber-100/80 dark:bg-amber-950/50 border border-amber-300/70 dark:border-amber-700/60'
                            : 'hover:bg-slate-100/80 dark:hover:bg-slate-800/70'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateNote(activeNote.id, (cur) =>
                              toggleChecklistItemInNote(cur, item.id)
                            )
                          }
                          className="text-emerald-600 dark:text-emerald-400 shrink-0 cursor-pointer"
                          aria-label={item.checked ? (language === 'en' ? 'Uncheck item' : 'إلغاء تحديد المهمة') : (language === 'en' ? 'Check item' : 'تحديد المهمة')}
                        >
                          {item.checked ? (
                            <CheckSquare className="w-4 h-4" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-400" />
                          )}
                        </button>
                        <input
                          type="text"
                          value={item.text}
                          dir="auto"
                          onChange={(e) => {
                            const val = e.target.value;
                            handleUpdateNote(activeNote.id, (cur) => ({
                              ...cur,
                              checklist: cur.checklist.map((c) =>
                              c.id === item.id ? { ...c, text: val } : c
                              ),
                              updatedAt: getDashboardClockNow().toISOString(),
                            }));
                          }}
                          className={`flex-1 bg-transparent text-xs focus:outline-none ${
                            item.checked
                              ? 'line-through text-slate-400 dark:text-slate-500'
                              : 'text-slate-800 dark:text-slate-100'
                          }`}
                        />
                        {isTaskMatched && (
                          <div className="shrink-0 text-[10px]">
                            <HighlightedText text={item.text} query={searchQuery} />
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateNote(activeNote.id, (cur) => ({
                              ...cur,
                              checklist: cur.checklist.filter((c) => c.id !== item.id),
                              updatedAt: getDashboardClockNow().toISOString(),
                            }))
                          }
                          aria-label={language === 'en' ? 'Remove task' : 'إزالة المهمة'}
                          className="text-slate-400 hover:text-rose-600 cursor-pointer p-0.5"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  data-testid="note-checklist-input"
                  value={newTaskText}
                  dir="auto"
                  onChange={(e) => setNewTaskText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddChecklistItem();
                    }
                  }}
                  placeholder={language === 'en' ? 'Add checklist item...' : 'أضف مهمة جديدة واضغط Enter...'}
                  className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-400"
                />
                <button
                  type="button"
                  data-testid="note-checklist-add-btn"
                  onClick={handleAddChecklistItem}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-bold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{language === 'en' ? 'Add' : 'إضافة'}</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div
            data-testid="notes-no-active-note"
            className="rounded-2xl border border-dashed border-amber-300 dark:border-amber-700 p-8 text-center text-xs text-slate-500 dark:text-slate-400 space-y-3 bg-white/40 dark:bg-slate-900/40"
          >
            <StickyNote className="w-8 h-8 text-amber-500/60 mx-auto" />
            <p className="font-bold text-sm text-slate-700 dark:text-slate-200">
              {language === 'en'
                ? `No note matches "${searchQuery}".`
                : `لا توجد ملاحظة تطابق "${searchQuery}".`}
            </p>
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="inline-flex items-center gap-1 rounded-xl px-3.5 py-2 text-xs font-bold bg-amber-500 hover:bg-amber-600 text-white cursor-pointer shadow-xs"
              >
                <span>{language === 'en' ? 'Clear search' : 'مسح البحث'}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
