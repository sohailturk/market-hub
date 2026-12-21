import { redirect, notFound } from 'next/navigation';
import { serverApiRequest } from '@/lib/api/server';
import { getStatusStyle } from '@/lib/status';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardTitle } from '@/components/ui/card';
import Link from 'next/link';

interface MerchantResponse {
  id: string;
  name: string;
  slug: string;
  status: string;
}

async function getMyMerchants(): Promise<MerchantResponse[]> {
  try {
    const data = await serverApiRequest<{ merchants: MerchantResponse[] }>(
      '/merchants/me',
    );
    return data.merchants;
  } catch (err) {
    const e = err as { status?: number } | undefined;
    if (e?.status === 401) {
      redirect('/login');
    }
    return [];
  }
}

async function getMyProducts(merchantId: string) {
  try {
    return await serverApiRequest<{ items: unknown[]; nextCursor: string | null }>(
      `/catalog/products/mine?merchant=${encodeURIComponent(merchantId)}`,
    );
  } catch (err) {
    const e = err as { status?: number } | undefined;
    if (e?.status === 401) {
      redirect('/login');
    }
    return { items: [], nextCursor: null };
  }
}

export default async function MerchantProductsPage({
  params,
}: {
  params: Promise<{ merchantId: string }>;
}) {
  const { merchantId } = await params;
  const merchants = await getMyMerchants();

  if (merchants.length === 0) {
    return (
      <div className="mx-auto w-full max-w-7xl px-6 py-10">
        <h1 className="text-2xl font-semibold tracking-tight">Your products</h1>
        <Card className="mt-6">
          <CardContent className="p-8 text-center">
            <CardTitle>No shops yet</CardTitle>
            <p className="text-muted-foreground mb-4">
              Apply to become a merchant to list products.
            </p>
            <Link
              href="/merchant-apply"
              className="inline-flex items-center justify-center rounded-lg bg-primary px-6 py-3 text-sm font-medium text-primary-foreground shadow-sm hover:bg-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              Apply for a shop
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const merchant = merchants.find((m) => m.id === merchantId);

  if (!merchant) {
    notFound();
  }

  const data = await getMyProducts(merchant.id);
  const products = data.items ?? [];

  const style = getStatusStyle(merchant.status);

  return (
    <div className="mx-auto w-full max-w-7xl px-6 py-10 lg:px-8">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Your products
          </h1>
          <p className="text-muted-foreground">{merchant.name}</p>
        </div>
        <Link
          href={`/merchant/${merchant.id}/products/new`}
          className="inline-flex items-center justify-center rounded-lg bg-primary px-6 py-3 text-sm font-medium text-primary-foreground shadow-sm hover:bg-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          Add product
        </Link>
      </div>

      <div className="flex items-center gap-2 mb-6">
        <Badge variant="secondary" className={`${style.bg} ${style.text} border ${style.border}`}>
          Shop: {merchant.status}
        </Badge>
        <Link
          href={`/merchant/${merchant.id}/products`}
          className="inline-flex items-center justify-center rounded-lg border border-zinc-200 px-4 py-2 text-sm font-medium transition-colors hover:bg-accent hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          ← Back to products
        </Link>
        <select
          defaultValue={merchant.id}
          onChange={(e) => {
            e.preventDefault();
            window.location.href = `/merchant/${e.target.value}/products`;
          }}
          className="flex h-10 w-48 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {merchants.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </div>

      <div className="mt-6">
        {products.length === 0 ? (
          <Card>
            <CardContent className="p-8 text-center">
              <CardTitle>No products yet</CardTitle>
              <p className="text-muted-foreground mb-4">
                Add your first product to start selling.
              </p>
              <Link
                href={`/merchant/${merchant.id}/products/new`}
                className="inline-flex items-center justify-center rounded-lg bg-primary px-6 py-3 text-sm font-medium text-primary-foreground shadow-sm hover:bg-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                Add product
              </Link>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-6">
            {products.map((product) => {
              const pStyle = getStatusStyle(
                (product as { status?: string }).status,
              );
              return (
                <Card key={(product as { id: string }).id}>
                  <CardContent className="p-4">
                    <CardTitle className="text-sm font-medium">
                      {(product as { title?: string }).title ?? 'Untitled'}
                    </CardTitle>
                    <Badge
                      variant="secondary"
                      className={`${pStyle.bg} ${pStyle.text} border ${pStyle.border}`}
                    >
                      {(product as { status?: string }).status ?? '—'}
                    </Badge>
                    <Link
                      href={`/merchant/${merchant.id}/products/${(product as { id: string }).id}/edit`}
                      className="mt-3 block text-sm text-primary underline-offset-4 hover:underline"
                    >
                      Edit
                    </Link>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}