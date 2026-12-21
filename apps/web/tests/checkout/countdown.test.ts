import { describe, it, expect } from 'vitest';
import { formatCountdown, remainingMs } from '@/lib/format/countdown';

const NOW = Date.parse('2026-01-01T12:00:00.000Z');
const at = (offsetMs: number) =>
  new Date(NOW + offsetMs).toISOString();

describe('formatCountdown', () => {
  it('shows 15:00 for a fresh hold', () => {
    expect(formatCountdown(at(15 * 60 * 1000), NOW)).toBe('15:00');
  });

  it('pads seconds and floors partial seconds', () => {
    expect(formatCountdown(at(61_500), NOW)).toBe('1:01');
    expect(formatCountdown(at(59_999), NOW)).toBe('0:59');
  });

  it('clamps to 0:00 once expired', () => {
    expect(formatCountdown(at(-1000), NOW)).toBe('0:00');
    expect(remainingMs(at(-1000), NOW)).toBe(0);
  });

  it('reports remaining milliseconds', () => {
    expect(remainingMs(at(90_000), NOW)).toBe(90_000);
  });
});
