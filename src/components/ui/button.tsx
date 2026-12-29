import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'group inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm font-semibold transition-all duration-200 ease-out active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 cursor-pointer',
  {
    variants: {
      variant: {
        default:
          'bg-[#232A60] text-white shadow-[0_6px_18px_-8px_rgba(35,42,96,0.55)] hover:bg-[#191F4A] hover:shadow-[var(--shadow-glow)] hover:-translate-y-[1px]',
        blush:
          'bg-[#F4C8DB] text-[#14193D] shadow-[0_6px_18px_-8px_rgba(244,200,219,0.7)] hover:bg-[#EEB6CE] hover:-translate-y-[1px]',
        secondary: 'bg-[#FBEAF2] text-[#232A60] hover:bg-[#F4C8DB]/70 hover:-translate-y-[1px]',
        outline:
          'border border-[#CBD1E5] bg-white text-[#14193D] hover:border-[#232A60] hover:bg-[#F3F5FB] hover:text-[#232A60]',
        ghost: 'text-[#14193D] hover:bg-[#F0F2F9] hover:text-[#232A60]',
        destructive:
          'bg-destructive text-destructive-foreground shadow-xs hover:bg-[#991b14] hover:-translate-y-[1px]',
        link: 'text-[#232A60] underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-10 px-5 py-2',
        sm: 'h-8.5 px-3.5 text-xs',
        lg: 'h-12 px-7 text-base',
        icon: 'h-10 w-10 rounded-full',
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
