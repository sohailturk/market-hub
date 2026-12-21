'use client';

import { useQuery } from '@tanstack/react-query';
import { Suspense } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { apiRequest } from '@/lib/api/client';
import type { AnalyticsResponse } from '@markethub/contracts';

function formatMoney(minor: number): string {
  const major = Math.floor(minor / 100);
  const minorPart = minor % 100;
  return `PKR ${major}.${minorPart.toString().padStart(2, '0')}`;
}

function AdminAnalyticsContent() {
  const { data: analytics, isLoading } = useQuery({
    queryKey: ['adminAnalytics'],
    queryFn: async () => {
      const res = await apiRequest<AnalyticsResponse>('/admin/analytics', {
        refreshOn401: true,
      });
      return res;
    },
  });

  if (isLoading) {
    return <div>Loading analytics...</div>;
  }

  if (!analytics) {
    return <div>Analytics data not available</div>;
  }

  return (
    <div className="p-4">
      <Card>
        <CardHeader>
          <CardTitle>Merchant Analytics</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-4 mt-4">
            <div>
              <p>Total Orders</p>
              <p className="text-2xl font-bold">{analytics.totalOrders}</p>
            </div>
            <div>
              <p>Total Revenue</p>
              <p className="text-2xl font-bold">{formatMoney(analytics.totalRevenueMinor)}</p>
            </div>
            <div>
              <p>Average Order Value</p>
              <p className="text-2xl font-bold">{formatMoney(analytics.averageOrderValueMinor)}</p>
            </div>
            <div>
              <p>Top Selling Product</p>
              <p>{analytics.topSellingProduct}</p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default function AdminAnalyticsPage() {
  return (
    <Suspense fallback={<div>Loading...</div>}>
      <AdminAnalyticsContent />
    </Suspense>
  );
}