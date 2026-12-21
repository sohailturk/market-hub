import { NodeSDK } from '@opentelemetry/sdk-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { ATTR_SERVICE_NAME } from '@opentelemetry/semantic-conventions';
import type { AppConfig } from '@markethub/config';

let sdk: NodeSDK | null = null;

/**
 * M13: start OpenTelemetry tracing (API → worker, ADR-0011). Opt-in via
 * OTEL_ENABLED so tests and plain local runs need no collector. Failures are
 * logged, never fatal: observability must not take the API down.
 */
export function initTracing(config: AppConfig, defaultServiceName: string): boolean {
  if (!config.OTEL_ENABLED) return false;
  try {
    sdk = new NodeSDK({
      resource: resourceFromAttributes({
        [ATTR_SERVICE_NAME]: config.OTEL_SERVICE_NAME ?? defaultServiceName,
        'deployment.environment.name': config.NODE_ENV,
      }),
      traceExporter: new OTLPTraceExporter({
        url: `${config.OTEL_EXPORTER_OTLP_ENDPOINT}/v1/traces`,
      }),
      instrumentations: [getNodeAutoInstrumentations()],
    });
    sdk.start();
    return true;
  } catch (err) {
    process.stderr.write(
      `OpenTelemetry failed to start (continuing without traces): ${err instanceof Error ? err.message : String(err)}\n`,
    );
    sdk = null;
    return false;
  }
}

export async function shutdownTracing(): Promise<void> {
  if (!sdk) return;
  try {
    await sdk.shutdown();
  } catch {
    // Best-effort flush on shutdown; spans are already exported in batches.
  } finally {
    sdk = null;
  }
}
