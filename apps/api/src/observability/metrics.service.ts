import { Injectable } from '@nestjs/common';
import { collectDefaultMetrics, Counter, Histogram, Registry } from 'prom-client';

interface ApiMetrics {
  registry: Registry;
  httpRequestsTotal: Counter<string>;
  httpRequestDuration: Histogram<string>;
  checkoutAttemptsTotal: Counter<'outcome'>;
  checkoutDuration: Histogram<'outcome'>;
  ordersCreatedTotal: Counter<'currency'>;
}

let cached: ApiMetrics | null = null;

function createMetrics(): ApiMetrics {
  const registry = new Registry();
  collectDefaultMetrics({ register: registry, labels: { service: 'api' } });
  return {
    registry,
    httpRequestsTotal: new Counter({
      name: 'http_requests_total',
      help: 'Total HTTP requests by method, route template and status code',
      labelNames: ['method', 'route', 'status_code'] as const,
      registers: [registry],
    }),
    httpRequestDuration: new Histogram({
      name: 'http_request_duration_seconds',
      help: 'HTTP request duration in seconds',
      labelNames: ['method', 'route', 'status_code'] as const,
      buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
      registers: [registry],
    }),
    checkoutAttemptsTotal: new Counter({
      name: 'checkout_attempts_total',
      help: 'Checkout attempts by outcome (success | failure)',
      labelNames: ['outcome'] as const,
      registers: [registry],
    }),
    checkoutDuration: new Histogram({
      name: 'checkout_duration_seconds',
      help: 'Checkout duration in seconds by outcome',
      labelNames: ['outcome'] as const,
      buckets: [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30],
      registers: [registry],
    }),
    ordersCreatedTotal: new Counter({
      name: 'orders_created_total',
      help: 'Orders created by the checkout transaction, by currency',
      labelNames: ['currency'] as const,
      registers: [registry],
    }),
  };
}

/**
 * M13 Prometheus metrics for the API (ADR-0011). One registry per process;
 * `route` is always the route *template* (never a raw id) so cardinality
 * stays bounded. Exposed at GET /metrics for scraping inside the deployment
 * network only — Nginx does not proxy it publicly.
 */
@Injectable()
export class MetricsService {
  private readonly metrics: ApiMetrics;

  constructor() {
    cached ??= createMetrics();
    this.metrics = cached;
  }

  get registry(): Registry {
    return this.metrics.registry;
  }

  get contentType(): string {
    return this.metrics.registry.contentType;
  }

  render(): Promise<string> {
    return this.metrics.registry.metrics();
  }

  recordHttp(method: string, route: string, statusCode: number, durationSeconds: number): void {
    const labels = { method, route, status_code: String(statusCode) };
    this.metrics.httpRequestsTotal.inc(labels);
    this.metrics.httpRequestDuration.observe(labels, durationSeconds);
  }

  recordCheckout(outcome: 'success' | 'failure', durationSeconds: number, currency?: string): void {
    this.metrics.checkoutAttemptsTotal.inc({ outcome });
    this.metrics.checkoutDuration.observe({ outcome }, durationSeconds);
    if (outcome === 'success') {
      this.metrics.ordersCreatedTotal.inc({ currency: currency ?? 'unknown' });
    }
  }
}
