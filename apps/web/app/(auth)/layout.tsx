import type { Metadata } from 'next';
import { Suspense } from 'react';

export const metadata: Metadata = {
  title: 'MarketHub — Account',
};

export default function AuthLayout({
  children,
}: React.PropsWithChildren) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4">
      <Suspense fallback={<div>Loading...</div>}>
        {children}
      </Suspense>
    </main>
  );
}