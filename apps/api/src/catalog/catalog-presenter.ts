export function presentCategory(category: unknown) {
  return {
    id: (category as { id: string }).id,
    parentId: (category as { parentId: string | null }).parentId,
    name: (category as { name: string }).name,
    slug: (category as { slug: string }).slug,
    position: (category as { position: number }).position,
    archivedAt: (category as { archivedAt: Date | null }).archivedAt
      ? (category as { archivedAt: Date }).archivedAt.toISOString()
      : null,
    createdAt: (category as { createdAt: Date }).createdAt.toISOString(),
    updatedAt: (category as { updatedAt: Date }).updatedAt.toISOString(),
  };
}

export function presentProduct(product: unknown) {
  return {
    id: (product as { id: string }).id,
    merchantId: (product as { merchantId: string }).merchantId,
    categoryId: (product as { categoryId: string | null }).categoryId,
    title: (product as { title: string }).title,
    slug: (product as { slug: string }).slug,
    description: (product as { description: string | null }).description,
    status: (product as { status: string }).status,
    attributes: (product as { attributes: Record<string, unknown> }).attributes,
    searchVersion: (product as { searchVersion: number }).searchVersion,
    createdAt: (product as { createdAt: Date }).createdAt.toISOString(),
    updatedAt: (product as { updatedAt: Date }).updatedAt.toISOString(),
  };
}

export function presentProductVariant(variant: unknown) {
  const v = variant as {
    id: string;
    productId: string;
    merchantId: string;
    sku: string;
    options: Record<string, unknown>;
    priceMinor: number | bigint;
    compareAtMinor: number | bigint | null;
    currency: string;
    weightGrams: number | null;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
    stock?: { onHand: number; reserved: number } | null;
  };
  const stock = v.stock;
  const availableQuantity = stock
    ? Math.max(0, stock.onHand - stock.reserved)
    : 0;
  return {
    id: v.id,
    productId: v.productId,
    merchantId: v.merchantId,
    sku: v.sku,
    options: v.options,
    priceMinor: Number(v.priceMinor),
    compareAtMinor: v.compareAtMinor == null ? null : Number(v.compareAtMinor),
    currency: v.currency,
    weightGrams: v.weightGrams,
    isActive: v.isActive,
    availableQuantity,
    createdAt: v.createdAt.toISOString(),
    updatedAt: v.updatedAt.toISOString(),
  };
}

export function presentProductImage(image: unknown) {
  return {
    id: (image as { id: string }).id,
    productId: (image as { productId: string }).productId,
    merchantId: (image as { merchantId: string }).merchantId,
    fileId: (image as { fileId: string }).fileId,
    position: (image as { position: number }).position,
    altText: (image as { altText: string | null }).altText,
    createdAt: (image as { createdAt: Date }).createdAt.toISOString(),
    updatedAt: (image as { updatedAt: Date }).updatedAt.toISOString(),
  };
}

export function presentProductDetail(product: unknown) {
  const merchant = (product as { merchant?: { id: string; name: string; slug: string; status: string } | null }).merchant;
  return {
    ...presentProduct(product),
    merchant: merchant
      ? { id: merchant.id, name: merchant.name, slug: merchant.slug, status: merchant.status }
      : null,
    variants: ((product as { variants?: unknown[] }).variants ?? []).map(presentProductVariant),
    images: ((product as { images?: unknown[] }).images ?? []).map(presentProductImage),
  };
}
