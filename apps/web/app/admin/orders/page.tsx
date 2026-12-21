'use client';

import { useQuery } from '@tanstack/react-query';
import { useState, Suspense } from 'react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { useSearchParams } from 'next/navigation';
import { useRouter } from 'next/navigation';
import { apiRequest } from '@/lib/api/client';
import type {
  AdminOrderListItem,
  AdminOrderListResponse,
} from '@markethub/contracts';
import { formatMoney } from '@/lib/format/money';

type OrderStatus = AdminOrderListItem['status'];

function AdminOrdersContent() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const cursor = searchParams.get('cursor') ?? undefined;
  const statusFilter = searchParams.get('status') as OrderStatus | 'ALL' | null;
  const { data: response, isLoading } = useQuery({
    queryKey: ['adminOrders', cursor, statusFilter],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (cursor) params.set('cursor', cursor);
      if (statusFilter && statusFilter !== 'ALL') params.set('status', statusFilter);
      params.set('limit', '20');
      const res = await apiRequest<AdminOrderListResponse>(
        `/admin/orders?${params.toString()}`,
        { refreshOn401: true },
      );
      return res;
    },
  });

  const orders: AdminOrderListItem[] = response?.items ?? [];
  const nextCursor = response?.nextCursor ?? null;

  const statusOptions: { value: OrderStatus | 'ALL'; label: string }[] = [
    { value: 'ALL', label: 'All Statuses' },
    { value: 'PENDING_PAYMENT', label: 'Pending Payment' },
    { value: 'PAID', label: 'Paid' },
    { value: 'COMPLETED', label: 'Completed' },
    { value: 'EXPIRED', label: 'Expired' },
    { value: 'CANCELLED', label: 'Cancelled' },
    { value: 'PAYMENT_FAILED', label: 'Payment Failed' },
  ];

  if (isLoading) {
    return <div className="p-4">Loading orders...</div>;
  }

  return (
    <div className="p-4">
      <h1 className="text-2xl font-bold mb-4">Admin Orders</h1>

      <div className="mb-4">
        <select
          value={statusFilter ?? 'ALL'}
          onChange={(e) => {
            const params = new URLSearchParams(searchParams.toString());
            const value = e.target.value;
            if (value === 'ALL') {
              params.delete('status');
            } else {
              params.set('status', value);
            }
            params.delete('cursor');
            router.push(`/admin/orders?${params.toString()}`);
          }}
          className="border rounded px-3 py-2"
        >
          {statusOptions.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Order #</TableHead>
            <TableHead>Customer</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Subtotal</TableHead>
            <TableHead>Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {orders.map((order: AdminOrderListItem) => (
            <TableRow key={order.id}>
              <TableCell>{order.orderNumber}</TableCell>
              <TableCell>{order.customerId}</TableCell>
              <TableCell>
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                    order.status === 'PAID' || order.status === 'COMPLETED'
                      ? 'bg-green-100 text-green-800'
                      : order.status === 'PENDING_PAYMENT'
                      ? 'bg-yellow-100 text-yellow-800'
                      : order.status === 'CANCELLED' || order.status === 'EXPIRED' || order.status === 'PAYMENT_FAILED'
                      ? 'bg-red-100 text-red-800'
                      : 'bg-gray-100 text-gray-800'
                  }`}
                >
                  {order.status.replace('_', ' ')}
                </span>
              </TableCell>
              <TableCell>{formatMoney({ amountMinor: order.subtotalMinor, currency: order.currency })}</TableCell>
              <TableCell>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => router.push(`/admin/orders/${order.id}`)}
                >
                  Manage
                </Button>
              </TableCell>
            </TableRow>
          ))}
          {orders.length === 0 && (
            <TableRow>
              <TableCell colSpan={5} className="text-center">No orders found</TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>

      {nextCursor && (
        <div className="mt-4 flex justify-center">
          <Button
            variant="outline"
            onClick={() => {
              const params = new URLSearchParams(searchParams.toString());
              params.set('cursor', nextCursor);
              router.push(`/admin/orders?${params.toString()}`);
            }}
          >
            Load more
          </Button>
        </div>
      )}
    </div>
  );
}

export default function AdminOrdersPage() {
  return (
    <Suspense fallback={<div className="p-4">Loading...</div>}>
      <AdminOrdersContent />
    </Suspense>
  );
}