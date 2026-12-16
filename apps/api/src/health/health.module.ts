import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import Redis from 'ioredis';
import { Pool } from 'pg';
import { PinoLogger } from 'nestjs-pino';
import type { AppConfig } from '@markethub/config';
import { APP_CONFIG } from '../config.module';
import { HealthController } from './health.controller';
import { PgHealthIndicator } from './pg.health';
import { RedisHealthIndicator } from './redis.health';
import { ShutdownService } from './shutdown.service';
import { PG_POOL, REDIS_CLIENT } from './health.tokens';

@Module({
  imports: [TerminusModule],
  providers: [
    {
      provide: PG_POOL,
      inject: [APP_CONFIG, PinoLogger],
      useFactory: (config: AppConfig, logger: PinoLogger): Pool | null => {
        if (!config.DATABASE_URL) {
          return null;
        }
        const pool = new Pool({ connectionString: config.DATABASE_URL });
        // Postgres shutdown terminates idle clients; without a listener the
        // pool's 'error' event would crash the process. Queries still surface
        // their own errors to the health check's try/catch.
        pool.on('error', (err) => logger.error({ err }, 'pg pool error'));
        return pool;
      },
    },
    {
      provide: REDIS_CLIENT,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): Redis | null =>
        config.REDIS_URL
          ? new Redis(config.REDIS_URL, { enableOfflineQueue: false })
          : null,
    },
    PgHealthIndicator,
    RedisHealthIndicator,
    ShutdownService,
  ],
  controllers: [HealthController],
  exports: [PG_POOL, REDIS_CLIENT, ShutdownService],
})
export class HealthModule {}
