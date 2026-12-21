import { z } from 'zod';

/**
 * Shared identity contracts (M2).
 *
 * These schemas define the request shapes accepted by the API and are the
 * source for inferred TypeScript types. The browser may mirror the same rules
 * for friendliness, but the server always parses the request again.
 */

const emailSchema = z
  .string()
  .trim()
  .max(320)
  .transform((value) => value.toLowerCase())
  .pipe(z.email());

const passwordSchema = z.string().min(8).max(128);
const opaqueTokenSchema = z.string().min(16).max(512);

export const registerSchema = z.object({
  fullName: z.string().trim().min(1).max(200),
  email: emailSchema,
  password: passwordSchema,
  phone: z.string().trim().min(1).max(32).optional(),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const verifyEmailRequestSchema = z.object({
  email: emailSchema,
});
export type VerifyEmailRequestInput = z.infer<typeof verifyEmailRequestSchema>;

export const verifyEmailSchema = z.object({
  token: opaqueTokenSchema,
});
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z.object({
  token: opaqueTokenSchema,
  newPassword: passwordSchema,
});
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const authUserSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  fullName: z.string(),
  phone: z.string().nullable(),
  platformRole: z.enum(['CUSTOMER', 'ADMIN']),
  emailVerifiedAt: z.string().nullable(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED', 'DISABLED']),
  createdAt: z.string(),
});
export type AuthUser = z.infer<typeof authUserSchema>;

export const authSessionSchema = z.object({
  user: authUserSchema,
});
export type AuthSession = z.infer<typeof authSessionSchema>;

/**
 * Shared merchant contracts (M3).
 *
 * These schemas define the request shapes accepted by the merchant API and
 * are the source for inferred TypeScript types. The server always parses the
 * request again.
 */

const slugSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message: 'slug must be lowercase alphanumeric with hyphens only',
  });

export const createMerchantSchema = z.object({
  slug: slugSchema,
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(1000).optional(),
  contactEmail: emailSchema,
  contactPhone: z.string().trim().min(1).max(32),
});
export type CreateMerchantInput = z.infer<typeof createMerchantSchema>;

export const updateMerchantSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(1000).optional(),
  contactEmail: emailSchema.optional(),
  contactPhone: z.string().trim().min(1).max(32).optional(),
});
export type UpdateMerchantInput = z.infer<typeof updateMerchantSchema>;

export const reviewMerchantSchema = z.object({
  status: z.enum(['APPROVED', 'REJECTED', 'SUSPENDED']),
  rejectionReason: z.string().trim().max(1000).optional(),
});
export type ReviewMerchantInput = z.infer<typeof reviewMerchantSchema>;

export const addMerchantMemberSchema = z.object({
  userId: z.uuid(),
  role: z.enum(['OWNER', 'STAFF']),
});
export type AddMerchantMemberInput = z.infer<typeof addMerchantMemberSchema>;

export const updateMerchantMemberSchema = z.object({
  role: z.enum(['OWNER', 'STAFF']),
});
export type UpdateMerchantMemberInput = z.infer<typeof updateMerchantMemberSchema>;

export const merchantSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  logoFileId: z.string().uuid().nullable(),
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED']),
  commissionBps: z.number(),
  contactEmail: z.string(),
  contactPhone: z.string(),
  reviewedBy: z.string().uuid().nullable(),
  reviewedAt: z.string().nullable(),
  rejectionReason: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type MerchantResponse = z.infer<typeof merchantSchema>;

export const merchantMemberSchema = z.object({
  id: z.uuid(),
  merchantId: z.uuid(),
  userId: z.uuid(),
  role: z.enum(['OWNER', 'STAFF']),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type MerchantMemberResponse = z.infer<typeof merchantMemberSchema>;

/**
 * Shared catalog contracts (M4).
 *
 * These schemas define the request shapes accepted by the catalog API and are
 * the source for inferred TypeScript types. The server always parses the
 * request again. Category is platform-wide and Admin-managed; Product,
 * ProductVariant and ProductImage are merchant-owned.
 */

const nonEmptySlug = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message: 'slug must be lowercase alphanumeric with hyphens only',
  });

