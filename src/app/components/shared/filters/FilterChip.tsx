import { forwardRef } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from '@/components/primitives/button';
import { cn } from '@/lib/utils';

export type FilterChipProps = React.ComponentPropsWithoutRef<typeof Button> & {
  active?: boolean;
  label: React.ReactNode;
};

export const FilterChip = forwardRef<HTMLButtonElement, FilterChipProps>(
  ({ active, label, className, ...props }, ref) => {
    return (
      <Button
        ref={ref}
        variant="outline"
        className={cn(
          'rounded-full border-border bg-foreground/5 text-foreground hover:bg-foreground/10 group data-[state=open]:bg-foreground/10',
          active &&
            'border-theme-cyan/40 bg-theme-cyan/10 text-theme-cyan hover:bg-theme-cyan/20 data-[state=open]:bg-theme-cyan/20',
          className,
        )}
        {...props}
      >
        {label}
        <ChevronDown className="ml-1 h-4 w-4 shrink-0 transition-transform duration-200 group-data-[state=open]:rotate-180" />
      </Button>
    );
  },
);
FilterChip.displayName = 'FilterChip';
