import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  HealthIndicatorResult,
  HealthIndicatorService,
} from '@nestjs/terminus';
import { PinoLogger } from 'nestjs-pino';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from './health.tokens';

@Injectable()
export class RedisHealthIndicator {
  constructor(
    @Optional() @Inject(REDIS_CLIENT) private readonly redis: Redis | null,
    private readonly health: HealthIndicatorService,
    private readonly logger: PinoLogger,
  ) {}

  async isHealthy(key: string): Promise<HealthIndicatorResult> {
    if (!this.redis) {
      return this.health.check(key).down({ reason: 'not configured' });
    }
    try {
      const pong = await this.redis.ping();
      return pong === 'PONG'
        ? this.health.check(key).up({})
        : this.health.check(key).down({});
    } catch (err) {
      // The real error goes to the log only; the response carries a fixed
      // reason so connection details never leak.
      this.logger.error({ err }, 'redis health failed');
      return this.health.check(key).down({ reason: 'ping failed' });
    }
  }
}
