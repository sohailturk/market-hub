import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import { PinoLogger } from 'nestjs-pino';
import { PAYMENT_PORT, type PaymentPort } from '../payments/payment.port';
import { createHash } from 'node:crypto';
import { PrismaService } from '../platform/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { TenantContextService } from '../merchants/tenant-context.service';
import { MetricsService } from '../observability/metrics.service';
import { serializeTraceContext } from '../observability/trace-context';
import { APP_CONFIG } from '../config.module';
import type { AppConfig } from '@markethub/config';
import type {
  CheckoutInput,
  CheckoutResponse,
  MerchantOrderWithItems,
  OrderListQuery,
} from '@markethub/contracts';
import {
  presentMerchantOrder,
  presentOrder,
  presentOrderDetail,
  toShippingSnapshot,
  type OrderRow,
  type MerchantOrderRow,
  type PaymentRow,
} from './checkout-presenter';

const CHECKOUT_SCOPE = 'checkout';
/** Reservations hold stock for 15 minutes (US-15). */
const HOLD_MS = 15 * 60 * 1000;
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

interface CheckoutLine {
  variantId: string;
  merchantId: string;
  productTitle: string;
  sku: string;
  options: Prisma.InputJsonValue;
  unitPriceMinor: bigint;
  quantity: number;
  lineTotalMinor: bigint;
  currency: string;
  commissionBps: number;
}

interface LockedVariantRow {
  id: string;
  productId: string;
  merchantId: string;
  sku: string;
  options: Prisma.InputJsonValue;
  priceMinor: bigint;
  currency: string;
  isActive: boolean;
}

/**
 * Checkout (M7): one database transaction claims the Idempotency-Key, locks
 * variant rows in a fixed order, rechecks sellability and price, reserves
 * stock with a conditional update (zero rows updated means the whole
 * transaction rolls back), then inserts the order, one merchant order per
 * merchant, immutable item snapshots, HELD reservations, one PENDING
 * payment and an outbox event, clears the cart and commits (US-13, US-14).
 *
 * The payment provider is called only AFTER this transaction commits
 * (ADR-0008, M8): initiation records the providerPaymentId on the PENDING
 * payment row; the outcome arrives later as a verified webhook. The
 * outbox relay belongs to M9. Shipping and discount are 0 in V1: the
 * specification defines no shipping tariff and promotions are out of scope.
 */
