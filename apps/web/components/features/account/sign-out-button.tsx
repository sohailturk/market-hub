'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { authApi } from '@/lib/api/auth';

export function SignOutButton() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [loggingOut, setLoggingOut] = React.useState(false);

  async function onLogout() {
    setLoggingOut(true);
    try {
      await authApi.logout();
    } catch {
      // Ignore logout errors — cookies are cleared regardless.
    } finally {
      // Drop cached server data (session, cart, orders) before leaving so the
      // next account never sees the previous user's cached state.
      queryClient.clear();
      router.replace('/login');
      setLoggingOut(false);
    }
  }

  return (
    <Button
      type="button"
      variant="destructive"
      size="sm"
      onClick={onLogout}
      disabled={loggingOut}
    >
      {loggingOut ? 'Signing out…' : 'Sign out'}
    </Button>
  );
}
