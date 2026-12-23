import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { AlertCircle, CalendarIcon } from 'lucide-react';
import { Button } from '@/components/primitives/button';
import { Input } from '@/components/primitives/input';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/primitives/popover';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/primitives/sheet';
import { getToday } from '@/data/dates';
import {
  applyDateInputMask,
  completePartialDateInput,
  formatDateInput,
  normalizeCalendarDate,
  parseDateInput,
  type DateInputErrorCode,
  type DateInputParseResult,
} from '@/data/dateInput';
import { useI18n } from '@/i18n';
import { useBreakpoint } from '@/lib/useMediaQuery';
import { cn } from '@/lib/utils';
import { DateFieldCalendar } from './DateFieldCalendar';

export type DateFieldValidationState = {
  isValid: boolean;
  status: DateInputParseResult['status'];
  error: DateInputErrorCode | null;
};

export type DateFieldProps = {
  id?: string;
  ariaLabel?: string;
  placeholder: string;
  value: Date | undefined;
  onChange: (date: Date) => void;
  onValidationChange?: (state: DateFieldValidationState) => void;
  disabledDays?: (date: Date) => boolean;
  minDate?: Date;
  maxDate?: Date;
  className?: string;
  hasError?: boolean;
};

export function DateField({
  id,
  ariaLabel,
  placeholder,
  value,
  onChange,
  onValidationChange,
  disabledDays,
  minDate,
  maxDate,
  className,
  hasError,
}: DateFieldProps) {
  const { locale, t } = useI18n();
  const { isPhone } = useBreakpoint();
  const errorId = useId();

  const [open, setOpen] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [inputText, setInputText] = useState(() => (value ? formatDateInput(value, locale) : ''));
  const [localError, setLocalError] = useState<DateInputErrorCode | null>(null);
  const [displayMonth, setDisplayMonth] = useState<Date>(() => {
    const base = value ?? getToday();
    return new Date(base.getFullYear(), base.getMonth(), 1);
  });

  const lastEmittedTimeRef = useRef<number | null>(value ? normalizeCalendarDate(value).getTime() : null);
  const prevSyncedRef = useRef<{ time: number | null; locale: string }>({
    time: value ? normalizeCalendarDate(value).getTime() : null,
    locale,
  });
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onValidationChangeRef = useRef(onValidationChange);
  onValidationChangeRef.current = onValidationChange;
  const lastValidationRef = useRef<DateFieldValidationState | null>(null);

  const isDateDisabled = useCallback(
    (date: Date): boolean => {
      const normalized = normalizeCalendarDate(date);
      if (minDate && normalized.getTime() < normalizeCalendarDate(minDate).getTime()) {
        return true;
      }
      if (maxDate && normalized.getTime() > normalizeCalendarDate(maxDate).getTime()) {
        return true;
      }
      return disabledDays ? disabledDays(normalized) : false;
    },
    [minDate, maxDate, disabledDays],
  );

  // Keep input text synchronized with external value/locale changes
  useEffect(() => {
    const nextTime = value ? normalizeCalendarDate(value).getTime() : null;
    const prevSynced = prevSyncedRef.current;
    if (prevSynced.time === nextTime && prevSynced.locale === locale) {
      return;
    }
    prevSyncedRef.current = { time: nextTime, locale };

    if (isFocused && nextTime !== null && nextTime === lastEmittedTimeRef.current) {
      return;
    }
    lastEmittedTimeRef.current = nextTime;
    setInputText(value ? formatDateInput(value, locale) : '');
    setLocalError(null);
    if (value) {
      setDisplayMonth(new Date(value.getFullYear(), value.getMonth(), 1));
    }
  }, [value, locale, isFocused]);

  // Re-validate typed input when minDate / maxDate / disabledDays change dynamically
  useEffect(() => {
    if (!inputText.trim()) return;
    const parsed = parseDateInput(inputText, locale, isDateDisabled);
    const valueTime = value ? normalizeCalendarDate(value).getTime() : null;
    if (parsed.status === 'disabled') {
      if (valueTime !== parsed.date.getTime() && localError !== 'dateUnavailable') {
        setLocalError('dateUnavailable');
      }
    } else if (parsed.status === 'valid' && localError === 'dateUnavailable') {
      setLocalError(null);
      const nextTime = parsed.date.getTime();
      if (nextTime !== lastEmittedTimeRef.current) {
        lastEmittedTimeRef.current = nextTime;
        setDisplayMonth(new Date(parsed.date.getFullYear(), parsed.date.getMonth(), 1));
        onChangeRef.current(parsed.date);
      }
    }
  }, [inputText, locale, value, isDateDisabled, localError]);

  // Notify parent when typed input validity changes
  useEffect(() => {
    const parsed = parseDateInput(inputText, locale, isDateDisabled);
    const isValid = parsed.status === 'valid';
    const nextState: DateFieldValidationState = {
      isValid,
      status: parsed.status,
      error: isValid ? null : localError,
    };
    const prevState = lastValidationRef.current;
    if (
      !prevState ||
      prevState.isValid !== nextState.isValid ||
      prevState.status !== nextState.status ||
      prevState.error !== nextState.error
    ) {
      lastValidationRef.current = nextState;
      onValidationChangeRef.current?.(nextState);
    }
  }, [inputText, locale, isDateDisabled, localError]);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) {
      const base = value ?? getToday();
      setDisplayMonth(new Date(base.getFullYear(), base.getMonth(), 1));
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const masked = applyDateInputMask(e.target.value, inputText, locale);
    setInputText(masked);

    const parsed = parseDateInput(masked, locale, isDateDisabled);
    if (parsed.status === 'empty' || parsed.status === 'incomplete') {
      setLocalError(null);
    } else if (parsed.status === 'invalid' || parsed.status === 'disabled') {
      setLocalError(parsed.error);
    } else if (parsed.status === 'valid') {
      setLocalError(null);
      lastEmittedTimeRef.current = parsed.date.getTime();
      setDisplayMonth(new Date(parsed.date.getFullYear(), parsed.date.getMonth(), 1));
      onChange(parsed.date);
    }
  };

  const commitPartialYear = (): boolean => {
    const completed = completePartialDateInput(inputText, getToday().getFullYear());
    if (completed === inputText) {
      return false;
    }
    const parsed = parseDateInput(completed, locale, isDateDisabled);
    if (parsed.status === 'valid') {
      setInputText(formatDateInput(parsed.date, locale));
      setLocalError(null);
      lastEmittedTimeRef.current = parsed.date.getTime();
      setDisplayMonth(new Date(parsed.date.getFullYear(), parsed.date.getMonth(), 1));
      onChange(parsed.date);
    } else if (parsed.status === 'disabled') {
      setInputText(completed);
      setLocalError(parsed.error);
    } else if (parsed.status === 'invalid') {
      if (parsed.error === 'invalidDate') {
        setInputText(completed);
      }
      setLocalError(parsed.error);
    }
    return true;
  };

  const handleBlur = () => {
    setIsFocused(false);
    if (commitPartialYear()) {
      return;
    }
    const parsed = parseDateInput(inputText, locale, isDateDisabled);
    if (parsed.status === 'empty') {
      setLocalError(null);
      if (value) {
        setInputText(formatDateInput(value, locale));
      }
    } else if (parsed.status === 'incomplete') {
      setLocalError('invalidFormat');
    } else if (parsed.status === 'valid') {
      setLocalError(null);
      setInputText(formatDateInput(parsed.date, locale));
    }
  };

  const handleSelectCalendarDate = (selectedDate: Date) => {
    const normalized = normalizeCalendarDate(selectedDate);
    lastEmittedTimeRef.current = normalized.getTime();
    setInputText(formatDateInput(normalized, locale));
    setLocalError(null);
    onChange(normalized);
    setOpen(false);
  };

  const formatPattern = t('datePicker.formatPattern');
  const effectivePlaceholder = placeholder ? `${placeholder} (${formatPattern})` : formatPattern;

  const errorMessage = localError
    ? localError === 'invalidFormat'
      ? t('datePicker.invalidFormat', { format: formatPattern })
      : t(`datePicker.${localError}`)
    : null;

  const hasAnyError = Boolean(hasError || errorMessage);

  const calendarNode = (
    <DateFieldCalendar
      selected={value}
      displayMonth={displayMonth}
      onDisplayMonthChange={setDisplayMonth}
      onSelectDate={handleSelectCalendarDate}
      isDateDisabled={isDateDisabled}
      isCompact={!isPhone}
      onClose={() => setOpen(false)}
    />
  );

  const inputField = (
    <div className="relative flex w-full items-center">
      <Input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        value={inputText}
        placeholder={effectivePlaceholder}
        aria-label={ariaLabel ?? placeholder}
        aria-invalid={hasAnyError}
        aria-describedby={errorMessage ? errorId : undefined}
        onFocus={() => setIsFocused(true)}
        onBlur={handleBlur}
        onChange={handleInputChange}
        onKeyDown={e => {
          if (e.key === 'Enter') {
            if (commitPartialYear()) {
              e.preventDefault();
            }
          } else if (e.key === 'ArrowDown' || (e.altKey && e.key === 'ArrowDown')) {
            e.preventDefault();
            handleOpenChange(true);
          } else if (e.key === 'Escape' && open) {
            e.preventDefault();
            e.stopPropagation();
            handleOpenChange(false);
          }
        }}
        className={cn(
          'h-9 pr-10 border-border bg-foreground/5 text-foreground tabular-nums placeholder:text-muted-foreground',
          hasAnyError && 'border-destructive/60 focus-visible:border-destructive focus-visible:ring-destructive/30',
          className,
        )}
      />
      {isPhone ? (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={open ? t('datePicker.closeCalendar') : t('datePicker.openCalendar')}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => handleOpenChange(!open)}
          className="absolute right-1 top-1/2 size-7 -translate-y-1/2 rounded-md text-muted-foreground hover:bg-theme-cyan/10 hover:text-theme-cyan"
        >
          <CalendarIcon className="size-4" />
        </Button>
      ) : (
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={open ? t('datePicker.closeCalendar') : t('datePicker.openCalendar')}
            aria-haspopup="dialog"
            aria-expanded={open}
            className="absolute right-1 top-1/2 size-7 -translate-y-1/2 rounded-md text-muted-foreground hover:bg-theme-cyan/10 hover:text-theme-cyan"
          >
            <CalendarIcon className="size-4" />
          </Button>
        </PopoverTrigger>
      )}
    </div>
  );

  return (
    <div className="w-full space-y-1.5">
      {isPhone ? (
        <>
          {inputField}
          <Sheet open={open} onOpenChange={handleOpenChange}>
            <SheetContent
              side="bottom"
              className="rounded-t-2xl border-t border-border bg-popover/95 backdrop-blur-xl p-0 max-h-[85dvh] overflow-y-auto"
            >
              <SheetTitle className="sr-only">{ariaLabel ?? placeholder}</SheetTitle>
              <SheetDescription className="sr-only">{formatPattern}</SheetDescription>
              {calendarNode}
            </SheetContent>
          </Sheet>
        </>
      ) : (
        <Popover open={open} onOpenChange={handleOpenChange}>
          <PopoverAnchor asChild>{inputField}</PopoverAnchor>
          <PopoverContent
            align="start"
            className="w-[min(20rem,calc(100vw-1rem))] border-border bg-popover/95 backdrop-blur-xl p-0 text-foreground shadow-xl"
          >
            {calendarNode}
          </PopoverContent>
        </Popover>
      )}

      {errorMessage && (
        <p id={errorId} role="alert" className="flex items-center gap-1.5 text-xs text-destructive">
          <AlertCircle className="size-3.5 shrink-0" />
          <span>{errorMessage}</span>
        </p>
      )}
    </div>
  );
}
