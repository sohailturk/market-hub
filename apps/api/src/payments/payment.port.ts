export const PAYMENT_PORT = Symbol('PAYMENT_PORT');

export interface InitiatePaymentInput {
  /** Our Payment row id. */
  paymentId: string;
  orderId: string;
  amountMinor: number;
  currency: string;
  /** The checkout Idempotency-Key; initiation must be idempotent per key. */
  idempotencyKey: string;
}

export interface InitiatePaymentResult {
  providerPaymentId: string;
}

/**
 * Provider-neutral payment boundary (ADR-0008). Checkout creates the
 * PENDING Payment inside its transaction and calls this port only AFTER
 * that transaction commits; no module talks to a provider SDK directly.
 * A later real adapter (e.g. Stripe test mode) swaps in by configuration.
 */
export interface PaymentPort {
  initiatePayment(
    input: InitiatePaymentInput,
  ): Promise<InitiatePaymentResult>;
}
