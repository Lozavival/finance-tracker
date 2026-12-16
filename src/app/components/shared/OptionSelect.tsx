import { Label } from '@/components/primitives/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/primitives/select';
import { logger } from '@/lib/logger';

const optionSelectLogger = logger.child('OptionSelect');

export type OptionEntry<T extends string = string> =
  | T
  | {
      value: T;
      label: string;
      icon?: React.ReactNode;
      customContent?: React.ReactNode;
    };

type OptionSelectProps<T extends string> = {
  label: string;
  value: T;
  options: readonly OptionEntry<T>[];
  onChange: (value: T) => void;
  error?: string;
  disabled?: boolean;
};

export function OptionSelect<T extends string>({
  label,
  value,
  options,
  onChange,
  error,
  disabled,
}: OptionSelectProps<T>) {
  const validOptions = options
    .map(option => {
      const isObj = typeof option === 'object' && option !== null;
      return {
        value: isObj ? option.value : option,
        label: isObj ? option.label : option,
        icon: isObj ? option.icon : null,
        customContent: isObj ? option.customContent : null,
      };
    })
    .filter(opt => {
      if (!opt.value) {
        optionSelectLogger.warn('Skipping option with empty value in OptionSelect', { label, optLabel: opt.label });
        return false;
      }
      return true;
    });

  return (
    <div className="space-y-2">
      <Label className="text-foreground">{label}</Label>
      <Select
        value={value}
        onValueChange={next => {
          if (next) onChange(next as T);
        }}
        disabled={disabled}
      >
        <SelectTrigger
          aria-label={label}
          aria-invalid={Boolean(error)}
          className="!h-11 border-border bg-foreground/5 text-foreground disabled:opacity-50"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="border-border bg-popover text-foreground">
          {validOptions.map(opt => (
            <SelectItem key={opt.value} value={opt.value} textValue={opt.label}>
              {opt.customContent ? (
                opt.customContent
              ) : (
                <div className="flex items-center gap-2">
                  {opt.icon}
                  <span>{opt.label}</span>
                </div>
              )}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {error && <div className="text-destructive text-sm">{error}</div>}
    </div>
  );
}
