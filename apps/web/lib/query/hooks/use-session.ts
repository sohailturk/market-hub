'use client';

import { useQuery } from '@tanstack/react-query';
import { authApi } from '@/lib/api/auth';
import { keys } from '../keys';

/**
 * Session hook. Reads `/api/v1/me` via TanStack Query so the session is shared
 * across the client tree and invalidated on login/logout
 * (AGENTS.md §5.1).
 */
export function useSession() {
  return useQuery({
    queryKey: keys.auth.me,
    queryFn: authApi.me,
    staleTime: 30 * 1000,
    retry: 1,
  });
}
