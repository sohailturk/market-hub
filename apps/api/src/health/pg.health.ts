import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  HealthIndicatorResult,
  HealthIndicatorService,
} from '@nestjs/terminus';
import { PinoLogger } from 'nestjs-pino';
import type { Pool } from 'pg';
import { PG_POOL } from './health.tokens';

@Injectable()
export class PgHealthIndicator {
  constructor(
    @Optional() @Inject(PG_POOL) private readonly pool: Pool | null,
    private readonly health: HealthIndicatorService,
    private readonly logger: PinoLogger,
  ) {}

  async isHealthy(key: string): Promise<HealthIndicatorResult> {
    if (!this.pool) {
      return this.health.check(key).down({ reason: 'not configured' });
    }
    try {
      const start = Date.now();
      await this.pool.query('SELECT 1');
      return this.health.check(key).up({ latencyMs: Date.now() - start });
    } catch (err) {
      // The real error goes to the log only; the response carries a fixed
      // reason so connection strings and driver messages never leak.
      this.logger.error({ err }, 'pg health failed');
      return this.health.check(key).down({ reason: 'ping failed' });
    }
  }
}