export const currencySchema = z.string().trim().length(3).regex(/^[A-Z]{3}$/, 'currency must be a three-letter ISO code');

const minorUnitsSchema = z
  .number()
  .int()
  .nonnegative()
  .refine((value) => value <= 9_999_999_999, {
    message: 'amount is too large',
  });

export const createCategorySchema = z.object({
  parentId: z.uuid().optional(),
  name: z.string().trim().min(1).max(200),
  slug: nonEmptySlug,
  position: z.number().int().min(0).default(0),
});
export type CreateCategoryInput = z.infer<typeof createCategorySchema>;

export const updateCategorySchema = z.object({
  parentId: z.uuid().optional(),
  name: z.string().trim().min(1).max(200).optional(),
  slug: nonEmptySlug.optional(),
  position: z.number().int().min(0).optional(),
  archivedAt: z.string().datetime().optional().nullable(),
});
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;

export const categorySchema = z.object({
  id: z.uuid(),
  parentId: z.string().uuid().nullable(),
  name: z.string(),
  slug: z.string(),
  position: z.number(),
  archivedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CategoryResponse = z.infer<typeof categorySchema>;

export const categoryListResponseSchema = z.object({
  items: z.array(categorySchema),
  nextCursor: z.string().uuid().nullable(),
});
export type CategoryListResponse = z.infer<typeof categoryListResponseSchema>;

export const createProductSchema = z.object({
  merchantId: z.uuid(),
  categoryId: z.uuid().optional(),
  title: z.string().trim().min(1).max(200),
  slug: nonEmptySlug,
  description: z.string().trim().max(4000).optional(),
  status: z.literal('DRAFT').default('DRAFT'),
  attributes: z.record(z.string(), z.unknown()).default({}),
});
export type CreateProductInput = z.infer<typeof createProductSchema>;

export const updateProductSchema = z.object({
  categoryId: z.uuid().optional().nullable(),
  title: z.string().trim().min(1).max(200).optional(),
  slug: nonEmptySlug.optional(),
  description: z.string().trim().max(4000).optional().nullable(),
  status: z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']).optional(),
  attributes: z.record(z.string(), z.unknown()).optional(),
});
export type UpdateProductInput = z.infer<typeof updateProductSchema>;

export const productSchema = z.object({
  id: z.uuid(),
  merchantId: z.uuid(),
  categoryId: z.string().uuid().nullable(),
  title: z.string(),
  slug: z.string(),
  description: z.string().nullable(),
  status: z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']),
  attributes: z.record(z.string(), z.unknown()),
  searchVersion: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ProductResponse = z.infer<typeof productSchema>;

export const createProductVariantSchema = z.object({
  productId: z.uuid().optional(),
  sku: z.string().trim().min(1).max(100),
  options: z.record(z.string(), z.unknown()).default({}),
  priceMinor: minorUnitsSchema,
  compareAtMinor: minorUnitsSchema.optional().nullable(),
  currency: currencySchema.default('PKR'),
  weightGrams: z.number().int().nonnegative().optional().nullable(),
  isActive: z.boolean().default(true),
});
export type CreateProductVariantInput = z.infer<typeof createProductVariantSchema>;

export const updateProductVariantSchema = z.object({
  sku: z.string().trim().min(1).max(100).optional(),
  options: z.record(z.string(), z.unknown()).optional(),
  priceMinor: minorUnitsSchema.optional(),
  compareAtMinor: minorUnitsSchema.optional().nullable(),
  currency: currencySchema.optional(),
  weightGrams: z.number().int().nonnegative().optional().nullable(),
  isActive: z.boolean().optional(),
});
export type UpdateProductVariantInput = z.infer<typeof updateProductVariantSchema>;

export const productVariantSchema = z.object({
  id: z.uuid(),
  productId: z.uuid(),
  merchantId: z.uuid(),
  sku: z.string(),
  options: z.record(z.string(), z.unknown()),
  priceMinor: z.number().int(),
  compareAtMinor: z.number().nullable(),
  currency: currencySchema,
  weightGrams: z.number().nullable(),
  isActive: z.boolean(),
  availableQuantity: z.number().int().nonnegative().default(0),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ProductVariantResponse = z.infer<typeof productVariantSchema>;

export const createProductImageSchema = z.object({
  productId: z.uuid().optional(),
  fileId: z.uuid(),
  position: z.number().int().min(0).default(0),
  altText: z.string().trim().max(200).optional(),
});
export type CreateProductImageInput = z.infer<typeof createProductImageSchema>;

export const updateProductImageSchema = z.object({
  position: z.number().int().min(0).optional(),
  altText: z.string().trim().max(200).optional().nullable(),
});
export type UpdateProductImageInput = z.infer<typeof updateProductImageSchema>;

export const productImageSchema = z.object({
  id: z.uuid(),
  productId: z.uuid(),
  merchantId: z.uuid(),
  fileId: z.uuid(),
  position: z.number(),
  altText: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ProductImageResponse = z.infer<typeof productImageSchema>;

export const fileAssetSchema = z.object({
  id: z.uuid(),
  merchantId: z.uuid(),
  bucket: z.string(),
  objectKey: z.string(),
  contentType: z.string(),
  sizeBytes: z.number(),
  status: z.enum(['PENDING', 'VALIDATED', 'REJECTED']),
  variants: z.record(z.string(), z.unknown()),
  createdBy: z.uuid(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type FileAssetResponse = z.infer<typeof fileAssetSchema>;

export const productListQuerySchema = z.object({
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  category: z.string().uuid().optional(),
  merchant: z.string().uuid().optional(),
  status: z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']).optional(),
  q: z.string().trim().min(1).max(200).optional(),
});
export type ProductListQuery = z.infer<typeof productListQuerySchema>;

export const productListResponseSchema = z.object({
  items: z.array(productSchema),
  nextCursor: z.string().uuid().nullable(),
});
export type ProductListResponse = z.infer<typeof productListResponseSchema>;

/**
 * Shared file upload contracts (M5).
 *
 * Files are uploaded directly to SeaweedFS (S3-compatible) through a
 * presigned POST. The server derives the merchant scope from the
 * authenticated user's membership; the caller never authorizes itself by
 * supplying a merchant_id.
 */

/** Max upload size: 10 MB. */
const MAX_FILE_BYTES = 10_000_000;

export const presignUploadSchema = z.object({
  merchantId: z.uuid(),
  contentType: z.enum(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml']),
  sizeBytes: z.number().int().nonnegative().max(MAX_FILE_BYTES),
  fileName: z.string().trim().min(1).max(255).optional(),
});
export type PresignUploadInput = z.infer<typeof presignUploadSchema>;

export const presignUploadResponseSchema = z.object({
  fileAssetId: z.uuid(),
  objectKey: z.string(),
  uploadUrl: z.string().url(),
  fields: z.record(z.string(), z.string()),
});
export type PresignUploadResponse = z.infer<typeof presignUploadResponseSchema>;

export const completeUploadSchema = z.object({
  fileAssetId: z.uuid(),
});
export type CompleteUploadInput = z.infer<typeof completeUploadSchema>;

export const fileListQuerySchema = z.object({
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  merchant: z.string().uuid().optional(),
  status: z.enum(['PENDING', 'VALIDATED', 'REJECTED']).optional(),
});
export type FileListQuery = z.infer<typeof fileListQuerySchema>;

export const fileListResponseSchema = z.object({
  items: z.array(fileAssetSchema),
  nextCursor: z.string().uuid().nullable(),
});
export type FileListResponse = z.infer<typeof fileListResponseSchema>;

/**
 * Shared inventory contracts (M6).
 *
 * InventoryItem and StockMovement are merchant-owned. Stock adjustments
 * are recorded as append-only StockMovement rows with a reason.
 */

const inventoryReasonSchema = z.enum(['RECEIVE', 'SALE', 'ADJUSTMENT', 'CANCELLATION']);

export const inventoryAdjustSchema = z.object({
  delta: z.number().int().refine((v) => v !== 0, { message: 'delta must be non-zero' }),
  reason: inventoryReasonSchema,
  refType: z.string().trim().min(1).max(50).optional(),
  refId: z.uuid().optional(),
});
export type InventoryAdjustInput = z.infer<typeof inventoryAdjustSchema>;

export const inventoryItemSchema = z.object({
  variantId: z.uuid(),
  merchantId: z.uuid(),
  onHand: z.number().int().nonnegative(),
  reserved: z.number().int().nonnegative(),
  lowStockThreshold: z.number().int().nonnegative().nullable(),
  version: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type InventoryItemResponse = z.infer<typeof inventoryItemSchema>;

export const stockMovementSchema = z.object({
  id: z.uuid(),
  variantId: z.uuid(),
  merchantId: z.uuid(),
  delta: z.number().int().refine((v) => v !== 0, { message: 'delta must be non-zero' }),
  reason: z.enum(['RECEIVE', 'SALE', 'ADJUSTMENT', 'CANCELLATION']),
  refType: z.string().nullable(),
  refId: z.uuid().nullable(),
  actorId: z.uuid().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type StockMovementResponse = z.infer<typeof stockMovementSchema>;

/**
 * Shared cart contracts (M6).
 *
 * Carts are either customer-owned (user_id) or guest-owned (guest_token).
 * Exactly one of user_id or guest_token is set. CartItems are scoped to a
 * cart and variant, with a unique (cart_id, variant_id) pair.
 */

export const cartItemSchema = z.object({
  id: z.uuid(),
  cartId: z.uuid(),
  variantId: z.uuid(),
  quantity: z.number().int().positive(),
  priceWhenAddedMinor: z.number().int().nonnegative(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CartItemResponse = z.infer<typeof cartItemSchema>;

export const cartSchema = z.object({
  // Nullable so an empty cart can be represented consistently (issue #31).
  id: z.uuid().nullable(),
  userId: z.string().uuid().nullable(),
  guestToken: z.string().nullable(),
  createdAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
});
export type CartResponse = z.infer<typeof cartSchema>;

export const cartItemWithVariantSchema = z.object({
  id: z.uuid(),
  cartId: z.uuid(),
  variantId: z.uuid(),
  quantity: z.number().int().positive(),
  priceWhenAddedMinor: z.number().int().nonnegative(),
  variant: z.object({
    id: z.uuid(),
    sku: z.string(),
    priceMinor: z.number().int(),
    compareAtMinor: z.number().nullable(),
    currency: currencySchema,
    isActive: z.boolean(),
    productId: z.uuid(),
    availableQuantity: z.number().int().nonnegative().default(0),
  }),
});
export type CartItemWithVariant = z.infer<typeof cartItemWithVariantSchema>;

export const cartWithItemsSchema = z.object({
  // Nullable so an empty cart can be represented consistently (issue #31).
  id: z.uuid().nullable(),
  userId: z.string().uuid().nullable(),
  guestToken: z.string().nullable(),
  items: z.array(cartItemWithVariantSchema),
  createdAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
});
export type CartWithItems = z.infer<typeof cartWithItemsSchema>;

export const addToCartSchema = z.object({
  variantId: z.uuid(),
  quantity: z.number().int().min(1).max(100).default(1),
});
export type AddToCartInput = z.infer<typeof addToCartSchema>;

export const updateCartItemSchema = z.object({
  quantity: z.number().int().min(1).max(100),
});
export type UpdateCartItemInput = z.infer<typeof updateCartItemSchema>;

export const mergeCartSchema = z.object({
  guestToken: z.uuid(),
});
export type MergeCartInput = z.infer<typeof mergeCartSchema>;

/**
 * Shared checkout contracts (M7).
 *
 * Checkout is authenticated-customer only. The client sends only an
 * `addressId` and an `Idempotency-Key` header; prices, totals and commission
 * are always recomputed on the server from authoritative records (US-13).
 * Order items are immutable snapshots stored at order time (US-16).
 */

export const createAddressSchema = z.object({
  label: z.string().trim().max(50).optional(),
  recipientName: z.string().trim().min(1).max(200),
  phone: z.string().trim().min(1).max(32),
  line1: z.string().trim().min(1).max(300),
  line2: z.string().trim().max(300).optional(),
  city: z.string().trim().min(1).max(100),
  province: z.string().trim().min(1).max(100),
  postalCode: z.string().trim().max(20).optional(),
  country: z.string().trim().length(2).regex(/^[A-Z]{2}$/).default('PK'),
  isDefault: z.boolean().default(false),
});
export type CreateAddressInput = z.infer<typeof createAddressSchema>;

export const updateAddressSchema = z.object({
  label: z.string().trim().max(50).optional().nullable(),
  recipientName: z.string().trim().min(1).max(200).optional(),
  phone: z.string().trim().min(1).max(32).optional(),
  line1: z.string().trim().min(1).max(300).optional(),
  line2: z.string().trim().max(300).optional().nullable(),
  city: z.string().trim().min(1).max(100).optional(),
  province: z.string().trim().min(1).max(100).optional(),
  postalCode: z.string().trim().max(20).optional().nullable(),
  country: z.string().trim().length(2).regex(/^[A-Z]{2}$/).optional(),
  isDefault: z.boolean().optional(),
});
export type UpdateAddressInput = z.infer<typeof updateAddressSchema>;

export const addressSchema = z.object({
  id: z.uuid(),
  userId: z.uuid(),
  label: z.string().nullable(),
  recipientName: z.string(),
  phone: z.string(),
  line1: z.string(),
  line2: z.string().nullable(),
  city: z.string(),
  province: z.string(),
  postalCode: z.string().nullable(),
  country: z.string(),
  isDefault: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AddressResponse = z.infer<typeof addressSchema>;

/** Immutable shipping-address snapshot stored on the order at checkout time. */
export const shippingAddressSnapshotSchema = z.object({
  recipientName: z.string(),
  phone: z.string(),
  line1: z.string(),
  line2: z.string().nullable(),
  city: z.string(),
  province: z.string(),
  postalCode: z.string().nullable(),
  country: z.string(),
});
export type ShippingAddressSnapshot = z.infer<typeof shippingAddressSnapshotSchema>;

export const checkoutSchema = z.object({
  addressId: z.uuid(),
});
export type CheckoutInput = z.infer<typeof checkoutSchema>;

export const orderItemSchema = z.object({
  id: z.uuid(),
  orderId: z.uuid(),
  merchantOrderId: z.uuid(),
  merchantId: z.uuid(),
  variantId: z.uuid(),
  productTitle: z.string(),
  sku: z.string(),
  options: z.record(z.string(), z.unknown()),
  unitPriceMinor: z.number().int().nonnegative(),
  quantity: z.number().int().positive(),
  lineTotalMinor: z.number().int().nonnegative(),
});
export type OrderItemResponse = z.infer<typeof orderItemSchema>;

export const merchantOrderSchema = z.object({
  id: z.uuid(),
  orderId: z.uuid(),
  merchantId: z.uuid(),
  status: z.enum(['PENDING', 'ACCEPTED', 'PACKED', 'SHIPPED', 'DELIVERED', 'CANCELLED']),
  subtotalMinor: z.number().int(),
  shippingMinor: z.number().int(),
  commissionMinor: z.number().int(),
  commissionBps: z.number().int(),
  payoutMinor: z.number().int(),
  carrier: z.string().nullable(),
  trackingNumber: z.string().nullable(),
  shippedAt: z.string().nullable(),
  deliveredAt: z.string().nullable(),
});
export type MerchantOrderResponse = z.infer<typeof merchantOrderSchema>;

export const merchantOrderWithItemsSchema = merchantOrderSchema.extend({
  items: z.array(orderItemSchema),
});
export type MerchantOrderWithItems = z.infer<typeof merchantOrderWithItemsSchema>;

export const paymentSummarySchema = z.object({
  id: z.uuid(),
  orderId: z.uuid(),
  provider: z.string(),
  providerPaymentId: z.string().nullable(),
  status: z.enum(['PENDING', 'SUCCEEDED', 'FAILED', 'REFUND_REQUIRED']),
  amountMinor: z.number().int(),
  currency: currencySchema,
  failureCode: z.string().nullable(),
});
export type PaymentSummary = z.infer<typeof paymentSummarySchema>;

export const orderSchema = z.object({
  id: z.uuid(),
  orderNumber: z.string(),
  customerId: z.uuid(),
  status: z.enum(['PENDING_PAYMENT', 'PAID', 'COMPLETED', 'EXPIRED', 'CANCELLED', 'PAYMENT_FAILED']),
  currency: currencySchema,
  subtotalMinor: z.number().int(),
  shippingMinor: z.number().int(),
  discountMinor: z.number().int(),
  totalMinor: z.number().int(),
  shippingAddress: shippingAddressSnapshotSchema,
  placedAt: z.string(),
  expiresAt: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type OrderResponse = z.infer<typeof orderSchema>;

export const orderDetailSchema = orderSchema.extend({
  merchantOrders: z.array(merchantOrderWithItemsSchema),
  payment: paymentSummarySchema.nullable(),
  payments: z.array(paymentSummarySchema).default([]),
});
export type OrderDetail = z.infer<typeof orderDetailSchema>;

/** Response of a successful checkout: the created order in full. */
export const checkoutResponseSchema = orderDetailSchema;
export type CheckoutResponse = z.infer<typeof checkoutResponseSchema>;

export const orderListQuerySchema = z.object({
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type OrderListQuery = z.infer<typeof orderListQuerySchema>;

/** Search query for product search (M11) */
export const productSearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(200), // search term
  categoryId: z.uuid().nullable(), // filter by category
  merchantId: z.uuid().nullable(), // filter by merchant
  cursor: z.string().uuid().optional(), // pagination cursor
  limit: z.coerce.number().int().min(1).max(100).default(20), // page size
});
export type ProductSearchQuery = z.infer<typeof productSearchQuerySchema>;

/** Product search result (M11) */
export const productSearchResultSchema = z.object({
  items: z.array(z.object({
    id: z.uuid(),
    merchantId: z.uuid(),
    categoryId: z.uuid(),
    title: z.string(),
    slug: z.string(),
    priceMinor: z.number().int(),
    currency: z.string(),
    isActive: z.boolean(),
  })),
  nextCursor: z.string().uuid().nullable(),
});
export type ProductSearchResult = z.infer<typeof productSearchResultSchema>;

/** Facet filter options (M11) */
export const facetFilterSchema = z.object({
  type: z.enum(['category', 'merchant', 'price_range']),
  value: z.string(),
});
export type FacetFilter = z.infer<typeof facetFilterSchema>;

/** Facet counts (M11) */
export const facetCountSchema = z.object({
  type: z.enum(['category', 'merchant', 'price_range']),
  count: z.number().int(),
  value: z.string(),
});
export type FacetCount = z.infer<typeof facetCountSchema>;

/** Autocomplete suggestion (M11) */
export const autocompleteSuggestionSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  highlight: z.string().nullable(),
});
export type AutocompleteSuggestion = z.infer<typeof autocompleteSuggestionSchema>;

/** Autocomplete result (M11) */
export const autocompleteResultSchema = z.object({
  query: z.string(),
  suggestions: z.array(autocompleteSuggestionSchema),
});
export type AutocompleteResult = z.infer<typeof autocompleteResultSchema>;

/** Search facets (M11) */
export const searchFacetsSchema = z.object({
  categories: z.array(facetCountSchema).default([]),
  merchants: z.array(facetCountSchema).default([]),
  price_ranges: z.array(facetCountSchema).default([]),
});
export type SearchFacets = z.infer<typeof searchFacetsSchema>;

/** Full search response (M11) */
export const searchResponseSchema = productSearchResultSchema.extend({
  facets: searchFacetsSchema.default({ categories: [], merchants: [], price_ranges: [] }),
});
export type SearchResponse = z.infer<typeof searchResponseSchema>;

/** Response of a successful search (M11) */
export const searchResponseSchema2 = searchResponseSchema;
export type SearchResponseOutput = z.infer<typeof searchResponseSchema2>;

export const orderListResponseSchema = z.object({
  items: z.array(orderSchema),
  nextCursor: z.string().uuid().nullable(),
});
export type OrderListResponse = z.infer<typeof orderListResponseSchema>;

/**
 * Shared admin contracts (M10).
 *
 * These schemas define the request/response shapes for admin order,
 * analytics, and audit-log endpoints so the API and web admin pages share a
 * single source of truth instead of ad-hoc local interfaces.
 */

/** Flat order row returned by the admin order list. */
export const adminOrderListItemSchema = z.object({
  id: z.uuid(),
  orderNumber: z.string(),
  customerId: z.uuid(),
  status: z.enum([
    'PENDING_PAYMENT',
    'PAID',
    'COMPLETED',
    'EXPIRED',
    'CANCELLED',
    'PAYMENT_FAILED',
  ]),
  currency: currencySchema,
  subtotalMinor: z.number().int(),
  placedAt: z.string(),
  expiresAt: z.string(),
});
export type AdminOrderListItem = z.infer<typeof adminOrderListItemSchema>;

export const adminOrderListResponseSchema = z.object({
  items: z.array(adminOrderListItemSchema),
  nextCursor: z.string().uuid().nullable(),
});
export type AdminOrderListResponse = z.infer<typeof adminOrderListResponseSchema>;

/** Response of a merchant order status update or cancellation. */
export const statusUpdateResponseSchema = merchantOrderSchema;
export type StatusUpdateResponse = z.infer<typeof statusUpdateResponseSchema>;

/** Merchant analytics dashboard response. */
export const analyticsResponseSchema = z.object({
  totalOrders: z.number().int().nonnegative(),
  totalRevenueMinor: z.number().int().nonnegative(),
  averageOrderValueMinor: z.number().int().nonnegative(),
  topSellingProduct: z.string(),
});
export type AnalyticsResponse = z.infer<typeof analyticsResponseSchema>;

/** One audit-log row (order status history). */
export const auditLogSchema = z.object({
  id: z.uuid(),
  entityType: z.string(),
  entityId: z.uuid(),
  fromStatus: z.string().nullable(),
  toStatus: z.string().nullable(),
  reason: z.string().nullable(),
  actorId: z.uuid().nullable(),
  createdAt: z.string(),
});
export type AuditLog = z.infer<typeof auditLogSchema>;

export const auditLogResponseSchema = z.object({
  items: z.array(auditLogSchema),
  nextCursor: z.string().uuid().nullable(),
});
export type AuditLogResponse = z.infer<typeof auditLogResponseSchema>;

/** Notification contracts (M8/M12). */

export const notificationSchema = z.object({
  id: z.uuid(),
  userId: z.uuid(),
  type: z.string(),
  payload: z.record(z.string(), z.unknown()),
  readAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type NotificationResponse = z.infer<typeof notificationSchema>;

export const notificationListQuerySchema = z.object({
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().positive().max(100).default(20),
  unreadOnly: z.preprocess(
    (value) => {
      if (value === 'true') return true;
      if (value === 'false') return false;
      return value;
    },
    z.boolean().default(false),
  ),
});
export type NotificationListQuery = z.infer<typeof notificationListQuerySchema>;

export const notificationListResponseSchema = z.object({
  items: z.array(notificationSchema),
  nextCursor: z.string().uuid().nullable(),
});
export type NotificationListResponse = z.infer<typeof notificationListResponseSchema>;

export const markNotificationsReadSchema = z.object({
  ids: z.array(z.uuid()).min(1),
});
export type MarkNotificationsReadInput = z.infer<typeof markNotificationsReadSchema>;

export const deleteNotificationsSchema = z.object({
  ids: z.array(z.uuid()).min(1),
});
export type DeleteNotificationsInput = z.infer<typeof deleteNotificationsSchema>;
