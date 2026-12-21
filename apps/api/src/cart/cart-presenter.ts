function toIso(value: Date | string | null): string {
  if (value == null) return '';
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function presentCartItem(item: unknown) {
  return {
    id: (item as { id: string }).id,
    cartId: (item as { cartId: string }).cartId,
    variantId: (item as { variantId: string }).variantId,
    quantity: (item as { quantity: number }).quantity,
    priceWhenAddedMinor: Number((item as { priceWhenAddedMinor: number | bigint }).priceWhenAddedMinor),
    createdAt: toIso((item as { createdAt: Date | string }).createdAt),
    updatedAt: toIso((item as { updatedAt: Date | string }).updatedAt),
  };
}

export function presentCart(cart: unknown) {
  return {
    id: (cart as { id: string }).id,
    userId: (cart as { userId: string | null }).userId,
    // Never echo the guest credential in API responses. The server issues it
    // via POST /cart/guest-token; clients present it as a header.
    guestToken: null as string | null,
    createdAt: toIso((cart as { createdAt: Date | string }).createdAt),
    updatedAt: toIso((cart as { updatedAt: Date | string }).updatedAt),
  };
}
