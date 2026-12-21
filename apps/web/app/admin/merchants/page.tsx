import { redirect } from 'next/navigation';
import { serverApiRequest } from '@/lib/api/server';
import type { MerchantListResponse } from '@/lib/api/merchant';
import { getStatusStyle } from '@/lib/status';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ReviewButton } from './review-button';
import Link from 'next/link';

async function getMerchants(): Promise<MerchantListResponse | null> {
  try {
    return await serverApiRequest<MerchantListResponse>('/merchants');
  } catch (err) {
    const e = err as { status?: number } | undefined;
    if (e?.status === 401) {
      redirect('/login');
    }
    return null;
  }
}

const TABS = ['ALL', 'PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED'] as const;

export default async function AdminMerchantsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const { status: rawStatus } = await searchParams;
  const activeTab = (TABS as readonly string[]).includes(rawStatus ?? '')
    ? (rawStatus as (typeof TABS)[number])
    : 'ALL';
  const data = await getMerchants();
  const merchants = (data?.merchants ?? []).filter(
    (m) => activeTab === 'ALL' || m.status === activeTab,
  );

  return (
    <div className="mx-auto w-full max-w-7xl px-6 py-10">
      <h1 className="text-2xl font-semibold tracking-tight mb-8">Merchant applications</h1>

      <nav aria-label="Merchant status filter" className="flex flex-wrap gap-2 mb-6">
        {TABS.map((tab) => (
          <Link
            key={tab}
            href={tab === 'ALL' ? '/admin/merchants' : `/admin/merchants?status=${tab}`}
            aria-current={tab === activeTab ? 'page' : undefined}
            className={tab === activeTab ? 'rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground' : 'rounded-lg border border-zinc-200 px-3 py-1.5 text-sm'}
          >
            {tab === 'ALL' ? 'All' : tab.charAt(0) + tab.slice(1).toLowerCase()}
          </Link>
        ))}
      </nav>

      {!data && (
        <Card>
          <CardContent className="p-8 text-center">
            <h2 className="text-sm font-medium mb-2">Could not load merchants</h2>
            <p className="text-muted-foreground mb-4">Something went wrong while loading merchant applications.</p>
            <Link href="/admin/merchants" className="underline text-primary">
              Try again
            </Link>
          </CardContent>
        </Card>
      )}

      {data && merchants.length === 0 && (
        <Card>
          <CardContent className="p-8 text-center">
            <h2 className="text-sm font-medium mb-2">No merchants</h2>
            <p className="text-muted-foreground">No merchant applications found.</p>
          </CardContent>
        </Card>
      )}

      {merchants.map((merchant) => {
        const style = getStatusStyle(merchant.status);
        return (
          <Card key={merchant.id} className="mb-4">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <div>
                <CardTitle className="text-sm font-medium">{merchant.name}</CardTitle>
                <p className="text-xs text-muted-foreground">
                  {merchant.slug} • {merchant.contactEmail}
                </p>
              </div>
              <Badge variant="secondary" className={`${style.bg} ${style.text} border ${style.border}`}>
                {merchant.status}
              </Badge>
            </CardHeader>
            <CardContent className="space-y-2">
              {merchant.rejectionReason && (
                <div className="space-y-1">
                  <span className="text-xs text-muted-foreground">Rejection reason</span>
                  <p className="text-sm text-muted-foreground">
                    {merchant.rejectionReason}
                  </p>
                </div>
              )}
              <div className="flex items-center gap-2">
                {merchant.status === 'PENDING' && (
                  <>
                    <ReviewButton
                      id={merchant.id}
                      status="APPROVED"
                      label="Approve"
                      variant="default"
                    />
                    <ReviewButton
                      id={merchant.id}
                      status="REJECTED"
                      label="Reject"
                      variant="destructive"
                    />
                  </>
                )}
                {merchant.status === 'APPROVED' && (
                  <ReviewButton
                    id={merchant.id}
                    status="SUSPENDED"
                    label="Suspend"
                    variant="destructive"
                  />
                )}
                {merchant.status === 'SUSPENDED' && (
                  <ReviewButton
                    id={merchant.id}
                    status="APPROVED"
                    label="Reinstate"
                    variant="default"
                  />
                )}
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
