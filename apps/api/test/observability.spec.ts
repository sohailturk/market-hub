import { trace } from '@opentelemetry/api';
import { loadConfig } from '@markethub/config';
import { MetricsService } from '../src/observability/metrics.service';
import { extractTraceContext, serializeTraceContext } from '../src/observability/trace-context';

describe('M13 observability', () => {
  it('records http + checkout metrics in Prometheus exposition', async () => {
    const metrics = new MetricsService();
    metrics.recordHttp('POST', '/api/v1/checkout', 201, 0.123);
    metrics.recordCheckout('success', 0.456, 'PKR');
    metrics.recordCheckout('failure', 0.1);
    const out = await metrics.render();
    expect(out).toContain('http_requests_total');
    expect(out).toContain('checkout_attempts_total{outcome="success"} 1');
    expect(out).toContain('checkout_attempts_total{outcome="failure"} 1');
    expect(out).toContain('orders_created_total{currency="PKR"} 1');
    expect(metrics.contentType).toContain('text/plain');
  });

  it('extracts a W3C traceparent into a remote span context', () => {
    const ctx = extractTraceContext({
      traceparent: '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01',
      requestId: 'req-1',
    });
    const sc = trace.getSpan(ctx)?.spanContext();
    expect(sc?.traceId).toBe('4bf92f3577b34da6a3ce929d0e0e4736');
    expect(sc?.spanId).toBe('00f067aa0ba902b7');
  });

  it('serialises to {} (not a bogus traceparent) when no span is active', () => {
    expect(serializeTraceContext()).toEqual({});
  });

  it('rejects a zero/invalid traceparent instead of trusting it', () => {
    const ctx = extractTraceContext({
      traceparent: '00-00000000000000000000000000000000-00f067aa0ba902b7-01',
    });
    expect(trace.getSpan(ctx)).toBeUndefined();
  });

  it('config defaults tracing off and parses OTEL_ENABLED strings', () => {
    expect(loadConfig({}).OTEL_ENABLED).toBe(false);
    expect(loadConfig({ OTEL_ENABLED: 'true' }).OTEL_ENABLED).toBe(true);
    expect(loadConfig({}).METRICS_PORT).toBe(9464);
    expect(loadConfig({}).OTEL_EXPORTER_OTLP_ENDPOINT).toBe('http://localhost:4318');
  });
});
