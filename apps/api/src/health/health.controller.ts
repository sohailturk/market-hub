import { Controller, Get } from '@nestjs/common';
import {
  HealthCheck,
  HealthCheckService,
  HealthIndicatorService,
} from '@nestjs/terminus';
import { Public } from '../common/http/public.decorator';
import { PgHealthIndicator } from './pg.health';
import { RedisHealthIndicator } from './redis.health';
import { ShutdownService } from './shutdown.service';

@Public()
@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly healthIndicator: HealthIndicatorService,
    private readonly pg: PgHealthIndicator,
    private readonly redis: RedisHealthIndicator,
    private readonly shutdown: ShutdownService,
  ) {}

  /** Liveness: the process is up. No external checks. */
  @Get()
  @HealthCheck()
  liveness() {
    return this.health.check([]);
  }

  /**
   * Readiness: pg ping AND redis ping must both succeed. While draining,
   * reports down immediately so load balancers stop sending traffic; the
   * pg/redis clients are about to be closed, so they are not pinged.
   */
  @Get('ready')
  @HealthCheck()
  readiness() {
    if (this.shutdown.isDraining()) {
      return this.health.check([
        async () =>
          this.healthIndicator.check('shutdown').down({ reason: 'draining' }),
      ]);
    }
    return this.health.check([
      () => this.pg.isHealthy('database'),
      () => this.redis.isHealthy('redis'),
    ]);
  }
}
