import type {
  AddressResponse,
  MerchantOrderWithItems,
  OrderDetail,
  OrderResponse,
  PaymentSummary,
  ShippingAddressSnapshot,
} from '@markethub/contracts';

/**
 * Presenters for M7 checkout/order rows. Rows are accepted structurally so
 * the service can present freshly-created rows and re-read rows alike.
 * Dates are serialized to ISO strings; money stays in integer minor units.
 */

type OrderStatus = OrderResponse['status'];
type PaymentStatus = PaymentSummary['status'];
type MerchantOrderStatus = MerchantOrderWithItems['status'];

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export interface AddressRow {
  id: string;
  userId: string;
  label: string | null;
  recipientName: string;
  phone: string;
  line1: string;
  line2: string | null;
  city: string;
  province: string;
  postalCode: string | null;
  country: string;
  isDefault: boolean;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export function presentAddress(row: AddressRow): AddressResponse {
  return {
    id: row.id,
    userId: row.userId,
    label: row.label,
    recipientName: row.recipientName,
    phone: row.phone,
    line1: row.line1,
    line2: row.line2,
    city: row.city,
    province: row.province,
    postalCode: row.postalCode,
    country: row.country,
    isDefault: row.isDefault,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

export function toShippingSnapshot(row: AddressRow): ShippingAddressSnapshot {
  return {
    recipientName: row.recipientName,
    phone: row.phone,
    line1: row.line1,
    line2: row.line2,
    city: row.city,
    province: row.province,
    postalCode: row.postalCode,
    country: row.country,
  };
}

export interface OrderRow {
  id: string;
  orderNumber: string;
  customerId: string;
  status: OrderStatus;
  currency: string;
  subtotalMinor: number | bigint;
  shippingMinor: number | bigint;
  discountMinor: number | bigint;
  totalMinor: number | bigint;
  shippingAddress: unknown;
  placedAt: Date | string;
  expiresAt: Date | string;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export function presentOrder(row: OrderRow): OrderResponse {
  return {
    id: row.id,
    orderNumber: row.orderNumber,
    customerId: row.customerId,
    status: row.status,
    currency: row.currency,
    subtotalMinor: Number(row.subtotalMinor),
    shippingMinor: Number(row.shippingMinor),
    discountMinor: Number(row.discountMinor),
    totalMinor: Number(row.totalMinor),
    shippingAddress: row.shippingAddress as ShippingAddressSnapshot,
    placedAt: toIso(row.placedAt),
    expiresAt: toIso(row.expiresAt),
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

export interface OrderItemRow {
  id: string;
  orderId: string;
  merchantOrderId: string;
  merchantId: string;
  variantId: string;
  productTitle: string;
  sku: string;
  options: unknown;
  unitPriceMinor: number | bigint;
  quantity: number;
  lineTotalMinor: number | bigint;
}

export interface MerchantOrderRow {
  id: string;
  orderId: string;
  merchantId: string;
  status: MerchantOrderStatus;
  subtotalMinor: number | bigint;
  shippingMinor: number | bigint;
  commissionMinor: number | bigint;
  commissionBps: number;
  payoutMinor: number | bigint;
  carrier: string | null;
  trackingNumber: string | null;
  shippedAt: Date | string | null;
  deliveredAt: Date | string | null;
}

export function presentMerchantOrder(
  row: MerchantOrderRow,
  itemRows: OrderItemRow[],
): MerchantOrderWithItems {
  return {
    id: row.id,
    orderId: row.orderId,
    merchantId: row.merchantId,
    status: row.status,
    subtotalMinor: Number(row.subtotalMinor),
    shippingMinor: Number(row.shippingMinor),
    commissionMinor: Number(row.commissionMinor),
    commissionBps: row.commissionBps,
    payoutMinor: Number(row.payoutMinor),
    carrier: row.carrier,
    trackingNumber: row.trackingNumber,
    shippedAt: row.shippedAt == null ? null : toIso(row.shippedAt),
    deliveredAt: row.deliveredAt == null ? null : toIso(row.deliveredAt),
    items: itemRows.map((item) => ({
      id: item.id,
      orderId: item.orderId,
      merchantOrderId: item.merchantOrderId,
      merchantId: item.merchantId,
      variantId: item.variantId,
      productTitle: item.productTitle,
      sku: item.sku,
      options: (item.options ?? {}) as Record<string, unknown>,
      unitPriceMinor: Number(item.unitPriceMinor),
      quantity: item.quantity,
      lineTotalMinor: Number(item.lineTotalMinor),
    })),
  };
}

export interface PaymentRow {
  id: string;
  orderId: string;
  provider: string;
  providerPaymentId: string | null;
  status: PaymentStatus;
  amountMinor: number | bigint;
  currency: string;
  failureCode: string | null;
}

export function presentPayment(row: PaymentRow): PaymentSummary {
  return {
    id: row.id,
    orderId: row.orderId,
    provider: row.provider,
    providerPaymentId: row.providerPaymentId,
    status: row.status,
    amountMinor: Number(row.amountMinor),
    currency: row.currency,
    failureCode: row.failureCode,
  };
}

export function presentOrderDetail(
  order: OrderRow,
  merchantOrders: MerchantOrderWithItems[],
  payments: PaymentRow[],
  payment?: PaymentRow | null,
): OrderDetail {
  return {
    ...presentOrder(order),
    merchantOrders,
    // `payment` keeps backward compatibility with existing clients; `payments`
    // is the authoritative full payment timeline.
    payment: payment == null ? (payments[0] ? presentPayment(payments[0]) : null) : presentPayment(payment),
    payments: payments.map(presentPayment),
  };
}
