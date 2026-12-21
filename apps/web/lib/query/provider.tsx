'use client';

import React from 'react';
import {
  QueryClient,
  QueryClientProvider,
  type DefaultOptions,
} from '@tanstack/react-query';

function makeQueryClient(): QueryClient {
  const defaultOptions: DefaultOptions = {
    queries: {
      staleTime: 30 * 1000,
      retry: 1,
      refetchOnWindowFocus: true,
    },
    mutations: {
      retry: 0,
    },
  };
  return new QueryClient({ defaultOptions });
}

export function getQueryClient(): QueryClient {
  // Use a React ref to avoid module-level singleton that can be shared across SSR requests
  const [client] = React.useState(() => makeQueryClient());
  return client;
}

export function QueryClientProviderWrapper({
  children,
}: {
  children: React.ReactNode;
}): React.ReactNode {
  const client = getQueryClient();
  return (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}