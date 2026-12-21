import { redirect } from 'next/navigation';
import { serverApiRequest } from '@/lib/api/server';
import type { AuthSession } from '@markethub/contracts';
import Link from 'next/link';

async function getSession(): Promise<AuthSession | null> {
  try {
    return await serverApiRequest<AuthSession>('/auth/me');
  } catch {
    return null;
  }
}

const navItems = [
  { href: '/admin/orders', label: 'Orders' },
  { href: '/admin/merchants', label: 'Merchants' },
  { href: '/admin/analytics', label: 'Analytics' },
  { href: '/admin/audit-logs', label: 'Audit Logs' },
  { href: '/admin/observability', label: 'Observability' },
];

export default async function AdminLayout({
  children,
}: React.PropsWithChildren) {
  const session = await getSession();

  if (!session) {
    redirect('/login');
  }

  if (session.user.platformRole !== 'ADMIN') {
    redirect('/');
  }

  return (
    <div className="flex flex-col min-h-screen bg-background">
      <header className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4">
          <h1 className="text-xl font-semibold">MarketHub Admin</h1>
          <nav className="flex items-center gap-4">
            {navItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="text-sm font-medium text-zinc-700 hover:text-primary transition-colors"
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
      </header>
      <main className="flex-1 px-6 py-8">
        {children}
      </main>
    </div>
  );
}