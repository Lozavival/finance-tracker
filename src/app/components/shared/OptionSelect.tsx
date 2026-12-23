import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CheckIcon, ChevronDownIcon } from 'lucide-react';
import { Button } from '@/components/primitives/button';
import { Input } from '@/components/primitives/input';
import { Label } from '@/components/primitives/label';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/primitives/popover';
import { foldText } from '@/data/search';
import { useI18n } from '@/i18n';
import { logger } from '@/lib/logger';
import { cn } from '@/lib/utils';

const optionSelectLogger = logger.child('OptionSelect');

export type OptionEntry<T extends string = string> =
  | T
  | {
      value: T;
      label: string;
      icon?: React.ReactNode;
      customContent?: React.ReactNode;
    };

type NormalizedOption<T extends string> = {
  value: T;
  label: string;
  icon: React.ReactNode | null;
  customContent: React.ReactNode | null;
};

type OptionSelectProps<T extends string> = {
  label: string;
  value: T;
  options: readonly OptionEntry<T>[];
  onChange: (value: T) => void;
  error?: string;
  disabled?: boolean;
};

function filterAndRankOptions<T extends string>(
  options: readonly NormalizedOption<T>[],
  query: string,
): NormalizedOption<T>[] {
  const foldedQuery = foldText(query.trim());
  if (!foldedQuery) {
    return [...options];
  }

  const prefixMatches: NormalizedOption<T>[] = [];
  const substringMatches: NormalizedOption<T>[] = [];

  for (const option of options) {
    const foldedLabel = foldText(option.label);
    if (foldedLabel.startsWith(foldedQuery)) {
      prefixMatches.push(option);
    } else if (foldedLabel.includes(foldedQuery)) {
      substringMatches.push(option);
    }
  }

  return [...prefixMatches, ...substringMatches];
}

