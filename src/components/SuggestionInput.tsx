import React, { useEffect, useId, useMemo, useRef, useState } from 'react';

/**
 * Unified autocomplete used by every suggestion field in the program.
 *
 * One look everywhere (the large dark list under the field): a deep-navy
 * panel anchored to the input, big touch rows, its own scroll area, and
 * full keyboard support (ArrowUp/ArrowDown/Home/End/Enter/Escape) plus
 * touch/mouse selection. Native <datalist> popups are intentionally not
 * used: their shape differs per browser/OS and cannot be styled.
 */

export function normalizeSuggestionQuery(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[ً-ٰٟ]/g, '')
    .replace(/[إأآا]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ');
}

export function filterSuggestionValues(
  suggestions: readonly string[],
  value: string,
  limit = 100
): string[] {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of suggestions) {
    const item = String(raw ?? '').trim();
    if (!item || seen.has(item)) continue;
    seen.add(item);
    unique.push(item);
  }
  const query = normalizeSuggestionQuery(value);
  // Empty field — or a value that already equals one suggestion — shows the
  // whole fixed list, so reopening the field always offers every choice.
  if (!query || unique.some((item) => normalizeSuggestionQuery(item) === query)) {
    return unique.slice(0, limit);
  }
  const starts: string[] = [];
  const contains: string[] = [];
  for (const item of unique) {
    const normalized = normalizeSuggestionQuery(item);
    if (normalized.startsWith(query)) starts.push(item);
    else if (normalized.includes(query)) contains.push(item);
  }
  return [...starts, ...contains].slice(0, limit);
}

export interface SuggestionInputProps {
  value: string;
  onValueChange: (value: string) => void;
  suggestions: readonly string[];
  id?: string;
  /** data-testid for the <input> itself. */
  testId?: string;
  /** data-testid for the dropdown listbox (defaults to `${testId}-listbox`). */
  listboxTestId?: string;
  placeholder?: string;
  className?: string;
  wrapperClassName?: string;
  type?: 'text' | 'number' | 'search' | 'tel';
  step?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  dir?: 'rtl' | 'ltr' | 'auto';
  disabled?: boolean;
  autoFocus?: boolean;
  ariaLabel?: string;
  /** Fired after a suggestion is picked (not on plain typing). */
  onSelectSuggestion?: (value: string) => void;
  onFocus?: React.FocusEventHandler<HTMLInputElement>;
  onBlur?: React.FocusEventHandler<HTMLInputElement>;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
}

