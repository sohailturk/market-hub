/**
 * Query key factory. All query keys live here (AGENTS.md §5.4).
 */
export const keys = {
  session: ['session'] as const,
  auth: {
    me: ['auth', 'me'] as const,
  },
  merchants: {
    all: ['merchants'] as const,
    mine: ['merchants', 'mine'] as const,
    detail: (id: string) => ['merchants', 'detail', id] as const,
    members: (id: string) => ['merchants', 'members', id] as const,
  },
  products: {
    all: ['products'] as const,
    list: (filters: Record<string, unknown>) =>
      ['products', 'list', filters] as const,
    detail: (slug: string) => ['products', 'detail', slug] as const,
    category: (slug: string) => ['products', 'category', slug] as const,
  },
  cart: {
    all: ['cart'] as const,
    detail: (scope?: string) => ['cart', 'detail', scope ?? 'session'] as const,
  },
  addresses: {
    all: ['addresses'] as const,
  },
  orders: {
    all: ['orders'] as const,
    detail: (id: string) => ['orders', 'detail', id] as const,
  },
} as const;
