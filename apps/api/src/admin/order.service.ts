import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { TenantContextService } from '../merchants/tenant-context.service';
import { ClsService } from 'nestjs-cls';
import { OutboxService } from '../outbox/outbox.service';
import type { AuthenticatedUser } from '../identity/current-user.decorator';
import type {
  AdminOrderListItem,
  AdminOrderListResponse,
  AnalyticsResponse,
  AuditLog,
  AuditLogResponse,
} from '@markethub/contracts';

const MERCHANT_ORDER_TRANSITIONS: Record<string, string[]> = {
  PENDING: ['ACCEPTED', 'CANCELLED'],
  ACCEPTED: ['PACKED', 'CANCELLED'],
  PACKED: ['SHIPPED'],
  SHIPPED: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
};

interface MerchantOrderStatusRow {
  id: string;
  orderId: string;
  merchantId: string;
  status: string;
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

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function presentMerchantOrderStatus(row: MerchantOrderStatusRow) {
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
  };
}

@Injectable()
export class OrderService {
  private readonly logger = new Logger(OrderService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContextService,
    private readonly cls: ClsService,
    private readonly outbox: OutboxService,
  ) {}

  /** List all orders (admin only, cursor paginated) */
  async listAllOrders(
    actor: AuthenticatedUser,
    cursor?: string,
    limit = 20,
    status?: string,
  ): Promise<AdminOrderListResponse> {
    return this.tenantContext.withUserContext(actor.userId, true, async (tx) => {
      const where: Prisma.OrderWhereInput = cursor ? { id: { lt: cursor } } : {};
      if (status) {
        where.status = status;
      }
      const take = limit + 1;
      const rows = await tx.order.findMany({
        where,
        take,
        orderBy: { id: 'desc' },
        include: {
          customer: { select: { id: true, email: true, fullName: true } },
          merchantOrders: {
            include: { items: { include: { variant: true } } },
            orderBy: { merchantId: 'asc' },
          },
          payments: { orderBy: { createdAt: 'asc' } },
        },
      });
      const items = rows.slice(0, limit).map((o): AdminOrderListItem => ({
        id: o.id,
        orderNumber: o.orderNumber,
        customerId: o.customerId,
        status: o.status as AdminOrderListItem['status'],
        currency: o.currency,
        subtotalMinor: Number(o.subtotalMinor),
        placedAt: o.placedAt.toISOString(),
        expiresAt: o.expiresAt.toISOString(),
      }));
      const nextCursor = rows.length > limit ? items[items.length - 1]!.id : null;
      return { items, nextCursor };
    });
  }

  /** Get one order with full details (admin only) */
  async getOrder(actor: AuthenticatedUser, id: string) {
    return this.tenantContext.withUserContext(actor.userId, true, async (tx) => {
      const order = await tx.order.findFirst({
        where: { id },
        include: {
          customer: { select: { id: true, email: true, fullName: true } },
          merchantOrders: {
            include: {
              merchant: { select: { id: true, name: true, slug: true } },
              items: { include: { variant: true } },
            },
            orderBy: { merchantId: 'asc' },
          },
          payments: { orderBy: { createdAt: 'asc' } },
        },
      });
      if (!order) {
        throw new NotFoundException('Order not found');
      }
      return {
        id: order.id,
        orderNumber: order.orderNumber,
        customerId: order.customerId,
        customer: order.customer,
        status: order.status,
        currency: order.currency,
        subtotalMinor: Number(order.subtotalMinor),
        shippingMinor: Number(order.shippingMinor),
        discountMinor: Number(order.discountMinor),
        totalMinor: Number(order.totalMinor),
        shippingAddress: order.shippingAddress,
        placedAt: toIso(order.placedAt),
        expiresAt: toIso(order.expiresAt),
        merchantOrders: order.merchantOrders.map((mo) => ({
          ...presentMerchantOrderStatus(mo),
          merchant: mo.merchant,
          items: mo.items.map((item) => ({
            id: item.id,
            orderId: item.orderId,
            merchantOrderId: item.merchantOrderId,
            merchantId: item.merchantId,
            variantId: item.variantId,
            productTitle: item.productTitle,
            sku: item.sku,
            options: item.options,
            unitPriceMinor: Number(item.unitPriceMinor),
            quantity: item.quantity,
            lineTotalMinor: Number(item.lineTotalMinor),
            variant: {
              id: item.variant.id,
              sku: item.variant.sku,
              priceMinor: Number(item.variant.priceMinor),
              currency: item.variant.currency,
              isActive: item.variant.isActive,
            },
          })),
        })),
        payments: order.payments.map((payment) => ({
          id: payment.id,
          orderId: payment.orderId,
          provider: payment.provider,
          providerPaymentId: payment.providerPaymentId,
          status: payment.status,
          amountMinor: Number(payment.amountMinor),
          currency: payment.currency,
          failureCode: payment.failureCode,
          createdAt: toIso(payment.createdAt),
        })),
      };
    });
  }

