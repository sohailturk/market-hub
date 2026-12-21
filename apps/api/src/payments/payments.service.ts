import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { AppConfig } from '@markethub/config';
import { APP_CONFIG } from '../config.module';
import { PrismaService } from '../platform/prisma.service';
import { Prisma } from '../generated/prisma/client';
import {
  createFakeWebhookSignature,
  FAKE_PROVIDER,
  WEBHOOK_TOLERANCE_SECONDS,
} from './fake-payment.adapter';

/**
 * Fake-provider webhook payload (OPEN-PAY-1: proposed contract, to be
 * ratified with ADR-0008). The signature covers the raw body bytes, so the
 * payload is parsed only after HMAC + timestamp verification.
 */
const webhookPayloadSchema = z.object({
  providerEventId: z.string().min(1).max(200),
  type: z.enum(['payment.succeeded', 'payment.failed']),
  providerPaymentId: z.string().min(1).max(200),
  orderId: z.uuid(),
  amountMinor: z.number().int().nonnegative(),
  currency: z.string().min(3).max(3),
  failureCode: z.string().trim().max(100).optional(),
});
type WebhookPayload = z.infer<typeof webhookPayloadSchema>;

export interface WebhookResult {
  received: true;
  duplicate: boolean;
}

interface LockedPaymentRow {
  id: string;
  orderId: string;
  status: string;
  amountMinor: bigint;
  currency: string;
}

interface LockedOrderRow {
  id: string;
  orderNumber: string;
  status: string;
  currency: string;
  totalMinor: bigint;
  customerId: string;
}

interface LockedReservationRow {
  id: string;
  variantId: string;
  quantity: number;
  status: string;
}

interface LockedInventoryRow {
  variantId: string;
  merchantId: string;
  onHand: number;
  reserved: number;
}

