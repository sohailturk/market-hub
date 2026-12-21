import { Injectable } from '@nestjs/common';
import { collectDefaultMetrics, Counter, Histogram, Registry } from 'prom-client';

interface WorkerMetrics {
  registry: Registry;
  jobsProcessedTotal: Counter<'queue' | 'outcome'>;
  jobDuration: Histogram<'queue'>;
  outboxPublishedTotal: Counter<'type'>;
  outboxFailedTotal: Counter<'type'>;
}

let cached: WorkerMetrics | null = null;

function createMetrics(): WorkerMetrics {
  const registry = new Registry();
  collectDefaultMetrics({ register: registry, labels: { service: 'worker' } });
  return {
    registry,
    jobsProcessedTotal: new Counter({
      name: 'worker_jobs_processed_total',
      help: 'Queue jobs processed by queue and outcome (success | failure)',
      labelNames: ['queue', 'outcome'] as const,
      registers: [registry],
    }),
    jobDuration: new Histogram({
      name: 'worker_job_duration_seconds',
      help: 'Queue job processing duration in seconds by queue',
      labelNames: ['queue'] as const,
      buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30],
      registers: [registry],
    }),
    outboxPublishedTotal: new Counter({
      name: 'outbox_events_published_total',
      help: 'Outbox events enqueued to BullMQ by event type',
      labelNames: ['type'] as const,
      registers: [registry],
    }),
    outboxFailedTotal: new Counter({
      name: 'outbox_events_failed_total',
      help: 'Outbox events that failed enqueue (retried until attempts/dead-letter) by event type',
      labelNames: ['type'] as const,
      registers: [registry],
    }),
  };
}

/** M13 Prometheus metrics for the worker (ADR-0011). */
@Injectable()
export class WorkerMetricsService {
  private readonly metrics: WorkerMetrics;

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

  recordJob(queue: string, outcome: 'success' | 'failure', durationSeconds: number): void {
    this.metrics.jobsProcessedTotal.inc({ queue, outcome });
    this.metrics.jobDuration.observe({ queue }, durationSeconds);
  }

  recordOutboxPublished(type: string): void {
    this.metrics.outboxPublishedTotal.inc({ type });
  }

  recordOutboxFailed(type: string): void {
    this.metrics.outboxFailedTotal.inc({ type });
  }
}