  /** Get merchant analytics (admin only) */
  async getAnalytics(actor: AuthenticatedUser): Promise<AnalyticsResponse> {
    return this.tenantContext.withUserContext(actor.userId, true, async (tx) => {
      // Only count PAID and COMPLETED orders for revenue metrics
      const paidOrders = await tx.order.findMany({
        where: {
          status: { in: ['PAID', 'COMPLETED'] },
        },
        include: {
          merchantOrders: { include: { items: true } },
        },
      });

      let totalRevenueMinor = 0n;
      const productQty = new Map<string, { title: string; qty: number }>();
      for (const order of paidOrders) {
        totalRevenueMinor += BigInt(order.totalMinor);
        for (const mo of order.merchantOrders) {
          for (const item of mo.items) {
            const key = item.variantId;
            const existing = productQty.get(key);
            if (existing) {
              existing.qty += item.quantity;
            } else {
              productQty.set(key, { title: item.productTitle, qty: item.quantity });
            }
          }
        }
      }

      let topSellingProduct = '';
      let topQty = 0;
      for (const [, info] of productQty) {
        if (info.qty > topQty) {
          topQty = info.qty;
          topSellingProduct = info.title;
        }
      }

      // Total orders across all statuses (for order count metric)
      const totalOrders = await tx.order.count();

      // Integer-safe average: floor division of minor units
      const averageOrderValueMinor =
        paidOrders.length > 0 ? Number(totalRevenueMinor / BigInt(paidOrders.length)) : 0;

      return {
        totalOrders,
        totalRevenueMinor: Number(totalRevenueMinor),
        averageOrderValueMinor,
        topSellingProduct,
      };
    });
  }

  /** Update merchant order status (accept, pack, ship, deliver, cancel) */
  async updateMerchantOrderStatus(
    actor: AuthenticatedUser,
    id: string,
    status: string,
    carrier?: string,
    trackingNumber?: string,
  ) {
    return this.tenantContext.withUserContext(actor.userId, true, async (tx) => {
      try {
        return await this.doUpdate(tx, actor, id, status, carrier, trackingNumber);
      } catch (err) {
        this.logger.error({ err: err instanceof Error ? err.name : 'UnknownError', message: err instanceof Error ? err.message : String(err) }, 'UPDATE_MERCHANT_ORDER_ERROR');
        throw err;
      }
    });
  }

  private async doUpdate(
    tx: Prisma.TransactionClient,
    actor: AuthenticatedUser,
    id: string,
    status: string,
    carrier?: string,
    trackingNumber?: string,
  ) {
    const merchantOrder = await tx.merchantOrder.findFirst({
      where: { id },
      include: {
        order: true,
        items: { include: { variant: true } },
      },
    });

    if (!merchantOrder) {
      throw new NotFoundException('Merchant order not found');
    }

    const currentStatus = merchantOrder.status;
    const allowed = MERCHANT_ORDER_TRANSITIONS[currentStatus] ?? [];
    if (!allowed.includes(status)) {
      throw new ConflictException(
        `Illegal transition from ${currentStatus} to ${status}`,
      );
    }

    // SHIPPED requires a tracking number.
    if (status === 'SHIPPED' && !trackingNumber) {
      throw new BadRequestException(
        'A tracking number is required when shipping',
      );
    }

    const data: Prisma.MerchantOrderUpdateInput = { status };
    if (status === 'SHIPPED') {
      data.shippedAt = new Date();
      data.carrier = carrier ?? null;
      data.trackingNumber = trackingNumber;
    }
    if (status === 'DELIVERED') {
      data.deliveredAt = new Date();
    }

    const updated = await tx.merchantOrder.update({
      where: { id },
      data,
    });

    if (status === 'CANCELLED') {
      await this.releaseHeldReservations(tx, actor.userId, merchantOrder);
    }

    await tx.orderStatusHistory.create({
      data: {
        entityType: 'MerchantOrder',
        entityId: merchantOrder.id,
        fromStatus: currentStatus,
        toStatus: status,
        actorId: actor.userId,
        reason: status === 'CANCELLED' ? 'ADMIN_CANCELLATION' : 'ADMIN_STATUS_UPDATE',
      },
    });

    await this.outbox.createEvent(tx, {
      aggregateType: 'MerchantOrder',
      aggregateId: merchantOrder.id,
      type: 'MERCHANT_ORDER_STATUS_CHANGED',
      payload: {
        merchantOrderId: merchantOrder.id,
        orderId: merchantOrder.orderId,
        merchantId: merchantOrder.merchantId,
        customerId: merchantOrder.order.customerId,
        newStatus: status,
        carrier,
        trackingNumber,
      },
      traceContext: { requestId: this.cls.getId() ?? null },
    });

    return presentMerchantOrderStatus(updated);
  }

