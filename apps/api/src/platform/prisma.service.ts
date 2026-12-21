import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PinoLogger } from 'nestjs-pino';
import type { AppConfig } from '@markethub/config';
import { APP_CONFIG } from '../config.module';
import { PrismaClient } from '../generated/prisma/client';

/**
 * Prisma 7 client using @prisma/adapter-pg.
 *
 * The connection string comes from app configuration. If DATABASE_URL is not
 * configured the client still constructs (so the walking-skeleton health
 * endpoint can report the dependency down) but no query can succeed.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(
    @Inject(APP_CONFIG) config: AppConfig,
    logger: PinoLogger,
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
