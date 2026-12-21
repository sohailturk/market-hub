import { NodeSDK } from '@opentelemetry/sdk-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { ATTR_SERVICE_NAME } from '@opentelemetry/semantic-conventions';

/**
 * M13 (ADR-0011): register the OpenTelemetry Node SDK for the Next.js
 * server. Opt-in via OTEL_ENABLED=true so plain local/dev runs need no
 * collector; Next.js itself provides the spans (docs: "Next.js supports
 * OpenTelemetry instrumentation out of the box"). Failures are swallowed:
 * observability must never take the web server down.
 */
export function registerWebTracing(): boolean {
  if (process.env.OTEL_ENABLED !== 'true') return false;
  try {
    const endpoint = (
      process.env.OTEL_EXPORTER_OTLP_ENDPOINT ?? 'http://localhost:4318'
    ).replace(/\/+$/, '');
    const sdk = new NodeSDK({
      resource: resourceFromAttributes({
        [ATTR_SERVICE_NAME]: process.env.OTEL_SERVICE_NAME ?? 'markethub-web',
        'deployment.environment.name': process.env.NODE_ENV ?? 'development',
      }),
      traceExporter: new OTLPTraceExporter({ url: `${endpoint}/v1/traces` }),
    });
    sdk.start();
    return true;
  } catch {
    return false;
  }
}

registerWebTracing();
