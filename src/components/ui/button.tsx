import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'group inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-medium transition-all duration-200 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 cursor-pointer',
  {
    variants: {
      variant: {
        default:
          'bg-gradient-to-r from-[#073b3a] to-[#087e75] text-white shadow-[0_4px_14px_-4px_rgba(7,59,58,0.45)] hover:from-[#063130] hover:to-[#076c64] hover:shadow-[var(--shadow-glow)] hover:-translate-y-[1px]',
        secondary:
          'bg-secondary text-secondary-foreground hover:bg-[#d2f2ea] hover:-translate-y-[1px]',
        outline:
          'border border-border bg-card/90 text-foreground shadow-[0_1px_2px_rgba(7,59,58,0.04)] hover:border-[#19c6b0]/60 hover:bg-secondary/70 hover:text-primary',
        ghost: 'text-foreground hover:bg-secondary/80 hover:text-primary',
        destructive:
          'bg-destructive text-destructive-foreground shadow-xs hover:bg-[#991b14] hover:-translate-y-[1px]',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-10 px-4 py-2',
        sm: 'h-8.5 rounded-lg px-3 text-xs',
        lg: 'h-11 rounded-xl px-6 text-base',
        icon: 'h-10 w-10',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />
    );
  },
);
Button.displayName = 'Button';

// eslint-disable-next-line react-refresh/only-export-components
export { Button, buttonVariants };
