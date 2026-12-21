'use client';

import { useParams, useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Suspense, useState } from 'react';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { apiRequest, errorMessage } from '@/lib/api/client';
import { formatMoney } from '@/lib/format/money';

interface OrderDetailData {
  id: string;
  orderNumber: string;
  customerId: string;
  customer: { id: string; email: string; fullName: string };
  status: string;
  currency: string;
  subtotalMinor: number;
  shippingMinor: number;
  discountMinor: number;
  totalMinor: number;
  shippingAddress: Record<string, unknown>;
  placedAt: string;
  expiresAt: string;
  merchantOrders: Array<{
    id: string;
    merchantId: string;
    merchant: { id: string; name: string; slug: string };
    status: string;
    subtotalMinor: number;
    shippingMinor: number;
    commissionMinor: number;
    commissionBps: number;
    payoutMinor: number;
    carrier: string | null;
    trackingNumber: string | null;
    shippedAt: string | null;
    deliveredAt: string | null;
    items: Array<{
      id: string;
      variantId: string;
      productTitle: string;
      sku: string;
      options: Record<string, unknown>;
      unitPriceMinor: number;
      quantity: number;
      lineTotalMinor: number;
      variant: { id: string; sku: string; priceMinor: number; currency: string; isActive: boolean };
    }>;
  }>;
  payments: Array<{
    id: string;
    provider: string;
    providerPaymentId: string | null;
    status: string;
    amountMinor: number;
    currency: string;
    createdAt: string;
  }>;
}

