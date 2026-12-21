import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PinoLogger } from 'nestjs-pino';
import type { AppConfig } from '@markethub/config';
import { PrismaClient } from '../generated/prisma/client';
import { WORKER_APP_CONFIG } from '../config/worker-config.module';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(
    logger: PinoLogger,
    @Inject(WORKER_APP_CONFIG) config: AppConfig,
  ) {
    super({
      adapter: new PrismaPg(
        {
          connectionString:
            config.DATABASE_URL ??
            'postgresql://markethub_unconfigured:invalid@127.0.0.1:1/markethub',
        },
        {
          onPoolError: (err: Error) =>
            logger.error({ err }, 'prisma pg pool error'),
        },
      ),
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}