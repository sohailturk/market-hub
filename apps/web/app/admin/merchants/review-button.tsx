'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { useMutation } from '@tanstack/react-query';
import { merchantApi } from '@/lib/api/merchant';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';

interface ReviewButtonProps {
  id: string;
  status: 'APPROVED' | 'REJECTED' | 'SUSPENDED';
  label: string;
  variant: 'default' | 'destructive';
}

const PAST_TENSE: Record<string, string> = {
  Approve: 'Approved',
  Reject: 'Rejected',
  Suspend: 'Suspended',
  Reinstate: 'Reinstated',
};

export function ReviewButton({ id, status, label, variant }: ReviewButtonProps) {
  const router = useRouter();
  const [reason, setReason] = React.useState('');
  const needsReason = status === 'REJECTED';

  const mutation = useMutation({
    mutationFn: () =>
      merchantApi.reviewMerchant(id, {
        status,
        rejectionReason: needsReason ? reason.trim() : undefined,
      }),
    onSuccess: () => {
      toast.success(`${PAST_TENSE[label] ?? label} merchant`);
      router.refresh();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Review failed');
    },
  });

  return (
    <span className="inline-flex items-center gap-2">
      {needsReason && (
        <Input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Rejection reason (required)"
          aria-label="Rejection reason"
          className="h-8 w-56"
        />
      )}
      <Button
        variant={variant}
        size="sm"
        onClick={() => mutation.mutate()}
        disabled={mutation.isPending || (needsReason && reason.trim().length === 0)}
      >
        {mutation.isPending ? 'Working…' : label}
      </Button>
    </span>
  );
}
