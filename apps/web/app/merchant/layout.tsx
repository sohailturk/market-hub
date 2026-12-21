import { redirect } from 'next/navigation';
import { serverApiRequest } from '@/lib/api/server';
import type { AuthSession } from '@markethub/contracts';
import type { MerchantListResponse } from '@/lib/api/merchant';

async function getSession(): Promise<AuthSession | null> {
  try {
    return await serverApiRequest<AuthSession>('/auth/me');
  } catch {
    return null;
  }
}

async function getMyMerchants(): Promise<MerchantListResponse | null> {
  try {
    return await serverApiRequest<MerchantListResponse>('/merchants/me');
  } catch {
    return null;
  }
}

export default async function MerchantLayout({
  children,
  params,
}: React.PropsWithChildren<{ params: Promise<{ id?: string }> }>) {
  const session = await getSession();

  if (!session) {
    redirect('/login');
  }

  const merchants = await getMyMerchants();
  const merchantList = merchants?.merchants ?? [];

  if (merchantList.length === 0) {
    redirect('/merchant-apply');
  }

  // Determine the active merchant from URL or default to first
  const resolvedParams = await params;
  const merchantId = resolvedParams.id;
  const activeMerchant = merchantId
    ? merchantList.find((m) => m.id === merchantId) ?? merchantList[0]
    : merchantList[0];

  // Check if user has access to this merchant
  const hasAccess = merchantList.some((m) => m.id === activeMerchant.id);
  if (!hasAccess) {
    redirect('/merchant');
  }

  return (
    <main className="min-h-screen bg-background">
      {children}
    </main>
  );
}