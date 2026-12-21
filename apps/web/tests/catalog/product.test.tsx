import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ProductCard } from '@/components/features/catalog/product-card';
import { ProductCardSkeleton } from '@/components/features/catalog/product-card-skeleton';
import { PriceTag } from '@/components/ui/price-tag';

type ProductStatus = 'ACTIVE' | 'DRAFT' | 'ARCHIVED';

const baseProduct = {
  id: '0192a0b0-c0d0-7a7a-8a8a-9a9a9a9a9a9a',
  merchantId: '0192a0b0-c0d0-7a7a-8a8a-8a8a8a8a8a8a',
  categoryId: null,
  title: 'Running Shoes',
  slug: 'running-shoes',
  description: null,
  status: 'ACTIVE' as ProductStatus,
  attributes: {},
  searchVersion: 0,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

describe('ProductCard', () => {
  it('renders title, status badge and links to product detail', () => {
    const { container } = render(<ProductCard product={baseProduct} />);
    expect(container.textContent).toContain('Running Shoes');
    expect(container.textContent).toContain('Active');
    const link = screen.getByRole('link', { name: /Running Shoes/i });
    expect(link.getAttribute('href')).toBe(`/products/${baseProduct.id}`);
  });

  it('shows Draft badge for draft products', () => {
    const { container } = render(
      <ProductCard product={{ ...baseProduct, status: 'DRAFT' } as never} />,
    );
    expect(container.textContent).toContain('Draft');
  });
});

describe('ProductCardSkeleton', () => {
  it('renders skeleton shape', () => {
    const { container } = render(<ProductCardSkeleton />);
    expect(container.textContent).not.toContain('Running Shoes');
    expect(document.querySelector('.bg-muted')).not.toBeNull();
  });
});

describe('PriceTag', () => {
  it('formats price and optional compare-at', () => {
    const { container } = render(
      <PriceTag
        price={{ amountMinor: 150000, currency: 'PKR' }}
        compareAt={{ amountMinor: 200000, currency: 'PKR' }}
      />,
    );
    expect(container.textContent).toContain('1,500');
    expect(container.textContent).toContain('2,000');
  });
});
