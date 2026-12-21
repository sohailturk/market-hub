/**
 * M13 observability (ADR-0011): Next.js server instrumentation hook.
 * OpenTelemetry setup lives in instrumentation.node.ts and is imported only
 * on the Node.js runtime (the SDK is not edge-compatible), following the
 * installed Next.js 16.5 guide "How to set up instrumentation with
 * OpenTelemetry" (node_modules/next/dist/docs/app/guides/open-telemetry.md).
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    await import('./instrumentation.node');
  }
}