export const SuggestionInput: React.FC<SuggestionInputProps> = ({
  value,
  onValueChange,
  suggestions,
  id,
  testId,
  listboxTestId,
  placeholder,
  className = '',
  wrapperClassName = 'relative w-full',
  type = 'text',
  step,
  inputMode,
  dir,
  disabled,
  autoFocus,
  ariaLabel,
  onSelectSuggestion,
  onFocus,
  onBlur,
  onKeyDown,
}) => {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const inputId = id || `suggestion-input-${reactId}`;
  const listboxId = `${inputId}-listbox`;
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [openAbove, setOpenAbove] = useState(false);
  const [maxHeight, setMaxHeight] = useState(340);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const options = useMemo(
    () => filterSuggestionValues(suggestions, value),
    [suggestions, value]
  );
  const showList = open && !disabled && options.length > 0;

  const measurePlacement = () => {
    const el = inputRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const viewportHeight = window.visualViewport?.height || window.innerHeight;
    const spaceBelow = viewportHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const above = spaceBelow < 240 && spaceAbove > spaceBelow;
    setOpenAbove(above);
    setMaxHeight(Math.max(160, Math.min(340, above ? spaceAbove : spaceBelow)));
  };

  const openList = () => {
    measurePlacement();
    setOpen(true);
  };

  useEffect(() => {
    if (!showList) return;
    measurePlacement();
    const onReposition = () => measurePlacement();
    window.addEventListener('resize', onReposition);
    window.visualViewport?.addEventListener('resize', onReposition);
    return () => {
      window.removeEventListener('resize', onReposition);
      window.visualViewport?.removeEventListener('resize', onReposition);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showList]);

  useEffect(() => {
    setActiveIndex((prev) => (prev >= options.length ? options.length - 1 : prev));
  }, [options.length]);

  useEffect(() => {
    if (!showList || activeIndex < 0) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-suggestion-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, showList]);

  const pick = (item: string) => {
    onValueChange(item);
    onSelectSuggestion?.(item);
    setOpen(false);
    setActiveIndex(-1);
    inputRef.current?.focus({ preventScroll: true });
  };

  const handleKeyDown: React.KeyboardEventHandler<HTMLInputElement> = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!showList) {
        openList();
        setActiveIndex(e.key === 'ArrowDown' ? 0 : options.length - 1);
        return;
      }
      if (options.length === 0) return;
      setActiveIndex((prev) => {
        if (e.key === 'ArrowDown') return prev < 0 ? 0 : (prev + 1) % options.length;
        return prev <= 0 ? options.length - 1 : prev - 1;
      });
      return;
    }
    if (showList && e.key === 'Home') {
      e.preventDefault();
      setActiveIndex(0);
      return;
    }
    if (showList && e.key === 'End') {
      e.preventDefault();
      setActiveIndex(options.length - 1);
      return;
    }
    if (showList && e.key === 'Enter' && activeIndex >= 0 && options[activeIndex]) {
      e.preventDefault();
      e.stopPropagation();
      pick(options[activeIndex]);
      return;
    }
    if (e.key === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      setActiveIndex(-1);
      return;
    }
    if (e.key === 'Tab') {
      setOpen(false);
      setActiveIndex(-1);
    }
    onKeyDown?.(e);
  };

  return (
    <div ref={wrapperRef} className={wrapperClassName}>
      <input
        ref={inputRef}
        id={inputId}
        data-testid={testId}
        type={type}
        step={step}
        inputMode={inputMode}
        dir={dir}
        disabled={disabled}
        autoFocus={autoFocus}
        aria-label={ariaLabel}
        autoComplete="off"
        role="combobox"
        aria-expanded={showList}
        aria-autocomplete="list"
        aria-controls={listboxId}
        aria-activedescendant={
          showList && activeIndex >= 0 ? `${listboxId}-option-${activeIndex}` : undefined
        }
        value={value}
        placeholder={placeholder}
        onFocus={(e) => {
          openList();
          onFocus?.(e);
        }}
        onClick={() => {
          if (!open) openList();
        }}
        onBlur={(e) => {
          // Option presses use pointerdown+preventDefault, so a real blur
          // here means focus truly left the field.
          setOpen(false);
          setActiveIndex(-1);
          onBlur?.(e);
        }}
        onKeyDown={handleKeyDown}
        onChange={(e) => {
          onValueChange(e.target.value);
          setActiveIndex(-1);
          if (!open) openList();
        }}
        className={className}
      />
      {showList && (
        <div
          ref={listRef}
          id={listboxId}
          role="listbox"
          data-testid={listboxTestId || (testId ? `${testId}-listbox` : 'suggestion-listbox')}
          data-placement={openAbove ? 'top' : 'bottom'}
          style={{ maxHeight: `${maxHeight}px` }}
          className={`suggestion-listbox absolute inset-x-0 z-[90] ${
            openAbove ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
          }`}
        >
          {options.map((item, index) => {
            const selected = value.trim() === item;
            const active = index === activeIndex;
            return (
              <button
                key={`${item}-${index}`}
                id={`${listboxId}-option-${index}`}
                type="button"
                role="option"
                aria-selected={selected}
                data-suggestion-index={index}
                data-active={active || undefined}
                data-selected={selected || undefined}
                tabIndex={-1}
                onPointerDown={(e) => {
                  // Keep focus in the input (touch + mouse) and pick now,
                  // before any blur can close the list.
                  e.preventDefault();
                  pick(item);
                }}
                onMouseEnter={() => setActiveIndex(index)}
                className="suggestion-option"
              >
                <span className="min-w-0 flex-1 truncate">{item}</span>
                {selected && (
                  <span aria-hidden="true" className="suggestion-option-check">
                    ✓
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
