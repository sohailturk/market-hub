'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { MapPin, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { AddressForm } from '@/components/features/checkout/address-form';
import { OrderSummary } from '@/components/features/checkout/order-summary';
import { useCart } from '@/lib/query/hooks/cart';
import { useAddresses, useCheckout } from '@/lib/query/hooks/checkout';
import { useSession } from '@/lib/query/hooks/use-session';
import { ApiError } from '@/lib/api/errors';
import { errorMessage } from '@/lib/api/client';
import type { AddressResponse } from '@markethub/contracts';

/**
 * Checkout (M7): pick or add a shipping address, review the server-priced
 * summary, and place the order. One Idempotency-Key is generated per
 * attempt and reused across retries; it rotates only after a successful
 * order or when the cart contents change.
 */
export default function CheckoutPage() {
  const router = useRouter();
  const { data: session, isPending: sessionPending } = useSession();
  const signedIn = !!session?.user;
  const cartQuery = useCart(undefined, { enabled: signedIn });
  const addressesQuery = useAddresses(signedIn);
  const checkoutMutation = useCheckout();

  const [pickedAddressId, setPickedAddressId] = React.useState<string | null>(
    null,
  );
  const [showAddressForm, setShowAddressForm] = React.useState(false);

  const idempotencyKeyRef = React.useRef<string>(crypto.randomUUID());
  const cartSignatureRef = React.useRef<string | null>(null);

  const items = cartQuery.data?.items ?? [];
  const addresses = addressesQuery.data?.items ?? [];

  // The effective selection: the user's pick when it still exists,
  // otherwise the default address (derived, not synced through an effect).
  const selectedAddressId =
    pickedAddressId && addresses.some((a) => a.id === pickedAddressId)
      ? pickedAddressId
      : (addresses.find((a) => a.isDefault)?.id ?? addresses[0]?.id ?? null);

  // Rotate the idempotency key when the cart contents change between
  // attempts, so a changed cart is never replayed as the previous order.
  const cartSignature = items
    .map((item) => `${item.variantId}:${item.quantity}`)
    .join('|');
  React.useEffect(() => {
    if (
      cartSignatureRef.current !== null &&
      cartSignatureRef.current !== cartSignature
    ) {
      idempotencyKeyRef.current = crypto.randomUUID();
    }
    cartSignatureRef.current = cartSignature;
  }, [cartSignature]);

  function handleAddressCreated(address: AddressResponse) {
    setPickedAddressId(address.id);
    setShowAddressForm(false);
  }

  function handlePlaceOrder() {
    if (!selectedAddressId || checkoutMutation.isPending) return;
    checkoutMutation.mutate(
      { addressId: selectedAddressId, idempotencyKey: idempotencyKeyRef.current },
      {
        onSuccess: (data) => {
          router.push(`/checkout/success?orderId=${data.order.id}`);
        },
      },
    );
  }

  const loading =
    sessionPending || (signedIn && (cartQuery.isPending || addressesQuery.isPending));
  const cartError = signedIn ? cartQuery.error : null;
  const addressesError = signedIn ? addressesQuery.error : null;
  const checkoutError = checkoutMutation.error;
  const checkoutRequestId =
    checkoutError instanceof ApiError ? checkoutError.requestId : undefined;

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <h1 className="mb-8 text-2xl font-semibold leading-tight tracking-tight md:text-3xl">
        Checkout
      </h1>

      {(cartError || addressesError) && !loading && (
        <div className="mb-6 rounded-lg bg-rose-50 p-4 text-sm text-rose-700" role="alert">
          <p>{errorMessage(cartError ?? addressesError)}</p>
          <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => { void cartQuery.refetch(); void addressesQuery.refetch(); }}>
            Try again
          </Button>
        </div>
      )}

      {loading ? (
        <div className="grid gap-8 lg:grid-cols-3" aria-busy="true">
          <div className="space-y-4 lg:col-span-2">
            <Skeleton className="h-40 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
          <Skeleton className="h-64 w-full" />
        </div>
      ) : !signedIn ? (
        <Card className="mx-auto max-w-md">
          <CardHeader>
            <CardTitle>Sign in to check out</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Your cart is saved. Sign in to choose a delivery address and
              place your order.
            </p>
            <Button
              className="w-full"
              onClick={() => router.push('/login?next=%2Fcheckout')}
            >
              Sign in
            </Button>
          </CardContent>
        </Card>
      ) : items.length === 0 && !cartQuery.isPending ? (
        <Card className="mx-auto max-w-md">
          <CardHeader>
            <CardTitle>Your cart is empty</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Add something you like from the catalogue, then come back to
              check out.
            </p>
            <Button
              className="w-full"
              onClick={() => router.push('/products')}
            >
              Browse products
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid items-start gap-8 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <MapPin className="h-5 w-5" aria-hidden="true" />
                  Delivery address
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {addresses.length > 0 && (
                  <ul className="space-y-2">
                    {addresses.map((address) => (
                      <li key={address.id}>
                        <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-zinc-200 p-3 hover:bg-accent">
                          <input
                            type="radio"
                            name="shipping-address"
                            className="mt-1 h-4 w-4 accent-teal-700"
                            checked={selectedAddressId === address.id}
                            onChange={() => setPickedAddressId(address.id)}
                          />
                          <span className="text-sm">
                            <span className="font-medium">
                              {address.recipientName}
                            </span>
                            {address.isDefault && (
                              <span className="ml-2 rounded-full bg-teal-50 px-2 py-0.5 text-xs font-medium text-teal-800">
                                Default
                              </span>
                            )}
                            <span className="block text-muted-foreground">
                              {address.line1}
                              {address.line2 ? `, ${address.line2}` : ''},{' '}
                              {address.city}, {address.province}{' '}
                              {address.postalCode ?? ''} · {address.country}
                            </span>
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                )}

                {showAddressForm ? (
                  <AddressForm
                    onCreated={handleAddressCreated}
                    onCancel={() => setShowAddressForm(false)}
                  />
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setShowAddressForm(true)}
                  >
                    <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
                    Add a new address
                  </Button>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Place your order</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Placing your order reserves your items for 15 minutes
                  while payment completes. You will only be charged the
                  total shown here.
                </p>
                {checkoutError && (
                  <div
                    className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700"
                    role="alert"
                  >
                    <p>{errorMessage(checkoutError)}</p>
                    {checkoutRequestId && (
                      <p className="mt-1 text-xs">
                        Request id: {checkoutRequestId}
                      </p>
                    )}
                  </div>
                )}
                <Button
                  type="button"
                  size="lg"
                  className="w-full"
                  disabled={
                    !selectedAddressId ||
                    items.length === 0 ||
                    checkoutMutation.isPending
                  }
                  isLoading={checkoutMutation.isPending}
                  onClick={handlePlaceOrder}
                >
                  {checkoutMutation.isPending
                    ? 'Placing your order…'
                    : 'Place order'}
                </Button>
                {!selectedAddressId && (
                  <p className="text-xs text-muted-foreground">
                    Choose or add a delivery address to place your order.
                  </p>
                )}
              </CardContent>
            </Card>
          </div>

          <Card className="lg:sticky lg:top-24">
            <CardHeader>
              <CardTitle>Order summary</CardTitle>
            </CardHeader>
            <CardContent>
              <OrderSummary items={items} />
              <p className="mt-4 text-xs text-muted-foreground">
                Not ready yet?{' '}
                <Link href="/products" className="text-primary underline">
                  Continue shopping
                </Link>
              </p>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
