import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 text-xs font-semibold whitespace-nowrap transition-colors',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-[#232A60] text-white',
        mint: 'border-[#B5E2C3] bg-[#E8F6EC] text-[#144329]',
        accent: 'border-[#F4C8DB] bg-[#FBEAF2] text-[#232A60]',
        yellow: 'border-[#EED860] bg-[#FDF5C5] text-[#4E3B00]',
        sky: 'border-[#B8D4F8] bg-[#EBF3FE] text-[#1A3D6E]',
        outline: 'border-[#CBD1E5] bg-white text-[#14193D]',
        warning: 'border-[#f7d9b5] bg-[#fef4e6] text-[#8a3a06]',
        destructive: 'border-[#f3c6c2] bg-[#fef1f0] text-[#9b1c1c]',
        info: 'border-[#B8D4F8] bg-[#EBF3FE] text-[#1A3D6E]',
        muted: 'border-[#DFE3F0] bg-[#F0F2F9] text-[#565C80]',
      },
    },
    defaultVariants: {
      variant: 'accent',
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
