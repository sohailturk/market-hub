import type { Metadata } from 'next';
import { StorefrontHeader } from '@/components/features/storefront/storefront-header';

export const metadata: Metadata = {
  title: { default: 'MarketHub', template: '%s · MarketHub' },
  description: 'MarketHub — the multi-vendor marketplace.',
};

export default function StorefrontLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col min-h-svh">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-background focus:p-2"
      >
        Skip to content
      </a>
      <StorefrontHeader />
      <main id="main-content" className="flex-1">
        {children}
      </main>
      <footer className="border-t border-zinc-200 py-6 text-center text-sm text-muted-foreground">
        MarketHub
      </footer>
    </div>
  );
}