function AdminOrderDetailContent() {
  const params = useParams();
  const router = useRouter();
  const orderId = params.id as string;

  const { data: order, isLoading, error } = useQuery<OrderDetailData>({
    queryKey: ['adminOrderDetail', orderId],
    queryFn: async () => {
      const res = await apiRequest<OrderDetailData>(`/admin/orders/${orderId}`, {
        refreshOn401: true,
      });
      return res;
    },
    enabled: !!orderId,
  });

  const queryClient = useQueryClient();
  const [shipDrafts, setShipDrafts] = useState<
    Record<string, { carrier: string; trackingNumber: string }>
  >({});

  const updateStatusMutation = useMutation({
    mutationFn: ({ merchantOrderId, status, carrier, trackingNumber }: {
      merchantOrderId: string;
      status: string;
      carrier?: string;
      trackingNumber?: string;
    }) => apiRequest(`/admin/merchant-orders/${merchantOrderId}/status`, {
      method: 'PATCH',
      body: { status, carrier, trackingNumber },
      refreshOn401: true,
    }),
    onSuccess: (_data, variables) => {
      if (variables.status === 'SHIPPED') {
        setShipDrafts((prev) => {
          const next = { ...prev };
          delete next[variables.merchantOrderId];
          return next;
        });
      }
      queryClient.invalidateQueries({ queryKey: ['adminOrderDetail', orderId] });
      queryClient.invalidateQueries({ queryKey: ['adminOrders'] });
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (merchantOrderId: string) => apiRequest(`/admin/merchant-orders/${merchantOrderId}/cancel`, {
      method: 'DELETE',
      refreshOn401: true,
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['adminOrderDetail', orderId] });
      queryClient.invalidateQueries({ queryKey: ['adminOrders'] });
    },
  });

  if (isLoading) {
    return <div className="p-4">Loading order details...</div>;
  }

  if (error) {
    return (
      <div className="p-4 text-center">
        <p className="text-destructive">Failed to load order details.</p>
        <Button variant="outline" onClick={() => router.back()} className="mt-4">
          Back to orders
        </Button>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="p-4 text-center">
        <p>Order not found.</p>
        <Button variant="outline" onClick={() => router.back()} className="mt-4">
          Back to orders
        </Button>
      </div>
    );
  }

  const getStatusBadge = (status: string) => {
    const variants: Record<string, 'default' | 'secondary' | 'destructive' | 'outline'> = {
      PENDING_PAYMENT: 'outline',
      PAID: 'default',
      EXPIRED: 'destructive',
      CANCELLED: 'destructive',
      COMPLETED: 'secondary',
      PAYMENT_FAILED: 'destructive',
      PENDING: 'outline',
      ACCEPTED: 'default',
      PACKED: 'default',
      SHIPPED: 'default',
      DELIVERED: 'secondary',
    };
    return <Badge variant={variants[status] || 'outline'}>{status}</Badge>;
  };

  const getAllowedTransitions = (currentStatus: string): string[] => {
    // MerchantOrder transitions (AGENTS.md §10). CANCELLED is handled by the
    // dedicated cancel endpoint, not a generic status PATCH.
    const transitions: Record<string, string[]> = {
      PENDING: ['ACCEPTED'],
      ACCEPTED: ['PACKED'],
      PACKED: ['SHIPPED'],
      SHIPPED: ['DELIVERED'],
      DELIVERED: [],
      CANCELLED: [],
    };
    return transitions[currentStatus] ?? [];
  };

  const canCancel = (currentStatus: string): boolean =>
    currentStatus === 'PENDING' || currentStatus === 'ACCEPTED';

  return (
    <div className="p-4 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Order {order.orderNumber}</h1>
          <p className="text-sm text-muted-foreground">{order.id}</p>
        </div>
        <Button variant="outline" onClick={() => router.back()}>
          Back to orders
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Order Summary</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div>
              <p className="text-sm text-muted-foreground">Status</p>
              <p>{getStatusBadge(order.status)}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Customer</p>
              <p>{order.customer.fullName} ({order.customer.email})</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Placed</p>
              <p>{new Date(order.placedAt).toLocaleString()}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Expires</p>
              <p>{new Date(order.expiresAt).toLocaleString()}</p>
            </div>
          </div>

          <div className="border-t pt-4">
            <p className="text-sm text-muted-foreground">Shipping Address</p>
            <pre className="mt-2 text-sm bg-muted p-3 rounded">{JSON.stringify(order.shippingAddress, null, 2)}</pre>
          </div>

          <div className="border-t pt-4">
            <div className="flex justify-between font-semibold">
              <span>Subtotal</span>
              <span>{formatMoney({ amountMinor: order.subtotalMinor, currency: order.currency })}</span>
            </div>
            {order.shippingMinor > 0 && (
              <div className="flex justify-between">
                <span>Shipping</span>
                <span>{formatMoney({ amountMinor: order.shippingMinor, currency: order.currency })}</span>
              </div>
            )}
            {order.discountMinor > 0 && (
              <div className="flex justify-between text-green-600">
                <span>Discount</span>
                <span>-{formatMoney({ amountMinor: order.discountMinor, currency: order.currency })}</span>
              </div>
            )}
            <div className="flex justify-between font-bold border-t pt-2 mt-2">
              <span>Total</span>
              <span>{formatMoney({ amountMinor: order.totalMinor, currency: order.currency })}</span>
            </div>
          </div>
        </CardContent>
      </Card>

      {order.payments.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Payments</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Provider</TableHead>
                  <TableHead>Provider ID</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {order.payments.map((payment) => (
                  <TableRow key={payment.id}>
                    <TableCell>{payment.provider}</TableCell>
                    <TableCell>{payment.providerPaymentId ?? '-'}</TableCell>
                    <TableCell><Badge variant="outline">{payment.status}</Badge></TableCell>
                    <TableCell>{formatMoney({ amountMinor: payment.amountMinor, currency: payment.currency })}</TableCell>
                    <TableCell>{new Date(payment.createdAt).toLocaleString()}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Merchant Orders</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          {order.merchantOrders.map((mo) => (
            <div key={mo.id} className="border rounded-lg p-4 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-semibold">{mo.merchant.name}</p>
                  <p className="text-sm text-muted-foreground">{mo.merchant.slug}</p>
                </div>
                <Badge variant="outline">{mo.status}</Badge>
              </div>

              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Product</TableHead>
                    <TableHead>SKU</TableHead>
                    <TableHead>Qty</TableHead>
                    <TableHead>Unit Price</TableHead>
                    <TableHead>Line Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {mo.items.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell>{item.productTitle}</TableCell>
                      <TableCell>{item.sku}</TableCell>
                      <TableCell>{item.quantity}</TableCell>
                      <TableCell>{formatMoney({ amountMinor: item.unitPriceMinor, currency: order.currency })}</TableCell>
                      <TableCell>{formatMoney({ amountMinor: item.lineTotalMinor, currency: order.currency })}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>

              <div className="border-t pt-4 space-y-2">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span>{formatMoney({ amountMinor: mo.subtotalMinor, currency: order.currency })}</span>
                </div>
                {mo.shippingMinor > 0 && (
                  <div className="flex justify-between">
                    <span>Shipping</span>
                    <span>{formatMoney({ amountMinor: mo.shippingMinor, currency: order.currency })}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span>Commission ({mo.commissionBps / 100}%)</span>
                  <span>{formatMoney({ amountMinor: mo.commissionMinor, currency: order.currency })}</span>
                </div>
                <div className="flex justify-between font-bold">
                  <span>Payout</span>
                  <span>{formatMoney({ amountMinor: mo.payoutMinor, currency: order.currency })}</span>
                </div>
              </div>

              {mo.carrier && (
                <div className="border-t pt-2 text-sm text-muted-foreground">
                  <p>Carrier: {mo.carrier}</p>
                  <p>Tracking: {mo.trackingNumber}</p>
                </div>
              )}

              <div className="flex flex-wrap items-end gap-2 border-t pt-4">
                {getAllowedTransitions(mo.status).map((nextStatus) => {
                  if (nextStatus === 'SHIPPED') {
                    const draft = shipDrafts[mo.id] ?? {
                      carrier: '',
                      trackingNumber: '',
                    };
                    const setDraft = (patch: Partial<typeof draft>) =>
                      setShipDrafts((prev) => ({
                        ...prev,
                        [mo.id]: { ...draft, ...patch },
                      }));
                    return (
                      <div key={nextStatus} className="flex flex-wrap items-end gap-2">
                        <div className="space-y-1">
                          <Label htmlFor={`carrier-${mo.id}`} className="text-xs">
                            Carrier
                          </Label>
                          <Input
                            id={`carrier-${mo.id}`}
                            value={draft.carrier}
                            onChange={(e) => setDraft({ carrier: e.target.value })}
                            placeholder="e.g. TCS"
                            className="h-9 w-36"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor={`tracking-${mo.id}`} className="text-xs">
                            Tracking number
                          </Label>
                          <Input
                            id={`tracking-${mo.id}`}
                            value={draft.trackingNumber}
                            onChange={(e) => setDraft({ trackingNumber: e.target.value })}
                            placeholder="Required"
                            className="h-9 w-48"
                          />
                        </div>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            updateStatusMutation.mutate({
                              merchantOrderId: mo.id,
                              status: nextStatus,
                              carrier: draft.carrier.trim() || undefined,
                              trackingNumber: draft.trackingNumber.trim(),
                            })
                          }
                          disabled={
                            updateStatusMutation.isPending ||
                            draft.trackingNumber.trim().length === 0
                          }
                        >
                          {updateStatusMutation.isPending ? 'Updating...' : `Mark ${nextStatus}`}
                        </Button>
                      </div>
                    );
                  }
                  return (
                    <Button
                      key={nextStatus}
                      variant="outline"
                      size="sm"
                      onClick={() => updateStatusMutation.mutate({ merchantOrderId: mo.id, status: nextStatus })}
                      disabled={updateStatusMutation.isPending}
                    >
                      {updateStatusMutation.isPending ? 'Updating...' : `Mark ${nextStatus}`}
                    </Button>
                  );
                })}
                {canCancel(mo.status) && (
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => cancelMutation.mutate(mo.id)}
                    disabled={cancelMutation.isPending}
                  >
                    {cancelMutation.isPending ? 'Cancelling...' : 'Cancel Order'}
                  </Button>
                )}
              </div>
              {(updateStatusMutation.isError || cancelMutation.isError) && (
                <p className="text-sm text-destructive" role="alert">
                  {errorMessage(
                    (updateStatusMutation.isError ? updateStatusMutation.error : cancelMutation.error) ??
                      null,
                  )}
                </p>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

export default function AdminOrderDetailPage() {
  return (
    <Suspense fallback={<div className="p-4">Loading...</div>}>
      <AdminOrderDetailContent />
    </Suspense>
  );
}