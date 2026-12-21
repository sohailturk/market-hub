import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

afterEach(() => cleanup());

const hoisted = vi.hoisted(() => ({
  mutate: vi.fn(),
  push: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: hoisted.push }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/lib/query/hooks/use-session', () => ({
  useSession: () => ({
    data: { user: { id: 'user-1', email: 'buyer@example.com' } },
    isPending: false,
  }),
}));

vi.mock('@/lib/query/hooks/cart', () => ({
  useCart: () => ({
    data: {
      id: 'cart-1',
      userId: 'user-1',
      guestToken: null,
      items: [
        {
          id: 'item-1',
          cartId: 'cart-1',
          variantId: 'variant-1',
          quantity: 2,
          priceWhenAddedMinor: 100000,
          variant: {
            id: 'variant-1',
            sku: 'A-SKU-1',
            priceMinor: 100000,
            compareAtMinor: null,
            currency: 'PKR',
            isActive: true,
            productId: 'product-1',
          },
        },
      ],
    },
    isPending: false,
  }),
}));

vi.mock('@/lib/query/hooks/checkout', () => ({
  useAddresses: () => ({
    data: {
      items: [
        {
          id: 'address-1',
          userId: 'user-1',
          label: null,
          recipientName: 'Test Buyer',
          phone: '03001234567',
          line1: '1 Main Street',
          line2: null,
          city: 'Karachi',
          province: 'Sindh',
          postalCode: null,
          country: 'PK',
          isDefault: true,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    },
    isPending: false,
  }),
  useCheckout: () => ({
    mutate: hoisted.mutate,
    isPending: false,
    error: null,
  }),
  useOrder: () => ({ data: undefined, isPending: false, error: null }),
  useCreateAddress: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

import CheckoutPage from '@/app/(customer)/checkout/page';

describe('CheckoutPage', () => {
  it('shows the summary and places the order with a stable idempotency key', async () => {
    const user = userEvent.setup();
    render(<CheckoutPage />);

    expect(screen.getByText('Order summary')).toBeTruthy();
    expect(document.body.textContent).toContain('2,000');

    const placeOrder = screen.getByRole('button', { name: 'Place order' });
    expect(placeOrder).toBeTruthy();

    await user.click(placeOrder);
    await user.click(placeOrder);

    expect(hoisted.mutate).toHaveBeenCalledTimes(2);
    const firstVars = hoisted.mutate.mock.calls[0][0];
    const secondVars = hoisted.mutate.mock.calls[1][0];
    expect(firstVars.addressId).toBe('address-1');
    expect(firstVars.idempotencyKey).toBeTruthy();
    expect(firstVars.idempotencyKey).toBe(secondVars.idempotencyKey);
  });

  it('preselects the default address', () => {
    render(<CheckoutPage />);
    const radio = screen.getByRole('radio', { name: /Test Buyer/ });
    expect((radio as HTMLInputElement).checked).toBe(true);
  });
});
