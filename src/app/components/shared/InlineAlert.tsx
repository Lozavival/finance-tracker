import * as React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export type InlineAlertVariant = 'warning' | 'info' | 'destructive' | 'success';

export type InlineAlertProps = {
  variant?: InlineAlertVariant;
  icon?: LucideIcon | false;
  children: React.ReactNode;
  className?: string;
};

const variantStyles: Record<
  InlineAlertVariant,
  {
    container: string;
    iconColor: string;
    defaultIcon: LucideIcon;
  }
> = {
  warning: {
    container: 'border-theme-orange/30 bg-theme-orange/10 text-theme-orange',
    iconColor: 'text-theme-orange',
    defaultIcon: AlertCircle,
  },
  info: {
    container: 'border-theme-cyan/30 bg-theme-cyan/10 text-theme-cyan',
    iconColor: 'text-theme-cyan',
    defaultIcon: Info,
  },
  destructive: {
    container: 'border-destructive/30 bg-destructive/10 text-destructive',
    iconColor: 'text-destructive',
    defaultIcon: AlertTriangle,
  },
  success: {
    container: 'border-theme-green/30 bg-theme-green/10 text-theme-green',
    iconColor: 'text-theme-green',
    defaultIcon: CheckCircle2,
  },
};

export function InlineAlert({ variant = 'warning', icon, children, className }: InlineAlertProps) {
  const current = variantStyles[variant];
  const IconComponent = icon === false ? null : (icon ?? current.defaultIcon);

  return (
    <div className={cn('flex items-start gap-2.5 rounded-lg border p-3 text-xs', current.container, className)}>
      {IconComponent && <IconComponent className={cn('w-4 h-4 flex-shrink-0 mt-0.5', current.iconColor)} />}
      <div className="flex-1 leading-relaxed">{children}</div>
    </div>
  );
}
