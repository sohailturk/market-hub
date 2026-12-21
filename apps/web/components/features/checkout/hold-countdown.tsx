'use client';

import * as React from 'react';
import { Clock } from 'lucide-react';
import { formatCountdown, remainingMs } from '@/lib/format/countdown';
import { cn } from '@/lib/utils';

export interface HoldCountdownProps {
  /** ISO timestamp when the 15-minute stock hold expires. */
  expiresAt: string;
}

/**
 * Visible hold timer for the order confirmation screen. Updates once a
 * second; turns amber in the last two minutes and announces expiry once.
 */
export function HoldCountdown({ expiresAt }: HoldCountdownProps) {
  const [now, setNow] = React.useState(() => Date.now());

  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const remaining = remainingMs(expiresAt, now);
  const label = formatCountdown(expiresAt, now);
  const expired = remaining === 0;
  const urgent = !expired && remaining < 2 * 60 * 1000;

  return (
    <div
      className={cn(
        'flex items-center gap-2 rounded-lg px-3 py-2 text-sm',
        expired
          ? 'bg-zinc-100 text-zinc-600'
          : urgent
            ? 'bg-amber-50 text-amber-800'
            : 'bg-sky-50 text-sky-800',
      )}
    >
      <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
      {expired ? (
        <span role="status">Your items are no longer reserved.</span>
      ) : (
        <span role="timer" aria-label={`Time left in your hold: ${label}`}>
          Your items are reserved for{' '}
          <span className="font-semibold tabular-nums">{label}</span>
        </span>
      )}
    </div>
  );
}
