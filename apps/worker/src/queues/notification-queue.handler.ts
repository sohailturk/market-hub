import { Inject, Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { Worker, Job, Queue } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';
import { PrismaService } from '../platform/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { QUEUE_NOTIFICATION } from '../platform/bull-queue.module';
import type { AppConfig } from '@markethub/config';
import { WORKER_APP_CONFIG } from '../config/worker-config.module';
import { withSystemContext } from '../platform/system-context';

export interface NotificationJobData {
  userId: string;
  type: string;
  payload: Record<string, unknown>;
}

@Injectable()
export class NotificationQueueHandler implements OnModuleInit, OnModuleDestroy {
  private worker!: Worker<NotificationJobData>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: PinoLogger,
    @Inject(QUEUE_NOTIFICATION) private readonly notificationQueue: Queue,
    @Inject(WORKER_APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async onModuleInit(): Promise<void> {
    this.worker = new Worker<NotificationJobData>(
      QUEUE_NOTIFICATION,
      async (job: Job<NotificationJobData>) => this.process(job),
      { connection: { url: this.config.REDIS_URL! }, concurrency: 10 },
    );

    this.worker.on('failed', (job, err) => {
      this.logger.error({ err, jobId: job?.id }, 'Notification job failed');
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
  }

  private async process(job: Job<NotificationJobData>): Promise<void> {
    const { userId, type, payload } = job.data;

    await withSystemContext(this.prisma, async (tx) => {
      await tx.notification.create({
        data: {
          userId,
          type,
          payload: payload as Prisma.InputJsonValue,
        },
      });
    });

    this.logger.info({ userId, type }, 'Notification created');
  }
}