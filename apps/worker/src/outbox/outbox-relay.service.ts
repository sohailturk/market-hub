import { Inject, Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { Queue } from 'bullmq';
import { PrismaService } from '../platform/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { QUEUE_OUTBOX, QUEUE_EMAIL, QUEUE_NOTIFICATION, QUEUE_RESERVATION_EXPIRY } from '../platform/bull-queue.module';
import { WorkerMetricsService } from '../observability/metrics.service';
import { withSystemContext } from '../platform/system-context';

export interface OutboxJobData {
  outboxEventId: string;
  aggregateType: string;
  aggregateId: string;
  type: string;
  payload: Record<string, unknown>;
  traceContext: Record<string, unknown>;
}

const MAX_ATTEMPTS = 5;

@Injectable()
export class OutboxRelayService implements OnModuleInit, OnModuleDestroy {
  private readonly batchSize = 100;
  private readonly pollIntervalMs = 5000;
  private pollTimer: NodeJS.Timeout | null = null;
  private isRunning = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: PinoLogger,
    @Inject(QUEUE_OUTBOX) private readonly outboxQueue: Queue,
    @Inject(QUEUE_EMAIL) private readonly emailQueue: Queue,
    @Inject(QUEUE_NOTIFICATION) private readonly notificationQueue: Queue,
    @Inject(QUEUE_RESERVATION_EXPIRY) private readonly reservationExpiryQueue: Queue,
    private readonly metrics: WorkerMetricsService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.startPolling();
  }

  async onModuleDestroy(): Promise<void> {
    await this.stopPolling();
  }

  private async startPolling(): Promise<void> {
    this.isRunning = true;
    this.pollTimer = setInterval(() => this.pollOutbox(), this.pollIntervalMs);
    this.pollTimer.unref();
    this.logger.info('Outbox relay started');
  }

  private async stopPolling(): Promise<void> {
    this.isRunning = false;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.logger.info('Outbox relay stopped');
  }

  private async pollOutbox(): Promise<void> {
    if (!this.isRunning) return;

    try {
      // Fetch candidate event IDs without claiming them yet
      const eventIds = await withSystemContext(this.prisma, async (tx) => {
        const rows = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM "OutboxEvent"
          WHERE "published_at" IS NULL
            AND "dead_letter" = false
            AND "attempts" < ${MAX_ATTEMPTS}
          ORDER BY "created_at"
          LIMIT ${this.batchSize}
        `;
        return rows.map((r) => r.id);
      });

      for (const eventId of eventIds) {
        await this.processEvent(eventId);
      }
    } catch (err) {
      this.logger.error({ err }, 'Outbox relay poll error');
    }
  }

  /**
   * Processes a single outbox event atomically: claims it (increments attempts),
   * enqueues the corresponding job, and marks it published on success.
   * If enqueue fails, the attempt is recorded and the event remains for retry.
   * Events exceeding MAX_ATTEMPTS are marked dead_letter.
   */
  private async processEvent(eventId: string): Promise<void> {
    // First, claim the event by incrementing attempts inside a transaction.
    // We use a conditional UPDATE to avoid lost updates if another worker
    // already claimed this event.
    const claimed = await withSystemContext(this.prisma, async (tx) => {
      const result = await tx.$queryRaw<Array<{
        id: string;
        aggregate_type: string;
        aggregate_id: string;
        type: string;
        payload: Prisma.JsonValue;
        trace_context: Prisma.JsonValue;
        attempts: number;
      }>>`
        UPDATE "OutboxEvent"
        SET "attempts" = "attempts" + 1
        WHERE id = ${eventId}
          AND "published_at" IS NULL
          AND "dead_letter" = false
          AND "attempts" < ${MAX_ATTEMPTS}
        RETURNING id, "aggregate_type", "aggregate_id", type, payload, "trace_context", "attempts"
      `;
      return result[0] ?? null;
    });

    if (!claimed) {
      // Event was already claimed by another worker, or is no longer claimable.
      return;
    }

    const event = {
      id: claimed.id,
      aggregateType: claimed.aggregate_type,
      aggregateId: claimed.aggregate_id,
      type: claimed.type,
      payload: claimed.payload,
      traceContext: claimed.trace_context,
      attempts: Number(claimed.attempts),
    };

    const jobData: OutboxJobData = {
      outboxEventId: event.id,
      aggregateType: event.aggregateType,
      aggregateId: event.aggregateId,
      type: event.type,
      payload: (event.payload as Record<string, unknown>) ?? {},
      traceContext: (event.traceContext as Record<string, unknown>) ?? {},
    };

    try {
      switch (event.type) {
        case 'ORDER_PLACED':
        case 'ORDER_PAID':
        case 'ORDER_CANCELLED':
        case 'ORDER_COMPLETED':
        case 'MERCHANT_ORDER_STATUS_CHANGED':
          await this.outboxQueue.add(event.type, jobData, {
            jobId: `${event.id}-outbox`,
            attempts: 5,
            backoff: { type: 'exponential', delay: 1000 },
          });
          break;

        case 'SEND_EMAIL':
          // Downstream handlers consume the event payload directly, not the
          // outbox envelope (which carries OutboxJobData metadata).
          await this.emailQueue.add('send', event.payload as Record<string, unknown>, {
            jobId: `${event.id}-email`,
            attempts: 3,
            backoff: { type: 'exponential', delay: 2000 },
          });
          break;

        case 'CREATE_NOTIFICATION':
          await this.notificationQueue.add(
            'create',
            event.payload as Record<string, unknown>,
            {
              jobId: `${event.id}-notification`,
              attempts: 3,
              backoff: { type: 'exponential', delay: 1000 },
            },
          );
          break;

        case 'RESERVATION_EXPIRED':
          await this.reservationExpiryQueue.add(
            'expire',
            event.payload as Record<string, unknown>,
            {
              jobId: `${event.id}-reservation-expiry`,
              attempts: 3,
              backoff: { type: 'exponential', delay: 1000 },
            },
          );
          break;

        default:
          this.logger.warn({ eventType: event.type }, 'Unknown outbox event type, marking dead letter');
          await this.markDeadLetter(event.id);
          return;
      }

      // Only mark as published AFTER successful enqueue.
      await this.markPublished(event.id);
      this.metrics.recordOutboxPublished(event.type);
    } catch (err) {
      this.metrics.recordOutboxFailed(event.type);
      this.logger.error({ err, eventId: event.id, attempts: event.attempts }, 'Failed to enqueue outbox event');
      // Enqueue failed. The attempt was already recorded (attempts incremented).
      // If we've reached MAX_ATTEMPTS, mark as dead_letter so it's not retried forever.
      if (event.attempts >= MAX_ATTEMPTS) {
        await this.markDeadLetter(event.id);
      }
      // published_at stays NULL, so the event can be retried on the next poll.
    }
  }

  private async markPublished(eventId: string): Promise<void> {
    await withSystemContext(this.prisma, (tx) =>
      tx.outboxEvent.update({
        where: { id: eventId },
        data: { publishedAt: new Date() },
      }),
    );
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
