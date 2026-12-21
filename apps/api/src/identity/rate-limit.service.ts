import { HttpException, HttpStatus, Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { RateLimiterMemory, RateLimiterRedis, RateLimiterRes } from 'rate-limiter-flexible';
import Redis from 'ioredis';
import { APP_CONFIG } from '../config.module';
import type { AppConfig } from '@markethub/config';
import { RATE_LIMITS } from './identity.constants';

type Limiter = RateLimiterMemory | RateLimiterRedis;

/**
 * Application rate limits for identity endpoints (US-02, US-04, ADR-0004
 * Decision 9). When REDIS_URL is configured the limits are shared across
 * API replicas via Redis (RateLimiterRedis); otherwise they fall back to
 * in-process memory for local development/tests.
 */
@Injectable()
export class RateLimitService implements OnModuleDestroy {
  private readonly redis?: Redis;
  private readonly useRedis: boolean;
  private readonly loginAccount: Limiter;
  private readonly loginIp: Limiter;
  private readonly verifyEmailAccount: Limiter;
  private readonly verifyEmailIp: Limiter;
  private readonly resetAccount: Limiter;
  private readonly resetIp: Limiter;
  private readonly webhookIp: Limiter;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.useRedis = Boolean(config.REDIS_URL);
    if (config.REDIS_URL) {
      this.redis = new Redis(config.REDIS_URL, { enableOfflineQueue: false, maxRetriesPerRequest: 1 });
      this.redis.on('error', () => undefined);
    }
    const store = this.useRedis && this.redis
      ? { storeClient: this.redis }
      : undefined;
    const make = (keyPrefix: string, opts: { points: number; duration: number }): Limiter =>
      this.useRedis && this.redis && store
        ? new RateLimiterRedis({ keyPrefix, ...opts, storeClient: store.storeClient })
        : new RateLimiterMemory({ keyPrefix, ...opts });
    this.loginAccount = make('rl:login:account', RATE_LIMITS.loginFailuresPerAccount);
    this.loginIp = make('rl:login:ip', RATE_LIMITS.loginFailuresPerIp);
    this.verifyEmailAccount = make('rl:verify-email:account', RATE_LIMITS.verifyEmailRequestsPerAccount);
    this.verifyEmailIp = make('rl:verify-email:ip', RATE_LIMITS.verifyEmailRequestsPerIp);
    this.resetAccount = make('rl:reset-password:account', RATE_LIMITS.passwordResetRequestsPerAccount);
    this.resetIp = make('rl:reset-password:ip', RATE_LIMITS.passwordResetRequestsPerIp);
    this.webhookIp = make('rl:webhook:ip', { points: 600, duration: 60 });
  }

  onModuleDestroy(): void {
    this.redis?.disconnect();
  }

  private tooMany(res: RateLimiterRes): HttpException {
    const retryAfterSeconds = Math.max(1, Math.ceil(res.msBeforeNext / 1000));
    return new HttpException(
      `Too many requests. Try again in ${retryAfterSeconds} seconds.`,
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  private async consumeOrThrow(limiter: Limiter, key: string): Promise<void> {
    try {
      await limiter.consume(key);
    } catch (rejection) {
      if (rejection instanceof RateLimiterRes) {
        throw this.tooMany(rejection);
      }
      throw rejection;
    }
  }

  /** Login: reject before verification if the failure budget is used up. */
  async assertLoginAllowed(email: string, ip: string): Promise<void> {
    for (const [limiter, key] of [
      [this.loginAccount, email],
      [this.loginIp, ip],
    ] as const) {
      const res = await limiter.get(key);
      if (res && res.consumedPoints >= limiter.points) {
        throw this.tooMany(res);
      }
    }
  }

  async recordLoginFailure(email: string, ip: string): Promise<void> {
    await Promise.all([
      this.loginAccount.penalty(email).catch(() => undefined),
      this.loginIp.penalty(ip).catch(() => undefined),
    ]);
  }

  async clearLoginFailures(email: string, ip: string): Promise<void> {
    await Promise.all([
      this.loginAccount.delete(email).catch(() => undefined),
      this.loginIp.delete(ip).catch(() => undefined),
    ]);
  }

  async consumeVerifyEmailRequest(email: string, ip: string): Promise<void> {
    await this.consumeOrThrow(this.verifyEmailAccount, email);
    await this.consumeOrThrow(this.verifyEmailIp, ip);
  }

  async consumePasswordResetRequest(email: string, ip: string): Promise<void> {
    await this.consumeOrThrow(this.resetAccount, email);
    await this.consumeOrThrow(this.resetIp, ip);
  }

  /** Webhook flood guard: reject oversized/rate-abusing callers before HMAC work. */
  async assertWebhookAllowed(ip: string, rawBytes: number): Promise<void> {
    if (rawBytes > 1_000_000) {
      throw new HttpException('Webhook payload too large', HttpStatus.PAYLOAD_TOO_LARGE);
    }
    await this.consumeOrThrow(this.webhookIp, ip);
  }
}
