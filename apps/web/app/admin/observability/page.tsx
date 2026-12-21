'use client';

import { useQuery } from '@tanstack/react-query';
import { Suspense } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  healthIsOk,
  observabilityLinks,
  parseHealth,
  type HealthSummary,
} from '@/lib/observability/health';

/**
 * M13 admin observability page (ADR-0011). Shows API liveness/readiness via
 * the public single origin (/api/health, /api/health/ready — the same paths
 * Nginx rewrites) and links to Grafana/Prometheus. Raw /metrics is never
 * proxied to the browser: Prometheus scrapes it inside the deployment
 * network. The /admin layout already restricts this route to Admins.
 */
async function fetchHealth(path: string): Promise<HealthSummary> {
  const response = await fetch(path, { credentials: 'include' });
  const body: unknown = await response.json().catch(() => null);
  return parseHealth(body);
}

function useHealth(path: string, queryKey: string) {
  return useQuery({
    queryKey: [queryKey],
    queryFn: () => fetchHealth(path),
    refetchInterval: 30_000,
    retry: false,
  });
}

function HealthCard({ title, summary }: { title: string; summary?: HealthSummary }) {
  if (!summary) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{title}</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">Unreachable — is the API running?</p>
        </CardContent>
      </Card>
    );
  }
  const ok = healthIsOk(summary);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{ok ? 'Healthy' : `Status: ${summary.status}`}</CardDescription>
      </CardHeader>
      <CardContent>
        {summary.checks.length === 0 ? (
          <p className="text-sm text-muted-foreground">No external checks (liveness).</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {summary.checks.map((check) => (
              <li key={check.name} className="flex justify-between">
                <span>{check.name}</span>
                <span>{check.status}</span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function AdminObservabilityContent() {
  const liveness = useHealth('/api/health', 'adminHealthLiveness');
  const readiness = useHealth('/api/health/ready', 'adminHealthReadiness');
  const links = observabilityLinks(
    typeof process !== 'undefined' ? (process.env as Record<string, string | undefined>) : {},
  );

  return (
    <div className="space-y-4 p-4">
      <h1 className="text-2xl font-bold">Observability</h1>
      <div className="grid gap-4 md:grid-cols-2">
        <HealthCard title="API liveness (/api/health)" summary={liveness.data} />
        <HealthCard title="API readiness (/api/health/ready)" summary={readiness.data} />
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Metrics &amp; traces</CardTitle>
          <CardDescription>
            Prometheus scrapes the API and worker inside the deployment network; traces go to the
            OpenTelemetry collector. Start them with the observability profile.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="space-y-3">
            {links.map((link) => (
              <li key={link.label}>
                <a
                  className="font-medium underline"
                  href={link.href}
                  target="_blank"
                  rel="noreferrer"
                >
                  {link.label}
                </a>
                <p className="text-sm text-muted-foreground">{link.description}</p>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-sm text-muted-foreground">
            Traces: <code>markethub-api</code> → outbox <code>traceparent</code> →{' '}
            <code>markethub-worker</code>, exported over OTLP/HTTP to the collector on :4318
            (ADR-0011). Web server spans use service name <code>markethub-web</code>.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

export default function AdminObservabilityPage() {
  return (
    <Suspense fallback={<div>Loading...</div>}>
      <AdminObservabilityContent />
    </Suspense>
  );
}
