import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap transition-colors',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-primary text-primary-foreground',
        mint: 'border-[#bae9dd] bg-secondary text-primary',
        accent: 'border-[#19c6b0]/40 bg-[#19c6b0]/15 text-[#073b3a]',
        outline: 'border-border bg-card/90 text-foreground',
        warning: 'border-[#f7d9b5] bg-[#fef4e6] text-[#8a3a06]',
        destructive: 'border-[#f3c6c2] bg-[#fef1f0] text-[#9b1c1c]',
        info: 'border-[#bfdcf0] bg-[#edf6fc] text-[#0b4b68]',
        muted: 'border-border bg-muted text-muted-foreground',
      },
    },
    defaultVariants: {
      variant: 'mint',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

// eslint-disable-next-line react-refresh/only-export-components
export { Badge, badgeVariants };
