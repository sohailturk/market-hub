import { describe, it, expect } from 'vitest';
import { getStatusStyle, statusStyles } from '@/lib/status';

describe('getStatusStyle', () => {
  it('returns a defined style for every documented status', () => {
    const statuses = [
      'PENDING_PAYMENT',
      'PENDING',
      'PAID',
      'ACCEPTED',
      'PACKED',
      'SHIPPED',
      'DELIVERED',
      'COMPLETED',
      'APPROVED',
      'ACTIVE',
      'CANCELLED',
      'EXPIRED',
      'ARCHIVED',
      'DRAFT',
      'FAILED',
      'REJECTED',
      'SUSPENDED',
      'REFUND_REQUIRED',
    ];
    for (const status of statuses) {
      const style = getStatusStyle(status);
      expect(style.label).toBeTruthy();
      expect(style.bg).toBeTruthy();
      expect(style.text).toBeTruthy();
      expect(style.border).toBeTruthy();
      expect(style.icon).toBeTruthy();
    }
  });

  it('maps paid-like statuses to emerald/sky', () => {
    expect(getStatusStyle('DELIVERED').text).toBe('text-emerald-800');
    expect(getStatusStyle('COMPLETED').text).toBe('text-emerald-800');
    expect(getStatusStyle('PAID').text).toBe('text-sky-800');
  });

  it('maps failed-like statuses to rose', () => {
    expect(getStatusStyle('FAILED').text).toBe('text-rose-700');
    expect(getStatusStyle('REJECTED').text).toBe('text-rose-700');
  });

  it('maps unknown status to a neutral fallback', () => {
    const style = getStatusStyle('UNKNOWN_STATUS');
    expect(style.label).toBe('UNKNOWN_STATUS');
    expect(style.text).toBe('text-zinc-600');
  });

  it('statusStyles record is non-empty', () => {
    expect(Object.keys(statusStyles).length).toBeGreaterThan(0);
  });
});
