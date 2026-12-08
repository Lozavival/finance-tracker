import { useEffect, useState } from 'react';
import { CalendarCheck, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button, buttonVariants } from '@/components/primitives/button';
import { Calendar } from '@/components/primitives/calendar';
import { getToday, isSameDay } from '@/data/dates';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';

type CalendarView = 'days' | 'months' | 'years';

const MIN_YEAR = 1900;
const MAX_YEAR = 2100;
const YEARS_PER_PAGE = 12;

type DateFieldCalendarProps = {
  selected: Date | undefined;
  displayMonth: Date;
  onDisplayMonthChange: (month: Date) => void;
  onSelectDate: (date: Date) => void;
  isDateDisabled: (date: Date) => boolean;
  isCompact?: boolean;
  onClose?: () => void;
};

function getYearPageStart(year: number): number {
  const clamped = Math.min(Math.max(year, MIN_YEAR), MAX_YEAR);
  return Math.max(MIN_YEAR, clamped - (clamped % YEARS_PER_PAGE));
}

export function DateFieldCalendar({
  selected,
  displayMonth,
  onDisplayMonthChange,
  onSelectDate,
  isDateDisabled,
  isCompact = true,
  onClose,
}: DateFieldCalendarProps) {
  const { t, formatDate } = useI18n();
  const [view, setView] = useState<CalendarView>('days');
  const [yearPageStart, setYearPageStart] = useState(() => getYearPageStart(displayMonth.getFullYear()));

  const today = getToday();
  const todayDisabled = isDateDisabled(today);

  useEffect(() => {
    setYearPageStart(getYearPageStart(displayMonth.getFullYear()));
  }, [displayMonth]);

  const currentYear = displayMonth.getFullYear();
  const currentMonth = displayMonth.getMonth();

  const handlePrevNav = () => {
    if (view === 'days') {
      if (currentYear > MIN_YEAR || currentMonth > 0) {
        onDisplayMonthChange(new Date(currentYear, currentMonth - 1, 1));
      }
    } else if (view === 'months') {
      onDisplayMonthChange(new Date(Math.max(MIN_YEAR, currentYear - 1), currentMonth, 1));
    } else {
      setYearPageStart(prev => Math.max(MIN_YEAR, prev - YEARS_PER_PAGE));
    }
  };

  const handleNextNav = () => {
    if (view === 'days') {
      if (currentYear < MAX_YEAR || currentMonth < 11) {
        onDisplayMonthChange(new Date(currentYear, currentMonth + 1, 1));
      }
    } else if (view === 'months') {
      onDisplayMonthChange(new Date(Math.min(MAX_YEAR, currentYear + 1), currentMonth, 1));
    } else {
      setYearPageStart(prev => Math.min(MAX_YEAR - YEARS_PER_PAGE + 1, prev + YEARS_PER_PAGE));
    }
  };

  const isPrevDisabled =
    (view === 'days' && currentYear <= MIN_YEAR && currentMonth <= 0) ||
    (view === 'months' && currentYear <= MIN_YEAR) ||
    (view === 'years' && yearPageStart <= MIN_YEAR);

  const isNextDisabled =
    (view === 'days' && currentYear >= MAX_YEAR && currentMonth >= 11) ||
    (view === 'months' && currentYear >= MAX_YEAR) ||
    (view === 'years' && yearPageStart + YEARS_PER_PAGE > MAX_YEAR);

  const prevLabel =
    view === 'days'
      ? t('common.previousMonth')
      : view === 'months'
        ? t('common.previousYear')
        : t('datePicker.previousYears');

  const nextLabel =
    view === 'days' ? t('common.nextMonth') : view === 'months' ? t('common.nextYear') : t('datePicker.nextYears');

  const monthLabel = formatDate(displayMonth, { month: 'long' });
  const selectedSummary = selected
    ? formatDate(selected, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
    : t('datePicker.noDateSelected');

  const years = Array.from({ length: YEARS_PER_PAGE }, (_, i) => yearPageStart + i).filter(y => y <= MAX_YEAR);
  const months = Array.from({ length: 12 }, (_, m) => ({
    index: m,
    label: formatDate(new Date(2026, m, 1), { month: 'short' }),
  }));

  return (
    <div
      className="flex flex-col"
      onKeyDown={e => {
        if (e.key === 'Escape' && view !== 'days') {
          e.stopPropagation();
          setView('days');
        }
      }}
    >
      {/* Selected Date Summary */}
      <div
        className={cn(
          'flex items-center justify-between gap-2 border-b border-border/60 bg-foreground/5 px-3.5 py-2.5',
          !isCompact && 'pr-12',
        )}
      >
        <div className="min-w-0">
          <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            {t('datePicker.selectedDate')}
          </div>
          <div
            className={cn(
              'truncate text-sm font-semibold tabular-nums',
              selected ? 'text-foreground' : 'font-normal text-muted-foreground',
            )}
          >
            {selectedSummary}
          </div>
        </div>
        {selected && isSameDay(selected, today) && (
          <span className="shrink-0 rounded-full border border-theme-cyan/30 bg-theme-cyan/15 px-2 py-0.5 text-[11px] font-medium text-theme-cyan">
            {t('common.today')}
          </span>
        )}
      </div>

      {/* Month & Year Navigation Header */}
      <div className="flex items-center justify-between gap-1.5 px-3 pt-3 pb-1">
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={prevLabel}
          onClick={handlePrevNav}
          disabled={isPrevDisabled}
          className="size-8 shrink-0 border-border/60 bg-foreground/5 text-foreground hover:bg-foreground/10"
        >
          <ChevronLeft className="size-4" />
        </Button>

        <div className="flex min-w-0 items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={t('datePicker.selectMonth')}
            aria-pressed={view === 'months'}
            onClick={() => setView(prev => (prev === 'months' ? 'days' : 'months'))}
            className={cn(
              'h-8 gap-1 px-2 text-sm font-semibold capitalize text-foreground hover:bg-foreground/10',
              view === 'months' &&
                'border border-theme-cyan/40 bg-theme-cyan/15 text-theme-cyan hover:bg-theme-cyan/20',
            )}
          >
            <span className="truncate">{monthLabel}</span>
            <ChevronDown
              className={cn('size-3.5 opacity-60 transition-transform', view === 'months' && 'rotate-180')}
            />
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={t('datePicker.selectYear')}
            aria-pressed={view === 'years'}
            onClick={() => setView(prev => (prev === 'years' ? 'days' : 'years'))}
            className={cn(
              'h-8 gap-1 px-2 text-sm font-semibold tabular-nums text-foreground hover:bg-foreground/10',
              view === 'years' && 'border border-theme-cyan/40 bg-theme-cyan/15 text-theme-cyan hover:bg-theme-cyan/20',
            )}
          >
            <span>{currentYear}</span>
            <ChevronDown className={cn('size-3.5 opacity-60 transition-transform', view === 'years' && 'rotate-180')} />
          </Button>
        </div>

        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={nextLabel}
          onClick={handleNextNav}
          disabled={isNextDisabled}
          className="size-8 shrink-0 border-border/60 bg-foreground/5 text-foreground hover:bg-foreground/10"
        >
          <ChevronRight className="size-4" />
        </Button>
      </div>

      {/* Calendar Body: Days, Months, or Years */}
      {view === 'days' && (
        <Calendar
          mode="single"
          month={displayMonth}
          onMonthChange={onDisplayMonthChange}
          selected={selected}
          onSelect={d => {
            if (d && !isDateDisabled(d)) {
              onSelectDate(d);
            }
          }}
          disabled={isDateDisabled}
          className="p-3 pt-2"
          classNames={{
            months: 'flex flex-col',
            month: 'flex flex-col gap-2',
            caption: 'hidden',
            table: 'w-full border-collapse',
            head_row: 'grid grid-cols-7 gap-1',
            head_cell: 'text-center text-xs font-medium text-muted-foreground py-1',
            row: 'grid grid-cols-7 gap-1 mt-1',
            cell: 'relative p-0 text-center text-sm flex items-center justify-center',
            day: cn(
              buttonVariants({ variant: 'ghost' }),
              isCompact ? 'size-8' : 'size-10',
              'p-0 font-normal tabular-nums rounded-lg aria-selected:opacity-100',
            ),
            day_selected:
              'bg-theme-cyan-btn text-primary-foreground font-semibold hover:bg-theme-cyan-btn-hover hover:text-primary-foreground focus:bg-theme-cyan-btn focus:text-primary-foreground shadow-sm shadow-theme-cyan/25',
            day_today: 'border border-theme-cyan/50 bg-theme-cyan/10 text-theme-cyan font-semibold',
            day_outside: 'day-outside text-muted-foreground/45 aria-selected:text-primary-foreground',
            day_disabled: 'text-muted-foreground/35 opacity-40 line-through pointer-events-none',
          }}
          components={{ Caption: () => null }}
        />
      )}

      {view === 'months' && (
        <div className="grid grid-cols-3 gap-2 p-3" role="group" aria-label={t('datePicker.selectMonth')}>
          {months.map(m => {
            const isCurrentViewed = m.index === currentMonth;
            const isThisMonth = currentYear === today.getFullYear() && m.index === today.getMonth();
            return (
              <Button
                key={m.index}
                type="button"
                variant="ghost"
                size="sm"
                aria-pressed={isCurrentViewed}
                onClick={() => {
                  onDisplayMonthChange(new Date(currentYear, m.index, 1));
                  setView('days');
                }}
                className={cn(
                  'h-10 capitalize font-medium',
                  isCurrentViewed &&
                    'bg-theme-cyan-btn text-primary-foreground hover:bg-theme-cyan-btn-hover font-semibold',
                  !isCurrentViewed && isThisMonth && 'border border-theme-cyan/50 bg-theme-cyan/10 text-theme-cyan',
                )}
              >
                {m.label}
              </Button>
            );
          })}
        </div>
      )}

      {view === 'years' && (
        <div className="grid grid-cols-3 gap-2 p-3" role="group" aria-label={t('datePicker.selectYear')}>
          {years.map(year => {
            const isCurrentViewed = year === currentYear;
            const isThisYear = year === today.getFullYear();
            return (
              <Button
                key={year}
                type="button"
                variant="ghost"
                size="sm"
                aria-pressed={isCurrentViewed}
                onClick={() => {
                  onDisplayMonthChange(new Date(year, currentMonth, 1));
                  setView('days');
                }}
                className={cn(
                  'h-10 tabular-nums font-medium',
                  isCurrentViewed &&
                    'bg-theme-cyan-btn text-primary-foreground hover:bg-theme-cyan-btn-hover font-semibold',
                  !isCurrentViewed && isThisYear && 'border border-theme-cyan/50 bg-theme-cyan/10 text-theme-cyan',
                )}
              >
                {year}
              </Button>
            );
          })}
        </div>
      )}

      {/* Footer Quick Actions */}
      <div className="flex items-center justify-between gap-2 border-t border-border/60 px-3 py-2.5">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={todayDisabled}
          onClick={() => {
            onDisplayMonthChange(new Date(today.getFullYear(), today.getMonth(), 1));
            onSelectDate(today);
          }}
          className="h-8 gap-1.5 px-2.5 text-xs font-medium text-theme-cyan hover:bg-theme-cyan/10 hover:text-theme-cyan"
        >
          <CalendarCheck className="size-3.5" />
          {t('datePicker.jumpToToday')}
        </Button>

        {!isCompact && onClose && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            className="h-8 px-3 text-xs border-border bg-foreground/5 text-foreground hover:bg-foreground/10"
          >
            {t('datePicker.done')}
          </Button>
        )}
      </div>
    </div>
  );
}