  /**
   * Release HELD reservations for THIS merchant order's items; committed
   * (paid) stock follows the refund path and is not touched here.
   */
  private async releaseHeldReservations(
    tx: Prisma.TransactionClient,
    actorId: string,
    merchantOrder: {
      id: string;
      orderId: string;
      merchantId: string;
      items: Array<{ variantId: string }>;
    },
  ): Promise<void> {
    const variantIds = merchantOrder.items.map((item) => item.variantId);

    const heldReservations = await tx.inventoryReservation.findMany({
      where: {
        orderId: merchantOrder.orderId,
        variantId: { in: variantIds },
        status: 'HELD',
      },
      include: { variant: true },
    });

    for (const res of heldReservations) {
      if (res.variant.merchantId !== merchantOrder.merchantId) continue;
      await tx.inventoryReservation.update({
        where: { id: res.id },
        data: { status: 'RELEASED' },
      });
      // Release reserved stock back to available (on_hand unchanged for unpaid orders)
      await tx.inventoryItem.update({
        where: { variantId: res.variantId, merchantId: res.variant.merchantId },
        data: {
          reserved: { decrement: res.quantity },
          version: { increment: 1 },
        },
      });
      await tx.stockMovement.create({
        data: {
          variantId: res.variantId,
          merchantId: res.variant.merchantId,
          delta: 0,
          reason: 'CANCELLATION',
          refType: 'MerchantOrder',
          refId: merchantOrder.id,
          actorId,
        },
      });
    }
  }

  /** Cancel a merchant order (releases stock for unpaid orders) */
  async cancelMerchantOrder(actor: AuthenticatedUser, id: string) {
    return this.tenantContext.withUserContext(actor.userId, true, async (tx) => {
      const merchantOrder = await tx.merchantOrder.findFirst({
        where: { id },
        include: {
          order: true,
          items: { include: { variant: true } },
        },
      });

      if (!merchantOrder) {
        throw new NotFoundException('Merchant order not found');
      }

      const currentStatus = merchantOrder.status;
      const allowed = MERCHANT_ORDER_TRANSITIONS[currentStatus] ?? [];
      if (!allowed.includes('CANCELLED')) {
        throw new ConflictException(
          `Cannot cancel a merchant order in state ${currentStatus}`,
        );
      }

      const updated = await tx.merchantOrder.update({
        where: { id },
        data: { status: 'CANCELLED' },
      });

      await tx.orderStatusHistory.create({
        data: {
          entityType: 'MerchantOrder',
          entityId: merchantOrder.id,
          fromStatus: currentStatus,
          toStatus: 'CANCELLED',
          actorId: actor.userId,
          reason: 'ADMIN_CANCELLATION',
        },
      });

      await this.releaseHeldReservations(tx, actor.userId, merchantOrder);

      await this.outbox.createEvent(tx, {
        aggregateType: 'MerchantOrder',
        aggregateId: merchantOrder.id,
        type: 'MERCHANT_ORDER_STATUS_CHANGED',
        payload: {
          merchantOrderId: merchantOrder.id,
          orderId: merchantOrder.orderId,
          merchantId: merchantOrder.merchantId,
          customerId: merchantOrder.order.customerId,
          newStatus: 'CANCELLED',
        },
        traceContext: { requestId: this.cls.getId() ?? null },
      });

      return presentMerchantOrderStatus(updated);
    });
  }

  /** Get audit logs (admin only, paginated) */
  async getAuditLogs(
    actor: AuthenticatedUser,
    cursor?: string,
    limit = 50,
  ): Promise<AuditLogResponse> {
    return this.tenantContext.withUserContext(actor.userId, true, async (tx) => {
      const where: Prisma.OrderStatusHistoryWhereInput = cursor
        ? { id: { lt: cursor } }
        : {};
      const take = limit + 1;
      const rows = await tx.orderStatusHistory.findMany({
        where,
        take,
        orderBy: { createdAt: 'desc' },
      });
      const items = rows.slice(0, limit).map((o): AuditLog => ({
        id: o.id,
        entityType: o.entityType,
        entityId: o.entityId,
        fromStatus: o.fromStatus,
        toStatus: o.toStatus,
        reason: o.reason,
        actorId: o.actorId,
        createdAt: o.createdAt.toISOString(),
      }));
      const nextCursor = rows.length > limit ? items[items.length - 1]!.id : null;
      return { items, nextCursor };
    });
  }
}
