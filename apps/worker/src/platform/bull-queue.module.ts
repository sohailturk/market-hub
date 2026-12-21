import { Global, Module, Provider } from '@nestjs/common';
import { Queue } from 'bullmq';
import type { AppConfig } from '@markethub/config';
import { WORKER_APP_CONFIG } from '../config/worker-config.module';

export const QUEUE_OUTBOX = 'outbox';
export const QUEUE_EMAIL = 'email';
export const QUEUE_NOTIFICATION = 'notification';
export const QUEUE_RESERVATION_EXPIRY = 'reservation-expiry';

export type QueueName =
  | typeof QUEUE_OUTBOX
  | typeof QUEUE_EMAIL
  | typeof QUEUE_NOTIFICATION
  | typeof QUEUE_RESERVATION_EXPIRY;

const queueProviders: Provider[] = [
  {
    provide: QUEUE_OUTBOX,
    useFactory: (config: AppConfig) =>
      new Queue(QUEUE_OUTBOX, { 
        connection: { url: config.REDIS_URL! }, 
        defaultJobOptions: { removeOnComplete: 100, removeOnFail: 500 } 
      }),
    inject: [WORKER_APP_CONFIG],
  },
  {
    provide: QUEUE_EMAIL,
    useFactory: (config: AppConfig) =>
      new Queue(QUEUE_EMAIL, { 
        connection: { url: config.REDIS_URL! }, 
        defaultJobOptions: { removeOnComplete: 100, removeOnFail: 500 } 
      }),
    inject: [WORKER_APP_CONFIG],
  },
  {
    provide: QUEUE_NOTIFICATION,
    useFactory: (config: AppConfig) =>
      new Queue(QUEUE_NOTIFICATION, { 
        connection: { url: config.REDIS_URL! }, 
        defaultJobOptions: { removeOnComplete: 100, removeOnFail: 500 } 
      }),
    inject: [WORKER_APP_CONFIG],
  },
  {
    provide: QUEUE_RESERVATION_EXPIRY,
    useFactory: (config: AppConfig) =>
      new Queue(QUEUE_RESERVATION_EXPIRY, { 
        connection: { url: config.REDIS_URL! }, 
        defaultJobOptions: { removeOnComplete: 100, removeOnFail: 500 } 
      }),
    inject: [WORKER_APP_CONFIG],
  },
];

@Global()
@Module({
  providers: queueProviders,
  exports: [
    QUEUE_OUTBOX,
    QUEUE_EMAIL,
    QUEUE_NOTIFICATION,
    QUEUE_RESERVATION_EXPIRY,
  ],
})
export class BullQueueModule {}