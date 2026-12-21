'use client';

import React from 'react';
import { authApi, errorMessage } from '@/lib/api/auth';
import { Button } from '@/components/ui/button';

export function ResendVerification({ email }: { email: string }) {
  const [status, setStatus] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [sending, setSending] = React.useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setStatus(null);
    setError(null);
    setSending(true);
    try {
      await authApi.requestEmailVerification({ email });
      setStatus(
        'If the account exists and is not verified, a new verification email has been sent.',
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      {status && (
        <p className="text-sm text-emerald-700 bg-emerald-50 rounded-lg border border-emerald-100 p-3" role="status">
          {status}
        </p>
      )}
      {error && (
        <p className="text-sm text-destructive" role="alert">{error}</p>
      )}
      <Button type="submit" disabled={sending}>
        {sending ? 'Sending…' : 'Resend verification email'}
      </Button>
    </form>
  );
}