@Injectable()
export class CheckoutService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContextService,
    private readonly cls: ClsService,
    @Inject(PAYMENT_PORT) private readonly paymentPort: PaymentPort,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly logger: PinoLogger,
    // M13 (ADR-0011): optional so unit harnesses that build this service
    // without the observability module keep working.
    @Optional() private readonly metrics?: MetricsService,
  ) {}

  /** M13: record checkout outcome/latency without changing behaviour. */
  async checkout(
    userId: string,
    idempotencyKey: string,
    input: CheckoutInput,
  ): Promise<CheckoutResponse> {
    const start = Date.now();
    try {
      const response = await this.checkoutTx(userId, idempotencyKey, input);
      this.metrics?.recordCheckout('success', (Date.now() - start) / 1000, response.currency);
      return response;
    } catch (err) {
      this.metrics?.recordCheckout('failure', (Date.now() - start) / 1000);
      throw err;
    }
  }

  private async checkoutTx(
    userId: string,
    idempotencyKey: string,
    input: CheckoutInput,
  ): Promise<CheckoutResponse> {
    const requestHash = createHash('sha256')
      .update(JSON.stringify({ addressId: input.addressId }))
      .digest('hex');

    const response = await this.prisma.$transaction(
      async (tx) => {
        // Set user context for customer-scoped operations (idempotency, address, cart)
        await this.setTxUserContext(tx, userId);

        // 1. Claim the idempotency key inside the transaction. ON CONFLICT DO
        // NOTHING waits on a concurrent claim of the same key; if the other
        // transaction commits, this one replays its stored response. If this
        // transaction later fails (e.g. insufficient stock), the claim rolls
        // back with it, so the same key may be retried safely.
        const claimed = await tx.$queryRawUnsafe<{ id: string }[]>(
          `INSERT INTO "IdempotencyKey"
             ("user_id", "scope", "key", "request_hash", "state", "expires_at")
           VALUES ($1, $2, $3, $4, 'IN_PROGRESS', $5)
           ON CONFLICT ("user_id", "scope", "key") DO NOTHING
           RETURNING "id"`,
          userId,
          CHECKOUT_SCOPE,
          idempotencyKey,
          requestHash,
          new Date(Date.now() + IDEMPOTENCY_TTL_MS),
        );

        if (claimed.length === 0) {
          const existing = await tx.idempotencyKey.findUnique({
            where: {
              userId_scope_key: {
                userId,
                scope: CHECKOUT_SCOPE,
                key: idempotencyKey,
              },
            },
          });
          if (!existing) {
            throw new ConflictException(
              'A checkout with this Idempotency-Key is already in progress',
            );
          }
          // Replay only a completed, non-expired response.
          if (existing.state === 'DONE' && existing.expiresAt >= new Date()) {
            // OPEN-CHECKOUT-1: same key with a different request is rejected,
            // never a second order.
            if (existing.requestHash !== requestHash) {
              throw new ConflictException(
                'Idempotency-Key was already used with a different request',
              );
            }
            return existing.responseBody as unknown as CheckoutResponse;
          }
          // Lock the existing row to prevent concurrent reclaims.
          const locked = await tx.$queryRawUnsafe<{ id: string; state: string; expires_at: Date }[]>(
            `SELECT id, state, "expires_at"
             FROM "IdempotencyKey"
             WHERE id = $1
             FOR UPDATE`,
            existing.id,
          );
          const lockedRow = locked[0];
          if (!lockedRow) {
            throw new ConflictException(
              'A checkout with this Idempotency-Key is already in progress',
            );
          }

          // Only reclaim provably stale claims. A live IN_PROGRESS claim
          // means another checkout is actively processing this key.
          if (lockedRow.state === 'IN_PROGRESS' && lockedRow.expires_at >= new Date()) {
            throw new ConflictException(
              'A checkout with this Idempotency-Key is already in progress',
            );
          }

          // Reclaim expired DONE or stale IN_PROGRESS claims.
          await tx.idempotencyKey.update({
            where: { id: existing.id },
            data: {
              state: 'IN_PROGRESS',
              requestHash,
              expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS),
              responseBody: Prisma.JsonNull,
              responseStatus: null,
            },
          });
        }

        // 2. Lock the cart row to prevent concurrent mutations during checkout.
        const lockedCart = await tx.$queryRawUnsafe<{ id: string }[]>(
          `SELECT id FROM "Cart" WHERE "user_id" = $1 FOR UPDATE`,
          userId,
        );
        if (lockedCart.length === 0) {
          throw new BadRequestException('Your cart is empty');
        }

        // 3. The shipping address must belong to this customer. The chosen
        // address is snapshotted onto the order; later address edits cannot
        // change the placed order.
        const address = await tx.address.findFirst({
          where: { id: input.addressId, userId },
        });
        if (!address) {
          throw new NotFoundException('Shipping address not found');
        }

        // 4. Load the customer's cart. Items are processed in variantId
        // order so every checkout locks rows in the same fixed order.
        const cart = await tx.cart.findFirst({
          where: { userId },
          include: { items: { orderBy: { variantId: 'asc' } } },
        });
        if (!cart || cart.items.length === 0) {
          throw new BadRequestException('Your cart is empty');
        }

        // 4. Group cart items by merchant, then per merchant: lock variant
        // rows, recheck sellability, and reserve stock conditionally.
        const variantIds = cart.items.map((item) => item.variantId);
        const variantMerchants = await tx.$queryRawUnsafe<{ id: string; merchantId: string }[]>(
          `SELECT "id", "merchant_id" AS "merchantId"
           FROM "ProductVariant"
           WHERE "id" = ANY($1::uuid[])`,
          variantIds,
        );
        const merchantByVariant = new Map(variantMerchants.map((v) => [v.id, v.merchantId]));

        const byMerchantItems = new Map<string, typeof cart.items>();
        for (const item of cart.items) {
          const merchantId = merchantByVariant.get(item.variantId);
          if (!merchantId) {
            throw new BadRequestException('An item in your cart is no longer available');
          }
          const group = byMerchantItems.get(merchantId) ?? [];
          group.push(item);
          byMerchantItems.set(merchantId, group);
        }

        const merchantIds = [...byMerchantItems.keys()].sort();
        const lines: CheckoutLine[] = [];
        const byMerchantLines = new Map<string, CheckoutLine[]>();
        const currencies = new Set<string>();

        for (const merchantId of merchantIds) {
          await this.setMerchantContextInTx(tx, merchantId);
          const group = byMerchantItems.get(merchantId)!;
          const sortedItems = [...group].sort((a, b) => a.variantId.localeCompare(b.variantId));
          const merchantLines: CheckoutLine[] = [];

          for (const item of sortedItems) {
            const locked = await tx.$queryRawUnsafe<LockedVariantRow[]>(
              `SELECT "id" AS "id",
                      "product_id" AS "productId",
                      "merchant_id" AS "merchantId",
                      "sku" AS "sku",
                      "options" AS "options",
                      "price_minor" AS "priceMinor",
                      "currency" AS "currency",
                      "is_active" AS "isActive"
               FROM "ProductVariant"
               WHERE "id" = $1
               FOR UPDATE`,
              item.variantId,
            );
            const variant = locked[0];
            if (!variant) {
              throw new BadRequestException(
                'An item in your cart is no longer available',
              );
            }

            const product = await tx.product.findUnique({
              where: { id: variant.productId },
            });
            const merchant = await tx.merchant.findUnique({
              where: { id: variant.merchantId },
            });
            if (
              !product ||
              product.status !== 'ACTIVE' ||
              !variant.isActive ||
              !merchant ||
              merchant.status !== 'APPROVED'
            ) {
              throw new BadRequestException(
                'An item in your cart is no longer available',
              );
            }

            // price_minor arrives from the raw query as a JS number (int4);
            // multiply as BigInt to keep money exact, never float.
            const lineTotalMinor = BigInt(variant.priceMinor) * BigInt(item.quantity);
            if (lineTotalMinor > 9007199254740991n) {
              throw new BadRequestException('Order line total is too large');
            }

            const reservedRows = await tx.$executeRawUnsafe(
              `UPDATE "InventoryItem"
               SET "reserved" = "reserved" + $2,
                   "version" = "version" + 1,
                   "updated_at" = NOW()
               WHERE "variant_id" = $1
                 AND "on_hand" - "reserved" >= $2`,
              item.variantId,
              item.quantity,
            );
            if (reservedRows === 0) {
              throw new BadRequestException(
                'Not enough stock for an item in your cart',
              );
            }

            currencies.add(variant.currency);
            const line: CheckoutLine = {
              variantId: variant.id,
              merchantId: variant.merchantId,
              productTitle: product.title,
              sku: variant.sku,
              options: variant.options as Prisma.InputJsonValue,
              unitPriceMinor: variant.priceMinor,
              quantity: item.quantity,
              lineTotalMinor,
              currency: variant.currency,
              commissionBps: merchant.commissionBps,
            };
            lines.push(line);
            merchantLines.push(line);
          }
          byMerchantLines.set(merchantId, merchantLines);
        }

        if (currencies.size !== 1) {
          throw new BadRequestException(
            'Cart items must all use the same currency',
          );
        }
        const currency = lines[0]!.currency;

        // 5. Compute server-side totals. Commission is commission_bps of the
        // merchant subtotal, snapshotted at order time. BigInt keeps the
        // basis-point multiplication exact.
        const subtotalMinor = lines.reduce(
          (sum, line) => sum + line.lineTotalMinor,
          0n,
        );
        if (subtotalMinor > 9007199254740991n) {
          throw new BadRequestException('Order total is too large');
        }

        // 6. Create the order and its merchant parts with immutable
        // item snapshots.
        const now = new Date();
        const expiresAt = new Date(now.getTime() + HOLD_MS);
        const seq = await tx.$queryRawUnsafe<{ n: number }[]>(
          `SELECT nextval('order_number_seq')::integer AS "n"`,
        );
        const orderNumber = `MH-${seq[0]!.n}`;

        // Order is customer-scoped, keep user context
        await this.setTxUserContext(tx, userId);

            const order = await tx.order.create({
          data: {
            orderNumber,
            customerId: userId,
            status: 'PENDING_PAYMENT',
            currency,
            subtotalMinor: subtotalMinor,
            shippingMinor: BigInt(0),
            discountMinor: BigInt(0),
            totalMinor: subtotalMinor,
            shippingAddress: toShippingSnapshot(
              address,
            ) as unknown as Prisma.InputJsonValue,
            placedAt: now,
            expiresAt,
          },
        });

        const merchantOrderPresentations: MerchantOrderWithItems[] = [];

        for (const merchantId of merchantIds) {
          await this.setMerchantContextInTx(tx, merchantId);
          const merchantLines = byMerchantLines.get(merchantId)!;
          const merchantSubtotal = merchantLines.reduce(
            (sum, line) => sum + line.lineTotalMinor,
            0n,
          );
          const commissionBps = merchantLines[0]!.commissionBps;
          const commissionMinor = (
            (BigInt(merchantSubtotal) * BigInt(commissionBps)) / 10000n
          );
          const payoutMinor = merchantSubtotal - commissionMinor;

          const merchantOrder = await tx.merchantOrder.create({
            data: {
              orderId: order.id,
              merchantId,
              status: 'PENDING',
              subtotalMinor: merchantSubtotal,
              shippingMinor: BigInt(0),
              commissionMinor: commissionMinor,
              commissionBps,
              payoutMinor: payoutMinor,
            },
          });

          const itemRows = [];
          for (const line of merchantLines) {
            itemRows.push(
              await tx.orderItem.create({
                data: {
                  orderId: order.id,
                  merchantOrderId: merchantOrder.id,
                  merchantId,
                  variantId: line.variantId,
                  productTitle: line.productTitle,
                  sku: line.sku,
                  options: line.options,
                  unitPriceMinor: line.unitPriceMinor,
                  quantity: line.quantity,
                  lineTotalMinor: line.lineTotalMinor,
                },
              }),
            );
          }

          merchantOrderPresentations.push(
            presentMerchantOrder(
              { ...merchantOrder, status: merchantOrder.status as MerchantOrderRow['status'] },
              itemRows,
            ),
          );

          await tx.orderStatusHistory.create({
            data: {
              entityType: 'MerchantOrder',
              entityId: merchantOrder.id,
              fromStatus: null,
              toStatus: 'PENDING',
              actorId: userId,
              reason: 'ORDER_PLACED',
            },
          });

          // HELD reservations (15 minutes) for this merchant's variants.
          for (const line of merchantLines) {
            await tx.inventoryReservation.create({
              data: {
                variantId: line.variantId,
                orderId: order.id,
                quantity: line.quantity,
                status: 'HELD',
                expiresAt,
              },
            });
          }
        }

        // Payment and outbox are customer-scoped (order aggregate), use user context
        await this.setTxUserContext(tx, userId);

        const payment = await tx.payment.create({
          data: {
            orderId: order.id,
            provider: this.config.PAYMENT_PROVIDER,
            status: 'PENDING',
            amountMinor: BigInt(subtotalMinor),
            currency,
            idempotencyKey,
          },
        });

        await tx.outboxEvent.create({
          data: {
            aggregateType: 'Order',
            aggregateId: order.id,
            type: 'ORDER_PLACED',
            payload: {
              orderId: order.id,
              orderNumber: order.orderNumber,
              customerId: userId,
              totalMinor: Number(subtotalMinor),
              currency,
            } as Prisma.InputJsonValue,
            // M13/ADR-0011: W3C traceparent rides the outbox so the worker
            // continues the API trace; requestId kept for pre-M13 readers.
            traceContext: {
              ...serializeTraceContext(),
              requestId: this.cls.getId() ?? null,
            } as Prisma.InputJsonValue,
          },
        });

        await tx.orderStatusHistory.create({
          data: {
            entityType: 'Order',
            entityId: order.id,
            fromStatus: null,
            toStatus: 'PENDING_PAYMENT',
            actorId: userId,
            reason: 'ORDER_PLACED',
          },
        });

        // 8. Clear the cart and store the response for idempotent replay.
        await tx.cartItem.deleteMany({ where: { cartId: cart.id } });

        const response = presentOrderDetail(
          { ...order, status: order.status as OrderRow['status'] },
          merchantOrderPresentations,
          payment ? [{ ...payment, status: payment.status as PaymentRow['status'] }] : [],
          payment ? { ...payment, status: payment.status as PaymentRow['status'] } : undefined,
        );

        await tx.idempotencyKey.update({
          where: {
            userId_scope_key: {
              userId,
              scope: CHECKOUT_SCOPE,
              key: idempotencyKey,
            },
          },
          data: {
            state: 'DONE',
            responseStatus: 201,
            responseBody: response as unknown as Prisma.InputJsonValue,
          },
        });

        return response;
      },
      { timeout: 30_000, maxWait: 10_000 },
    );

    // Only after commit: initiate the payment with the provider and record
    // its id on the PENDING payment row (ADR-0008 Decision 3).
    await this.initiateAfterCommit(response, userId, idempotencyKey);
    return response;
  }

  /**
   * Post-commit payment initiation. Idempotent per checkout key thanks to
   * the provider contract, so a replayed checkout response (whose stored
   * body already carries the providerPaymentId after the first call) skips
   * re-initiation; a crash between commit and initiation leaves the payment
   * PENDING without a provider id — recovery is OPEN-PAY-6, so failures
   * are logged loudly and the committed order is still returned.
   */
  private async initiateAfterCommit(
    response: CheckoutResponse,
    userId: string,
    idempotencyKey: string,
  ): Promise<void> {
    const payment = response.payment;
    if (!payment || payment.providerPaymentId) return;

    // The provider is called only after the checkout transaction commits
    // (ADR-0008). This call is intentionally outside the DB transaction.
    let initiated;
    try {
      initiated = await this.paymentPort.initiatePayment({
        paymentId: payment.id,
        orderId: response.id,
        amountMinor: payment.amountMinor,
        currency: response.currency,
        idempotencyKey,
      });
    } catch (err) {
      this.logger.error(
        { err, orderId: response.id, paymentId: payment.id },
        'payment provider initiation failed after checkout commit (OPEN-PAY-6)',
      );
      return;
    }

    // Persist the provider id and patch the idempotency replay body inside a
    // short transaction with tenant context set, so RLS does not silently
    // deny the writes under the non-owner role (issue #26).
    await this.tenantContext.withUserContext(userId, false, async (tx) => {
      await tx.payment.update({
        where: { id: payment.id },
        data: { providerPaymentId: initiated.providerPaymentId },
      });
      payment.providerPaymentId = initiated.providerPaymentId;
      await this.patchStoredResponseTx(tx, userId, idempotencyKey, initiated.providerPaymentId);
    });
  }

  /** Patch the stored idempotent replay body within an open transaction. */
  private async patchStoredResponseTx(
    tx: Prisma.TransactionClient,
    userId: string,
    idempotencyKey: string,
    providerPaymentId: string,
  ): Promise<void> {
    const row = await tx.idempotencyKey.findUnique({
      where: {
        userId_scope_key: {
          userId,
          scope: CHECKOUT_SCOPE,
          key: idempotencyKey,
        },
      },
    });
    const body = row?.responseBody as {
      payment?: { providerPaymentId: string | null } | null;
    } | null;
    if (!row || !body || !body.payment) return;
    await tx.idempotencyKey.update({
      where: { id: row.id },
      data: {
        responseBody: {
          ...(body as Record<string, unknown>),
          payment: { ...body.payment, providerPaymentId },
        } as Prisma.InputJsonValue,
      },
    });
  }

  /** The customer's own orders, newest first, cursor paginated (US-16). */
  async listOrders(userId: string, query: OrderListQuery) {
    return this.tenantContext.withUserContext(userId, false, async (tx) => {
      const where: Prisma.OrderWhereInput = { customerId: userId };
      if (query.cursor) {
        where.id = { lt: query.cursor };
      }
      const rows = await tx.order.findMany({
        where,
        take: query.limit + 1,
        orderBy: { id: 'desc' },
      });
      const items = rows.slice(0, query.limit);
      return {
        items: items.map((o) => presentOrder({ ...o, status: o.status as OrderRow['status'] })),
        nextCursor:
          rows.length > query.limit ? items[items.length - 1]!.id : null,
      };
    });
  }

  /**
   * One of the customer's own orders with merchant orders, item snapshots
   * and payment summary. Another customer's order reads as not found.
   */
  async getOrder(userId: string, id: string): Promise<CheckoutResponse> {
    return this.tenantContext.withUserContext(userId, false, async (tx) => {
      const order = await tx.order.findFirst({
        where: { id, customerId: userId },
        include: {
          merchantOrders: {
            include: { items: true },
            orderBy: { merchantId: 'asc' },
          },
          payments: { orderBy: { createdAt: 'asc' } },
        },
      });
      if (!order) {
        throw new NotFoundException('Order not found');
      }
      return presentOrderDetail(
        { ...order, status: order.status as OrderRow['status'] },
        order.merchantOrders.map((mo) =>
          presentMerchantOrder({ ...mo, status: mo.status as MerchantOrderRow['status'] }, mo.items),
        ),
        order.payments.map((p) => ({ ...p, status: p.status as PaymentRow['status'] })),
      );
    });
  }

  private async setTxUserContext(
    tx: Prisma.TransactionClient,
    userId: string,
  ): Promise<void> {
    await tx.$executeRawUnsafe(
      "SELECT set_config('app.current_user_id', $1, true)",
      userId,
    );
    await tx.$executeRawUnsafe(
      "SELECT set_config('app.is_admin', 'false', true)",
    );
    await tx.$executeRawUnsafe(
      "SELECT set_config('app.current_merchant_id', '', true)",
    );
  }

  /** Switches the merchant-tenant context within the same open transaction. */
  private async setMerchantContextInTx(
    tx: Prisma.TransactionClient,
    merchantId: string,
  ): Promise<void> {
    await tx.$executeRawUnsafe(
      "SELECT set_config('app.current_merchant_id', $1, true)",
      merchantId,
    );
  }
}