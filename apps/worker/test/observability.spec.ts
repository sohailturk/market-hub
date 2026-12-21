import { trace } from '@opentelemetry/api';
import { WorkerMetricsService } from '../src/observability/metrics.service';
import { extractTraceContext, runWithTraceContext } from '../src/observability/trace-context';

describe('M13 worker observability', () => {
  it('records job + outbox metrics in Prometheus exposition', async () => {
    const metrics = new WorkerMetricsService();
    metrics.recordJob('outbox', 'success', 0.05);
    metrics.recordJob('outbox', 'failure', 0.2);
    metrics.recordOutboxPublished('ORDER_PLACED');
    metrics.recordOutboxFailed('ORDER_PLACED');
    const out = await metrics.render();
    expect(out).toMatch(/worker_jobs_processed_total\{[^}]*outcome="success"[^}]*\} 1/);
    expect(out).toMatch(/worker_jobs_processed_total\{[^}]*outcome="failure"[^}]*\} 1/);
    expect(out).toContain('outbox_events_published_total{type="ORDER_PLACED"} 1');
    expect(out).toContain('outbox_events_failed_total{type="ORDER_PLACED"} 1');
  });

  it('runs the handler fn and propagates failures through a traced span', async () => {
    const carrier = { traceparent: '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01' };
    await expect(
      runWithTraceContext('outbox ORDER_PLACED', carrier, async () => 'ok'),
    ).resolves.toBe('ok');
    await expect(
      runWithTraceContext('outbox ORDER_PLACED', carrier, async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
  });

  it('extracts the API traceparent as a remote parent context', () => {
    const ctx = extractTraceContext({
      traceparent: '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01',
    });
    expect(trace.getSpan(ctx)?.spanContext().traceId).toBe('4bf92f3577b34da6a3ce929d0e0e4736');
  });
});
