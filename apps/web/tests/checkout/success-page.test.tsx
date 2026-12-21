import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';

afterEach(() => cleanup());

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams('orderId=order-1'),
}));

const expiresAt = new Date(Date.now() + 14.5 * 60 * 1000).toISOString();

vi.mock('@/lib/query/hooks/checkout', () => ({
  useOrder: () => ({
    data: {
      order: {
        id: 'order-1',
        orderNumber: 'MH-10001',
        customerId: 'user-1',
        status: 'PENDING_PAYMENT',
        currency: 'PKR',
        subtotalMinor: 200000,
        shippingMinor: 0,
        discountMinor: 0,
        totalMinor: 200000,
        shippingAddress: {
          recipientName: 'Test Buyer',
          phone: '03001234567',
          line1: '1 Main Street',
          line2: null,
          city: 'Karachi',
          province: 'Sindh',
          postalCode: null,
          country: 'PK',
        },
        placedAt: new Date(Date.now() - 30 * 1000).toISOString(),
        expiresAt,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        merchantOrders: [
          {
            id: 'mo-1',
            orderId: 'order-1',
            merchantId: 'merchant-1',
            status: 'PENDING',
            subtotalMinor: 200000,
            shippingMinor: 0,
            commissionMinor: 20000,
            commissionBps: 1000,
            payoutMinor: 180000,
            carrier: null,
            trackingNumber: null,
            shippedAt: null,
            deliveredAt: null,
            items: [
              {
                id: 'oi-1',
                orderId: 'order-1',
                merchantOrderId: 'mo-1',
                merchantId: 'merchant-1',
                variantId: 'variant-1',
                productTitle: 'Alpha Widget',
                sku: 'A-SKU-1',
                options: {},
                unitPriceMinor: 100000,
                quantity: 2,
                lineTotalMinor: 200000,
              },
            ],
          },
        ],
        payment: {
          id: 'payment-1',
          orderId: 'order-1',
          provider: 'FAKE',
          providerPaymentId: null,
          status: 'PENDING',
          amountMinor: 200000,
          currency: 'PKR',
          failureCode: null,
        },
      },
    },
    isPending: false,
    error: null,
    refetch: vi.fn(),
  }),
}));

import CheckoutSuccessPage from '@/app/(customer)/checkout/success/page';

describe('CheckoutSuccessPage', () => {
  it('shows the order number, snapshot items and hold timer', () => {
    render(<CheckoutSuccessPage />);

    expect(document.body.textContent).toContain('MH-10001');
    expect(document.body.textContent).toContain('Alpha Widget');
    expect(document.body.textContent).toContain('Pending payment');

    const timer = screen.getByRole('timer');
    expect(timer.getAttribute('aria-label')).toMatch(/14:\d{2}/);
  });
});
