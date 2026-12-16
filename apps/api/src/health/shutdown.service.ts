import {
  BeforeApplicationShutdown,
  Inject,
  Injectable,
  OnApplicationShutdown,
  Optional,
} from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import { PinoLogger } from 'nestjs-pino';
import type { Pool } from 'pg';
import type Redis from 'ioredis';
import { PG_POOL, REDIS_CLIENT } from './health.tokens';

/**
 * Owns the draining flag and resource teardown for graceful shutdown.
 *
 * Verified against @nestjs/core 11.2.12 (nest-application-context.js):
 * close() and the enableShutdownHooks() signal handler both run, in order,
 * onModuleDestroy -> beforeApplicationShutdown(signal) -> dispose() (closes
 * the HTTP server) -> onApplicationShutdown(signal). The HTTP server starts
 * refusing new connections at dispose(), so in-flight requests are drained
 * in beforeApplicationShutdown -- the last hook before connections close --
 * while readiness already reports draining (marked at signal time).
 */
@Injectable()
export class ShutdownService
  implements OnApplicationShutdown, BeforeApplicationShutdown
{
  private isShuttingDown = false;
  private shutdownSignal: string | undefined;
  private inFlight = 0;
  private drainPromise: Promise<void> | null = null;
  private drainResolve: (() => void) | null = null;
  // Single-flight: Nest's shutdown-hook handler and the manual handlers in
  // main.ts both run the close sequence, so this hook can fire twice.
  // pg Pool.end() rejects on a second call, so teardown runs only once and
  // concurrent callers await the same promise.
  private closingPromise: Promise<void> | null = null;

  constructor(
    @Optional() @Inject(PG_POOL) private readonly pool: Pool | null,
    @Optional() @Inject(REDIS_CLIENT) private readonly redis: Redis | null,
    private readonly logger: PinoLogger,
    private readonly cls: ClsService,
  ) {}

  markShuttingDown(signal?: string): void {
    this.isShuttingDown = true;
    if (signal) {
      this.shutdownSignal = signal;
    }
  }

  isDraining(): boolean {
    return this.isShuttingDown;
  }

  /** Called by the request-tracking middleware in main.ts. */
  beginRequest(): void {
    this.inFlight += 1;
  }

  endRequest(): void {
    if (this.inFlight > 0) {
      this.inFlight -= 1;
    }
    if (this.inFlight === 0) {
      this.drainResolve?.();
    }
  }

  private waitForDrain(): Promise<void> {
    if (this.inFlight === 0) {
      return Promise.resolve();
    }
    this.drainPromise ??= new Promise<void>((resolve) => {
      this.drainResolve = resolve;
    });
    return this.drainPromise;
  }

  async beforeApplicationShutdown(signal?: string): Promise<void> {
    this.markShuttingDown(signal);
    await this.waitForDrain();
  }

  async onApplicationShutdown(signal?: string): Promise<void> {
    if (this.closingPromise) {
      return this.closingPromise;
    }
    const effectiveSignal = signal ?? this.shutdownSignal;
    this.closingPromise = (async (): Promise<void> => {
      this.logger.info(
        { signal: effectiveSignal, requestId: this.cls.getId() },
        'shutdown: closing resources',
      );
      if (this.pool) {
        await this.pool.end();
      }
      if (this.redis) {
        await this.redis.quit();
      }
      this.logger.info('shutdown: resources closed');
    })();
    return this.closingPromise;
  }
}
