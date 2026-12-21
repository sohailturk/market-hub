import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

afterEach(() => cleanup());

const hoisted = vi.hoisted(() => ({
  detail: null as Record<string, unknown> | null,
  listItems: [] as Array<Record<string, unknown>>,
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useParams: () => ({ id: 'order-1' }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/lib/api/checkout', () => ({
  checkoutApi: {
    listOrders: async () => ({ items: hoisted.listItems, nextCursor: null }),
  },
}));

vi.mock('@/lib/query/hooks/use-session', () => ({
  useSession: () => ({
    data: { user: { id: 'user-1', email: 'buyer@example.com' } },
    isPending: false,
  }),
}));

vi.mock('@/lib/query/hooks/checkout', () => ({
  useOrders: () => ({
    data: { items: hoisted.listItems, nextCursor: null },
    isPending: false,
    error: null,
    refetch: vi.fn(),
  }),
  useOrder: () => ({
    data: hoisted.detail ? { order: hoisted.detail } : undefined,
    isPending: false,
    error: null,
    refetch: vi.fn(),
  }),
}));

const shippingAddress = {
  recipientName: 'Test Buyer',
  phone: '03001234567',
  line1: '1 Main Street',
  line2: null,
  city: 'Karachi',
  province: 'Sindh',
  postalCode: null,
  country: 'PK',
};

function detailOrder(overrides: Record<string, unknown> = {}) {
  const expiresAt = new Date(Date.now() + 14.5 * 60 * 1000).toISOString();
  return {
    id: 'order-1',
    orderNumber: 'MH-10001',
    customerId: 'user-1',
    status: 'PAID',
    currency: 'PKR',
    subtotalMinor: 200000,
    shippingMinor: 0,
    discountMinor: 0,
    totalMinor: 200000,
    shippingAddress,
    placedAt: new Date().toISOString(),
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
      providerPaymentId: 'fake_abc',
      status: 'SUCCEEDED',
      amountMinor: 200000,
      currency: 'PKR',
      failureCode: null,
    },
    ...overrides,
  };
}

import OrdersPage from '@/app/(customer)/orders/page';
import OrderDetailPage from '@/app/(customer)/orders/[id]/page';

function renderOrdersPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <OrdersPage />
    </QueryClientProvider>,
  );
}

describe('OrdersPage', () => {
  it('lists orders with links to their detail pages', async () => {
    hoisted.listItems = [detailOrder()];
    renderOrdersPage();

    const link = await screen.findByRole('link', { name: /View order MH-10001/ });
    expect(link.getAttribute('href')).toBe('/orders/order-1');
    expect(document.body.textContent).toContain('MH-10001');
    expect(document.body.textContent).toContain('Paid');
  });

  it('shows an empty state with a browse action', async () => {
    hoisted.listItems = [];
    renderOrdersPage();
    expect(await screen.findByText('No orders yet')).toBeTruthy();
  });
});

describe('OrderDetailPage', () => {
  it('shows paid order with succeeded payment and no hold timer', () => {
    hoisted.detail = detailOrder();
    render(<OrderDetailPage />);

    expect(
      screen.getByRole('heading', { name: /Order MH-10001/ }),
    ).toBeTruthy();
    expect(document.body.textContent).toContain('Alpha Widget');
    expect(document.body.textContent).toContain('Succeeded');
    expect(screen.queryByRole('timer')).toBeNull();
  });

  it('shows the hold timer while payment is pending', () => {
    hoisted.detail = detailOrder({
      status: 'PENDING_PAYMENT',
      payment: {
        id: 'payment-1',
        orderId: 'order-1',
        provider: 'FAKE',
        providerPaymentId: 'fake_abc',
        status: 'PENDING',
        amountMinor: 200000,
        currency: 'PKR',
        failureCode: null,
      },
    });
    render(<OrderDetailPage />);

    expect(screen.getByRole('timer')).toBeTruthy();
    expect(document.body.textContent).toContain('Pending payment');
    expect(document.body.textContent).toContain('Pending');
  });
});
