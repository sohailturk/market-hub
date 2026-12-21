'use client';

import * as React from 'react';
import { Skeleton } from '@/components/ui/skeleton';

export function ProductCardSkeleton() {
  return (
    <div className="rounded-xl border bg-card overflow-hidden">
      <div className="aspect-square bg-muted">
        <Skeleton className="h-full w-full opacity-100 border-none animate-none" />
      </div>
      <div className="p-3">
        <Skeleton className="h-5 w-3/4 mb-2" />
        <Skeleton className="h-5 w-1/3" />
      </div>
    </div>
  );
}
