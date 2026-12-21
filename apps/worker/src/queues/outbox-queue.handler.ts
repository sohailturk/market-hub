import { Inject, Injectable, OnModuleInit, OnModuleDestroy, Optional } from '@nestjs/common';
import { Worker, Job, Queue } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';
import { PrismaService } from '../platform/prisma.service';
import { QUEUE_OUTBOX, QUEUE_EMAIL, QUEUE_NOTIFICATION, QUEUE_RESERVATION_EXPIRY } from '../platform/bull-queue.module';
import type { AppConfig } from '@markethub/config';
import { WORKER_APP_CONFIG } from '../config/worker-config.module';
import { WorkerMetricsService } from '../observability/metrics.service';
import { runWithTraceContext } from '../observability/trace-context';
import { withSystemContext } from '../platform/system-context';

/** Formats an integer minor unit amount as a string with 2 decimal places. */
function formatMoney(minor: number, currency: string): string {
  const major = Math.floor(minor / 100);
  const minorPart = minor % 100;
  return `${major}.${minorPart.toString().padStart(2, '0')} ${currency}`;
}

export interface OutboxJobData {
  outboxEventId: string;
  aggregateType: string;
  aggregateId: string;
  type: string;
  payload: Record<string, unknown>;
  traceContext: Record<string, unknown>;
}

@Injectable()
export class OutboxQueueHandler implements OnModuleInit, OnModuleDestroy {
  private worker!: Worker<OutboxJobData>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: PinoLogger,
    @Inject(QUEUE_EMAIL) private readonly emailQueue: Queue,
    @Inject(QUEUE_NOTIFICATION) private readonly notificationQueue: Queue,
    @Inject(QUEUE_RESERVATION_EXPIRY) private readonly reservationExpiryQueue: Queue,
    @Inject(WORKER_APP_CONFIG) private readonly config: AppConfig,
    @Optional() private readonly metrics?: WorkerMetricsService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.worker = new Worker<OutboxJobData>(
      QUEUE_OUTBOX,
      async (job: Job<OutboxJobData>) => this.process(job),
      { connection: { url: this.config.REDIS_URL! }, concurrency: 10 },
    );

