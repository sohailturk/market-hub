'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { ShoppingCart } from 'lucide-react';
import { useSession } from '@/lib/query/hooks/use-session';
import { useCart } from '@/lib/query/hooks/cart';
import { useUiStore } from '@/stores/ui-store';
import { useGuestTokenStore } from '@/stores/guest-token-store';
import { CartDrawer } from '@/components/features/cart/cart-drawer';

export function StorefrontHeader() {
  const { data: session, isPending: sessionPending } = useSession();
  const { cartOpen, setCartOpen } = useUiStore();
  const isAuthenticated = !!session?.user;
  const { token: guestToken, issueToken, getToken } = useGuestTokenStore();
  const effectiveGuestToken = isAuthenticated ? undefined : (guestToken ?? undefined);

  // Initialize guest token for unauthenticated users only after the session
  // query settles; issuing one while the session is still loading would give
  // every signed-in visitor a stray guest token.
  useEffect(() => {
    if (sessionPending || isAuthenticated) {
      return;
    }
    const token = getToken();
    if (!token) {
      issueToken().catch(() => undefined);
    }
  }, [isAuthenticated, sessionPending, issueToken, getToken]);

  const cartEnabled = !sessionPending && (isAuthenticated || !!effectiveGuestToken);
  const { data: cart } = useCart(effectiveGuestToken, {
    enabled: cartEnabled,
  });
  const itemCount = cart?.items.reduce((sum, i) => sum + i.quantity, 0) ?? 0;

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-zinc-200 bg-background/80 backdrop-blur">
        <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex h-16 items-center justify-between">
            <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
              MarketHub
            </Link>
            <nav aria-label="Primary" className="hidden md:flex gap-6 text-sm font-medium text-zinc-600">
              <Link href="/" className="hover:text-zinc-900">Home</Link>
              <Link href="/products" className="hover:text-zinc-900">Products</Link>
            </nav>
            <div className="flex items-center gap-4">
              {!isAuthenticated ? (
                <>
                  <Link href="/login" className="text-sm font-medium text-zinc-600 hover:text-zinc-900">
                    Sign in
                  </Link>
                  <Link
                    href="/register"
                    className="inline-flex items-center justify-center rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm font-medium text-zinc-900 shadow-sm hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  >
                    Register
                  </Link>
                </>
              ) : (
                <Link href="/account" className="text-sm font-medium text-zinc-600 hover:text-zinc-900">
                  Account
                </Link>
              )}
              <button
                onClick={() => setCartOpen(true)}
                className="relative p-2 text-zinc-600 hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                aria-label={`View cart, ${itemCount} item${itemCount === 1 ? '' : 's'}`}
              >
                <ShoppingCart className="h-5 w-5" />
                {itemCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-[10px] text-primary-foreground font-medium">
                    {itemCount}
                  </span>
                )}
              </button>
            </div>
          </div>
        </div>
      </header>
      <CartDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        guestToken={effectiveGuestToken}
        enabled={cartEnabled}
      />
    </>
  );
}