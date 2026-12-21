import { redirect } from 'next/navigation';
import { serverApiRequest } from '@/lib/api/server';
import type { MerchantListResponse } from '@/lib/api/merchant';
import { ApplyMerchantForm } from './apply-form';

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

export default async function MerchantApplyPage() {
  // A user may own multiple shops (see MerchantService.createMerchant), so
  // existing merchants must still be able to submit another application.
  await getMyMerchants();

  return <ApplyMerchantForm />;
}