/**
 * Webhook processing (M8, ADR-0008): verify the HMAC signature and
 * timestamp before any work; insert the PaymentEvent inside one
 * transaction, where the unique (provider, provider_event_id) constraint
 * makes a duplicate a no-op 200. New events lock the payment, ignore
 * final states, verify amount/currency against the stored payment, then
 * apply the success or failure effect with order history and an outbox
 * event in the same transaction.
 *
 * Late success for an EXPIRED order: if stock cannot be re-reserved the
 * payment becomes REFUND_REQUIRED (approved). If it CAN be re-reserved,
 * the branch is blocked by OPEN-SM-4 (EXPIRED → PAID is not an approved
 * transition), so the event is rejected with 409 and nothing is applied
 * until a human decision resolves it.
 */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly cls: ClsService,
  ) {}

  async handleWebhook(
    rawBody: string,
    signature: string | undefined,
    timestamp: string | undefined,
  ): Promise<WebhookResult> {
    if (!this.hasValidSignature(rawBody, signature, timestamp)) {
      throw new UnauthorizedException('Invalid webhook signature');
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      throw new BadRequestException('Malformed webhook payload');
    }
    const payloadResult = webhookPayloadSchema.safeParse(parsed);
    if (!payloadResult.success) {
      throw new BadRequestException('Invalid webhook payload');
    }
    const payload = payloadResult.data;

    return this.prisma.$transaction(
      async (tx) => {
        // Webhook processing uses admin/system context for the whole
        // transaction: it spans the order, payment, outbox history, and
        // merchant-owned stock rows for all merchants in the order.
        await tx.$executeRawUnsafe(
          "SELECT set_config('app.is_admin', 'true', true)",
        );
        await tx.$executeRawUnsafe(
          "SELECT set_config('app.current_user_id', '', true)",
        );
        await tx.$executeRawUnsafe(
          "SELECT set_config('app.current_merchant_id', '', true)",
        );

        // Deduplicate: a unique-constraint conflict means this exact event
        // was already processed; apply no second effect.
        const inserted = await tx.$queryRawUnsafe<{ id: string }[]>(
          `INSERT INTO "PaymentEvent"
             ("provider", "provider_event_id", "type", "payload", "received_at")
           VALUES ($1, $2, $3, $4::jsonb, NOW())
           ON CONFLICT ("provider", "provider_event_id") DO NOTHING
           RETURNING "id"`,
          FAKE_PROVIDER,
          payload.providerEventId,
          payload.type,
          JSON.stringify(payload),
        );
        if (inserted.length === 0) {
          return { received: true, duplicate: true } satisfies WebhookResult;
        }
        const eventId = inserted[0]!.id;

        const paymentRows = await tx.$queryRawUnsafe<LockedPaymentRow[]>(
          `SELECT "id" AS "id",
                  "order_id" AS "orderId",
                  "status" AS "status",
                  "amount_minor" AS "amountMinor",
                  "currency" AS "currency"
           FROM "Payment"
           WHERE "provider" = $1 AND "provider_payment_id" = $2
           FOR UPDATE`,
          FAKE_PROVIDER,
          payload.providerPaymentId,
        );
        const payment = paymentRows[0];
        if (!payment) {
          throw new NotFoundException('Payment not found');
        }
        if (payload.orderId !== payment.orderId) {
          throw new BadRequestException(
            'Webhook order does not match payment',
          );
        }

        const orderRows = await tx.$queryRawUnsafe<LockedOrderRow[]>(
          `SELECT "id" AS "id",
                  "order_number" AS "orderNumber",
                  "status" AS "status",
                  "currency" AS "currency",
                  "total_minor" AS "totalMinor",
                  "customer_id" AS "customerId"
           FROM "Order"
           WHERE "id" = $1
           FOR UPDATE`,
          payment.orderId,
        );
        const order = orderRows[0];
        if (!order) {
          throw new NotFoundException('Order not found');
        }

        // Keep admin/system context for the remaining mutations. Webhook
        // processing spans the order, payment, outbox history, and stock rows
        // owned by multiple merchants (InventoryItem, InventoryReservation,
        // StockMovement); customer-scoped RLS cannot update merchant-owned
        // stock. The webhook signature, payment/order match, amount/currency
        // checks and legal state transitions are enforced above/below in this
        // service before any mutation.

        // Final payment states never change; a later event for an already
        // final payment is acknowledged and ignored.
        if (payment.status !== 'PENDING') {
          await this.markProcessed(tx, eventId);
          return { received: true, duplicate: false } satisfies WebhookResult;
        }

        // Never trust the provider payload over our own records: the amount
        // and currency must match the stored payment (OPEN-PAY-3 decision).
        if (
          BigInt(payload.amountMinor) !== payment.amountMinor ||
          payload.currency !== payment.currency
        ) {
          throw new BadRequestException(
            'Webhook amount does not match payment',
          );
        }

        const reservations =
          await tx.$queryRawUnsafe<LockedReservationRow[]>(
            `SELECT "id" AS "id",
                    "variant_id" AS "variantId",
                    "quantity" AS "quantity",
                    "status" AS "status"
             FROM "InventoryReservation"
             WHERE "order_id" = $1
             ORDER BY "variant_id" ASC
             FOR UPDATE`,
            order.id,
          );

        if (payload.type === 'payment.succeeded') {
          await this.applySuccess(tx, payload, payment, order, reservations, eventId);
        } else {
          await this.applyFailure(tx, payload, payment, order, reservations, eventId);
        }

        return { received: true, duplicate: false } satisfies WebhookResult;
      },
      { timeout: 30_000, maxWait: 10_000 },
    );
  }

  private async applySuccess(
    tx: Prisma.TransactionClient,
    payload: WebhookPayload,
    payment: LockedPaymentRow,
    order: LockedOrderRow,
    reservations: LockedReservationRow[],
    eventId: string,
  ): Promise<void> {
    const held = reservations.filter((r) => r.status === 'HELD');
    const allHeld =
      reservations.length > 0 && held.length === reservations.length;

    if (order.status === 'PENDING_PAYMENT' && allHeld) {
      // Commit the held stock: on_hand and reserved both fall by the
      // reserved quantity, with an append-only SALE movement each.
      for (const reservation of held) {
        const inventory = await this.lockInventory(tx, reservation.variantId);
        if (
          !inventory ||
          inventory.onHand < reservation.quantity ||
          inventory.reserved < reservation.quantity
        ) {
          throw new BadRequestException(
            'Reserved stock is inconsistent with the order',
          );
        }
        await tx.inventoryItem.update({
          where: { variantId: reservation.variantId },
          data: {
            onHand: inventory.onHand - reservation.quantity,
            reserved: inventory.reserved - reservation.quantity,
            version: { increment: 1 },
          },
        });
        await tx.stockMovement.create({
          data: {
            variantId: reservation.variantId,
            merchantId: inventory.merchantId,
            delta: -reservation.quantity,
            reason: 'SALE',
            refType: 'Order',
            refId: order.id,
            actorId: null,
          },
        });
        await tx.inventoryReservation.update({
          where: { id: reservation.id },
          data: { status: 'COMMITTED' },
        });
      }

      await tx.payment.update({
        where: { id: payment.id },
        data: { status: 'SUCCEEDED', failureCode: null },
      });
      await tx.order.update({
        where: { id: order.id },
        data: { status: 'PAID' },
      });
      await tx.orderStatusHistory.create({
        data: {
          entityType: 'Order',
          entityId: order.id,
          fromStatus: 'PENDING_PAYMENT',
          toStatus: 'PAID',
          actorId: null,
          reason: 'PAYMENT_SUCCEEDED',
        },
      });
      await tx.outboxEvent.create({
        data: {
          aggregateType: 'Order',
          aggregateId: order.id,
          type: 'ORDER_PAID',
          payload: {
            orderId: order.id,
            orderNumber: order.orderNumber,
            customerId: order.customerId,
            totalMinor: Number(order.totalMinor),
            currency: order.currency,
          } as Prisma.InputJsonValue,
          traceContext: {
            requestId: this.cls.getId() ?? null,
          } as Prisma.InputJsonValue,
        },
      });

      await this.markProcessed(tx, eventId);
      return;
    }

    if (order.status === 'EXPIRED') {
      // Late success: the original holds are gone. Try to re-reserve the
      // non-HELD quantities; if stock is unavailable the payment becomes
      // REFUND_REQUIRED. If stock IS available the success branch is
      // blocked by OPEN-SM-4, so reject without applying anything.
      const needed = new Map<string, number>();
      for (const reservation of reservations) {
        if (reservation.status === 'HELD') continue;
        needed.set(
          reservation.variantId,
          (needed.get(reservation.variantId) ?? 0) + reservation.quantity,
        );
      }

      let canReReserve = true;
      for (const variantId of [...needed.keys()].sort()) {
        const inventory = await this.lockInventory(tx, variantId);
        if (
          !inventory ||
          inventory.onHand - inventory.reserved < needed.get(variantId)!
        ) {
          canReReserve = false;
          break;
        }
      }

      if (!canReReserve) {
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: 'REFUND_REQUIRED' },
        });
        await this.markProcessed(tx, eventId);
        return;
      }

      throw new ConflictException(
        'Late payment success for an expired order is not yet decidable (OPEN-SM-4)',
      );
    }

    // PENDING_PAYMENT with non-HELD reservations is an invariant violation.
    if (order.status === 'PENDING_PAYMENT' && !allHeld) {
      throw new ConflictException(
        'PENDING_PAYMENT order has non-HELD reservations; inconsistent state',
      );
    }

    // Any other order state with a still-PENDING payment is inconsistent
    // with the approved machines: acknowledge, change nothing.
    await this.markProcessed(tx, eventId);
    void payload;
  }

  private async applyFailure(
    tx: Prisma.TransactionClient,
    payload: WebhookPayload,
    payment: LockedPaymentRow,
    order: LockedOrderRow,
    reservations: LockedReservationRow[],
    eventId: string,
  ): Promise<void> {
    await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: 'FAILED',
        failureCode: payload.failureCode ?? null,
      },
    });

    if (order.status === 'PENDING_PAYMENT') {
      for (const reservation of reservations) {
        if (reservation.status !== 'HELD') continue;
        const inventory = await this.lockInventory(tx, reservation.variantId);
        if (!inventory || inventory.reserved < reservation.quantity) {
          throw new BadRequestException(
            'Reserved stock is inconsistent with the order',
          );
        }
        await tx.inventoryItem.update({
          where: { variantId: reservation.variantId },
          data: {
            reserved: inventory.reserved - reservation.quantity,
            version: { increment: 1 },
          },
        });
        await tx.inventoryReservation.update({
          where: { id: reservation.id },
          data: { status: 'RELEASED' },
        });
      }

      await tx.order.update({
        where: { id: order.id },
        data: { status: 'PAYMENT_FAILED' },
      });
      await tx.orderStatusHistory.create({
        data: {
          entityType: 'Order',
          entityId: order.id,
          fromStatus: 'PENDING_PAYMENT',
          toStatus: 'PAYMENT_FAILED',
          actorId: null,
          reason: 'PAYMENT_FAILED',
        },
      });
    }
    // EXPIRED orders keep their state (EXPIRED → PAYMENT_FAILED is not an
    // approved transition) and their EXPIRED reservations are terminal.

    await this.markProcessed(tx, eventId);
  }

  private async lockInventory(
    tx: Prisma.TransactionClient,
    variantId: string,
  ): Promise<LockedInventoryRow | null> {
    const rows = await tx.$queryRawUnsafe<LockedInventoryRow[]>(
      `SELECT "variant_id" AS "variantId",
              "merchant_id" AS "merchantId",
              "on_hand" AS "onHand",
              "reserved" AS "reserved"
       FROM "InventoryItem"
       WHERE "variant_id" = $1
       FOR UPDATE`,
      variantId,
    );
    return rows[0] ?? null;
  }

  private async markProcessed(
    tx: Prisma.TransactionClient,
    eventId: string,
  ): Promise<void> {
    await tx.paymentEvent.update({
      where: { id: eventId },
      data: { processedAt: new Date() },
    });
  }

  private hasValidSignature(
    rawBody: string,
    signature: string | undefined,
    timestamp: string | undefined,
  ): boolean {
    if (!signature || !timestamp) return false;
    const timestampSeconds = Number(timestamp);
    if (!Number.isFinite(timestampSeconds)) return false;
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (
      Math.abs(nowSeconds - timestampSeconds) > WEBHOOK_TOLERANCE_SECONDS
    ) {
      return false;
    }
    const expected = createFakeWebhookSignature(
      this.config.PAYMENT_WEBHOOK_SECRET,
      timestamp,
      rawBody,
    );
    const expectedBuf = Buffer.from(expected, 'hex');
    const givenBuf = Buffer.from(signature, 'hex');
    if (expectedBuf.length !== givenBuf.length) return false;
    return timingSafeEqual(expectedBuf, givenBuf);
  }
}
