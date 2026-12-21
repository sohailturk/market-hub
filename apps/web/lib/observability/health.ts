/**
 * M13 admin observability helpers (ADR-0011): pure parsing of the API's
 * Terminus health payloads plus links to the observability stack. Kept
 * framework-free so it is unit-testable without rendering.
 */

export interface HealthCheckResult {
  name: string;
  status: string;
}

export interface HealthSummary {
  status: string;
  checks: HealthCheckResult[];
}

export interface ObservabilityLink {
  label: string;
  href: string;
  description: string;
}

function checksFromSection(section: unknown): HealthCheckResult[] {
  if (!section || typeof section !== 'object') return [];
  return Object.entries(section as Record<string, unknown>).map(([name, value]) => {
    const status =
      value && typeof value === 'object' && 'status' in value
        ? String((value as { status: unknown }).status)
        : 'unknown';
    return { name, status };
  });
}

/**
 * Parse a Terminus health response ({ status, info, error, details }).
 * `details` wins over `info` (it is the merged view), error checks are
 * appended so a failing dependency is visible instead of silently ok.
 */
export function parseHealth(payload: unknown): HealthSummary {
  if (!payload || typeof payload !== 'object') {
    return { status: 'unknown', checks: [] };
  }
  const body = payload as Record<string, unknown>;
  const details = checksFromSection(body.details);
  const info = checksFromSection(body.info);
  const error = checksFromSection(body.error);
  return {
    status: typeof body.status === 'string' ? body.status : 'unknown',
    checks: [...(details.length > 0 ? details : info), ...error],
  };
}

/** Overall label for a summary: ok only when Terminus says ok and no check is down. */
export function healthIsOk(summary: HealthSummary): boolean {
  return summary.status === 'ok' && summary.checks.every((c) => c.status === 'up');
}

/**
 * Links to the M13 observability stack. Bases come from NEXT_PUBLIC_*
 * env (build-time) with compose-port defaults; the page itself never
 * proxies /metrics — Prometheus/Grafana are operator tools (ADR-0011).
 */
export function observabilityLinks(
  env: Record<string, string | undefined> = {},
): ObservabilityLink[] {
  const grafana = (env.NEXT_PUBLIC_GRAFANA_URL ?? 'http://localhost:3002').replace(/\/+$/, '');
  const prometheus = (env.NEXT_PUBLIC_PROMETHEUS_URL ?? 'http://localhost:9090').replace(/\/+$/, '');
  return [
    {
      label: 'Grafana — checkout dashboard',
      href: grafana,
      description: 'Checkout attempts, latency, orders created, worker & outbox health.',
    },
    {
      label: 'Prometheus',
      href: prometheus,
      description: 'Scrape targets (API :3001/metrics, worker :9464/metrics) and PromQL explorer.',
    },
  ];
}
