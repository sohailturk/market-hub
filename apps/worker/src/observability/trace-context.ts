import {
  context,
  propagation,
  SpanKind,
  SpanStatusCode,
  trace,
  ROOT_CONTEXT,
  type Context,
} from '@opentelemetry/api';

const ZERO_TRACE_ID = '0'.repeat(32);
const TRACEPARENT = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;

/** Serialise the active span's W3C trace context (see API twin, ADR-0011). */
export function serializeTraceContext(): Record<string, string> {
  const carrier: Record<string, string> = {};
  try {
    propagation.inject(context.active(), carrier);
  } catch {
    // Best-effort; manual traceparent below covers it.
  }
  const span = trace.getSpan(context.active());
  const sc = span?.spanContext();
  if (sc && sc.traceId && sc.traceId !== ZERO_TRACE_ID && sc.spanId) {
    carrier.traceparent =
      `00-${sc.traceId}-${sc.spanId}-${(sc.traceFlags & 0xff).toString(16).padStart(2, '0')}`;
  }
  return carrier;
}

/** Rebuild a parent context from a stored carrier (manual or propagated). */
export function extractTraceContext(carrier: unknown): Context {
  const record = carrier as Record<string, unknown> | null;
  const traceparent = typeof record?.traceparent === 'string' ? record.traceparent : undefined;
  if (traceparent) {
    const match = TRACEPARENT.exec(traceparent);
    if (match && match[1] !== ZERO_TRACE_ID) {
      return trace.setSpan(ROOT_CONTEXT, trace.wrapSpanContext({
        traceId: match[1]!,
        spanId: match[2]!,
        traceFlags: Number.parseInt(match[3]!, 16),
        isRemote: true,
      }));
    }
  }
  try {
    return propagation.extract(ROOT_CONTEXT, (carrier ?? {}) as Record<string, string>);
  } catch {
    return ROOT_CONTEXT;
  }
}

/**
 * Run a job handler inside a CONSUMER span whose parent is the API span
 * stored on the outbox event — this is the API → worker trace link (M13).
 * With tracing disabled this is a transparent pass-through.
 */
export async function runWithTraceContext<T>(
  name: string,
  carrier: unknown,
  fn: () => Promise<T>,
): Promise<T> {
  const tracer = trace.getTracer('markethub-worker');
  return tracer.startActiveSpan(
    name,
    { kind: SpanKind.CONSUMER },
    extractTraceContext(carrier),
    async (span) => {
      try {
        return await fn();
      } catch (err) {
        span.recordException(err instanceof Error ? err : String(err));
        span.setStatus({ code: SpanStatusCode.ERROR });
        throw err;
      } finally {
        span.end();
      }
    },
  );
}
