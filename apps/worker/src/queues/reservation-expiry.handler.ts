import { Inject, Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { Worker, Job, Queue } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';
import { PrismaService } from '../platform/prisma.service';
import { QUEUE_RESERVATION_EXPIRY } from '../platform/bull-queue.module';
import type { AppConfig } from '@markethub/config';
import { WORKER_APP_CONFIG } from '../config/worker-config.module';
import { withSystemContext } from '../platform/system-context';

export interface ReservationExpiryJobData {
  reservationId: string;
}

const SWEEP_INTERVAL_MS = 60_000; // Sweep for expired reservations every minute

@Injectable()
export class ReservationExpiryHandler implements OnModuleInit, OnModuleDestroy {
  private worker!: Worker<ReservationExpiryJobData>;
  private sweepTimer: NodeJS.Timeout | null = null;
  private isRunning = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: PinoLogger,
    @Inject(QUEUE_RESERVATION_EXPIRY) private readonly reservationExpiryQueue: Queue,
    @Inject(WORKER_APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async onModuleInit(): Promise<void> {
    this.worker = new Worker<ReservationExpiryJobData>(
      QUEUE_RESERVATION_EXPIRY,
      async (job: Job<ReservationExpiryJobData>) => this.process(job),
      { connection: { url: this.config.REDIS_URL! }, concurrency: 5 },
    );

    this.worker.on('failed', (job, err) => {
      this.logger.error({ err, jobId: job?.id }, 'Reservation expiry job failed');
    });

    // Start periodic sweeper for expired HELD reservations that were never enqueued
    this.startSweeper();
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    this.stopSweeper();
  }

  private async process(job: Job<ReservationExpiryJobData>): Promise<void> {
    const { reservationId } = job.data;

    await withSystemContext(this.prisma, async (tx) => {
      // Lock the reservation row to prevent concurrent expiry processing
      const reservation = await tx.inventoryReservation.findUnique({
        where: { id: reservationId },
        include: { variant: { include: { merchant: true } } },
        // FOR UPDATE via raw query below for proper locking
      });

      if (!reservation) {
        this.logger.warn({ reservationId }, 'Reservation not found for expiry');
        return;
      }

      if (reservation.status !== 'HELD') {
        this.logger.info({ reservationId, status: reservation.status }, 'Reservation already processed, skipping expiry');
        return;
      }

      // Atomically transition HELD -> EXPIRED using conditional update
      const updated = await tx.$executeRawUnsafe(
        `UPDATE "InventoryReservation"
         SET status = 'EXPIRED', "updated_at" = NOW()
         WHERE id = $1
           AND status = 'HELD'`,
        reservationId,
      );

      if (updated === 0) {
        // Another transaction already transitioned this reservation
        this.logger.info({ reservationId }, 'Reservation already transitioned by another worker');
        return;
      }

      // Decrease reserved count on InventoryItem (on_hand is unchanged)
      await tx.inventoryItem.update({
        where: { variantId: reservation.variantId, merchantId: reservation.variant.merchantId },
        data: {
          reserved: { decrement: reservation.quantity },
          version: { increment: 1 },
        },
      });

      // Write StockMovement with zero delta (no on_hand change) and EXPIRY reason
      await tx.stockMovement.create({
        data: {
          variantId: reservation.variantId,
          merchantId: reservation.variant.merchantId,
          delta: 0,
          reason: 'EXPIRY',
          refType: 'InventoryReservation',
          refId: reservationId,
          actorId: null,
        },
      });

      this.logger.info({ reservationId }, 'Reservation expired and released');
    });
  }

  /** Periodic sweeper: finds HELD reservations past their expiresAt and enqueues expiry jobs. */
  private startSweeper(): void {
    this.isRunning = true;
    this.sweepTimer = setInterval(() => this.sweepExpiredReservations(), SWEEP_INTERVAL_MS);
    this.sweepTimer.unref();
    this.logger.info('Reservation expiry sweeper started');
  }

  private stopSweeper(): void {
    this.isRunning = false;
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
    this.logger.info('Reservation expiry sweeper stopped');
  }

  private async sweepExpiredReservations(): Promise<void> {
    if (!this.isRunning) return;

    try {
      const expired = await withSystemContext(this.prisma, (tx) =>
        tx.inventoryReservation.findMany({
          where: {
            status: 'HELD',
            expiresAt: { lt: new Date() },
          },
          select: { id: true },
          take: 100,
        }),
      );

      for (const res of expired) {
        try {
          await this.reservationExpiryQueue.add('expire', { reservationId: res.id }, {
            attempts: 3,
            backoff: { type: 'exponential', delay: 1000 },
          });
        } catch (err) {
          this.logger.error({ err, reservationId: res.id }, 'Failed to enqueue reservation expiry');
        }
      }

      if (expired.length > 0) {
        this.logger.info({ count: expired.length }, 'Enqueued expired reservations for expiry processing');
      }
    } catch (err) {
      this.logger.error({ err }, 'Reservation expiry sweep error');
    }
  }
}
