function toIso(value: Date | string | null): string {
  if (value == null) return '';
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function presentInventoryItem(item: unknown) {
  return {
    variantId: (item as { variantId: string }).variantId,
    merchantId: (item as { merchantId: string }).merchantId,
    onHand: (item as { onHand: number }).onHand,
    reserved: (item as { reserved: number }).reserved,
    available: (item as { onHand: number }).onHand - (item as { reserved: number }).reserved,
    lowStockThreshold: (item as { lowStockThreshold: number | null }).lowStockThreshold,
    version: (item as { version: number }).version,
    createdAt: toIso((item as { createdAt: Date | string }).createdAt),
    updatedAt: toIso((item as { updatedAt: Date | string }).updatedAt),
  };
}

export function presentStockMovement(movement: unknown) {
  return {
    id: (movement as { id: string }).id,
    variantId: (movement as { variantId: string }).variantId,
    merchantId: (movement as { merchantId: string }).merchantId,
    delta: (movement as { delta: number }).delta,
    reason: (movement as { reason: 'RECEIVE' | 'SALE' | 'ADJUSTMENT' | 'CANCELLATION' }).reason,
    refType: (movement as { refType: string | null }).refType,
    refId: (movement as { refId: string | null }).refId,
    actorId: (movement as { actorId: string | null }).actorId,
    createdAt: toIso((movement as { createdAt: Date | string }).createdAt),
    updatedAt: toIso((movement as { updatedAt: Date | string }).updatedAt),
  };
}
