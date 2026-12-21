'use client';

import Link from 'next/link';
import type { ProductResponse } from '@markethub/contracts';
import { getStatusStyle } from '@/lib/status';
import { Badge } from '@/components/ui/badge';

export interface ProductCardProps {
  product: ProductResponse;
}

export function ProductCard({ product }: ProductCardProps) {
  const style = getStatusStyle(product.status);
  return (
    <Link
      href={`/products/${product.id}`}
      className="group block rounded-xl border bg-card overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      <div className="aspect-square bg-muted relative">
        {/* Image reserved (M5 files). Placeholder box with no layout shift. */}
        <div className="absolute inset-0 flex items-center justify-center text-xs text-muted-foreground">
          Image
        </div>
        {product.status !== 'ACTIVE' && (
          <span className="absolute top-2 left-2 z-10 rounded-full bg-zinc-900/90 px-2 py-0.5 text-xs text-white">
            {style.label}
          </span>
        )}
      </div>
      <div className="p-3">
        <h3 className="text-sm font-medium line-clamp-2 group-hover:text-primary transition-colors">
          {product.title}
        </h3>
        <Badge
          variant="secondary"
          className={`${style.bg} ${style.text} border ${style.border}`}
        >
          {style.label}
        </Badge>
      </div>
    </Link>
  );
}