    this.worker.on('failed', (job, err) => {
      this.logger.error({ err, jobId: job?.id, attemptsMade: job?.attemptsMade }, 'Outbox job failed');
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
  }

  /**
   * M13/ADR-0011: continue the API trace (traceparent stored on the outbox
   * row) as a CONSUMER span, and record job metrics. Behaviour unchanged.
   */
  private async process(job: Job<OutboxJobData>): Promise<void> {
    const start = Date.now();
    try {
      await runWithTraceContext(
        `outbox ${job.data.type}`,
        job.data.traceContext ?? {},
        () => this.processInternal(job),
      );
      this.metrics?.recordJob(QUEUE_OUTBOX, 'success', (Date.now() - start) / 1000);
    } catch (err) {
      this.metrics?.recordJob(QUEUE_OUTBOX, 'failure', (Date.now() - start) / 1000);
      throw err;
    }
  }

  private async processInternal(job: Job<OutboxJobData>): Promise<void> {
    const data = job.data;
    const { outboxEventId, type, payload } = data;

    try {
      switch (type) {
        case 'ORDER_PLACED':
          await this.handleOrderPlaced(outboxEventId, payload);
          break;

        case 'ORDER_PAID':
          await this.handleOrderPaid(outboxEventId, payload);
          break;

        case 'ORDER_CANCELLED':
          await this.handleOrderCancelled(outboxEventId, payload);
          break;

        case 'ORDER_COMPLETED':
          await this.handleOrderCompleted(outboxEventId, payload);
          break;

        case 'MERCHANT_ORDER_STATUS_CHANGED':
          await this.handleMerchantOrderStatusChanged(outboxEventId, payload);
          break;

        case 'SEND_EMAIL':
          await this.addIdempotentJob(this.emailQueue, 'send', payload, outboxEventId, 'email', { attempts: 3, backoff: { type: 'exponential', delay: 2000 } });
          break;

        case 'CREATE_NOTIFICATION':
          await this.addIdempotentJob(this.notificationQueue, 'create', payload, outboxEventId, 'notification', { attempts: 3, backoff: { type: 'exponential', delay: 1000 } });
          break;

        case 'RESERVATION_EXPIRED':
          await this.addIdempotentJob(this.reservationExpiryQueue, 'expire', payload, outboxEventId, 'reservation-expiry', { attempts: 3, backoff: { type: 'exponential', delay: 1000 } });
          break;

        default:
          this.logger.warn({ type }, 'Unknown outbox job type');
          await this.markDeadLetter(outboxEventId);
          return;
      }

      // Mark outbox event as fully processed
      await withSystemContext(this.prisma, (tx) =>
        tx.outboxEvent.update({
          where: { id: outboxEventId },
          data: { deadLetter: false },
        }),
      );
    } catch (err) {
      this.logger.error({ err, outboxEventId, type }, 'Outbox job processing failed');
      throw err; // Let BullMQ handle retry
    }
  }

  /** Add a job to a queue with an idempotent job ID based on the outbox event ID. */
  private async addIdempotentJob<T>(
    queue: Queue,
    name: string,
    data: T,
    outboxEventId: string,
    suffix: string,
    opts?: { attempts?: number; backoff?: { type: string; delay: number } },
  ): Promise<void> {
    // BullMQ custom job ids must not contain ':'; keep the deterministic
    // per-event/per-effect id using '-' so retries stay idempotent.
    const jobId = `${outboxEventId}-${suffix}`;
    await queue.add(name, data, { ...opts, jobId });
  }

  /** Resolve a customer's email from the User table. Returns null if not found. */
  private async resolveCustomerEmail(userId: string): Promise<string | null> {
    return withSystemContext(this.prisma, async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: { email: true },
      });
      return user?.email ?? null;
    });
  }

  /** Resolve the merchant owner's userId from the MerchantMember table. */
  private async resolveMerchantOwnerUserId(merchantId: string): Promise<string | null> {
    return withSystemContext(this.prisma, async (tx) => {
      const member = await tx.merchantMember.findFirst({
        where: { merchantId, role: 'OWNER' },
        select: { userId: true },
      });
      return member?.userId ?? null;
    });
  }

  private async handleOrderPlaced(eventId: string, payload: Record<string, unknown>): Promise<void> {
    const { orderId, orderNumber, customerId, totalMinor, currency } = payload as {
      orderId: string;
      orderNumber: string;
      customerId: string;
      totalMinor: number;
      currency: string;
    };

    // Resolve customer email from the User table (Issue 18 fix).
    const customerEmail = await this.resolveCustomerEmail(customerId);

    // Send order confirmation email
    if (customerEmail) {
      await this.addIdempotentJob(this.emailQueue, 'send', {
        to: customerEmail,
        subject: `Order ${orderNumber} confirmed`,
        text: `Your order ${orderNumber} has been placed. Total: ${formatMoney(totalMinor, currency)}`,
      }, eventId, 'email-confirmation', { attempts: 3, backoff: { type: 'exponential', delay: 2000 } });
    } else {
      this.logger.warn({ customerId, orderId }, 'No email found for customer, skipping order confirmation email');
    }

    // Create notification for customer (Issue 18 fix: use correct userId).
    await this.addIdempotentJob(this.notificationQueue, 'create', {
      userId: customerId,
      type: 'ORDER_PLACED',
      payload: { orderId, orderNumber, totalMinor, currency },
    }, eventId, 'notification', { attempts: 3, backoff: { type: 'exponential', delay: 1000 } });

    this.logger.info({ orderId, orderNumber }, 'Order placed notifications queued');
  }

  private async handleOrderPaid(eventId: string, payload: Record<string, unknown>): Promise<void> {
    const { orderId, orderNumber, customerId, totalMinor, currency } = payload as {
      orderId: string;
      orderNumber: string;
      customerId: string;
      totalMinor: number;
      currency: string;
    };

    // Resolve customer email from the User table (Issue 18 fix).
    const customerEmail = await this.resolveCustomerEmail(customerId);

    if (customerEmail) {
      await this.addIdempotentJob(this.emailQueue, 'send', {
        to: customerEmail,
        subject: `Order ${orderNumber} paid`,
        text: `Your payment for order ${orderNumber} was successful. Total: ${formatMoney(totalMinor, currency)}`,
      }, eventId, 'email-paid', { attempts: 3, backoff: { type: 'exponential', delay: 2000 } });
    } else {
      this.logger.warn({ customerId, orderId }, 'No email found for customer, skipping order paid email');
    }

    await this.addIdempotentJob(this.notificationQueue, 'create', {
      userId: customerId,
      type: 'ORDER_PAID',
      payload: { orderId, orderNumber, totalMinor, currency },
    }, eventId, 'notification', { attempts: 3, backoff: { type: 'exponential', delay: 1000 } });

    this.logger.info({ orderId }, 'Order paid notifications queued');
  }

  private async handleOrderCancelled(eventId: string, payload: Record<string, unknown>): Promise<void> {
    const { orderId, orderNumber, customerId } = payload as {
      orderId: string;
      orderNumber: string;
      customerId: string;
    };

    // Resolve customer email from the User table (Issue 18 fix).
    const customerEmail = await this.resolveCustomerEmail(customerId);

    if (customerEmail) {
      await this.addIdempotentJob(this.emailQueue, 'send', {
        to: customerEmail,
        subject: `Order ${orderNumber} cancelled`,
        text: `Your order ${orderNumber} has been cancelled.`,
      }, eventId, 'email-cancelled', { attempts: 3, backoff: { type: 'exponential', delay: 2000 } });
    } else {
      this.logger.warn({ customerId, orderId }, 'No email found for customer, skipping order cancelled email');
    }

    await this.addIdempotentJob(this.notificationQueue, 'create', {
      userId: customerId,
      type: 'ORDER_CANCELLED',
      payload: { orderId, orderNumber },
    }, eventId, 'notification', { attempts: 3, backoff: { type: 'exponential', delay: 1000 } });

    this.logger.info({ orderId }, 'Order cancelled notifications queued');
  }

  private async handleOrderCompleted(eventId: string, payload: Record<string, unknown>): Promise<void> {
    const { orderId, orderNumber, customerId } = payload as {
      orderId: string;
      orderNumber: string;
      customerId: string;
    };

    // Resolve customer email from the User table (Issue 18 fix).
    const customerEmail = await this.resolveCustomerEmail(customerId);

    if (customerEmail) {
      await this.addIdempotentJob(this.emailQueue, 'send', {
        to: customerEmail,
        subject: `Order ${orderNumber} completed`,
        text: `Your order ${orderNumber} has been delivered and completed.`,
      }, eventId, 'email-completed', { attempts: 3, backoff: { type: 'exponential', delay: 2000 } });
    } else {
      this.logger.warn({ customerId, orderId }, 'No email found for customer, skipping order completed email');
    }

    await this.addIdempotentJob(this.notificationQueue, 'create', {
      userId: customerId,
      type: 'ORDER_COMPLETED',
      payload: { orderId, orderNumber },
    }, eventId, 'notification', { attempts: 3, backoff: { type: 'exponential', delay: 1000 } });

    this.logger.info({ orderId }, 'Order completed notifications queued');
  }

  private async handleMerchantOrderStatusChanged(eventId: string, payload: Record<string, unknown>): Promise<void> {
    const { merchantOrderId, orderId, merchantId, newStatus } = payload as {
      merchantOrderId: string;
      orderId: string;
      merchantId: string;
      newStatus: string;
    };

    // Resolve the merchant owner's userId (Issue 18 fix: don't use merchantId as userId).
    const ownerUserId = await this.resolveMerchantOwnerUserId(merchantId);

    if (ownerUserId) {
      // Notify merchant owner about status change
      await this.addIdempotentJob(this.notificationQueue, 'create', {
        userId: ownerUserId,
        type: 'MERCHANT_ORDER_STATUS_CHANGED',
        payload: { merchantOrderId, orderId, merchantId, status: newStatus },
      }, eventId, 'notification', { attempts: 3, backoff: { type: 'exponential', delay: 1000 } });
    } else {
      this.logger.warn({ merchantId, merchantOrderId }, 'No merchant owner found, skipping status change notification');
    }

    this.logger.info({ merchantOrderId, status: newStatus }, 'Merchant order status change notification queued');
  }

  private async markDeadLetter(eventId: string): Promise<void> {
    await withSystemContext(this.prisma, (tx) =>
      tx.outboxEvent.update({
        where: { id: eventId },
        data: { deadLetter: true },
      }),
    );
  }
}
