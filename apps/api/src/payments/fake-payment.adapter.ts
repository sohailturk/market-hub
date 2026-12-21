import { Inject, Injectable } from '@nestjs/common';
import { createHash, createHmac } from 'node:crypto';
import type { AppConfig } from '@markethub/config';
import { APP_CONFIG } from '../config.module';
import type {
  InitiatePaymentInput,
  InitiatePaymentResult,
  PaymentPort,
} from './payment.port';

/** Provider name stored on Payment rows and webhook events. */
export const FAKE_PROVIDER = 'FAKE';

/** Webhook contract headers (fake provider; see OPEN-PAY-1 to ratify). */
export const WEBHOOK_SIGNATURE_HEADER = 'x-payment-signature';
export const WEBHOOK_TIMESTAMP_HEADER = 'x-payment-timestamp';
export const WEBHOOK_TOLERANCE_SECONDS = 300;

/**
 * Deterministic fake provider payment id: initiating twice with the same
 * checkout idempotency key returns the same id, mirroring a real
 * provider's idempotent-create behaviour.
 */
export function deriveFakeProviderPaymentId(idempotencyKey: string): string {
  const digest = createHash('sha256').update(idempotencyKey).digest('hex');
  return `fake_${digest.slice(0, 32)}`;
}

/** HMAC-SHA256 over `<timestamp>.<rawBody>` — the fake signing contract. */
export function createFakeWebhookSignature(
  secret: string,
  timestamp: string | number,
  rawBody: string,
): string {
  return createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');
}

/**
 * V1 fake payment provider behind PaymentPort (ADR-0008). Initiation makes
 * no network call and never completes a payment by itself: the outcome
 * always arrives asynchronously as a signed webhook that the payments
 * service verifies and processes idempotently.
 */
@Injectable()
export class FakePaymentAdapter implements PaymentPort {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  get webhookSecret(): string {
    return this.config.PAYMENT_WEBHOOK_SECRET;
  }

  async initiatePayment(
    input: InitiatePaymentInput,
  ): Promise<InitiatePaymentResult> {
    if (input.amountMinor <= 0) {
      throw new Error('Cannot initiate payment for a non-positive amount');
    }
    return {
      providerPaymentId: deriveFakeProviderPaymentId(input.idempotencyKey),
    };
  }
}
