import React, { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { Input } from '@/components/primitives/input';
import { Button } from '@/components/primitives/button';
import { useI18n } from '@/i18n';

export interface SearchFilterProps {
  value: string;
  onChange: (value: string) => void;
  className?: string;
}

export function SearchFilter({ value, onChange, className }: SearchFilterProps) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(value);
  const isComposingRef = useRef(false);
  const lastEmittedRef = useRef(value);

  useEffect(() => {
    if (isComposingRef.current) return;
    if (value !== lastEmittedRef.current) {
      lastEmittedRef.current = value;
      setDraft(value);
    }
  }, [value]);

  function emitChange(nextValue: string) {
    if (nextValue === lastEmittedRef.current && nextValue === value) return;
    lastEmittedRef.current = nextValue;
    onChange(nextValue);
  }

  function handleChange(nextValue: string) {
    if (isComposingRef.current) {
      setDraft(nextValue);
      return;
    }
    const normalized = nextValue.trim() === '' ? '' : nextValue;
    setDraft(normalized);
    emitChange(normalized);
  }

  function handleClear() {
    isComposingRef.current = false;
    setDraft('');
    lastEmittedRef.current = '';
    onChange('');
  }

  return (
    <div className={`relative flex items-center w-full sm:w-auto sm:min-w-56 sm:max-w-80 ${className ?? ''}`}>
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-theme-cyan pointer-events-none" />
      <Input
        type="text"
        value={draft}
        onChange={e => handleChange(e.target.value)}
        onCompositionStart={() => {
          isComposingRef.current = true;
        }}
        onCompositionEnd={e => {
          isComposingRef.current = false;
          const composed = e.currentTarget.value;
          const normalized = composed.trim() === '' ? '' : composed;
          setDraft(normalized);
          emitChange(normalized);
        }}
        placeholder={t('transactions.searchPlaceholder')}
        aria-label={t('transactions.searchPlaceholder')}
        className="h-9 pl-9 pr-8 bg-foreground/5 border-border hover:border-border/80 focus:border-theme-cyan rounded-lg text-sm text-foreground placeholder:text-muted-foreground transition-colors"
      />
      {draft && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleClear}
          className="absolute right-1 top-1/2 -translate-y-1/2 h-7 w-7 p-0 text-muted-foreground hover:text-foreground cursor-pointer"
          title={t('search.clear')}
          aria-label={t('search.clear')}
        >
          <X className="w-3.5 h-3.5" />
        </Button>
      )}
    </div>
  );
}