export function OptionSelect<T extends string>({
  label,
  value,
  options,
  onChange,
  error,
  disabled,
}: OptionSelectProps<T>) {
  const { t } = useI18n();
  const inputId = useId();
  const listboxId = useId();
  const errorId = useId();

  const anchorRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const optionRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const pointerDownOnInputRef = useRef(false);
  const selectOnMouseUpRef = useRef(false);
  const confirmedByTabRef = useRef(false);
  const [listboxEl, setListboxEl] = useState<HTMLDivElement | null>(null);

  const validOptions = useMemo<NormalizedOption<T>[]>(() => {
    return options
      .map(option => {
        const isObj = typeof option === 'object' && option !== null;
        return {
          value: isObj ? option.value : option,
          label: isObj ? option.label : option,
          icon: isObj ? (option.icon ?? null) : null,
          customContent: isObj ? (option.customContent ?? null) : null,
        };
      })
      .filter(opt => {
        if (!opt.value) {
          optionSelectLogger.warn('Skipping option with empty value in OptionSelect', { label, optLabel: opt.label });
          return false;
        }
        return true;
      });
  }, [options, label]);

  const selectedOption = useMemo(() => validOptions.find(opt => opt.value === value) ?? null, [validOptions, value]);

  const [open, setOpen] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [draftQuery, setDraftQuery] = useState<string | null>(null);
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const isFiltering = draftQuery !== null;
  const query = draftQuery ?? selectedOption?.label ?? '';

  const filteredOptions = useMemo(
    () => (isFiltering ? filterAndRankOptions(validOptions, query) : validOptions),
    [isFiltering, validOptions, query],
  );

  // Prevent enclosing modal Dialog/AlertDialog RemoveScroll listeners from blocking wheel/touch scroll
  useEffect(() => {
    if (!listboxEl) return;
    const stopPropagation = (event: Event) => {
      event.stopPropagation();
    };
    listboxEl.addEventListener('wheel', stopPropagation, { passive: true });
    listboxEl.addEventListener('touchmove', stopPropagation, { passive: true });
    return () => {
      listboxEl.removeEventListener('wheel', stopPropagation);
      listboxEl.removeEventListener('touchmove', stopPropagation);
    };
  }, [listboxEl]);

  const safeHighlightedIndex =
    filteredOptions.length > 0 ? Math.min(Math.max(highlightedIndex, 0), filteredOptions.length - 1) : -1;
  const activeOption = safeHighlightedIndex >= 0 ? filteredOptions[safeHighlightedIndex] : null;

  // Keep keyboard-highlighted option visible inside scrollable listbox
  useEffect(() => {
    if (!open || !activeOption) return;
    const node = optionRefs.current.get(activeOption.value);
    node?.scrollIntoView?.({ block: 'nearest' });
  }, [open, activeOption]);

  const getOptionDomId = (optValue: string) => `${listboxId}-opt-${encodeURIComponent(optValue)}`;

  const openList = () => {
    if (disabled) return;
    setDraftQuery(null);
    const idx = validOptions.findIndex(opt => opt.value === value);
    setHighlightedIndex(idx >= 0 ? idx : 0);
    setOpen(true);
  };

  const resetAndClose = () => {
    setOpen(false);
    setDraftQuery(null);
  };

  const commitOption = (nextValue: T) => {
    setDraftQuery(null);
    setOpen(false);
    if (nextValue !== value) {
      onChange(nextValue);
    }
  };

  const moveHighlight = (delta: 1 | -1) => {
    if (!open) {
      openList();
      return;
    }
    if (filteredOptions.length > 0) {
      setHighlightedIndex(prev => {
        const clamped = Math.min(Math.max(prev, 0), filteredOptions.length - 1);
        return (clamped + delta + filteredOptions.length) % filteredOptions.length;
      });
    }
  };

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    if (disabled) return;
    setIsFocused(true);
    confirmedByTabRef.current = false;
    openList();
    e.currentTarget.select();
    selectOnMouseUpRef.current = pointerDownOnInputRef.current;
    pointerDownOnInputRef.current = false;
  };

  const handleMouseDown = () => {
    if (!isFocused) {
      pointerDownOnInputRef.current = true;
    }
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLInputElement>) => {
    if (selectOnMouseUpRef.current) {
      selectOnMouseUpRef.current = false;
      e.preventDefault();
    }
  };

  const handleBlur = () => {
    pointerDownOnInputRef.current = false;
    selectOnMouseUpRef.current = false;
    setIsFocused(false);
    if (confirmedByTabRef.current) {
      confirmedByTabRef.current = false;
      return;
    }
    resetAndClose();
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (disabled) return;
    selectOnMouseUpRef.current = false;
    setDraftQuery(e.target.value);
    setHighlightedIndex(0);
    setOpen(true);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    // Do not intercept keys while confirming or canceling an IME/dead-key composition
    if (e.nativeEvent.isComposing || e.keyCode === 229) {
      if (e.key === 'Escape' && open) {
        e.stopPropagation();
        e.nativeEvent.stopPropagation();
      }
      return;
    }
    selectOnMouseUpRef.current = false;

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      moveHighlight(e.key === 'ArrowDown' ? 1 : -1);
      return;
    }

    if (e.key === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation();
      resetAndClose();
      return;
    }

    if (e.key === 'Enter' && open) {
      e.preventDefault();
      if (activeOption && (query.trim().length > 0 || !isFiltering)) {
        commitOption(activeOption.value);
      } else {
        resetAndClose();
      }
      return;
    }

    if (e.key === 'Tab' && open) {
      if (!e.shiftKey && isFiltering && query.trim().length > 0 && activeOption) {
        confirmedByTabRef.current = true;
        commitOption(activeOption.value);
      } else {
        resetAndClose();
      }
    }
  };

  const handleToggleClick = () => {
    if (disabled) return;
    selectOnMouseUpRef.current = false;
    pointerDownOnInputRef.current = false;
    if (open) {
      resetAndClose();
    } else {
      inputRef.current?.focus();
      openList();
    }
  };

  const showClosedOverlay = Boolean(
    !isFocused && !open && selectedOption && (selectedOption.customContent || selectedOption.icon),
  );
  const showFocusedIcon = Boolean(
    (isFocused || open) && !isFiltering && selectedOption?.icon && !selectedOption.customContent,
  );

  return (
    <div className="space-y-2">
      <Label htmlFor={inputId} className="text-foreground">
        {label}
      </Label>
      <Popover open={open} onOpenChange={nextOpen => (nextOpen ? openList() : resetAndClose())}>
        <PopoverAnchor asChild>
          <div ref={anchorRef} className="relative flex w-full items-center">
            {showFocusedIcon && (
              <span className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 flex items-center">
                {selectedOption?.icon}
              </span>
            )}

            <Input
              ref={inputRef}
              id={inputId}
              type="text"
              role="combobox"
              aria-label={label}
              aria-expanded={open}
              aria-controls={open ? listboxId : undefined}
              aria-autocomplete="list"
              aria-activedescendant={open && activeOption ? getOptionDomId(activeOption.value) : undefined}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? errorId : undefined}
              autoComplete="off"
              disabled={disabled}
              value={query}
              onFocus={handleFocus}
              onMouseDown={handleMouseDown}
              onMouseUp={handleMouseUp}
              onBlur={handleBlur}
              onClick={() => {
                if (!open && !disabled) {
                  openList();
                }
              }}
              onChange={handleInputChange}
              onKeyDown={handleKeyDown}
              className={cn(
                'h-11 pr-10 border-border bg-foreground/5 text-foreground disabled:opacity-50',
                showFocusedIcon && 'pl-9',
                showClosedOverlay && 'text-transparent caret-transparent',
                error && 'border-destructive/60 focus-visible:border-destructive focus-visible:ring-destructive/30',
              )}
            />

            {showClosedOverlay && selectedOption && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 right-10 flex items-center px-3 overflow-hidden"
              >
                {selectedOption.customContent ? (
                  <div className="min-w-0 max-w-full truncate">{selectedOption.customContent}</div>
                ) : (
                  <div className="flex items-center gap-2 min-w-0 max-w-full text-sm text-foreground">
                    <span className="shrink-0 flex items-center">{selectedOption.icon}</span>
                    <span className="truncate">{selectedOption.label}</span>
                  </div>
                )}
              </div>
            )}

            <Button
              type="button"
              variant="ghost"
              size="icon"
              tabIndex={-1}
              disabled={disabled}
              aria-label={t('common.toggleOptions')}
              onMouseDown={e => e.preventDefault()}
              onClick={handleToggleClick}
              className="absolute right-1 top-1/2 size-8 -translate-y-1/2 rounded-md text-muted-foreground hover:bg-foreground/10 hover:text-foreground disabled:opacity-50"
            >
              <ChevronDownIcon className={cn('size-4 opacity-60 transition-transform', open && 'rotate-180')} />
            </Button>
          </div>
        </PopoverAnchor>

        <PopoverContent
          role="presentation"
          tabIndex={undefined}
          align="start"
          onOpenAutoFocus={e => e.preventDefault()}
          onEscapeKeyDown={e => {
            if (e.isComposing || e.keyCode === 229) {
              e.preventDefault();
            }
          }}
          onMouseDown={e => e.preventDefault()}
          onInteractOutside={e => {
            if (anchorRef.current?.contains(e.target as Node)) {
              e.preventDefault();
            }
          }}
          className="w-[var(--radix-popover-trigger-width)] max-w-[calc(100vw-2rem)] border-border bg-popover/95 backdrop-blur-xl p-0 text-foreground shadow-xl"
        >
          <div
            ref={setListboxEl}
            id={listboxId}
            role="listbox"
            aria-label={label}
            className="max-h-[min(15rem,40dvh)] overflow-y-auto overscroll-contain p-1 custom-scrollbar"
          >
            {filteredOptions.length === 0 ? (
              <div role="presentation" className="py-6 text-center text-sm text-muted-foreground">
                {t('common.noMatchingOptions')}
              </div>
            ) : (
              filteredOptions.map((opt, idx) => {
                const isHighlighted = idx === safeHighlightedIndex;
                const isSelected = opt.value === value;
                return (
                  <div
                    key={opt.value}
                    ref={el => {
                      if (el) {
                        optionRefs.current.set(opt.value, el);
                      } else {
                        optionRefs.current.delete(opt.value);
                      }
                    }}
                    id={getOptionDomId(opt.value)}
                    role="option"
                    aria-selected={isSelected}
                    data-highlighted={isHighlighted ? 'true' : undefined}
                    onMouseMove={() => {
                      if (safeHighlightedIndex !== idx) {
                        setHighlightedIndex(idx);
                      }
                    }}
                    onClick={() => commitOption(opt.value)}
                    className={cn(
                      'relative flex w-full cursor-default items-center gap-2 rounded-sm py-1.5 pr-8 pl-2 text-sm outline-hidden select-none',
                      isHighlighted && 'bg-accent text-accent-foreground',
                    )}
                  >
                    {opt.customContent ? (
                      <div className="min-w-0 flex-1 truncate">{opt.customContent}</div>
                    ) : (
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        {opt.icon && <span className="shrink-0 flex items-center">{opt.icon}</span>}
                        <span className="truncate">{opt.label}</span>
                      </div>
                    )}
                    {isSelected && (
                      <span className="absolute right-2 flex size-3.5 items-center justify-center">
                        <CheckIcon className="size-4" />
                      </span>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </PopoverContent>
      </Popover>
      {error && (
        <div id={errorId} className="text-destructive text-sm">
          {error}
        </div>
      )}
    </div>
  );
}
