'use client';

import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-primary text-primary-foreground',
        secondary: 'border-transparent bg-zinc-100 text-zinc-900',
        destructive:
          'border-transparent bg-rose-50 text-rose-700 border-rose-100',
        outline: 'text-zinc-900 border-zinc-200',
        success: 'border-transparent bg-emerald-50 text-emerald-800 border-emerald-100',
        warning: 'border-transparent bg-amber-50 text-amber-800 border-amber-100',
        info: 'border-transparent bg-sky-50 text-sky-800 border-sky-100',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  );
}
