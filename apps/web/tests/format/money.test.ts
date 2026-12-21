import { describe, it, expect } from 'vitest';
import { formatMoney } from '@/lib/format/money';

describe('formatMoney', () => {
  it('formats whole rupees (1250000 paisa = Rs 12,500)', () => {
    expect(formatMoney({ amountMinor: 1250000, currency: 'PKR' })).toContain(
      '12,500',
    );
  });

  it('formats fractional rupees (1250050 paisa = Rs 12,500.50)', () => {
    const out = formatMoney({ amountMinor: 1250050, currency: 'PKR' });
    expect(out).toContain('12,500');
    expect(out).toContain('.50');
  });

  it('formats zero', () => {
    expect(formatMoney({ amountMinor: 0, currency: 'PKR' })).toContain('0');
  });
});
