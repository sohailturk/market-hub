import { describe, expect, it } from 'vitest';
import { healthIsOk, observabilityLinks, parseHealth } from '@/lib/observability/health';

describe('parseHealth', () => {
  it('parses a ready payload with database + redis up', () => {
    const summary = parseHealth({
      status: 'ok',
      info: { database: { status: 'up' }, redis: { status: 'up' } },
      error: {},
      details: { database: { status: 'up' }, redis: { status: 'up' } },
    });
    expect(summary.status).toBe('ok');
    expect(summary.checks).toEqual([
      { name: 'database', status: 'up' },
      { name: 'redis', status: 'up' },
    ]);
    expect(healthIsOk(summary)).toBe(true);
  });

  it('surfaces error checks instead of reporting ok', () => {
    const summary = parseHealth({
      status: 'error',
      info: { database: { status: 'up' } },
      error: { redis: { status: 'down' } },
      details: { database: { status: 'up' }, redis: { status: 'down' } },
    });
    expect(healthIsOk(summary)).toBe(false);
    expect(summary.checks).toContainEqual({ name: 'redis', status: 'down' });
  });

  it('returns unknown for non-object payloads', () => {
    expect(parseHealth(null)).toEqual({ status: 'unknown', checks: [] });
    expect(parseHealth('ok')).toEqual({ status: 'unknown', checks: [] });
  });
});

describe('observabilityLinks', () => {
  it('defaults to the compose observability ports', () => {
    const links = observabilityLinks({});
    expect(links.map((l) => l.href)).toEqual(['http://localhost:3002', 'http://localhost:9090']);
  });

  it('honours env overrides and strips trailing slashes', () => {
    const links = observabilityLinks({
      NEXT_PUBLIC_GRAFANA_URL: 'https://grafana.example.com/',
      NEXT_PUBLIC_PROMETHEUS_URL: 'https://prom.example.com///',
    });
    expect(links[0]?.href).toBe('https://grafana.example.com');
    expect(links[1]?.href).toBe('https://prom.example.com');
  });
});
