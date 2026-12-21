/**
 * Hold countdown formatting for the checkout confirmation screen.
 *
 * Reservations hold stock for 15 minutes after checkout (US-15); the UI
 * shows the remaining time as m:ss and clamps at zero once the hold ends.
 */

export function remainingMs(expiresAt: string, nowMs: number): number {
  const diff = Date.parse(expiresAt) - nowMs;
  return Number.isFinite(diff) && diff > 0 ? diff : 0;
}

export function formatCountdown(expiresAt: string, nowMs: number): string {
  const remaining = remainingMs(expiresAt, nowMs);
  const totalSeconds = Math.floor(remaining / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}
