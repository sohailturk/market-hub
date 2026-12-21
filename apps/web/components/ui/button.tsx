'use client';

import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center rounded-lg text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground hover:bg-teal-800 active:bg-teal-900 shadow-sm',
        secondary:
          'bg-zinc-100 text-zinc-900 hover:bg-zinc-200 active:bg-zinc-300',
        outline:
          'border border-input bg-transparent hover:bg-accent hover:text-primary',
        ghost:
          'hover:bg-accent hover:text-primary text-zinc-900',
        destructive:
          'bg-destructive text-destructive-foreground hover:bg-rose-700 active:bg-rose-800',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        sm: 'h-8 px-3 text-xs',
        default: 'h-10 px-4 py-2',
        lg: 'h-11 px-8 text-lg',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  isLoading?: boolean;
}

export function Button({
  className,
  variant,
  size,
  isLoading,
  disabled,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type="button"
      className={cn(buttonVariants({ variant, size, className }), disabled && 'disabled')}
      disabled={disabled || isLoading}
      aria-busy={isLoading || undefined}
      {...props}
    >
      {isLoading ? (
        <>
          <svg
            className="mr-2 h-4 w-4 animate-spin"
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
          >
            <circle
              className="text-primary"
              cx="12"
              cy="12"
              r="1"
              stroke="currentColor"
              strokeWidth="4"
            />
          </svg>
          {children}
        </>
      ) : (
        children
      )}
    </button>
  );
}
