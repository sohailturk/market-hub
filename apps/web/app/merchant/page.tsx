import { redirect } from 'next/navigation';
import { serverApiRequest } from '@/lib/api/server';
import type { MerchantListResponse } from '@/lib/api/merchant';
import { getStatusStyle } from '@/lib/status';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import Link from 'next/link';

async function getMyMerchants(): Promise<MerchantListResponse | null> {
  try {
    return await serverApiRequest<MerchantListResponse>('/merchants/me');
  } catch (err) {
    const e = err as { status?: number } | undefined;
    if (e?.status === 401) {
      redirect('/login');
    }
    return null;
  }
}

export default async function MerchantDashboardPage() {
  const data = await getMyMerchants();
  const merchants = data?.merchants ?? [];

  return (
    <div className="mx-auto w-full max-w-7xl px-6 py-10">
      <div className="flex items-center justify-between mb-8">
        <h1 className="text-2xl font-semibold tracking-tight">Your shops</h1>
        <Link href="/merchant-apply">
          <Button>Apply for a new shop</Button>
        </Link>
      </div>

      {merchants.length === 0 && (
        <Card>
          <CardContent className="p-8 text-center">
            <h2 className="text-sm font-medium mb-2">No shops yet</h2>
            <p className="text-muted-foreground mb-4">
              You have not applied to become a merchant yet.
            </p>
            <Link href="/merchant-apply">
              <Button>Apply now</Button>
            </Link>
          </CardContent>
        </Card>
      )}

      <div className="space-y-4">
        {merchants.map((merchant) => {
          const style = getStatusStyle(merchant.status);
          return (
            <Card key={merchant.id} className="mb-4">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">{merchant.name}</CardTitle>
                <Badge variant="secondary" className={`${style.bg} ${style.text} border ${style.border}`}>
                  {merchant.status}
                </Badge>
              </CardHeader>
              <CardContent className="space-y-2">
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-1">
                    <span className="text-xs text-muted-foreground">Slug</span>
                    <p className="text-sm text-foreground">{merchant.slug}</p>
                  </div>
                  <div className="space-y-1">
                    <span className="text-xs text-muted-foreground">Commission</span>
                    <p className="text-sm text-foreground">
                      {merchant.commissionBps} bps
                    </p>
                  </div>
                </div>
                {merchant.description && (
                  <div className="space-y-1">
                    <span className="text-xs text-muted-foreground">Description</span>
                    <p className="text-sm text-muted-foreground">{merchant.description}</p>
                  </div>
                )}
                <div className="flex gap-2">
                  <Link
                    href={`/merchant/${merchant.id}/products`}
                    className="inline-flex items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow-sm hover:bg-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  >
                    Manage products
                  </Link>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}