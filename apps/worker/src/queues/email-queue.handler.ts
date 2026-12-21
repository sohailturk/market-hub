import { Inject, Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { Worker, Job, Queue } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';
import { PrismaService } from '../platform/prisma.service';
import { MAIL_PORT, MailPort } from '../mail/mail.port';
import { QUEUE_EMAIL } from '../platform/bull-queue.module';
import type { AppConfig } from '@markethub/config';
import { WORKER_APP_CONFIG } from '../config/worker-config.module';

export interface EmailJobData {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

@Injectable()
export class EmailQueueHandler implements OnModuleInit, OnModuleDestroy {
  private worker!: Worker<EmailJobData>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: PinoLogger,
    @Inject(MAIL_PORT) private readonly mailPort: MailPort,
    @Inject(QUEUE_EMAIL) private readonly emailQueue: Queue,
    @Inject(WORKER_APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async onModuleInit(): Promise<void> {
    this.worker = new Worker<EmailJobData>(
      QUEUE_EMAIL,
      async (job: Job<EmailJobData>) => this.process(job),
      { connection: { url: this.config.REDIS_URL! }, concurrency: 5 },
    );

    this.worker.on('failed', (job, err) => {
      this.logger.error({ err, jobId: job?.id }, 'Email job failed');
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
  }

  private async process(job: Job<EmailJobData>): Promise<void> {
    const { to, subject, text, html } = job.data;
    await this.mailPort.send({ to, subject, text, html });
    this.logger.info({ to, subject }, 'Email sent');
  }
}