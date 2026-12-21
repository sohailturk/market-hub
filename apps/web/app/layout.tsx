import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import { QueryClientProviderWrapper } from '@/lib/query/provider';
import { Toaster } from 'sonner';
import { OfflineBanner } from '@/components/ui/offline-banner';

const inter = Inter({
  variable: '--font-inter',
  subsets: ['latin'],
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'MarketHub',
  description: 'Multi-vendor marketplace',
};

export default function RootLayout({
  children,
}: React.PropsWithChildren) {
  return (
    <html lang="en" className={`${inter.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <QueryClientProviderWrapper>
          <OfflineBanner />
          {children}
          <Toaster position="bottom-right" richColors closeButton />
        </QueryClientProviderWrapper>
      </body>
    </html>
  );
}
