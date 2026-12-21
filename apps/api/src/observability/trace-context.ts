import { context, propagation, trace, ROOT_CONTEXT, type Context } from '@opentelemetry/api';

const ZERO_TRACE_ID = '0'.repeat(32);
const TRACEPARENT = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;

/**
 * Serialise the active span's W3C trace context for storage on an outbox
 * event (M9 `trace_context`). This is how a trace survives the asynchronous
 * API → database → worker hop (ADR-0011). When no span/SDK is active the
 * result is `{}` and callers keep their existing `requestId` field, so this
 * is fully backwards-compatible with pre-M13 outbox rows.
 */
export function serializeTraceContext(): Record<string, string> {
  const carrier: Record<string, string> = {};
  try {
    propagation.inject(context.active(), carrier);
  } catch {
    // Propagation is best-effort; the manual traceparent below covers it.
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
