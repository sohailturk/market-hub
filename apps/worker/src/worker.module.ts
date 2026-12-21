import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { WorkerConfigModule, WORKER_APP_CONFIG } from './config/worker-config.module';
import type { AppConfig } from '@markethub/config';
import { WorkerPrismaModule } from './platform/prisma.module';
import { BullQueueModule } from './platform/bull-queue.module';
import { OutboxRelayService } from './outbox/outbox-relay.service';
import { EmailQueueHandler } from './queues/email-queue.handler';
import { NotificationQueueHandler } from './queues/notification-queue.handler';
import { ReservationExpiryHandler } from './queues/reservation-expiry.handler';
import { OutboxQueueHandler } from './queues/outbox-queue.handler';
import { SmtpMailAdapter } from './mail/smtp-mail.adapter';
import { MAIL_PORT } from './mail/mail.port';
import { randomUUID } from 'node:crypto';
import { WorkerMetricsService } from './observability/metrics.service';
import { MetricsServerService } from './observability/metrics-server.service';

/**
 * pino-pretty is a dev-only dependency and is pruned from production images.
 * Compose runs images with NODE_ENV=development, so only enable the transport
 * when the module is actually resolvable at runtime.
 */
function hasPinoPretty(): boolean {
  try {
    require.resolve('pino-pretty');
    return true;
  } catch {
    return false;
  }
}

@Module({
  imports: [
    LoggerModule.forRootAsync({
      inject: [WORKER_APP_CONFIG],
      useFactory: (config: AppConfig) => ({
        pinoHttp: {
          level: config.LOG_LEVEL,
          genReqId: () => randomUUID(),
          transport:
            config.NODE_ENV === 'development' && hasPinoPretty()
              ? { target: 'pino-pretty', options: { singleLine: true } }
              : undefined,
          redact: {
            paths: ['req.headers.authorization', 'req.headers.cookie'],
            censor: '[REDACTED]',
          },
        },
      }),
    }),
    WorkerConfigModule,
    WorkerPrismaModule,
    BullQueueModule,
  ],
  providers: [
    WorkerMetricsService,
    MetricsServerService,
    SmtpMailAdapter,
    { provide: MAIL_PORT, useExisting: SmtpMailAdapter },
    OutboxRelayService,
    EmailQueueHandler,
    NotificationQueueHandler,
    ReservationExpiryHandler,
    OutboxQueueHandler,
  ],
})
export class WorkerModule {}